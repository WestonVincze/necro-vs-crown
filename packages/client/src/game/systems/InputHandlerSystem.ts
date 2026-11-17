import { onSceneEnd } from "$game/sceneLifecycle";
import { query } from "bitecs";
import { type World, Input, Player } from "@necro-crown/shared";
import type { Scene } from "phaser";
import { createInputState, type InputState } from "../../input/InputState";

/**
 * Applies the local player's keyboard state to their [Input] (solo mode).
 * In versus mode the same state is sent to the server instead.
 */
export const createInputHandlerSystem = (scene: Scene) => {
  let state: InputState = { moveX: 0, moveY: 0, castingSpell: false };

  const subscription = createInputState().subscribe((next) => (state = next));
  onSceneEnd(scene, () => subscription.unsubscribe());

  const inputQuery = (world: World) => query(world, [Input, Player]);

  return (world: World) => {
    for (const eid of inputQuery(world)) {
      Input.castingSpell[eid] = state.castingSpell ? 1 : 0;
      // casting roots the caster in place
      Input.moveX[eid] = state.castingSpell ? 0 : state.moveX;
      Input.moveY[eid] = state.castingSpell ? 0 : state.moveY;
    }
    return world;
  };
};
