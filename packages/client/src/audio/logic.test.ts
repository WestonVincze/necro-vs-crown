import { describe, expect, it } from "vitest";
import {
  Faction,
  SpellName,
  UnitName,
  type AttackEvent,
} from "@necro-crown/shared";
import { VariantPicker } from "./VariantPicker";
import { computeSpatial, rollVoiceParams, semitonesToRate } from "./variation";
import { FootstepTracker } from "./FootstepTracker";
import {
  attackCues,
  deathCues,
  footstepCues,
  spellCastCues,
  spellReleaseCues,
} from "./context";

/** deterministic pseudo-random numbers */
const seeded =
  (seed = 1) =>
  () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

describe("VariantPicker", () => {
  it("shuffle plays every file once per round and never the same file twice in a row", () => {
    const picker = new VariantPicker(4, "shuffle", seeded(7));
    const picks = Array.from({ length: 400 }, () => picker.next());

    for (let round = 0; round < 100; round++) {
      const slice = picks.slice(round * 4, round * 4 + 4);
      expect(new Set(slice).size).toBe(4);
    }
    for (let i = 1; i < picks.length; i++) {
      expect(picks[i]).not.toBe(picks[i - 1]);
    }
  });

  it("cycle goes in order", () => {
    const picker = new VariantPicker(3, "cycle");
    expect(Array.from({ length: 7 }, () => picker.next())).toEqual([
      0, 1, 2, 0, 1, 2, 0,
    ]);
  });

  it("random stays in range", () => {
    const picker = new VariantPicker(5, "random", seeded(3));
    for (let i = 0; i < 100; i++) {
      const pick = picker.next();
      expect(pick).toBeGreaterThanOrEqual(0);
      expect(pick).toBeLessThan(5);
    }
  });

  it("a single file is always picked", () => {
    expect(new VariantPicker(1, "shuffle").next()).toBe(0);
  });
});

describe("variation", () => {
  it("converts semitones to playback rate", () => {
    expect(semitonesToRate(0)).toBe(1);
    expect(semitonesToRate(12)).toBeCloseTo(2);
    expect(semitonesToRate(-12)).toBeCloseTo(0.5);
  });

  it("keeps volume and pitch within the configured variance", () => {
    const random = seeded(11);
    for (let i = 0; i < 200; i++) {
      const params = rollVoiceParams(
        { files: [], volume: 0.5, volumeVariance: 0.2, pitchVariance: 1 },
        {},
        random,
      );
      expect(params.gain).toBeGreaterThanOrEqual(0.4);
      expect(params.gain).toBeLessThanOrEqual(0.6);
      expect(params.rate).toBeGreaterThanOrEqual(semitonesToRate(-1));
      expect(params.rate).toBeLessThanOrEqual(semitonesToRate(1));
    }
  });

  it("is full volume on screen and silent well past it", () => {
    const listener = { x: 100, y: 100, halfWidth: 200, halfHeight: 100 };
    expect(computeSpatial({ x: 250, y: 150 }, listener).gain).toBe(1);
    expect(computeSpatial({ x: 400, y: 100 }, listener).gain).toBeCloseTo(0.5);
    expect(computeSpatial({ x: 2000, y: 100 }, listener).gain).toBe(0);
    expect(computeSpatial({ x: -100, y: 100 }, listener).pan).toBeLessThan(0);
    expect(computeSpatial({ x: 100, y: 100 }, listener).pan).toBe(0);
  });
});

describe("FootstepTracker", () => {
  it("steps once per stride walked, whatever the frame rate", () => {
    const slow = new FootstepTracker();
    const fast = new FootstepTracker();
    let slowSteps = 0;
    let fastSteps = 0;

    slow.update(1, { x: 0, y: 0 }, 30);
    fast.update(1, { x: 0, y: 0 }, 30);
    for (let x = 1; x <= 300; x++)
      if (fast.update(1, { x, y: 0 }, 30)) fastSteps++;
    for (let x = 10; x <= 300; x += 10)
      if (slow.update(1, { x, y: 0 }, 30)) slowSteps++;

    expect(fastSteps).toBe(slowSteps);
    expect(fastSteps).toBeGreaterThanOrEqual(9);
    expect(fastSteps).toBeLessThanOrEqual(10);
  });

  it("does not step when standing still or when moved instantly", () => {
    const tracker = new FootstepTracker();
    tracker.update(2, { x: 0, y: 0 }, 30);
    expect(tracker.update(2, { x: 0, y: 0 }, 30)).toBe(false);
    expect(tracker.update(2, { x: 1000, y: 0 }, 30)).toBe(false);
  });
});

describe("contextual cues", () => {
  const attack = (overrides: Partial<AttackEvent>): AttackEvent => ({
    attacker: UnitName.Skeleton,
    target: UnitName.Paladin,
    ranged: false,
    result: "hit",
    amount: 5,
    position: { x: 0, y: 0 },
    ...overrides,
  });

  it("a skeleton hitting a paladin asks for bone on metal first", () => {
    expect(attackCues(attack({}))).toEqual([
      ["impact.bone.metal", "impact.bone", "impact.metal", "impact"],
    ]);
  });

  it("a skeleton hitting a peasant asks for bone on cloth", () => {
    expect(attackCues(attack({ target: UnitName.Peasant }))[0][0]).toBe(
      "impact.bone.cloth",
    );
  });

  it("critical hits add a layer on top of the impact", () => {
    const layers = attackCues(attack({ result: "crit" }));
    expect(layers).toHaveLength(2);
    expect(layers[1]).toEqual(["impact.crit"]);
  });

  it("misses ask for the weapon's whoosh", () => {
    expect(attackCues(attack({ result: "miss" }))).toEqual([
      ["miss.bone", "miss"],
    ]);
  });

  it("the archer tower shoots arrows and buildings are stone", () => {
    expect(
      attackCues(
        attack({ attacker: null, ranged: true, target: UnitName.Skeleton }),
      )[0][0],
    ).toBe("impact.arrow.bone");
    expect(attackCues(attack({ target: null }))[0][0]).toBe(
      "impact.bone.stone",
    );
  });

  it("deaths, footsteps and spells go from the unit or spell to the general sound", () => {
    expect(
      deathCues({
        unit: UnitName.Doppelsoldner,
        faction: Faction.Crown,
        position: { x: 0, y: 0 },
      }),
    ).toEqual(["death.doppelsoldner", "death.metal", "death"]);
    expect(footstepCues(UnitName.Skeleton)).toEqual([
      "footstep.skeleton",
      "footstep.bone",
    ]);
    expect(spellCastCues(SpellName.HolyNova)).toEqual([
      "spell.holy-nova.cast",
      "spell.cast",
    ]);
    expect(spellReleaseCues(SpellName.Summon)[0]).toBe("spell.summon.release");
  });
});
