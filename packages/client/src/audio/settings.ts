import { writable } from "svelte/store";

export type AudioSettings = {
  master: number;
  music: number;
  sfx: number;
  ui: number;
  muted: boolean;
};

const STORAGE_KEY = "necro-crown:audio";

const DEFAULTS: AudioSettings = {
  master: 0.8,
  music: 0.6,
  sfx: 0.9,
  ui: 0.8,
  muted: false,
};

const clampVolume = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;

const load = (): AudioSettings => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return {
      master: clampVolume(saved.master, DEFAULTS.master),
      music: clampVolume(saved.music, DEFAULTS.music),
      sfx: clampVolume(saved.sfx, DEFAULTS.sfx),
      ui: clampVolume(saved.ui, DEFAULTS.ui),
      muted: typeof saved.muted === "boolean" ? saved.muted : DEFAULTS.muted,
    };
  } catch {
    return { ...DEFAULTS };
  }
};

/** Player volume preferences, remembered between visits. */
export const audioSettings = writable<AudioSettings>(
  typeof window === "undefined" ? { ...DEFAULTS } : load(),
);

if (typeof window !== "undefined") {
  audioSettings.subscribe((settings) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // storage unavailable: settings last for this visit only
    }
  });
}
