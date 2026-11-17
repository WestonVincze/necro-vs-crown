<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import MainMenu from "../views/MainMenu.svelte";
  import { CrownUI } from "../views/Crown";
  import { Faction } from "@necro-crown/shared";
  import UpgradeSelect from "../views/UpgradeSelect.svelte";
  import GameOver from "../views/GameOver.svelte";
  import type { Game } from "phaser";
  import {
    gameOver,
    resetGameStores,
  } from "../stores/GameEventStore";

  let game: Game | null = null;
  let errorMsg: string = "";
  let currentScene: "MainMenu" | "SoloMode" | "GameOver" = "MainMenu";
  let currentPlayer: Faction;

  resetGameStores();

  onMount(async () => {
    const { createPhaserGame } = (await import("$game/index"));
    game = createPhaserGame("solo");
    game.scene.start("PreloaderScene", { gameMode: "solo" });
  })

  // the running scene reports game over through the store
  $: if ($gameOver && game && currentScene === "SoloMode") {
    game.scene.stop("SoloModeScene");
    game.scene.start("GameOverScene");
    currentScene = "GameOver";
  }

  const handlePlayAs = (faction: Faction) => {
    if (!game) return;
    currentPlayer = faction;
    if (!currentPlayer) {
      errorMsg = "Please select a player type."
      return;
    }
    errorMsg = "";
    resetGameStores();
    game.scene.stop("GameOverScene");
    game.scene.start("SoloModeScene", { player: faction });
    currentScene = "SoloMode";
  }

  const handleMainMenu = () => {
    if (!game) return;
    resetGameStores();
    game.scene.stop("GameOverScene");
    game.scene.start("MainMenu");
    currentScene = "MainMenu";
  }

  onDestroy(() => {
    game?.destroy(true);
    resetGameStores();
  });
</script>

<div class="game">
  {#if currentScene === "MainMenu"}
    <MainMenu
      playAs={handlePlayAs}
    />
  {:else if currentScene === "GameOver"}
    <GameOver
      onPlayAgain={() => handlePlayAs(currentPlayer)}
      onMainMenu={handleMainMenu}
    />
  {:else}
    {#if currentPlayer === Faction.Crown}
      <CrownUI />
    {/if}

    <div class="upgrade-layer">
      <UpgradeSelect />
    </div>
  {/if}
  {#if errorMsg}
    <div class="errorMsg">{errorMsg}</div>
  {/if}
</div>

<style>
  .game {
    width: 100%;
    height: 100%;
  }
  .upgrade-layer {
    position: absolute;
    inset: 0;
    display: flex;
    justify-content: center;
    align-items: center;
    pointer-events: none;
  }
  .errorMsg {
    width: 100%;
    position: absolute;
    bottom: 0;
    left: 0;
    display: flex;
    justify-content: center;
    padding: 10px 15px;
    color: var(--error);
  }
</style>
