/**
 * Pins on the Trade market page: listings and items put aside to come back
 * to, by the player (Pin on a listing or in Compare) or sent in through the
 * app's inbox (inbox.ts). Pure; src/main/trade-market.ts keeps them in
 * trade-market.json beside the history.
 */
import { listingPrice } from './listing-text';
import type { TradeKind } from './records';

/** A pinned listing or item. `Card` is how the page draws it (main's ItemCard). */
export interface Pin<Card = unknown> {
  id: string;
  /** The trade listing's id, for a listing: one pin per listing. */
  listingId?: string;
  /** The item as the game copies it: what Compare reads. */
  text: string;
  card: Card;
  /** The item's own name (a rare's or unique's), and its base. */
  name?: string;
  base: string;
  /** The asking price, "12 exalted". */
  price?: string;
  /** The seller's account ("Name#1234"): Open finds the listing by it. */
  seller?: string;
  /** The seller's last character, for a whisper. */
  character?: string;
  /** The site's whisper text, for a listing traded in person. */
  whisper?: string;
  /** An instant buyout (Travel to Hideout) listing. */
  instant?: boolean;
  /** When the listing went up (ISO time, as the site gives it). */
  listedAt?: string;
  league?: string;
  /** The search it came from; Open runs it again narrowed to the seller. */
  search?: { kind: TradeKind; body: Record<string, unknown> };
  pinnedAt: number;
  /** Who pinned it when it wasn't the player ("Claude"). */
  from?: string;
  /** What they said about it. */
  note?: string;
  /** Sent in and not looked at yet. */
  unseen?: boolean;
}

/** How many pins there can be. */
export const PINS_MAX = 200;

/** The same listing, or (for an item that isn't a listing) the same item text. */
export function samePin(a: Pick<Pin, 'listingId' | 'text'>, b: Pick<Pin, 'listingId' | 'text'>): boolean {
  return a.listingId || b.listingId ? a.listingId === b.listingId : a.text === b.text;
}

/**
 * Puts a pin at the top. Pinning what's pinned already moves it up and keeps
 * who sent it and their note, unless the new pin brings its own.
 */
export function addPin<C>(pins: readonly Pin<C>[], pin: Pin<C>, max = PINS_MAX): Pin<C>[] {
  const same = pins.find((p) => samePin(p, pin));
  const merged: Pin<C> = { ...pin };
  if (same) {
    merged.id = same.id;
    if (!merged.from && same.from) merged.from = same.from;
    if (!merged.note && same.note) merged.note = same.note;
    if (!merged.search && same.search) merged.search = same.search;
  }
  return [merged, ...pins.filter((p) => p !== same)].slice(0, max);
}

/** What a pin keeps from a trade listing (one /fetch result's `listing`). */
export function listingFacts(listing: unknown): Pick<Pin, 'price' | 'seller' | 'character' | 'whisper' | 'instant' | 'listedAt'> {
  const facts: ReturnType<typeof listingFacts> = {};
  if (!listing || typeof listing !== 'object') return facts;
  const l = listing as { account?: { name?: unknown; lastCharacterName?: unknown }; whisper?: unknown; hideout_token?: unknown; indexed?: unknown };
  const price = listingPrice(listing);
  if (price) facts.price = price;
  if (typeof l.account?.name === 'string' && l.account.name) facts.seller = l.account.name;
  if (typeof l.account?.lastCharacterName === 'string' && l.account.lastCharacterName) facts.character = l.account.lastCharacterName;
  if (typeof l.whisper === 'string' && l.whisper.length < 1000) facts.whisper = l.whisper;
  if (typeof l.hideout_token === 'string' && l.hideout_token) facts.instant = true;
  if (typeof l.indexed === 'string') facts.listedAt = l.indexed;
  return facts;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The search that finds a pinned listing on the trade site: the search it came
 * from (or one for its name and base) narrowed to its seller's account. A pin
 * without a seller opens its search as it is; undefined when there's nothing
 * to search for.
 */
export function pinSearch(pin: Pin): { kind: TradeKind; body: Record<string, unknown> } | undefined {
  if (pin.search?.kind === 'exchange') return pin.search;
  if (!pin.seller) {
    if (pin.search) return pin.search;
    if (!pin.base) return undefined;
    const query: Record<string, unknown> = { status: { option: 'securable' }, type: pin.base };
    if (pin.name) query.name = pin.name;
    return { kind: 'search', body: { query, sort: { price: 'asc' } } };
  }
  const body: Record<string, unknown> = pin.search
    ? pin.search.body
    : { query: { status: { option: 'any' }, type: pin.base, ...(pin.name ? { name: pin.name } : {}) }, sort: { price: 'asc' } };
  return { kind: 'search', body: fromSeller(body, pin.seller) };
}

/** A copy of a trade search's body, narrowed to one seller's listings. */
export function fromSeller(search: object, seller: string): Record<string, unknown> {
  const body = JSON.parse(JSON.stringify(search)) as Record<string, unknown>;
  const query = isObject(body.query) ? body.query : (body.query = {});
  const filters = isObject(query.filters) ? query.filters : (query.filters = {});
  const trade = isObject(filters.trade_filters) ? filters.trade_filters : (filters.trade_filters = {});
  const tradeFilters = isObject(trade.filters) ? trade.filters : (trade.filters = {});
  // The site's "Seller Account" filter (checked live Dec 14, see core/sales/scan.ts).
  tradeFilters.account = { input: seller };
  return body;
}
