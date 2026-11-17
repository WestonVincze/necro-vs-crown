import { onSceneEnd } from "$game/sceneLifecycle";
import { observe, onAdd, onRemove, query } from "bitecs";
import { GameObjects } from "phaser";

import { Position, Collider, type World } from "@necro-crown/shared";
import { debugMode, isDebugMode } from "../../stores/GameEventStore";

export const createDrawCollisionSystem = (
  world: World,
  scene: Phaser.Scene,
) => {
  const enterQueue: number[] = [];
  const exitQueue: number[] = [];

  observe(world, onAdd(Collider), (eid) => enterQueue.push(eid));
  observe(world, onRemove(Collider), (eid) => exitQueue.push(eid));

  const colliderGraphicsMap = new Map<number, GameObjects.Arc | null>();

  const unsubscribe = debugMode.subscribe((enabled) => {
    colliderGraphicsMap.forEach((arc, eid) => {
      arc?.destroy();
      colliderGraphicsMap.set(
        eid,
        enabled
          ? scene.add.circle(
              Position.x[eid] + Collider.offsetX[eid],
              Position.y[eid] + Collider.offsetY[eid],
              Collider.radius[eid],
              0xaa5555,
              0.3,
            )
          : null,
      );
    });
  });
  onSceneEnd(scene, unsubscribe);

  return (world: World) => {
    // TODO: create a "debugSystem" to enable/disable debugging features without having to create custom debug actions for each system
    const collisionsExited = exitQueue.splice(0);
    for (const eid of collisionsExited) {
      colliderGraphicsMap.get(eid)?.destroy();
      colliderGraphicsMap.delete(eid);
    }

    const collisionsEntered = enterQueue.splice(0);
    for (const eid of collisionsEntered) {
      const arc = isDebugMode()
        ? scene.add.circle(
            Position.x[eid] + Collider.offsetX[eid],
            Position.y[eid] + Collider.offsetY[eid],
            Collider.radius[eid],
            0xaa5555,
            0.3,
          )
        : null;

      colliderGraphicsMap.set(eid, arc);
    }

    if (!isDebugMode()) return world;

    for (const eid of query(world, [Collider, Position])) {
      colliderGraphicsMap
        .get(eid)
        ?.setPosition(
          Position.x[eid] + Collider.offsetX[eid],
          Position.y[eid] + Collider.offsetY[eid],
        );
    }

    return world;
  };
};
