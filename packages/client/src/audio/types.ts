/** Mixer channels. Each has its own volume setting. */
export type Bus = "music" | "sfx" | "ui";

/**
 * How a sound with several files picks the next one.
 * - random: any file, repeats allowed
 * - shuffle: every file once per round, never the same one twice in a row
 * - cycle: in the order listed
 */
export type VariantMode = "random" | "shuffle" | "cycle";

export type SoundDefinition = {
  /**
   * Files under `/sfx/` (or full paths starting with `/`). Each play picks one.
   * Leave empty for a sound that has not been recorded yet: the sound is then
   * skipped and the next candidate in a context chain is used instead.
   */
  files: string[];
  /** default "shuffle" */
  mode?: VariantMode;
  /** default "sfx" */
  bus?: Exclude<Bus, "music">;
  /** base volume, 0-1 (default 1) */
  volume?: number;
  /** random volume change per play, as a fraction: 0.1 = ±10% (default 0.1) */
  volumeVariance?: number;
  /** base pitch shift in semitones (default 0) */
  pitch?: number;
  /** random pitch change per play, in semitones: 0.5 = ±half a semitone (default 0.5) */
  pitchVariance?: number;
  /**
   * random delay before playing, up to this many ms (default 0). Spreads out
   * copies triggered on the same frame so they don't sound like one loud hit.
   */
  delayVariance?: number;
  /** most copies that may play at once; the oldest is cut off for a new one (default 8) */
  maxInstances?: number;
  /** minimum ms between two starts; plays inside the gap are skipped (default 0) */
  cooldown?: number;
  /** repeat until stopped through the returned handle */
  loop?: boolean;
  /** 0-100: when too many sounds play at once, lower priority ones are cut first (default 50) */
  priority?: number;
  /** pan and fade by distance from the camera when given a position (default: true for "sfx") */
  spatial?: boolean;
  /** played instead when none of this sound's files could be loaded */
  fallback?: string;
};

export type SoundManifest = Record<string, SoundDefinition>;

export type MusicTrack = {
  /** file under `/music/` (or a full path starting with `/`) */
  file: string;
  /** 0-1 (default 1) */
  volume?: number;
  /** default true */
  loop?: boolean;
};

export type Point = { x: number; y: number };

/** What the player hears from: the centre of the camera and its half extents in world units. */
export type Listener = Point & { halfWidth: number; halfHeight: number };

export type PlayOptions = {
  /** world position, for panning and distance fade */
  position?: Point;
  /** multiplies the sound's volume */
  volume?: number;
  /** extra pitch shift in semitones */
  pitch?: number;
};

/** Control over a playing sound (mostly useful for loops). */
export interface SoundHandle {
  readonly playing: boolean;
  /** fades out over `fadeMs` (default 80) and stops */
  stop(fadeMs?: number): void;
  /** moves a positional sound (loops follow their source this way) */
  setPosition(position: Point): void;
}
