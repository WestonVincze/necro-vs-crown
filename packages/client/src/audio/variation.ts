import type { Listener, Point, SoundDefinition } from "./types";

export const SOUND_DEFAULTS = {
  mode: "shuffle",
  bus: "sfx",
  volume: 1,
  volumeVariance: 0.1,
  pitch: 0,
  pitchVariance: 0.5,
  delayVariance: 0,
  maxInstances: 8,
  cooldown: 0,
  loop: false,
  priority: 50,
} as const;

export const semitonesToRate = (semitones: number) =>
  Math.pow(2, semitones / 12);

/** A value in [-1, 1). */
const spread = (random: () => number) => random() * 2 - 1;

export type VoiceParams = {
  /** playback rate (1 = original pitch) */
  rate: number;
  /** linear gain, before distance */
  gain: number;
  /** seconds to wait before starting */
  delay: number;
};

/** Rolls the per-play variation of a sound. */
export const rollVoiceParams = (
  definition: SoundDefinition,
  options: { volume?: number; pitch?: number },
  random: () => number,
): VoiceParams => {
  const pitchVariance =
    definition.pitchVariance ?? SOUND_DEFAULTS.pitchVariance;
  const volumeVariance =
    definition.volumeVariance ?? SOUND_DEFAULTS.volumeVariance;
  const delayVariance =
    definition.delayVariance ?? SOUND_DEFAULTS.delayVariance;

  const semitones =
    (definition.pitch ?? SOUND_DEFAULTS.pitch) +
    (options.pitch ?? 0) +
    spread(random) * pitchVariance;

  const gain =
    (definition.volume ?? SOUND_DEFAULTS.volume) *
    (options.volume ?? 1) *
    (1 + spread(random) * volumeVariance);

  return {
    rate: semitonesToRate(semitones),
    gain: Math.max(0, gain),
    delay: (random() * delayVariance) / 1000,
  };
};

/** How far past the edge of the screen a sound fades to silence, relative to the screen's half size. */
export const FALLOFF_SCREENS = 1;
/** Sounds quieter than this are not played at all. */
export const MIN_AUDIBLE_GAIN = 0.03;
/** Keep panning subtle: hard left/right is distracting for a top-down view. */
const MAX_PAN = 0.6;

/**
 * Full volume anywhere on screen, fading linearly to silence a screen's
 * half-width past the edge. Panned by horizontal position on screen.
 */
export const computeSpatial = (
  position: Point,
  listener: Listener,
): { gain: number; pan: number } => {
  const dx = position.x - listener.x;
  const dy = position.y - listener.y;
  const halfWidth = Math.max(listener.halfWidth, 1);
  const halfHeight = Math.max(listener.halfHeight, 1);

  // distance outside the visible rectangle, in world units
  const outsideX = Math.max(0, Math.abs(dx) - halfWidth);
  const outsideY = Math.max(0, Math.abs(dy) - halfHeight);
  const outside = Math.hypot(outsideX, outsideY);
  const falloff = Math.max(halfWidth, halfHeight) * FALLOFF_SCREENS;

  const gain = Math.max(0, 1 - outside / falloff);
  const pan = Math.max(-1, Math.min(1, dx / halfWidth)) * MAX_PAN;

  return { gain, pan };
};
