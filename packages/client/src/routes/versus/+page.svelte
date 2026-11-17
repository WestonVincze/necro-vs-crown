<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { get } from "svelte/store";
  import { Client, type Room } from "@colyseus/sdk";
  import {
    clearSavedSession,
    loadSavedSession,
    pendingGameSession,
    saveSession,
  } from "../../stores/GameSessionStore";
  import { goto } from "$app/navigation";
  import { Faction } from "@necro-crown/shared";
  import GameUI from "../../views/GameUI/GameUI.svelte";
  import { gameOver, resetGameStores } from "../../stores/GameEventStore";

  let faction: Faction;
  let tearDown: (() => void) | null = null;
  let destroyed = false;

  /** A match handed over by the lobby, or one we were in before the page was reloaded. */
  const resolveSession = async (): Promise<{ room: Room; faction: Faction } | null> => {
    const pending = get(pendingGameSession);
    if (pending?.room) {
      // Clear the store — room is now owned by this page
      pendingGameSession.set(null);
      return pending;
    }

    const saved = loadSavedSession();
    if (!saved) return null;

    try {
      const client = new Client(import.meta.env.VITE_SERVER_URI);
      const room = await client.reconnect(saved.reconnectionToken);
      return { room, faction: saved.faction };
    } catch {
      // the match is over or the seat was given up
      clearSavedSession();
      return null;
    }
  };

  onMount(async () => {
    resetGameStores();

    const [{ createPhaserGame }, session] = await Promise.all([
      import("$game/index"),
      resolveSession(),
    ]);

    if (!session) {
      goto("/lobby");
      return;
    }

    const { room } = session;
    if (destroyed) {
      room.leave();
      clearSavedSession();
      return;
    }

    faction = session.faction;

    // the token changes every time the connection is re-established
    saveSession(room, faction);
    room.onReconnect(() => saveSession(room, faction));

    // a finished match cannot be rejoined
    const unsubscribeGameOver = gameOver.subscribe((result) => {
      if (result) clearSavedSession();
    });

    const game = createPhaserGame("versus")
    game.registry.set("faction", faction);
    game.registry.set("room", room);
    game.scene.start("PreloaderScene", { gameMode: "versus" });

    // Runs when navigating away inside the app, which gives up the seat.
    // A page reload or closed tab does not run this, so the match can be rejoined.
    tearDown = () => {
      unsubscribeGameOver();
      game.destroy(true);
      room.leave();
      clearSavedSession();
      resetGameStores();
    };
  });

  onDestroy(() => {
    destroyed = true;
    tearDown?.();
  })
</script>

<GameUI faction={faction} />