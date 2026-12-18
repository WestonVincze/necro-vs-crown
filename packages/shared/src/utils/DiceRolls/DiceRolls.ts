export const rollDice = (sides: number, bonus = 0) => {
  return Math.floor(Math.random() * (sides - 1)) + 1 + bonus;
};

export const rollToHit = (difficulty: number, bonus = 0) => {
  return rollDice(20, bonus) >= difficulty;
};

export const rollToCrit = (critChance: number) => {
  return rollDice(100) + critChance >= 100;
};

export type DamageRoll = {
  damage: number;
  /** true when the crit multiplier was applied */
  isCrit: boolean;
};

/** Rolls an attack's damage, reporting whether it was a critical hit. */
export const rollAttackDamage = (
  maxHit: number,
  damageBonus: number,
  critChance?: number,
  critDamage: number = 1,
): DamageRoll => {
  const damage = rollDice(maxHit, damageBonus);

  if (damage > 0 && critChance && rollToCrit(critChance)) {
    return { damage: damage * critDamage, isCrit: true };
  }

  return { damage, isCrit: false };
};

export const rollDamage = (
  maxHit: number,
  damageBonus: number,
  critChance?: number,
  critDamage: number = 1,
): number =>
  rollAttackDamage(maxHit, damageBonus, critChance, critDamage).damage;
