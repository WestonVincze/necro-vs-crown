import { distinctUntilChanged, fromEvent, map, merge } from "rxjs";

export type InputState = {
  moveX: number;
  moveY: number;
  castingSpell: boolean;
};

const isSameState = (a: InputState, b: InputState) =>
  a.moveX === b.moveX &&
  a.moveY === b.moveY &&
  a.castingSpell === b.castingSpell;

/**
 * Creates an Input observable that emits whenever the state of our inputs changes
 * e.g. pressing "d" emits moveX: 1, releasing it emits moveX: 0
 *
 * Keys are matched by physical position (`KeyboardEvent.code`), so Caps Lock,
 * Shift and non-QWERTY layouts don't break movement. Everything is released
 * when the window loses focus, otherwise a key held while tabbing away would
 * stay "down" forever.
 */
export const createInputState = () => {
  const held = new Set<string>();

  const computeState = (): InputState => ({
    moveX: (held.has("KeyD") ? 1 : 0) - (held.has("KeyA") ? 1 : 0),
    moveY: (held.has("KeyS") ? 1 : 0) - (held.has("KeyW") ? 1 : 0),
    castingSpell: held.has("Space"),
  });

  const keydown$ = fromEvent<KeyboardEvent>(window, "keydown").pipe(
    map((e) => {
      held.add(e.code);
      return computeState();
    }),
  );

  const keyup$ = fromEvent<KeyboardEvent>(window, "keyup").pipe(
    map((e) => {
      held.delete(e.code);
      return computeState();
    }),
  );

  const blur$ = fromEvent(window, "blur").pipe(
    map(() => {
      held.clear();
      return computeState();
    }),
  );

  return merge(keydown$, keyup$, blur$).pipe(distinctUntilChanged(isSameState));
};
