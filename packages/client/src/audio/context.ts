import {
  SpellName,
  UnitName,
  type AttackEvent,
  type DeathEvent,
} from "@necro-crown/shared";

/**
 * Turns game events into sound ids.
 *
 * Every cue resolves to a list of ids from most to least specific. The engine
 * plays the first one that has files, so the game can ask for exactly the
 * sound it wants ("impact.bone.metal") while only general sounds ("impact")
 * have been recorded. Adding a file for a specific id makes it take over with
 * no code changes.
 */

/** What a unit hits with. */
export type WeaponMaterial =
  | "bone"
  | "blade"
  | "blunt"
  | "pierce"
  | "arrow"
  | "magic";
/** What a unit is hit on. */
export type ArmorMaterial =
  | "bone"
  | "cloth"
  | "leather"
  | "metal"
  | "flesh"
  | "stone";
/** What a unit walks on. */
export type FootMaterial = "bone" | "boots" | "bare";

export type UnitAudio = {
  weapon: WeaponMaterial;
  armor: ArmorMaterial;
  feet: FootMaterial;
  /** world units walked between footsteps */
  stride: number;
};

export const UNIT_AUDIO: Record<UnitName, UnitAudio> = {
  [UnitName.Necromancer]: {
    weapon: "magic",
    armor: "cloth",
    feet: "boots",
    stride: 46,
  },
  [UnitName.Skeleton]: {
    weapon: "bone",
    armor: "bone",
    feet: "bone",
    stride: 30,
  },
  [UnitName.Peasant]: {
    weapon: "blunt",
    armor: "cloth",
    feet: "bare",
    stride: 42,
  },
  [UnitName.Militia]: {
    weapon: "pierce",
    armor: "leather",
    feet: "boots",
    stride: 44,
  },
  [UnitName.Guard]: {
    weapon: "blade",
    armor: "metal",
    feet: "boots",
    stride: 44,
  },
  [UnitName.Paladin]: {
    weapon: "blunt",
    armor: "metal",
    feet: "boots",
    stride: 46,
  },
  [UnitName.Doppelsoldner]: {
    weapon: "blade",
    armor: "metal",
    feet: "boots",
    stride: 46,
  },
  [UnitName.Archer]: {
    weapon: "arrow",
    armor: "leather",
    feet: "boots",
    stride: 42,
  },
  [UnitName.Berserker]: {
    weapon: "blade",
    armor: "flesh",
    feet: "bare",
    stride: 40,
  },
  [UnitName.Priest]: {
    weapon: "blunt",
    armor: "cloth",
    feet: "boots",
    stride: 42,
  },
};

/** Attacks from non-units (the archer tower) and hits on non-units (buildings). */
const NON_UNIT_WEAPON: Record<"melee" | "ranged", WeaponMaterial> = {
  melee: "blunt",
  ranged: "arrow",
};
const NON_UNIT_ARMOR: ArmorMaterial = "stone";

const kebab = (value: string) =>
  value.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();

export const weaponOf = (
  unit: UnitName | null,
  ranged: boolean,
): WeaponMaterial =>
  unit
    ? (UNIT_AUDIO[unit]?.weapon ?? NON_UNIT_WEAPON.melee)
    : NON_UNIT_WEAPON[ranged ? "ranged" : "melee"];

export const armorOf = (unit: UnitName | null): ArmorMaterial =>
  unit ? (UNIT_AUDIO[unit]?.armor ?? NON_UNIT_ARMOR) : NON_UNIT_ARMOR;

/** Sounds for an attack landing, missing, or landing critically. Each inner list is one layer. */
export const attackCues = (event: AttackEvent): string[][] => {
  const weapon = weaponOf(event.attacker, event.ranged);
  const armor = armorOf(event.target);

  if (event.result === "miss") {
    return [[`miss.${weapon}`, "miss"]];
  }

  const impact = [
    `impact.${weapon}.${armor}`,
    `impact.${weapon}`,
    `impact.${armor}`,
    "impact",
  ];

  // a crit plays the normal impact with an extra layer on top
  return event.result === "crit" ? [impact, ["impact.crit"]] : [impact];
};

export const deathCues = (event: DeathEvent): string[] => {
  if (!event.unit) return [`death.${NON_UNIT_ARMOR}`, "death"];
  return [
    `death.${kebab(event.unit)}`,
    `death.${armorOf(event.unit)}`,
    "death",
  ];
};

export const footstepCues = (unit: UnitName): string[] => {
  const feet = UNIT_AUDIO[unit]?.feet ?? "boots";
  return [`footstep.${kebab(unit)}`, `footstep.${feet}`];
};

const spellKey = (spell: SpellName) => {
  const name = SpellName[spell];
  return name ? kebab(name) : "unknown";
};

/** Held while the spell charges (should loop). */
export const spellCastCues = (spell: SpellName): string[] => [
  `spell.${spellKey(spell)}.cast`,
  "spell.cast",
];

/** Played when the spell goes off. */
export const spellReleaseCues = (spell: SpellName): string[] => [
  `spell.${spellKey(spell)}.release`,
  "spell.release",
];

export const projectileLaunchCues = (): string[] => ["launch.arrow"];
