/**
 * Hour-by-hour Currency Exchange prices, from GGG's public Currency Exchange
 * API: https://www.pathofexile.com/developer/docs/reference (Currency
 * Exchange). Each hour is one digest of every market that traded in it,
 * across all leagues, and never changes once published. There is no data for
 * the hour in progress.
 *
 * A digest is large (about 2 MB), so each one is boiled down to what a chart
 * needs as soon as it arrives: per league, how much exalted value each item
 * traded for, and how many of it.
 */
import EXCHANGE_ITEMS from './exchange-items.json';

const HOUR_MS = 60 * 60 * 1000;
const EXALTED = 'Metadata/Items/Currency/CurrencyAddModToRare';
const DIVINE = 'Metadata/Items/Currency/CurrencyModValues';
const CHAOS = 'Metadata/Items/Currency/CurrencyRerollRare';
/** Digests fetched at once. */
const CONCURRENCY = 6;
/** How long an hour that isn't published yet is left before asking again. */
const PENDING_RETRY_MS = 5 * 60 * 1000;
/** Hours kept in memory. */
const MAX_HOURS = 30;

/** One hour of one item's trading. */
export interface HourPoint {
  /** Start of the hour, ISO 8601. */
  at: string;
  /** Average price in exalted, or null when it didn't trade. */
  exalted: number | null;
  /** Exalted per divine that hour, when divine traded. */
  exaltedPerDivine?: number;
  /** Exalted value traded. */
  volumeExalted: number;
}

interface Digest {
  next_change_id: number;
  markets: {
    league: string;
    market_pair: string[];
    volume_traded: Record<string, number>;
  }[];
}

/** Per league: item path -> [exalted value traded, items traded]; and the divine rate. */
interface Hour {
  leagues: Map<string, { items: Map<string, [number, number]>; exaltedPerDivine?: number }>;
}

export interface ExchangeHistoryOptions {
  userAgent: string;
  baseUrl?: string;
  realm?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
}

export class ExchangeHistory {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly hours = new Map<number, { at: number; hour: Promise<Hour | null> }>();

  constructor(private readonly options: ExchangeHistoryOptions) {
    this.baseUrl = options.baseUrl ?? 'https://web.poecdn.com';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  /** Item path for a name, as the exchange knows it. */
  static pathsFor(name: string): string[] {
    const hit = (EXCHANGE_ITEMS as Record<string, string | string[]>)[name.toLowerCase()];
    return hit === undefined ? [] : [hit].flat();
  }

  /**
   * The last `count` complete hours of an item's trading in a league, oldest
   * first. Undefined when the exchange doesn't know the item.
   */
  async hourly(league: string, name: string, count = 24): Promise<HourPoint[] | undefined> {
    const paths = ExchangeHistory.pathsFor(name);
    if (paths.length === 0) return undefined;
    const current = Math.floor(this.now() / HOUR_MS) * HOUR_MS;
    const starts = Array.from({ length: count }, (_, i) => current - (count - i) * HOUR_MS);
    const hours = await mapLimit(starts, CONCURRENCY, (start) => this.hour(start));
    this.prune(starts[0]!);
    return starts.map((start, i) => point(start, hours[i] ?? null, league, paths));
  }

  private hour(start: number): Promise<Hour | null> {
    const cached = this.hours.get(start);
    if (cached && !(cached.at && this.now() - cached.at > PENDING_RETRY_MS)) return cached.hour;
    const entry = { at: 0, hour: this.fetchHour(start) };
    // Not published yet: try again in a few minutes. Failed: next time.
    entry.hour.then(
      (h) => (entry.at = h ? 0 : this.now()),
      () => this.hours.delete(start),
    );
    this.hours.set(start, entry);
    return entry.hour;
  }

  private async fetchHour(start: number): Promise<Hour | null> {
    const id = start / 1000;
    const realm = this.options.realm ?? 'poe2';
    const response = await this.fetchImpl(`${this.baseUrl}/api/currency-exchange/${realm}/${id}`, {
      headers: { Accept: 'application/json', 'User-Agent': this.options.userAgent },
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
    });
    if (!response.ok) throw new Error(`Currency Exchange history answered ${response.status}`);
    const digest = (await response.json()) as Digest;
    // The end of the stream: this hour isn't published yet.
    if (digest.next_change_id <= id && (!digest.markets || digest.markets.length === 0)) return null;
    return summarise(digest);
  }

  private prune(oldest: number): void {
    const keep = oldest - (MAX_HOURS - 24) * HOUR_MS;
    for (const start of this.hours.keys()) if (start < keep) this.hours.delete(start);
  }
}

function summarise(digest: Digest): Hour {
  const byLeague = new Map<string, Digest['markets']>();
  for (const m of digest.markets ?? []) {
    let list = byLeague.get(m.league);
    if (!list) byLeague.set(m.league, (list = []));
    list.push(m);
  }
  const leagues: Hour['leagues'] = new Map();
  for (const [league, markets] of byLeague) {
    const rate = (other: string) => {
      const m = markets.find((x) => x.market_pair.includes(EXALTED) && x.market_pair.includes(other));
      const ex = m?.volume_traded[EXALTED] ?? 0;
      const it = m?.volume_traded[other] ?? 0;
      return ex > 0 && it > 0 ? ex / it : undefined;
    };
    const exaltedPerDivine = rate(DIVINE);
    const value: Record<string, number | undefined> = { [EXALTED]: 1, [DIVINE]: exaltedPerDivine, [CHAOS]: rate(CHAOS) };
    const items = new Map<string, [number, number]>();
    const add = (item: string, ex: number, count: number) => {
      const t = items.get(item) ?? [0, 0];
      t[0] += ex;
      t[1] += count;
      items.set(item, t);
    };
    for (const m of markets) {
      const [a, b] = m.market_pair as [string, string];
      for (const [item, counter] of [
        [a, b],
        [b, a],
      ] as const) {
        const worth = value[counter];
        const paid = m.volume_traded[counter] ?? 0;
        const got = m.volume_traded[item] ?? 0;
        if (worth && paid > 0 && got > 0) add(item, paid * worth, got);
      }
    }
    leagues.set(league, { items, exaltedPerDivine });
  }
  return { leagues };
}

function point(start: number, hour: Hour | null, league: string, paths: string[]): HourPoint {
  const at = new Date(start).toISOString();
  const data = hour?.leagues.get(league);
  let ex = 0;
  let count = 0;
  for (const path of paths) {
    const t = data?.items.get(path);
    if (t) {
      ex += t[0];
      count += t[1];
    }
  }
  const p: HourPoint = { at, exalted: count > 0 ? ex / count : null, volumeExalted: ex };
  if (data?.exaltedPerDivine) p.exaltedPerDivine = data.exaltedPerDivine;
  return p;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<(R | undefined)[]> {
  const out: (R | undefined)[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!).catch(() => undefined);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
