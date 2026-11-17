import {
  createEntityIndex,
  createWorld,
  deleteWorld,
  getAllEntities,
  removeEntity,
} from "bitecs";
import { Grid } from "pathfinding";
import { GameEvents } from "../events/GameEvents";
import { MAP_HEIGHT_TILES, MAP_WIDTH_TILES } from "../constants";
import type { NetworkType, StatOverrides, World } from "../types";

/**
 * Component stores are module-level arrays indexed by entity id, so they are
 * shared by every world in the process. Giving every world the same entity
 * index guarantees that no two worlds (e.g. two concurrent server rooms) are
 * ever handed the same id, which keeps their component data from colliding.
 */
const sharedEntityIndex = createEntityIndex();

export type GameWorldOptions = {
  networkType?: NetworkType;
  /** walkability matrix (0 = walkable). Defaults to a fully walkable map. */
  gridData?: number[][];
  unitUpgrades?: StatOverrides;
};

const createEmptyGridData = () =>
  Array.from({ length: MAP_HEIGHT_TILES }, () =>
    new Array<number>(MAP_WIDTH_TILES).fill(0),
  );

/** The only place a game world should be created (client, server and tests). */
export const createGameWorld = ({
  networkType = "offline",
  gridData,
  unitUpgrades = {},
}: GameWorldOptions = {}): World => {
  const world = createWorld(sharedEntityIndex) as unknown as World;
  world.time = { delta: 0, elapsed: 0, then: performance.now() };
  world.grid = new Grid(gridData ?? createEmptyGridData());
  world.gameEvents = new GameEvents();
  world.networkType = networkType;
  world.unitUpgrades = unitUpgrades;
  world.experience = 0;
  world.paused = false;
  return world;
};

/**
 * Releases every entity id back to the shared index and tears the world down.
 * Must be called when a room is disposed or a scene shuts down.
 */
export const destroyGameWorld = (world: World) => {
  world.gameEvents?.destroy();
  for (const eid of [...getAllEntities(world)]) {
    removeEntity(world, eid);
  }
  deleteWorld(world);
};

/** Advances world time by exactly one fixed simulation step. */
export const stepWorldTime = (world: World, stepMs: number) => {
  world.time.delta = stepMs;
  world.time.elapsed += stepMs;
  world.time.then = performance.now();
};
