import type { World } from "../../types";
import {
  addComponent,
  entityExists,
  hasComponent,
  query,
  removeComponent,
} from "bitecs";

import { Health, UpdateStatsRequest, UnitMeta } from "../../components";
import { getStatComponentByName } from "../../utils";
import { type StatUpdate, UnitName, StatName } from "../../types";

/**
 * updates the stats for all unit entities with the given `UnitName`
 * also updates `unitUpgrades` for all
 */
export const updateUnitBaseStats = (
  world: World,
  unitName: UnitName,
  updates: StatUpdate[],
) => {
  const units = query(world, [UnitMeta]).filter(
    (eid) => UnitMeta.name[eid] === unitName,
  );

  for (let i = 0; i < units.length; i++) {
    updateStatsByEid(world, units[i], updates);
  }

  const updatesObject = updates.reduce(
    (acc, { name: stat, value }) => {
      const current = world.unitUpgrades[unitName]?.[stat] || 0;
      acc[stat] = value + current;
      return acc;
    },
    {} as Record<StatName, number>,
  );
  world.unitUpgrades[unitName] = {
    ...world.unitUpgrades[unitName],
    ...updatesObject,
  };
};

export const updateStatsByEid = (
  world: World,
  eid: number,
  updates: StatUpdate[],
) => {
  if (!entityExists(world, eid)) {
    console.warn(`StatUpdate was requested for ${eid}, but it does not exist.`);
    return;
  }

  if (!hasComponent(world, eid, UpdateStatsRequest)) {
    addComponent(world, eid, UpdateStatsRequest);
    UpdateStatsRequest[eid] = { statUpdates: [] };
  }

  for (const { name, value } of updates) {
    const statIndex = UpdateStatsRequest[eid].statUpdates.findIndex(
      (update) => update.name === name,
    );

    if (statIndex === -1) {
      UpdateStatsRequest[eid].statUpdates.push({ name, value });
    } else {
      UpdateStatsRequest[eid].statUpdates[statIndex].value += value;
    }
  }
};

export const updateStatByEid = (
  world: World,
  eid: number,
  stat: StatName,
  amount: number,
) => {
  if (amount === 0) return;

  const statComponent = getStatComponentByName(stat);

  if (!hasComponent(world, eid, statComponent)) {
    console.warn(
      `${eid} attempted to update ${StatName[stat]}, but no component was found.`,
    );
    return;
  }

  const previous = statComponent.current[eid];
  statComponent.base[eid] = Math.max(statComponent.base[eid] + amount, 0);
  statComponent.current[eid] = Math.max(previous + amount, 0);

  if (stat === StatName.MaxHealth && hasComponent(world, eid, Health)) {
    applyMaxHealthChange(eid, statComponent.current[eid] - previous);
  }
};

/**
 * Keeps [Health] in step with a [MaxHealth] change.
 * A raise also heals by the raised amount, so the unit keeps the health it
 * was missing rather than appearing more wounded. A reduction only trims
 * health that no longer fits, and never kills.
 */
const applyMaxHealthChange = (eid: number, change: number) => {
  if (change === 0) return;

  Health.max[eid] = Math.max(Health.max[eid] + change, 1);

  if (change > 0) {
    Health.current[eid] = Math.min(
      Health.current[eid] + change,
      Health.max[eid],
    );
  } else {
    Health.current[eid] = Math.min(Health.current[eid], Health.max[eid]);
  }
};

export const createStatUpdateSystem = () => {
  const stateUpdateQuery = (world: World) => query(world, [UpdateStatsRequest]);

  return (world: World) => {
    for (const eid of stateUpdateQuery(world)) {
      for (const { name, value } of UpdateStatsRequest[eid].statUpdates) {
        updateStatByEid(world, eid, name, value);
      }
      removeComponent(world, eid, UpdateStatsRequest);
    }

    return world;
  };
};
