import type { ParsedItem } from '../item/types';
import { seedOf } from './timeless';
import type { PriceResult } from './types';

/*
 * The last price check of each unique, kept between runs, so checking the
 * same unique again shows that price greyed out while the trade site answers
 * (Dec 19 2026: the player asked for an idea of the price while the trade
 * site was slow). Uniques only: copies of a unique share their mods, so the
 * last copy's price says roughly what this one is worth, where every rare is
 * an item of its own. Only the hotkey's own check is kept, not a search the
 * player edited, as that is what the next check of the unique will search.
 */

/** Where the last prices are kept between runs (main keeps them in a JSON file). */
export interface LastPricesStore {
  load(): unknown;
  save(data: SavedLastPrices): void;
}

export interface LastPrice {
  /** lastPriceKey of the unique. */
  key: string;
  league: string;
  /** When it was checked (ISO). */
  at: string;
  /** itemSignature of the copy checked, to tell the same item from another copy. */
  signature: string;
  /** What the check found, without the listed items' hover cards. */
  result: PriceResult;
}

export interface SavedLastPrices {
  version: number;
  entries: LastPrice[];
}

/** The saved file's format. Bump it when PriceResult changes so that an old entry would draw wrong. */
export const LAST_PRICES_VERSION = 1;
/** Uniques kept; the one checked longest ago goes first. */
export const MAX_LAST_PRICES = 200;
/** Older checks are dropped: in two weeks a league's market moves too far for them to help. */
export const LAST_PRICE_MAX_AGE_MS = 14 * 86_400_000;

/**
 * Which unique an item is, or undefined when it isn't one. An unidentified
 * unique shows only its base (its check offers every unique on it), so it
 * has a key of its own. So does each number of a Timeless jewel: copies with
 * another number are other jewels, at their own prices.
 */
export function lastPriceKey(item: ParsedItem): string | undefined {
  if (item.rarity !== 'Unique') return undefined;
  const name = item.identified && item.name ? item.name : '(unidentified)';
  const seed = item.identified ? seedOf(item) : undefined;
  return `${name} | ${item.baseType}${seed === undefined ? '' : ` | ${seed}`}`;
}

/**
 * What makes this copy itself: its rolls, item level, quality and the like.
 * The same item copied again, with Ctrl+C or with the advanced copy
 * (Ctrl+Alt+C, which adds roll ranges and mod headers), gives the same
 * signature; another copy of the unique gives another.
 */
export function itemSignature(item: ParsedItem): string {
  return JSON.stringify([
    item.name,
    item.baseType,
    item.identified,
    item.itemLevel,
    item.quality,
    item.sockets,
    item.corrupted,
    item.mirrored,
    item.sanctified ?? false,
    item.mods.map((m) => m.text),
  ]);
}

/** The result without what the greyed-out view never shows: each listing's hover card, and the ids of the listings found. */
function compact(result: PriceResult): PriceResult {
  const { found: _found, ...shown } = result;
  const kept: PriceResult = { ...shown, listings: result.listings.map(({ item: _card, ...listing }) => listing) };
  // A copy, so later changes to the result on screen don't reach the saved one.
  return JSON.parse(JSON.stringify(kept)) as PriceResult;
}

function isEntry(value: unknown): value is LastPrice {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<LastPrice>;
  const result = e.result as Partial<PriceResult> | undefined;
  return (
    typeof e.key === 'string' &&
    typeof e.league === 'string' &&
    typeof e.at === 'string' &&
    Number.isFinite(Date.parse(e.at)) &&
    typeof e.signature === 'string' &&
    !!result &&
    typeof result === 'object' &&
    !!result.draft &&
    typeof result.draft === 'object' &&
    Array.isArray(result.listings) &&
    Array.isArray(result.warnings)
  );
}

export class LastPrices {
  /** Oldest first. Loaded on first use, so starting the app doesn't read the file. */
  private entries?: LastPrice[];

  constructor(
    private readonly store?: LastPricesStore,
    private readonly now: () => number = Date.now,
  ) {}

  private list(): LastPrice[] {
    if (this.entries) return this.entries;
    let entries: LastPrice[] = [];
    try {
      const saved = this.store?.load() as Partial<SavedLastPrices> | undefined;
      // Another format (an older or newer app) is dropped: its results may not draw.
      if (saved?.version === LAST_PRICES_VERSION && Array.isArray(saved.entries)) entries = saved.entries.filter(isEntry);
    } catch {
      // No file yet, or a broken one: start empty, it fills up again.
    }
    this.entries = entries;
    this.prune();
    return entries;
  }

  private prune(): void {
    const entries = this.entries!;
    const oldest = this.now() - LAST_PRICE_MAX_AGE_MS;
    const kept = entries.filter((e) => Date.parse(e.at) >= oldest).slice(-MAX_LAST_PRICES);
    entries.splice(0, entries.length, ...kept);
  }

  /**
   * The last check of a unique in a league. With no league given, the
   * league of the newest check is taken: until a check in this run has
   * answered, that is the league the player last checked in.
   */
  find(key: string, league?: string): LastPrice | undefined {
    const entries = this.list();
    this.prune();
    const inLeague = league ?? entries.at(-1)?.league;
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i]!;
      if (e.key === key && e.league === inLeague) return e;
    }
    return undefined;
  }

  /** Keeps a check of a unique, in place of the last one of the same unique in the same league. */
  remember(key: string, signature: string, result: PriceResult): void {
    const entries = this.list();
    const at = new Date(this.now()).toISOString();
    const same = entries.findIndex((e) => e.key === key && e.league === result.league);
    if (same >= 0) entries.splice(same, 1);
    entries.push({ key, league: result.league, at, signature, result: compact(result) });
    this.prune();
    this.store?.save(this.toJSON());
  }

  toJSON(): SavedLastPrices {
    return { version: LAST_PRICES_VERSION, entries: this.list() };
  }
}
