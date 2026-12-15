/**
 * IPC contract of the money making guides window: channel names and payload types shared by
 * src/main/money-guides.ts, src/preload/money-guides.ts and src/renderer/money-guides/guides.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { FarmGuide, PricedItem, TierInfo } from '../core/farming';

/** IPC channels of the money making guides window (all invoke/handle). */
export const MONEY_IPC = {
  load: 'money-guides:load',
  openLink: 'money-guides:open-link',
  openItem: 'money-guides:open-item',
  openSource: 'money-guides:open-source',
  openFilterDesigner: 'money-guides:open-filter-designer',
} as const;

export interface MoneyGuidesData {
  guides: FarmGuide[];
  tiers: TierInfo[];
  /** When the guide text was last checked, e.g. "14 Dec 2026". */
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
}

export interface OpenResult {
  ok: boolean;
  /** Listings or offers the search found. */
  total?: number;
  /** Shown to the user when something went wrong or a fallback was used. */
  message?: string;
}

/** What the window's preload exposes as `window.moneyGuides`. */
export interface MoneyGuidesBridge {
  load(refresh?: boolean): Promise<MoneyGuidesData>;
  /** Runs a guide's trade search (by index in guide.links) and opens it in the browser. */
  openLink(guideId: string, index: number): Promise<OpenResult>;
  /** Opens an item's Currency Exchange offers (or a gem search) in the browser. */
  openItem(name: string): Promise<OpenResult>;
  /** Opens one of a guide's source pages in the browser. */
  openSource(url: string): Promise<void>;
  openFilterDesigner(): Promise<void>;
}
