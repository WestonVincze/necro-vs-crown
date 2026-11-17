import { describe, expect, it } from "vitest";
import { addComponent, addEntity, getAllEntities, query } from "bitecs";
import { Position } from "../components";
import { createGameWorld, destroyGameWorld, stepWorldTime } from "./World";

describe("createGameWorld", () => {
  it("never hands the same entity id to two worlds", () => {
    const a = createGameWorld();
    const b = createGameWorld();

    const idsA = Array.from({ length: 50 }, () => addEntity(a));
    const idsB = Array.from({ length: 50 }, () => addEntity(b));

    expect(idsA.filter((id) => idsB.includes(id))).toEqual([]);

    destroyGameWorld(a);
    destroyGameWorld(b);
  });

  it("keeps component data and queries of concurrent worlds isolated", () => {
    const a = createGameWorld();
    const b = createGameWorld();

    const eidA = addEntity(a);
    addComponent(a, eidA, Position);
    Position.x[eidA] = 111;

    const eidB = addEntity(b);
    addComponent(b, eidB, Position);
    Position.x[eidB] = 222;

    expect(Position.x[eidA]).toBe(111);
    expect(Position.x[eidB]).toBe(222);
    expect([...query(a, [Position])]).toEqual([eidA]);
    expect([...query(b, [Position])]).toEqual([eidB]);

    destroyGameWorld(a);
    destroyGameWorld(b);
  });

  it("releases its entities when destroyed without touching other worlds", () => {
    const a = createGameWorld();
    const b = createGameWorld();
    addEntity(a);
    const eidB = addEntity(b);

    destroyGameWorld(a);

    expect([...getAllEntities(b)]).toEqual([eidB]);
    destroyGameWorld(b);
  });

  it("advances time by exactly one fixed step", () => {
    const world = createGameWorld();
    stepWorldTime(world, 16);
    stepWorldTime(world, 16);
    expect(world.time.delta).toBe(16);
    expect(world.time.elapsed).toBe(32);
    destroyGameWorld(world);
  });
});
