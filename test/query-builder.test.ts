import { describe, expect, it } from 'vitest';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { summarize } from '../src/core/pricing/summarize';
import { mergeConfig, DEFAULT_CONFIG } from '../src/core/config';
import type { SearchDraft } from '../src/core/pricing/types';

const base: SearchDraft = {
  kind: 'search',
  provider: 'trade-search',
  league: 'Standard',
  status: 'online',
  type: 'Sapphire Ring',
  rarity: 'nonunique',
  stats: [
    { id: 'explicit.a', label: 'a', source: 'explicit', enabled: true, min: 70 },
    { id: 'explicit.b', label: 'b', source: 'explicit', enabled: false, min: 10 },
    { id: 'explicit.c', label: 'c', source: 'explicit', enabled: true },
  ],
  misc: {
    itemLevel: { enabled: false, value: { min: 80 } },
    corrupted: { enabled: true, value: false },
  },
};

describe('buildSearchQuery', () => {
  it('includes only enabled filters', () => {
    const q = buildSearchQuery(base);
    expect(q).toEqual({
      query: {
        status: { option: 'online' },
        type: 'Sapphire Ring',
        stats: [{ type: 'and', filters: [{ id: 'explicit.a', value: { min: 70 } }, { id: 'explicit.c' }] }],
        filters: {
          type_filters: { filters: { rarity: { option: 'nonunique' } } },
          misc_filters: { filters: { corrupted: { option: 'false' } } },
        },
      },
      sort: { price: 'asc' },
    });
  });

  it('asks for listings priced in exalted or divine', () => {
    const q = buildSearchQuery({ ...base, misc: { priceCurrency: { enabled: true, value: 'exalted_divine' } } });
    expect(q.query.filters?.trade_filters).toEqual({ filters: { price: { option: 'exalted_divine' } } });
    const off = buildSearchQuery({ ...base, misc: { priceCurrency: { enabled: false, value: 'exalted_divine' } } });
    expect(off.query.filters?.trade_filters).toBeUndefined();
  });

  it('searches the rarity picked in the overlay', () => {
    for (const rarity of ['normal', 'magic', 'rare'] as const) {
      expect(buildSearchQuery({ ...base, rarity }).query.filters?.type_filters).toEqual({ filters: { rarity: { option: rarity } } });
    }
  });

  it('omits empty groups', () => {
    const q = buildSearchQuery({ ...base, rarity: undefined, stats: [], misc: {} });
    expect(q.query.stats).toBeUndefined();
    expect(q.query.filters).toBeUndefined();
  });
});

describe('summarize', () => {
  it('uses the most common currency', () => {
    const s = summarize([
      { amount: 3, currency: 'exalted' },
      { amount: 1, currency: 'divine' },
      { amount: 1, currency: 'exalted' },
      { amount: 2, currency: 'exalted' },
    ]);
    expect(s).toEqual({ currency: 'exalted', min: 1, median: 2, count: 3 });
    expect(summarize([])).toBeNull();
  });
});

describe('mergeConfig', () => {
  it('fills missing keys and ignores wrong types', () => {
    const c = mergeConfig({ league: 'Standard', pricing: { listingCount: 'lots' }, extra: 1 });
    expect(c.league).toBe('Standard');
    expect(c.pricing.listingCount).toBe(DEFAULT_CONFIG.pricing.listingCount);
    expect(c.hotkeys.priceCheck).toBe(DEFAULT_CONFIG.hotkeys.priceCheck);
    expect('extra' in c).toBe(false);
  });
});
