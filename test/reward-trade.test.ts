import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import type { MarketSource } from '../src/core/pricing/currency-market';
import type { RewardPrices, RewardRow } from '../src/core/pricing/reward-rows';
import { RewardTradePrices, TRADE_BUSY, gemItem } from '../src/core/pricing/reward-trade';
import type { PricingContext } from '../src/core/pricing/types';
import { UserActivity } from '../src/core/trade/activity';
import type { FetchedListing, SearchQuery } from '../src/core/trade/types';

const box = (y: number) => ({ x: 100, y, width: 300, height: 20 });
const gemRow = (name: string, y: number, level?: number, support = false): RewardRow => ({
  count: 1,
  name,
  gem: level ? { name, level, support } : { name, support },
  box: box(y),
});

/** Exalted asks per gem; a search by type finds them, cheapest first. */
const ASKS: Record<string, number[]> = {
  'Conductive Runes': [1, 1, 1, 2, 3],
  Repulsion: [4, 5, 9],
  'Eternal March': [30],
  'Concussive Runes': [],
};

function fakeApi(wait: () => number = () => 0, fail?: string) {
  const searches: SearchQuery[] = [];
  const byId = new Map<string, FetchedListing[]>();
  return {
    searches,
    roomWait: vi.fn(wait),
    search: vi.fn(async (_league: string, query: SearchQuery) => {
      searches.push(query);
      const type = query.query.type ?? '';
      if (type === fail) throw new Error('trade down');
      const found = (ASKS[type] ?? []).map(
        (amount, i): FetchedListing => ({
          id: `${type}-${i}`,
          listing: { price: { amount, currency: 'exalted' }, account: { name: `Seller${i}#1` } },
          item: { typeLine: type, baseType: type, identified: true },
        }),
      );
      const id = `s${searches.length}`;
      byId.set(id, found);
      return { id, result: found.map((f) => f.id), total: found.length * 100 };
    }),
    fetch: vi.fn(async (id: string, hashes: string[]) => (byId.get(id) ?? []).filter((f) => hashes.includes(f.id))),
    searchPageUrl: (league: string, id: string) => `https://trade/${league}/${id}`,
  };
}

const market: MarketSource = {
  name: 'poe.ninja',
  price: async () => undefined,
  rates: async () => ({ primary: 'divine', rates: { exalted: 70 } }),
  history: async () => undefined,
};

function setup(rows: RewardRow[], api = fakeApi()) {
  const ctx = { api, config: DEFAULT_CONFIG, league: 'Test', market, data: {} } as unknown as PricingContext;
  const prices: RewardPrices = {
    rows: rows.map((r) => ({ ...r, pending: true })),
    currency: 'exalted',
    source: 'poe.ninja',
    league: 'Test',
    perExalted: 1,
  };
  return { api, ctx, prices };
}

const quiet = () => ({ activity: new UserActivity(), sleep: async () => {} });

describe('reward gem prices from the trade site', () => {
  it('prices each gem from its cheapest asks and picks the best row', async () => {
    const { ctx, prices, api } = setup([gemRow('Conductive Runes', 10, 20), gemRow('Repulsion', 40), gemRow('Eternal March', 70, 20)]);
    const updates: (number | undefined)[] = [];
    await new RewardTradePrices(quiet()).priceGems(prices, ctx, () => updates.push(prices.rows.filter((r) => r.pending).length));
    // Shown after each answer, top row first.
    expect(updates).toEqual([2, 1, 0]);
    const [conductive, repulsion, march] = prices.rows;
    // The middle of the 3 cheapest asks; with only one listed, that one.
    expect(conductive).toMatchObject({ total: 1, each: 1, listed: 500 });
    expect(repulsion).toMatchObject({ total: 5, listed: 300 });
    expect(march).toMatchObject({ total: 30, listed: 100 });
    expect(prices.best).toBe(2);
    expect(api.searches).toHaveLength(3);
  });

  it('searches the row level, not corrupted, any level when the row gives none', async () => {
    const { ctx, prices, api } = setup([gemRow('Conductive Runes', 10, 20), gemRow('Repulsion', 40)]);
    await new RewardTradePrices(quiet()).priceGems(prices, ctx, () => {});
    const [level20, anyLevel] = api.searches;
    expect(level20!.query.type).toBe('Conductive Runes');
    expect(level20!.query.filters?.misc_filters?.filters).toMatchObject({ gem_level: { min: 20 }, corrupted: { option: 'false' } });
    expect(anyLevel!.query.filters?.misc_filters?.filters).not.toHaveProperty('gem_level');
    expect(level20!.query.status).toEqual({ option: DEFAULT_CONFIG.trade.listingStatus });
  });

  it('searches a gem once per list and remembers it for the next check', async () => {
    const pricer = new RewardTradePrices(quiet());
    const first = setup([gemRow('Repulsion', 10), gemRow('Repulsion', 40)]);
    await pricer.priceGems(first.prices, first.ctx, () => {});
    expect(first.api.searches).toHaveLength(1);
    expect(first.prices.rows.map((r) => r.total)).toEqual([5, 5]);
    const again = setup([gemRow('Repulsion', 10)], first.api);
    await pricer.priceGems(again.prices, again.ctx, () => {});
    expect(first.api.searches).toHaveLength(1);
    expect(again.prices.rows[0]!.total).toBe(5);
  });

  it('says when nothing is listed and when the trade site fails', async () => {
    const { ctx, prices } = setup([gemRow('Concussive Runes', 10, undefined, true), gemRow('Repulsion', 40)], fakeApi(undefined, 'Repulsion'));
    await new RewardTradePrices(quiet()).priceGems(prices, ctx, () => {});
    expect(prices.rows[0]).toMatchObject({ pending: false, listed: 0, note: 'None on trade' });
    expect(prices.rows[0]!.total).toBeUndefined();
    expect(prices.rows[1]).toMatchObject({ pending: false, note: "Couldn't reach the trade site" });
    expect(prices.best).toBeUndefined();
  });

  it('shows prices in the configured currency', async () => {
    const { ctx, prices } = setup([gemRow('Eternal March', 10, 20)]);
    prices.currency = 'divine';
    prices.perExalted = 1 / 70;
    await new RewardTradePrices(quiet()).priceGems(prices, ctx, () => {});
    expect(prices.rows[0]!.total).toBeCloseTo(30 / 70);
  });

  it('gives up on the rest of the list rather than crowd out price checks', async () => {
    // The search limit stays full: every row left says why it has no price.
    const { ctx, prices, api } = setup([gemRow('Conductive Runes', 10, 20), gemRow('Repulsion', 40)], fakeApi(() => 20_000));
    const updates: number[] = [];
    await new RewardTradePrices({ ...quiet(), maxWaitMs: 30_000 }).priceGems(prices, ctx, () => updates.push(1));
    expect(api.searches).toHaveLength(0);
    expect(prices.rows.map((r) => r.note)).toEqual([TRADE_BUSY, TRADE_BUSY]);
    expect(prices.rows.every((r) => !r.pending)).toBe(true);
    expect(updates).toHaveLength(1);
  });

  it('waits while the player is price checking', async () => {
    const activity = new UserActivity();
    const end = activity.begin();
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
      end();
    };
    const { ctx, prices, api } = setup([gemRow('Repulsion', 10)]);
    await new RewardTradePrices({ activity, sleep }).priceGems(prices, ctx, () => {});
    expect(waits.length).toBeGreaterThan(0);
    expect(api.searches).toHaveLength(1);
  });

  it('stops when the list is closed', async () => {
    const { ctx, prices, api } = setup([gemRow('Conductive Runes', 10, 20), gemRow('Repulsion', 40)]);
    let closed = false;
    await new RewardTradePrices(quiet()).priceGems(
      prices,
      ctx,
      () => (closed = true),
      () => closed,
    );
    expect(api.searches).toHaveLength(1);
    expect(prices.rows[1]!.pending).toBe(true);
  });

  it('makes a gem item the search provider prices like a copied gem', () => {
    expect(gemItem({ name: 'Conductive Runes', level: 20, support: false })).toMatchObject({
      rarity: 'Gem',
      baseType: 'Conductive Runes',
      gemLevel: 20,
      corrupted: false,
      itemClass: 'Skill Gems',
    });
    expect(gemItem({ name: 'Concussive Runes', support: true })).not.toHaveProperty('gemLevel');
  });
});
