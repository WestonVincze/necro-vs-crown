import {
  addComponent,
  addComponents,
  addEntity,
  entityExists,
  query,
} from "bitecs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  Bones,
  Crown,
  Dead,
  ExpReward,
  Necro,
  Player,
  Position,
  UnitMeta,
} from "../../components";
import type { GameOverEvent } from "../../events";
import { Faction, UnitName, type World } from "../../types";
import { createGameWorld } from "../../utils";
import { createDeathSystem } from "./DeathSystem";

describe("DeathSystem", () => {
  let world: World;
  let deathSystem: (world: World) => World;
  let eid: number;

  beforeEach(() => {
    world = createGameWorld();
    deathSystem = createDeathSystem(world);
    eid = addEntity(world);
    addComponent(world, eid, Dead);
  });

  it("removes [Dead] entities", () => {
    expect(entityExists(world, eid)).toBe(true);
    deathSystem(world);
    expect(entityExists(world, eid)).toBe(false);
  });

  it("adds the [ExpReward] of the dead to the shared experience pool", () => {
    addComponent(world, eid, ExpReward);
    ExpReward.amount[eid] = 50;

    deathSystem(world);

    expect(world.experience).toBe(50);
  });

  it("creates [Bones] when a [Crown] unit dies", () => {
    addComponents(world, eid, [Crown, Position]);
    Position.x[eid] = 50;
    Position.y[eid] = 50;

    deathSystem(world);

    const bones = query(world, [Bones]);
    expect(bones.length).toBe(1);
    expect(Position.x[bones[0]]).toBe(50);
    expect(Position.y[bones[0]]).toBe(50);
  });

  it("raises a skeleton instead when configured to", () => {
    const system = createDeathSystem(world, { crownRemains: "skeleton" });
    addComponents(world, eid, [Crown, Position]);

    system(world);

    expect(query(world, [Bones]).length).toBe(0);
    const [skeleton] = query(world, [Necro, UnitMeta]);
    expect(UnitMeta.name[skeleton]).toBe(UnitName.Skeleton);
  });

  it("handles multiple deaths at once", () => {
    const entities: number[] = [];
    for (let i = 0; i < 100; i++) {
      const entity = addEntity(world);
      entities.push(entity);
      addComponents(world, entity, [Dead, ExpReward]);
      ExpReward.amount[entity] = 10;
    }

    deathSystem(world);

    for (const entity of entities) {
      expect(entityExists(world, entity)).toBe(false);
    }
    expect(world.experience).toBe(1000);
  });

  it("ends the game in favour of the other faction when a [Player] dies", () => {
    const events: GameOverEvent[] = [];
    world.gameEvents.gameOver$.subscribe((e) => events.push(e));

    const player = addEntity(world);
    addComponents(world, player, [Player, Necro]);
    addComponent(world, player, Dead);

    deathSystem(world);

    expect(events.length).toBe(1);
    expect(events[0].winner).toBe(Faction.Crown);
  });
});
