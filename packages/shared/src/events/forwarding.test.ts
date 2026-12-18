import { describe, expect, it } from "vitest";
import { GameEvents, type AttackEvent, type DeathEvent } from "./GameEvents";
import {
  createGameEventRecorder,
  replayGameEvents,
  type ForwardedGameEvent,
} from "./forwarding";
import { Faction, UnitName } from "../types";

const attack: AttackEvent = {
  attacker: UnitName.Skeleton,
  target: UnitName.Paladin,
  ranged: false,
  result: "hit",
  amount: 4,
  position: { x: 1, y: 2 },
};
const death: DeathEvent = {
  unit: UnitName.Paladin,
  faction: Faction.Crown,
  position: { x: 1, y: 2 },
};

describe("game event forwarding", () => {
  it("records events in order and replays them on another bus", () => {
    const server = new GameEvents();
    const recorder = createGameEventRecorder(server);

    server.attack$.next(attack);
    server.hitSplat$.next({
      amount: 4,
      isCrit: 0,
      position: { x: 1, y: 2 },
      colorSet: "red",
    });
    server.death$.next(death);

    // survives the trip over the network
    const batch = JSON.parse(JSON.stringify(recorder.drain()));
    expect(batch.map((e: ForwardedGameEvent) => e.type)).toEqual([
      "attack",
      "hitSplat",
      "death",
    ]);
    expect(recorder.drain()).toEqual([]);

    const client = new GameEvents();
    const received: string[] = [];
    client.attack$.subscribe((e) => received.push(`attack:${e.target}`));
    client.hitSplat$.subscribe((e) => received.push(`hitSplat:${e.amount}`));
    client.death$.subscribe((e) => received.push(`death:${e.unit}`));

    replayGameEvents(client, batch);
    expect(received).toEqual(["attack:Paladin", "hitSplat:4", "death:Paladin"]);
  });

  it("stops recording once disposed and ignores malformed batches", () => {
    const server = new GameEvents();
    const recorder = createGameEventRecorder(server);
    recorder.dispose();
    server.attack$.next(attack);
    expect(recorder.drain()).toEqual([]);

    const client = new GameEvents();
    expect(() =>
      replayGameEvents(client, [{ type: "nope" } as never, null as never]),
    ).not.toThrow();
    expect(() => replayGameEvents(client, "garbage" as never)).not.toThrow();
  });
});
