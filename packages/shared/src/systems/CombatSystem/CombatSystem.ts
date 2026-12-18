import {
  addComponent,
  query,
  entityExists,
  getRelationTargets,
  hasComponent,
  Not,
} from "bitecs";
import {
  Armor,
  AttackBonus,
  AttackCooldown,
  AttackRange,
  AttackSpeed,
  CritChance,
  CritDamage,
  Crown,
  Damage,
  DamageBonus,
  Health,
  MaxHit,
  Necro,
  Position,
  Transform,
  RangedUnit,
  LifeSteal,
  Heal,
  Knockback,
  ExternalForce,
  Stunned,
  UnitMeta,
} from "../../components";
import {
  checkIfWithinDistance,
  getPositionFromEid,
  normalizeForce,
} from "../../utils";
import { CombatTarget } from "../../relations";
import { createProjectileEntity, ProjectileName } from "../../entities";
import { rollAttackDamage, rollToHit } from "../../utils";
import { type UnitName, type World } from "../../types";

/**
 * TODO: break down in more isolated systems
 * * AttackIntentSystem - checks cooldowns / attack speed and emits DamageEvent (with attack stats snapshotted)
 * * HitResolutionSystem - reads damageEvent, evaluates hit
 * * EffectSystem - handles effects and special cases
 * *
 */
export const createCombatSystem = () => {
  const attackerQuery = (world: World) =>
    query(world, [
      CombatTarget("*"),
      AttackSpeed,
      AttackRange,
      MaxHit,
      Position,
      Not(AttackCooldown),
    ]);

  return (world: World) => {
    for (const eid of attackerQuery(world)) {
      let wasAttackMade = false;
      const targetEid = getRelationTargets(world, eid, CombatTarget)[0];
      const attackerPosition = getPositionFromEid(eid);
      const targetPosition = getPositionFromEid(targetEid);

      // TODO: accommodate for actual dimensions of sprites?
      // ranged units will also need to consider LoS
      if (
        !checkIfWithinDistance(
          attackerPosition,
          targetPosition,
          AttackRange.current[eid] + 30,
        )
      )
        continue;

      const attackBonus = AttackBonus.current[eid];
      const maxHit = MaxHit.current[eid];
      const damageBonus = DamageBonus.current[eid];
      const critChance = CritChance.current[eid];
      const critDamage = CritDamage.current[eid];

      const { damage, isCrit } = rollAttackDamage(
        maxHit,
        damageBonus,
        critChance,
        critDamage,
      );
      const attackerUnit = hasComponent(world, eid, UnitMeta)
        ? UnitMeta.name[eid]
        : null;

      if (hasComponent(world, eid, RangedUnit)) {
        // TODO: store data for commonly used offsets or create helper functions
        targetPosition.y -= Transform.height[targetEid] / 2;
        // set spawn point of the projectile based on entity position and spawn position offset
        attackerPosition.x += RangedUnit.spawnPositionOffsetX[eid];
        attackerPosition.y += RangedUnit.spawnPositionOffsetY[eid];
        // pre-roll damage
        // create arrow entity -- check the ranged unit for the type of projectile it should instantiate
        createProjectileEntity(
          world,
          ProjectileName.Arrow,
          attackerPosition,
          targetPosition,
          attackBonus,
          damage,
          { unit: attackerUnit, isCrit },
        );
        wasAttackMade = true;
      } else {
        const amount = attackEntity(world, targetEid, attackBonus, damage, {
          attacker: attackerUnit,
          ranged: false,
          isCrit,
        });

        wasAttackMade = !(amount === -1);

        /** EFFECTS */
        /* LifeSteal */
        if (amount > 0 && hasComponent(world, eid, LifeSteal)) {
          addComponent(world, eid, Heal);
          Heal.amount[eid] = LifeSteal.amount[eid] * amount;
        }

        /* Knockback */
        if (
          amount > 0 &&
          hasComponent(world, eid, Knockback) &&
          !hasComponent(world, targetEid, ExternalForce)
        ) {
          const duration = 100;
          const force = normalizeForce({
            x: targetPosition.x - attackerPosition.x,
            y: targetPosition.y - attackerPosition.y,
          });
          addComponent(world, targetEid, ExternalForce);
          ExternalForce.duration[targetEid] = duration;
          ExternalForce.x[targetEid] = force.x * Knockback.force[eid];
          ExternalForce.y[targetEid] = force.y * Knockback.force[eid];

          addComponent(world, targetEid, Stunned);
          Stunned.duration[targetEid] = duration;
        }
      }

      if (!wasAttackMade) continue;
      addComponent(world, eid, AttackCooldown);
      // TODO: move AttackSpeed (and perhaps other cooldowns) to a tick based system?
      AttackCooldown.timeUntilReady[eid] = AttackSpeed.current[eid] * 200;
    }

    return world;
  };
};

export type AttackSource = {
  /** the attacking unit, or null when it is not a unit (e.g. the archer tower) */
  attacker: UnitName | null;
  ranged: boolean;
  /** whether `damage` already includes a critical hit multiplier */
  isCrit: boolean;
};

const UNKNOWN_SOURCE: AttackSource = {
  attacker: null,
  ranged: false,
  isCrit: false,
};

/**
 * If `targetEid` does not exist or does not have `Health` and `Armor` components the attack will not be rolled
 * Adds a `Damage` component to the target and emits `attack$` if the attack is rolled
 * @returns the damage dealt (0 on a miss), or -1 if no attack was rolled
 */
export const attackEntity = (
  world: World,
  targetEid: number,
  attackBonus: number,
  damage: number,
  source: AttackSource = UNKNOWN_SOURCE,
): number => {
  if (!entityExists(world, targetEid)) {
    console.warn(`Attack Failed: Target ${targetEid} does not exist.`);
    return -1;
  }

  // TODO: consider using a "targetQuery" to check for Armor and Health, then use targets.includes(targetEid) (potentially better performance)
  // alternatively, we could add an "AttackRoll" component to queue the attack and defer the rest of this logic to another system
  if (
    !hasComponent(world, targetEid, Armor) ||
    !hasComponent(world, targetEid, Health)
  ) {
    console.warn(
      `Attack Failed: Target ${targetEid} is missing Health or Armor.`,
    );
    return -1;
  }

  const amount = rollToHit(Armor.current[targetEid], attackBonus) ? damage : 0;
  const isCrit = source.isCrit && amount > 0;

  if (hasComponent(world, targetEid, Damage)) {
    Damage.amount[targetEid] += amount;
    if (isCrit) Damage.isCrit[targetEid] = 1;
  } else {
    addComponent(world, targetEid, Damage);
    Damage.amount[targetEid] = amount;
    Damage.isCrit[targetEid] = isCrit ? 1 : 0;
  }

  world.gameEvents?.attack$.next({
    attacker: source.attacker,
    target: hasComponent(world, targetEid, UnitMeta)
      ? UnitMeta.name[targetEid]
      : null,
    ranged: source.ranged,
    result: amount === 0 ? "miss" : isCrit ? "crit" : "hit",
    amount,
    position: { x: Position.x[targetEid], y: Position.y[targetEid] },
  });

  return amount;
};
