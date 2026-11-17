import { onSceneEnd } from "$game/sceneLifecycle";
import { getPositionFromGridCell } from "@necro-crown/shared";
import { Geom, type GameObjects, type Scene } from "phaser";
import { debugMode, isDebugMode } from "../../stores/GameEventStore";

/**
 * Debug-only: draws the pathfinding route of each entity while debug mode is on.
 * Pass `onPathChanged` to the shared FollowTargetSystem.
 */
export const createPathDebugDrawer = (scene: Scene) => {
  const graphicsById = new Map<number, GameObjects.Graphics>();

  const clearAll = () => {
    graphicsById.forEach((graphics) => graphics.destroy());
    graphicsById.clear();
  };

  const unsubscribe = debugMode.subscribe((enabled) => {
    if (!enabled) clearAll();
  });

  onSceneEnd(scene, () => {
    unsubscribe();
    clearAll();
  });

  const onPathChanged = (eid: number, path: number[][] | null) => {
    if (!path || !isDebugMode()) {
      graphicsById.get(eid)?.destroy();
      graphicsById.delete(eid);
      return;
    }

    let graphics = graphicsById.get(eid);
    if (!graphics) {
      graphics = scene.add.graphics();
      graphicsById.set(eid, graphics);
    }

    graphics.clear();
    graphics.lineStyle(2, 0xaa00aa);
    for (let i = 1; i < path.length; i++) {
      const from = getPositionFromGridCell({
        x: path[i - 1][0],
        y: path[i - 1][1],
      });
      const to = getPositionFromGridCell({ x: path[i][0], y: path[i][1] });
      graphics.strokeLineShape(new Geom.Line(from.x, from.y, to.x, to.y));
    }
  };

  return { onPathChanged };
};
