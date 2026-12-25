import type { AppConfig } from '../config';
import type { ParsedItem } from '../item/types';
import { RECENT_MS, type TradeApi } from '../trade/trade-api';
import type { MarketSource } from './currency-market';
import { currencyIcons } from './currency-icons';
import { ExchangeProvider } from './exchange-provider';
import { SearchProvider } from './search-provider';
import { TradeData } from './trade-data';
import type { UniqueArt } from './unique-art';
import { weighStats, type WeighReport } from './stat-weights';
import type {
  ExchangeDraft,
  HistoryRange,
  MoreListings,
  PriceHistory,
  PriceProvider,
  PriceResult,
  PricingContext,
  QueryDraft,
  SearchDraft,
} from './types';

/**
 * Entry point of the pricing layer: picks a provider for an item, builds its
 * draft query, and runs it. Knows nothing about Electron.
 */
export class PriceChecker {
  readonly data: TradeData;
  private readonly providers: PriceProvider[];

  constructor(
    private readonly api: TradeApi,
    private readonly getConfig: () => AppConfig,
    providers?: PriceProvider[],
    /** In-game Currency Exchange prices (poe.ninja), for bulk items. */
    private readonly market?: MarketSource,
    /** Unique art for the unidentified unique picker, kept across checkers. */
    private readonly art?: UniqueArt,
  ) {
    this.data = new TradeData(api);
    // Order matters: the first provider that can handle an item wins.
    this.providers = providers ?? [new ExchangeProvider(), new SearchProvider()];
  }

  async context(): Promise<PricingContext> {
    const config = this.getConfig();
    const league = await this.data.resolveLeague(config.league);
    return { api: this.api, data: this.data, config, league, market: this.market, art: this.art };
  }

  /** The league picked in the settings; empty for the current challenge league, which context() looks up. */
  configuredLeague(): string {
    return this.getConfig().league;
  }

  /**
   * `excludeAccount`: leave this seller's listings out (the sale tracker pricing the player's own).
   * `findClosest`: when nothing matches, show the closest listings (closest.ts).
   */
  async check(item: ParsedItem, options: { excludeAccount?: string; findClosest?: boolean } = {}): Promise<PriceResult> {
    // Checking the same item again within a minute reuses the last answer:
    // the trade site takes a second or more per request. Searching from the
    // overlay (rerun) always asks again.
    const ctx: PricingContext = { ...(await this.context()), reuseMs: RECENT_MS, findClosest: options.findClosest };
    for (const provider of this.providers) {
      if (await provider.canHandle(item, ctx)) {
        const draft = await provider.createDraft(item, ctx);
        if (options.excludeAccount && draft.kind === 'search') draft.excludeAccount = options.excludeAccount;
        return withIcons(await provider.run(draft, ctx), ctx);
      }
    }
    throw new Error('No price provider can handle this item');
  }

  /**
   * The search a price check would run for an item, without running it (the
   * Trade market's "find items like this"). `pricing` overrides the
   * settings' pricing options for it, such as how far under the item's
   * values the mins start.
   */
  async draft(item: ParsedItem, pricing: Partial<AppConfig['pricing']> = {}): Promise<QueryDraft> {
    const base = await this.context();
    const ctx: PricingContext = { ...base, config: { ...base.config, pricing: { ...base.config.pricing, ...pricing } } };
    for (const provider of this.providers) {
      if (await provider.canHandle(item, ctx)) return provider.createDraft(item, ctx);
    }
    throw new Error('No price provider can handle this item');
  }

  /** Currency Exchange price history for a bulk item, for the overlay's chart. */
  async history(draft: ExchangeDraft, range: HistoryRange, currency: string): Promise<PriceHistory | null> {
    const provider = this.providers.find((p) => p.id === draft.provider);
    if (!(provider instanceof ExchangeProvider)) return null;
    const ctx = await this.context();
    return provider.history({ ...draft, league: ctx.league }, range, currency, ctx);
  }

  /**
   * Looks up the art the unidentified unique picker is missing, calling
   * `onArt` as each is found (see unique-art.ts). Runs after the result is
   * shown, and only while it leaves rate limit room for price checks.
   */
  async findUniqueArt(draft: QueryDraft, onArt: (name: string, icon: string) => void): Promise<void> {
    const type = draft.kind === 'search' ? draft.type : undefined;
    if (draft.kind !== 'search' || !type || !this.art) return;
    const missing = (draft.uniques ?? []).filter((u) => !u.icon);
    if (!missing.length) return;
    const ctx = await this.context();
    // Standard too, for a unique nobody sells in the current league.
    const leagues = [...new Set([ctx.league, 'Standard'])];
    await this.art.lookup(this.api, leagues, missing.map((u) => ({ name: u.name, type })), onArt);
  }

  /**
   * Weighs a unique's rolls (see stat-weights.ts): prices any copy, then each
   * rolled line alone, calling `onProgress` after each search. Searches the
   * same as a minute ago are answered from memory, so weighing twice, or
   * searching any copy after weighing, costs nothing more.
   */
  async weigh(draft: SearchDraft, onProgress: (report: WeighReport) => void, stopped?: () => boolean): Promise<WeighReport> {
    const provider = this.providers.find((p) => p.id === draft.provider);
    if (!provider) throw new Error(`Unknown price provider: ${draft.provider}`);
    const ctx: PricingContext = { ...(await this.context()), reuseMs: RECENT_MS };
    const run = (d: SearchDraft) => provider.run({ ...d, league: ctx.league }, ctx);
    return weighStats(draft, run, onProgress, stopped);
  }

  /** The next listings of a trade search's result, after the first `from` (the listings panel). */
  async more(result: PriceResult, from: number): Promise<MoreListings> {
    const provider = this.providers.find((p) => p.id === result.provider);
    if (!(provider instanceof SearchProvider)) return { listings: [], fetched: from };
    const ctx: PricingContext = { ...(await this.context()), reuseMs: RECENT_MS };
    const more = await provider.more(result, from, ctx);
    return withIcons(more, ctx);
  }

  /** Re-runs an edited draft (the overlay sends these back). */
  async rerun(draft: QueryDraft): Promise<PriceResult> {
    const provider = this.providers.find((p) => p.id === draft.provider);
    if (!provider) throw new Error(`Unknown price provider: ${draft.provider}`);
    // Search the current league, not the one the draft was made in: a new
    // league may have started since the overlay opened.
    const ctx = await this.context();
    return withIcons(await provider.run({ ...draft, league: ctx.league }, ctx), ctx);
  }
}

/** Adds the art for the currencies the result shows. */
async function withIcons<T extends PriceResult | MoreListings>(result: T, ctx: PricingContext): Promise<T> {
  const icons = await currencyIcons(result, ctx);
  return Object.keys(icons).length ? { ...result, currencyIcons: icons } : result;
}
