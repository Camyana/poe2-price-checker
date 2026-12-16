import type { ParsedItem } from '../item/types';
import { bulkSummary, realOffers, summarize, summarizeBulk } from './summarize';
import { onlineStatus } from './search-provider';
import type { ExchangeResponse } from '../trade/types';
import { convert, type MarketPrice, type MarketRates } from './currency-market';
import { ExchangeHistory } from './exchange-history';
import type {
  ExchangeDraft,
  ExchangeRate,
  HistoryRange,
  Listing,
  MarketQuote,
  PriceHistory,
  PriceProvider,
  PriceResult,
  PriceSummary,
  PricingContext,
} from './types';

/** The dear currency prices switch to once an item is worth at least one of it. */
const DEAR_CURRENCY = 'divine';
/** How long a divine to exalted rate is reused before it is looked up again. */
const RATE_TTL_MS = 10 * 60 * 1000;

/** A bulk offer as the price of one wanted item. */
interface Offer {
  amount: number;
  currency: string;
  stock?: number;
  account?: string;
  indexed?: string;
  online?: boolean;
  /** Listed at the default one-for-one ratio. */
  evenTrade: boolean;
}

/**
 * Prices stackable items (currency, runes, omens, essences...) through the
 * bulk item exchange, which is how they are actually traded.
 *
 * Offers in Exalted and Divine Orbs are fetched together and compared at
 * the current divine rate. Prices show in exalted, or in divine once the
 * item is worth a Divine Orb or more, with the other currency beside them.
 *
 * When a market source is set (poe.ninja) and it has a price for the item,
 * that in-game Currency Exchange price is shown with its recent history, and
 * the trade site isn't searched at all. Otherwise its divine rate is still
 * used for the conversions of player offers.
 */
export class ExchangeProvider implements PriceProvider<ExchangeDraft> {
  readonly id = 'bulk-exchange';
  private rates = new Map<string, { at: number; rate: Promise<number | undefined> }>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Anything traded in bulk. Plenty of it copies as a Normal item rather than
   * Currency (fragments, splinters, pinnacle keys like Cowardly Fate), and
   * lineage support gems as a Gem. Normal waystones are left to the item
   * search, as before.
   */
  async canHandle(item: ParsedItem, ctx: PricingContext): Promise<boolean> {
    if (['Magic', 'Rare', 'Unique'].includes(item.rarity)) return false;
    const index = await ctx.data.static();
    const id = index.idFor(item.baseType);
    if (id !== undefined) return index.groupFor(id) !== 'Waystones';
    return (await this.onMarket(item, ctx)) !== undefined;
  }

  async createDraft(item: ParsedItem, ctx: PricingContext): Promise<ExchangeDraft> {
    const index = await ctx.data.static();
    const id = index.idFor(item.baseType);
    const found = id === undefined ? await this.onMarket(item, ctx) : undefined;
    const want = id ?? found?.id;
    if (want === undefined) throw new Error(`${item.baseType} isn't traded in bulk`);
    const have = currencies(ctx).filter((c) => c !== want);
    const draft: ExchangeDraft = {
      kind: 'exchange',
      provider: this.id,
      league: ctx.league,
      status: ctx.config.trade.listingStatus === 'any' ? 'any' : 'online',
      want,
      wantName: item.baseType,
      have,
      haveName: have.map((c) => index.nameFor(c) ?? c).join(' or '),
    };
    if (found) draft.marketGroup = found.group;
    return draft;
  }

  /**
   * An item the trade site has no bulk id for, but the Currency Exchange
   * lists by name. Only names the game files as exchange items are looked
   * up, so plain equipment never waits on it.
   */
  private async onMarket(item: ParsedItem, ctx: PricingContext) {
    if (!ctx.market?.itemByName || ExchangeHistory.pathsFor(item.baseType).length === 0) return undefined;
    return ctx.market.itemByName(ctx.league, item.baseType).catch(() => undefined);
  }

  private async iconFor(id: string, ctx: PricingContext): Promise<string | undefined> {
    const image = (await ctx.data.static()).imageFor(id);
    return image ? absolute(image, ctx.api.baseUrl) : undefined;
  }

  async run(draft: ExchangeDraft, ctx: PricingContext): Promise<PriceResult> {
    const [cheap, dear] = currencies(ctx);
    // Exalted is priced in divine and divine in exalted; the other currency adds nothing there.
    const fixed = draft.want === cheap ? dear : draft.want === dear ? cheap : undefined;
    const market = await lookUpMarket(ctx, draft.league, draft.want, draft.marketGroup);
    if (ctx.market && market.price && market.rates) {
      const onExchange = await this.exchangeOnly(draft, ctx, market.price, market.rates, fixed);
      if (onExchange) return onExchange;
    }
    // Nothing to search for on the trade site.
    if (draft.marketGroup) return this.noPrice(draft, ctx, market.failed);

    const have = Array.isArray(draft.have) ? draft.have : [draft.have as unknown as string];
    const response = await this.query(ctx, draft.league, draft.status, draft.want, have);
    const offers = offersFrom(response);

    // The rate is what a Divine Orb costs in exalted: from the Currency
    // Exchange when we have it, else from player offers. Pricing a Divine
    // Orb finds it directly; anything else looks it up (cached). The Exalted
    // Orb market isn't used for it: buying exalted with divine is a different
    // price, and its 1:1 placeholder offers would skew it.
    let perDear = market.rates ? convert(1, dear, cheap, market.rates) : undefined;
    if (perDear === undefined && draft.want === dear) {
      perDear = bulkMedian(offers, cheap);
      if (perDear) this.remember(draft.league, draft.status, perDear);
    } else if (perDear === undefined) perDear = await this.rate(ctx, draft.league, draft.status).catch(() => undefined);

    const exchangeValue = market.price && market.rates ? convert(market.price.value, market.price.primary, cheap, market.rates) : undefined;
    const display = fixed ?? (exchangeValue !== undefined && perDear ? (exchangeValue >= perDear ? dear : cheap) : undefined);
    // An Exalted Orb is worth 1 exalted by definition.
    const going = exchangeValue ?? (fixed === dear ? 1 : undefined);
    const priced = price(offers, cheap, dear, perDear, { fixed, display, going });
    const shown = priced.listings.slice(0, Math.max(ctx.config.pricing.listingCount, 1));
    const rate: ExchangeRate | undefined = perDear ? { per: dear, currency: cheap, amount: roundRate(perDear) } : undefined;

    const warnings = offerWarnings(offers.length, priced.skipped);
    if (market.failed) warnings.push(`Couldn't load Currency Exchange prices from ${ctx.market!.name}.`);
    const result: PriceResult = {
      provider: this.id,
      draft,
      league: draft.league,
      total: response.total ?? offers.length,
      listings: shown,
      summary: priced.summary,
      tradeUrl: ctx.api.exchangePageUrl(draft.league, response.id),
      icon: await this.iconFor(draft.want, ctx),
      rate,
      warnings,
    };
    if (ctx.market && !market.failed) {
      const shownIn = priced.summary?.currency ?? display ?? cheap;
      result.market = market.price && market.rates ? quote(ctx.market.name, market.price, market.rates, shownIn, cheap, dear, !!fixed) : null;
    }
    return result;
  }

  /**
   * The Currency Exchange price and its last 7 days, without searching the
   * trade site. Undefined if the price can't be put in exalted or divine.
   */
  private async exchangeOnly(
    draft: ExchangeDraft,
    ctx: PricingContext,
    price: MarketPrice,
    rates: MarketRates,
    fixed: string | undefined,
  ): Promise<PriceResult | undefined> {
    const [cheap, dear] = currencies(ctx);
    const perDear = convert(1, dear, cheap, rates);
    const value = convert(price.value, price.primary, cheap, rates);
    if (perDear === undefined || value === undefined) return undefined;
    const display = fixed ?? (value >= perDear ? dear : cheap);
    const market = quote(ctx.market!.name, price, rates, display, cheap, dear, !!fixed);
    if (!market) return undefined;
    const [history, icon] = await Promise.all([
      this.history(draft, '7d', display, ctx).catch(() => null),
      this.iconFor(draft.want, ctx),
    ]);
    return {
      provider: this.id,
      draft,
      league: draft.league,
      total: 0,
      listings: [],
      summary: null,
      icon,
      rate: { per: dear, currency: cheap, amount: roundRate(perDear) },
      market,
      history,
      warnings: [],
    };
  }

  /** An item only the Currency Exchange trades, when it has no price there. */
  private noPrice(draft: ExchangeDraft, ctx: PricingContext, failed?: boolean): PriceResult {
    return {
      provider: this.id,
      draft,
      league: draft.league,
      total: 0,
      listings: [],
      summary: null,
      market: failed ? undefined : null,
      warnings: failed ? [`Couldn't load Currency Exchange prices from ${ctx.market?.name ?? 'the Currency Exchange'}.`] : [],
    };
  }

  /** Currency Exchange price history, in `currency`. Null when there is none. */
  async history(draft: ExchangeDraft, range: HistoryRange, currency: string, ctx: PricingContext): Promise<PriceHistory | null> {
    if (!ctx.market) return null;
    const group = draft.marketGroup ?? (await ctx.data.static()).groupFor(draft.want);
    const history = await ctx.market.history(draft.league, { id: draft.want, name: draft.wantName, group, range, currency });
    return history ?? null;
  }

  private query(ctx: PricingContext, league: string, status: string, want: string, have: string[]): Promise<ExchangeResponse> {
    return ctx.api.exchange(league, {
      query: { status: { option: status }, have, want: [want] },
      sort: { have: 'asc' },
      engine: 'new',
    });
  }

  /** Exalted per divine, looked up at most every 10 minutes per league. */
  private rate(ctx: PricingContext, league: string, status: string): Promise<number | undefined> {
    const key = `${league}|${status}`;
    const cached = this.rates.get(key);
    if (cached && this.now() - cached.at < RATE_TTL_MS) return cached.rate;
    const [cheap, dear] = currencies(ctx);
    const rate = this.query(ctx, league, status, dear, [cheap]).then((r) => bulkMedian(offersFrom(r), cheap));
    this.rates.set(key, { at: this.now(), rate });
    rate.then(
      (r) => r === undefined && this.rates.delete(key),
      () => this.rates.delete(key),
    );
    return rate;
  }

  private remember(league: string, status: string, perDear: number): void {
    this.rates.set(`${league}|${status}`, { at: this.now(), rate: Promise.resolve(perDear) });
  }
}

/** Currency Exchange price and rates; `failed` when the source couldn't be reached. */
async function lookUpMarket(
  ctx: PricingContext,
  league: string,
  want: string,
  marketGroup?: string,
): Promise<{ price?: MarketPrice; rates?: MarketRates; failed?: boolean }> {
  if (!ctx.market) return {};
  const group = marketGroup ?? (await ctx.data.static()).groupFor(want);
  try {
    const [price, rates] = await Promise.all([ctx.market.price(league, want, group), ctx.market.rates(league)]);
    return { price, rates };
  } catch {
    return { failed: true };
  }
}

/** The Currency Exchange price in the currency the rest of the result uses. */
function quote(
  source: string,
  price: MarketPrice,
  rates: MarketRates,
  currency: string,
  cheap: string,
  dear: string,
  fixed: boolean,
): MarketQuote | null {
  const amount = convert(price.value, price.primary, currency, rates);
  if (amount === undefined) return null;
  const q: MarketQuote = { source, amount: round(amount), currency };
  const other = currency === dear ? cheap : dear;
  const alt = fixed ? undefined : convert(price.value, price.primary, other, rates);
  if (alt !== undefined) q.alt = { amount: round(alt), currency: other };
  // Exalted and divine orbs themselves already show the rate between the two.
  const up = fixed ? undefined : forOne(price, rates, [cheap, dear]);
  if (up) q.forOne = up;
  if (price.volume) q.volume = { amount: round(price.volume), currency: price.primary };
  if (price.change !== undefined) q.change = price.change;
  return q;
}

/**
 * How many of an item trade for one of the first of `steps` (cheapest first)
 * it is worth less than: 31 for 1 divine at 7.23 exalted when a divine is 226.
 * Worked out from the unrounded price, since the shown one can be off by a
 * whole item. Whole numbers from 10 up, one decimal below ("2.5 for 1 ex"),
 * because the exchange takes ratios. Undefined once the item is worth one of
 * the last step.
 */
export function forOne(price: MarketPrice, rates: MarketRates, steps: string[]): { count: number; currency: string } | undefined {
  for (const currency of steps) {
    const value = convert(price.value, price.primary, currency, rates);
    // Without a rate it can't say which step is next.
    if (value === undefined || !(value > 0)) return undefined;
    if (value >= 1) continue;
    const count = 1 / value;
    return { count: count >= 10 ? Math.round(count) : Math.round(count * 10) / 10, currency };
  }
  return undefined;
}

function offerWarnings(offers: number, skipped: number): string[] {
  if (offers === 0) return ['Nobody is selling this for Exalted or Divine Orbs right now.'];
  if (skipped === 0) return [];
  const what = skipped === 1 ? 'offer' : 'offers';
  return [`Left out ${skipped} ${what} priced far from the rest, like 1:1 placeholders.`];
}

/** [cheap, dear]: the configured price currency (exalted) and divine. */
function currencies(ctx: PricingContext): [string, string] {
  const cheap = ctx.config.pricing.exchangeCurrency || 'exalted';
  return [cheap, cheap === DEAR_CURRENCY ? 'exalted' : DEAR_CURRENCY];
}

function offersFrom(response: ExchangeResponse): Offer[] {
  const offers: Offer[] = [];
  for (const entry of Object.values(response.result ?? {})) {
    for (const offer of entry.listing.offers ?? []) {
      if (!offer.item.amount || !offer.exchange.amount) continue;
      // A seller who can't fill even one trade isn't really selling.
      if (offer.item.stock !== undefined && offer.item.stock < offer.item.amount) continue;
      offers.push({
        amount: offer.exchange.amount / offer.item.amount,
        currency: offer.exchange.currency,
        stock: offer.item.stock,
        account: entry.listing.account?.name,
        indexed: entry.listing.indexed,
        online: onlineStatus(entry.listing.account),
        evenTrade: offer.exchange.amount === offer.item.amount,
      });
    }
  }
  return offers;
}

/** Going rate of the offers in one currency, placeholders left out. */
function bulkMedian(offers: Offer[], currency: string): number | undefined {
  return summarizeBulk(offers.filter((o) => o.currency === currency), currency)?.median;
}

/**
 * Puts every offer in one currency: exalted, or divine when the going rate
 * is a Divine Orb or more, and leaves out placeholder offers (see
 * realOffers). Without a divine rate, offers keep their own currency and
 * only the most common one is used.
 */
function price(
  offers: Offer[],
  cheap: string,
  dear: string,
  perDear: number | undefined,
  /** fixed: the currency it must show in; display: the one it should; going: its known price in cheap. */
  { fixed, display: preferred, going }: { fixed?: string; display?: string; going?: number } = {},
): Priced {
  if (!perDear) {
    const main = summarize(offers.map(toListing))?.currency;
    const real = realOffers(offers.filter((o) => o.currency === main));
    return {
      listings: real.map(toListing).sort((a, b) => a.amount - b.amount),
      summary: main ? summarizeBulk(real, main) : null,
      skipped: offers.length - real.length,
    };
  }
  const inCheap = (o: Offer) => (o.currency === dear ? o.amount * perDear : o.currency === cheap ? o.amount : undefined);
  const known = offers
    .filter((o) => inCheap(o) !== undefined)
    .map((o) => ({ ...o, amount: inCheap(o)!, asked: { amount: o.amount, currency: o.currency } }))
    .sort((a, b) => a.amount - b.amount);
  // A known price (the Currency Exchange's) judges placeholders better than
  // the offers themselves, which can be mostly 1:1 placeholders and trolls.
  const real = realOffers(known, going);
  const typical = bulkSummary(real.map((o) => o.amount), cheap)?.median ?? 0;
  const display = fixed ?? preferred ?? (typical >= perDear ? dear : cheap);
  const other = display === dear ? cheap : dear;
  const toDisplay = (amountInCheap: number) => round(display === dear ? amountInCheap / perDear : amountInCheap);

  const listings = real.map((o) => {
    const listing = toListing(o);
    listing.amount = toDisplay(o.amount);
    listing.currency = display;
    if (o.asked.currency !== display) listing.asked = { amount: round(o.asked.amount), currency: o.asked.currency };
    return listing;
  });

  let summary = bulkSummary(
    listings.map((l) => l.amount),
    display,
  );
  if (summary && !fixed) {
    const back = (n: number) => round(display === dear ? n * perDear : n / perDear);
    summary = { ...summary, alt: { currency: other, min: back(summary.min), median: back(summary.median) } };
  }
  return { listings, summary, skipped: offers.length - real.length };
}

interface Priced {
  /** Real offers, cheapest first. */
  listings: Listing[];
  summary: PriceSummary | null;
  /** Placeholder offers left out. */
  skipped: number;
}

function toListing(o: Offer): Listing {
  const listing: Listing = { amount: round(o.amount), currency: o.currency };
  if (o.stock !== undefined) listing.stock = o.stock;
  if (o.account !== undefined) listing.account = o.account;
  if (o.indexed !== undefined) listing.indexed = o.indexed;
  if (o.online !== undefined) listing.online = o.online;
  return listing;
}

function absolute(url: string, base: string): string {
  return /^https?:/.test(url) ? url : base + url;
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Rates read best as whole numbers once they're big (70 ex per div). */
function roundRate(n: number): number {
  return n >= 10 ? Math.round(n) : Math.round(n * 100) / 100;
}
