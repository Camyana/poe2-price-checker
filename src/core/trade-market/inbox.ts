/**
 * What another program can send the Trade market through the app's inbox
 * folder (`inbox` in the settings folder): searches to put at the top of the
 * history and listings or items to pin. Claude uses it to hand over what it
 * found ("find me a bow"), so the player opens it in the app. A drop is one
 * JSON file; this reads one, keeps what's valid and says what it left out.
 * Pure: src/main/trade-inbox.ts watches the folder, and the format is written
 * up in docs/inbox.md.
 *
 *   {
 *     "from": "Claude",
 *     "note": "Bows for Gas Arrow under 2 divine",
 *     "searches": [
 *       { "url": "https://www.pathofexile.com/trade2/search/poe2/<league>?q=...", "title": "...", "note": "...", "save": true },
 *       { "query": { ... }, "sort": { ... }, "league": "...", "kind": "search" }
 *     ],
 *     "pins": [
 *       { "listing": { "id": "...", "item": { ... }, "listing": { ... } }, "search": 0, "note": "..." },
 *       { "text": "Item Class: Bows\nRarity: Rare\n...", "price": "3 divine", "note": "..." }
 *     ]
 *   }
 */
import { searchBody, stableJson, tradePage, type TradeKind } from './records';

/** A search to put in the history. */
export interface SentSearch {
  kind: TradeKind;
  /** The league it's for; the app's trade league when not said. */
  league?: string;
  body: Record<string, unknown>;
  /** A name of the sender's; the app names it from its filters otherwise. */
  title?: string;
  note?: string;
  /** Also put it in Saved searches. */
  save: boolean;
}

/** A listing (one trade /fetch result) or an item's text to pin. */
export interface SentPin {
  listing?: { id: string; item: Record<string, unknown>; listing: Record<string, unknown> };
  text?: string;
  price?: string;
  league?: string;
  /** The search it was found with. */
  search?: { kind: TradeKind; body: Record<string, unknown>; league?: string };
  note?: string;
}

export interface Drop {
  /** Who sent it, shown on what it adds. */
  from: string;
  searches: SentSearch[];
  pins: SentPin[];
  /** What was left out, and why: written back to the sender. */
  problems: string[];
}

/** At most this many searches and pins in one drop. */
export const DROP_MAX = 50;
/** A search's body as JSON, at most (a ?q= address has to stay usable). */
const BODY_MAX = 20_000;
const NOTE_MAX = 300;
const TEXT_MAX = 8_000;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** One line of text, tidied and cut to `max`; undefined when nothing is left. */
export function line(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, max);
  return text || undefined;
}

/**
 * Reads a drop. `baseUrl` is the trade site the app uses; addresses on
 * pathofexile.com (with or without www) are read as on it.
 */
export function readDrop(raw: unknown, baseUrl: string): Drop {
  const drop: Drop = { from: 'Claude', searches: [], pins: [], problems: [] };
  if (!isObject(raw)) {
    drop.problems.push('The file is not a JSON object.');
    return drop;
  }
  drop.from = line(raw.from, 40) ?? 'Claude';
  const note = line(raw.note, NOTE_MAX);
  const searches = Array.isArray(raw.searches) ? raw.searches : raw.searches === undefined ? [] : null;
  const pins = Array.isArray(raw.pins) ? raw.pins : raw.pins === undefined ? [] : null;
  if (!searches) drop.problems.push('"searches" must be a list.');
  if (!pins) drop.problems.push('"pins" must be a list.');
  if (!searches?.length && !pins?.length && !drop.problems.length) drop.problems.push('Nothing to add: no "searches" or "pins".');

  /** Each sent search by its place in the list (null when it was left out), for pins that name one. */
  const byIndex: (SentSearch | null)[] = [];
  (searches ?? []).forEach((s, i) => {
    if (i >= DROP_MAX) {
      if (i === DROP_MAX) drop.problems.push(`Only the first ${DROP_MAX} searches were taken.`);
      byIndex.push(null);
      return;
    }
    const where = `Search ${i + 1}`;
    const found = readSearch(s, baseUrl);
    if (typeof found === 'string') {
      drop.problems.push(`${where}: ${found}`);
      byIndex.push(null);
      return;
    }
    const sent: SentSearch = { ...found, save: isObject(s) && s.save === true };
    const title = isObject(s) ? line(s.title ?? s.name, 80) : undefined;
    if (title) sent.title = title;
    const own = isObject(s) ? line(s.note, NOTE_MAX) : undefined;
    if (own ?? note) sent.note = (own ?? note)!;
    drop.searches.push(sent);
    byIndex.push(sent);
  });

  (pins ?? []).forEach((p, i) => {
    if (i >= DROP_MAX) {
      if (i === DROP_MAX) drop.problems.push(`Only the first ${DROP_MAX} pins were taken.`);
      return;
    }
    const where = `Pin ${i + 1}`;
    if (!isObject(p)) {
      drop.problems.push(`${where}: not an object.`);
      return;
    }
    const pin: SentPin = {};
    // A /fetch result, as the trade API returns it ({ id, item, listing }), under "listing" or as the pin itself.
    const fetched = isObject(p.listing) && isObject(p.listing.item) ? p.listing : isObject(p.item) && isObject(p.listing) ? p : undefined;
    if (fetched) {
      const id = fetched.id;
      if (typeof id !== 'string' || !id || id.length > 200) {
        drop.problems.push(`${where}: the listing has no "id".`);
        return;
      }
      pin.listing = { id, item: fetched.item as Record<string, unknown>, listing: isObject(fetched.listing) ? fetched.listing : {} };
    } else if (typeof p.text === 'string' && p.text.trim()) {
      if (p.text.length > TEXT_MAX) {
        drop.problems.push(`${where}: the item text is too long.`);
        return;
      }
      pin.text = p.text.replace(/\r\n/g, '\n').trim();
      const price = line(p.price, 40);
      if (price) pin.price = price;
    } else {
      drop.problems.push(`${where}: needs "listing" (a trade fetch result) or "text" (the item as the game copies it).`);
      return;
    }
    const league = line(p.league, 80);
    if (league) pin.league = league;
    if (typeof p.search === 'number') {
      const s = byIndex[p.search];
      if (s) pin.search = { kind: s.kind, body: s.body, ...(s.league ? { league: s.league } : {}) };
      else drop.problems.push(`${where}: "search": ${p.search} names no search in this drop (they count from 0); pinned without it.`);
    } else if (p.search !== undefined) {
      const s = readSearch(p.search, baseUrl);
      if (typeof s === 'string') drop.problems.push(`${where}: its search: ${s} Pinned without it.`);
      else pin.search = s;
    }
    if (!pin.league && pin.search?.league) pin.league = pin.search.league;
    const own = line(p.note, NOTE_MAX);
    if (own ?? note) pin.note = (own ?? note)!;
    drop.pins.push(pin);
  });
  return drop;
}

/** A search given as a trade address with ?q= or as the body the site sends; a reason when it isn't one. */
function readSearch(raw: unknown, baseUrl: string): { kind: TradeKind; body: Record<string, unknown>; league?: string } | string {
  if (typeof raw === 'string') return readSearch({ url: raw }, baseUrl);
  if (!isObject(raw)) return 'not an object.';
  let kind: TradeKind = raw.kind === 'exchange' ? 'exchange' : 'search';
  let league = line(raw.league, 80);
  let body: Record<string, unknown> | undefined;
  if (typeof raw.url === 'string') {
    const url = onSite(raw.url, baseUrl);
    const page = url ? tradePage(url, baseUrl) : undefined;
    if (!url || !page) return `"${raw.url.slice(0, 120)}" is not a trade site search address.`;
    kind = page.kind;
    if (page.league && !league) league = page.league;
    const q = new URL(url).searchParams.get('q');
    if (!q) return 'the address has no ?q= (a search id expires within hours): send the address with ?q=, or the query itself.';
    let parsed: unknown;
    try {
      parsed = JSON.parse(q);
    } catch {
      return "the address's ?q= is not JSON.";
    }
    if (!isObject(parsed)) return "the address's ?q= is not a search.";
    body = kind === 'exchange' ? searchBody('exchange', { query: parsed.exchange, sort: { have: 'asc' }, engine: 'new' }) : searchBody('search', parsed);
  } else {
    const source = isObject(raw.body) ? raw.body : raw;
    body = searchBody(kind, kind === 'exchange' ? { sort: { have: 'asc' }, engine: 'new', ...source } : source);
  }
  if (!body) return 'no "query" object (give "url" with ?q=, or "query").';
  if (kind === 'search' && !body.sort) body.sort = { price: 'asc' };
  if (stableJson(body).length > BODY_MAX) return 'the search is too big.';
  return { kind, body, ...(league ? { league } : {}) };
}

/** The address on the app's trade site: pathofexile.com with or without www counts as it. */
function onSite(url: string, baseUrl: string): string | undefined {
  try {
    const u = new URL(url);
    const base = new URL(baseUrl);
    if (u.origin === base.origin) return u.href;
    const poe = (host: string) => host === 'pathofexile.com' || host === 'www.pathofexile.com';
    if (u.protocol === 'https:' && poe(u.hostname) && poe(base.hostname)) return `${base.origin}${u.pathname}${u.search}`;
    return undefined;
  } catch {
    return undefined;
  }
}
