import { Not, query } from "bitecs";
import { Position, GridCell, Cursor } from "../../components";
import { getGridCellFromPosition, getPositionFromEid } from "../../utils";
import { type World } from "../../types";

/**
 * Keeps [GridCell] in sync with [Position].
 * [Cursor] entities are skipped: their GridCell is set directly by input.
 */
export const createGridSystem = () => {
  return (world: World) => {
    for (const eid of query(world, [Position, GridCell, Not(Cursor)])) {
      const gridCell = getGridCellFromPosition(getPositionFromEid(eid));

      if (GridCell.x[eid] !== gridCell.x || GridCell.y[eid] !== gridCell.y) {
        GridCell.x[eid] = gridCell.x;
        GridCell.y[eid] = gridCell.y;
      }
    }
    return world;
  };
};
