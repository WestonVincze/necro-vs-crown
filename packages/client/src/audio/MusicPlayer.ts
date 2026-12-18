import type { AudioEngine } from "./AudioEngine";
import type { MusicTrack } from "./types";

type Channel = {
  element: HTMLAudioElement;
  gain: GainNode;
  volume: number;
  broken: boolean;
  stopTimer: ReturnType<typeof setTimeout> | null;
};

const DEFAULT_FADE_MS = 1500;

/**
 * Background music with crossfades between tracks.
 *
 * Tracks are streamed (not decoded into memory like sound effects) and play
 * through the engine's music bus, so the music volume setting applies. It
 * lives outside any one page or Phaser game, so a track keeps playing while
 * the player moves from the menus into a game.
 */
export class MusicPlayer {
  private tracks: Record<string, MusicTrack> = {};
  private channels = new Map<string, Channel>();
  private currentId: string | null = null;
  /** what should play once audio is allowed */
  private wanted: { id: string | null; fadeMs: number } | null = null;
  private waitingForUnlock = false;

  constructor(
    private readonly engine: AudioEngine,
    private readonly baseUrl = "/music/",
  ) {}

  register(tracks: Record<string, MusicTrack>) {
    this.tracks = tracks;
  }

  get current() {
    return this.currentId;
  }

  /** Crossfades to `id`, or fades to silence for null. Playing the current track again does nothing. */
  play(id: string | null, { fadeMs = DEFAULT_FADE_MS } = {}) {
    if (typeof window === "undefined") return;
    if (id !== null && !this.tracks[id]) {
      console.warn(`[audio] unknown music track "${id}"`);
      return;
    }

    if (!this.engine.isUnlocked) {
      this.wanted = { id, fadeMs };
      if (!this.waitingForUnlock) {
        this.waitingForUnlock = true;
        this.engine.onUnlock(() => {
          this.waitingForUnlock = false;
          const wanted = this.wanted;
          this.wanted = null;
          if (wanted) this.play(wanted.id, { fadeMs: 600 });
        });
      }
      return;
    }

    if (id === this.currentId) return;

    const previous = this.currentId;
    this.currentId = id;

    if (previous) this.fadeOut(previous, fadeMs);
    if (id) this.fadeIn(id, fadeMs);
  }

  stop(fadeMs = DEFAULT_FADE_MS) {
    this.play(null, { fadeMs });
  }

  private fadeIn(id: string, fadeMs: number) {
    const channel = this.getChannel(id);
    const ctx = this.engine.context;
    if (!channel || channel.broken || !ctx) return;

    if (channel.stopTimer) {
      clearTimeout(channel.stopTimer);
      channel.stopTimer = null;
    }

    const now = ctx.currentTime;
    channel.gain.gain.cancelScheduledValues(now);
    channel.gain.gain.setValueAtTime(channel.gain.gain.value, now);
    channel.gain.gain.linearRampToValueAtTime(
      channel.volume,
      now + fadeMs / 1000,
    );

    void channel.element.play().catch(() => {
      // e.g. autoplay was blocked; the next play() after an interaction retries
    });
  }

  private fadeOut(id: string, fadeMs: number) {
    const channel = this.channels.get(id);
    const ctx = this.engine.context;
    if (!channel || !ctx) return;

    const now = ctx.currentTime;
    channel.gain.gain.cancelScheduledValues(now);
    channel.gain.gain.setValueAtTime(channel.gain.gain.value, now);
    channel.gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);

    if (channel.stopTimer) clearTimeout(channel.stopTimer);
    channel.stopTimer = setTimeout(() => {
      channel.stopTimer = null;
      if (this.currentId === id) return; // came back during the fade
      channel.element.pause();
      // the next time this track plays it starts from the top
      channel.element.currentTime = 0;
    }, fadeMs + 50);
  }

  private getChannel(id: string): Channel | null {
    const existing = this.channels.get(id);
    if (existing) return existing;

    const track = this.tracks[id];
    const ctx = this.engine.context;
    const bus = this.engine.getBusNode("music");
    if (!track || !ctx || !bus) return null;

    const file = track.file;
    const url = file.startsWith("/") ? file : `${this.baseUrl}${file}`;
    const element = new Audio(url);
    element.loop = track.loop ?? true;
    element.preload = "auto";

    const gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(element).connect(gain);
    gain.connect(bus);

    const channel: Channel = {
      element,
      gain,
      volume: track.volume ?? 1,
      broken: false,
      stopTimer: null,
    };
    element.addEventListener("error", () => {
      channel.broken = true;
      console.warn(`[audio] could not load music "${url}"`);
    });

    this.channels.set(id, channel);
    return channel;
  }
}
