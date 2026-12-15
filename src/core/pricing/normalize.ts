/**
 * Puts trade listings in the currencies the overlay shows prices in: Exalted Orbs,
 * and Divine Orbs from 1 divine up, converted at the Currency Exchange rate
 * (poe.ninja); a converted listing keeps what the seller asks alongside.
 * Listings in any other currency (chaos, alchemy...) keep the seller's own
 * price first, with its estimated worth beside it ("3 chaos ~18 ex"): a
 * bare "5.37 ex (asks 1 chance)" read as confusing (2026-12-13), and the
 * estimate went beside chaos prices (2026-12-14). The cheapest, median
 * and estimate are all counted by worth, so a cheap chaos listing is the
 * cheapest even among exalted ones.
 *
 * Only trade site (marketplace) listings go through this; Currency Exchange
 * prices and bulk offers keep their own currencies.
 */
import { convert, type MarketRates } from './currency-market';
import { median } from './summarize';
import type { Listing, Price, PriceSummary } from './types';

const BASE = 'exalted';
const DEAR = 'divine';
const SMALL = 'alch';
/** Currencies converted between each other for display. */
const SHOWN = new Set([BASE, DEAR]);

/** An amount of a currency in exalted, or undefined when there's no rate for it. */
export function toExalted(amount: number, currency: string, rates: MarketRates): number | undefined {
  if (currency === BASE) return amount;
  return convert(amount, currency, BASE, rates);
}

/** A value in exalted as divine from 1 divine up, else exalted. */
export function exaltedOrDivine(exalted: number, rates: MarketRates): Price {
  const perDivine = convert(1, DEAR, BASE, rates);
  if (perDivine && exalted >= perDivine) return { amount: tidy(exalted / perDivine), currency: DEAR };
  return { amount: tidy(exalted), currency: BASE };
}

/**
 * How a summary value in exalted is shown: divine at 1 divine or more,
 * alchemy under 1 exalted, exalted otherwise. Without a rate for divine or
 * alchemy, it stays in exalted.
 */
export function displayPrice(exalted: number, rates: MarketRates): Price {
  if (exalted < 1) {
    const alch = convert(exalted, BASE, SMALL, rates);
    if (alch !== undefined) return { amount: tidy(alch), currency: SMALL };
  }
  return exaltedOrDivine(exalted, rates);
}

/**
 * Each listing cheapest first by worth. Exalted and divine asks show in
 * divine from 1 divine up, else exalted; a converted one keeps the seller's
 * own price in `asked`. Other currencies stay as listed. Listings in a
 * currency with no known rate go last.
 */
export function normalizeListings(listings: Listing[], rates: MarketRates): Listing[] {
  const out = listings.map((l): Listing => {
    const exalted = toExalted(l.amount, l.currency, rates);
    if (exalted === undefined) return l;
    if (!SHOWN.has(l.currency)) return { ...l, exalted, worth: exaltedOrDivine(exalted, rates) };
    const shown = exaltedOrDivine(exalted, rates);
    // Already in the right currency: keep the seller's exact number.
    if (shown.currency === l.currency) return { ...l, exalted };
    return { ...l, amount: shown.amount, currency: shown.currency, exalted, asked: { amount: l.amount, currency: l.currency } };
  });
  const worth = (l: Listing) => l.exalted ?? Infinity;
  // Array.prototype.sort is stable: equal prices keep the trade site's order.
  return out.sort((a, b) => worth(a) - worth(b));
}

/**
 * Cheapest and median of listings normalized above, counted by their worth
 * in exalted. An exalted or divine cheapest shows as that listing does; one
 * in another currency by its worth, like the median: in divine, exalted, or
 * alchemy under 1 exalted. Null when no listing has a known worth.
 */
export function summarizeNormalized(listings: Listing[], rates: MarketRates): PriceSummary | null {
  const priced = listings
    .filter((l): l is Listing & { exalted: number } => l.exalted !== undefined)
    .sort((a, b) => a.exalted - b.exalted);
  if (priced.length === 0) return null;
  const cheapest = priced[0]!;
  const mid = median(priced.map((l) => l.exalted));
  const min = SHOWN.has(cheapest.currency) ? { amount: cheapest.amount, currency: cheapest.currency } : displayPrice(cheapest.exalted, rates);
  return {
    currency: BASE,
    min: cheapest.exalted,
    median: mid,
    count: priced.length,
    shown: { min, median: displayPrice(mid, rates) },
  };
}

/** Converted prices to two decimals, or two significant figures when tiny. */
function tidy(n: number): number {
  if (n >= 0.1) return Math.round(n * 100) / 100;
  if (n <= 0) return n;
  return Number(n.toPrecision(2));
}
