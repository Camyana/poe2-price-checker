/**
 * The sale tracker's record of the player's listings: what is on sale, where
 * (stash tab and slot) and for how much, and every change seen between two
 * looks at the trade site: an item listed, gone (sold or taken down),
 * back again, repriced or moved to another tab.
 *
 * Pure data and diffing; the window, timers and trade requests live in
 * src/main/sales-tracker.ts.
 */
import type { Price } from '../pricing/types';
import type { Reliability } from '../pricing/estimate';
import type { FetchedListing } from '../trade/types';
import { stripMarkup } from '../pricing/listed-item';

/** Where an item sits: the stash tab the trade site names, and its slot. */
export interface SaleLocation {
  tab: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Listed in a merchant tab for instant buyout (the listing has a gold fee). */
  instant: boolean;
  /** The instant buyout's gold fee. */
  fee?: number;
}

/** The price the listing asks. */
export interface AskingPrice extends Price {
  /** "~price" or "~b/o". */
  type?: string;
}

/** One price check of a listed item. */
/**
 * Valuations made since the expected sale price became the middle of the 3
 * cheapest (none under 3 listed) and `asks` were kept. Older ones are
 * checked again.
 */
export const VALUATION_VERSION = 2;

export interface Valuation {
  at: number;
  /** VALUATION_VERSION when it was made; missing on older ones. */
  v?: number;
  /**
   * Expected sale price, as shown (divine, exalted or alchemy): see
   * estimate.ts. Missing when too few others are listed to say.
   */
  value?: Price;
  /** The expected sale price in exalted, for comparing with the asking price. */
  exalted?: number;
  /** The cheapest other listing (bulk items: their exchange price, like `value`). */
  low?: Price;
  high?: Price;
  lowExalted?: number;
  highExalted?: number;
  /** The other listings' asks in exalted, cheapest first, as far as they were fetched. */
  asks?: number[];
  /** Priced at the Currency Exchange (bulk items), not from similar listings. */
  bulk?: boolean;
  reliability?: Reliability;
  /** Other listings the search matched (the player's own left out where they were seen). */
  matches: number;
  /** The comparison search on the trade site. */
  tradeUrl?: string;
  /** Why the check failed, when it did. */
  error?: string;
}

export interface SaleRecord {
  /** The game's item id, stable while the item exists. */
  id: string;
  name?: string;
  baseType: string;
  rarity: string;
  icon?: string;
  stack?: number;
  location: SaleLocation;
  price?: AskingPrice;
  /** When the trade site indexed the listing. */
  indexed?: string;
  /** First seen by the tracker (ms). */
  firstSeen: number;
  /** Last seen on sale (ms). */
  lastSeen: number;
  /** Not on sale since (ms): sold or taken down. */
  goneAt?: number;
  /** The item as the trade site describes it, for pricing and the detail card. */
  raw: Record<string, unknown>;
  /** Price checks, oldest first. */
  valuations: Valuation[];
  /** Which account search found it ("all", "armour", "armour/rare"): see scan.ts. */
  slice?: string;
}

export type SaleEventKind = 'start' | 'listed' | 'gone' | 'back' | 'repriced' | 'moved';

export interface SaleEvent {
  at: number;
  kind: SaleEventKind;
  /** The item, or absent for 'start'. */
  id?: string;
  /** Item name and art when it happened, so the log reads after the item is forgotten. */
  name?: string;
  icon?: string;
  rarity?: string;
  /** Old and new asking price (repriced, listed, gone, back). */
  from?: AskingPrice;
  to?: AskingPrice;
  /** Old and new tab (moved). */
  fromTab?: string;
  toTab?: string;
  /** For 'start': how many items were found. */
  count?: number;
}

/** Everything tracked for one account in one league. */
export interface SaleBook {
  account: string;
  league: string;
  items: Record<string, SaleRecord>;
  /** Newest last. */
  log: SaleEvent[];
  lastScan?: number;
  /** Items waiting for a price check: now (asked for) and tonight. */
  queue: { now: string[]; night: string[] };
}

/** How long a gone item is kept, and how many log entries. */
export const KEEP_GONE_MS = 14 * 24 * 3600 * 1000;
export const MAX_LOG = 1500;
export const MAX_VALUATIONS = 12;

export function emptyBook(account: string, league: string): SaleBook {
  return { account, league, items: {}, log: [], queue: { now: [], night: [] } };
}

const isRaw = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** A tracked record from a /fetch entry (without the tracker's own dates). */
export function listingRecord(entry: FetchedListing): Omit<SaleRecord, 'firstSeen' | 'lastSeen' | 'valuations'> | undefined {
  const item = entry.item;
  if (!isRaw(item)) return undefined;
  const id = str(item.id) ?? entry.id;
  const baseType = stripMarkup(str(item.baseType) ?? str(item.typeLine) ?? '');
  if (!id || !baseType) return undefined;
  const listing = entry.listing as FetchedListing['listing'] & { stash?: { name?: string; x?: number; y?: number } };
  const location: SaleLocation = {
    tab: str(listing.stash?.name)?.trim() || '(no tab name)',
    instant: typeof listing.fee === 'number',
  };
  const x = num(listing.stash?.x);
  const y = num(listing.stash?.y);
  if (x !== undefined) location.x = x;
  if (y !== undefined) location.y = y;
  const w = num(item.w);
  const h = num(item.h);
  if (w) location.w = w;
  if (h) location.h = h;
  if (typeof listing.fee === 'number') location.fee = listing.fee;

  const rec: Omit<SaleRecord, 'firstSeen' | 'lastSeen' | 'valuations'> = {
    id,
    baseType,
    rarity: str(item.rarity) ?? str(item.frameTypeId) ?? 'Normal',
    location,
    raw: item,
  };
  const name = str(item.name) ? stripMarkup(item.name as string) : str(item.rarity) === 'Magic' ? stripMarkup(str(item.typeLine) ?? '') : '';
  if (name) rec.name = name;
  const icon = str(item.icon);
  if (icon) rec.icon = icon;
  const stack = num(item.stackSize);
  if (stack !== undefined) rec.stack = stack;
  const price = listing.price;
  if (price && typeof price.amount === 'number' && price.currency) {
    rec.price = { amount: price.amount, currency: price.currency };
    if (price.type) rec.price.type = price.type;
  }
  if (listing.indexed) rec.indexed = listing.indexed;
  return rec;
}

function samePrice(a?: Price, b?: Price): boolean {
  return a?.amount === b?.amount && a?.currency === b?.currency;
}

function eventFor(rec: SaleRecord, kind: SaleEventKind, at: number): SaleEvent {
  const e: SaleEvent = { at, kind, id: rec.id, name: rec.name ?? rec.baseType, rarity: rec.rarity };
  if (rec.icon) e.icon = rec.icon;
  return e;
}

export interface ScanOutcome {
  events: SaleEvent[];
  /** Items seen for the first time (or back after being gone): they need a price check. */
  fresh: string[];
}

/** A listing found by a scan, and the account search that found it. */
export interface ScannedListing {
  entry: FetchedListing;
  slice?: string;
}

/** Which listings a scan saw all of (see scan.ts). */
export interface Completeness {
  complete: boolean;
  /** When not complete: the searches that did return every listing. */
  completeSlices?: Set<string>;
}

/**
 * Folds one look at the trade site into the book. `listings` is what the
 * account has on sale. An item no longer there is marked gone only when the
 * search that would find it returned every listing (a search stops at 100
 * results): a missing item is not taken for a sold one. The first scan of a
 * book logs one "start" entry instead of a "listed" entry per item.
 */
export function applyScan(book: SaleBook, listings: ScannedListing[], now: number, done: Completeness = { complete: true }): ScanOutcome {
  const events: SaleEvent[] = [];
  const fresh: string[] = [];
  const first = book.lastScan === undefined;
  const seen = new Set<string>();

  for (const { entry, slice } of listings) {
    const found = listingRecord(entry);
    if (!found || seen.has(found.id)) continue;
    const next: Omit<SaleRecord, 'firstSeen' | 'lastSeen' | 'valuations'> = slice ? { ...found, slice } : found;
    seen.add(next.id);
    const old = book.items[next.id];
    if (!old) {
      const rec: SaleRecord = { ...next, firstSeen: now, lastSeen: now, valuations: [] };
      book.items[rec.id] = rec;
      fresh.push(rec.id);
      if (!first) {
        const e = eventFor(rec, 'listed', now);
        if (rec.price) e.to = rec.price;
        e.toTab = rec.location.tab;
        events.push(e);
      }
      continue;
    }

    const wasGone = old.goneAt !== undefined;
    const rec: SaleRecord = { ...old, ...next, firstSeen: old.firstSeen, lastSeen: now, valuations: old.valuations };
    delete rec.goneAt;
    book.items[rec.id] = rec;
    if (wasGone) {
      const e = eventFor(rec, 'back', now);
      if (rec.price) e.to = rec.price;
      if (old.price && !samePrice(old.price, rec.price)) e.from = old.price;
      e.toTab = rec.location.tab;
      events.push(e);
      // Back after a while: its old price check may be stale, so it's checked again.
      fresh.push(rec.id);
      continue;
    }
    if (!samePrice(old.price, rec.price)) {
      const e = eventFor(rec, 'repriced', now);
      if (old.price) e.from = old.price;
      if (rec.price) e.to = rec.price;
      events.push(e);
    }
    if (old.location.tab !== rec.location.tab) {
      const e = eventFor(rec, 'moved', now);
      e.fromTab = old.location.tab;
      e.toTab = rec.location.tab;
      events.push(e);
    }
  }

  const covered = (rec: SaleRecord) => {
    if (done.complete) return true;
    if (!rec.slice || !done.completeSlices) return false;
    const [category] = rec.slice.split('/');
    return done.completeSlices.has(rec.slice) || (category !== rec.slice && done.completeSlices.has(category!));
  };
  for (const rec of Object.values(book.items)) {
    if (seen.has(rec.id) || rec.goneAt !== undefined || !covered(rec)) continue;
    rec.goneAt = now;
    const e = eventFor(rec, 'gone', now);
    if (rec.price) e.from = rec.price;
    e.fromTab = rec.location.tab;
    events.push(e);
  }

  if (first) events.push({ at: now, kind: 'start', count: seen.size });
  book.lastScan = now;
  book.log.push(...events);
  prune(book, now);
  return { events, fresh };
}

/** Drops long-gone items and old log entries, and gone items from the queue. */
export function prune(book: SaleBook, now: number): void {
  for (const rec of Object.values(book.items)) {
    if (rec.goneAt !== undefined && now - rec.goneAt > KEEP_GONE_MS) delete book.items[rec.id];
  }
  if (book.log.length > MAX_LOG) book.log.splice(0, book.log.length - MAX_LOG);
  const listed = (id: string) => book.items[id] !== undefined && book.items[id]!.goneAt === undefined;
  book.queue.now = book.queue.now.filter(listed);
  book.queue.night = book.queue.night.filter(listed);
}

/** Records a price check on an item. */
export function addValuation(book: SaleBook, id: string, valuation: Valuation): void {
  const rec = book.items[id];
  if (!rec) return;
  rec.valuations.push(valuation);
  if (rec.valuations.length > MAX_VALUATIONS) rec.valuations.splice(0, rec.valuations.length - MAX_VALUATIONS);
}

/** The latest price check that didn't fail, else the latest one. */
export function latestValuation(rec: SaleRecord): Valuation | undefined {
  for (let i = rec.valuations.length - 1; i >= 0; i--) if (!rec.valuations[i]!.error) return rec.valuations[i];
  return rec.valuations[rec.valuations.length - 1];
}

/** Listed items no price check has priced yet (failed checks count as not priced). */
export function unpriced(book: SaleBook): string[] {
  return Object.values(book.items)
    .filter((r) => r.goneAt === undefined && !r.valuations.some((v) => !v.error))
    .map((r) => r.id);
}

/** Listed items whose last price check is from before VALUATION_VERSION: they're checked again. */
export function outdated(book: SaleBook): string[] {
  return Object.values(book.items)
    .filter((r) => {
      if (r.goneAt !== undefined) return false;
      const last = [...r.valuations].reverse().find((v) => !v.error);
      return !!last && last.v !== VALUATION_VERSION;
    })
    .map((r) => r.id);
}

/** Every listed item. */
export function listedIds(book: SaleBook): string[] {
  return Object.values(book.items)
    .filter((r) => r.goneAt === undefined)
    .map((r) => r.id);
}

/**
 * Puts items in a queue lane, once. `front` puts them first (a single item
 * the player asked for). Adding to "now" takes them out of "night".
 */
export function enqueue(book: SaleBook, ids: string[], lane: 'now' | 'night', front = false): void {
  const add = ids.filter((id) => book.items[id] && book.items[id]!.goneAt === undefined);
  if (lane === 'now') {
    book.queue.night = book.queue.night.filter((id) => !add.includes(id));
    const rest = book.queue.now.filter((id) => !add.includes(id));
    book.queue.now = front ? [...add, ...rest] : [...rest, ...add];
  } else {
    const fresh = add.filter((id) => !book.queue.now.includes(id) && !book.queue.night.includes(id));
    book.queue.night.push(...fresh);
  }
}

/** "01:00" -> minutes after midnight; undefined when it isn't a time. */
function minutes(time: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

/** Whether a local time falls in the night window (which may cross midnight). */
export function inNightWindow(date: Date, start: string, end: string): boolean {
  const s = minutes(start);
  const e = minutes(end);
  if (s === undefined || e === undefined || s === e) return false;
  const t = date.getHours() * 60 + date.getMinutes();
  return s < e ? t >= s && t < e : t >= s || t < e;
}

/** When the next night window opens, from `date` (now, if it's already open). */
export function nextNightStart(date: Date, start: string, end: string): Date | undefined {
  if (inNightWindow(date, start, end)) return date;
  const s = minutes(start);
  if (s === undefined) return undefined;
  const next = new Date(date);
  next.setHours(Math.floor(s / 60), s % 60, 0, 0);
  if (next <= date) next.setDate(next.getDate() + 1);
  return next;
}
