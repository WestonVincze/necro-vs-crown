import type { Faction, Upgrade } from "@necro-crown/shared";
import { writable } from "svelte/store";

/**
 * The single event/state layer between a running game and the Svelte UI.
 * Game code writes to these stores; components only read them (and call the
 * callbacks they carry).
 */

/** An upgrade round is waiting for this player to pick one of the options. */
type UpgradeEvent = {
  options: Upgrade[];
  /** time left to choose in ms, or null when there is no time limit (solo) */
  duration: number | null;
  onSelect: (optionId: string) => void;
};

type GameOverEvent = {
  winner: Faction;
  time: number;
  reason?: "defeat" | "forfeit";
};

/** Versus: a player lost connection and the match is on hold. */
type PlayerDroppedEvent = {
  faction: Faction;
  /** true once the wait has been long enough that this player may end the match */
  canDecide: boolean;
  onEndGame: () => void;
  onKeepWaiting: () => void;
};

export const pendingUpgrade = writable<UpgradeEvent | null>(null);

export const isPaused = writable(false);

export const gameOver = writable<GameOverEvent | null>(null);

export const droppedPlayer = writable<PlayerDroppedEvent | null>(null);

/** Versus: our own connection is gone and automatic reconnection gave up. */
export const connectionLost = writable(false);

/** Toggled with the backtick key while a game is running. */
export const debugMode = writable(false);

// Systems check this every frame, so keep a plain mirror of the store value.
let debugEnabled = false;
debugMode.subscribe((value) => (debugEnabled = value));
export const isDebugMode = () => debugEnabled;

/** Clears everything a finished (or abandoned) game may have left behind. */
export const resetGameStores = () => {
  pendingUpgrade.set(null);
  isPaused.set(false);
  gameOver.set(null);
  droppedPlayer.set(null);
  connectionLost.set(false);
  debugMode.set(false);
};
