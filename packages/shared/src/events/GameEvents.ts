import { Subject } from "rxjs";
import type { Faction, Vector2 } from "../types";

export interface HitSplatEvent {
  amount: number;
  isCrit: number;
  position: Vector2;
  colorSet: "red" | "purple";
}

export interface GameOverEvent {
  winner: Faction;
  time: number;
}

/**
 * Game Events class
 * * must not interact with ECS state *
 * Per-world event bus: the bridge between the simulation and whatever is
 * hosting it (the client forwards these into Svelte stores, the server
 * broadcasts them to the room).
 */
export class GameEvents {
  readonly hitSplat$ = new Subject<HitSplatEvent>();
  readonly gameOver$ = new Subject<GameOverEvent>();

  destroy() {
    this.hitSplat$.complete();
    this.gameOver$.complete();
  }
}
