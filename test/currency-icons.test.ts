import { describe, expect, it } from 'vitest';
import { currencyIcons, iconsFor } from '../src/core/pricing/currency-icons';
import { StaticIndex } from '../src/core/trade/static-index';
import type { PriceResult, PricingContext } from '../src/core/pricing/types';

const index = new StaticIndex([
  {
    id: 'Currency',
    label: 'Currency',
    entries: [
      { id: 'exalted', text: 'Exalted Orb', image: '/gen/image/exalted.png' },
      { id: 'divine', text: 'Divine Orb', image: 'https://web.poecdn.com/divine.png' },
      { id: 'alch', text: 'Orb of Alchemy' },
    ],
  },
] as never);

const ctx = (load: () => Promise<StaticIndex>) =>
  ({ api: { baseUrl: 'https://www.pathofexile.com' }, data: { static: load } }) as unknown as PricingContext;

const result = {
  listings: [
    { amount: 4, currency: 'exalted' },
    { amount: 1.2, currency: 'divine', asked: { amount: 150, currency: 'exalted' } },
    { amount: 3, currency: 'alch' },
  ],
  summary: null,
  warnings: [],
} as unknown as PriceResult;

describe('currency art', () => {
  it('finds the art for each currency shown, as absolute URLs', async () => {
    expect(await currencyIcons(result, ctx(async () => index))).toEqual({
      exalted: 'https://www.pathofexile.com/gen/image/exalted.png',
      divine: 'https://web.poecdn.com/divine.png',
    });
  });

  it('finds the art for currency ids alone, for the reward tags', async () => {
    expect(await iconsFor(['divine', 'alch', 'divine'], ctx(async () => index))).toEqual({ divine: 'https://web.poecdn.com/divine.png' });
  });

  it('shows prices as text when the art cannot be loaded', async () => {
    expect(await currencyIcons(result, ctx(() => Promise.reject(new Error('offline'))))).toEqual({});
  });
});
