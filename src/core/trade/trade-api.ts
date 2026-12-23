import { RateLimiter } from './rate-limiter';
import type {
  ExchangeQuery,
  ExchangeResponse,
  FetchResponse,
  FetchedListing,
  SearchQuery,
  SearchResponse,
  TradeItemGroup,
  TradeLeague,
  TradeStatGroup,
  TradeStaticGroup,
} from './types';

export interface TradeApiOptions {
  /** Sent as User-Agent. GGG asks tools to identify themselves and a contact. */
  userAgent: string;
  /** Optional POESESSID cookie. Some searches need a logged-in session. */
  poesessid?: string;
  realm?: string; // "poe2"
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  limiter?: RateLimiter;
  /** Abort a request that hasn't answered after this long. Default 15s. */
  timeoutMs?: number;
  /** Clock for cache expiry, in ms. Tests pass a fake one. Default Date.now. */
  now?: () => number;
}

/** How long the league list is trusted before it is fetched again. */
export const LEAGUES_TTL_MS = 30 * 60 * 1000;

/** What a failed request was and what the trade site said, for a clear message (see check-error.ts). */
export interface TradeApiErrorInfo {
  /** The rate limit bucket of the request that failed: "search", "fetch", "exchange" or "data". */
  request?: string;
  /** No answer came: it timed out, or the connection failed. Status is 0 then. */
  failure?: 'timeout' | 'network';
  /** The answer wasn't the JSON the site normally sends (an error page, or cut short). */
  unreadable?: boolean;
  /** The site's own error code from the answer body ({ error: { code, message } }). */
  code?: number;
  /** The site's own error message, or the connection error's text. */
  detail?: string;
  /** Seconds the site asked to wait before trying again (Retry-After on a 429). */
  retryAfterSec?: number;
  /** The league a search or exchange asked about. */
  league?: string;
}

export class TradeApiError extends Error {
  override name = 'TradeApiError';
  constructor(
    message: string,
    readonly status: number,
    readonly info: TradeApiErrorInfo = {},
  ) {
    super(message);
  }
}

/** Up to this many result hashes can be fetched in one request. */
export const FETCH_BATCH_SIZE = 10;

/**
 * Set on the RequestInit handed to `fetchImpl`: how long the request waited
 * for rate limit room before it was sent, in ms. A wrapping fetch (the check
 * log) can read it; a plain fetch ignores it.
 */
export const WAITED_MS: unique symbol = Symbol.for('poe2pc.waitedMs');

/** How long a search and its fetched listings can be reused when the same search comes again. */
export const RECENT_MS = 60_000;
/** At most this many recent searches and fetches are kept. */
const RECENT_MAX = 40;

/** Asks a search or fetch to reuse an identical one from the last `reuseMs`. */
export interface ReuseOptions {
  reuseMs?: number;
}

/**
 * Thin, rate-limited client for the trade2 endpoints. It knows nothing about
 * items or pricing: see ../pricing for that.
 */
export class TradeApi {
  readonly realm: string;
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly limiter: RateLimiter;
  private readonly cache = new Map<string, Promise<unknown>>();
  private readonly now: () => number;
  /** In-flight or settled league fetch, and when it was started. */
  private leaguesEntry?: { at: number; promise: Promise<TradeLeague[]> };
  /** Last list that loaded, kept so a failed refresh can fall back to it. */
  private lastGoodLeagues?: TradeLeague[];
  /** Recent searches and fetches, for a check of the same item again (see RECENT_MS). */
  private readonly recent = new Map<string, { at: number; promise: Promise<unknown> }>();

  constructor(private readonly options: TradeApiOptions) {
    this.realm = options.realm ?? 'poe2';
    this.baseUrl = options.baseUrl ?? 'https://www.pathofexile.com';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.limiter = options.limiter ?? new RateLimiter();
    this.now = options.now ?? Date.now;
  }

  /** What this client identifies itself as. */
  get userAgent(): string {
    return this.options.userAgent;
  }

  /**
   * How long background work should wait before a request in this bucket
   * ("search" or "fetch") so that `reserve` (0 to 1) of every rate limit
   * window stays free for requests the player makes.
   */
  roomWait(bucket: 'search' | 'fetch', reserve: number, longReserve = reserve): number {
    return this.limiter.waitTime(bucket, reserve, longReserve);
  }

  /** How far apart (ms) a long background run should space its requests to leave `reserve` free all along. */
  pace(bucket: 'search' | 'fetch', reserve: number): number {
    return this.limiter.pace(bucket, reserve);
  }

  /** URL of the trade site page that shows this search. */
  searchPageUrl(league: string, searchId: string): string {
    return `${this.baseUrl}/trade2/search/${this.realm}/${encodeURIComponent(league)}/${searchId}`;
  }

  exchangePageUrl(league: string, searchId: string): string {
    return `${this.baseUrl}/trade2/exchange/${this.realm}/${encodeURIComponent(league)}/${searchId}`;
  }

  /**
   * Leagues change (a new one launches mid-session), so unlike the other data
   * endpoints this list expires after LEAGUES_TTL_MS. A failed refresh falls
   * back to the last list that loaded; it only throws if none ever did.
   */
  leagues(): Promise<TradeLeague[]> {
    const entry = this.leaguesEntry;
    if (entry && this.now() - entry.at < LEAGUES_TTL_MS) return entry.promise;

    const promise = this.request<{ result: TradeLeague[] }>('data', 'GET', '/api/trade2/data/leagues').then(
      (r) => {
        this.lastGoodLeagues = r.result;
        return r.result;
      },
      (err: unknown) => {
        // Forget the failure so the next call retries instead of waiting out the TTL.
        if (this.leaguesEntry?.promise === promise) this.leaguesEntry = undefined;
        if (this.lastGoodLeagues) return this.lastGoodLeagues;
        throw err;
      },
    );
    this.leaguesEntry = { at: this.now(), promise };
    return promise;
  }

  stats(): Promise<TradeStatGroup[]> {
    return this.cachedData<{ result: TradeStatGroup[] }>('stats').then((r) => r.result);
  }

  static(): Promise<TradeStaticGroup[]> {
    return this.cachedData<{ result: TradeStaticGroup[] }>('static').then((r) => r.result);
  }

  items(): Promise<TradeItemGroup[]> {
    return this.cachedData<{ result: TradeItemGroup[] }>('items').then((r) => r.result);
  }

  /**
   * Runs a search. With `reuseMs`, the same search (same league and query)
   * made in the last `reuseMs` is answered from memory: checking an item a
   * second time is then instant. Every search is remembered either way.
   */
  search(league: string, query: SearchQuery, options: ReuseOptions = {}): Promise<SearchResponse> {
    return this.remembered(`search ${league} ${JSON.stringify(query)}`, options.reuseMs, () =>
      this.request<SearchResponse>(
        'search',
        'POST',
        `/api/trade2/search/${this.realm}/${encodeURIComponent(league)}`,
        query,
        league,
      ),
    );
  }

  /** Fetches listings of a search; `reuseMs` as for search(). */
  fetch(searchId: string, hashes: string[], options: ReuseOptions = {}): Promise<FetchedListing[]> {
    return this.remembered(`fetch ${searchId} ${hashes.join(',')}`, options.reuseMs, async () => {
      const out: FetchedListing[] = [];
      for (let i = 0; i < hashes.length; i += FETCH_BATCH_SIZE) {
        const batch = hashes.slice(i, i + FETCH_BATCH_SIZE).join(',');
        const res = await this.request<FetchResponse>(
          'fetch',
          'GET',
          `/api/trade2/fetch/${batch}?query=${encodeURIComponent(searchId)}`,
        );
        for (const entry of res.result) if (entry) out.push(entry);
      }
      return out;
    });
  }

  /**
   * Answers from the recent list when an identical request is young enough
   * (or still on its way), otherwise asks and remembers the answer. Failures
   * are forgotten.
   */
  private remembered<T>(key: string, reuseMs: number | undefined, load: () => Promise<T>): Promise<T> {
    const now = this.now();
    const hit = this.recent.get(key);
    if (hit && reuseMs && now - hit.at < Math.min(reuseMs, RECENT_MS)) return hit.promise as Promise<T>;
    const promise = load();
    const entry = { at: now, promise };
    this.recent.delete(key);
    this.recent.set(key, entry);
    promise.catch(() => {
      if (this.recent.get(key) === entry) this.recent.delete(key);
    });
    for (const [k, v] of this.recent) {
      if (this.recent.size <= RECENT_MAX && now - v.at < RECENT_MS) break;
      this.recent.delete(k);
    }
    return promise;
  }

  exchange(league: string, query: ExchangeQuery): Promise<ExchangeResponse> {
    return this.request<ExchangeResponse>(
      'exchange',
      'POST',
      `/api/trade2/exchange/${this.realm}/${encodeURIComponent(league)}`,
      query,
      league,
    );
  }

  /** Stats, static and items rarely change, so they are fetched once per app run. */
  private cachedData<T>(kind: string): Promise<T> {
    let hit = this.cache.get(kind) as Promise<T> | undefined;
    if (!hit) {
      hit = this.request<T>('data', 'GET', `/api/trade2/data/${kind}`);
      hit.catch(() => this.cache.delete(kind));
      this.cache.set(kind, hit);
    }
    return hit;
  }

  private async request<T>(bucket: string, method: string, path: string, body?: unknown, league?: string): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': this.options.userAgent,
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.options.poesessid) headers.Cookie = `POESESSID=${this.options.poesessid}`;

    const timeoutMs = this.options.timeoutMs ?? 15_000;
    const queuedAt = Date.now();
    const info: TradeApiErrorInfo = { request: bucket, ...(league === undefined ? {} : { league }) };
    const response = await this.limiter.schedule(bucket, async () => {
      try {
        const init: RequestInit & { [WAITED_MS]?: number } = {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        };
        init[WAITED_MS] = Date.now() - queuedAt;
        return await this.fetchImpl(this.baseUrl + path, init);
      } catch (err) {
        if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
          throw new TradeApiError(`The trade site didn't answer within ${timeoutMs / 1000}s. Try again.`, 0, {
            ...info,
            failure: 'timeout',
            detail: `no answer in ${timeoutMs / 1000}s`,
          });
        }
        const reason = connectionError(err);
        throw new TradeApiError(`Couldn't reach the trade site: ${reason}`, 0, { ...info, failure: 'network', detail: reason });
      }
    });

    if (!response.ok) {
      let detail = '';
      let code: number | undefined;
      let unreadable = false;
      try {
        const json = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
        detail = typeof json.error?.message === 'string' ? json.error.message : '';
        if (typeof json.error?.code === 'number') code = json.error.code;
      } catch {
        // Body was not JSON: an error page from the site or the network in front of it.
        unreadable = true;
      }
      const failed: TradeApiErrorInfo = { ...info, ...(code === undefined ? {} : { code }), ...(detail ? { detail } : {}), ...(unreadable ? { unreadable } : {}) };
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after'));
        throw new TradeApiError(
          `Rate limited by the trade API. Try again in ${response.headers.get('retry-after') ?? 'a few'} seconds.`,
          429,
          { ...failed, ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterSec: retryAfter } : {}) },
        );
      }
      throw new TradeApiError(
        `Trade API ${method} ${path.split('?')[0]} failed (${response.status})${detail ? `: ${detail}` : ''}`,
        response.status,
        failed,
      );
    }
    try {
      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new TradeApiError(`The trade site didn't finish answering within ${timeoutMs / 1000}s. Try again.`, 0, {
          ...info,
          failure: 'timeout',
          detail: `answer cut off after ${timeoutMs / 1000}s`,
        });
      }
      throw new TradeApiError(`Trade API ${method} ${path.split('?')[0]} sent an answer that isn't JSON`, response.status, {
        ...info,
        unreadable: true,
      });
    }
  }
}

/**
 * The text of a failed connection. Node's fetch says only "fetch failed" and
 * keeps the reason (ENOTFOUND, ECONNRESET...) in `cause`; Electron's says
 * "net::ERR_INTERNET_DISCONNECTED" and the like itself.
 */
function connectionError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as Error & { cause?: unknown }).cause;
  if (cause instanceof Error) {
    const code = (cause as Error & { code?: unknown }).code;
    const why = typeof code === 'string' && !cause.message.includes(code) ? `${code} ${cause.message}` : cause.message;
    return `${err.message} (${why})`;
  }
  return err.message;
}
