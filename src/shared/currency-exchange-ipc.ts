/**
 * IPC contract of the currency exchange lookup window: channel names and payload types shared by
 * src/main/currency-exchange.ts, src/preload/currency-exchange.ts and src/renderer/currency-exchange/exchange.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { LookupItem } from '../core/pricing/exchange-lookup';
import type { HistoryRange, PriceHistory } from '../core/pricing/types';

/** IPC channels of the currency exchange window. */
export const CX_IPC = {
  /** invoke: every Currency Exchange item with its price (ExchangeData). */
  load: 'currency-exchange:load',
  /** invoke: an item's price history (PriceHistory or null). */
  history: 'currency-exchange:history',
  /** invoke: opens an item's bulk offers on the trade site (OpenTradeResult). */
  openTrade: 'currency-exchange:open-trade',
  /** send: minimise the window (Escape with nothing to clear). */
  minimize: 'currency-exchange:minimize',
  /** main -> renderer: show this item (a name), e.g. from the dashboard. */
  select: 'currency-exchange:select',
} as const;

export interface ExchangeData {
  /** Every priced Currency Exchange item. Prices are in divine orbs. */
  items: LookupItem[];
  /** Where prices come from, e.g. poe.ninja. */
  source: string;
  /** Trade league the prices are for. */
  league?: string;
  /** Exalted and chaos orbs per divine orb ({ exalted: 263, chaos: 18.3 }). */
  rates: Record<string, number>;
  /** When the prices were fetched (ms since epoch). */
  pricedAt?: number;
  /** Why prices are missing or old, if they are. */
  warning?: string;
}

export interface OpenTradeResult {
  ok: boolean;
  /** Offers the search found. */
  total?: number;
  /** Shown to the user when something went wrong or a fallback was used. */
  message?: string;
}

/** What the window's preload exposes as `window.currencyExchange`. */
export interface CurrencyExchangeBridge {
  /** Prices, reused for a few minutes unless `refresh`. */
  load(refresh?: boolean): Promise<ExchangeData>;
  /** An item's price history (by id) in exalted, chaos or divine orbs. */
  history(id: string, range: HistoryRange, currency: string): Promise<PriceHistory | null>;
  /** Opens the trade site's bulk exchange for the item, paid in exalted or divine orbs. */
  openTrade(id: string): Promise<OpenTradeResult>;
  minimize(): void;
  /** Called with an item name when another part of the app asks to show it. */
  onSelect(callback: (name: string) => void): void;
}
