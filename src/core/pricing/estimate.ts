/**
 * A value estimate for a trade search, read off the listings it found.
 *
 * The overlay's "Estimated Value" card. It isn't a sales model: it is what
 * the cheapest matching listings say the item goes for, with a range and a
 * rating of how far to trust it. With instant buyout listings these are real
 * asks someone can take right now.
 *
 * - Cheapest: the cheapest listing. Items sell at the bottom of the market,
 *   so this is the price to beat.
 * - Expected sale price: the middle of the 3 cheapest, so a single bargain or
 *   typo at the bottom doesn't set it. Each seller counts once, at their
 *   cheapest (cheapestPerSeller), so one seller's copies can't set it either. With fewer than 3 listed there is
 *   nothing to read it from, and there is none: one listing at a hopeful
 *   price isn't a price (a Blood Veil, 2026-12-14: the only other listing
 *   asked 24 chaos and the old estimate said it was worth that).
 *   It used to be the middle of the cheapest 5, which read too generous.
 * - Range: the cheapest listing up to the 80th percentile of those fetched.
 * - Reliability: a score from 0 to 100, shown in five steps from Very Low to
 *   Very High. High when plenty match and the cheapest few agree, low when
 *   only a couple match or their prices are far apart.
 */
import { displayPrice } from './normalize';
import type { MarketRates } from './currency-market';
import type { Listing, Price } from './types';

/** The reliability score in three steps, for the sales tracker's dots. */
export type Reliability = 'high' | 'medium' | 'low';

/** The reliability score in five steps, for the price overlay. */
export type ReliabilityLevel = 'Very High' | 'High' | 'Moderate' | 'Low' | 'Very Low';

export interface ValueEstimate {
  /** Expected sale price; missing when fewer than EXPECTED_FROM are listed. */
  expected?: Price;
  /** The cheapest listing. */
  low: Price;
  /** The 80th percentile of the listings fetched. */
  high: Price;
  /** How far to trust it, 0 to 100 (reliabilityScore). */
  score: number;
  reliability: Reliability;
  /** Why the reliability is what it is, for the overlay tooltip. */
  why: string;
}

/** How many of the cheapest listings the reliability looks at. */
export const CHEAPEST_FEW = 5;

/** How many of the cheapest listings the expected sale price is the middle of; fewer listed, no price. */
export const EXPECTED_FROM = 3;

/** The expected sale price from asks sorted cheapest first, or undefined when too few. */
export function expectedOf(sorted: number[]): number | undefined {
  if (sorted.length < EXPECTED_FROM) return undefined;
  return middle(sorted.slice(0, EXPECTED_FROM));
}

/** From this many matching listings on, the count no longer lowers the reliability score. */
const PLENTY = 20;
/** When the 5th cheapest asks this many times the cheapest, the cheapest few don't agree at all. */
const FAR_APART = 4;
/** Fewer listed than this reads as "only a few" in the reliability's explanation. */
const FEW_LISTED = 4;

/**
 * How far to trust an estimate, 0 to 100. How many match sets the ceiling
 * (one listing scores 0, PLENTY or more can reach 100) and how closely the
 * cheapest few agree fills it: when they are far apart the score keeps 40% of
 * that ceiling, because many listings still say something.
 */
export function reliabilityScore(listed: number, spread: number): number {
  const depth = listed <= 1 ? 0 : Math.min(1, Math.log(listed) / Math.log(PLENTY));
  const agree = Math.min(1, Math.max(0, 1 - Math.log(Math.max(1, spread)) / Math.log(FAR_APART)));
  return Math.round(100 * depth * (0.4 + 0.6 * agree));
}

export function reliabilityLevel(score: number): ReliabilityLevel {
  return score >= 90 ? 'Very High' : score >= 70 ? 'High' : score >= 50 ? 'Moderate' : score >= 30 ? 'Low' : 'Very Low';
}

function reliabilityOf(score: number): Reliability {
  return score >= 70 ? 'high' : score >= 50 ? 'medium' : 'low';
}

export function estimateValue(listings: Listing[], total: number, rates?: MarketRates | null): ValueEstimate | null {
  const worth = worths(cheapestPerSeller(listings), rates);
  if (!worth) return null;
  const { values, show } = worth;
  const n = values.length;
  const few = values.slice(0, Math.min(n, CHEAPEST_FEW));
  const expected = expectedOf(values);
  const low = values[0]!;
  const high = values[Math.round((n - 1) * 0.8)]!;

  const listed = Math.max(total, n);
  const spread = few[few.length - 1]! / low;
  const score = reliabilityScore(listed, spread);
  const estimate: ValueEstimate = {
    low: show(low),
    high: show(high),
    score,
    reliability: reliabilityOf(score),
    why: explain(listed, few.length, spread),
  };
  if (expected !== undefined) estimate.expected = show(expected);
  return estimate;
}

/**
 * Each seller's cheapest listing: one seller with several copies is one ask,
 * so they can't set the expected price or the range on their own (Exiled
 * Exchange 2 collapses listings by account the same way). Listings without
 * an account are kept as they are.
 */
export function cheapestPerSeller(listings: Listing[]): Listing[] {
  const kept = new Map<string, Listing>();
  const out: Listing[] = [];
  const worth = (l: Listing) => l.exalted ?? l.amount;
  for (const l of listings) {
    const account = l.account?.trim().toLowerCase();
    if (!account) {
      out.push(l);
      continue;
    }
    const seen = kept.get(account);
    if (!seen) {
      kept.set(account, l);
      out.push(l);
    } else if (worth(l) < worth(seen)) {
      out[out.indexOf(seen)] = l;
      kept.set(account, l);
    }
  }
  return out;
}

/**
 * Each listing's worth, cheapest first, and how to show a worth: in exalted
 * (shown as divine, exalted or alchemy) when there are rates, else in the
 * currency most listings use.
 */
function worths(listings: Listing[], rates?: MarketRates | null): { values: number[]; show: (v: number) => Price } | null {
  const inExalted = listings.map((l) => l.exalted).filter((v): v is number => v !== undefined && v > 0);
  if (rates && inExalted.length) {
    return { values: inExalted.sort((a, b) => a - b), show: (v) => displayPrice(v, rates) };
  }
  if (listings.length === 0) return null;
  const counts = new Map<string, number>();
  for (const l of listings) counts.set(l.currency, (counts.get(l.currency) ?? 0) + 1);
  const currency = [...counts].sort((a, b) => b[1] - a[1])[0]![0];
  const values = listings
    .filter((l) => l.currency === currency && l.amount > 0)
    .map((l) => l.amount)
    .sort((a, b) => a - b);
  if (!values.length) return null;
  return { values, show: (v) => ({ amount: tidy(v), currency }) };
}

function middle(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function explain(listed: number, few: number, spread: number): string {
  const count = `${listed} listed`;
  if (listed < FEW_LISTED) return `Only ${count}, so there's little to go on.`;
  const times = `${Math.round(spread * 10) / 10}×`;
  if (spread > 2.5) return `${count}, but prices are far apart: the ${ordinal(few)} cheapest asks ${times} the cheapest.`;
  return `${count}; the ${few} cheapest are within ${times} of each other.`;
}

function ordinal(n: number): string {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

/** Two decimals, or two significant figures when tiny. */
function tidy(n: number): number {
  if (n >= 0.1) return Math.round(n * 100) / 100;
  return Number(n.toPrecision(2));
}
