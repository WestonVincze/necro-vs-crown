import { onSceneEnd } from "$game/sceneLifecycle";
import { addComponent, addEntity } from "bitecs";
import { GameObjects, Scene } from "phaser";
import {
  type System,
  Player,
  createUnitEntity,
  createBonesEntity,
  Faction,
  Behavior,
  Behaviors,
  createTargetSpawnerEntity,
  UnitName,
  CoinAccumulator,
  Coin,
  createDeathSystem,
  type Pipeline,
  type World,
  profiler,
  Position,
  GridCell,
  Cursor,
  getGridCellFromPosition,
  CrownStateStore,
  generateMockCards,
  createUnitSpawnerSystem,
  createCoreSimulationSystems,
  createTickSystems,
  createGameWorld,
  destroyGameWorld,
  stepWorldTime,
  FIXED_TIMESTEP_MS,
  TICK_INTERVAL_MS,
  pipeline,
  UpgradeRounds,
  type Card,
} from "@necro-crown/shared";
import {
  createInputHandlerSystem,
  createHitSplatSystem,
  createDrawCollisionSystem,
  createSpriteSystem,
  createDrawSpellEffectSystem,
  createHealthBarSystem,
  createPathDebugDrawer,
  createSoundSystem,
} from "$game/systems";
import { music } from "../../audio";
import {
  bindWorldEventsToStores,
  installDebugToggle,
} from "$game/GameEventBridge";
import { crownClientState } from "$game/Crown";
import { isDebugMode, pendingUpgrade } from "../../stores/GameEventStore";
import { buildTileMap } from "../../helpers/TileMap";
import { initializeCrownControls } from "../../input/CrownControls";
import { initializeNecroMouseControls } from "../../input/NecroMouseControls";

/** Never simulate more than this many steps in one frame; excess time is dropped. */
const MAX_STEPS_PER_FRAME = 5;

export class SoloModeScene extends Scene {
  private playerType!: Faction;

  private world!: World;

  private initializeEntities: () => void = () => {};

  /** gameplay: advances in fixed steps */
  private simulationSystems!: Pipeline;
  /** low-frequency gameplay (targeting) */
  private tickSystems!: Pipeline;
  /** drawing: runs once per rendered frame */
  private renderSystems!: Pipeline;

  private spriteMap = new Map<number, GameObjects.Sprite | GameObjects.Rope>();
  private stepAccumulator = 0;
  private tickAccumulator = 0;

  /** solo rounds have a single participant (the player) and no time limit */
  private upgradeRounds!: UpgradeRounds;
  private crownState: CrownStateStore | null = null;

  constructor() {
    super("SoloModeScene");
  }

  init(data: { player: Faction }) {
    // ensure input is enabled in config
    this.playerType = data.player;
  }

  create() {
    this.spriteMap = new Map();
    this.stepAccumulator = 0;
    this.tickAccumulator = 0;

    this.upgradeRounds = new UpgradeRounds();
    this.crownState = null;

    const { gridData } = buildTileMap(this);

    this.world = createGameWorld({ networkType: "offline", gridData });

    // mode specific systems that run before / after the core simulation
    let modeSystems: { pre: System[]; post: System[] } = {
      pre: [],
      post: [],
    };

    // Faction specific configurations
    switch (this.playerType) {
      case Faction.Crown:
        this.initializeEntities = () => {
          // create player
          const crown = addEntity(this.world);
          addComponent(this.world, crown, Player);
          addComponent(this.world, crown, Coin);
          addComponent(this.world, crown, CoinAccumulator);
          Coin.current[crown] = 0;
          Coin.max[crown] = 10;
          CoinAccumulator.amount[crown] = 1;
          CoinAccumulator.frequency[crown] = 1000;

          // create starting units
          for (let i = 0; i < 5; i++) {
            const eid = createUnitEntity(
              this.world,
              UnitName.Skeleton,
              Math.random() * 750,
              Math.random() * 750,
            );
            addComponent(this.world, eid, Behavior);
            Behavior.type[eid] = Behaviors.AutoTarget;
          }
        };
        // dead Crown units rise again as skeletons
        modeSystems.post = [
          createDeathSystem(this.world, { crownRemains: "skeleton" }),
        ];

        const crownState = new CrownStateStore();
        this.crownState = crownState;
        onSceneEnd(this, () => crownState.destroy());
        crownState.start();
        const { hand$, discard$, coins$ } = crownState;
        hand$.subscribe((hand) => crownClientState.applyHandUpdate(hand));
        discard$.subscribe((discard) =>
          crownClientState.applyDiscardUpdate(discard),
        );
        coins$.subscribe((coins) => crownClientState.applyCoinsUpdate(coins));
        crownState.addCards(generateMockCards(8));
        crownState.drawCard();
        crownState.drawCard();
        crownState.drawCard();
        crownState.drawCard();
        initializeCrownControls(this, (id, x, y) => {
          crownState.playCard(id, (name) =>
            createUnitEntity(this.world, name, x, y),
          );
        });
        break;

      case Faction.Necro:
        this.initializeEntities = () => {
          // create Necro player
          const necro = createUnitEntity(
            this.world,
            UnitName.Necromancer,
            0,
            1600,
          );

          createTargetSpawnerEntity(this.world, necro);
          for (let i = 0; i < 5; i++) {
            createBonesEntity(
              this.world,
              Math.random() * 400 - 200,
              Math.random() * 200 + 1600,
            );
          }
        };

        modeSystems.pre = [createInputHandlerSystem(this)];
        modeSystems.post = [
          createDeathSystem(this.world, { crownRemains: "bones" }),
        ];

        const cursorEid = addEntity(this.world);
        addComponent(this.world, cursorEid, Cursor);
        addComponent(this.world, cursorEid, Position);
        addComponent(this.world, cursorEid, GridCell);

        initializeNecroMouseControls(this, (x, y) => {
          Position.x[cursorEid] = x;
          Position.y[cursorEid] = y;
          const gridCellPosition = getGridCellFromPosition({ x, y });
          GridCell.x[cursorEid] = gridCellPosition.x;
          GridCell.y[cursorEid] = gridCellPosition.y;
        });
        break;
    }

    const pathDebug = createPathDebugDrawer(this);

    this.simulationSystems = pipeline([
      ...modeSystems.pre,
      createUnitSpawnerSystem(),
      ...createCoreSimulationSystems(this.world, {
        followTarget: { onPathChanged: pathDebug.onPathChanged },
      }),
      ...modeSystems.post,
    ]);

    this.tickSystems = pipeline(createTickSystems());

    const sounds = createSoundSystem(this.world, this);

    this.renderSystems = pipeline([
      createDrawCollisionSystem(this.world, this),
      createDrawSpellEffectSystem(this.world, this),
      createSpriteSystem(this.world, this, this.spriteMap, this.playerType),
      createHealthBarSystem(this.world, this),
      sounds.system,
    ]);

    // reactive systems
    createHitSplatSystem(this.world, this);

    /** INITIALIZE ENTITIES */
    this.initializeEntities();

    installDebugToggle(this);
    const unbindEvents = bindWorldEventsToStores(this.world);

    music.play("game");

    onSceneEnd(this, () => {
      music.play("menu");
      unbindEvents();
      this.upgradeRounds.dispose();
      pendingUpgrade.set(null);
      destroyGameWorld(this.world);
    });
  }

  /** Holds the game for an upgrade round whenever the experience pool can pay for one. */
  private checkForUpgradeRound() {
    if (!this.upgradeRounds.tryPayForRound(this.world)) return;

    const LOCAL_PLAYER = "local";
    const isCrown = this.playerType === Faction.Crown;

    this.world.paused = true;
    this.crownState?.pause();

    this.upgradeRounds
      .start({
        world: this.world,
        participants: new Map([[LOCAL_PLAYER, this.playerType]]),
        onOffer: (offer) =>
          pendingUpgrade.set({
            options: isCrown ? offer.crownOptions : offer.necroOptions,
            duration: offer.duration,
            onSelect: (optionId) =>
              this.upgradeRounds.select(LOCAL_PLAYER, optionId),
          }),
        addCard: (card: Card) => this.crownState?.addCards([card]),
      })
      .catch((error) => console.error("Upgrade round failed:", error))
      .finally(() => {
        // the scene may have ended while the picker was open
        if (!this.upgradeRounds.isDisposed) {
          pendingUpgrade.set(null);
          this.world.paused = false;
          this.crownState?.resume();
        }
      });
  }

  update(time: number, delta: number): void {
    profiler.start("FRAME_TIMER");

    if (!this.world.paused) this.checkForUpgradeRound();

    // Gameplay advances in fixed steps so it plays the same at any frame
    // rate (and the same as the server does in versus mode).
    if (!this.world.paused) {
      this.stepAccumulator = Math.min(
        this.stepAccumulator + delta,
        MAX_STEPS_PER_FRAME * FIXED_TIMESTEP_MS,
      );

      while (this.stepAccumulator >= FIXED_TIMESTEP_MS && !this.world.paused) {
        this.stepAccumulator -= FIXED_TIMESTEP_MS;
        stepWorldTime(this.world, FIXED_TIMESTEP_MS);

        this.tickAccumulator += FIXED_TIMESTEP_MS;
        if (this.tickAccumulator >= TICK_INTERVAL_MS) {
          this.tickAccumulator -= TICK_INTERVAL_MS;
          this.tickSystems(this.world);
          if (isDebugMode()) profiler.logResults();
        }

        this.simulationSystems(this.world);
      }
    }

    this.renderSystems(this.world);

    profiler.end("FRAME_TIMER");
  }
}
