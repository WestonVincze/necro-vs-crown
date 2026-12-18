import type { MusicTrack } from "./types";

/**
 * Background music. Files go in `packages/client/static/music/`.
 * A track that is missing is skipped with a console warning.
 */
export const MUSIC: Record<string, MusicTrack> = {
  menu: { file: "menu.ogg", volume: 0.8 },
  game: { file: "game.ogg", volume: 0.7 },
};

export type MusicId = keyof typeof MUSIC;
