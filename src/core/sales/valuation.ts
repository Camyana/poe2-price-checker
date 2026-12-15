import type { MarketRates } from '../pricing/currency-market';
import { displayPrice, toExalted } from '../pricing/normalize';
import type { Price, PriceResult } from '../pricing/types';
import { VALUATION_VERSION, type Valuation } from './ledger';

/**
 * A price check's result as a valuation. Trade searches give the cheapest
 * other listing and an expected sale price read off the cheapest few (see
 * estimate.ts); bulk items their Currency Exchange price times the stack,
 * as both.
 */
export function valuationFrom(result: PriceResult, stack: number, rates?: MarketRates): Valuation {
  const v: Valuation = { at: Date.now(), v: VALUATION_VERSION, matches: result.total };
  if (result.tradeUrl) v.tradeUrl = result.tradeUrl;
  const inExalted = (p?: Price) => (p && rates ? toExalted(p.amount, p.currency, rates) : p?.currency === 'exalted' ? p.amount : undefined);
  const est = result.estimate;
  if (est) {
    if (est.expected) v.value = est.expected;
    v.low = est.low;
    v.high = est.high;
    v.reliability = est.reliability;
    const asks = result.listings
      .filter((l) => !l.own && l.exalted !== undefined)
      .map((l) => l.exalted!)
      .sort((a, b) => a - b);
    if (asks.length) v.asks = asks.map((a) => Math.round(a * 100) / 100);
    const ex = inExalted(est.expected);
    const lo = inExalted(est.low);
    const hi = inExalted(est.high);
    if (ex !== undefined) v.exalted = ex;
    if (lo !== undefined) v.lowExalted = lo;
    if (hi !== undefined) v.highExalted = hi;
    return v;
  }
  const unit = result.market ? { amount: result.market.amount, currency: result.market.currency } : result.summary ? { amount: result.summary.median, currency: result.summary.currency } : undefined;
  if (unit) {
    v.bulk = true;
    const each = inExalted(unit);
    if (each !== undefined) {
      v.exalted = each * stack;
      v.value = rates ? displayPrice(v.exalted, rates) : { amount: v.exalted, currency: 'exalted' };
    } else v.value = { amount: unit.amount * stack, currency: unit.currency };
    v.reliability = result.market ? 'high' : 'medium';
    if (result.market) v.matches = Math.max(v.matches, 1);
    // The exchange price is both what it sells for and the price to beat.
    v.low = v.value;
    if (v.exalted !== undefined) v.lowExalted = v.exalted;
  }
  return v;
}
