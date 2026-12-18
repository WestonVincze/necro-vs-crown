import { onSceneEnd } from "$game/sceneLifecycle";
import { entityExists, removeEntity } from "bitecs";
import { GameObjects, Scene } from "phaser";
import { Room } from "@colyseus/sdk";
import {
  Faction,
  Networked,
  networkSyncComponents,
  createGameWorld,
  destroyGameWorld,
  type ForwardedGameEvent,
  replayGameEvents,
  type Pipeline,
  pipeline,
  type World,
} from "@necro-crown/shared";
import {
  createObserverDeserializer,
  createSnapshotDeserializer,
  createSoADeserializer,
} from "bitecs/serialization";
import {
  createDrawCollisionSystem,
  createDrawSpellEffectSystem,
  createSpriteSystem,
  createHitSplatSystem,
  createHealthBarSystem,
  createNetworkInterpolation,
  createSoundSystem,
} from "$game/systems";
import { music } from "../../audio";
import { get } from "svelte/store";
import { installDebugToggle } from "$game/GameEventBridge";
import { createInputState } from "../../input/InputState";
import { crownClientState } from "$game/Crown";
import {
  connectionLost,
  droppedPlayer,
  gameOver,
  isPaused,
  pendingUpgrade,
} from "../../stores/GameEventStore";
import { buildTileMap } from "../../helpers/TileMap";
import { initializeNecroMouseControls } from "../../input/NecroMouseControls";
import { initializeCrownControls } from "../../input/CrownControls";

/**
 * Versus mode runs no gameplay on the client: the server owns the simulation
 * and this scene only applies its state updates and draws the result.
 */
export class VersusModeScene extends Scene {
  constructor() {
    super("VersusModeScene");
  }

  private playerType!: Faction;
  private world!: World;
  private room!: Room;

  /** server entity id -> local entity id */
  private idMap = new Map<number, number>();
  private spriteMap = new Map<number, GameObjects.Sprite | GameObjects.Rope>();

  /** drawing: runs once per rendered frame */
  private renderSystems!: Pipeline;

  create() {
    this.room = this.registry.get("room");
    this.playerType = this.registry.get("faction") as Faction;
    this.idMap = new Map();
    this.spriteMap = new Map();

    const { gridData } = buildTileMap(this);

    this.world = createGameWorld({ networkType: "networked", gridData });

    const interpolation = createNetworkInterpolation(this.world);

    const sounds = createSoundSystem(this.world, this);

    this.renderSystems = pipeline([
      interpolation.system,
      createDrawCollisionSystem(this.world, this),
      createDrawSpellEffectSystem(this.world, this),
      createSpriteSystem(this.world, this, this.spriteMap, this.playerType),
      createHealthBarSystem(this.world, this),
      sounds.system,
    ]);

    // reactive systems initialize once
    createHitSplatSystem(this.world, this);

    const snapshotDeserialize = createSnapshotDeserializer(
      this.world,
      networkSyncComponents,
    );
    const observerDeserialize = createObserverDeserializer(
      this.world,
      Networked,
      networkSyncComponents,
    );
    const soaDeserialize = createSoADeserializer(networkSyncComponents);

    // initial state sync
    this.room.onMessage("snapshot", (data: ArrayBuffer) => {
      const view = new Uint8Array(data);
      snapshotDeserialize(view.buffer, this.idMap);
      interpolation.onStateUpdate();
      sounds.onSnapshot();
    });

    // updates to structure (entity/component additions and removals)
    this.room.onMessage("observerUpdates", (data: ArrayBuffer) => {
      const view = new Uint8Array(data);
      observerDeserialize(view.buffer, this.idMap);
    });

    // updates to component data
    this.room.onMessage("soaUpdates", (data: ArrayBuffer) => {
      const view = new Uint8Array(data);
      soaDeserialize(view.buffer, this.idMap);
      interpolation.onStateUpdate();
    });

    this.room.onMessage("upgrade:start", (upgradeData) => {
      isPaused.set(true);
      const options =
        this.playerType === Faction.Necro
          ? upgradeData.necroOptions
          : upgradeData.crownOptions;

      pendingUpgrade.set({
        options,
        duration: upgradeData.duration,
        onSelect: (optionId) => {
          this.room.send("upgrade:selected", { optionId });
          pendingUpgrade.set(null);
        },
      });
    });

    this.room.onMessage("upgrade:complete", () => {
      isPaused.set(false);
      pendingUpgrade.set(null);
    });

    // one-off effects (hitsplats, sounds) recorded by the server since its last update
    this.room.onMessage("events", (batch: ForwardedGameEvent[]) => {
      replayGameEvents(this.world.gameEvents, batch);
    });

    this.room.onMessage("gameOver", (e) => {
      pendingUpgrade.set(null);
      droppedPlayer.set(null);
      isPaused.set(false);
      gameOver.set(e);
    });

    // someone lost connection: the server holds the match until they return
    // or the players still connected decide to end it
    this.room.onMessage("player:dropped", ({ faction }) => {
      droppedPlayer.set({
        faction,
        canDecide: false,
        onEndGame: () => this.room.send("disconnect:end_game"),
        onKeepWaiting: () => {
          droppedPlayer.update((d) => (d ? { ...d, canDecide: false } : d));
          this.room.send("disconnect:keep_waiting");
        },
      });
    });

    // they have been gone long enough that we may choose to end the match
    this.room.onMessage("player:drop_timeout", () => {
      droppedPlayer.update((d) => (d ? { ...d, canDecide: true } : d));
    });

    this.room.onMessage("player:reconnected", ({ faction }) => {
      droppedPlayer.update((d) => (d?.faction === faction ? null : d));
    });

    // our own connection dropped: the SDK retries on its own
    this.room.onDrop(() => {
      droppedPlayer.set({
        faction: this.playerType,
        canDecide: false,
        onEndGame: () => {},
        onKeepWaiting: () => {},
      });
    });

    // We are back, but may have missed updates while away. Throw away the
    // local copy of the match and ask the server for a fresh one.
    this.room.onReconnect(() => {
      this.clearNetworkedState();
      droppedPlayer.set(null);
      pendingUpgrade.set(null);
      isPaused.set(false);
      this.room.send("loaded");
    });

    // The connection is gone and automatic reconnection gave up. The seat may
    // still be open on the server, so the UI offers to rejoin.
    this.room.onLeave(() => {
      droppedPlayer.set(null);
      if (!get(gameOver)) connectionLost.set(true);
    });

    this.room.onMessage("play_card:rejected", () => {
      // the server's hand/coins updates already reflect the real state
    });

    if (this.playerType === Faction.Crown) {
      this.initializeCrown();
    } else if (this.playerType === Faction.Necro) {
      this.initializeNecro();
    }

    installDebugToggle(this);

    music.play("game");

    onSceneEnd(this, () => {
      music.play("menu");
      this.room.removeAllListeners();
      destroyGameWorld(this.world);
    });

    this.room.send("loaded");
  }

  /** Removes every entity received from the server (their sprites follow). */
  private clearNetworkedState() {
    for (const eid of this.idMap.values()) {
      if (entityExists(this.world, eid)) removeEntity(this.world, eid);
    }
    this.idMap.clear();
  }

  private initializeNecro() {
    initializeNecroMouseControls(this, (x, y) => {
      this.room.send("set_cursor_waypoint", { x, y });
    });

    const inputSubscription = createInputState().subscribe((inputs) =>
      this.room.send("key_inputs", inputs),
    );
    onSceneEnd(this, () => inputSubscription.unsubscribe());
  }

  private initializeCrown() {
    initializeCrownControls(this, (id, x, y) =>
      this.room.send("play_card", {
        id,
        xPos: x,
        yPos: y,
      }),
    );
    this.room.onMessage("hand:update", ({ hand }) =>
      crownClientState.applyHandUpdate(hand),
    );
    this.room.onMessage("discard:update", ({ discard }) =>
      crownClientState.applyDiscardUpdate(discard),
    );
    this.room.onMessage("coins:update", ({ coins }) =>
      crownClientState.applyCoinsUpdate(coins),
    );
  }

  update(): void {
    if (!this.room) return;
    this.renderSystems(this.world);
  }
}
