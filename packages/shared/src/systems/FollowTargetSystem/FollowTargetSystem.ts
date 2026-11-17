import {
  query,
  getRelationTargets,
  observe,
  onRemove,
  hasComponent,
} from "bitecs";
import pkg from "pathfinding";
const { AStarFinder, DiagonalMovement, Util } = pkg;
import {
  AttackRange,
  GridCell,
  Input,
  Position,
  RangedUnit,
  Velocity,
} from "../../components";
import { MoveTarget } from "../../relations";
import {
  areVectorsIdentical,
  getGridCellFromEid,
  getPositionFromEid,
  getPositionFromGridCell,
  isWithinOneGridCell,
} from "../../utils";
import { type World } from "../../types";

/** how long (ms of world time) to wait before retrying a search that found no path */
const FAILED_PATH_RETRY_MS = 500;

export type FollowTargetSystemOptions = {
  /**
   * Called when an entity's path is (re)calculated, and with `null` when the
   * path is dropped. Intended for debug rendering only.
   */
  onPathChanged?: (eid: number, path: number[][] | null) => void;
};

/**
 * Steers entities toward their [MoveTarget] by writing to [Input].
 * - within one grid cell of the target (or ranged): move straight at it until in [AttackRange]
 * - otherwise: follow an A* path across `world.grid`
 */
export const createFollowTargetSystem = (
  world: World,
  { onPathChanged }: FollowTargetSystemOptions = {},
) => {
  const followTargetQuery = (world: World) =>
    query(world, [
      Position,
      GridCell,
      Input,
      Velocity,
      MoveTarget("*"),
      AttackRange,
    ]);

  const finder = new AStarFinder({
    diagonalMovement: DiagonalMovement.Always,
  });

  const pathsByEntityId = new Map<number, number[][]>();
  /** world time before which a failed search must not be retried */
  const retryAtByEntityId = new Map<number, number>();

  const followTargetExitQueue: number[] = [];
  observe(
    world,
    onRemove(Position, GridCell, Input, Velocity, MoveTarget("*"), AttackRange),
    (eid) => followTargetExitQueue.push(eid),
  );

  return (world: World) => {
    const entities = followTargetQuery(world);
    for (const eid of entities) {
      const position = getPositionFromEid(eid);
      const gridCell = getGridCellFromEid(eid);

      const targetEid = getRelationTargets(world, eid, MoveTarget)[0];
      const targetGridCell = getGridCellFromEid(targetEid);

      let followForce = { x: 0, y: 0 };

      const path = pathsByEntityId.get(eid);

      // if both entities share grid coordinates then the follow force should target the entity, not the grid
      if (
        hasComponent(world, eid, RangedUnit) ||
        isWithinOneGridCell(gridCell, targetGridCell)
      ) {
        const targetPosition = getPositionFromEid(targetEid);
        const direction = {
          x: targetPosition.x - position.x,
          y: targetPosition.y - position.y,
        };

        if (direction.x !== 0 || direction.y !== 0) {
          const length = Math.sqrt(direction.x ** 2 + direction.y ** 2);
          // stop movement if target is close enough
          if (length > AttackRange.current[eid]) {
            followForce = { x: direction.x / length, y: direction.y / length };
          }
        }
      }
      // check if we are already at the target position
      else if (
        !areVectorsIdentical(gridCell, targetGridCell) &&
        world.grid.isWalkableAt(targetGridCell.x, targetGridCell.y)
      ) {
        // find a new path if no path exits, no steps remain, or the target position changed since initial calculation
        if (
          !path ||
          path.length === 0 ||
          path[path.length - 1][0] !== targetGridCell.x ||
          path[path.length - 1][1] !== targetGridCell.y
        ) {
          const now = world.time?.elapsed ?? 0;
          if ((retryAtByEntityId.get(eid) ?? 0) > now) {
            Input.moveX[eid] = 0;
            Input.moveY[eid] = 0;
            continue;
          }

          // A* writes search state onto the grid's nodes, so it needs its own copy
          const newPath = finder.findPath(
            gridCell.x,
            gridCell.y,
            targetGridCell.x,
            targetGridCell.y,
            world.grid.clone(),
          );

          if (newPath.length === 0) {
            // unreachable targets would otherwise run a full search every step
            retryAtByEntityId.set(eid, now + FAILED_PATH_RETRY_MS);
            pathsByEntityId.delete(eid);
            onPathChanged?.(eid, null);
            Input.moveX[eid] = 0;
            Input.moveY[eid] = 0;
            continue;
          }

          // smoothing only reads walkability, so the live grid is safe to use
          const smoothPath = Util.smoothenPath(world.grid, newPath);
          pathsByEntityId.set(eid, smoothPath);
          retryAtByEntityId.delete(eid);
          onPathChanged?.(eid, smoothPath);
        } else {
          const nextGridCell = { x: path[0][0], y: path[0][1] };
          const nextPosition = getPositionFromGridCell(nextGridCell);

          const direction = {
            x: nextPosition.x - position.x,
            y: nextPosition.y - position.y,
          };

          if (direction.x !== 0 || direction.y !== 0) {
            const length = Math.sqrt(direction.x ** 2 + direction.y ** 2);
            followForce = { x: direction.x / length, y: direction.y / length };
          }

          // get the next point of our path if we are at the next point
          if (
            Math.abs(gridCell.x - nextGridCell.x) < 1 &&
            Math.abs(gridCell.y - nextGridCell.y) < 1
          ) {
            path.shift();
          }
        }
      }

      Input.moveX[eid] = followForce.x;
      Input.moveY[eid] = followForce.y;
    }

    const followTargetsExited = followTargetExitQueue.splice(0);
    for (const eid of followTargetsExited) {
      Input.moveX[eid] = 0;
      Input.moveY[eid] = 0;
      pathsByEntityId.delete(eid);
      retryAtByEntityId.delete(eid);
      onPathChanged?.(eid, null);
    }

    return world;
  };
};
