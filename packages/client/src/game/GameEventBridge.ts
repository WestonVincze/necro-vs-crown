import { onSceneEnd } from "$game/sceneLifecycle";
import type { Scene } from "phaser";
import type { World } from "@necro-crown/shared";
import { Subscription } from "rxjs";
import { debugMode, gameOver } from "../stores/GameEventStore";

/**
 * Forwards a world's simulation events into the UI stores.
 * @returns a function that removes the forwarding
 */
export const bindWorldEventsToStores = (world: World) => {
  const subscriptions = new Subscription();

  subscriptions.add(
    world.gameEvents.gameOver$.subscribe((event) => gameOver.set(event)),
  );

  return () => subscriptions.unsubscribe();
};

/** Lets the backtick key toggle debug rendering for as long as the scene lives. */
export const installDebugToggle = (scene: Scene) => {
  const toggleDebug = (e: KeyboardEvent) => {
    if (e.key !== "`") return;
    debugMode.update((enabled) => !enabled);
  };

  window.addEventListener("keydown", toggleDebug);
  onSceneEnd(scene, () => {
    window.removeEventListener("keydown", toggleDebug);
    debugMode.set(false);
  });
};
