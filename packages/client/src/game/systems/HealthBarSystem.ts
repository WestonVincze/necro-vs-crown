import { observe, onAdd, onRemove, query } from "bitecs";
import { GameObjects, Scene } from "phaser";
import {
  Health,
  MAP_HEIGHT_PIXELS,
  Position,
  Transform,
  type World,
} from "@necro-crown/shared";

const HEALTH_BAR_HEIGHT = 5;

export const createHealthBarSystem = (world: World, scene: Scene) => {
  const healthBarsById = new Map<number, GameObjects.Graphics>();
  // what each bar currently shows, so it is only redrawn when that changes
  const drawnById = new Map<number, { width: number; percent: number }>();
  const healthQuery = (world: World) =>
    query(world, [Health, Position, Transform]);
  const onEnterQueue: number[] = [];
  observe(world, onAdd(Health, Position, Transform), (eid) =>
    onEnterQueue.push(eid),
  );

  const onExitQueue: number[] = [];
  observe(world, onRemove(Health, Position, Transform), (eid) =>
    onExitQueue.push(eid),
  );

  return (world: World) => {
    const exited = onExitQueue.splice(0);
    for (const eid of exited) {
      const healthBar = healthBarsById.get(eid);

      if (!healthBar) {
        console.warn(`Not found: could not destroy HealthBar for ${eid}`);
      }

      healthBar?.destroy();
      healthBarsById.delete(eid);
      drawnById.delete(eid);
    }

    const entered = onEnterQueue.splice(0);
    for (const eid of entered) {
      const { x, y, width, height } = getHealthBarProps(eid);

      // create graphics reference for healthBar
      const healthBar = scene.add.graphics();
      healthBar.setPosition(x, y);

      drawHealthBarGraphic(healthBar, width, height, 1);
      healthBarsById.set(eid, healthBar);
      drawnById.set(eid, { width, percent: 1 });
    }

    for (const eid of healthQuery(world)) {
      const healthBar = healthBarsById.get(eid);

      if (!healthBar) {
        console.warn(`Not found: could not update HealthBar for ${eid}`);
        continue;
      }

      const { x, y, width, height } = getHealthBarProps(eid);

      healthBar?.setPosition(x, y);
      healthBar?.setDepth(Position.y[eid] + MAP_HEIGHT_PIXELS / 2);

      const healthPercent = Math.max(
        0,
        Math.min(1, Health.current[eid] / Health.max[eid]),
      );

      // rebuilding the graphic is the expensive part; moving it is cheap
      const drawn = drawnById.get(eid);
      if (!drawn || drawn.width !== width || drawn.percent !== healthPercent) {
        drawHealthBarGraphic(healthBar, width, height, healthPercent);
        drawnById.set(eid, { width, percent: healthPercent });
      }
    }

    return world;
  };
};

const drawHealthBarGraphic = (
  healthBar: GameObjects.Graphics,
  width: number,
  height: number,
  healthPercentage: number,
) => {
  healthBar.clear();
  healthBar.fillStyle(0xaa5555);
  healthBar.fillRect(0, 0, width, height);

  healthBar.fillStyle(0x55aa55);
  healthBar.fillRect(0, 0, width * healthPercentage, height);
};

const getHealthBarProps = (eid: number) => {
  const x = Position.x[eid] - Transform.width[eid] / 2 + 4;
  const y = Position.y[eid] - Transform.height[eid] - HEALTH_BAR_HEIGHT * 2;
  const width = Transform.width[eid] - 8;
  const height = HEALTH_BAR_HEIGHT;
  return { x, y, width, height };
};
