import { observe, onRemove, query } from "bitecs";
import { Networked, Position, type World } from "@necro-crown/shared";

type Track = {
  /** progress (0-1) toward `to` the last time this entity was drawn */
  alpha: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
};

/** Moves larger than this are treated as teleports and applied instantly. */
const SNAP_DISTANCE = 400;
const MIN_INTERVAL_MS = 16;
const MAX_INTERVAL_MS = 250;

/**
 * Smooths the movement of server-owned entities.
 *
 * The server sends positions a few times per second. Rather than jumping to
 * each new value, every [Networked] entity glides from where it is currently
 * drawn to the latest server position over one send interval. The result is
 * written back to [Position], which on a versus client is purely
 * presentational, so sprites, health bars and effects all stay in agreement.
 *
 * Call `onStateUpdate()` right after applying a server state update, and run
 * `system` once per rendered frame before the render systems.
 */
export const createNetworkInterpolation = (world: World) => {
  const tracks = new Map<number, Track>();
  let lastUpdateAt = performance.now();
  let interval = 50;

  const removedQueue: number[] = [];
  observe(world, onRemove(Networked), (eid) => removedQueue.push(eid));

  const flushRemoved = () => {
    for (const eid of removedQueue.splice(0)) tracks.delete(eid);
  };

  const onStateUpdate = () => {
    flushRemoved();

    const now = performance.now();
    interval = Math.max(
      MIN_INTERVAL_MS,
      Math.min(MAX_INTERVAL_MS, now - lastUpdateAt),
    );
    lastUpdateAt = now;

    for (const eid of query(world, [Networked, Position])) {
      // the deserializer has just written the authoritative position
      const toX = Position.x[eid];
      const toY = Position.y[eid];
      const track = tracks.get(eid);

      if (!track) {
        tracks.set(eid, { alpha: 1, fromX: toX, fromY: toY, toX, toY });
        continue;
      }

      const alpha = track.alpha;
      // continue from wherever the entity is currently drawn
      const fromX = track.fromX + (track.toX - track.fromX) * alpha;
      const fromY = track.fromY + (track.toY - track.fromY) * alpha;
      const isTeleport =
        Math.abs(toX - fromX) > SNAP_DISTANCE ||
        Math.abs(toY - fromY) > SNAP_DISTANCE;

      track.fromX = isTeleport ? toX : fromX;
      track.fromY = isTeleport ? toY : fromY;
      track.toX = toX;
      track.toY = toY;
      track.alpha = 0;
    }
  };

  const system = (world: World) => {
    flushRemoved();

    const alpha = Math.min((performance.now() - lastUpdateAt) / interval, 1);

    for (const eid of query(world, [Networked, Position])) {
      const track = tracks.get(eid);
      // not part of a state update yet: leave the position it was created with
      if (!track) continue;

      track.alpha = alpha;
      Position.x[eid] = track.fromX + (track.toX - track.fromX) * alpha;
      Position.y[eid] = track.fromY + (track.toY - track.fromY) * alpha;
    }

    return world;
  };

  return { system, onStateUpdate };
};
