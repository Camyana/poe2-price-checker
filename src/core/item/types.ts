/** Rarity as printed on the "Rarity:" line of the copied item text. */
export type Rarity =
  | 'Normal'
  | 'Magic'
  | 'Rare'
  | 'Unique'
  | 'Currency'
  | 'Gem'
  | 'Divination Card'
  | 'Quest'
  | 'Unknown';

/**
 * Where a modifier comes from. Mirrors the "(implicit)", "(rune)" etc. suffixes
 * in item text, and maps one-to-one onto trade stat types (see stat-index.ts).
 */
export type ModSource =
  | 'explicit'
  | 'implicit'
  | 'rune'
  | 'enchant'
  | 'fractured'
  | 'desecrated'
  | 'crafted'
  | 'skill';

export interface ItemMod {
  /**
   * The mod line with its source suffix, advanced roll ranges and advanced
   * notes (" — Unscalable Value") removed.
   */
  text: string;
  source: ModSource;
  /** Every number in the line, in order. "Adds 4 to 91 ..." -> [4, 91]. */
  values: number[];
  /**
   * The range each value can roll in, from the advanced copy (Ctrl+Alt+C):
   * "+174(150-200) to maximum Energy Shield" -> [{ min: 150, max: 200 }].
   * Lined up with values; undefined for a value shown without one. Absent
   * when the line has none (plain copy, or a fixed line).
   */
  ranges?: (RollRange | undefined)[];
  /**
   * The first and last word a line can roll, when it rolls a word and not a
   * number: "Only affects Passives in Large Ring(Very Small-Massive Ring)" ->
   * "Very Small-Massive Ring". Only the advanced copy says.
   */
  choices?: string;
  /**
   * The advanced copy listed it under a "{ ... Modifier }" header, so it is
   * certainly a mod line and not flavour text, numbers or not.
   */
  labelled?: boolean;
  /**
   * Set when the item raises this mod, as catalyst quality on jewellery does
   * ("— 34% Increased" in the advanced header). The advanced copy prints the
   * line as it rolled; text, values and ranges above are the raised ones,
   * which is what the item gives and what the trade site lists and searches.
   */
  raised?: { percent: number; rolled: Pick<ItemMod, 'text' | 'values' | 'ranges'> };
}

export interface RollRange {
  min: number;
  max: number;
}

export interface ItemRequirements {
  level?: number;
  str?: number;
  dex?: number;
  int?: number;
}

/**
 * Defence and other base properties as the item shows them, after local mods
 * and the item's current quality. Only the ones the item has are set.
 */
export interface EquipmentStats {
  armour?: number;
  evasion?: number;
  energyShield?: number;
  /** Runic Ward. */
  ward?: number;
  /** Block chance, in %. */
  block?: number;
  spirit?: number;
  /** Weapon physical damage as shown, [min, max]. */
  physical?: [number, number];
  /** Every fire, cold and lightning damage range on a weapon. */
  elemental?: [number, number][];
  attacksPerSecond?: number;
  /** Critical hit chance, in %. */
  critChance?: number;
}

/** The single-number EquipmentStats fields. */
export type EquipmentNumber = Exclude<keyof EquipmentStats, 'physical' | 'elemental'>;

export interface ParsedItem {
  /** The clipboard text exactly as it was copied. */
  raw: string;
  itemClass: string;
  rarity: Rarity;
  /** Unique or rare name. Undefined for items that only show a base type. */
  name?: string;
  /**
   * Base type. For magic items this is the full magic name until a resolver
   * (see resolveMagicBaseType) narrows it down using trade data.
   */
  baseType: string;
  itemLevel?: number;
  quality?: number;
  gemLevel?: number;
  waystoneTier?: number;
  stackSize?: { current: number; max: number };
  sockets?: number;
  /**
   * An Exceptional item (1.0): quality over the maximum, or one more augment
   * socket than the base can have. Only normal items say so in their name
   * ("Exceptional Spiny Talisman"); baseType has the word taken off.
   */
  exceptional?: boolean;
  requirements: ItemRequirements;
  /** Key/value lines such as "Armour: 120 (augmented)". Suffixes are stripped. */
  properties: Record<string, string>;
  /** Armour, evasion, energy shield, block and spirit lines, as numbers. */
  equipment?: EquipmentStats;
  identified: boolean;
  /**
   * An unidentified item's tier, 2 to 6: "Unidentified (Tier 4)" (1.0). The
   * higher the tier, the fewer low mod tiers it can roll.
   */
  unidentifiedTier?: number;
  corrupted: boolean;
  /** "Twice Corrupted": corrupted a second time (corrupted is true as well). */
  twiceCorrupted?: boolean;
  mirrored: boolean;
  /** Sanctified items can't be changed, quality included. */
  sanctified?: boolean;
  /** "Unmodifiable": the game won't let it be changed at all. */
  unmodifiable?: boolean;
  /** A trial item's "Area Level: 75" (Djinn Barya, Inscribed Ultimatum, Expedition Logbook). */
  areaLevel?: number;
  mods: ItemMod[];
  /** Note line set by the player (e.g. "~price 5 exalted"). */
  note?: string;
}
