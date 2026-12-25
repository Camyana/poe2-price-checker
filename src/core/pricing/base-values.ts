/**
 * What the white (normal) bases crafters buy sell for: Exceptional ones
 * (an extra augment socket, or quality past 20%) and the plain high item
 * level ones, for the Valuable bases page. This file is the shapes and what
 * to price when; the page uses it too, so it stays small. Which bases:
 * base-value-lists.ts. The searching: base-value-scan.ts.
 *
 * poe.ninja has no prices for bases (Dec 23 2026: no overview of them for
 * PoE2), so each takes a trade search, and item level decides most of the
 * price: a 3-socket Vile Robe asked 22 div at item level 82 and 5 to 6 div at
 * 80 that day. So each is priced at the level its best mods need, and one
 * worth at least LOWER_FROM again at any lower level.
 */

/** What makes the base worth buying: an extra augment socket, extra quality, or only its item level. */
export type BaseKind = 'sockets' | 'quality' | 'plain';

/** The filter rule's look, as CSS colours, so the page can show the name as it drops. */
export interface BaseLook {
  text: string;
  border?: string;
  background: string;
}

/** One base to price. */
export interface BaseCheck {
  base: string;
  /** The loot filter's item class, e.g. "Body Armours". */
  itemClass: string;
  kind: BaseKind;
  /** At least this many augment sockets, or this much quality. */
  min?: number;
  /** Item levels to price it from, highest first; 0 is any item level. */
  levels: number[];
  look?: BaseLook;
  /** The filter doesn't name it among its valuable ones; the app adds it (OTHER_BASES). */
  unlisted?: boolean;
}

/** What one search said, prices in divine orbs. */
export interface BaseQuote {
  /** When it was searched (ms). */
  at: number;
  /** Matching listings. */
  listed: number;
  /** The middle of the 3 cheapest sellers' asks. Missing with fewer than 3 sellers. */
  value?: number;
  /** The cheapest ask. Missing when nothing is listed. */
  low?: number;
  /** Item art. */
  icon?: string;
}

/** Quotes by quoteKey(). */
export type BaseQuotes = Record<string, BaseQuote>;

export const checkKey = (c: Pick<BaseCheck, 'kind' | 'base'>): string => `${c.kind}|${c.base}`;
/** A quote's key takes in what was searched, so a filter that asks for more quality gets a new price. */
export const quoteKey = (c: Pick<BaseCheck, 'kind' | 'base' | 'min'>, level: number): string => `${checkKey(c)}|${c.min ?? ''}|${level}`;

/** What a base goes for in divine: the expected price, or the cheapest ask when too few are listed for one. */
export const worthOf = (q: BaseQuote | undefined): number => q?.value ?? q?.low ?? 0;

/** A base worth this many divine at its top item level is priced at the lower one too; a cheaper one can't be worth more there. */
export const LOWER_FROM = 1;
/** Worth at least this (divine): priced again every FRESH_MS. */
export const DEAR_FROM = 3;
/** Worth at least this: every DAY_MS, and when the player asks for new prices. Others every CHEAP_MS. */
export const WATCHED_FROM = 0.5;
const HOUR = 3_600_000;
export const FRESH_MS = 6 * HOUR;
export const DAY_MS = 24 * HOUR;
export const CHEAP_MS = 72 * HOUR;
/** Valuable ones when the player asks for new prices; the cheap ones keep their three days. */
export const ASKED_FRESH_MS = 30 * 60_000;
/**
 * One search a minute. The limits the trade site announces allow far more, but
 * it has another one it doesn't: on Dec 23 2026 it refused every search for 10
 * minutes ("Retry-After: 600", no X-Rate-Limit headers) after 12 to 18 of
 * them, 7 to 17 s apart. That would stop the player's price checks too.
 */
export const SEARCH_GAP_MS = 60_000;

const KIND_ORDER: BaseKind[] = ['sockets', 'plain', 'quality'];

export interface PlannedSearch {
  check: BaseCheck;
  level: number;
}

/**
 * Every search due now, in the order to make them: bases never priced first
 * (extra sockets, which sell for most, then plain, then quality), then the
 * old prices, most valuable first. `asked`: the player wants new prices.
 */
export function dueSearches(checks: BaseCheck[], quotes: BaseQuotes, now: number, asked = false): PlannedSearch[] {
  const goodFor = (worth: number): number => {
    if (worth < WATCHED_FROM) return CHEAP_MS;
    if (asked) return ASKED_FRESH_MS;
    return worth >= DEAR_FROM ? FRESH_MS : DAY_MS;
  };
  const missing: PlannedSearch[] = [];
  const old: (PlannedSearch & { worth: number })[] = [];
  for (const kind of KIND_ORDER) {
    for (const check of checks) {
      if (check.kind !== kind) continue;
      const top = quotes[quoteKey(check, check.levels[0]!)];
      for (const [i, level] of check.levels.entries()) {
        if (i > 0 && worthOf(top) < LOWER_FROM) continue;
        const quote = quotes[quoteKey(check, level)];
        const worth = worthOf(quote);
        if (!quote) missing.push({ check, level });
        else if (now - quote.at >= goodFor(worth)) old.push({ check, level, worth });
      }
    }
  }
  old.sort((a, b) => b.worth - a.worth);
  return [...missing, ...old.map(({ check, level }) => ({ check, level }))];
}
