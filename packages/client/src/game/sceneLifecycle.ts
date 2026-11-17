import type { Scene } from "phaser";

/**
 * Runs `cleanup` exactly once when the scene stops, whether it is shut down
 * (restarted / switched away from) or destroyed along with the whole game.
 */
export const onSceneEnd = (scene: Scene, cleanup: () => void) => {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    cleanup();
  };
  scene.events.once("shutdown", run);
  scene.events.once("destroy", run);
};
