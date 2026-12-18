import type {
  AttackEvent,
  DeathEvent,
  GameEvents,
  HitSplatEvent,
} from "./GameEvents";

/**
 * The simulation events a server forwards to its clients. Versus clients run
 * no gameplay, so these are their only source for one-off effects like
 * hitsplats and sounds.
 */
export type ForwardedGameEvent =
  | { type: "hitSplat"; event: HitSplatEvent }
  | { type: "attack"; event: AttackEvent }
  | { type: "death"; event: DeathEvent };

/**
 * Records forwardable events as they happen so they can be sent in a batch
 * alongside the next state update, keeping effects in step with what clients
 * see.
 */
export const createGameEventRecorder = (events: GameEvents) => {
  let queue: ForwardedGameEvent[] = [];

  const subscriptions = [
    events.hitSplat$.subscribe((event) =>
      queue.push({ type: "hitSplat", event }),
    ),
    events.attack$.subscribe((event) => queue.push({ type: "attack", event })),
    events.death$.subscribe((event) => queue.push({ type: "death", event })),
  ];

  return {
    /** Returns everything recorded since the last drain. */
    drain(): ForwardedGameEvent[] {
      const batch = queue;
      queue = [];
      return batch;
    },
    dispose() {
      for (const subscription of subscriptions) subscription.unsubscribe();
      queue = [];
    },
  };
};

/** Re-emits a forwarded batch on a client's own event bus. */
export const replayGameEvents = (
  events: GameEvents,
  batch: readonly ForwardedGameEvent[],
) => {
  if (!Array.isArray(batch)) return;

  for (const entry of batch) {
    switch (entry?.type) {
      case "hitSplat":
        events.hitSplat$.next(entry.event);
        break;
      case "attack":
        events.attack$.next(entry.event);
        break;
      case "death":
        events.death$.next(entry.event);
        break;
    }
  }
};
