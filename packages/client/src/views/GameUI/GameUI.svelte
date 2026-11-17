<script lang="ts">
  import { Faction } from "@necro-crown/shared";
  import { isPaused, gameOver, droppedPlayer, connectionLost } from "../../stores/GameEventStore";
  import { CrownUI } from "../Crown";
  import UpgradeSelect from "../UpgradeSelect.svelte";
  import { GameOverVersus } from "../GameOverVersus";

  export let faction: Faction;
</script>

{#if $gameOver}
  <GameOverVersus winner={$gameOver.winner} time={$gameOver.time} reason={$gameOver.reason} />
{:else}
  <div class="ui-container" class:waiting={$isPaused || $droppedPlayer || $connectionLost}>
    {#if $connectionLost}
      <div class="notice">
        <h2>Connection lost</h2>
        <p>Your seat may still be open.</p>
        <div class="notice-actions">
          <button class="btn" on:click={() => window.location.reload()}>Try to rejoin</button>
          <a class="btn" href="/lobby">Back to Lobby</a>
        </div>
      </div>
    {:else if $droppedPlayer}
      <div class="notice">
        {#if $droppedPlayer.faction === faction}
          <h2>Connection lost</h2>
          <p>Reconnecting...</p>
        {:else}
          <h2>Game paused</h2>
          <p>Waiting for {$droppedPlayer.faction} player to reconnect...</p>
          {#if $droppedPlayer.canDecide}
            <p>They have been gone for a while. Ending the game counts as a win for you.</p>
            <div class="notice-actions">
              <button class="btn" on:click={$droppedPlayer.onKeepWaiting}>Keep waiting</button>
              <button class="btn" on:click={$droppedPlayer.onEndGame}>End game</button>
            </div>
          {/if}
        {/if}
      </div>
    {:else if $isPaused}
      <p class="paused">Waiting for server...</p>
    {/if}
    <UpgradeSelect />
    {#if faction === Faction.Crown}
      <CrownUI />
    {/if}
  </div>
{/if}

<style>
  .ui-container {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 16px;
    overflow-y: auto;
  }
  .ui-container.waiting {
    background-color: rgba(0,0,0,0.2);
  }
  .notice {
    pointer-events: all;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 24px 32px;
    text-align: center;
    background-color: var(--bg-primary);
    border-radius: 8px;
  }
  .notice-actions {
    display: flex;
    gap: 16px;
    margin-top: 8px;
  }
</style>
