import type { ParsedItem } from '../item/types';
import { userActivity, type UserActivity } from '../trade/activity';
import { RECENT_MS } from '../trade/trade-api';
import { expectedOf } from './estimate';
import { bestRow, type GemReward, type PricedRow, type RewardPrices } from './reward-rows';
import { SearchProvider } from './search-provider';
import type { PriceResult, PricingContext } from './types';

/**
 * Trade site prices for the gem rows of a reward list, such as the Runeshape
 * Combinations list ("Skill Level 20: Conductive Runes"). Gems aren't on the
 * Currency Exchange, so each takes a trade search for that gem (at least the
 * level the row gives, not corrupted, instant buyout) and a fetch of its
 * cheapest listings, through the same SearchProvider a price check uses.
 *
 * A list can hold a dozen gems, and the trade site's search limits (per IP,
 * shared with price checks and the sale tracker: 5 per 10 s, 15 per minute,
 * 600 per 6 hours on Dec 15 2026) don't stretch far. So each gem is searched
 * once per league and level and remembered for half an hour, and every search
 * first waits until it leaves `reserve` of each window free and no price
 * check is running, so a Ctrl+E check never queues behind it. Rows are priced
 * top to bottom and shown as each answer comes in; rows it can't get room for
 * in time say so.
 */

/** What the trade site says a gem is worth. */
export interface GemQuote {
  /** The middle of the 3 cheapest asks in exalted, or the cheapest with fewer listed. Undefined: none listed. */
  exalted?: number;
  /** Matching listings. */
  listed: number;
}

export interface RewardTradeOptions {
  /** How long a gem's price is reused. Default 30 minutes. */
  ttlMs?: number;
  /** Share of each short rate limit window left free for price checks. Default 0.2. */
  reserve?: number;
  /** The same for the long windows (5 minutes and up). Default 0.3. */
  longReserve?: number;
  /** Gives up on the rest of the list rather than wait longer than this for room. Default 30 s. */
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Searches wait while a price check runs. Default: the app's tracker. */
  activity?: UserActivity;
  now?: () => number;
}

/** Note on rows the trade site had no room for. */
export const TRADE_BUSY = 'Trade site busy: try again in a minute';

export class RewardTradePrices {
  private readonly cache = new Map<string, { at: number; quote: Promise<GemQuote> }>();
  private readonly provider = new SearchProvider();

  constructor(private readonly options: RewardTradeOptions = {}) {}

  /**
   * Prices the pending gem rows of `prices` in place, one search at a time
   * from the top, calling `onUpdate` after each. Stops as soon as `stopped()`
   * says the list was closed.
   */
  async priceGems(
    prices: RewardPrices,
    ctx: PricingContext,
    onUpdate: () => void,
    stopped: () => boolean = () => false,
  ): Promise<void> {
    const rows = prices.rows.filter((r): r is PricedRow & { gem: GemReward } => !!r.gem && !!r.pending);
    // The same gem at the same level is one search, wherever it is in the list.
    const keys = [...new Set(rows.map((r) => gemKey(ctx.league, r.gem)))];
    for (const key of keys) {
      if (stopped()) return;
      const same = rows.filter((r) => gemKey(ctx.league, r.gem) === key);
      let quote: GemQuote | undefined;
      let note: string | undefined;
      try {
        quote = await this.quote(same[0]!.gem, ctx, stopped);
        if (!quote) note = TRADE_BUSY;
      } catch {
        note = "Couldn't reach the trade site";
      }
      if (stopped()) return;
      // No room now means no room for the rest either.
      const targets = note === TRADE_BUSY ? rows.filter((r) => r.pending) : same;
      for (const row of targets) applyQuote(row, quote, note, prices.perExalted);
      prices.best = bestRow(prices.rows);
      onUpdate();
      if (note === TRADE_BUSY) return;
    }
  }

  /** A gem's quote, from memory when it was searched in the last half hour. Undefined: no room on the trade site. */
  private async quote(gem: GemReward, ctx: PricingContext, stopped: () => boolean): Promise<GemQuote | undefined> {
    const key = gemKey(ctx.league, gem);
    const now = (this.options.now ?? Date.now)();
    const hit = this.cache.get(key);
    if (hit && now - hit.at < (this.options.ttlMs ?? 30 * 60_000)) return hit.quote;
    if (!(await this.waitForRoom(ctx, stopped))) return undefined;
    const quote = this.search(gem, ctx);
    const entry = { at: now, quote };
    this.cache.set(key, entry);
    quote.catch(() => {
      if (this.cache.get(key) === entry) this.cache.delete(key);
    });
    return quote;
  }

  private async search(gem: GemReward, ctx: PricingContext): Promise<GemQuote> {
    const draft = await this.provider.createDraft(gemItem(gem), ctx);
    return quoteOf(await this.provider.run(draft, { ...ctx, reuseMs: RECENT_MS }));
  }

  /**
   * Waits until a search leaves the reserve free and no price check is
   * running. False when that would take too long, or the list was closed.
   */
  private async waitForRoom(ctx: PricingContext, stopped: () => boolean): Promise<boolean> {
    const { reserve = 0.2, longReserve = 0.3, maxWaitMs = 30_000, activity = userActivity } = this.options;
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let waited = 0;
    for (;;) {
      if (stopped()) return false;
      const wait = Math.max(ctx.api.roomWait('search', reserve, longReserve), activity.holdMs(0));
      if (wait <= 0) return true;
      if (waited + wait > maxWaitMs) return false;
      // A second at a time, so closing the list stops the wait.
      const step = Math.min(wait, 1_000);
      await sleep(step);
      waited += step;
    }
  }
}

/** A reward gem as the price check would see it copied: not corrupted, the row's level, no quality. */
export function gemItem(gem: GemReward): ParsedItem {
  const item: ParsedItem = {
    raw: '',
    itemClass: gem.support ? 'Support Gems' : 'Skill Gems',
    rarity: 'Gem',
    baseType: gem.name,
    requirements: {},
    properties: {},
    identified: true,
    corrupted: false,
    mirrored: false,
    mods: [],
  };
  if (gem.level) item.gemLevel = gem.level;
  return item;
}

/** A gem's worth from its trade search: the middle of the 3 cheapest asks, in exalted. */
export function quoteOf(result: PriceResult): GemQuote {
  const values = result.listings
    .filter((l) => !l.own)
    .map((l) => l.exalted ?? (l.currency === 'exalted' ? l.amount : undefined))
    .filter((v): v is number => v !== undefined && v > 0)
    .sort((a, b) => a - b);
  const quote: GemQuote = { listed: result.total };
  const value = expectedOf(values) ?? values[0];
  if (value !== undefined) quote.exalted = value;
  return quote;
}

function applyQuote(row: PricedRow, quote: GemQuote | undefined, note: string | undefined, perExalted: number | undefined): void {
  row.pending = false;
  if (note) {
    row.note = note;
    return;
  }
  row.listed = quote?.listed ?? 0;
  if (quote?.exalted === undefined) row.note = 'None on trade';
  else if (!perExalted) row.note = "Couldn't load currency rates";
  else {
    row.each = quote.exalted * perExalted;
    row.total = row.each * row.count;
  }
}

function gemKey(league: string, gem: GemReward): string {
  return `${league}|${gem.name}|${gem.level ?? ''}`;
}
