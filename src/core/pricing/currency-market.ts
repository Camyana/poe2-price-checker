/**
 * Prices from the in-game Currency Exchange (Alva's market), as poe.ninja
 * publishes them. GGG's own Currency Exchange API only gives hourly history
 * by internal item path; poe.ninja turns that into a price per trade id.
 *
 * See https://poe.ninja/docs/api. Their data refreshes about hourly, so
 * each answer is kept for a while and refreshed with a conditional request.
 * The hour-by-hour chart comes from GGG's history instead (exchange-history.ts),
 * since poe.ninja only keeps one point a day.
 */
import type { UniquePrice } from '../filter/unlisted-uniques';
import type { ExchangeHistory } from './exchange-history';
import type { HistoryRange, PriceHistory } from './types';

/** A Currency Exchange price for one item. */
export interface MarketPrice {
  /** Price of one item in `primary`. */
  value: number;
  /** The currency prices are quoted in (divine). */
  primary: string;
  /** How many of each currency one `primary` buys, e.g. { exalted: 65.37 }. */
  rates: Record<string, number>;
  /** Value traded recently, in `primary`. */
  volume?: number;
  /** Price change over the last week, in percent. */
  change?: number;
}

/** What to chart: a trade static id, its name and group, and the currency to show. */
export interface HistoryQuery {
  id: string;
  name: string;
  group?: string;
  range: HistoryRange;
  currency: string;
}

/** Somewhere to look up Currency Exchange prices. */
export interface MarketSource {
  /** Shown to the user as where the price came from. */
  readonly name: string;
  /**
   * The price of a trade static id (e.g. "chaos") in a league. `group` is
   * its trade static group (e.g. "Currency"), which says where to look.
   * Resolves undefined when the item has no price; rejects when the source
   * can't be reached.
   */
  price(league: string, id: string, group?: string): Promise<MarketPrice | undefined>;
  /** Currency rates against the primary currency, e.g. { exalted: 65.37 } per divine. */
  rates(league: string): Promise<MarketRates>;
  /**
   * Like rates(), but for every currency on the exchange (alchemy, regal,
   * annulment...), for converting trade listings priced in them.
   */
  currencyRates?(league: string): Promise<MarketRates>;
  /** Price history, oldest first. Undefined when there is none. */
  history(league: string, query: HistoryQuery): Promise<PriceHistory | undefined>;
  /**
   * An item on the Currency Exchange by its name, for items the trade site
   * has no bulk id for (lineage support gems, some pinnacle keys and idols).
   * `group` is where to look it up again. Undefined when it isn't traded there.
   */
  itemByName?(league: string, name: string): Promise<{ id: string; group: string } | undefined>;
  /**
   * Every item on the Currency Exchange with its price, art and volume, for
   * pages that show many items at once (the money making guides).
   */
  catalog?(league: string): Promise<MarketCatalog>;
  /**
   * Every unique's price (uncorrupted copies), for the loot filter
   * designer's tiers. Rejects when no list could be fetched.
   */
  uniquePrices?(league: string): Promise<UniquePrice[]>;
}

/** One Currency Exchange item, as catalog() lists it. */
export interface CatalogEntry {
  /** Trade static id where there is one (poe.ninja uses the same ids). */
  id: string;
  name: string;
  /** poe.ninja overview type, e.g. "Breach". */
  type: string;
  /** Art URL. */
  image?: string;
  /** Price of one, in the catalog's primary currency (divine). */
  value: number;
  /** Value traded recently, in the primary currency. */
  volume?: number;
  /** Price change over the last week, in percent. */
  change?: number;
  /** The last 7 days as percent change from the first day, oldest first (null: no trades). */
  trend?: (number | null)[];
  /** The currency it trades against most, and how many of the item one of it buys. */
  pair?: { currency: string; rate: number };
}

export interface MarketCatalog extends MarketRates {
  items: CatalogEntry[];
}

export interface MarketRates {
  primary: string;
  rates: Record<string, number>;
}

/** `amount` of `from` in `to`, through rates against a primary currency. */
export function convert(amount: number, from: string, to: string, market: MarketRates): number | undefined {
  const perPrimary = (c: string) => (c === market.primary ? 1 : market.rates[c]);
  const a = perPrimary(from);
  const b = perPrimary(to);
  return a && b ? (amount / a) * b : undefined;
}

/** Exchange items that are price units themselves, by the rate keys poe.ninja uses. */
const UNIT_ITEMS: Readonly<Record<string, string>> = { 'Exalted Orb': 'exalted', 'Divine Orb': 'divine', 'Chaos Orb': 'chaos' };

/**
 * What one exchange item is worth in `to`. A price unit is worth exactly
 * its rate: poe.ninja quotes an Exalted Orb's own market price in divines
 * (0.003344 div), and that times the exalted rate can come out at 0.996 ex,
 * which would put it under a "1 ex" tier.
 */
export function catalogValue(entry: { name: string; value: number }, to: string, market: MarketRates): number | undefined {
  const unit = UNIT_ITEMS[entry.name];
  if (unit === to) return 1;
  const exact = unit ? convert(1, unit, to, market) : undefined;
  return exact ?? convert(entry.value, market.primary, to, market);
}

/** Every Currency Exchange category poe.ninja has (overview types). */
export const NINJA_TYPES = [
  'Currency',
  'Fragments',
  'Abyss',
  'UncutGems',
  'LineageSupportGems',
  'Essences',
  'SoulCores',
  'Idols',
  'Runes',
  'Ritual',
  'Expedition',
  'Delirium',
  'Breach',
  'Verisium',
  'Forgemarks',
];

/**
 * poe.ninja overview types to look in first, by trade static group. Items
 * not found there are looked for in every other type, since poe.ninja files
 * some elsewhere (Expedition sagas under Ritual, the Simulacrum under
 * Fragments). An empty list means the group is never on the exchange.
 */
const TYPES_BY_GROUP: Record<string, string[]> = {
  Currency: ['Currency'],
  Vaal: ['Currency', 'SoulCores'],
  Fragments: ['Fragments'],
  Ritual: ['Ritual', 'Idols', 'Fragments'],
  Expedition: ['Expedition', 'Idols'],
  Waystones: [],
};

/** How long an answer is used before asking poe.ninja again. */
export const OVERVIEW_TTL_MS = 15 * 60 * 1000;
/** After a failed fetch, wait this long before trying again. */
const RETRY_MS = 60 * 1000;

interface Overview {
  core: { primary: string; rates: Record<string, number>; items?: { id: string; name?: string; image?: string }[] };
  lines: {
    id: string;
    primaryValue: number;
    volumePrimaryValue?: number;
    sparkline?: { totalChange?: number; data?: (number | null)[] };
    /** The currency it trades against most, e.g. "chaos", and how many of the item one of that buys. */
    maxVolumeCurrency?: string;
    maxVolumeRate?: number;
  }[];
  items?: { id: string; name?: string; detailsId?: string; image?: string }[];
}

/** poe.ninja's unique item lists (an item overview, not the exchange's). */
const UNIQUE_TYPES = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueTablets'];

interface ItemOverview {
  lines: { name?: string; baseType?: string; icon?: string; primaryValue?: number; listingCount?: number; corrupted?: boolean }[];
}

/** One item's daily history against each currency it trades for. */
interface Details {
  pairs: {
    id: string;
    rate?: number;
    volumePrimaryValue?: number;
    history?: { timestamp: string; rate: number; volumePrimaryValue?: number }[];
  }[];
}

interface Entry {
  at: number;
  etag?: string;
  data?: unknown;
  pending?: Promise<unknown>;
}

export interface NinjaOptions {
  userAgent: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  /** Source of the 24 hour chart. Without it, only 7 days are offered. */
  hourly?: ExchangeHistory;
}

export class PoeNinjaMarket implements MarketSource {
  readonly name = 'poe.ninja';
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, Entry>();

  constructor(private readonly options: NinjaOptions) {
    this.baseUrl = options.baseUrl ?? 'https://poe.ninja';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async price(league: string, id: string, group?: string): Promise<MarketPrice | undefined> {
    const found = await this.find(league, id, group);
    if (!found) return undefined;
    const { overview, line } = found;
    if (line && !(line.primaryValue > 0)) return undefined;
    const core = overview.core;
    const price: MarketPrice = { value: line?.primaryValue ?? 1, primary: core.primary, rates: core.rates };
    if (line?.volumePrimaryValue) price.volume = line.volumePrimaryValue;
    if (line?.sparkline?.totalChange !== undefined) price.change = line.sparkline.totalChange;
    return price;
  }

  async rates(league: string): Promise<MarketRates> {
    const { core } = await this.overview(league, 'Currency');
    return { primary: core.primary, rates: core.rates };
  }

  async currencyRates(league: string): Promise<MarketRates> {
    const { core, lines } = await this.overview(league, 'Currency');
    const rates: Record<string, number> = {};
    for (const line of lines) {
      if (line.id !== core.primary && line.primaryValue > 0) rates[line.id] = 1 / line.primaryValue;
    }
    // The core rates (exalted, chaos) are the ones the rest of the app uses.
    return { primary: core.primary, rates: { ...rates, ...core.rates } };
  }

  async history(league: string, query: HistoryQuery): Promise<PriceHistory | undefined> {
    const market = await this.rates(league);
    if (query.range === '24h') return this.hourly(league, query, market);
    return this.daily(league, query, market);
  }

  /** One point a day, from poe.ninja (it keeps a week). */
  private async daily(league: string, query: HistoryQuery, market: MarketRates): Promise<PriceHistory | undefined> {
    const found = await this.find(league, query.id, query.group);
    const detailsId = found?.overview.items?.find((i) => i.id === query.id)?.detailsId;
    if (!found || !detailsId) return undefined;
    const params = new URLSearchParams({ league, type: found.type, id: detailsId });
    const details = await this.cached<Details>(
      `details|${params}`,
      `/poe2/api/economy/exchange/current/details?${params}`,
      (d) => Array.isArray((d as Details)?.pairs),
    );

    // Each pair is the item's price in that currency. Prefer the one shown;
    // else the busiest, converted at today's rates.
    const pairs = details.pairs.filter((p) => p.history?.length && convert(1, p.id, query.currency, market) !== undefined);
    const best =
      pairs.find((p) => p.id === query.currency) ??
      [...pairs].sort((a, b) => (b.volumePrimaryValue ?? 0) - (a.volumePrimaryValue ?? 0))[0];
    if (!best) return undefined;
    const volumes = new Map<string, number>();
    for (const p of details.pairs) {
      for (const h of p.history ?? []) volumes.set(h.timestamp, (volumes.get(h.timestamp) ?? 0) + (h.volumePrimaryValue ?? 0));
    }
    const points = best
      .history!.map((h) => ({
        at: h.timestamp,
        price: h.rate > 0 ? round(convert(h.rate, best.id, query.currency, market)!) : null,
        volume: round(volumes.get(h.timestamp) ?? 0),
      }))
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(-7);
    return { range: '7d', currency: query.currency, volumeCurrency: market.primary, points, source: this.name };
  }

  /** One point an hour, from GGG's Currency Exchange history. */
  private async hourly(league: string, query: HistoryQuery, market: MarketRates): Promise<PriceHistory | undefined> {
    const hours = await this.options.hourly?.hourly(league, query.name);
    if (!hours) return undefined;
    const exPerDiv = (h: { exaltedPerDivine?: number }) => h.exaltedPerDivine ?? convert(1, 'divine', 'exalted', market);
    // Exalted per one of the shown currency, that hour.
    const per = (h: { exaltedPerDivine?: number }) =>
      query.currency === 'exalted' ? 1 : query.currency === 'divine' ? exPerDiv(h) : convert(1, query.currency, 'exalted', market);
    const points = hours.map((h) => {
      const rate = per(h);
      const toDivine = exPerDiv(h);
      return {
        at: h.at,
        price: h.exalted !== null && rate ? round(h.exalted / rate) : null,
        volume: toDivine ? round(h.volumeExalted / toDivine) : 0,
      };
    });
    return { range: '24h', currency: query.currency, volumeCurrency: 'divine', points, source: 'pathofexile.com' };
  }

  async itemByName(league: string, name: string): Promise<{ id: string; group: string } | undefined> {
    const wanted = name.toLowerCase();
    const overviews = await this.everyOverview(league);
    for (const [type, overview] of overviews) {
      const item = overview?.items?.find((i) => i.name?.toLowerCase() === wanted);
      if (item && overview!.lines.some((l) => l.id === item.id)) return { id: item.id, group: type };
    }
    if (overviews.every(([, o]) => !o)) throw new Error(`Couldn't reach ${this.name}`);
    return undefined;
  }

  async catalog(league: string): Promise<MarketCatalog> {
    const overviews = await this.everyOverview(league);
    let core: Overview['core'] | undefined;
    const items: CatalogEntry[] = [];
    const seen = new Set<string>();
    for (const [type, overview] of overviews) {
      if (!overview) continue;
      core ??= overview.core;
      const info = new Map((overview.items ?? []).map((i) => [i.id, i]));
      for (const line of overview.lines) {
        if (seen.has(line.id) || !(line.primaryValue > 0)) continue;
        seen.add(line.id);
        const item = info.get(line.id);
        const entry: CatalogEntry = { id: line.id, name: item?.name ?? line.id, type, value: line.primaryValue };
        if (item?.image) entry.image = item.image;
        if (line.volumePrimaryValue) entry.volume = line.volumePrimaryValue;
        if (line.sparkline?.totalChange !== undefined) entry.change = line.sparkline.totalChange;
        const trend = line.sparkline?.data;
        if (Array.isArray(trend) && trend.length > 1) entry.trend = trend.map((p) => (typeof p === 'number' ? p : null));
        if (line.maxVolumeCurrency && (line.maxVolumeRate ?? 0) > 0) entry.pair = { currency: line.maxVolumeCurrency, rate: line.maxVolumeRate! };
        items.push(entry);
      }
    }
    if (!core) throw new Error(`Couldn't reach ${this.name}`);
    // The primary currency has no line of its own in some overviews.
    if (!seen.has(core.primary)) {
      const item = core.items?.find((i) => i.id === core!.primary);
      items.push({ id: core.primary, name: item?.name ?? core.primary, type: 'Currency', value: 1, image: item?.image });
    }
    return { primary: core.primary, rates: core.rates, items };
  }

  async uniquePrices(league: string): Promise<UniquePrice[]> {
    const lists = await Promise.all(UNIQUE_TYPES.map((type) => this.itemOverview(league, type).catch(() => undefined)));
    if (lists.every((l) => !l)) throw new Error(`Couldn't reach ${this.name}`);
    const prices: UniquePrice[] = [];
    for (const line of lists.flatMap((l) => l?.lines ?? [])) {
      if (line.corrupted || !line.name || !line.baseType || !((line.primaryValue ?? 0) > 0)) continue;
      const price: UniquePrice = { base: line.baseType, name: line.name, value: line.primaryValue!, listings: line.listingCount ?? 0 };
      if (line.icon) price.icon = line.icon;
      prices.push(price);
    }
    return prices;
  }

  /** The overview (and its type) that has the item, if any. */
  private async find(league: string, id: string, group?: string) {
    const first = group ? (TYPES_BY_GROUP[group] ?? [group]) : ['Currency'];
    if (first.length === 0) return undefined;
    // A failure here rejects: it's where the item should be.
    for (const type of first) {
      const found = inOverview(type, await this.overview(league, type), id);
      if (found) return found;
    }
    for (const [type, overview] of await this.everyOverview(league, first)) {
      const found = overview && inOverview(type, overview, id);
      if (found) return found;
    }
    return undefined;
  }

  /** Every type's overview (in parallel), undefined for any that failed. */
  private everyOverview(league: string, skip: string[] = []): Promise<[string, Overview | undefined][]> {
    const types = NINJA_TYPES.filter((t) => !skip.includes(t));
    return Promise.all(types.map(async (t) => [t, await this.overview(league, t).catch(() => undefined)] as [string, Overview | undefined]));
  }

  private overview(league: string, type: string): Promise<Overview> {
    const params = new URLSearchParams({ league, type });
    return this.cached<Overview>(
      `overview|${params}`,
      `/poe2/api/economy/exchange/current/overview?${params}`,
      (d) => !!(d as Overview)?.core && Array.isArray((d as Overview).lines),
    );
  }

  private itemOverview(league: string, type: string): Promise<ItemOverview> {
    const params = new URLSearchParams({ league, type });
    return this.cached<ItemOverview>(
      `items|${params}`,
      `/poe2/api/economy/stash/current/item/overview?${params}`,
      (d) => Array.isArray((d as ItemOverview)?.lines),
    );
  }

  /** A poe.ninja answer, reused for a while; the last good one if it goes down. */
  private cached<T>(key: string, path: string, valid: (data: unknown) => boolean): Promise<T> {
    let entry = this.cache.get(key);
    if (!entry) this.cache.set(key, (entry = { at: 0 }));
    if (entry.pending) return entry.pending as Promise<T>;
    const age = this.now() - entry.at;
    if (entry.data && age < OVERVIEW_TTL_MS) return Promise.resolve(entry.data as T);
    if (!entry.data && entry.at && age < RETRY_MS) return Promise.reject(new Error(`${this.name} is unavailable`));

    const current = entry;
    current.pending = this.fetchJson(path, current.etag, valid)
      .then((fresh) => {
        if (fresh) {
          current.data = fresh.data;
          current.etag = fresh.etag;
        }
        current.at = this.now();
        if (!current.data) throw new Error(`${this.name} sent no data`);
        return current.data;
      })
      .catch((err) => {
        // Keep the last good answer, and try again a little later.
        current.at = this.now() - (current.data ? OVERVIEW_TTL_MS - RETRY_MS : 0);
        if (current.data) return current.data;
        throw err;
      })
      .finally(() => {
        current.pending = undefined;
      });
    return current.pending as Promise<T>;
  }

  /** Undefined when the copy we have is still current (304). */
  private async fetchJson(path: string, etag: string | undefined, valid: (data: unknown) => boolean) {
    const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': this.options.userAgent };
    if (etag) headers['If-None-Match'] = etag;
    const response = await this.fetchImpl(this.baseUrl + path, {
      headers,
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
    });
    if (response.status === 304 && etag) return undefined;
    if (!response.ok) throw new Error(`${this.name} answered ${response.status}`);
    const data: unknown = await response.json();
    if (!valid(data)) throw new Error(`${this.name} sent an unexpected answer`);
    return { data, etag: response.headers.get('etag') ?? undefined };
  }
}

/** The item's line in an overview. The primary currency (divine) has no line of its own in some. */
function inOverview(type: string, overview: Overview, id: string) {
  const line = overview.lines.find((l) => l.id === id);
  return line || id === overview.core.primary ? { type, overview, line } : undefined;
}

function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}
