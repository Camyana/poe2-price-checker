/**
 * IPC contract of the Valuable bases page: channel names and payload types shared by
 * src/main/base-values.ts, src/preload/base-values.ts and src/renderer/base-values/bases.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { BaseKind, BaseLook, BaseQuote } from '../core/pricing/base-values';

/** IPC channels of the Valuable bases page. */
export const BV_IPC = {
  /** invoke: the list as it stands (BaseValuesView); starts pricing what is new or old. */
  load: 'base-values:load',
  /** invoke: prices the valuable ones again now, whatever their age. */
  update: 'base-values:update',
  /** invoke: stops pricing. */
  stop: 'base-values:stop',
  /** invoke: opens a base's search on the trade site, in the browser. */
  openTrade: 'base-values:open-trade',
  /** main -> renderer: the list changed (BaseValuesView). */
  view: 'base-values:view',
} as const;

export interface BaseRow {
  /** checkKey(): kind and base. */
  key: string;
  base: string;
  /** The loot filter's item class, e.g. "Body Armours". */
  itemClass: string;
  kind: BaseKind;
  /** At least this many sockets, or this much quality. */
  min?: number;
  /** The look the player's loot filter gives it. */
  look?: BaseLook;
  /** Not among the filter's valuable bases; the app adds it. */
  unlisted?: boolean;
  icon?: string;
  /** Its prices, highest item level first (0 is any level). No quote: not priced yet, or not worth asking. */
  levels: { level: number; quote?: BaseQuote }[];
}

export interface BaseValuesView {
  rows: BaseRow[];
  /** Trade league the prices are for. */
  league?: string;
  /** The loot filter the list comes from; missing when it is the app's own list. */
  filter?: string;
  /** Exalted and chaos orbs per divine orb. */
  rates: Record<string, number>;
  scan: {
    running: boolean;
    /** The base being priced. */
    current?: string;
    /** Searches left, the current one counted. */
    left: number;
    /** Waiting for trade site room until then (ms since epoch). */
    waitingUntil?: number;
  };
  /** The trade site asked for a break: pricing goes on by itself then (ms since epoch). */
  breakUntil?: number;
  /** Why prices are missing or old, if they are. */
  warning?: string;
}

/** What the page's preload exposes as `window.baseValues`. */
export interface BaseValuesBridge {
  load(): Promise<BaseValuesView>;
  update(): Promise<void>;
  stop(): Promise<void>;
  /** Opens the trade search behind a row's price at an item level. */
  openTrade(key: string, level: number): Promise<void>;
  onView(callback: (view: BaseValuesView) => void): void;
}
