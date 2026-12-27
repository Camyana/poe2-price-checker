/**
 * IPC contract of the My sales window: channel names and payload types shared by
 * src/main/sales-tracker.ts, src/preload/sales.ts and src/renderer/sales/sales.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { ListedItem } from '../core/pricing/listed-item';
import type { Price } from '../core/pricing/types';
import type { AskingPrice, SaleEvent, SaleLocation, Valuation } from '../core/sales/ledger';
import type { SalesSettings } from '../core/sales/schedule';

/** IPC channels of the sale tracker window. */
export const SALES_IPC = {
  /** invoke: the current view. */
  load: 'sales:load',
  /** main -> window: the view changed. */
  update: 'sales:update',
  setAccount: 'sales:set-account',
  changeSettings: 'sales:change-settings',
  scan: 'sales:scan',
  checkUnpriced: 'sales:check-unpriced',
  checkAll: 'sales:check-all',
  checkOne: 'sales:check-one',
  stop: 'sales:stop',
  detail: 'sales:detail',
  openTrade: 'sales:open-trade',
} as const;

/** Where an item is in the price check queue: 'night' waits for the hours automatic checks run in. */
export type QueueStatus = 'checking' | 'now' | 'night' | undefined;

export interface SaleItemView {
  id: string;
  name?: string;
  baseType: string;
  rarity: string;
  icon?: string;
  stack?: number;
  location: SaleLocation;
  price?: AskingPrice;
  /** The asking price in exalted at today's rates. */
  priceExalted?: number;
  /** The asking price as the app shows prices (divine from 1 div up). */
  priceShown?: Price;
  indexed?: string;
  firstSeen: number;
  goneAt?: number;
  /**
   * Latest price check: `low` is the cheapest other listing, `value` the
   * expected sale price (left out when that check is from before it was
   * worked out as now).
   */
  valuation?: Valuation;
  /** Fewer than 3 others are listed: too few to judge the price by. */
  few?: boolean;
  /**
   * Each price check, oldest first, for the sparkline: the expected sale
   * price (`exalted`, only from checks since it's worked out as now) and the
   * cheapest other listing (`low`), in exalted.
   */
  history: { at: number; exalted?: number; low?: number }[];
  queue: QueueStatus;
}

export interface QueueView {
  /** A check is running or waiting for rate limit room. */
  running: boolean;
  /** Checked so far in this run, and how many the run has. */
  done: number;
  total: number;
  /** Waiting for the hours automatic checks run in. */
  tonight: number;
  /** When automatic checks next run (ms); missing while they may run now, and when they're off. */
  nightAt?: number;
  /** Stopped by the player: automatic checks wait until `nightAt`. */
  held?: boolean;
  /** Paused for the trade site's rate limit until (ms). */
  waitingUntil?: number;
}

export interface ScanView {
  running: boolean;
  at?: number;
  error?: string;
  /** Listings fetched so far in the running scan, of how many. */
  done?: number;
  total?: number;
  /** Not every listing could be found (an account with very many). */
  partial?: boolean;
  /** The last look was put off for the trade site's rate limit until then (ms). */
  retryAt?: number;
}

export interface SalesView {
  account: string;
  league?: string;
  settings: SalesSettings;
  items: SaleItemView[];
  /** Newest first. */
  log: SaleEvent[];
  scan: ScanView;
  queue: QueueView;
  /** Currency art by currency id. */
  currencyIcons: Record<string, string>;
  exaltedPerDivine?: number;
  /** Why something isn't working (no league, trade site down...). */
  warning?: string;
}

export interface SaleDetail {
  item?: ListedItem;
  /** The text the price check was run on, for checking what was searched. */
  text?: string;
}

/** What the window's preload exposes as `window.sales`. */
export interface SalesBridge {
  load(): Promise<SalesView>;
  onUpdate(listener: (view: SalesView) => void): void;
  setAccount(account: string): Promise<SalesView>;
  /** Changes some of the settings; the new view follows as an update. */
  changeSettings(change: Partial<SalesSettings>): Promise<void>;
  scan(): Promise<void>;
  checkUnpriced(): Promise<void>;
  checkAll(): Promise<void>;
  checkOne(id: string): Promise<void>;
  stop(): Promise<void>;
  detail(id: string): Promise<SaleDetail>;
  /** Opens the item's comparison search on the trade site. */
  openTrade(id: string): Promise<void>;
}
