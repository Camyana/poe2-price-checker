import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { ExchangeProvider, forOne } from '../src/core/pricing/exchange-provider';
import { summarizeBulk } from '../src/core/pricing/summarize';
import { StaticIndex } from '../src/core/trade/static-index';
import { DEFAULT_CONFIG } from '../src/core/config';
import type { PricingContext } from '../src/core/pricing/types';
import type { ExchangeQuery, ExchangeResponse } from '../src/core/trade/types';
import type { MarketPrice, MarketSource } from '../src/core/pricing/currency-market';

/** [price, currency paid, items got, stock] */
type Offer = [number, string, number, number];

function response(want: string, offers: Offer[]): ExchangeResponse {
  return {
    id: `x-${want}`,
    total: offers.length,
    result: Object.fromEntries(
      offers.map(([amount, currency, got, stock], i) => [
        `r${i}`,
        {
          id: `r${i}`,
          listing: {
            account: { name: `Seller${i}`, online: {} },
            offers: [{ exchange: { currency, amount }, item: { currency: want, amount: got, stock } }],
          },
        },
      ]),
    ),
  };
}

/** Divine sells for ~70 ex, with one 1:1 placeholder offer. */
const DIVINE_FOR_EX: Offer[] = [
  [1, 'exalted', 1, 2],
  [60, 'exalted', 1, 3],
  [70, 'exalted', 1, 40],
  [70, 'exalted', 1, 12],
  [75, 'exalted', 1, 5],
];

/** Groups the fake exchange was asked to look in, by id. */
const askedGroups: Record<string, (string | undefined)[]> = {};

/**
 * A Currency Exchange where 1 div = 80 ex, with prices in divine. `named`
 * are items it finds by name (ones the trade site has no bulk id for).
 */
function exchangeMarket(prices: Record<string, number>, fail = false, named: Record<string, { id: string; group: string }> = {}): MarketSource {
  const rates = { primary: 'divine', rates: { exalted: 80 } };
  return {
    name: 'poe.ninja',
    async itemByName(_league, name) {
      if (fail) throw new Error('down');
      return named[name.toLowerCase()];
    },
    async price(_league, id, group) {
      (askedGroups[id] ??= []).push(group);
      if (fail) throw new Error('down');
      const value = id === 'divine' ? 1 : prices[id];
      return value === undefined ? undefined : ({ ...rates, value, volume: 12, change: 5 } satisfies MarketPrice);
    },
    async rates() {
      if (fail) throw new Error('down');
      return rates;
    },
    async history(_league, query) {
      (askedGroups[query.id] ??= []).push(query.group);
      return {
        range: query.range,
        currency: query.currency,
        volumeCurrency: 'divine',
        points: [{ at: '2026-12-12T00:00:00Z', price: 1, volume: 2 }],
        source: 'test',
      };
    },
  };
}

function context(market: Record<string, Offer[]>, source?: MarketSource) {
  const queries: ExchangeQuery['query'][] = [];
  const index = new StaticIndex([
    {
      id: 'Currency',
      label: 'Currency',
      entries: [
        { id: 'exalted', text: 'Exalted Orb' },
        { id: 'divine', text: 'Divine Orb' },
        { id: 'chaos', text: 'Chaos Orb' },
        { id: 'mirror', text: 'Mirror of Kalandra' },
      ],
    },
    { id: 'Fragments', label: 'Fragments', entries: [{ id: 'cowardly-fate', text: 'Cowardly Fate' }] },
    { id: 'Waystones', label: 'Waystones', entries: [{ id: 'waystone-15', text: 'Waystone (Tier 15)' }] },
  ]);
  const ctx = {
    league: 'Mock',
    config: DEFAULT_CONFIG,
    market: source,
    data: { static: async () => index },
    api: {
      baseUrl: 'https://example.test',
      exchangePageUrl: (_league: string, id: string) => `https://example.test/${id}`,
      exchange: async (_league: string, q: ExchangeQuery) => {
        queries.push(q.query);
        const want = q.query.want[0]!;
        const offers = (market[want] ?? []).filter(([, currency]) => q.query.have.includes(currency));
        return response(want, offers);
      },
    },
  } as unknown as PricingContext;
  return { ctx, queries };
}

const currencyItem = (name: string) => parseItem(`Item Class: Stackable Currency\nRarity: Currency\n${name}\n--------\nStack Size: 1/20\n`);

async function check(provider: ExchangeProvider, ctx: PricingContext, name: string) {
  return provider.run(await provider.createDraft(currencyItem(name), ctx), ctx);
}

describe('summarizeBulk', () => {
  const priced = (...amounts: number[]) => amounts.map((amount) => ({ amount }));
  const even = (amount: number) => ({ amount, evenTrade: true });

  it('leaves out trolls and one-for-one placeholders', () => {
    // Live divine market (in exalted) on the first day of the league.
    expect(summarizeBulk([even(1), even(1), ...priced(60, 75, 79, 80, 85, 5555)], 'exalted')).toEqual({
      currency: 'exalted',
      min: 60,
      median: 79,
      count: 5,
    });
  });

  it('keeps one-for-one offers that agree with the rest', () => {
    // Orb of Annulment really does sell for about 1 divine.
    expect(summarizeBulk([even(1), even(1), ...priced(0.5, 1.2)], 'divine')).toMatchObject({ min: 0.5, median: 1, count: 4 });
  });

  it('judges a market of only one-for-one offers by itself', () => {
    expect(summarizeBulk([even(1), even(1), even(1)], 'exalted')).toMatchObject({ min: 1, median: 1, count: 3 });
  });

  it('can judge a market by a rate known from elsewhere', () => {
    // Live Exalted Orb market (in divine): two real offers, a pile of 1:1
    // placeholders and two trolls. At 80 ex a divine, one exalted is 0.0125 div.
    const exalted = [...priced(0.0303, 0.0303), even(1), even(1), even(1), even(1), ...priced(5, 10)];
    expect(summarizeBulk(exalted, 'divine')?.median).not.toBe(0.0303);
    expect(summarizeBulk(exalted, 'divine', 1 / 80)).toMatchObject({ min: 0.0303, median: 0.0303, count: 2 });
  });
});

describe('ExchangeProvider', () => {
  it('prices cheap currency in exalted, with divine beside it', async () => {
    const { ctx, queries } = context({
      divine: DIVINE_FOR_EX,
      chaos: [
        [1, 'exalted', 1, 1],
        [4, 'exalted', 1, 16],
        [5, 'exalted', 1, 5],
        [6, 'exalted', 1, 102],
        [6, 'exalted', 1, 9],
        [1, 'divine', 10, 50], // 0.1 div each = 7 ex
      ],
    });
    const result = await check(new ExchangeProvider(), ctx, 'Chaos Orb');

    expect(queries[0]).toMatchObject({ want: ['chaos'], have: ['exalted', 'divine'] });
    expect(queries[1]).toMatchObject({ want: ['divine'], have: ['exalted'] });
    expect(result.rate).toEqual({ per: 'divine', currency: 'exalted', amount: 70 });
    expect(result.summary).toEqual({
      currency: 'exalted',
      min: 4,
      median: 6,
      count: 5,
      alt: { currency: 'divine', min: 0.0571, median: 0.0857 },
    });
    // The 1 ex placeholder is left out.
    expect(result.warnings).toEqual(['Left out 1 offer priced far from the rest, like 1:1 placeholders.']);
    expect(result.listings.map((l) => [l.amount, l.currency, l.asked])).toEqual([
      [4, 'exalted', undefined],
      [5, 'exalted', undefined],
      [6, 'exalted', undefined],
      [6, 'exalted', undefined],
      [7, 'exalted', { amount: 0.1, currency: 'divine' }],
    ]);
  });

  it('switches to divine for items worth a Divine Orb or more', async () => {
    const { ctx } = context({
      divine: DIVINE_FOR_EX,
      mirror: [
        [110, 'divine', 1, 1],
        [100, 'divine', 1, 1],
        [7500, 'exalted', 1, 1],
      ],
    });
    const result = await check(new ExchangeProvider(), ctx, 'Mirror of Kalandra');
    expect(result.summary).toMatchObject({ currency: 'divine', min: 100, median: 107.1429 });
    expect(result.summary?.alt).toMatchObject({ currency: 'exalted', min: 7000 });
    expect(result.listings[2]).toMatchObject({ amount: 110, currency: 'divine' });
    expect(result.listings[1]).toMatchObject({ currency: 'divine', asked: { amount: 7500, currency: 'exalted' } });
  });

  it('prices a Divine Orb in exalted and remembers the rate', async () => {
    const { ctx, queries } = context({ divine: DIVINE_FOR_EX, chaos: [[5, 'exalted', 1, 10]] });
    const provider = new ExchangeProvider();
    const divine = await check(provider, ctx, 'Divine Orb');
    expect(queries[0]).toMatchObject({ want: ['divine'], have: ['exalted'] });
    expect(divine.summary).toEqual({ currency: 'exalted', min: 60, median: 70, count: 4 });
    expect(divine.rate?.amount).toBe(70);

    await check(provider, ctx, 'Chaos Orb');
    expect(queries).toHaveLength(2); // no separate rate lookup
  });

  it('prices an Exalted Orb in divine, with the rate from the divine market', async () => {
    const { ctx } = context({
      divine: DIVINE_FOR_EX,
      exalted: [
        [1, 'divine', 33, 2000],
        [1, 'divine', 30, 500],
        [1, 'divine', 1, 6], // placeholders
        [1, 'divine', 1, 20],
        [1, 'divine', 1, 3],
        [5, 'divine', 1, 2], // trolls
        [10, 'divine', 1, 2],
      ],
    });
    const result = await check(new ExchangeProvider(), ctx, 'Exalted Orb');
    expect(result.summary).toMatchObject({ currency: 'divine', min: 0.0303, median: 0.0318, count: 2 });
    expect(result.summary?.alt).toBeUndefined();
    expect(result.rate).toEqual({ per: 'divine', currency: 'exalted', amount: 70 });
  });

  it('still shows offers when the rate is unknown', async () => {
    const { ctx } = context({ chaos: [[5, 'exalted', 1, 10], [6, 'exalted', 1, 4]] });
    const result = await check(new ExchangeProvider(), ctx, 'Chaos Orb');
    expect(result.rate).toBeUndefined();
    expect(result.summary).toMatchObject({ currency: 'exalted', min: 5, median: 5.5 });
  });

  it('looks the rate up once per 10 minutes', async () => {
    let now = 0;
    const { ctx, queries } = context({ divine: DIVINE_FOR_EX, chaos: [[5, 'exalted', 1, 10]] });
    const provider = new ExchangeProvider(() => now);
    await check(provider, ctx, 'Chaos Orb');
    await check(provider, ctx, 'Chaos Orb');
    expect(queries.filter((q) => q.want[0] === 'divine')).toHaveLength(1);
    now = 11 * 60 * 1000;
    await check(provider, ctx, 'Chaos Orb');
    expect(queries.filter((q) => q.want[0] === 'divine')).toHaveLength(2);
  });
});

describe('ExchangeProvider with the Currency Exchange', () => {
  it('shows the exchange price and history without searching the trade site', async () => {
    const { ctx, queries } = context({ chaos: [[5, 'exalted', 1, 10]] }, exchangeMarket({ chaos: 0.075 }));
    const result = await check(new ExchangeProvider(), ctx, 'Chaos Orb');
    expect(queries).toHaveLength(0);
    expect(result.rate).toEqual({ per: 'divine', currency: 'exalted', amount: 80 });
    expect(result.market).toEqual({
      source: 'poe.ninja',
      amount: 6,
      currency: 'exalted',
      alt: { amount: 0.075, currency: 'divine' },
      // 80 ex a divine / 6 ex = 13.3
      forOne: { count: 13, currency: 'divine' },
      volume: { amount: 12, currency: 'divine' },
      change: 5,
    });
    expect(result.history).toMatchObject({ range: '7d', currency: 'exalted' });
    expect(result.listings).toEqual([]);
    expect(result.tradeUrl).toBeUndefined();
  });

  it('shows items worth a divine or more in divine, and charts them in divine', async () => {
    const { ctx } = context({}, exchangeMarket({ mirror: 110 }));
    const provider = new ExchangeProvider();
    const draft = await provider.createDraft(currencyItem('Mirror of Kalandra'), ctx);
    const result = await provider.run(draft, ctx);
    expect(result.market).toMatchObject({ amount: 110, currency: 'divine', alt: { amount: 8800, currency: 'exalted' } });
    expect(result.market?.forOne).toBeUndefined();
    expect(result.history?.currency).toBe('divine');
    expect(await provider.history(draft, '24h', 'divine', ctx)).toMatchObject({ range: '24h', currency: 'divine' });
  });

  it('prices the Divine Orb in exalted, with no second currency', async () => {
    const { ctx } = context({}, exchangeMarket({}));
    const result = await check(new ExchangeProvider(), ctx, 'Divine Orb');
    expect(result.market).toEqual({ source: 'poe.ninja', amount: 80, currency: 'exalted', volume: { amount: 12, currency: 'divine' }, change: 5 });
  });

  it('says how many of a cheap item make an exalted, and of a dearer one a divine', async () => {
    // Worth 0.3 ex: 3.3 of them make an exalted.
    const { ctx } = context({}, exchangeMarket({ chaos: 0.3 / 80 }));
    expect((await check(new ExchangeProvider(), ctx, 'Chaos Orb')).market?.forOne).toEqual({ count: 3.3, currency: 'exalted' });
  });

  it('prices the Exalted Orb in divine, without a count for the divine', async () => {
    const { ctx } = context({}, exchangeMarket({ exalted: 1 / 80 }));
    const result = await check(new ExchangeProvider(), ctx, 'Exalted Orb');
    expect(result.market).toMatchObject({ currency: 'divine' });
    expect(result.market?.forOne).toBeUndefined();
  });

  it('falls back to player offers, judged at the exchange rate, when the exchange has no price', async () => {
    const { ctx, queries } = context({ chaos: [[5, 'exalted', 1, 10], [6, 'exalted', 1, 4], [1, 'exalted', 1, 3]] }, exchangeMarket({}));
    const result = await check(new ExchangeProvider(), ctx, 'Chaos Orb');
    expect(queries).toHaveLength(1); // no player-offer rate lookup
    expect(result.market).toBeNull();
    expect(result.history).toBeUndefined();
    expect(result.rate?.amount).toBe(80);
    expect(result.listings.map((l) => l.amount)).toEqual([5, 6]);
  });

  it('prices bulk items that copy as Normal, like Cowardly Fate', async () => {
    const { ctx, queries } = context({}, exchangeMarket({ 'cowardly-fate': 0.3 }));
    const provider = new ExchangeProvider();
    const item = parseItem(
      'Item Class: Pinnacle Keys\nRarity: Normal\nCowardly Fate\n--------\nThe ignoblest of choices.\n--------\nCan be placed in the door at the end of the Trial of Chaos to challenge the Trialmaster.\n',
    );
    expect(await provider.canHandle(item, ctx)).toBe(true);
    const result = await provider.run(await provider.createDraft(item, ctx), ctx);
    expect(queries).toHaveLength(0);
    expect(result.market).toMatchObject({ amount: 24, currency: 'exalted' });
    expect(result.history).toMatchObject({ range: '7d' });
  });

  it('leaves Normal waystones and equipment to the item search', async () => {
    const { ctx } = context({}, exchangeMarket({}, false, { 'topaz ring': { id: 'topaz-ring', group: 'Currency' } }));
    const provider = new ExchangeProvider();
    const waystone = parseItem('Item Class: Waystones\nRarity: Normal\nWaystone (Tier 15)\n--------\nWaystone Tier: 15\n--------\nItem Level: 79\n');
    const ring = parseItem('Item Class: Rings\nRarity: Normal\nTopaz Ring\n--------\nItem Level: 80\n');
    const rare = parseItem('Item Class: Pinnacle Keys\nRarity: Rare\nGrim Steps\nCowardly Fate\n--------\nItem Level: 80\n');
    expect(await provider.canHandle(waystone, ctx)).toBe(false);
    // Not an exchange item in the game's data, so the exchange isn't even asked.
    expect(await provider.canHandle(ring, ctx)).toBe(false);
    expect(await provider.canHandle(rare, ctx)).toBe(false);
  });

  it("prices items the trade site has no bulk id for, like lineage support gems, off the exchange alone", async () => {
    const named = { "ahn's citadel": { id: 'ahns-citadel', group: 'LineageSupportGems' } };
    const { ctx, queries } = context({}, exchangeMarket({ 'ahns-citadel': 2 }, false, named));
    const provider = new ExchangeProvider();
    const gem = parseItem("Item Class: Support Gems\nRarity: Gem\nAhn's Citadel\n--------\nSupport\n--------\nRequires: Level 65\n");
    expect(await provider.canHandle(gem, ctx)).toBe(true);
    const draft = await provider.createDraft(gem, ctx);
    expect(draft).toMatchObject({ want: 'ahns-citadel', wantName: "Ahn's Citadel", marketGroup: 'LineageSupportGems' });
    const result = await provider.run(draft, ctx);
    expect(queries).toHaveLength(0);
    expect(result.market).toMatchObject({ amount: 2, currency: 'divine' });
    expect(result.history).toMatchObject({ range: '7d', currency: 'divine' });
    expect(askedGroups['ahns-citadel']).toEqual(['LineageSupportGems', 'LineageSupportGems']);

    // No price there: nothing on the trade site to fall back on either.
    const unpriced = context({}, exchangeMarket({}, false, named));
    const none = await provider.run(await provider.createDraft(gem, unpriced.ctx), unpriced.ctx);
    expect(unpriced.queries).toHaveLength(0);
    expect(none).toMatchObject({ market: null, listings: [], warnings: [] });
  });

  it('says when the exchange could not be reached', async () => {
    const down = context({ divine: DIVINE_FOR_EX, chaos: [[5, 'exalted', 1, 10]] }, exchangeMarket({}, true));
    const failed = await check(new ExchangeProvider(), down.ctx, 'Chaos Orb');
    expect(failed.market).toBeUndefined();
    expect(failed.warnings).toContain("Couldn't load Currency Exchange prices from poe.ninja.");
    expect(failed.rate?.amount).toBe(70); // from player offers instead
  });
});

describe('forOne', () => {
  const rates = { primary: 'divine', rates: { exalted: 226 } };
  const steps = ['exalted', 'divine'];
  const worth = (ex: number) => ({ ...rates, value: ex / 226 });

  it('counts toward a divine for items worth an exalted or more', () => {
    // The overlay showed 7.23 ex ≈ 0.032 div: about 31 make a divine.
    expect(forOne(worth(7.23), rates, steps)).toEqual({ count: 31, currency: 'divine' });
    expect(forOne(worth(1), rates, steps)).toEqual({ count: 226, currency: 'divine' });
    expect(forOne(worth(150), rates, steps)).toEqual({ count: 1.5, currency: 'divine' });
  });

  it('counts toward an exalted for items worth less, one decimal under 10', () => {
    expect(forOne(worth(0.4), rates, steps)).toEqual({ count: 2.5, currency: 'exalted' });
    expect(forOne(worth(0.02), rates, steps)).toEqual({ count: 50, currency: 'exalted' });
  });

  it('has nothing once an item is worth a divine, or without a rate', () => {
    expect(forOne(worth(226), rates, steps)).toBeUndefined();
    expect(forOne(worth(5000), rates, steps)).toBeUndefined();
    expect(forOne(worth(0), rates, steps)).toBeUndefined();
    expect(forOne(worth(0.5), { primary: 'divine', rates: {} }, steps)).toBeUndefined();
  });
});
