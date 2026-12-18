import type { Faction, UnitName } from "../types";

export const RangedUnit = {
  projectileType: [] as number[],
  spawnPositionOffsetX: [] as number[],
  spawnPositionOffsetY: [] as number[],
};

export const Projectile = {
  attackBonus: [] as number[],
  damage: [] as number[],
  isCrit: [] as number[],
  /** the unit that fired it (null for non-units like the archer tower) */
  sourceUnit: [] as (UnitName | null)[],
};

/** EFFECTS */

/** when damage is dealt, heal a percentage back (0-1) */
export const LifeSteal = { amount: [] as number[] };

/** when damage is dealt, apply knockback */
export const Knockback = { force: [] as number[] };

export const Stunned = { duration: [] as number[] };

/** on death, send out AoE explosion */
export const ExplodeOnDeath = {
  faction: [] as Faction[],
  damage: [] as number[],
  radius: [] as number[],
};
