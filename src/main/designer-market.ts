import { catalogValue, convert } from '../core/pricing/currency-market';
import type { PricingContext } from '../core/pricing/types';
import type { MarketData, UniqueData } from '../shared/filter-designer-ipc';
import { log } from './logger';

/** How long a price list is reused before poe.ninja is asked again. */
const REUSE_MS = 5 * 60 * 1000;

/**
 * Currency Exchange prices for the loot filter designer's Currency tab:
 * every item poe.ninja lists, priced in exalted orbs. Uses the price
 * checker's league and market, whose poe.ninja answers are cached for
 * 15 minutes, so a refresh only fetches again once those are stale.
 */
export function designerMarket(context: () => Promise<PricingContext>): (refresh: boolean) => Promise<MarketData> {
  let last: MarketData | undefined;
  return async (refresh) => {
    if (last && !refresh && Date.now() - (last.pricedAt ?? 0) < REUSE_MS) return last;
    let ctx: PricingContext;
    try {
      ctx = await context();
    } catch (err) {
      log.warn('Currency tab: no trade league', err);
      return last ?? { items: [], source: 'poe.ninja', warning: `Couldn't reach the trade site to pick a league (${message(err)}).` };
    }
    const market = ctx.market;
    if (!market?.catalog) return { items: [], source: 'none', league: ctx.league, warning: 'No Currency Exchange price source is set up.' };
    try {
      const catalog = await market.catalog(ctx.league);
      const items: MarketData['items'] = [];
      for (const entry of catalog.items) {
        // Exalted, Divine and Chaos Orbs at the exact rate, so 1 ex is 1 ex.
        const exalted = catalogValue(entry, 'exalted', catalog);
        if (exalted === undefined) continue;
        const item: MarketData['items'][number] = { name: entry.name, type: entry.type, exalted };
        if (entry.image) item.icon = entry.image;
        if (entry.volume !== undefined) item.volume = convert(entry.volume, catalog.primary, 'exalted', catalog);
        if (entry.change !== undefined) item.change = entry.change;
        items.push(item);
      }
      if (!items.length) throw new Error('no exalted rate in the answer');
      last = {
        items,
        source: market.name,
        league: ctx.league,
        exaltedPerDivine: convert(1, 'divine', 'exalted', catalog),
        chaosPerDivine: convert(1, 'divine', 'chaos', catalog),
        pricedAt: Date.now(),
      };
      return last;
    } catch (err) {
      log.warn('Currency tab: prices unavailable', err);
      const why = `Couldn't load prices from ${market.name} (${message(err)}).`;
      return last ? { ...last, warning: `${why} Showing the last prices.` } : { items: [], source: market.name, league: ctx.league, warning: why };
    }
  };
}

/**
 * poe.ninja's unique prices in the price checker's league, for tiering
 * uniques a filter has no tier for. Never rejects: without prices the
 * designer still places them (unlisted-uniques.ts).
 */
export function designerUniquePrices(context: () => Promise<PricingContext>): () => Promise<Pick<UniqueData, 'prices' | 'league'>> {
  return async () => {
    let league: string | undefined;
    try {
      const ctx = await context();
      league = ctx.league;
      if (!ctx.market?.uniquePrices) return { prices: [], league };
      return { prices: await ctx.market.uniquePrices(league), league };
    } catch (err) {
      log.warn('Loot filter designer: no unique prices', err);
      return { prices: [], ...(league ? { league } : {}) };
    }
  };
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
