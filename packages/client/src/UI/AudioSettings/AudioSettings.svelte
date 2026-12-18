<script lang="ts">
  import { audioSettings, type AudioSettings } from "../../audio/settings";

  /** Speaker button with a panel of volume sliders. */

  type Channel = keyof Omit<AudioSettings, "muted">;

  let open = false;

  const channels: { key: Channel; label: string }[] = [
    { key: "master", label: "Master" },
    { key: "music", label: "Music" },
    { key: "sfx", label: "Effects" },
    { key: "ui", label: "Interface" },
  ];

  const setVolume = (key: Channel, event: Event) => {
    const value = Number((event.currentTarget as HTMLInputElement).value) / 100;
    audioSettings.update((settings) => ({ ...settings, [key]: value }));
  };

  const toggleMute = () =>
    audioSettings.update((settings) => ({ ...settings, muted: !settings.muted }));

  $: silent = $audioSettings.muted || $audioSettings.master === 0;
</script>

<div class="audio-settings">
  <button
    class="toggle"
    aria-label="Sound settings"
    aria-expanded={open}
    on:click={() => (open = !open)}
  >
    {silent ? "🔇" : "🔊"}
  </button>

  {#if open}
    <div class="panel">
      {#each channels as { key, label }}
        <label>
          <span>{label}</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round($audioSettings[key] * 100)}
            on:input={(event) => setVolume(key, event)}
          />
        </label>
      {/each}
      <label class="mute">
        <input type="checkbox" checked={$audioSettings.muted} on:change={toggleMute} />
        <span>Mute all</span>
      </label>
    </div>
  {/if}
</div>

<style>
  .audio-settings {
    position: fixed;
    top: 12px;
    right: 12px;
    z-index: 1000;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    pointer-events: all;
  }
  .toggle {
    width: 40px;
    height: 40px;
    font-size: 20px;
    line-height: 1;
    border-radius: 50%;
    background-color: var(--bg-primary);
    cursor: pointer;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 16px;
    border-radius: 8px;
    background-color: var(--bg-primary);
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .mute {
    justify-content: flex-start;
  }
</style>
