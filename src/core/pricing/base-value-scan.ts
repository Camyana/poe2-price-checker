/**
 * Prices the Valuable bases page's list on the trade site, one base at a
 * time and slowly, so the player's price checks keep their room there.
 */
import { userActivity, type UserActivity } from '../trade/activity';
import { RateLimitWaitError } from '../trade/rate-limiter';
import { TradeApiError } from '../trade/trade-api';
import type { SearchQuery } from '../trade/types';
import { dueSearches, quoteKey, SEARCH_GAP_MS, type BaseCheck, type BaseQuote, type BaseQuotes, type PlannedSearch } from './base-values';
import type { MarketRates } from './currency-market';
import { cheapestPerSeller, expectedOf } from './estimate';
import { buildSearchQuery } from './query-builder';
import { SearchProvider } from './search-provider';
import type { PriceResult, PricingContext, SearchDraft } from './types';

/** The trade search for a base from an item level up: normal, not corrupted, cheapest first. */
export function baseDraft(check: BaseCheck, level: number, league: string, status: string): SearchDraft {
  const draft: SearchDraft = {
    kind: 'search',
    provider: 'trade-search',
    league,
    status,
    type: check.base,
    rarity: 'normal',
    stats: [],
    misc: { corrupted: { enabled: true, value: false } },
  };
  if (level > 0) draft.misc.itemLevel = { enabled: true, value: { min: level } };
  if (check.min !== undefined && check.kind === 'sockets') draft.misc.sockets = { enabled: true, value: { min: check.min } };
  if (check.min !== undefined && check.kind === 'quality') draft.misc.quality = { enabled: true, value: { min: check.min } };
  return draft;
}

export const baseQuery = (check: BaseCheck, level: number, league: string, status: string): SearchQuery =>
  buildSearchQuery(baseDraft(check, level, league, status));

/** A search's answer in divine orbs. The player's own listings don't count. */
export function quoteFrom(result: Pick<PriceResult, 'listings' | 'total' | 'icon'>, market: MarketRates, at: number): BaseQuote {
  const perDivine = market.primary === 'divine' ? market.rates.exalted : undefined;
  if (!perDivine) throw new Error('No exalted rate for a divine orb');
  const values = cheapestPerSeller(result.listings.filter((l) => !l.own))
    .map((l) => l.exalted)
    .filter((v): v is number => v !== undefined && v > 0)
    .map((v) => v / perDivine)
    .sort((a, b) => a - b);
  const quote: BaseQuote = { at, listed: result.total };
  const value = expectedOf(values);
  if (value !== undefined) quote.value = round(value);
  if (values[0] !== undefined) quote.low = round(values[0]);
  if (result.icon) quote.icon = result.icon;
  return quote;
}

const round = (n: number): number => Number(n.toPrecision(4));

export interface BaseScanOptions {
  /** Least time between two searches; more when the trade site's own limits ask for it. Default SEARCH_GAP_MS. */
  gapMs?: number;
  /** Share of every rate limit window left free for the player's price checks. Default 0.4. */
  reserve?: number;
  /** Waits this long after the player's last price check. Default 30 s. */
  quietMs?: number;
  activity?: UserActivity;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface BaseScanHooks {
  quotes: BaseQuotes;
  stopped: () => boolean;
  /** The base being searched and how many searches are left, this one counted. */
  onStart?: (search: PlannedSearch, left: number) => void;
  /** Waiting for trade site room until then (ms). */
  onWait?: (until: number) => void;
  /** `quotes` has a new price. */
  onQuote?: () => void;
  /** A search failed; the run may go on. */
  onError?: (search: PlannedSearch, err: unknown) => void;
}

/** This many searches failing in a row ends a scan: the trade site is down. */
const MAX_FAILURES = 3;

/**
 * The longest wait for the reserve before a search is let through to see
 * where the count stands. The site says how many searches the last 6 hours
 * had, not when, so the limiter takes the ones it didn't see itself for
 * recent: on Dec 23 2026 a scan started late in the day was to wait 5 h 39 min
 * though most of them ran out within 2. Four searches an hour cost the reserve little.
 */
const RECOUNT_MS = 15 * 60_000;

/** The trade site refused a search and wants a break. */
export class TradeSiteBreak extends Error {
  override name = 'TradeSiteBreak';
  /** How long it asked for (ms), if it said. */
  constructor(readonly askedMs: number | undefined) {
    super('The trade site asked for a break.');
  }
}

/**
 * Prices the bases that are due, one at a time. It steps aside for price
 * checks like the sale tracker does, spreads its searches out, and ends at
 * the first refusal: the player's own checks need the trade site more. A
 * first run over all of NeverSink's bases (about 170, and 20 or so lower item
 * levels) takes around three hours.
 */
export class BaseValueScan {
  private readonly provider = new SearchProvider();

  constructor(private readonly options: BaseScanOptions = {}) {}

  /** Resolves true when everything due is priced, false when stopped; rejects with TradeSiteBreak when refused, or when the trade site can't be reached. */
  async run(checks: BaseCheck[], context: () => Promise<PricingContext>, hooks: BaseScanHooks, asked = false): Promise<boolean> {
    const now = this.options.now ?? Date.now;
    const startedAt = now();
    // Bases the site refused (a name it doesn't know): left for the next scan.
    const skipped = new Set<string>();
    const { gapMs = SEARCH_GAP_MS, reserve = 0.4 } = this.options;
    let failures = 0;
    for (;;) {
      if (hooks.stopped()) return false;
      // Worked out afresh each time: a price can bring in the base's lower item level.
      // What this run priced isn't due again, however long the run takes.
      const due = dueSearches(checks, hooks.quotes, now(), asked).filter(({ check, level }) => {
        const key = quoteKey(check, level);
        return !skipped.has(key) && !((hooks.quotes[key]?.at ?? -1) >= startedAt);
      });
      const next = due[0];
      if (!next) return true;
      hooks.onStart?.(next, due.length);
      const key = quoteKey(next.check, next.level);
      const ctx = await context();
      if (!(await this.waitForRoom(ctx, hooks))) return false;
      const searchedAt = now();
      try {
        hooks.quotes[key] = await this.price(next, ctx, now);
        failures = 0;
        hooks.onQuote?.();
      } catch (err) {
        hooks.onError?.(next, err);
        // 429: too many searches. 403: the site, or the network in front of it, doesn't want them at all.
        if (err instanceof TradeApiError && (err.status === 429 || err.status === 403)) {
          const seconds = err.info.retryAfterSec;
          throw new TradeSiteBreak(seconds === undefined ? undefined : seconds * 1000);
        }
        if (err instanceof RateLimitWaitError) {
          // Our own limiter: something else used the room up meanwhile.
          if (!(await this.pause(err.waitMs, hooks))) return false;
          continue;
        }
        if (++failures >= MAX_FAILURES) throw err;
        skipped.add(key);
      }
      const gap = Math.max(gapMs, reserve > 0 ? ctx.api.pace('search', reserve) : 0);
      if (!(await this.pause(searchedAt + gap - now(), hooks, false))) return false;
    }
  }

  private async price({ check, level }: PlannedSearch, ctx: PricingContext, now: () => number): Promise<BaseQuote> {
    if (!ctx.market) throw new Error('No currency rates');
    const market = await ctx.market.rates(ctx.league);
    // The cheapest 10 are one fetch, and plenty to read the price off.
    const config = { ...ctx.config, pricing: { ...ctx.config.pricing, listingCount: 10 } };
    const draft = baseDraft(check, level, ctx.league, ctx.config.trade.listingStatus);
    return quoteFrom(await this.provider.run(draft, { ...ctx, config }), market, now());
  }

  /**
   * Waits until a search and its fetch leave the reserve free and the player
   * isn't price checking. After RECOUNT_MS of it, any room at all will do.
   * False when stopped.
   */
  private async waitForRoom(ctx: PricingContext, hooks: BaseScanHooks): Promise<boolean> {
    const { reserve = 0.4, quietMs = 30_000, activity = userActivity, now = Date.now } = this.options;
    const recountAt = now() + RECOUNT_MS;
    for (;;) {
      const room = (keep: number): number => Math.max(ctx.api.roomWait('search', keep), ctx.api.roomWait('fetch', keep));
      const full = room(reserve);
      const recount = Math.max(recountAt - now(), room(0));
      const wait = Math.max(Math.min(full, recount), activity.holdMs(quietMs));
      if (wait <= 0) return !hooks.stopped();
      if (!(await this.pause(wait, hooks))) return false;
    }
  }

  /** Sleeps a second at a time, so Stop is quick. False when stopped. */
  private async pause(ms: number, hooks: BaseScanHooks, tell = true): Promise<boolean> {
    const sleep = this.options.sleep ?? ((t: number) => new Promise<void>((resolve) => setTimeout(resolve, t)));
    if (tell) hooks.onWait?.((this.options.now ?? Date.now)() + ms);
    for (let left = ms; left > 0; left -= 1_000) {
      if (hooks.stopped()) return false;
      await sleep(Math.min(left, 1_000));
    }
    return !hooks.stopped();
  }
}
