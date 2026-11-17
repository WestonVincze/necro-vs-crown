import { writable } from "svelte/store";
import type { Room } from "@colyseus/sdk";
import type { Faction } from "@necro-crown/shared";

type GameSession = {
  room: Room;
  faction: Faction;
};

export const pendingGameSession = writable<GameSession | null>(null);

/**
 * What is needed to get back into a match after the page is reloaded or the
 * browser is reopened. Kept until the match ends or is left on purpose.
 */
type SavedSession = {
  reconnectionToken: string;
  faction: Faction;
};

const STORAGE_KEY = "necro-crown:versus-session";

export const saveSession = (room: Room, faction: Faction) => {
  try {
    const session: SavedSession = {
      reconnectionToken: room.reconnectionToken,
      faction,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // storage unavailable: rejoining after a reload just won't be offered
  }
};

export const loadSavedSession = (): SavedSession | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as Partial<SavedSession>;
    if (typeof session.reconnectionToken !== "string" || !session.faction) {
      return null;
    }
    return session as SavedSession;
  } catch {
    return null;
  }
};

export const clearSavedSession = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to clear
  }
};
