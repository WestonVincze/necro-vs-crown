import type { SoundDefinition, SoundManifest } from "./types";

/**
 * Every sound effect in the game.
 *
 * Files go in `packages/client/static/sfx/` and are listed here relative to
 * that folder. A sound may have several files (variants); see `mode` in
 * SoundDefinition for how they rotate. Every play also gets slight random
 * pitch/volume variation (`pitchVariance`, `volumeVariance`).
 *
 * The game asks for sounds by id, most specific first (see context.ts), and
 * plays the first id listed here that has files. Ids it asks for:
 *
 *   impact.<weapon>.<armor>  a hit landing, e.g. impact.bone.metal
 *   impact.<weapon>          a hit by that weapon on anything
 *   impact.<armor>           a hit on that armor by anything
 *   impact                   any hit
 *   impact.crit              layered on top of the impact for critical hits
 *   miss.<weapon> / miss     an attack that missed (whoosh)
 *   launch.arrow             an arrow being fired
 *   death.<unit> / death.<armor> / death
 *   footstep.<unit> / footstep.<feet>
 *   spell.<spell>.cast       loops while a spell charges, e.g. spell.summon.cast
 *   spell.<spell>.release    when the spell goes off
 *   spell.cast / spell.release
 *   ui.click, ui.upgrade-offer, ui.game-over
 *
 *   weapons: bone, blade, blunt, pierce, arrow, magic
 *   armor:   bone, cloth, leather, metal, flesh, stone
 *   feet:    bone, boots, bare
 *   units:   necromancer, skeleton, peasant, militia, guard, paladin,
 *            doppelsoldner, archer, berserker, priest
 *   spells:  summon, holy-nova, divine-light
 *
 * Which unit uses which material is set in UNIT_AUDIO (context.ts).
 *
 * In development the console lists each sound the game asked for that has no
 * files yet, and what it played instead.
 */

/** "impact/bone-metal", 3 -> impact/bone-metal-1.ogg ... impact/bone-metal-3.ogg */
export const numbered = (base: string, count: number, extension = "ogg") =>
  Array.from({ length: count }, (_, i) => `${base}-${i + 1}.${extension}`);

const impact = (files: string[], extra: Partial<SoundDefinition> = {}) => ({
  files,
  maxInstances: 6,
  delayVariance: 15,
  priority: 60,
  ...extra,
});

const footstep = (files: string[]): SoundDefinition => ({
  files,
  volume: 0.35,
  pitchVariance: 1,
  volumeVariance: 0.25,
  // a marching horde should sound like a crowd, not a machine gun
  maxInstances: 5,
  cooldown: 35,
  priority: 10,
});

export const SOUNDS: SoundManifest = {
  // --- combat --------------------------------------------------------------
  impact: impact(["hurt.wav"], { volume: 0.3 }),
  "impact.crit": impact([], { priority: 70 }),

  // examples of specific impacts, filled in as sounds are recorded:
  "impact.bone.metal": impact([]),
  "impact.bone.cloth": impact([]),
  "impact.bone.leather": impact([]),

  miss: {
    files: ["miss.wav"],
    volume: 0.6,
    maxInstances: 4,
    delayVariance: 15,
  },

  "launch.arrow": { files: [], volume: 0.5, maxInstances: 4 },

  death: { files: [], maxInstances: 4, priority: 70 },

  // --- movement --------------------------------------------------------------
  "footstep.bone": footstep([]),
  "footstep.boots": footstep([]),
  "footstep.bare": footstep([]),

  // --- spells ----------------------------------------------------------------
  "spell.summon.cast": { files: [], loop: true, maxInstances: 2, priority: 80 },
  "spell.summon.release": { files: [], priority: 80 },
  "spell.holy-nova.cast": { files: [], loop: true, maxInstances: 3 },
  "spell.holy-nova.release": { files: [], priority: 70 },
  "spell.divine-light.cast": { files: [], loop: true, maxInstances: 3 },
  "spell.divine-light.release": { files: [], priority: 70 },

  // --- interface (not positional) --------------------------------------------
  "ui.click": { files: [], bus: "ui", volume: 0.6, pitchVariance: 0.3 },
  "ui.upgrade-offer": { files: [], bus: "ui", pitchVariance: 0 },
  "ui.game-over": { files: [], bus: "ui", pitchVariance: 0, priority: 100 },
};
