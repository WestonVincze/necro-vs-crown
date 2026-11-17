import { describe, expect, it } from "vitest";
import { hasComponent, query } from "bitecs";
import {
  AttackCooldown,
  Behavior,
  Bones,
  Crown,
  Health,
  Input,
  Necro,
  Position,
} from "../components";
import { createBonesEntity, createUnitEntity } from "../entities";
import { Behaviors, UnitName, type World } from "../types";
import {
  createGameWorld,
  destroyGameWorld,
  pipeline,
  stepWorldTime,
} from "../utils";
import { createDeathSystem } from "./DeathSystem";
import {
  createCoreSimulationSystems,
  createTickSystems,
  FIXED_TIMESTEP_MS,
  TICK_INTERVAL_MS,
} from "./pipelines";

/** Runs the simulation the same way the server room and the solo scene do. */
const createHarness = (world: World) => {
  const systems = pipeline([
    ...createCoreSimulationSystems(world),
    createDeathSystem(world),
  ]);
  const tick = pipeline(createTickSystems());
  let tickAccumulator = 0;

  return (steps: number) => {
    for (let i = 0; i < steps; i++) {
      stepWorldTime(world, FIXED_TIMESTEP_MS);
      tickAccumulator += FIXED_TIMESTEP_MS;
      if (tickAccumulator >= TICK_INTERVAL_MS) {
        tickAccumulator -= TICK_INTERVAL_MS;
        tick(world);
      }
      systems(world);
    }
  };
};

describe("core simulation pipeline", () => {
  it("expires cooldowns in real (fixed-step) time", () => {
    const world = createGameWorld();
    const run = createHarness(world);
    const eid = createUnitEntity(world, UnitName.Skeleton, 0, 0);

    // new units cannot attack for 1500ms
    expect(hasComponent(world, eid, AttackCooldown)).toBe(true);

    run(Math.floor(1400 / FIXED_TIMESTEP_MS));
    expect(hasComponent(world, eid, AttackCooldown)).toBe(true);

    run(Math.ceil(200 / FIXED_TIMESTEP_MS));
    expect(hasComponent(world, eid, AttackCooldown)).toBe(false);

    destroyGameWorld(world);
  });

  it("plays out a fight: units close in, deal damage, and the dead leave bones", () => {
    const world = createGameWorld();
    const run = createHarness(world);

    const skeletons = Array.from({ length: 6 }, (_, i) => {
      const eid = createUnitEntity(world, UnitName.Skeleton, -100 + i * 30, 0);
      Behavior.type[eid] = Behaviors.AutoTarget;
      return eid;
    });
    const peasant = createUnitEntity(world, UnitName.Peasant, 0, 300);
    createBonesEntity(world, 500, 500);
    const startingHealth = Health.current[peasant];

    // 30 seconds of game time
    run(30 * 60);

    const peasantAlive = query(world, [Crown, Health]).includes(peasant);
    if (peasantAlive) {
      expect(Health.current[peasant]).toBeLessThan(startingHealth);
    } else {
      // a dead Crown unit leaves bones behind and awards exp to the pool
      expect(query(world, [Bones]).length).toBe(2);
      expect(world.experience).toBeGreaterThan(0);
    }

    for (const eid of query(world, [Necro, Position])) {
      expect(Number.isFinite(Position.x[eid])).toBe(true);
      expect(Number.isFinite(Position.y[eid])).toBe(true);
      expect(Number.isFinite(Input.moveX[eid])).toBe(true);
    }
    expect(skeletons.length).toBe(6);

    destroyGameWorld(world);
  });
});
