<script lang="ts">
  import { onDestroy } from "svelte";
  import { Units, type Upgrade } from "@necro-crown/shared";
  import { pendingUpgrade } from "../stores/GameEventStore";

  /** The one upgrade picker, shown in every game mode while an upgrade round is waiting on this player. */

  let timeRemaining = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  function clearTimer() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  function startTimer(duration: number) {
    clearTimer();
    timeRemaining = Math.ceil(duration / 1000);
    timer = setInterval(() => {
      timeRemaining = Math.max(0, timeRemaining - 1);
    }, 1000);
  }

  // rounds without a time limit (solo) have no duration
  $: hasTimeLimit = typeof $pendingUpgrade?.duration === "number";
  $: if ($pendingUpgrade && typeof $pendingUpgrade.duration === "number") {
    startTimer($pendingUpgrade.duration);
  } else {
    clearTimer();
  }

  function describe(upgrade: Upgrade) {
    if (upgrade.type === "addCard") {
      return {
        label: `Add ${upgrade.unitName} to your deck`,
        lines: ["Cards are shuffled back into your deck after all have been played."],
      };
    }

    return {
      label: `Upgrade ${upgrade.unitName}`,
      lines: upgrade.statUpdates.map(({ name, value }) => `+${value} ${name}`),
    };
  }

  onDestroy(clearTimer);
</script>

{#if $pendingUpgrade}
  <div class="upgrade-select">
    <h2>Choose an upgrade</h2>
    <div class="upgrades">
      {#each $pendingUpgrade.options as option (option.id)}
        {@const { label, lines } = describe(option)}
        <button class="card" on:click={() => $pendingUpgrade?.onSelect(option.id)}>
          {#if Units[option.unitName]?.url}
            <img src={Units[option.unitName].url} alt={option.unitName} />
          {/if}
          <h3>{label}</h3>
          {#each lines as line}
            <p>{line}</p>
          {/each}
        </button>
      {/each}
    </div>
    {#if hasTimeLimit}
      <p class:warning={timeRemaining <= 5}>{timeRemaining} seconds remaining</p>
    {/if}
  </div>
{/if}

<style>
  .upgrade-select {
    pointer-events: all;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }
  .upgrades {
    display: flex;
    justify-content: center;
    align-items: stretch;
    flex-wrap: wrap;
    gap: 16px;
  }
  .card {
    width: 300px;
    padding: 10px 15px;
    background-color: var(--bg-primary);
    border-radius: 8px;
  }
  .card:hover {
    background-color: var(--bg-secondary);
  }
  .card h3 {
    margin-bottom: 16px;
  }
  .card img {
    max-height: 200px;
  }
  .warning {
    color: var(--error);
  }
</style>
