import { describe, expect, it } from 'vitest';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import type { MarketSource } from '../src/core/pricing/currency-market';
import type { SearchQuery } from '../src/core/trade/types';
import { DEFAULT_CONFIG } from '../src/core/config';

// 1 div = 88 ex; an alch is worth 1.07 ex.
const RATES = { primary: 'divine', rates: { exalted: 88, alch: 82.24, chance: 16.4 } };

const draft: SearchDraft = {
  kind: 'search',
  provider: 'trade-search',
  league: 'Mock',
  status: 'online',
  name: 'Jarngreipr',
  type: 'Ringmail Gauntlets',
  stats: [],
  misc: { priceCurrency: { enabled: true, value: 'exalted_divine' } },
};

/** A trade API with listings per price option ("any" when there is none). */
function context(byOption: Record<string, [number, string][]>) {
  const searches: (string | undefined)[] = [];
  // Any currency finds every listing, unless a test says otherwise.
  const prices_ = (option: string) => byOption[option] ?? (option === 'any' ? Object.values(byOption).flat() : []);
  const api = {
    async search(_league: string, query: SearchQuery) {
      const option = (query.query.filters?.trade_filters?.filters.price as { option?: string } | undefined)?.option;
      searches.push(option);
      const prices = prices_(option ?? 'any');
      return { id: `q-${option ?? 'any'}`, total: prices.length, result: prices.map((_, i) => `${option}-${i}`) };
    },
    async fetch(id: string, ids: string[]) {
      const prices = prices_(id.slice(2));
      return ids.map((_, i) => ({
        id: String(i),
        listing: {
          price: { type: '~price', amount: prices[i]![0], currency: prices[i]![1] },
          account: { name: `seller${i}`, online: null },
          // Instant buyouts carry a gold fee (live, 2026-12-14); the first listing is in person.
          ...(i > 0 ? { fee: 8849 } : {}),
        },
        item: {},
      }));
    },
    searchPageUrl: (_league: string, id: string) => `https://trade/${id}`,
  };
  const market = { name: 'poe.ninja', currencyRates: async () => RATES } as unknown as MarketSource;
  const ctx = { api, config: DEFAULT_CONFIG, league: 'Mock', market } as unknown as PricingContext;
  return { ctx, searches };
}

describe('trade search prices', () => {
  it('shows real exalted and divine asks', async () => {
    const { ctx, searches } = context({ exalted_divine: [[5, 'exalted'], [150, 'exalted'], [2, 'divine']] });
    const result = await new SearchProvider().run(draft, ctx);
    expect(searches).toEqual(['exalted_divine']);
    expect(result.listings.map((l) => `${l.amount} ${l.currency}`)).toEqual(['5 exalted', '1.7 divine', '2 divine']);
    expect(result.listings[1]!.asked).toEqual({ amount: 150, currency: 'exalted' });
    expect(result.summary?.shown).toEqual({ min: { amount: 5, currency: 'exalted' }, median: { amount: 1.7, currency: 'divine' } });
    expect(result.warnings).toEqual([]);
    expect(result.listings.map((l) => l.instantBuyout ?? false)).toEqual([false, true, true]);
  });

  it('falls back to alchemy listings when nothing is listed for exalted or divine', async () => {
    const { ctx, searches } = context({ alch: [[1, 'alch'], [1, 'alch'], [3, 'alch']] });
    const result = await new SearchProvider().run(draft, ctx);
    expect(searches).toEqual(['exalted_divine', undefined, 'alch']);
    expect(result.listings.map((l) => `${l.amount} ${l.currency}`)).toEqual(['1 alch', '1 alch', '3 alch']);
    expect(result.summary).toMatchObject({ currency: 'exalted', count: 3 });
    expect(result.listings[0]!.worth?.currency).toBe('exalted');
    expect(result.tradeUrl).toBe('https://trade/q-alch');
    expect(result.warnings).toEqual(['Nothing is listed for exalted or divine, so these are the listings priced in alchemy.']);
    // The draft keeps asking for exalted or divine when searched again.
    expect((result.draft as SearchDraft).misc.priceCurrency).toEqual({ enabled: true, value: 'exalted_divine' });
  });

  it('falls back to any currency when nothing is listed for exalted, divine or alchemy (Cam, 2026-12-14)', async () => {
    const { ctx, searches } = context({ any: [[3, 'chaos'], [3, 'chaos'], [4, 'chaos']] });
    const result = await new SearchProvider().run(draft, ctx);
    expect(searches).toEqual(['exalted_divine', undefined, 'alch']);
    expect(result.total).toBe(3);
    expect(result.listings.map((l) => `${l.amount} ${l.currency}`)).toEqual(['3 chaos', '3 chaos', '4 chaos']);
    expect(result.tradeUrl).toBe('https://trade/q-any');
    expect(result.warnings).toEqual(['Nothing is listed for exalted, divine or alchemy, so these are the listings in any currency.']);
    // The switch shows "Any currency", and searching again keeps it.
    expect((result.draft as SearchDraft).misc.priceCurrency).toEqual({ enabled: false, value: 'exalted_divine' });
  });

  it('searches twice when nothing is listed at all', async () => {
    const { ctx, searches } = context({});
    const result = await new SearchProvider().run(draft, ctx);
    expect(searches).toEqual(['exalted_divine', undefined]);
    expect(result.warnings).toEqual(['No listings matched. Try turning some filters off.']);
    expect((result.draft as SearchDraft).misc.priceCurrency).toEqual({ enabled: true, value: 'exalted_divine' });
  });

  it('suggests any currency after a single-currency search finds nothing', async () => {
    const { ctx, searches } = context({ any: [[3, 'chaos']] });
    const divine: SearchDraft = { ...draft, misc: { ...draft.misc, priceCurrency: { enabled: true, value: 'divine' } } };
    const result = await new SearchProvider().run(divine, ctx);
    expect(searches).toEqual(['divine']);
    expect(result.warnings).toEqual(['No listings priced in divine matched. Try Any currency, or turn some filters off.']);
  });

  it('says nothing about currency when every currency was searched', async () => {
    const { ctx, searches } = context({});
    const any: SearchDraft = { ...draft, misc: { ...draft.misc, priceCurrency: { enabled: false, value: 'exalted_divine' } } };
    const result = await new SearchProvider().run(any, ctx);
    expect(searches).toEqual([undefined]);
    expect(result.warnings).toEqual(['No listings matched. Try turning some filters off.']);
  });

  it('shows no listings when nothing matches, rather than looser ones (Cam, 2026-12-13)', async () => {
    const { ctx, searches } = context({});
    const filtered: SearchDraft = {
      ...draft,
      properties: [{ id: 'ar', label: 'Armour', enabled: true, itemValue: 340, min: 306 }],
      stats: [
        { id: 'pseudo.pseudo_total_elemental_resistance', label: 'Total Elemental Resistance', source: 'pseudo', enabled: true, min: 62 },
        { id: 'pseudo.pseudo_total_life', label: 'Total maximum Life', source: 'pseudo', enabled: true, min: 99 },
      ],
    };
    const result = await new SearchProvider().run(filtered, ctx);
    expect(searches).toEqual(['exalted_divine', undefined]);
    expect(result.total).toBe(0);
    expect(result.listings).toEqual([]);
    expect(result.warnings).toEqual(['No listings matched. Try turning some filters off.']);
  });

  it('counts every currency with the switch off, keeping odd asks as listed', async () => {
    const { ctx, searches } = context({ any: [[1, 'alch'], [1, 'chance'], [4, 'exalted']] });
    const off = { ...draft, misc: { priceCurrency: { enabled: false, value: 'exalted_divine' } } };
    const result = await new SearchProvider().run(off, ctx);
    expect(searches).toEqual([undefined]);
    expect(result.listings.map((l) => `${l.amount} ${l.currency}`)).toEqual(['1 alch', '4 exalted', '1 chance']);
    // The cheapest by worth, shown by its worth; each odd ask keeps its own price first.
    expect(result.summary?.shown?.min.currency).toBe('exalted');
    expect(result.summary?.min).toBeCloseTo(88 / 82.24, 2);
    expect(result.listings.map((l) => l.worth?.currency)).toEqual(['exalted', undefined, 'exalted']);
  });

  it('searches every currency by default, so a chaos listing can be the cheapest (Cam, 2026-12-14)', async () => {
    const { ctx, searches } = context({ any: [[3, 'chaos'], [50, 'exalted'], [1, 'divine']] });
    const ratesWithChaos = { primary: 'divine', rates: { ...RATES.rates, chaos: 14.6 } };
    const market = { name: 'poe.ninja', currencyRates: async () => ratesWithChaos } as unknown as MarketSource;
    const withDefault: SearchDraft = { ...draft, misc: { priceCurrency: { enabled: false, value: 'exalted_divine' } } };
    const result = await new SearchProvider().run(withDefault, { ...ctx, market });
    expect(searches).toEqual([undefined]);
    expect(result.listings[0]).toMatchObject({ amount: 3, currency: 'chaos', worth: { amount: 18.08, currency: 'exalted' } });
    expect(result.summary?.shown?.min).toEqual({ amount: 18.08, currency: 'exalted' });
  });
});
