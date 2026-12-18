import { VariantPicker } from "./VariantPicker";
import {
  computeSpatial,
  MIN_AUDIBLE_GAIN,
  rollVoiceParams,
  SOUND_DEFAULTS,
} from "./variation";
import type {
  Bus,
  Listener,
  PlayOptions,
  Point,
  SoundDefinition,
  SoundHandle,
  SoundManifest,
} from "./types";

export type AudioEngineOptions = {
  /** returns null where audio is unavailable (e.g. during server-side rendering) */
  createContext?: () => AudioContext | null;
  fetchArrayBuffer?: (url: string) => Promise<ArrayBuffer>;
  random?: () => number;
  /** milliseconds */
  now?: () => number;
  /** most sounds playing at once across the whole game */
  maxVoices?: number;
  /** prefix for sound files given without a leading "/" */
  baseUrl?: string;
};

/** A one-shot that loads slower than this is skipped rather than played late. */
const MAX_LATE_START_MS = 120;
/** Fade applied when a voice is cut off, to avoid clicks. */
const STEAL_FADE_MS = 30;

type BufferEntry =
  | { state: "loading"; promise: Promise<AudioBuffer | null> }
  | { state: "ready"; buffer: AudioBuffer }
  | { state: "failed" };

/** @internal a playing sound */
export type Voice = {
  id: string;
  priority: number;
  startedAt: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode | null;
  /** gain before distance, to recompute when the voice moves */
  baseGain: number;
  spatial: boolean;
  /** last known world position, for positional voices */
  position: Point | null;
  ended: boolean;
};

const defaultCreateContext = () => {
  if (typeof window === "undefined") return null;
  const Context =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  return Context ? new Context() : null;
};

const defaultFetch = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok)
    throw new Error(`${response.status} ${response.statusText}`);
  return response.arrayBuffer();
};

/**
 * Plays every sound effect in the game.
 *
 * - Sounds stack: each play is its own voice. Limits per sound
 *   (`maxInstances`, `cooldown`) and a global voice cap keep crowds from
 *   turning into noise, cutting the oldest / least important voices first.
 * - Sounds with several files rotate through them (see VariantPicker), and
 *   every play gets a little random pitch, volume and timing variation.
 * - Positional sounds are panned and faded by their distance from the camera.
 * - Browsers only allow audio after the player interacts with the page; until
 *   then sound effects are silently skipped.
 */
export class AudioEngine {
  private readonly createContext: () => AudioContext | null;
  private readonly fetchArrayBuffer: (url: string) => Promise<ArrayBuffer>;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly maxVoices: number;
  private readonly baseUrl: string;

  private ctx: AudioContext | null = null;
  private buses: Record<Bus | "master", GainNode> | null = null;
  private busVolumes: Record<Bus | "master", number> = {
    master: 1,
    music: 1,
    sfx: 1,
    ui: 1,
  };
  private muted = false;
  private unlocked = false;
  private unlockCallbacks: (() => void)[] = [];

  private definitions: SoundManifest = {};
  private pickers = new Map<string, VariantPicker>();
  private buffers = new Map<string, BufferEntry>();
  private lastStart = new Map<string, number>();
  private voices: Voice[] = [];
  private listener: Listener | null = null;
  private warned = new Set<string>();

  constructor(options: AudioEngineOptions = {}) {
    this.createContext = options.createContext ?? defaultCreateContext;
    this.fetchArrayBuffer = options.fetchArrayBuffer ?? defaultFetch;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? (() => performance.now());
    this.maxVoices = options.maxVoices ?? 48;
    this.baseUrl = options.baseUrl ?? "/sfx/";
  }

  // --- setup ---------------------------------------------------------------

  /** Replaces the sound definitions (safe to call again, e.g. on hot reload). */
  register(manifest: SoundManifest) {
    this.definitions = manifest;
    this.pickers.clear();
  }

  /**
   * Allows audio to start. Must be called from a user gesture (click, key
   * press) the first time; see `installUnlockListeners`.
   */
  async unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state !== "running") {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    if (this.unlocked) return;
    this.unlocked = true;
    const callbacks = this.unlockCallbacks.splice(0);
    for (const callback of callbacks) callback();
    void this.preload();
  }

  get isUnlocked() {
    return this.unlocked;
  }

  /** Runs `callback` once audio is allowed (immediately if it already is). */
  onUnlock(callback: () => void) {
    if (this.unlocked) callback();
    else this.unlockCallbacks.push(callback);
  }

  /** Unlocks on the first interaction and pauses audio while the tab is hidden. */
  installUnlockListeners() {
    if (typeof window === "undefined") return () => {};

    const events = ["pointerdown", "keydown", "touchend"] as const;
    const onGesture = () => {
      void this.unlock().then(() => {
        if (!this.unlocked) return;
        for (const event of events)
          window.removeEventListener(event, onGesture);
      });
    };
    for (const event of events) window.addEventListener(event, onGesture);

    const onVisibility = () => {
      if (!this.ctx || !this.unlocked) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      for (const event of events) window.removeEventListener(event, onGesture);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  /** Fetches and decodes sound files ahead of time (default: every registered sound). */
  async preload(ids: string[] = Object.keys(this.definitions)) {
    if (!this.ensureContext()) return;
    const urls = new Set<string>();
    for (const id of ids) {
      for (const file of this.definitions[id]?.files ?? []) {
        urls.add(this.resolveUrl(file));
      }
    }
    await Promise.all([...urls].map((url) => this.loadBuffer(url)));
  }

  // --- mixing --------------------------------------------------------------

  setBusVolume(bus: Bus | "master", volume: number) {
    this.busVolumes[bus] = Math.max(0, Math.min(1, volume));
    this.applyBusVolumes();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyBusVolumes();
  }

  /** The node music players should connect to (null until audio is available). */
  getBusNode(bus: Bus): GainNode | null {
    this.ensureContext();
    return this.buses?.[bus] ?? null;
  }

  get context(): AudioContext | null {
    return this.ensureContext();
  }

  /** Where the player hears from; positional sounds are relative to this. */
  setListener(listener: Listener | null) {
    this.listener = listener;
    for (const voice of this.voices) {
      if (voice.spatial && !voice.ended) this.applyVoiceSpatial(voice, null);
    }
  }

  get activeVoiceCount() {
    this.pruneVoices();
    return this.voices.length;
  }

  stopAll(fadeMs = 80) {
    for (const voice of [...this.voices]) this.stopVoice(voice, fadeMs);
  }

  // --- playback ------------------------------------------------------------

  /** True if `id` is defined and has at least one file that has not failed to load. */
  isPlayable(id: string): boolean {
    const definition = this.definitions[id];
    if (!definition) return false;
    return definition.files.some(
      (file) => this.buffers.get(this.resolveUrl(file))?.state !== "failed",
    );
  }

  /**
   * Plays the first of `ids` that has sound files, so specific sounds can be
   * listed before general ones (e.g. "impact.bone.metal" then "impact").
   */
  playFirst(
    ids: readonly string[],
    options: PlayOptions = {},
  ): SoundHandle | null {
    for (const id of ids) {
      if (this.isPlayable(id)) return this.play(id, options);
    }
    return null;
  }

  play(id: string, options: PlayOptions = {}): SoundHandle | null {
    const definition = this.definitions[id];
    if (!definition) {
      this.warnOnce(`unknown sound "${id}"`);
      return null;
    }

    if (!this.isPlayable(id)) {
      return definition.fallback && definition.fallback !== id
        ? this.play(definition.fallback, options)
        : null;
    }

    const ctx = this.ctx;
    if (!ctx || !this.buses || !this.unlocked || ctx.state !== "running") {
      return null;
    }

    const now = this.now();
    const cooldown = definition.cooldown ?? SOUND_DEFAULTS.cooldown;
    if (
      cooldown > 0 &&
      now - (this.lastStart.get(id) ?? -Infinity) < cooldown
    ) {
      return null;
    }

    const spatial =
      (definition.spatial ??
        (definition.bus ?? SOUND_DEFAULTS.bus) === "sfx") &&
      options.position !== undefined;
    if (spatial && this.listener) {
      const { gain } = computeSpatial(options.position as Point, this.listener);
      if (gain < MIN_AUDIBLE_GAIN) return null;
    }

    const url = this.pickFile(id, definition);
    if (!url) return null;

    const handle = new VoiceHandle(this);
    const entry = this.buffers.get(url);

    if (entry?.state === "ready") {
      const started = this.startVoice(
        id,
        definition,
        entry.buffer,
        options,
        spatial,
        handle,
      );
      if (!started) return null;
    } else {
      // not loaded yet: start once it is, unless it would be noticeably late
      const requestedAt = now;
      void this.loadBuffer(url).then((buffer) => {
        if (!buffer || handle.cancelled) return;
        const late = this.now() - requestedAt > MAX_LATE_START_MS;
        if (late && !definition.loop) return;
        this.startVoice(id, definition, buffer, options, spatial, handle);
      });
    }

    this.lastStart.set(id, now);
    return handle;
  }

  // --- internals -----------------------------------------------------------

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;

    const ctx = this.createContext();
    if (!ctx) return null;

    const master = ctx.createGain();
    master.connect(ctx.destination);
    const bus = () => {
      const node = ctx.createGain();
      node.connect(master);
      return node;
    };

    this.ctx = ctx;
    this.buses = { master, music: bus(), sfx: bus(), ui: bus() };
    this.applyBusVolumes(true);
    return ctx;
  }

  private applyBusVolumes(immediate = false) {
    if (!this.ctx || !this.buses) return;
    const time = this.ctx.currentTime;
    for (const name of Object.keys(this.buses) as (Bus | "master")[]) {
      const target =
        name === "master" && this.muted ? 0 : this.busVolumes[name];
      const param = this.buses[name].gain;
      if (immediate) param.value = target;
      else param.setTargetAtTime(target, time, 0.05);
    }
  }

  private resolveUrl(file: string) {
    return file.startsWith("/") || /^[a-z]+:/i.test(file)
      ? file
      : `${this.baseUrl}${file}`;
  }

  private pickFile(id: string, definition: SoundDefinition): string | null {
    let picker = this.pickers.get(id);
    if (!picker) {
      picker = new VariantPicker(
        definition.files.length,
        definition.mode ?? SOUND_DEFAULTS.mode,
        this.random,
      );
      this.pickers.set(id, picker);
    }

    // skip files that failed to load
    for (let attempt = 0; attempt < definition.files.length; attempt++) {
      const url = this.resolveUrl(definition.files[picker.next()]);
      if (this.buffers.get(url)?.state !== "failed") return url;
    }
    return null;
  }

  private loadBuffer(url: string): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(url);
    if (existing?.state === "ready") return Promise.resolve(existing.buffer);
    if (existing?.state === "failed") return Promise.resolve(null);
    if (existing?.state === "loading") return existing.promise;

    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve(null);

    const promise = this.fetchArrayBuffer(url)
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        this.buffers.set(url, { state: "ready", buffer });
        return buffer;
      })
      .catch((error) => {
        this.warnOnce(`could not load "${url}": ${error?.message ?? error}`);
        this.buffers.set(url, { state: "failed" });
        return null;
      });

    this.buffers.set(url, { state: "loading", promise });
    return promise;
  }

  private startVoice(
    id: string,
    definition: SoundDefinition,
    buffer: AudioBuffer,
    options: PlayOptions,
    spatial: boolean,
    handle: VoiceHandle,
  ): boolean {
    const ctx = this.ctx;
    const buses = this.buses;
    if (!ctx || !buses) return false;

    const priority = definition.priority ?? SOUND_DEFAULTS.priority;
    if (!this.makeRoom(id, definition, priority)) return false;

    const params = rollVoiceParams(definition, options, this.random);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = params.rate;
    source.loop = definition.loop ?? SOUND_DEFAULTS.loop;

    const gain = ctx.createGain();
    source.connect(gain);

    let panner: StereoPannerNode | null = null;
    const bus = buses[definition.bus ?? SOUND_DEFAULTS.bus];
    if (spatial && typeof ctx.createStereoPanner === "function") {
      panner = ctx.createStereoPanner();
      gain.connect(panner);
      panner.connect(bus);
    } else {
      gain.connect(bus);
    }

    const voice: Voice = {
      id,
      priority,
      startedAt: this.now(),
      source,
      gain,
      panner,
      baseGain: params.gain,
      spatial,
      position: null,
      ended: false,
    };
    this.applyVoiceSpatial(voice, spatial ? (options.position ?? null) : null);

    source.onended = () => {
      voice.ended = true;
      source.disconnect();
      gain.disconnect();
      panner?.disconnect();
      this.voices = this.voices.filter((v) => v !== voice);
    };

    source.start(ctx.currentTime + params.delay);
    this.voices.push(voice);
    handle.attach(voice);
    return true;
  }

  /** Enforces the per-sound and global voice limits. Returns false if the new voice must not play. */
  private makeRoom(id: string, definition: SoundDefinition, priority: number) {
    this.pruneVoices();

    const maxInstances = definition.maxInstances ?? SOUND_DEFAULTS.maxInstances;
    const same = this.voices.filter((voice) => voice.id === id);
    if (same.length >= maxInstances) {
      // cut the oldest copy: the newest event is the one the player is watching
      const oldest = same.reduce((a, b) =>
        a.startedAt <= b.startedAt ? a : b,
      );
      this.stopVoice(oldest, STEAL_FADE_MS);
    }

    if (this.voices.length >= this.maxVoices) {
      // cut the least important, oldest voice, but never for something less important
      const candidates = this.voices.filter(
        (voice) => voice.priority <= priority,
      );
      if (candidates.length === 0) return false;
      const victim = candidates.reduce((a, b) =>
        a.priority < b.priority ||
        (a.priority === b.priority && a.startedAt <= b.startedAt)
          ? a
          : b,
      );
      this.stopVoice(victim, STEAL_FADE_MS);
    }

    return true;
  }

  /** @internal */
  stopVoice(voice: Voice, fadeMs: number) {
    if (voice.ended) return;
    voice.ended = true;
    this.voices = this.voices.filter((v) => v !== voice);

    const ctx = this.ctx;
    if (!ctx) return;
    const end = ctx.currentTime + Math.max(fadeMs, 1) / 1000;
    voice.gain.gain.cancelScheduledValues(ctx.currentTime);
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, ctx.currentTime);
    voice.gain.gain.linearRampToValueAtTime(0, end);
    try {
      voice.source.stop(end + 0.01);
    } catch {
      // not started yet or already stopped
    }
  }

  /** @internal */
  applyVoiceSpatial(voice: Voice, position: Point | null) {
    if (position) voice.position = position;

    let gain = voice.baseGain;
    if (voice.spatial && voice.position && this.listener) {
      const spatial = computeSpatial(voice.position, this.listener);
      gain *= spatial.gain;
      if (voice.panner) voice.panner.pan.value = spatial.pan;
    }
    voice.gain.gain.value = gain;
  }

  private pruneVoices() {
    this.voices = this.voices.filter((voice) => !voice.ended);
  }

  private warnOnce(message: string) {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    console.warn(`[audio] ${message}`);
  }
}

class VoiceHandle implements SoundHandle {
  private voice: Voice | null = null;
  private pendingPosition: Point | null = null;
  cancelled = false;

  constructor(private readonly engine: AudioEngine) {}

  attach(voice: Voice) {
    this.voice = voice;
    if (this.pendingPosition) {
      this.engine.applyVoiceSpatial(voice, this.pendingPosition);
      this.pendingPosition = null;
    }
  }

  get playing() {
    return !this.cancelled && this.voice !== null && !this.voice.ended;
  }

  stop(fadeMs = 80) {
    this.cancelled = true;
    if (this.voice) this.engine.stopVoice(this.voice, fadeMs);
  }

  setPosition(position: Point) {
    if (this.voice && !this.voice.ended) {
      this.engine.applyVoiceSpatial(this.voice, position);
    } else {
      this.pendingPosition = position;
    }
  }
}
