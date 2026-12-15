import { describe, expect, it } from 'vitest';
import { estimateValue, reliabilityLevel, reliabilityScore } from '../src/core/pricing/estimate';
import type { Listing } from '../src/core/pricing/types';

// 1 div = 100 ex; an alch is worth 0.5 ex.
const RATES = { primary: 'divine', rates: { exalted: 100, alch: 200 } };

/** Listings already normalized: worth in exalted, shown in exalted. */
const ex = (...prices: number[]): Listing[] => prices.map((p) => ({ amount: p, currency: 'exalted', exalted: p }));

describe('value estimate', () => {
  it('expects the middle of the 3 cheapest, so one bargain does not set the price', () => {
    const e = estimateValue(ex(2, 9, 10, 10, 11, 14, 15, 20, 22, 30), 42, RATES)!;
    expect(e.expected).toEqual({ amount: 9, currency: 'exalted' });
    expect(e.low).toEqual({ amount: 2, currency: 'exalted' });
    // The 80th percentile of the 10 fetched: the 8th cheapest.
    expect(e.high).toEqual({ amount: 20, currency: 'exalted' });
  });

  it('is reliable when many match and the cheapest agree', () => {
    const e = estimateValue(ex(10, 10, 11, 12, 13, 15, 18), 42, RATES)!;
    expect(e.reliability).toBe('high');
    expect(e.why).toBe('42 listed; the 5 cheapest are within 1.3× of each other.');
  });

  it('is less sure when the cheapest are spread out or few match', () => {
    expect(estimateValue(ex(10, 12, 15, 18, 22), 30, RATES)!.reliability).toBe('medium');
    const wide = estimateValue(ex(10, 20, 30, 40, 50), 30, RATES)!;
    expect(wide.reliability).toBe('low');
    expect(wide.why).toBe('30 listed, but prices are far apart: the 5th cheapest asks 5× the cheapest.');
    const few = estimateValue(ex(10, 11), 2, RATES)!;
    expect(few.reliability).toBe('low');
    expect(few.why).toBe("Only 2 listed, so there's little to go on.");
  });

  it('scores reliability out of 100, in five steps', () => {
    // Many listed and the cheapest few within a few percent of each other.
    expect(reliabilityScore(1374, 1.06)).toBeGreaterThanOrEqual(90);
    expect(reliabilityLevel(reliabilityScore(1374, 1.06))).toBe('Very High');
    expect(estimateValue(ex(10, 10, 11, 12, 13, 15, 18), 42, RATES)!.score).toBe(89);
    // Far apart: the count alone keeps it from the bottom.
    expect(reliabilityLevel(reliabilityScore(30, 5))).toBe('Low');
    // One listing says nothing, however it is priced.
    expect(estimateValue(ex(144), 1, RATES)!.score).toBe(0);
    expect(reliabilityLevel(0)).toBe('Very Low');
    // More listings never lower it, and nor does a closer cheapest few.
    expect(reliabilityScore(40, 1.5)).toBeGreaterThanOrEqual(reliabilityScore(10, 1.5));
    expect(reliabilityScore(10, 1.2)).toBeGreaterThan(reliabilityScore(10, 2));
    expect([90, 70, 50, 30, 29].map(reliabilityLevel)).toEqual(['Very High', 'High', 'Moderate', 'Low', 'Very Low']);
  });

  it('has no expected sale price with fewer than 3 listed, only the cheapest', () => {
    const one = estimateValue(ex(144), 1, RATES)!;
    expect(one.expected).toBeUndefined();
    expect(one.low).toEqual({ amount: 1.44, currency: 'divine' });
    expect(estimateValue(ex(10, 11), 2, RATES)!.expected).toBeUndefined();
    expect(estimateValue(ex(10, 11, 40), 3, RATES)!.expected).toEqual({ amount: 11, currency: 'exalted' });
  });

  it('shows big values in divine and small ones in alchemy', () => {
    expect(estimateValue(ex(250, 260, 300), 3, RATES)!.expected).toEqual({ amount: 2.6, currency: 'divine' });
    expect(estimateValue(ex(0.5, 0.5, 0.6), 3, RATES)!.expected).toEqual({ amount: 1, currency: 'alch' });
  });

  it('falls back to the most common currency without rates', () => {
    const listings: Listing[] = [
      { amount: 3, currency: 'chaos' },
      { amount: 1, currency: 'divine' },
      { amount: 5, currency: 'chaos' },
      { amount: 4, currency: 'chaos' },
    ];
    const e = estimateValue(listings, 4, null)!;
    expect(e.expected).toEqual({ amount: 4, currency: 'chaos' });
    expect(e.low).toEqual({ amount: 3, currency: 'chaos' });
  });

  it('has nothing to say without priced listings', () => {
    expect(estimateValue([], 0, RATES)).toBeNull();
  });
});
