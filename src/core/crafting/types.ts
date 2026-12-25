/**
 * Shapes of the crafting simulator: the modifier pools it rolls from
 * (craft-data.json, written by scripts/build-craft-data.mjs) and the item
 * being crafted.
 */
import type { AbyssLord } from '../mods/types';

export type Side = 'P' | 'S';

/** One modifier (one tier of one family) as craft-data.json has it. */
export interface CraftMod {
  id: string;
  /** Prefix, suffix, or '-' for corruption enchantments. */
  side: Side | '-';
  /** "of the Brute", "Virile"... */
  affix: string;
  /** Item level needed to roll it. */
  level: number;
  /** Families it belongs to; an item can't hold two mods sharing one. */
  groups: string[];
  /** Stat lines with roll ranges, e.g. "+(5-8) to Strength". */
  lines: string[];
  tags?: string[];
  /** The abyss lord whose mod this is (only from the Well of Souls). */
  lord?: AbyssLord;
  /** The rune an item needs in a socket before it can roll this. */
  rune?: string;
}

export interface RawPool {
  /** [mod index, weight, 1 when the weight is a stand-in]. */
  pool: ([number, number] | [number, number, 1])[];
  desecrated: number[];
  bloodforged: number[];
  corrupted: number[];
  /** Essence or alloy name -> the mod it puts on these items. */
  essences: Record<string, number>;
  /** What the essences that pick one of a few at random can add. */
  oneOf?: Record<string, number[]>;
  /** Rune name -> what these items can roll as well with it in a socket, like `pool`. */
  runes?: Record<string, RawPool['pool']>;
}

export interface CraftData {
  source: string;
  /** Game version the pools are from, e.g. "1.0.0.5.2". */
  game: string;
  generated: string;
  mods: CraftMod[];
  pools: Record<string, RawPool>;
  /** Base name -> [item class, pool name]. */
  bases: Record<string, [string, string]>;
}

export interface PoolMod {
  mod: CraftMod;
  weight: number;
  /** Nobody has a figure for this one: the weight is a stand-in. */
  guess: boolean;
}

/** Every tier of one stat an item can roll, best first. */
export interface Family {
  key: string;
  side: Side;
  tiers: PoolMod[];
}

/** Everything that can end up on one kind of item. */
export interface ItemPool {
  name: string;
  /** What orbs can add, with the modifiers of the runes the pool is for (CraftPools.of). */
  mods: PoolMod[];
  families: Family[];
  desecrated: CraftMod[];
  bloodforged: CraftMod[];
  corrupted: CraftMod[];
  essences: Map<string, CraftMod>;
  /** The essences that add one of a few at random (any of the three attributes), with all of those. */
  oneOf: Map<string, CraftMod[]>;
  /** What each rune would add to `mods`, whether it's in or not. */
  runes: Map<string, PoolMod[]>;
}

/** One modifier on the item being crafted. */
export interface Affix {
  side: Side;
  /** Undefined for a mod the table doesn't know, and for one not revealed yet. */
  mod?: CraftMod;
  /** The rolled value of each range in the mod's lines, in order. */
  values: number[];
  /** The item's own text, for a mod the table doesn't know. */
  text?: string[];
  crafted?: boolean;
  fractured?: boolean;
  desecrated?: boolean;
  bloodforged?: boolean;
  /** Waiting for the Well of Souls or the Reforging Bench. */
  pending?: Pending;
}

export interface Pending {
  kind: 'desecrated' | 'forgemark' | 'bloodmark';
  minLevel: number;
  lord?: AbyssLord;
  /** A Bloodvial's own tag: which bloodforged mods it can become. */
  tag?: string;
}

export type CraftRarity = 'Normal' | 'Magic' | 'Rare';

/** A line outside the prefixes and suffixes, e.g. "(20-30)% to Cold Resistance" with [24]. */
export interface StatLine {
  line: string;
  values: number[];
  /** From a rune in a socket: its name for the ones that matter to crafting (runes.ts), else empty. */
  rune?: string;
}

export interface CraftItem {
  rarity: CraftRarity;
  /** A rare item's own name; one made in the simulator has none. */
  name?: string;
  base: string;
  /** Class name in craft-data.json ("Ring", "Body Armour", "Warstaff"). */
  itemClass: string;
  /** Pool name in craft-data.json ("Rings", "Body_Armours_str"). */
  pool: string;
  itemLevel: number;
  implicits: StatLine[];
  /** Enchantments and runes: shown, and left alone by crafting. */
  enchants: StatLine[];
  /** Sockets for runes, filled ones too. */
  sockets?: number;
  affixes: Affix[];
  corrupted?: boolean;
  sanctified?: boolean;
  mirrored?: boolean;
}

/** A crafting step's random numbers: a function returning 0 <= n < 1. */
export type Random = () => number;
