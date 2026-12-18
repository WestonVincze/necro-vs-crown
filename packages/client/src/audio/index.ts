import { AudioEngine } from "./AudioEngine";
import { MusicPlayer } from "./MusicPlayer";
import { MUSIC } from "./music";
import { audioSettings } from "./settings";
import { SOUNDS } from "./sounds";
import type { PlayOptions, SoundHandle } from "./types";

type AudioSingletons = {
  engine: AudioEngine;
  music: MusicPlayer;
  teardown: () => void;
};

/**
 * One engine and one music player for the whole app. They survive hot module
 * reloads in development, so editing code doesn't stack up extra audio
 * contexts or a second copy of the music.
 */
const createSingletons = (): AudioSingletons => {
  const engine = new AudioEngine();
  const music = new MusicPlayer(engine);
  const removeListeners = engine.installUnlockListeners();

  const unsubscribe = audioSettings.subscribe((settings) => {
    engine.setBusVolume("master", settings.master);
    engine.setBusVolume("music", settings.music);
    engine.setBusVolume("sfx", settings.sfx);
    engine.setBusVolume("ui", settings.ui);
    engine.setMuted(settings.muted);
  });

  return {
    engine,
    music,
    teardown: () => {
      unsubscribe();
      removeListeners();
    },
  };
};

const hot = import.meta.hot;
const singletons: AudioSingletons =
  (hot?.data.audio as AudioSingletons | undefined) ?? createSingletons();
if (hot) hot.data.audio = singletons;

// definitions are re-registered on every reload so edits to them apply live
singletons.engine.register(SOUNDS);
singletons.music.register(MUSIC);

export const audio = singletons.engine;
export const music = singletons.music;

const reportedMissing = new Set<string>();

/**
 * Plays the first sound in `candidates` that has files. In development, logs
 * once per id when the most specific sound was not available, so it is clear
 * which recordings the game is asking for.
 */
export const playCue = (
  candidates: readonly string[],
  options?: PlayOptions,
): SoundHandle | null => {
  if (import.meta.env.DEV && candidates.length > 0) {
    const wanted = candidates[0];
    if (!audio.isPlayable(wanted) && !reportedMissing.has(wanted)) {
      reportedMissing.add(wanted);
      const used = candidates.find((id) => audio.isPlayable(id));
      console.info(
        `[audio] no sound for "${wanted}"${used ? `, using "${used}"` : ""}`,
      );
    }
  }
  return audio.playFirst(candidates, options);
};

export * from "./types";
export * from "./context";
export { audioSettings } from "./settings";
export { FootstepTracker } from "./FootstepTracker";
