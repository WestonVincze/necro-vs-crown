import { query, hasComponent, removeEntity, observe, onAdd } from "bitecs";
import { createBonesEntity, createUnitEntity } from "../../entities";
import {
  Crown,
  Dead,
  ExpReward,
  Necro,
  Player,
  Position,
  Health,
  UnitMeta,
} from "../../components";
import { Faction, UnitName, type World } from "../../types";

export type DeathSystemOptions = {
  /** what a dead Crown unit leaves behind (default: "bones") */
  crownRemains?: "bones" | "skeleton";
};

/**
 * Resolves [Dead] entities: emits `gameOver$` when a [Player] dies, leaves
 * remains for Crown units, awards exp and finally removes the entity.
 */
export const createDeathSystem = (
  world: World,
  { crownRemains = "bones" }: DeathSystemOptions = {},
) => {
  // death "effects" occur before the entity is deleted
  const deadPlayerQueue: number[] = [];

  observe(world, onAdd(Dead, Player), (eid) => deadPlayerQueue.push(eid));

  return (world: World) => {
    const deadPlayersEntered = deadPlayerQueue.splice(0);
    for (const eid of deadPlayersEntered) {
      world.gameEvents?.gameOver$.next({
        winner: hasComponent(world, eid, Necro) ? Faction.Crown : Faction.Necro,
        time: world.time?.elapsed ?? 0,
      });
    }

    for (const eid of query(world, [Dead])) {
      // only units die; bones and projectiles are just cleaned up
      if (
        hasComponent(world, eid, Health) &&
        hasComponent(world, eid, Position)
      ) {
        world.gameEvents?.death$.next({
          unit: hasComponent(world, eid, UnitMeta) ? UnitMeta.name[eid] : null,
          faction: hasComponent(world, eid, Necro)
            ? Faction.Necro
            : hasComponent(world, eid, Crown)
              ? Faction.Crown
              : null,
          position: { x: Position.x[eid], y: Position.y[eid] },
        });
      }

      // TODO: implement item drops
      if (hasComponent(world, eid, Crown)) {
        const x = Position.x[eid];
        const y = Position.y[eid];
        if (crownRemains === "skeleton") {
          createUnitEntity(world, UnitName.Skeleton, x, y);
        } else {
          createBonesEntity(world, x, y);
        }
      }

      if (hasComponent(world, eid, ExpReward)) {
        // every kill feeds the one experience pool that pays for upgrade rounds
        world.experience += ExpReward.amount[eid];
      }

      removeEntity(world, eid);
    }

    return world;
  };
};
