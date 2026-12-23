/**
 * IPC contract of the money making guides window: channel names and payload types shared by
 * src/main/money-guides.ts, src/preload/money-guides.ts and src/renderer/money-guides/guides.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { FarmGuide, PricedItem, RankInfo, Situation } from '../core/farming';

/** IPC channels of the money making guides window (all invoke/handle). */
export const MONEY_IPC = {
  load: 'money-guides:load',
  openSearch: 'money-guides:open-search',
  openItem: 'money-guides:open-item',
  openChart: 'money-guides:open-chart',
  openSource: 'money-guides:open-source',
  openVideo: 'money-guides:open-video',
  copy: 'money-guides:copy',
  openFilterDesigner: 'money-guides:open-filter-designer',
} as const;

export interface MoneyGuidesData {
  guides: FarmGuide[];
  ranks: RankInfo[];
  situations: Situation[];
  /** When the guide text was last checked, e.g. "22 Dec 2026". */
  checked: string;
  /** Trade league the prices and links are for. */
  league?: string;
  /** Exalted Orbs per Divine Orb. */
  exaltedPerDivine?: number;
  chaosPerDivine?: number;
  /** Every item the guides name, by name. */
  items: Record<string, PricedItem>;
  /** When the prices were fetched (ms since epoch). */
  pricedAt?: number;
  /** Why prices or art are missing, if they are. */
  warning?: string;
  /** The app's Trade market page can show trade searches. */
  market: boolean;
}

export interface OpenResult {
  ok: boolean;
  /** Listings or offers the search found. */
  total?: number;
  /** Shown to the user when something went wrong or a fallback was used. */
  message?: string;
}

/** Where a trade search opens: the browser, or the app's Trade market page. */
export type OpenWhere = 'browser' | 'app';

/** What the window's preload exposes as `window.moneyGuides`. */
export interface MoneyGuidesBridge {
  load(refresh?: boolean): Promise<MoneyGuidesData>;
  /** Runs one of a guide's trade searches (key from guideSearch: "link-0", "deli-200-tablet-1"). */
  openSearch(guideId: string, key: string, where: OpenWhere): Promise<OpenResult>;
  /** Opens an item's Currency Exchange offers (or a gem search). */
  openItem(name: string, where: OpenWhere): Promise<OpenResult>;
  /** Shows an item's price history on the app's Currency exchange page. */
  openChart(name: string): Promise<void>;
  /** Opens one of a guide's source pages in the browser. */
  openSource(url: string): Promise<void>;
  /** Opens one of the guides' videos on YouTube, by id. */
  openVideo(id: string): Promise<void>;
  /** Copies a waystone regex (or other short text) to the clipboard. */
  copy(text: string): Promise<void>;
  openFilterDesigner(): Promise<void>;
}
