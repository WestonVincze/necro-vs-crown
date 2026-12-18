import { Room, Client } from "colyseus";
import { addComponent, addEntity, getEntityComponents, query } from "bitecs";
import {
  createObserverSerializer,
  createSnapshotSerializer,
  createSoASerializer,
} from "bitecs/serialization";
import { staticGridData } from "../staticGridData";
import {
  Faction,
  type Pipeline,
  UnitName,
  type World,
  createUnitEntity,
  Networked,
  networkSyncComponents,
  pipeline,
  createCoreSimulationSystems,
  createTickSystems,
  createDeathSystem,
  createGameWorld,
  destroyGameWorld,
  stepWorldTime,
  FIXED_TIMESTEP_MS,
  TICK_INTERVAL_MS,
  createGameEventRecorder,
  Input,
  createArcherTower,
  Cursor,
  getGridCellFromPosition,
  Position,
  GridCell,
  CrownStateStore,
  type Card,
  CardData,
  type GameOverEvent,
  type GameSettings,
  createBonesEntity,
  createPeasantHut,
  clampToScreenSize,
  UpgradeRounds,
} from "@necro-crown/shared";

interface PlayerRecord {
  eid: number;
  faction: Faction;
  /**
   * - loading: joined, still loading the game
   * - ready: connected and in sync
   * - disconnected: connection lost, may still come back
   * - resyncing: reconnected, waiting for a fresh copy of the game state
   */
  status: "loading" | "ready" | "disconnected" | "resyncing";
}

type RoomSettings = {
  players: Record<string, Faction>;
} & GameSettings;

/** Everything that can hold the simulation still. The game runs only when none are active. */
type PauseReason = "starting" | "upgrade" | "disconnect" | "gameOver";

/** How often entity state is sent to clients (clients interpolate between sends). */
const NETWORK_SEND_INTERVAL_MS = 50;
/** Never simulate more than this many steps in one interval; excess time is dropped. */
const MAX_STEPS_PER_INTERVAL = 5;
const START_DELAY_MS = 2000;
/** how long players have to pick an upgrade before one is picked for them */
const UPGRADE_ROUND_DURATION_MS = 30000;
/** how long a player has been gone before the others may choose to end the match */
const RECONNECT_DECISION_DELAY_MS = 60000;
/** with nobody left connected, how long the room waits for anyone to return */
const ABANDONED_ROOM_TIMEOUT_MS = 120000;
/** how long players have to finish joining and loading before the room gives up */
const START_TIMEOUT_MS = 60000;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const clampAxis = (value: unknown) =>
  isFiniteNumber(value) ? Math.max(-1, Math.min(1, value)) : 0;

export class VersusRoom extends Room {
  private world!: World;

  // serializers
  private soaSerialize!: (
    selectedEntities: readonly number[] | number[],
  ) => ArrayBuffer;
  private observerSerializers: Map<string, () => ArrayBuffer> = new Map();
  private snapshotSerializer!: (
    selectedEntities?: readonly number[] | number[],
  ) => ArrayBuffer;

  // player data
  private players: Map<string, PlayerRecord> = new Map();
  private lobbyIdToFaction: Record<string, Faction> = {};
  private settings!: RoomSettings;

  // systems
  private systems!: Pipeline;
  private tickSystems!: Pipeline;

  private eventRecorder!: ReturnType<typeof createGameEventRecorder>;

  private upgradeRounds = new UpgradeRounds({
    durationMs: UPGRADE_ROUND_DURATION_MS,
  });

  // card state
  private crownState = new CrownStateStore();

  // game flow
  private started = false;
  private gameOver = false;
  private pauseReasons = new Set<PauseReason>();
  /** true when the simulation advanced since entity state was last sent */
  private stateDirty = false;
  /** the Crown's coin income only starts (and pauses/resumes) once the match is underway */
  private crownClockRunning = false;
  private startTimeout: NodeJS.Timeout | null = null;

  // reconnection
  /** sessionId -> the open invitation for that dropped player to come back */
  private pendingReconnections = new Map<
    string,
    ReturnType<Room["allowReconnection"]>
  >();
  /** true once the connected players may choose to end the match */
  private canEndForDisconnect = false;
  private decisionTimeout: NodeJS.Timeout | null = null;
  private abandonedTimeout: NodeJS.Timeout | null = null;

  maxClients = 2;

  onCreate(options: RoomSettings) {
    this.settings = options;
    this.lobbyIdToFaction = options.players ?? {};

    this.world = createGameWorld({
      networkType: "networked",
      gridData: staticGridData,
      unitUpgrades: options.statOverrides || {},
    });

    this.soaSerialize = createSoASerializer(networkSyncComponents);
    this.snapshotSerializer = createSnapshotSerializer(
      this.world,
      networkSyncComponents,
    );

    this.systems = pipeline([
      ...createCoreSimulationSystems(this.world),
      createDeathSystem(this.world, { crownRemains: "bones" }),
    ]);

    this.tickSystems = pipeline(createTickSystems());

    // one-off effects (hitsplats, sounds) are sent with the next state update
    this.eventRecorder = createGameEventRecorder(this.world.gameEvents);

    this.world.gameEvents.gameOver$.subscribe((e: GameOverEvent) =>
      this.endGame(e.winner),
    );

    this.registerMessageHandlers();

    // don't keep a room alive forever if a player never finishes joining
    this.startTimeout = setTimeout(() => {
      if (!this.started) this.disconnect();
    }, START_TIMEOUT_MS);
  }

  private registerMessageHandlers() {
    this.onMessage(
      "play_card",
      (client, message: { id?: number; xPos?: number; yPos?: number }) => {
        const player = this.getActivePlayer(client, Faction.Crown);
        if (!player || this.isPaused) return;

        const { id, xPos, yPos } = message ?? {};
        if (
          !isFiniteNumber(id) ||
          !isFiniteNumber(xPos) ||
          !isFiniteNumber(yPos)
        ) {
          return;
        }

        const success = this.crownState.playCard(id, (name: UnitName) => {
          createUnitEntity(this.world, name, xPos, yPos);
        });

        if (!success) {
          client.send("play_card:rejected", { cardId: id });
        }
      },
    );

    this.onMessage(
      "set_cursor_waypoint",
      (client, message: { x?: number; y?: number }) => {
        if (!this.getActivePlayer(client, Faction.Necro)) return;

        const { x, y } = message ?? {};
        if (!isFiniteNumber(x) || !isFiniteNumber(y)) return;

        const [cursorEid] = query(this.world, [Cursor]);
        if (cursorEid === undefined) return;

        const position = clampToScreenSize({ x, y });
        Position.x[cursorEid] = position.x;
        Position.y[cursorEid] = position.y;
        const gridCellPosition = getGridCellFromPosition(position);
        GridCell.x[cursorEid] = gridCellPosition.x;
        GridCell.y[cursorEid] = gridCellPosition.y;
      },
    );

    this.onMessage(
      "key_inputs",
      (
        client,
        keys: { moveX?: number; moveY?: number; castingSpell?: boolean },
      ) => {
        const player = this.getActivePlayer(client, Faction.Necro);
        if (!player) return;

        const casting = Boolean(keys?.castingSpell);
        Input.castingSpell[player.eid] = casting ? 1 : 0;
        // casting roots the caster in place (same rule as solo mode)
        Input.moveX[player.eid] = casting ? 0 : clampAxis(keys?.moveX);
        Input.moveY[player.eid] = casting ? 0 : clampAxis(keys?.moveY);
      },
    );

    this.onMessage(
      "upgrade:selected",
      (client, message: { optionId?: string }) => {
        if (typeof message?.optionId !== "string") return;
        this.upgradeRounds.select(client.sessionId, message.optionId);
      },
    );

    this.onMessage("debug:snapshot-request", (client, message) => {
      if (process.env.NODE_ENV === "production") return;
      const eid = message?.eid;
      const snapshot = isFiniteNumber(eid)
        ? this.getEntitySnapshot(eid)
        : this.snapshotSerializer();
      client.send("debug:snapshot", snapshot);
    });

    // a connected player gives up waiting for a dropped one: they win by forfeit
    this.onMessage("disconnect:end_game", (client) => {
      if (!this.canDecideForDisconnect(client)) return;
      this.stopWaitingForReconnections();
    });

    // ...or decides to give them another minute
    this.onMessage("disconnect:keep_waiting", (client) => {
      if (!this.canDecideForDisconnect(client)) return;
      this.startDecisionTimer();
    });

    this.onMessage("loaded", (client) => this.handlePlayerLoaded(client));
  }

  /** Returns the sender's record only if they are a started game's player of `faction`. */
  private getActivePlayer(client: Client, faction: Faction) {
    const player = this.players.get(client.sessionId);
    if (!player || player.faction !== faction) return null;
    if (!this.started || this.gameOver) return null;
    return player;
  }

  private getClientByFaction(faction: Faction): Client | undefined {
    for (const [sessionId, player] of this.players) {
      if (player.faction !== faction || player.status !== "ready") continue;
      return this.clients.getById(sessionId);
    }
    return undefined;
  }

  private handlePlayerLoaded(client: Client) {
    const player = this.players.get(client.sessionId);
    if (!player) return;

    // a reconnected client has rebuilt its game and needs the current state
    if (player.status === "resyncing") {
      this.resyncPlayer(client, player);
      return;
    }

    // ignore repeated "loaded" messages
    if (player.status !== "loading") return;

    player.status = "ready";

    if (player.faction === Faction.Necro) {
      this.initializeNecro(player);
    } else if (player.faction === Faction.Crown) {
      this.initializeCrown(player);
    }

    this.tryStartGame();
  }

  private initializeNecro(player: PlayerRecord) {
    player.eid = createUnitEntity(this.world, UnitName.Necromancer, 0, 1600);

    const cursorEid = addEntity(this.world);
    addComponent(this.world, cursorEid, Cursor);
    addComponent(this.world, cursorEid, Position);
    addComponent(this.world, cursorEid, GridCell);

    const bonesCount = Math.max(
      0,
      Math.min(50, this.settings.skeleMansCount ?? 0),
    );
    for (let i = 0; i < bonesCount; i++) {
      createBonesEntity(
        this.world,
        Math.random() * 400 - 200,
        Math.random() * 200 + 1600,
      );
    }
  }

  private initializeCrown(player: PlayerRecord) {
    // represents crown player
    player.eid = createArcherTower(this.world, 75, -1550);

    // create some peasant huts (TODO: position initialization to sprite map)
    createPeasantHut(this.world, -400, 1000);
    createPeasantHut(this.world, 800, 500);
    createPeasantHut(this.world, -80, -300);
    createPeasantHut(this.world, 500, -1000);
    createPeasantHut(this.world, -900, -1100);

    if (this.settings.crownConfig) {
      this.crownState.updateConfig(this.settings.crownConfig);
    }

    const cards: Card[] = [];
    const startingCards = this.settings.startingCards ?? {};
    for (const entry of Object.keys(startingCards)) {
      const name = entry as UnitName;
      if (!CardData[name]) continue;
      for (let i = 0; i < (startingCards[name] ?? 0); i++) {
        cards.push({ id: cards.length, name, cost: CardData[name].cost });
      }
    }
    this.crownState.addCards(cards);
    for (let i = 0; i < 4; i++) this.crownState.drawCard();

    this.crownState.hand$.subscribe((hand) => {
      this.getClientByFaction(Faction.Crown)?.send("hand:update", { hand });
    });
    this.crownState.discard$.subscribe((discard) => {
      this.getClientByFaction(Faction.Crown)?.send("discard:update", {
        discard,
      });
    });
    this.crownState.coins$.subscribe((coins) => {
      this.getClientByFaction(Faction.Crown)?.send("coins:update", { coins });
    });
  }

  /** Starts the match once both factions are present and loaded. */
  private tryStartGame() {
    if (this.started) return;

    const players = [...this.players.values()];
    const hasBothFactions =
      players.some((p) => p.faction === Faction.Necro) &&
      players.some((p) => p.faction === Faction.Crown);
    if (!hasBothFactions || !players.every((p) => p.status === "ready")) return;

    this.started = true;

    // initial state sync
    const snapshot = this.snapshotSerializer();
    for (const client of this.clients) {
      client.send("snapshot", snapshot);
    }

    // each client gets its own stream of structural changes (entities/components added or removed)
    for (const sessionId of this.players.keys()) {
      this.observerSerializers.set(
        sessionId,
        createObserverSerializer(this.world, Networked, networkSyncComponents),
      );
    }

    this.pause("starting");
    let startDelayRemaining = START_DELAY_MS;

    let stepAccumulator = 0;
    let tickAccumulator = 0;
    let sendAccumulator = 0;

    this.setSimulationInterval((deltaTime) => {
      if (startDelayRemaining > 0) {
        startDelayRemaining -= deltaTime;
        if (startDelayRemaining <= 0) {
          this.crownState.start();
          this.crownClockRunning = true;
          this.resume("starting");
          // another pause (e.g. a dropped player) may still be in effect
          if (this.isPaused) this.crownState.pause();
        }
      }

      if (!this.isPaused) {
        this.checkForUpgradeRound();
      }

      if (!this.isPaused) {
        stepAccumulator = Math.min(
          stepAccumulator + deltaTime,
          MAX_STEPS_PER_INTERVAL * FIXED_TIMESTEP_MS,
        );

        while (stepAccumulator >= FIXED_TIMESTEP_MS && !this.isPaused) {
          stepAccumulator -= FIXED_TIMESTEP_MS;
          stepWorldTime(this.world, FIXED_TIMESTEP_MS);

          tickAccumulator += FIXED_TIMESTEP_MS;
          if (tickAccumulator >= TICK_INTERVAL_MS) {
            tickAccumulator -= TICK_INTERVAL_MS;
            this.tickSystems(this.world);
          }

          this.systems(this.world);
          this.stateDirty = true;
        }
      }

      sendAccumulator += deltaTime;
      if (sendAccumulator >= NETWORK_SEND_INTERVAL_MS) {
        sendAccumulator %= NETWORK_SEND_INTERVAL_MS;
        this.sendStateUpdates();
      }
    }, FIXED_TIMESTEP_MS);
  }

  private sendStateUpdates() {
    // Structural changes go first: component values for an entity the client
    // has not been told about yet would be written to the wrong local entity.
    for (const [sessionId, serializer] of this.observerSerializers) {
      // a dropped player's changes stay queued until they reconnect
      if (this.players.get(sessionId)?.status !== "ready") continue;
      const client = this.clients.getById(sessionId);
      if (!client) continue;

      const updates = serializer();
      if (updates.byteLength > 0) {
        client.send("observerUpdates", updates);
      }
    }

    // after the structure they refer to, before the values that follow them
    const events = this.eventRecorder.drain();
    if (events.length > 0) {
      for (const [sessionId, player] of this.players) {
        if (player.status !== "ready") continue;
        this.clients.getById(sessionId)?.send("events", events);
      }
    }

    // nothing moves while paused, so there is nothing new to send
    if (!this.stateDirty) return;
    this.stateDirty = false;

    const soaUpdates = this.soaSerialize(
      query(this.world, [Networked]) as readonly number[],
    );
    // only to players in sync: values for entities a client does not know
    // about yet would be written to the wrong local entity
    for (const [sessionId, player] of this.players) {
      if (player.status !== "ready") continue;
      this.clients.getById(sessionId)?.send("soaUpdates", soaUpdates);
    }
  }

  /** Holds the match for an upgrade round whenever the experience pool can pay for one. */
  private checkForUpgradeRound() {
    if (!this.upgradeRounds.tryPayForRound(this.world)) return;

    const participants = new Map<string, Faction>();
    for (const [sessionId, player] of this.players) {
      participants.set(sessionId, player.faction);
    }

    this.pause("upgrade");
    this.upgradeRounds
      .start({
        world: this.world,
        participants,
        onOffer: (offer) => this.broadcast("upgrade:start", offer),
        addCard: (card: Card) => this.crownState.addCards([card]),
      })
      .then(() => this.broadcast("upgrade:complete"))
      .catch((error) => console.error("Upgrade round failed:", error))
      .finally(() => this.resume("upgrade"));
  }

  private get isPaused() {
    return this.pauseReasons.size > 0;
  }

  private pause(reason: PauseReason) {
    this.pauseReasons.add(reason);
    this.syncPauseState();
  }

  private resume(reason: PauseReason) {
    this.pauseReasons.delete(reason);
    this.syncPauseState();
  }

  private syncPauseState() {
    const paused = this.isPaused;
    if (this.world.paused === paused) return;

    this.world.paused = paused;
    if (!this.crownClockRunning) return;
    if (paused) {
      this.crownState.pause();
    } else {
      this.crownState.resume();
    }
  }

  private endGame(winner: Faction, reason: "defeat" | "forfeit" = "defeat") {
    if (this.gameOver) return;
    this.gameOver = true;
    this.pause("gameOver");
    this.upgradeRounds.dispose();
    this.stopWaitingForReconnections();
    this.broadcast("gameOver", {
      winner,
      time: this.world.time.elapsed,
      reason,
    });
  }

  getEntitySnapshot(eid: number) {
    return {
      eid,
      components: getEntityComponents(this.world, eid),
      timestamp: Date.now(),
    };
  }

  onJoin(client: Client, options: { lobbySessionId: string }) {
    const faction = this.lobbyIdToFaction[options?.lobbySessionId];
    if (faction === undefined) {
      throw new Error("Unknown lobby session.");
    }

    this.players.set(client.sessionId, {
      eid: 0,
      status: "loading",
      faction,
    });

    client.send("session:init", { faction });
  }

  /**
   * The connection was lost unexpectedly: hold the match and keep the seat
   * open. The seat stays open until the player returns or the others decide
   * to end the match.
   */
  onDrop(client: Client) {
    const player = this.players.get(client.sessionId);
    if (!player || !this.started || this.gameOver) return;

    player.status = "disconnected";
    this.pause("disconnect");
    const reconnection = this.allowReconnection(client, "manual");
    // a refused or closed seat is handled in onLeave, not here
    reconnection.catch(() => {});
    this.pendingReconnections.set(client.sessionId, reconnection);

    this.broadcast("player:dropped", { faction: player.faction });

    // the minute is counted from the first drop
    if (!this.decisionTimeout && !this.canEndForDisconnect) {
      this.startDecisionTimer();
    }

    const anyoneConnected = [...this.players.values()].some(
      (p) => p.status !== "disconnected",
    );
    if (!anyoneConnected && !this.abandonedTimeout) {
      this.abandonedTimeout = setTimeout(
        () => this.stopWaitingForReconnections(),
        ABANDONED_ROOM_TIMEOUT_MS,
      );
    }
  }

  /** The player is back, but the match stays on hold until their game is rebuilt (see resyncPlayer). */
  onReconnect(client: Client) {
    const player = this.players.get(client.sessionId);
    if (!player) return;

    player.status = "resyncing";
    this.pendingReconnections.delete(client.sessionId);

    if (this.abandonedTimeout) clearTimeout(this.abandonedTimeout);
    this.abandonedTimeout = null;
  }

  /** Sends a reconnected player everything needed to rebuild the match, then lets it continue. */
  private resyncPlayer(client: Client, player: PlayerRecord) {
    client.send("snapshot", this.snapshotSerializer());
    this.observerSerializers.set(
      client.sessionId,
      createObserverSerializer(this.world, Networked, networkSyncComponents),
    );

    if (player.faction === Faction.Crown) {
      const { hand, discard, coins } = this.crownState.getState();
      client.send("hand:update", { hand });
      client.send("discard:update", { discard });
      client.send("coins:update", { coins });
    }

    const offer = this.upgradeRounds.getPendingOffer(client.sessionId);
    if (offer) client.send("upgrade:start", offer);

    player.status = "ready";
    this.broadcast("player:reconnected", { faction: player.faction });

    const stillMissing = [...this.players.values()].filter(
      (p) => p.status === "disconnected" || p.status === "resyncing",
    );
    if (stillMissing.length === 0) {
      this.clearDecisionTimer();
      this.resume("disconnect");
      return;
    }

    // someone else is still gone: bring this player up to date on the wait
    for (const missing of stillMissing) {
      client.send("player:dropped", { faction: missing.faction });
    }
    if (this.canEndForDisconnect) client.send("player:drop_timeout");
  }

  /** (Re)starts the minute after which connected players may end the match. */
  private startDecisionTimer() {
    this.clearDecisionTimer();
    this.decisionTimeout = setTimeout(() => {
      this.decisionTimeout = null;
      this.canEndForDisconnect = true;
      this.broadcast("player:drop_timeout");
    }, RECONNECT_DECISION_DELAY_MS);
  }

  private clearDecisionTimer() {
    if (this.decisionTimeout) clearTimeout(this.decisionTimeout);
    this.decisionTimeout = null;
    this.canEndForDisconnect = false;
  }

  private canDecideForDisconnect(client: Client) {
    return (
      this.canEndForDisconnect &&
      !this.gameOver &&
      this.players.get(client.sessionId)?.status === "ready"
    );
  }

  /** Closes every open seat. Each dropped player then leaves for good (see onLeave). */
  private stopWaitingForReconnections() {
    this.clearDecisionTimer();
    if (this.abandonedTimeout) clearTimeout(this.abandonedTimeout);
    this.abandonedTimeout = null;

    const pending = [...this.pendingReconnections.values()];
    this.pendingReconnections.clear();
    for (const reconnection of pending) reconnection.reject?.(false);
  }

  /** The player is gone for good (left on purpose or failed to reconnect). */
  onLeave(client: Client) {
    const player = this.players.get(client.sessionId);
    if (!player) return;

    this.players.delete(client.sessionId);
    this.observerSerializers.delete(client.sessionId);
    this.pendingReconnections.delete(client.sessionId);

    // a match cannot continue (or start) without both players
    if (!this.gameOver) {
      const winner =
        player.faction === Faction.Necro ? Faction.Crown : Faction.Necro;
      this.endGame(winner, "forfeit");
    }
  }

  onDispose() {
    if (this.startTimeout) clearTimeout(this.startTimeout);
    this.stopWaitingForReconnections();
    this.upgradeRounds.dispose();
    this.crownState.destroy();
    this.eventRecorder?.dispose();
    destroyGameWorld(this.world);
  }
}
