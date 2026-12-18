import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "./AudioEngine";
import { FakeAudioContext } from "./testing/FakeAudioContext";
import type { SoundManifest } from "./types";

const MANIFEST: SoundManifest = {
  hit: { files: ["hit-1.ogg", "hit-2.ogg", "hit-3.ogg"], maxInstances: 3 },
  stomp: { files: ["stomp.ogg"], cooldown: 50 },
  quiet: { files: ["quiet.ogg"], priority: 10 },
  loud: { files: ["loud.ogg"], priority: 90 },
  loop: { files: ["loop.ogg"], loop: true },
  todo: { files: [] },
  broken: { files: ["missing.ogg"], fallback: "hit" },
  click: { files: ["click.ogg"], bus: "ui" },
};

describe("AudioEngine", () => {
  let ctx: FakeAudioContext;
  let clock: number;
  let fetched: string[];
  let engine: AudioEngine;

  const create = (options: { maxVoices?: number } = {}) => {
    const instance = new AudioEngine({
      createContext: () => ctx as unknown as AudioContext,
      fetchArrayBuffer: async (url) => {
        fetched.push(url);
        if (url.includes("missing")) throw new Error("404");
        return new ArrayBuffer(8);
      },
      now: () => clock,
      random: () => 0.5,
      ...options,
    });
    instance.register(MANIFEST);
    return instance;
  };

  const ready = async (instance = engine) => {
    await instance.unlock();
    await instance.preload();
  };

  /** sources that have not been stopped */
  const playing = () => ctx.sources.filter((s) => s.stoppedAt === null);

  beforeEach(() => {
    ctx = new FakeAudioContext();
    clock = 1000;
    fetched = [];
    engine = create();
  });

  it("stays silent until the player has interacted with the page", async () => {
    await engine.preload();
    expect(engine.play("hit")).toBeNull();
    expect(ctx.sources).toHaveLength(0);

    await engine.unlock();
    expect(engine.play("hit")).not.toBeNull();
    expect(ctx.sources).toHaveLength(1);
  });

  it("stacks: each play is its own voice", async () => {
    await ready();
    engine.play("hit");
    engine.play("hit");
    engine.play("stomp");
    expect(playing()).toHaveLength(3);
    expect(engine.activeVoiceCount).toBe(3);
  });

  it("rotates through a sound's files", async () => {
    await ready();
    const used = new Set<unknown>();
    // three plays of a three-file shuffle use each file once
    for (let i = 0; i < 3; i++) {
      engine.play("hit");
      clock += 10;
    }
    for (const source of ctx.sources) used.add(source.buffer);
    expect(fetched.filter((url) => url.includes("hit"))).toHaveLength(3);
    expect(used.size).toBe(3);
  });

  it("cuts the oldest copy when a sound reaches its instance limit", async () => {
    await ready();
    for (let i = 0; i < 3; i++) {
      engine.play("hit");
      clock += 10;
    }
    const [oldest] = ctx.sources;
    engine.play("hit");

    expect(oldest.stoppedAt).not.toBeNull();
    expect(engine.activeVoiceCount).toBe(3);
  });

  it("skips plays inside a sound's cooldown", async () => {
    await ready();
    expect(engine.play("stomp")).not.toBeNull();
    clock += 20;
    expect(engine.play("stomp")).toBeNull();
    clock += 40;
    expect(engine.play("stomp")).not.toBeNull();
  });

  it("when every voice is taken, cuts low priority sounds for important ones, never the reverse", async () => {
    engine = create({ maxVoices: 2 });
    await ready();

    engine.play("quiet");
    clock += 1;
    engine.play("loud");
    clock += 1;

    // full: an important sound replaces the quiet one
    engine.play("loud");
    expect(ctx.sources[0].stoppedAt).not.toBeNull();

    // full of important sounds: a quiet one is dropped
    expect(engine.play("quiet")).toBeNull();
    expect(engine.activeVoiceCount).toBe(2);
  });

  it("plays the first candidate that has files", async () => {
    await ready();
    const handle = engine.playFirst(["impact.bone.metal", "todo", "click"]);
    expect(handle).not.toBeNull();
    expect(engine.isPlayable("todo")).toBe(false);
    expect(engine.isPlayable("impact.bone.metal")).toBe(false);
    expect(fetched.some((url) => url.endsWith("click.ogg"))).toBe(true);
  });

  it("uses a sound's fallback when its files fail to load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await ready();
    expect(engine.isPlayable("broken")).toBe(false);
    expect(engine.play("broken")).not.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("prefixes plain file names with the sfx folder and leaves absolute paths alone", async () => {
    engine.register({
      a: { files: ["a.ogg"] },
      b: { files: ["/other/b.ogg"] },
    });
    await ready();
    expect(fetched).toEqual(["/sfx/a.ogg", "/other/b.ogg"]);
  });

  describe("position", () => {
    const listener = { x: 0, y: 0, halfWidth: 400, halfHeight: 300 };

    it("plays on-screen sounds at full volume, panned toward their side", async () => {
      await ready();
      engine.setListener(listener);
      engine.play("stomp", { position: { x: 400, y: 0 } });

      const source = ctx.sources[0];
      const gain = source.connections[0] as unknown as {
        gain: { value: number };
        connections: { pan: { value: number } }[];
      };
      expect(gain.gain.value).toBeCloseTo(1);
      expect(gain.connections[0].pan.value).toBeGreaterThan(0);
    });

    it("fades sounds past the edge of the screen and skips those too far away", async () => {
      await ready();
      engine.setListener(listener);

      engine.play("hit", { position: { x: 600, y: 0 } });
      const gain = ctx.sources[0].connections[0] as unknown as {
        gain: { value: number };
      };
      expect(gain.gain.value).toBeGreaterThan(0);
      expect(gain.gain.value).toBeLessThan(1);

      expect(engine.play("hit", { position: { x: 5000, y: 0 } })).toBeNull();
      expect(ctx.sources).toHaveLength(1);
    });

    it("does not position interface sounds", async () => {
      await ready();
      engine.setListener(listener);
      expect(
        engine.play("click", { position: { x: 5000, y: 0 } }),
      ).not.toBeNull();
    });
  });

  it("loops until stopped through the handle", async () => {
    await ready();
    const handle = engine.play("loop");
    const source = ctx.sources[0];
    expect(source.loop).toBe(true);
    expect(handle?.playing).toBe(true);

    handle?.stop();
    expect(handle?.playing).toBe(false);
    expect(source.stoppedAt).not.toBeNull();
  });

  it("frees the voice when a sound finishes", async () => {
    await ready();
    engine.play("stomp");
    expect(engine.activeVoiceCount).toBe(1);
    ctx.sources[0].end();
    expect(engine.activeVoiceCount).toBe(0);
  });

  it("varies pitch and timing per play within the configured range", async () => {
    let roll = 0;
    const rolls = [0, 1, 0.5];
    engine = new AudioEngine({
      createContext: () => ctx as unknown as AudioContext,
      fetchArrayBuffer: async () => new ArrayBuffer(8),
      now: () => clock,
      random: () => rolls[roll++ % rolls.length],
    });
    engine.register({
      s: { files: ["s.ogg"], pitchVariance: 12, delayVariance: 100 },
    });
    await ready();

    engine.play("s");
    const rate = ctx.sources[0].playbackRate.value;
    // a full octave of variance: between half and double speed
    expect(rate).toBeGreaterThanOrEqual(0.5);
    expect(rate).toBeLessThanOrEqual(2);
    expect(ctx.sources[0].startedAt).toBeGreaterThanOrEqual(0);
    expect(ctx.sources[0].startedAt).toBeLessThanOrEqual(0.1);
  });

  it("does nothing at all where audio is unavailable", async () => {
    const inert = new AudioEngine({ createContext: () => null });
    inert.register(MANIFEST);
    await inert.unlock();
    await inert.preload();
    expect(inert.play("hit")).toBeNull();
    expect(inert.getBusNode("music")).toBeNull();
  });
});
