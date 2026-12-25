/**
 * IPC contract of the price check overlay: channel names and payload types shared by
 * src/main/index.ts and overlay-window.ts, src/preload/index.ts and src/renderer/overlay.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { ExchangeDraft, HistoryRange, PriceHistory, PriceResult, QueryDraft, SearchDraft } from '../core/pricing/types';
import type { WeighReport } from '../core/pricing/stat-weights';
import type { CheckError } from '../core/trade/check-error';
import type { Rarity } from '../core/item/types';

/** IPC channel names shared by main, preload and renderer. */
export const IPC = {
  state: 'overlay:state',
  rerun: 'overlay:rerun',
  /** The error card's Try again: run the last check or search again. */
  retry: 'overlay:retry',
  history: 'overlay:history',
  openExternal: 'overlay:open-external',
  close: 'overlay:close',
  resize: 'overlay:resize',
  /** The cursor is over (true) or off (false) the see-through strip beside the panel. */
  passThrough: 'overlay:pass-through',
  setExactMins: 'overlay:set-exact-mins',
  wantKeyboard: 'overlay:want-keyboard',
  /** Main asks the overlay to open its trade search (a global Ctrl+O never reaches the page). */
  openTrade: 'overlay:open-trade',
  openTradeDone: 'overlay:open-trade-done',
  /** Unique art found after a result was shown, by unique name. */
  uniqueArt: 'overlay:unique-art',
  /** The overlay asks to weigh a unique's rolls; main answers on `weights` as each search comes back. */
  weigh: 'overlay:weigh',
  weights: 'overlay:weights',
  /** The Listings button: opens or closes the listings panel; main says on `listingsOpen` which it is now. */
  toggleListings: 'overlay:toggle-listings',
  listingsOpen: 'overlay:listings-open',
} as const;

/** The small slice of a parsed item the overlay needs to show a header. */
export interface ItemSummary {
  name?: string;
  baseType: string;
  rarity: Rarity;
  /** A normal item named "Exceptional ..." (baseType is the plain base). */
  exceptional?: boolean;
  itemLevel?: number;
  quality?: number;
  /** A waystone's tier (its base, "Waystone (Tier 15)"), shown while the tier filter is edited. */
  waystoneTier?: number;
  corrupted: boolean;
  stack?: number;
}

/**
 * The last check of the unique being checked (core/pricing/last-prices.ts),
 * shown greyed out under the spinner until the trade site answers, and
 * under the error card when it doesn't.
 */
export interface StaleResult {
  result: PriceResult;
  /** When it was checked (ISO). */
  at: string;
  /** Whether it was this same item or another copy of the unique. */
  of: 'item' | 'copy';
}

export type OverlayState =
  /** Blank overlay, sent when it is closed so the next open starts fresh. */
  | { status: 'idle'; item?: undefined }
  | { status: 'loading'; item?: ItemSummary; message?: string; stale?: StaleResult }
  | { status: 'result'; item?: ItemSummary; result: PriceResult }
  /**
   * A check or search that failed. `message` is the raw error; `error` says
   * whose problem it is and whether to try again (core/trade/check-error.ts).
   * `afterSearch`: it was a search from the overlay, so its filters can be gone back to.
   */
  | { status: 'error'; item?: ItemSummary; message: string; error?: CheckError; afterSearch?: boolean; stale?: StaleResult };

/** What the preload script exposes to the overlay as `window.overlay`. */
export interface OverlayBridge {
  onState(listener: (state: OverlayState) => void): void;
  rerun(draft: QueryDraft): void;
  /** Runs the last check or search again, after an error. */
  retry(): void;
  /** Currency Exchange price history for the chart (null when there is none). */
  history(draft: ExchangeDraft, range: HistoryRange, currency: string): Promise<PriceHistory | null>;
  openExternal(url: string): void;
  close(): void;
  /**
   * Reports the size the content needs, in CSS pixels, so main can fit the
   * window: its height, and how much wider than the panel it is (the Min and
   * Max column beside a trade search's tooltip; 0 without one).
   */
  resize(height: number, sideWidth: number): void;
  /**
   * Lets clicks through to the game while the cursor is over the empty,
   * see-through strip beside the panel (above and below the Min and Max column).
   */
  passThrough(on: boolean): void;
  /** Remembers the "Mins under your rolls" switch (pricing.exactMins) for later checks. */
  setExactMins(exact: boolean): void;
  /**
   * Asks for the keyboard after a number field is clicked. The overlay can't
   * take focus otherwise, so the game keeps Ctrl and the other keys.
   */
  wantKeyboard(): void;
  /**
   * Main asks the overlay to open its trade search, for when Ctrl+O is also a
   * global hotkey. The listener says whether there was a search to open.
   */
  onOpenTrade(listener: () => boolean): void;
  /** Art for the unidentified unique picker, sent as each is found (unique name -> image URL). */
  onUniqueArt(listener: (art: Record<string, string>) => void): void;
  /** Weighs a unique's rolls: which of them raise the price (see core/pricing/stat-weights.ts). */
  weigh(draft: SearchDraft): void;
  /** Progress and result of weigh(), after every search it makes. */
  onWeights(listener: (report: WeighReport) => void): void;
  /** Opens the panel with the search's market listings beside the overlay, or closes it. */
  toggleListings(): void;
  onListingsOpen(listener: (open: boolean) => void): void;
}
