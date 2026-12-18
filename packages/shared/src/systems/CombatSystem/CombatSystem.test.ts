import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addComponent,
  addComponents,
  addEntity,
  createWorld,
  entityExists,
  hasComponent,
  query,
  removeComponent,
} from "bitecs";
import { createCombatSystem } from "./CombatSystem";
import {
  Armor,
  AttackCooldown,
  AttackRange,
  AttackSpeed,
  Damage,
  Health,
  MaxHit,
  Position,
  Projectile,
  RangedUnit,
} from "../../components";
import { CombatTarget } from "../../relations";
import * as utils from "../../utils";

describe("Combat System and helpers", () => {
  describe("CombatSystem", () => {
    let world: World;
    let attacker: number;
    let combatSystem: (world: World) => World;

    const consoleWarnSpy = vi.spyOn(console, "warn");
    const checkIfWithinDistanceSpy = vi.spyOn(utils, "checkIfWithinDistance");
    const rollDamageSpy = vi.spyOn(utils, "rollAttackDamage");

    beforeEach(() => {
      world = createWorld();
      world.time = { delta: 0, elapsed: 0, then: performance.now() };
      attacker = addEntity(world);
      combatSystem = createCombatSystem();

      addComponent(world, attacker, AttackSpeed);
      AttackSpeed.base[attacker] = 1;
      AttackSpeed.current[attacker] = 1;

      addComponent(world, attacker, AttackRange);
      AttackRange.base[attacker] = 1;
      AttackRange.current[attacker] = 1;

      addComponent(world, attacker, MaxHit);
      MaxHit.base[attacker] = 5;
      MaxHit.current[attacker] = 5;

      addComponent(world, attacker, Position);
      Position.x[attacker] = 0;
      Position.y[attacker] = 0;

      vi.clearAllMocks();
    });

    afterEach(() => {
      // resetGlobals();
    });

    it("calls each of the helper functions", () => {
      const target = addEntity(world);
      addComponent(world, target, Position);
      Position.x[target] = 0;
      Position.y[target] = 0;
      addComponent(world, attacker, CombatTarget(target));

      combatSystem(world);

      expect(checkIfWithinDistanceSpy).toHaveBeenCalledOnce();
      expect(rollDamageSpy).toHaveBeenCalledOnce();
    });

    it("adds AttackCooldown when an attack is made", () => {
      const target = addEntity(world);
      addComponents(world, target, [Position, Armor, Health]);
      Position.x[target] = 0;
      Position.y[target] = 0;
      addComponent(world, attacker, CombatTarget(target));

      combatSystem(world);

      expect(hasComponent(world, attacker, AttackCooldown)).toBe(true);
    });

    it("displays a warning if the target entity does not exist", () => {
      const fake_entity = 5;
      expect(entityExists(world, fake_entity)).toBe(false);

      expect(() =>
        addComponent(world, attacker, CombatTarget(fake_entity)),
      ).toThrowError(
        new Error(
          "Cannot add component - entity 5 does not exist in the world.",
        ),
      );
    });

    it("creates a projectile if the attacker is a RangedUnit", () => {
      const target = addEntity(world);
      addComponents(world, target, [Armor, Health]);
      addComponent(world, attacker, CombatTarget(target));

      combatSystem(world);

      expect(query(world, [Projectile]).length).toBe(0);

      removeComponent(world, attacker, AttackCooldown);
      addComponent(world, attacker, RangedUnit);

      combatSystem(world);

      expect(query(world, [Projectile]).length).toBe(1);
    });

    it("adds Damage component and amount when an attack is rolled", () => {
      const MOCK_DAMAGE = 5;
      rollDamageSpy.mockReturnValue({ damage: MOCK_DAMAGE, isCrit: false });
      const target = addEntity(world);
      addComponent(world, attacker, CombatTarget(target));

      addComponents(world, target, [Armor, Health]);
      Armor.current[target] = 0;

      combatSystem(world);

      expect(hasComponent(world, target, Damage)).toBe(true);
      expect(Damage.amount[target]).toBe(MOCK_DAMAGE);
    });
  });
});
