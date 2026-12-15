/**
 * Shapes of the bundled mod table (mod-data.json, written by
 * scripts/build-mod-data.mjs) and of the reports the tier checker and
 * abyss crafting card are drawn from (TierReport, AbyssReport).
 */
import type { ModSource } from '../item/types';

export type AffixType = 'Prefix' | 'Suffix';
export type AbyssLord = 'Amanamu' | 'Ulaman' | 'Kurgal';

/** One row of the game's mod table, as scripts/build-mod-data.mjs writes it. */
export interface ModEntry {
  id: string;
  type: AffixType;
  /** "of the Brute", "Virile"... */
  affix: string;
  /** Stat lines with roll ranges, e.g. "+(5-8) to Strength". */
  lines: string[];
  /** Mod level: the item level needed to roll it. */
  level: number;
  /** Mods in the same group can't be on an item together; tiers live inside a group. */
  group: string;
  /** Spawn weights; the first key the base has decides (PoB/game rule). */
  weights: [string, number][];
  tags: string[];
  /** Only obtainable through Desecration (abyss lord mods). */
  desecrated?: boolean;
  lord?: AbyssLord;
}

export interface BaseEntry {
  /** "Ring", "Body Armour", "One Hand Mace"... */
  type: string;
  /** "Armour/Evasion", "Radius"... */
  sub?: string;
  tags: string[];
}

export interface ModData {
  source: string;
  generated: string;
  mods: ModEntry[];
  bases: Record<string, BaseEntry>;
}

/** One number on a mod line and where it sits inside the tier's range. */
export interface RollValue {
  value: number;
  min: number;
  max: number;
}

export interface LadderStep {
  tier: number;
  level: number;
  affix: string;
  /** Stat text with ranges, e.g. "+(70-84) to maximum Life". */
  text: string;
  /** Your item's level is too low to roll this tier. */
  aboveItemLevel: boolean;
  /** Below the Ancient bone's minimum modifier level. */
  belowAncientFloor: boolean;
}

export type MatchStatus = 'matched' | 'out-of-range' | 'unknown';

export interface ModTierRow {
  /** The mod lines as shown on the item, without roll ranges. */
  lines: string[];
  type?: AffixType;
  source: ModSource;
  affix?: string;
  status: MatchStatus;
  /** The mod group (one mod per group per item). */
  group?: string;
  /** 1 = best. */
  tier?: number;
  /** How many tiers this base can roll for this mod. */
  tierCount?: number;
  /** The tier the game printed (advanced copy), if any. */
  gameTier?: number;
  modLevel?: number;
  values: RollValue[];
  /** 0-100: how high the roll sits inside this tier's range(s). */
  rollPercent?: number;
  /** Best tier this item level can roll. */
  bestTierAtItemLevel?: number;
  /** Desecrated-only abyss lord mod. */
  lord?: AbyssLord;
  desecratedOnly?: boolean;
  ladder: LadderStep[];
}

export type BoneKind = 'Jawbone' | 'Rib' | 'Collarbone' | 'Cranium';

export interface LordModOption {
  lord: AbyssLord;
  type: AffixType;
  text: string;
  level: number;
  /** An item mod already uses this group, so it can't roll. */
  blocked: boolean;
}

export interface AbyssReport {
  bone?: BoneKind;
  canDesecrate: boolean;
  /** Why it can't be desecrated (or caveats when it can). */
  notes: string[];
  prefixes: number;
  suffixes: number;
  maxAffixes: number;
  hasDesecrated: boolean;
  unrevealed: number;
  /** A Gnawed bone only works on items up to this item level. */
  gnawedMaxItemLevel: number;
  /** Ancient bones only roll mods of at least this level. */
  ancientMinModLevel: number;
  lordMods: LordModOption[];
}

export interface TierReport {
  name?: string;
  baseType: string;
  itemClass: string;
  rarity: string;
  itemLevel?: number;
  /** The base was found in the data (tiers are exact for it). */
  baseKnown: boolean;
  /** The text came from Ctrl+Alt+C (has the game's own tiers and affix names). */
  advanced: boolean;
  rows: ModTierRow[];
  abyss: AbyssReport;
  dataSource: string;
  dataDate: string;
}
