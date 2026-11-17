import type { System, World } from "../types";
import { createGridSystem } from "./GridSystem";
import {
  createFollowTargetSystem,
  type FollowTargetSystemOptions,
} from "./FollowTargetSystem";
import { createSeparationForceSystem } from "./SeparationForceSystem";
import { createMovementSystem } from "./MovementSystem";
import { createCooldownSystem } from "./CooldownSystem";
import { createCombatSystem } from "./CombatSystem";
import { createProjectileCollisionSystem } from "./CollisionSystems";
import {
  createSpellcastingSystem,
  createSpellEffectSystem,
} from "./SpellcastingSystems";
import { createStatUpdateSystem } from "./StatUpdateSystem";
import { createHealthSystem } from "./HealthSystems";
import { createDestroyAfterDelaySystem } from "./DestroyAfterDelaySystem";
import {
  createAssignFollowTargetSystem,
  createTargetingSystem,
} from "./TargetSystem";

/** Every simulation step advances the world by exactly this much time. */
export const FIXED_TIMESTEP_MS = 1000 / 60;

/** How often the low-frequency "tick" systems run. */
export const TICK_INTERVAL_MS = 200;

/**
 * The gameplay systems every mode runs, in the order they must run.
 * The server room and the solo scene both build their pipeline from this list
 * so the two can never drift apart; mode-specific systems go before/after it.
 */
export const createCoreSimulationSystems = (
  world: World,
  options: { followTarget?: FollowTargetSystemOptions } = {},
): System[] => [
  createGridSystem(),
  createFollowTargetSystem(world, options.followTarget),
  createSeparationForceSystem(),
  createMovementSystem(),
  createCooldownSystem(),
  createCombatSystem(),
  createProjectileCollisionSystem(),
  createSpellcastingSystem(),
  createSpellEffectSystem(world),
  createStatUpdateSystem(),
  createHealthSystem(),
  createDestroyAfterDelaySystem(),
];

/** Low-frequency systems (target selection), run every TICK_INTERVAL_MS. */
export const createTickSystems = (): System[] => [
  createTargetingSystem(),
  createAssignFollowTargetSystem(),
];
