import { Subject } from "rxjs";
import type { Faction, UnitName, Vector2 } from "../types";

export interface HitSplatEvent {
  amount: number;
  isCrit: number;
  position: Vector2;
  colorSet: "red" | "purple";
}

export type AttackResult = "hit" | "crit" | "miss";

/**
 * An attack reached its target (a melee swing landing or a projectile
 * arriving) and was rolled. Carries enough context for presentation (e.g. the
 * sound of a bone weapon on plate armor) without exposing entity ids, which
 * differ between server and client.
 */
export interface AttackEvent {
  /** null when the attacker is not a unit (e.g. the archer tower) */
  attacker: UnitName | null;
  /** null when the target is not a unit (e.g. a building) */
  target: UnitName | null;
  ranged: boolean;
  result: AttackResult;
  amount: number;
  position: Vector2;
}

/** A unit (anything with Health) died. */
export interface DeathEvent {
  /** null when the entity is not a unit (e.g. a building) */
  unit: UnitName | null;
  faction: Faction | null;
  position: Vector2;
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
  readonly attack$ = new Subject<AttackEvent>();
  readonly death$ = new Subject<DeathEvent>();
  readonly gameOver$ = new Subject<GameOverEvent>();

  destroy() {
    this.hitSplat$.complete();
    this.attack$.complete();
    this.death$.complete();
    this.gameOver$.complete();
  }
}
