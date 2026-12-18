import { gameOver, pendingUpgrade } from "../stores/GameEventStore";
import { playCue } from ".";

/**
 * Interface sounds that are not tied to anything in the game world:
 * button clicks anywhere in the app, and stings for upgrade offers and the
 * end of a match.
 * @returns a function that removes them
 */
export const bindUiSounds = () => {
  const onClick = (event: MouseEvent) => {
    const target = event.target as Element | null;
    const control = target?.closest?.("button, .btn, [role='button']");
    if (!control || (control as HTMLButtonElement).disabled) return;
    playCue(["ui.click"]);
  };
  document.addEventListener("click", onClick, true);

  const unsubscribeUpgrade = pendingUpgrade.subscribe((offer) => {
    if (offer) playCue(["ui.upgrade-offer"]);
  });

  let wasOver = false;
  const unsubscribeGameOver = gameOver.subscribe((result) => {
    if (result && !wasOver) playCue(["ui.game-over"]);
    wasOver = Boolean(result);
  });

  return () => {
    document.removeEventListener("click", onClick, true);
    unsubscribeUpgrade();
    unsubscribeGameOver();
  };
};
