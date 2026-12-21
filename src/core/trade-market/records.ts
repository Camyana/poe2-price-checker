/**
 * The Trade market page's memory: every search run on the trade site inside
 * the app (history), the ones the player keeps (saved searches), and the
 * addresses that open them again. Pure, so it can be unit tested;
 * src/main/trade-market.ts stores it in trade-market.json.
 *
 * A search is kept as the body the site sent to its own API ({ query, sort }
 * for an item search, { query, sort, engine } for a bulk exchange). That is
 * what a `?q=` address takes, and it outlives the site's search ids, which
 * expire.
 */

export type TradeKind = 'search' | 'exchange';

/** The rate limit buckets TradeApi uses, by trade API path. */
export type TradeBucket = 'search' | 'fetch' | 'exchange';

/** One search in the history: the newest run of it in its league. */
export interface TradeRecord {
  /** The search without its league (see searchKey). */
  key: string;
  kind: TradeKind;
  league: string;
  /** What the site sent to its API: what reopens it. */
  body: Record<string, unknown>;
  /** The site's id for the newest run. */
  id?: string;
  /** Listings it matched on the newest run. */
  total?: number;
  /** A readable name ("Topaz Ring") and its main filters (see describe.ts). */
  title: string;
  details: string[];
  /** When it last ran (ms). */
  at: number;
  /** How many times it ran (0 for a search sent in and not run yet). */
  runs: number;
  /** Who put it in the history when it wasn't first run here ("Claude", through the inbox). */
  from?: string;
  /** What they said about it. */
  note?: string;
  /** Sent in and not opened yet. */
  unseen?: boolean;
}

/** What the last "Check" of a saved search found. */
export interface SavedCheck {
  at: number;
  total: number;
  /** The first listing's asking price, "12 exalted". */
  cheapest?: string;
  /** Listings among the first results that the check before didn't see; absent on the first check. */
  newCount?: number;
  /** The result ids seen, to tell new ones next time. */
  seen: string[];
}

/** A search the player saved, with a name of their own. */
export interface SavedSearch {
  id: string;
  name: string;
  key: string;
  kind: TradeKind;
  /** The league it was saved in (it opens in the league on show). */
  league: string;
  body: Record<string, unknown>;
  title: string;
  details: string[];
  savedAt: number;
  check?: SavedCheck;
}

/** How many searches the history keeps. */
export const HISTORY_MAX = 200;
/** How many saved searches there can be. */
export const SAVED_MAX = 300;
/** How many result ids a check remembers (a search returns up to 100). */
const SEEN_MAX = 100;

/** JSON with object keys sorted, so the same search always gives the same text. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The same search, whatever league it ran in and whatever order its filters came in. */
export function searchKey(kind: TradeKind, body: Record<string, unknown>): string {
  return `${kind}:${stableJson({ query: body.query, sort: body.sort })}`;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The part of a request body worth keeping, or undefined when it isn't a
 * search the site would take back: a `query` object is required.
 */
export function searchBody(kind: TradeKind, raw: unknown): Record<string, unknown> | undefined {
  if (!isObject(raw) || !isObject(raw.query)) return undefined;
  const body: Record<string, unknown> = { query: raw.query };
  if (isObject(raw.sort)) body.sort = raw.sort;
  if (kind === 'exchange' && typeof raw.engine === 'string') body.engine = raw.engine;
  return body;
}

/**
 * Puts a run at the top of the history: a search already in it (same search,
 * same league) moves up and counts the run; the oldest fall off past `max`.
 */
export function addRecord(history: readonly TradeRecord[], run: Omit<TradeRecord, 'runs'>, max = HISTORY_MAX): TradeRecord[] {
  const same = history.find((r) => r.key === run.key && r.league === run.league);
  // A search someone sent keeps who sent it, why, and the name they gave it once it runs.
  const record: TradeRecord = { ...sentBy(same), ...run, runs: (same?.runs ?? 0) + 1 };
  if (same?.from) {
    record.title = same.title;
    record.details = same.details;
  }
  delete record.unseen;
  return [record, ...history.filter((r) => r !== same)].slice(0, max);
}

/**
 * Puts a search someone sent (the inbox) at the top of the history, marked
 * unseen until it's opened. It hasn't run here: no id or listing count yet.
 */
export function addSent(history: readonly TradeRecord[], sent: Omit<TradeRecord, 'runs' | 'unseen' | 'id' | 'total'>, max = HISTORY_MAX): TradeRecord[] {
  const same = history.find((r) => r.key === sent.key && r.league === sent.league);
  const record: TradeRecord = { ...sent, runs: same?.runs ?? 0, unseen: true };
  return [record, ...history.filter((r) => r !== same)].slice(0, max);
}

function sentBy(r: TradeRecord | undefined): Pick<TradeRecord, 'from' | 'note'> {
  return { ...(r?.from ? { from: r.from } : {}), ...(r?.note ? { note: r.note } : {}) };
}

/** A trade API request the page made: its rate limit bucket and, for searches, the kind and league. */
export interface ApiRequest {
  bucket: TradeBucket;
  kind?: TradeKind;
  league?: string;
  /** The search id a fetch names (?query=...). */
  searchId?: string;
}

/** Reads a trade API address ("/api/trade2/search/poe2/Standard"); undefined for any other. */
export function apiRequest(url: string, baseUrl: string): ApiRequest | undefined {
  const path = pathUnder(url, baseUrl);
  if (path === undefined) return undefined;
  const m = /^\/api\/trade2\/(search|exchange|fetch)\/([^?#]*)(?:\?([^#]*))?/.exec(path);
  if (!m) return undefined;
  const bucket = m[1] as TradeBucket;
  if (bucket === 'fetch') {
    const searchId = new URLSearchParams(m[3] ?? '').get('query') ?? undefined;
    return searchId ? { bucket, searchId } : { bucket };
  }
  // search/<realm>/<league> or search/<realm>/<league>/<id>
  const parts = (m[2] ?? '').split('/').filter(Boolean);
  const league = parts[1] !== undefined ? safeDecode(parts[1]) : undefined;
  return { bucket, kind: bucket, ...(league ? { league } : {}) };
}

/** A trade site page: /trade2/search/poe2/<league>[/<id>]. */
export interface TradePage {
  kind: TradeKind;
  realm: string;
  league?: string;
  id?: string;
}

/** Reads a trade page address; undefined for any other page. */
export function tradePage(url: string, baseUrl: string): TradePage | undefined {
  const path = pathUnder(url, baseUrl);
  if (path === undefined) return undefined;
  const m = /^\/trade2\/(search|exchange)\/([^/?#]+)(?:\/([^/?#]+))?(?:\/([^/?#]+))?/.exec(path);
  if (!m) return undefined;
  const page: TradePage = { kind: m[1] as TradeKind, realm: m[2]! };
  if (m[3]) page.league = safeDecode(m[3]);
  if (m[4]) page.id = m[4];
  return page;
}

/** The trade site's own front page for a league. */
export function homeUrl(baseUrl: string, realm: string, league: string, kind: TradeKind = 'search'): string {
  return `${baseUrl}/trade2/${kind}/${realm}/${encodeURIComponent(league)}`;
}

/**
 * The address that runs a kept search again: the site turns `?q=` into a
 * fresh search (an item search takes { query, sort }, the exchange takes
 * { exchange: query }).
 */
export function reopenUrl(baseUrl: string, realm: string, league: string, kind: TradeKind, body: Record<string, unknown>): string {
  const q = kind === 'exchange' ? { exchange: body.query } : { query: body.query, sort: body.sort ?? { price: 'asc' } };
  return `${homeUrl(baseUrl, realm, league, kind)}?q=${encodeURIComponent(JSON.stringify(q))}`;
}

/** Result ids a check hasn't seen before; all of them count as new when nothing was seen. */
export function newResults(seen: readonly string[] | undefined, result: readonly string[]): string[] {
  if (!seen) return [...result];
  const before = new Set(seen);
  return result.filter((id) => !before.has(id));
}

/** The check to keep after a run: new listings counted against the last check's. */
export function nextCheck(previous: SavedCheck | undefined, result: readonly string[], total: number, at: number, cheapest?: string): SavedCheck {
  const check: SavedCheck = { at, total, seen: result.slice(0, SEEN_MAX) };
  if (previous) check.newCount = newResults(previous.seen, result.slice(0, SEEN_MAX)).length;
  if (cheapest) check.cheapest = cheapest;
  return check;
}

/** A saved search's default name: its title, numbered when that name is taken. */
export function uniqueName(name: string, saved: readonly SavedSearch[]): string {
  const taken = new Set(saved.map((s) => s.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) if (!taken.has(`${name} (${n})`.toLowerCase())) return `${name} (${n})`;
}

/** A name the player typed, tidied: one line, at most 80 characters; empty when nothing is left. */
export function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
}

function pathUnder(url: string, baseUrl: string): string | undefined {
  try {
    const u = new URL(url);
    const base = new URL(baseUrl);
    if (u.origin !== base.origin) return undefined;
    return u.pathname + u.search;
  } catch {
    return undefined;
  }
}

function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
