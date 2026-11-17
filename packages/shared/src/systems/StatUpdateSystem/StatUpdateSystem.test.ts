import { beforeEach, describe, expect, it } from "vitest";
import { addComponent, hasComponent } from "bitecs";
import {
  Armor,
  Damage,
  Health,
  MaxHealth,
  UpdateStatsRequest,
} from "../../components";
import { createUnitEntity } from "../../entities";
import { StatName, UnitName, type World } from "../../types";
import { createGameWorld } from "../../utils";
import { createHealthSystem } from "../HealthSystems";
import {
  createStatUpdateSystem,
  updateStatsByEid,
  updateUnitBaseStats,
} from "./StatUpdateSystem";

describe("StatUpdateSystem", () => {
  let world: World;
  let eid: number;
  const statUpdate = createStatUpdateSystem();

  beforeEach(() => {
    world = createGameWorld();
    eid = createUnitEntity(world, UnitName.Skeleton, 0, 0);
  });

  it("applies queued updates to base and current, then clears the request", () => {
    const armor = Armor.current[eid];
    updateStatsByEid(world, eid, [{ name: StatName.Armor, value: 2 }]);
    updateStatsByEid(world, eid, [{ name: StatName.Armor, value: 3 }]);
    statUpdate(world);

    expect(Armor.current[eid]).toBe(armor + 5);
    expect(Armor.base[eid]).toBe(armor + 5);
    expect(hasComponent(world, eid, UpdateStatsRequest)).toBe(false);
  });

  it("raising MaxHealth raises the health bar and heals by the raised amount", () => {
    const max = Health.max[eid];
    Health.current[eid] = max - 4;

    updateStatsByEid(world, eid, [{ name: StatName.MaxHealth, value: 10 }]);
    statUpdate(world);

    expect(MaxHealth.current[eid]).toBe(max + 10);
    expect(Health.max[eid]).toBe(max + 10);
    expect(Health.current[eid]).toBe(max - 4 + 10);
  });

  it("lowering MaxHealth trims health that no longer fits but never kills", () => {
    const max = Health.max[eid];

    updateStatsByEid(world, eid, [{ name: StatName.MaxHealth, value: -3 }]);
    statUpdate(world);
    expect(Health.max[eid]).toBe(max - 3);
    expect(Health.current[eid]).toBe(max - 3);

    updateStatsByEid(world, eid, [{ name: StatName.MaxHealth, value: -9999 }]);
    statUpdate(world);
    expect(Health.max[eid]).toBe(1);
    expect(Health.current[eid]).toBe(1);
  });

  it("a wounded unit can heal up to its upgraded maximum", () => {
    const max = Health.max[eid];
    updateStatsByEid(world, eid, [{ name: StatName.MaxHealth, value: 10 }]);
    statUpdate(world);

    addComponent(world, eid, Damage);
    Damage.amount[eid] = 1;
    createHealthSystem()(world);
    expect(Health.current[eid]).toBe(max + 9);
  });

  it("updateUnitBaseStats upgrades living units of that type and future ones", () => {
    const other = createUnitEntity(world, UnitName.Peasant, 50, 50);
    const max = Health.max[eid];
    const otherMax = Health.max[other];

    updateUnitBaseStats(world, UnitName.Skeleton, [
      { name: StatName.MaxHealth, value: 5 },
    ]);
    statUpdate(world);

    expect(Health.max[eid]).toBe(max + 5);
    expect(Health.current[eid]).toBe(max + 5);
    expect(Health.max[other]).toBe(otherMax);

    const later = createUnitEntity(world, UnitName.Skeleton, 10, 10);
    expect(Health.max[later]).toBe(max + 5);
    expect(Health.current[later]).toBe(max + 5);
  });
});
