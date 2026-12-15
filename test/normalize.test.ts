import { describe, expect, it } from 'vitest';
import { displayPrice, normalizeListings, summarizeNormalized, toExalted } from '../src/core/pricing/normalize';
import type { MarketRates } from '../src/core/pricing/currency-market';

// Live-ish rates: 1 div = 88 ex = 95 alch = 20 chaos.
const RATES: MarketRates = { primary: 'divine', rates: { exalted: 88, alch: 95, chaos: 20 } };

describe('displayPrice', () => {
  it('shows divine from 1 divine up', () => {
    expect(displayPrice(88, RATES)).toEqual({ amount: 1, currency: 'divine' });
    expect(displayPrice(220, RATES)).toEqual({ amount: 2.5, currency: 'divine' });
  });

  it('shows exalted between 1 exalted and 1 divine', () => {
    expect(displayPrice(1, RATES)).toEqual({ amount: 1, currency: 'exalted' });
    expect(displayPrice(87.9, RATES)).toEqual({ amount: 87.9, currency: 'exalted' });
  });

  it('falls back to alchemy under 1 exalted', () => {
    expect(displayPrice(0.5, RATES)).toEqual({ amount: 0.54, currency: 'alch' });
  });

  it('stays in exalted without a rate for divine or alchemy', () => {
    const exOnly: MarketRates = { primary: 'exalted', rates: {} };
    expect(displayPrice(300, exOnly)).toEqual({ amount: 300, currency: 'exalted' });
    expect(displayPrice(0.5, exOnly)).toEqual({ amount: 0.5, currency: 'exalted' });
  });
});

describe('normalizeListings', () => {
  it('converts between exalted and divine, keeps other currencies as listed, and sorts by worth', () => {
    const shown = normalizeListings(
      [
        { amount: 3, currency: 'divine', account: 'a' },
        { amount: 40, currency: 'chaos', account: 'b' },
        { amount: 1, currency: 'mirror', account: 'c' },
        { amount: 50, currency: 'exalted', account: 'd' },
        { amount: 0.5, currency: 'divine', account: 'e' },
      ],
      RATES,
    );
    expect(shown.map((l) => [l.account, l.amount, l.currency, l.asked])).toEqual([
      ['e', 44, 'exalted', { amount: 0.5, currency: 'divine' }],
      ['d', 50, 'exalted', undefined],
      // A chaos ask stays a chaos ask (2 div worth, for sorting).
      ['b', 40, 'chaos', undefined],
      ['a', 3, 'divine', undefined],
      // No rate for it: as listed, last.
      ['c', 1, 'mirror', undefined],
    ]);
    expect(shown[0]!.exalted).toBe(44);
    expect(shown[4]!.exalted).toBeUndefined();
  });

  it('summarizes by worth, each number in its own currency', () => {
    const shown = normalizeListings(
      [
        { amount: 70, currency: 'exalted' },
        { amount: 1, currency: 'divine' },
        { amount: 2, currency: 'divine' },
      ],
      RATES,
    );
    expect(summarizeNormalized(shown, RATES)).toEqual({
      currency: 'exalted',
      min: 70,
      median: 88,
      count: 3,
      shown: { min: { amount: 70, currency: 'exalted' }, median: { amount: 1, currency: 'divine' } },
    });
    expect(summarizeNormalized([{ amount: 1, currency: 'mirror' }], RATES)).toBeNull();
  });

  it('keeps other currencies as listed, with their worth beside them (Cam, 2026-12-14)', () => {
    const shown = normalizeListings([{ amount: 1, currency: 'alch' }, { amount: 2, currency: 'alch' }], RATES);
    expect(shown.map((l) => [l.amount, l.currency, l.asked])).toEqual([
      [1, 'alch', undefined],
      [2, 'alch', undefined],
    ]);
    expect(shown[1]!.worth).toBeDefined();
    // Summarized by worth, like every other result.
    expect(summarizeNormalized(shown, RATES)).toMatchObject({ currency: 'exalted', count: 2 });
  });

  it('shows the cheapest listing as listed when currencies are mixed', () => {
    // The price filter switched off: an alchemy ask is the cheapest.
    const shown = normalizeListings([{ amount: 5, currency: 'exalted' }, { amount: 1, currency: 'alch' }, { amount: 9, currency: 'exalted' }], RATES);
    expect(summarizeNormalized(shown, RATES)?.shown).toEqual({
      min: { amount: 1, currency: 'alch' },
      median: { amount: 5, currency: 'exalted' },
    });
  });

  it('converts through the primary currency', () => {
    expect(toExalted(19, 'alch', RATES)).toBeCloseTo(17.6, 1);
    expect(toExalted(5, 'exalted', RATES)).toBe(5);
    expect(toExalted(1, 'mirror', RATES)).toBeUndefined();
  });
});
