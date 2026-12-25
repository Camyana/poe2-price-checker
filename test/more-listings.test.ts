import { describe, expect, it } from 'vitest';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PriceResult, PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { fixtureJson } from './helpers';

/** The listings after the first ones, for the listings panel. */

const ring = fixtureJson<{ ring: Record<string, unknown>[] }>('listings/fetched-items.json').ring[1]!;

/** A search that found `count` rings at 1, 2, 3... exalted; `unpriced` has no price and `mine` is the player's. */
function setup(count: number, { unpriced = -1, mine = -1 } = {}) {
  const fetches: string[][] = [];
  const ids = Array.from({ length: count }, (_, i) => `r${i}`);
  const api = {
    search: async () => ({ id: 'q1', total: count, result: ids }),
    fetch: async (id: string, hashes: string[]) => {
      expect(id).toBe('q1');
      fetches.push(hashes);
      return hashes.map((h) => {
        const n = Number(h.slice(1));
        const price = n === unpriced ? undefined : { type: '~price', amount: n + 1, currency: 'exalted' };
        return { id: h, listing: { price, account: { name: n === mine ? 'Me#1' : `S${n}#1` }, fee: 700 }, item: ring };
      });
    },
    searchPageUrl: () => 'https://trade/q1',
  };
  const config = { ...DEFAULT_CONFIG, sales: { ...DEFAULT_CONFIG.sales, account: 'me#1' } };
  const ctx = { api, config, league: 'Mock' } as unknown as PricingContext;
  const draft: SearchDraft = { kind: 'search', provider: 'search', league: 'Mock', status: 'securable', type: 'Sapphire Ring', stats: [], misc: { itemLevel: { enabled: true, value: { min: 20 } } } };
  return { provider: new SearchProvider(), ctx, draft, fetches };
}

const asks = (r: Pick<PriceResult, 'listings'>) => r.listings.map((l) => l.amount);

describe('more listings of a search', () => {
  it('fetches ten at a time after the ones the check showed, until there are no more', async () => {
    const { provider, ctx, draft, fetches } = setup(23);
    const result = await provider.run(draft, ctx);
    expect(result.found).toMatchObject({ id: 'q1', fetched: 10 });
    expect(result.found!.listings).toHaveLength(23);

    const second = await provider.more(result, 10, ctx);
    expect(asks(second)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(second.fetched).toBe(20);
    const third = await provider.more(result, second.fetched, ctx);
    expect(asks(third)).toEqual([21, 22, 23]);
    expect(third.fetched).toBe(23);
    expect(await provider.more(result, 23, ctx)).toEqual({ listings: [], fetched: 23 });
    expect(fetches).toHaveLength(3);
  });

  it('marks them like the first ones: art, matched lines, gold fee, own', async () => {
    const { provider, ctx, draft } = setup(12, { mine: 11 });
    const more = await provider.more(await provider.run(draft, ctx), 10, ctx);
    expect(more.listings[0]).toMatchObject({ account: 'S10#1', instantBuyout: true, fee: 700, item: { name: 'Mind Eye', itemLevelMatched: true } });
    expect(more.listings[0]!.item!.icon).toMatch(/^https:\/\/web\.poecdn\.com\//);
    expect(more.listings.map((l) => !!l.own)).toEqual([false, true]);
  });

  it('counts a listing without a price as fetched, so the next ones follow on', async () => {
    const { provider, ctx, draft } = setup(30, { unpriced: 12 });
    const more = await provider.more(await provider.run(draft, ctx), 10, ctx);
    expect(asks(more)).toEqual([11, 12, 14, 15, 16, 17, 18, 19, 20]);
    expect(more.fetched).toBe(20);
  });
});
