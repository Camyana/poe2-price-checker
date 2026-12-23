import type { AtlasTreeId } from './atlas';

/**
 * Money making guides: farming strategies ranked S to C like a tier list,
 * each laid out as a set-up (waystone, tablets), Atlas trees, steps, loot
 * and videos. Pure data types, no Electron.
 */

/** Tier list rank. `extra` holds the market and starter tricks that aren't farms. */
export type Rank = 'S' | 'A' | 'B' | 'C' | 'extra';

export interface RankInfo {
  id: Rank;
  /** "S tier" or "Market and extras". */
  name: string;
  /** One line under the rank. */
  blurb: string;
}

/** 1 (lowest) to 5 (highest). */
export type Score = 1 | 2 | 3 | 4 | 5;

/** Four bars, as strategy sites rate farms. Higher is more of the thing. */
export interface Ratings {
  /** How strong the build and the player must be. */
  difficulty: Score;
  /** What you spend per map or session. */
  investment: Score;
  /** What it earns per hour when it goes right. */
  profit: Score;
  /** How much there is to keep track of: crafting, tablets, Atlas switches. */
  attention: Score;
}

export type RatingKind = keyof Ratings;

/** Does the money come in evenly, or in rare big drops? */
export type ProfitType = 'steady' | 'spiky' | 'mixed';
export type Level = 'low' | 'medium' | 'high';
export type Speed = 'slow' | 'medium' | 'fast';

/**
 * An item the guide refers to, by its exact in-game name. The window looks
 * up its art, Currency Exchange price and trade id by that name.
 */
export interface GuideItem {
  name: string;
  /** Short note shown under the name, e.g. "from Abyssal Depths". */
  note?: string;
  /** The drop the farm is chasing: drawn bigger, first. */
  jackpot?: boolean;
}

/** An item search on the trade site (instant buyout, cheapest first). */
export interface SearchSpec {
  /** Unique name. */
  name?: string;
  /** Base type, e.g. "Breach Tablet". */
  type?: string;
  /** Trade category, e.g. "map.tablet". */
  category?: string;
  /** Explicit stat filters, by trade stat id. */
  stats?: { id: string; min?: number; max?: number }[];
  unique?: boolean;
}

/** A bulk exchange search, by item name. */
export interface ExchangeSpec {
  want: string[];
  /** What to pay with; default Exalted and Divine Orbs. */
  have?: string[];
}

export interface TradeLinkSpec {
  label: string;
  note?: string;
  /** Item name whose art to show on the button. */
  icon?: string;
  search?: SearchSpec;
  exchange?: ExchangeSpec;
}

/** Stack small things into one bigger thing before selling. */
export interface Combine {
  from: string;
  count: number;
  to: string;
  how: string;
}

/** The waystone to run: drawn as a card with chips. */
export interface WaystonePlan {
  /** "Tier 15" or "Tier 15-16". */
  tier: string;
  /** How to roll it, in a few words: "Exalt to 6 mods, then Vaal". */
  craft: string;
  /** Stash search strings to copy, e.g. to find waystones with enough rarity. */
  regex?: { label: string; value: string }[];
  /** Map biomes to prefer. */
  biomes?: string[];
  /** Other map picks: "City maps", "200% Delirium". */
  extras?: string[];
}

/** One tablet slot (or several alike), drawn like the item. */
export interface TabletPlan {
  /** Base type, e.g. "Abyss Tablet". */
  type: string;
  /** A unique tablet's name. */
  unique?: string;
  /** How many of this tablet. Default 1. */
  count?: number;
  /** Mods it must have. */
  must?: string[];
  /** Mods worth having. */
  nice?: string[];
  note?: string;
  /** The trade search its button runs. */
  search?: SearchSpec;
}

export type MasterName = 'Hilda' | 'Jado' | 'Doryani';

/** The Atlas master to pick and which of their passives to take. */
export interface MasterPlan {
  name: MasterName;
  passives: { name: string; text: string }[];
}

/**
 * A pick on an Atlas tree, as "Name" or "Name: Choice" for a keystone where
 * you pick one of several bonuses.
 */
export interface AtlasPick {
  name: string;
  why?: string;
  /** One of the picks that make the strategy: starred and numbered on the tree. */
  key?: boolean;
}

/** A tree to show with the picks in the order to take them (the levelling path). */
export interface AtlasPlan {
  /** Tab label, e.g. "Atlas tree". */
  tree: string;
  subtree: AtlasTreeId;
  note?: string;
  nodes: AtlasPick[];
}

export interface GuideStep {
  text: string;
  detail?: string;
  /** A button the window draws under the step. */
  action?: 'open-filter-designer';
  /** Another guide's id: the step links to it. */
  guide?: string;
}

/**
 * One way to run the farm (the budget or juiced version): its own set-up,
 * trees and master. Anything left out falls back to the guide's own.
 */
export interface Variant {
  id: string;
  label: string;
  /** A line on when to pick this one. */
  blurb?: string;
  ratings?: Ratings;
  waystone?: WaystonePlan;
  tablets?: TabletPlan[];
  /** What else to bring: a trial key, a boss key. */
  bring?: GuideItem[];
  atlas?: AtlasPlan[];
  master?: MasterPlan;
  steps?: GuideStep[];
}

export interface GuideSource {
  label: string;
  url: string;
}

/** A YouTube video about the strategy, checked to be from 1.0. */
export interface GuideVideo {
  /** YouTube video id (11 characters). */
  id: string;
  title: string;
  channel: string;
  /** Upload date, "2026-12-14". */
  date: string;
  minutes: number;
}

export interface FarmGuide {
  id: string;
  title: string;
  rank: Rank;
  /** "Abyss", "Expedition". */
  mechanic: string;
  /** Item name whose art stands for the guide. */
  icon: string;
  ratings: Ratings;
  /** Why it sits at its rank: one line for the tier list. */
  why: string;
  /** One or two sentences at the top of the page. */
  summary: string;
  /** What the build needs, in a few words. */
  build: string;
  profitType: ProfitType;
  speed: Speed;
  risk: Level;
  /** At least one. */
  variants: Variant[];
  /** Steps for every variant that has none of its own. */
  steps: GuideStep[];
  /** What to sell, the jackpot first. */
  loot: GuideItem[];
  /** What to buy for it. */
  buy?: GuideItem[];
  links: TradeLinkSpec[];
  combines?: Combine[];
  videos?: GuideVideo[];
  tips: string[];
  pitfalls: string[];
  sources: GuideSource[];
}

/** "Best farm for your situation": a chip on the tier list that picks guides. */
export interface Situation {
  id: string;
  label: string;
  /** One line on why these. */
  text: string;
  picks: { guide: string; variant?: string }[];
}
