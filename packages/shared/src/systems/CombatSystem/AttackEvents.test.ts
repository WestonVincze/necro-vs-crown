import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addComponent, query, removeComponent } from "bitecs";
import {
  AttackCooldown,
  Bones,
  Collider,
  Damage,
  Dead,
  Position,
  Projectile,
} from "../../components";
import { createUnitEntity } from "../../entities";
import type { AttackEvent, DeathEvent } from "../../events";
import { CombatTarget } from "../../relations";
import { Faction, UnitName, type World } from "../../types";
import * as utils from "../../utils";
import { createGameWorld } from "../../utils";
import { createProjectileCollisionSystem } from "../CollisionSystems";
import { createDeathSystem } from "../DeathSystem";
import { createHealthSystem } from "../HealthSystems";
import { attackEntity, createCombatSystem } from "./CombatSystem";

describe("attack and death events", () => {
  let world: World;
  let attacks: AttackEvent[];

  beforeEach(() => {
    world = createGameWorld();
    attacks = [];
    world.gameEvents.attack$.subscribe((e) => attacks.push(e));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** an attacker with its attack ready, targeting `target` */
  const readyToAttack = (attacker: number, target: number) => {
    removeComponent(world, attacker, AttackCooldown);
    addComponent(world, attacker, CombatTarget(target));
  };

  it("reports who hit whom, and with what result", () => {
    vi.spyOn(utils, "rollToHit").mockReturnValue(true);
    const target = createUnitEntity(world, UnitName.Paladin, 40, 60);

    attackEntity(world, target, 0, 7, {
      attacker: UnitName.Skeleton,
      ranged: false,
      isCrit: false,
    });

    expect(attacks).toEqual([
      {
        attacker: UnitName.Skeleton,
        target: UnitName.Paladin,
        ranged: false,
        result: "hit",
        amount: 7,
        position: { x: 40, y: 60 },
      },
    ]);
  });

  it("reports a miss when the attack does not connect, even if it would have crit", () => {
    vi.spyOn(utils, "rollToHit").mockReturnValue(false);
    const target = createUnitEntity(world, UnitName.Peasant, 0, 0);

    attackEntity(world, target, 0, 12, {
      attacker: UnitName.Skeleton,
      ranged: false,
      isCrit: true,
    });

    expect(attacks[0].result).toBe("miss");
    expect(Damage.isCrit[target]).toBe(0);
  });

  it("flags critical hits on the damage so hitsplats show them, without leaking into later damage", () => {
    vi.spyOn(utils, "rollToHit").mockReturnValue(true);
    const target = createUnitEntity(world, UnitName.Guard, 0, 0);
    const splats: number[] = [];
    world.gameEvents.hitSplat$.subscribe((e) => splats.push(e.isCrit));
    const health = createHealthSystem();

    attackEntity(world, target, 0, 12, {
      attacker: UnitName.Skeleton,
      ranged: false,
      isCrit: true,
    });
    expect(attacks[0].result).toBe("crit");
    health(world);

    // e.g. spell damage, which adds Damage directly
    addComponent(world, target, Damage);
    Damage.amount[target] = 1;
    health(world);

    expect(splats).toEqual([1, 0]);
  });

  it("melee attacks from the combat system carry the attacker's unit and crit", () => {
    vi.spyOn(utils, "rollToHit").mockReturnValue(true);
    vi.spyOn(utils, "rollAttackDamage").mockReturnValue({
      damage: 9,
      isCrit: true,
    });
    const skeleton = createUnitEntity(world, UnitName.Skeleton, 0, 0);
    const guard = createUnitEntity(world, UnitName.Guard, 10, 0);
    readyToAttack(skeleton, guard);

    createCombatSystem()(world);

    expect(attacks).toHaveLength(1);
    expect(attacks[0]).toMatchObject({
      attacker: UnitName.Skeleton,
      target: UnitName.Guard,
      ranged: false,
      result: "crit",
      amount: 9,
    });
  });

  it("projectiles report who fired them when they land, not when they are fired", () => {
    vi.spyOn(utils, "rollToHit").mockReturnValue(true);
    vi.spyOn(utils, "rollAttackDamage").mockReturnValue({
      damage: 5,
      isCrit: false,
    });
    const archer = createUnitEntity(world, UnitName.Archer, 0, 0);
    const skeleton = createUnitEntity(world, UnitName.Skeleton, 60, 0);
    readyToAttack(archer, skeleton);

    createCombatSystem()(world);
    const [arrow] = query(world, [Projectile]);
    expect(Projectile.sourceUnit[arrow]).toBe(UnitName.Archer);
    expect(attacks).toHaveLength(0);

    // move the arrow's collider onto the skeleton's
    Position.x[arrow] =
      Position.x[skeleton] +
      Collider.offsetX[skeleton] -
      Collider.offsetX[arrow];
    Position.y[arrow] =
      Position.y[skeleton] +
      Collider.offsetY[skeleton] -
      Collider.offsetY[arrow];
    createProjectileCollisionSystem()(world);

    expect(attacks).toHaveLength(1);
    expect(attacks[0]).toMatchObject({
      attacker: UnitName.Archer,
      target: UnitName.Skeleton,
      ranged: true,
      result: "hit",
    });
  });

  it("emits death$ for units, but not for bones or projectiles", () => {
    const deaths: DeathEvent[] = [];
    world.gameEvents.death$.subscribe((e) => deaths.push(e));
    const deathSystem = createDeathSystem(world);

    const peasant = createUnitEntity(world, UnitName.Peasant, 30, 40);
    addComponent(world, peasant, Dead);
    deathSystem(world);

    // the peasant left bones behind; clearing them away must stay silent
    const bones = query(world, [Bones]);
    expect(bones.length).toBe(1);
    addComponent(world, bones[0], Dead);
    deathSystem(world);

    expect(deaths).toEqual([
      {
        unit: UnitName.Peasant,
        faction: Faction.Crown,
        position: { x: Position.x[peasant], y: Position.y[peasant] },
      },
    ]);
  });
});
