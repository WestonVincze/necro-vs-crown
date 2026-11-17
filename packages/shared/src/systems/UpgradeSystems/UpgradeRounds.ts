import { CardData } from "../../data/CardData";
import {
  validStatsByUnitType,
  type StatUpgradeRange,
} from "../../data/Upgrades";
import type { Card } from "../../stores";
import {
  Faction,
  UnitName,
  type StatUpdate,
  type Upgrade,
  type World,
} from "../../types";
import { updateUnitBaseStats } from "../StatUpdateSystem";

/** Experience needed for the first upgrade round. */
const BASE_EXP = 50;
/** Each round costs this much more than the one before it. */
const EXP_GROWTH = 1.1;
const OPTIONS_PER_ROUND = 3;

type UnitWeights = Partial<Record<UnitName, number>>;

/** What players are shown when a round starts. */
export type UpgradeOffer = {
  necroOptions: Upgrade[];
  crownOptions: Upgrade[];
  /** time left to choose in ms, or null when the round waits for as long as it takes */
  duration: number | null;
};

export type UpgradeRoundsOptions = {
  /**
   * How long players have to choose. Anyone who runs out of time gets a
   * random pick. Null (the default) waits until everyone has chosen.
   */
  durationMs?: number | null;
};

export type StartUpgradeRoundOptions = {
  world: World;
  /** participant id -> faction, for everyone choosing an upgrade this round */
  participants: Map<string, Faction>;
  /** called once with the options on offer, before waiting for the choices */
  onOffer: (offer: UpgradeOffer) => void;
  /** called when a Crown participant picks a new card for their deck */
  addCard: (card: Card) => void;
};

/**
 * The one upgrade flow, used by every game mode.
 *
 * Killing units fills `world.experience`, a single pool shared by everyone in
 * the match. Each time the pool pays for a round, every participant is offered
 * a few upgrades for their faction and picks one. The host (server room or
 * solo scene) pauses the game for the duration of `start()` and decides who
 * takes part: both players in versus, just the one player in solo.
 */
export class UpgradeRounds {
  private readonly durationMs: number | null;

  private roundCount = 0;
  private necroUnitWeights: UnitWeights = {
    [UnitName.Necromancer]: 1,
    [UnitName.Skeleton]: 3,
  };
  private crownUnitWeights: UnitWeights = {
    [UnitName.Peasant]: 10,
  };

  /** participant id -> id of the option they picked */
  private selections = new Map<string, string>();
  /** the options each faction may pick from in the active round */
  private optionsByFaction = new Map<Faction, Upgrade[]>();
  private participants = new Map<string, Faction>();
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private onSelection: (() => void) | null = null;
  private active = false;
  private disposed = false;
  private roundEndsAt = 0;

  constructor({ durationMs = null }: UpgradeRoundsOptions = {}) {
    this.durationMs = durationMs;
  }

  get isDisposed() {
    return this.disposed;
  }

  get isRoundActive() {
    return this.active;
  }

  /** How much experience the next round costs. */
  getExpToNextUpgrade() {
    return Math.floor(BASE_EXP * Math.pow(EXP_GROWTH, this.roundCount));
  }

  /**
   * Pays for the next round out of the shared pool if it can be afforded.
   * @returns true when a round should be started now
   */
  tryPayForRound(world: World) {
    if (this.active || this.disposed) return false;

    const cost = this.getExpToNextUpgrade();
    if (world.experience < cost) return false;

    world.experience -= cost;
    return true;
  }

  /**
   * Runs one round: makes the offer, waits for every participant to choose
   * (or for time to run out) and applies the results to the world.
   */
  async start({
    world,
    participants,
    onOffer,
    addCard,
  }: StartUpgradeRoundOptions) {
    if (this.active || this.disposed) return;
    this.active = true;
    this.roundCount += 1;
    this.selections.clear();
    this.optionsByFaction.clear();
    this.participants = new Map(participants);
    this.roundEndsAt =
      this.durationMs === null ? 0 : Date.now() + this.durationMs;

    const factions = new Set(this.participants.values());

    if (factions.has(Faction.Necro)) {
      this.optionsByFaction.set(
        Faction.Necro,
        generateStatUpgradeOptions(this.necroUnitWeights, OPTIONS_PER_ROUND),
      );
    }

    if (factions.has(Faction.Crown)) {
      // the Crown always has the choice of growing its deck instead
      this.optionsByFaction.set(Faction.Crown, [
        ...generateStatUpgradeOptions(
          this.crownUnitWeights,
          OPTIONS_PER_ROUND - 1,
        ),
        generateAddCardUpgradeOption("addCard", this.roundCount),
      ]);
    }

    onOffer(this.createOffer());

    await this.waitForSelections();
    if (this.disposed) return;

    // anyone who ran out of time gets a random pick so nobody falls behind
    for (const [id, faction] of this.participants) {
      if (this.selections.has(id)) continue;
      const options = this.optionsByFaction.get(faction) ?? [];
      if (options.length === 0) continue;
      const pick = options[Math.floor(Math.random() * options.length)];
      this.selections.set(id, pick.id);
    }

    this.applyResults(world, addCard);
  }

  /** Records a participant's choice. Invalid or repeated choices are ignored. */
  select(participantId: string, optionId: string) {
    if (!this.active) return;
    if (this.selections.has(participantId)) return;

    const faction = this.participants.get(participantId);
    if (faction === undefined) return;

    // participants may only pick from the options offered to their own faction
    const options = this.optionsByFaction.get(faction) ?? [];
    if (!options.some((option) => option.id === optionId)) return;

    this.selections.set(participantId, optionId);
    this.onSelection?.();
  }

  /**
   * The offer a participant still has to answer in the active round, e.g. to
   * show it again after they reconnect. Null if they have nothing to pick.
   */
  getPendingOffer(participantId: string): UpgradeOffer | null {
    if (!this.active || this.selections.has(participantId)) return null;
    if (!this.participants.has(participantId)) return null;
    return this.createOffer();
  }

  /** Abandons any round in progress; call when the match is over. */
  dispose() {
    this.disposed = true;
    this.active = false;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    // let a pending start() finish without applying anything
    this.onSelection?.();
  }

  private createOffer(): UpgradeOffer {
    return {
      necroOptions: this.optionsByFaction.get(Faction.Necro) ?? [],
      crownOptions: this.optionsByFaction.get(Faction.Crown) ?? [],
      duration:
        this.durationMs === null
          ? null
          : Math.max(0, this.roundEndsAt - Date.now()),
    };
  }

  private waitForSelections(): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => {
        if (this.timeout) clearTimeout(this.timeout);
        this.timeout = null;
        this.onSelection = null;
        resolve();
      };

      if (this.durationMs !== null) {
        this.timeout = setTimeout(finish, this.durationMs);
      }

      this.onSelection = () => {
        if (this.disposed || this.selections.size >= this.participants.size) {
          finish();
        }
      };

      // nobody to wait for
      this.onSelection();
    });
  }

  private applyResults(world: World, addCard: (card: Card) => void) {
    for (const [id, optionId] of this.selections) {
      const faction = this.participants.get(id);
      const upgrade =
        faction === undefined
          ? undefined
          : this.optionsByFaction.get(faction)?.find((o) => o.id === optionId);
      if (!upgrade) continue;

      switch (upgrade.type) {
        case "stat":
          // queues the change for living units (applied by the StatUpdateSystem)
          // and records it in world.unitUpgrades for units created later
          updateUnitBaseStats(world, upgrade.unitName, upgrade.statUpdates);
          break;
        case "addCard":
          // units in the deck become eligible for stat upgrades, and more so
          // the more copies there are
          if (validStatsByUnitType[upgrade.unitName]) {
            this.crownUnitWeights[upgrade.unitName] =
              (this.crownUnitWeights[upgrade.unitName] ?? 0) + 1;
          }
          addCard({ name: upgrade.unitName, cost: upgrade.cost });
          break;
      }
    }

    this.selections.clear();
    this.optionsByFaction.clear();
    this.active = false;
  }
}

export function rollUnitType(weights: UnitWeights): UnitName {
  const entries = Object.entries(weights) as [UnitName, number][];
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);

  let roll = Math.random() * total;

  for (const [unitName, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return unitName;
  }

  // Fallback to last entry in case of floating point imprecision
  return entries[entries.length - 1][0];
}

/** Stronger Crown units become available as cards the longer the match goes on. */
function generateAddCardUpgradeOption(id: string, roundCount: number): Upgrade {
  const unitName = rollUnitType({
    [UnitName.Militia]: roundCount,
    [UnitName.Guard]: Math.floor(roundCount / 3),
    [UnitName.Doppelsoldner]: Math.floor(roundCount / 6),
    [UnitName.Archer]: Math.floor(roundCount / 6),
    [UnitName.Paladin]: Math.floor(roundCount / 10),
  });

  return {
    id,
    type: "addCard",
    unitName,
    cost: CardData[unitName]?.cost ?? 0,
  };
}

function generateStatUpgradeOptions(
  unitWeights: UnitWeights,
  count: number,
): Upgrade[] {
  // there can't be more distinct options than there are upgrade definitions
  const available = new Set<string>();
  for (const unitName of Object.keys(unitWeights) as UnitName[]) {
    for (const definition of validStatsByUnitType[unitName] ?? []) {
      available.add(definition.id);
    }
  }
  const target = Math.min(count, available.size);

  const upgrades: Upgrade[] = [];
  while (upgrades.length < target) {
    const unitName = rollUnitType(unitWeights);
    const [id, statUpdates] = generateStatUpgrade(unitName, Math.random());

    if (!upgrades.find((u) => u.id === id)) {
      upgrades.push({ id, type: "stat", unitName, statUpdates });
    }
  }

  return upgrades;
}

/**
 * Interpolates between min and max using a 0-1 rarity value.
 * rarity 0 = min, rarity 1 = max
 */
function applyRarity(range: StatUpgradeRange, rarity: number): number {
  const clamped = Math.max(0, Math.min(1, rarity));
  return Number((range.min + (range.max - range.min) * clamped).toFixed(2));
}

export function generateStatUpgrade(
  unitType: UnitName,
  rarity: number,
): [string, StatUpdate[]] {
  const definitions = validStatsByUnitType[unitType];
  if (!definitions?.length)
    throw new Error(`No upgrade config for ${unitType}`);

  const definition =
    definitions[Math.floor(Math.random() * definitions.length)];

  return [
    definition.id,
    definition.stats.map(({ name, range }) => ({
      name,
      value: applyRarity(range, rarity),
    })),
  ];
}
