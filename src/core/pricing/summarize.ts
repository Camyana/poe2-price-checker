import type { Listing, PriceSummary } from './types';

/**
 * Summarises listings in the currency most of them use. Listings in other
 * currencies are still shown, just not counted.
 */
export function summarize(listings: Listing[]): PriceSummary | null {
  if (listings.length === 0) return null;
  const counts = new Map<string, number>();
  for (const l of listings) counts.set(l.currency, (counts.get(l.currency) ?? 0) + 1);
  const currency = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  const amounts = listings
    .filter((l) => l.currency === currency)
    .map((l) => l.amount)
    .sort((a, b) => a - b);
  return {
    currency,
    min: amounts[0]!,
    median: median(amounts),
    count: amounts.length,
  };
}

/** A bulk offer's price per item, and whether it was listed one-for-one. */
export interface BulkPrice {
  amount: number;
  /** "1 Exalted Orb for 1 Divine Orb": the exchange's default ratio, often left unchanged. */
  evenTrade?: boolean;
}

/** One-for-one offers this many times off the going rate are placeholders. */
const EVEN_TRADE_FACTOR = 3;
/** Any offer this many times off the going rate is a troll or a typo (1 Divine Orb for 5555 ex). */
const OUTLIER_FACTOR = 10;

const within = (amount: number, rate: number, factor: number) => amount >= rate / factor && amount <= rate * factor;

/**
 * The offers that look real. Bulk markets are full of placeholders: offers
 * left at the default one-for-one ratio, and trolls. The going rate is
 * `known` when given, else the median of the offers that set their own ratio
 * (or of all of them, if none did). One-for-one offers far from it, and
 * anything wildly off it, are left out.
 */
export function realOffers<T extends BulkPrice>(prices: T[], known?: number): T[] {
  const priced = prices.filter((p) => !p.evenTrade);
  const basis = (priced.length ? priced : prices).map((p) => p.amount).sort((a, b) => a - b);
  if (basis.length === 0) return [];
  const rate = known ?? rawMedian(basis);
  const judgeEven = priced.length > 0 || known !== undefined;
  return prices.filter((p) =>
    p.evenTrade && judgeEven ? within(p.amount, rate, EVEN_TRADE_FACTOR) : within(p.amount, rate, OUTLIER_FACTOR),
  );
}

/** Summary of bulk exchange prices in one currency, placeholders left out. */
export function summarizeBulk(prices: BulkPrice[], currency: string, known?: number): PriceSummary | null {
  return bulkSummary(realOffers(prices, known).map((p) => p.amount), currency);
}

/** Summary of bulk prices already cleared of placeholders. */
export function bulkSummary(amounts: number[], currency: string): PriceSummary | null {
  if (amounts.length === 0) return null;
  const sorted = [...amounts].sort((a, b) => a - b);
  // Not rounded to 3 decimals like median(): bulk prices can be 0.0025 div.
  return { currency, min: sorted[0]!, median: Math.round(rawMedian(sorted) * 1e6) / 1e6, count: sorted.length };
}

export function median(sorted: number[]): number {
  return Math.round(rawMedian(sorted) * 1000) / 1000;
}

function rawMedian(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
