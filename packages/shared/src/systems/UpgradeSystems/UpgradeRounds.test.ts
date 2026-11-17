import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Health } from "../../components";
import { createUnitEntity } from "../../entities";
import type { Card } from "../../stores";
import { Faction, StatName, UnitName, type World } from "../../types";
import { createGameWorld } from "../../utils";
import { createStatUpdateSystem } from "../StatUpdateSystem";
import { UpgradeRounds, type UpgradeOffer } from "./UpgradeRounds";

const versusPlayers = () =>
  new Map<string, Faction>([
    ["necro", Faction.Necro],
    ["crown", Faction.Crown],
  ]);

describe("UpgradeRounds", () => {
  let world: World;

  beforeEach(() => {
    world = createGameWorld();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** starts a round and returns what was offered alongside the pending round */
  const start = (
    rounds: UpgradeRounds,
    participants: Map<string, Faction>,
    cards: Card[] = [],
  ) => {
    let offer!: UpgradeOffer;
    const done = rounds.start({
      world,
      participants,
      onOffer: (o) => (offer = o),
      addCard: (card) => cards.push(card),
    });
    return { offer, done };
  };

  describe("experience pool", () => {
    it("pays for a round only once the pool can afford it", () => {
      const rounds = new UpgradeRounds();
      const cost = rounds.getExpToNextUpgrade();

      world.experience = cost - 1;
      expect(rounds.tryPayForRound(world)).toBe(false);
      expect(world.experience).toBe(cost - 1);

      world.experience = cost + 7;
      expect(rounds.tryPayForRound(world)).toBe(true);
      expect(world.experience).toBe(7);
    });

    it("makes each round cost more than the last", async () => {
      const rounds = new UpgradeRounds();
      const first = rounds.getExpToNextUpgrade();

      const { offer, done } = start(rounds, new Map([["p", Faction.Necro]]));
      rounds.select("p", offer.necroOptions[0].id);
      await done;

      expect(rounds.getExpToNextUpgrade()).toBeGreaterThan(first);
    });

    it("does not pay for a second round while one is active", () => {
      const rounds = new UpgradeRounds();
      start(rounds, new Map([["p", Faction.Necro]]));
      world.experience = 100000;
      expect(rounds.tryPayForRound(world)).toBe(false);
    });
  });

  describe("offer", () => {
    it("offers three distinct options per faction, with a card option for the Crown", () => {
      const { offer } = start(new UpgradeRounds(), versusPlayers());

      expect(offer.necroOptions.length).toBe(3);
      expect(new Set(offer.necroOptions.map((o) => o.id)).size).toBe(3);
      expect(offer.necroOptions.every((o) => o.type === "stat")).toBe(true);

      expect(offer.crownOptions.length).toBe(3);
      expect(
        offer.crownOptions.filter((o) => o.type === "addCard").length,
      ).toBe(1);
    });

    it("only makes an offer to factions that are taking part", () => {
      const { offer } = start(
        new UpgradeRounds(),
        new Map([["solo", Faction.Crown]]),
      );
      expect(offer.necroOptions).toEqual([]);
      expect(offer.crownOptions.length).toBe(3);
    });

    it("reports no time limit unless one was configured", () => {
      expect(
        start(new UpgradeRounds(), versusPlayers()).offer.duration,
      ).toBeNull();
      expect(
        start(new UpgradeRounds({ durationMs: 30000 }), versusPlayers()).offer
          .duration,
      ).toBeGreaterThan(29000);
    });
  });

  describe("choosing", () => {
    it("finishes as soon as everyone has chosen and applies stat upgrades to living units", async () => {
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const rounds = new UpgradeRounds();
      const necromancer = createUnitEntity(world, UnitName.Necromancer, 0, 0);
      const skeleton = createUnitEntity(world, UnitName.Skeleton, 50, 0);
      vi.restoreAllMocks();

      const { offer, done } = start(rounds, new Map([["p", Faction.Necro]]));
      const pick = offer.necroOptions[0];
      if (pick.type !== "stat") throw new Error("expected a stat upgrade");
      const target =
        pick.unitName === UnitName.Skeleton ? skeleton : necromancer;
      const healthBefore = Health.max[target];

      rounds.select("p", pick.id);
      await done;
      createStatUpdateSystem()(world);

      expect(rounds.isRoundActive).toBe(false);
      for (const { name, value } of pick.statUpdates) {
        expect(world.unitUpgrades[pick.unitName]?.[name]).toBe(value);
        if (name === StatName.MaxHealth) {
          expect(Health.max[target]).toBe(healthBefore + value);
        }
      }
    });

    it("adds the chosen card to the Crown's deck", async () => {
      const cards: Card[] = [];
      const rounds = new UpgradeRounds();
      const { offer, done } = start(rounds, versusPlayers(), cards);
      const cardOption = offer.crownOptions.find((o) => o.type === "addCard")!;

      rounds.select("necro", offer.necroOptions[0].id);
      rounds.select("crown", cardOption.id);
      await done;

      expect(cards).toEqual([
        {
          name: cardOption.unitName,
          cost: cardOption.type === "addCard" ? cardOption.cost : -1,
        },
      ]);
    });

    it("ignores choices from strangers, for the other faction's options, and repeats", async () => {
      const rounds = new UpgradeRounds();
      const { offer, done } = start(rounds, versusPlayers());
      let finished = false;
      done.then(() => (finished = true));

      rounds.select("stranger", offer.necroOptions[0].id);
      rounds.select("necro", "addCard"); // a Crown option
      rounds.select("necro", "not-an-option");
      await Promise.resolve();
      expect(finished).toBe(false);
      expect(rounds.getPendingOffer("necro")).not.toBeNull();
      expect(rounds.getPendingOffer("stranger")).toBeNull();

      rounds.select("necro", offer.necroOptions[0].id);
      rounds.select("necro", offer.necroOptions[1].id); // already chose
      expect(rounds.getPendingOffer("necro")).toBeNull();
      expect(rounds.getPendingOffer("crown")).not.toBeNull();

      rounds.select("crown", offer.crownOptions[0].id);
      await done;
      expect(rounds.isRoundActive).toBe(false);
    });
  });

  describe("time limit", () => {
    it("waits indefinitely when there is none", async () => {
      vi.useFakeTimers();
      const rounds = new UpgradeRounds();
      const { offer, done } = start(rounds, new Map([["p", Faction.Necro]]));

      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(rounds.isRoundActive).toBe(true);

      rounds.select("p", offer.necroOptions[0].id);
      await done;
      expect(rounds.isRoundActive).toBe(false);
    });

    it("picks at random for anyone who runs out of time", async () => {
      vi.useFakeTimers();
      const rounds = new UpgradeRounds({ durationMs: 30000 });
      const { offer, done } = start(rounds, versusPlayers());

      rounds.select("crown", offer.crownOptions[0].id);
      await vi.advanceTimersByTimeAsync(29000);
      expect(rounds.isRoundActive).toBe(true);

      await vi.advanceTimersByTimeAsync(1500);
      await done;

      expect(rounds.isRoundActive).toBe(false);
      const upgradedUnits = Object.keys(world.unitUpgrades);
      expect(
        upgradedUnits.includes(UnitName.Necromancer) ||
          upgradedUnits.includes(UnitName.Skeleton),
      ).toBe(true);
    });
  });

  it("dispose abandons the active round without applying anything", async () => {
    const rounds = new UpgradeRounds();
    const { done } = start(rounds, versusPlayers());

    rounds.dispose();
    await done;

    expect(rounds.isRoundActive).toBe(false);
    expect(world.unitUpgrades).toEqual({});
    expect(rounds.tryPayForRound(world)).toBe(false);
  });
});
