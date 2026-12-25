/**
 * IPC contract of the listings panel (the market listings beside the price
 * check): channel names and payload types shared by src/main/listings-panel.ts,
 * src/preload/listings.ts and src/renderer/listings/listings.ts.
 */
import type { Listing } from '../core/pricing/types';
import type { CheckError } from '../core/trade/check-error';

export const LISTINGS_IPC = {
  state: 'listings:state',
  more: 'listings:more',
  copy: 'listings:copy',
  openSeller: 'listings:open-seller',
  openSearch: 'listings:open-search',
  resize: 'listings:resize',
  close: 'listings:close',
} as const;

export type ListingsState =
  | { status: 'idle' }
  /** A price check or search is running; its listings come next. */
  | { status: 'loading' }
  | {
      status: 'result';
      /** Which search this is: sent back with every call, so an answer for an older one is dropped. */
      key: number;
      league: string;
      /** How many listings match, the player's own left out. */
      total: number;
      /** How many can be fetched: the trade site gives the first 100. */
      available: number;
      /** How many have been fetched; `listings` can be fewer, as some have no price. */
      fetched: number;
      listings: Listing[];
      currencyIcons?: Record<string, string>;
    }
  | { status: 'error'; message: string };

/** The answer to `more`: the next listings, or why they couldn't be fetched. Null when the search has changed. */
export type MoreAnswer = { listings: Listing[]; fetched: number; currencyIcons?: Record<string, string> } | { error: CheckError } | null;

/** What the preload script exposes to the panel as `window.listings`. */
export interface ListingsBridge {
  onState(listener: (state: ListingsState) => void): void;
  /** Fetches the next listings of the search. */
  more(key: number): Promise<MoreAnswer>;
  /** Copies a listing's item as the game would, for Path of Building or another tool. */
  copy(key: number, index: number): Promise<boolean>;
  /** Opens the search on the trade site, narrowed to this listing's seller, to buy it there. */
  openSeller(key: number, index: number): void;
  /** Opens the whole search on the trade site. */
  openSearch(key: number): void;
  /** Reports the height the content needs, in CSS pixels. */
  resize(height: number): void;
  close(): void;
}
