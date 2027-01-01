import { app, ipcMain, shell } from 'electron';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inlineTradeUrl } from '../core/farming';
import { defaultBases } from '../core/pricing/base-value-lists';
import { baseQuery, BaseValueScan, TradeSiteBreak, type BaseScanOptions } from '../core/pricing/base-value-scan';
import { checkKey, dueSearches, quoteKey, type BaseCheck, type BaseQuotes } from '../core/pricing/base-values';
import type { PricingContext } from '../core/pricing/types';
import { TradeApiError } from '../core/trade/trade-api';
import { BV_IPC, type BaseRow, type BaseValuesView } from '../shared/base-values-ipc';
import type { FilterBases } from './filter-tier';
import { openAppWindow, type AppWindow, type PageHost } from './hosted-page';
import { log } from './logger';
import { pageQuery } from './page-query';

/** Prices older than this are dropped from the file when it is read (ms). */
const FORGET_MS = 14 * 24 * 3_600_000;
/** No more pricing for this long after the trade site refused a search, or for as long as it asked if that is longer (ms). */
const BREAK_MS = 60 * 60_000;

interface PriceFile {
  version: 1;
  leagues: Record<string, BaseQuotes>;
}

/**
 * The Valuable bases page: what the white bases the loot filter calls
 * valuable sell for, Exceptional and plain (core/pricing/base-values.ts).
 * Opening it prices what is new or has got old, in the background, through
 * the price checker's trade client; it goes on while other pages show. The
 * prices are kept in valuable-bases.json in the settings folder.
 */
export class BaseValuesWindow {
  private win: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  private readonly path = join(app.getPath('userData'), 'valuable-bases.json');
  private readonly file: PriceFile;
  private readonly scan: BaseValueScan;
  private writing = Promise.resolve();
  private league?: string;
  private rates: Record<string, number> = {};
  private checks: BaseCheck[] = [];
  private filter?: string;
  private warning?: string;
  private state: BaseValuesView['scan'] = { running: false, left: 0 };
  private stopRequested = false;
  /** Stop was pressed: opening the page doesn't start again by itself. */
  private paused = false;
  /** The trade site asked for a break: no pricing until then (ms since epoch). */
  private breakUntil = 0;

  constructor(
    private readonly context: () => Promise<PricingContext>,
    /** The valuable bases of the loot filter picked in the game. */
    private readonly filterBases: () => FilterBases | { problem: string },
    private readonly openExternal: (url: string) => Promise<void> = (url) => shell.openExternal(url),
    options: BaseScanOptions = {},
  ) {
    this.file = readPrices(this.path);
    this.scan = new BaseValueScan(options);
    ipcMain.handle(BV_IPC.load, () => this.load());
    ipcMain.handle(BV_IPC.update, () => {
      this.paused = false;
      void this.price(true);
    });
    ipcMain.handle(BV_IPC.stop, () => {
      this.paused = true;
      this.stopRequested = true;
    });
    ipcMain.handle(BV_IPC.openTrade, (_e, key: unknown, level: unknown) => this.openTrade(key, level));
  }

  open(): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }
    const win = openAppWindow(this.host, 'baseValues', {
      width: 1100,
      height: 820,
      minWidth: 860,
      minHeight: 560,
      title: 'Valuable bases',
      backgroundColor: '#0d0d10',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/base-values.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.on('closed', () => (this.win = null));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadFile(join(__dirname, '../renderer/base-values/index.html'), pageQuery());
    this.win = win;
    return win;
  }

  openDevTools(): void {
    this.open().webContents.openDevTools({ mode: 'detach' });
  }

  private async load(): Promise<BaseValuesView> {
    if (!this.state.running) {
      await this.refresh();
      if (dueSearches(this.checks, this.quotes(), Date.now()).length) void this.price(false);
    }
    return this.view();
  }

  private onBreak(): boolean {
    return Date.now() < this.breakUntil;
  }

  /** Reads the filter, the league and the currency rates again. */
  private async refresh(): Promise<void> {
    const found = this.filterBases();
    const own = 'checks' in found && found.checks.length > 0;
    this.checks = own ? found.checks : defaultBases();
    this.filter = own ? found.name : undefined;
    this.warning = undefined;
    try {
      const ctx = await this.context();
      this.league = ctx.league;
      if (ctx.market) this.rates = (await ctx.market.rates(ctx.league)).rates;
    } catch (err) {
      log.warn('Valuable bases: no league or currency rates', err);
      this.warning = `Couldn't get the league and currency rates (${message(err)}).`;
    }
  }

  private quotes(): BaseQuotes {
    return this.league ? (this.file.leagues[this.league] ??= {}) : {};
  }

  /** Prices what is due; `asked` when the player pressed Update prices. */
  private async price(asked: boolean): Promise<void> {
    if (this.state.running || this.paused || this.onBreak()) return;
    this.state = { running: true, left: 0 };
    this.stopRequested = false;
    this.push();
    try {
      if (asked) await this.refresh();
      if (this.warning || !this.league) return;
      const league = this.league;
      await this.scan.run(
        this.checks,
        async () => {
          const ctx = await this.context();
          // The prices are kept by league: a new one (the settings changed) starts its own list.
          if (ctx.league !== league) this.stopRequested = true;
          return ctx;
        },
        {
          quotes: this.quotes(),
          stopped: () => this.stopRequested,
          onStart: ({ check }, left) => {
            this.state = { running: true, current: check.base, left };
            this.push();
          },
          onWait: (until) => {
            this.state = { ...this.state, waitingUntil: until };
            this.push();
          },
          onQuote: () => {
            this.save();
            this.push();
          },
          onError: ({ check, level }, err) =>
            log.warn(`Valuable bases: ${quoteKey(check, level)} failed`, err, err instanceof TradeApiError ? err.info : ''),
        },
        asked,
      );
    } catch (err) {
      log.warn('Valuable bases: pricing stopped', err);
      if (err instanceof TradeSiteBreak) {
        const ms = Math.max(BREAK_MS, err.askedMs ?? 0);
        this.breakUntil = Date.now() + ms;
        setTimeout(() => void this.load().then(() => this.push()), ms + 1_000).unref();
      } else this.warning = `Pricing stopped: ${message(err)}`;
    } finally {
      this.state = { running: false, left: 0 };
      this.push();
    }
  }

  private view(): BaseValuesView {
    const quotes = this.quotes();
    const icons = new Map<string, string>();
    const rows: BaseRow[] = this.checks.map((check) => {
      const row: BaseRow = {
        key: checkKey(check),
        base: check.base,
        itemClass: check.itemClass,
        kind: check.kind,
        levels: check.levels.map((level) => {
          const quote = quotes[quoteKey(check, level)];
          if (quote?.icon) icons.set(check.base, quote.icon);
          return quote ? { level, quote } : { level };
        }),
      };
      if (check.min !== undefined) row.min = check.min;
      if (check.look) row.look = check.look;
      if (check.unlisted) row.unlisted = true;
      return row;
    });
    // One base's art serves all its rows: a search with nothing listed brings none.
    for (const row of rows) {
      const icon = icons.get(row.base);
      if (icon) row.icon = icon;
    }
    const view: BaseValuesView = { rows, rates: this.rates, scan: this.state };
    if (this.league) view.league = this.league;
    if (this.filter) view.filter = this.filter;
    if (this.warning) view.warning = this.warning;
    if (this.onBreak()) view.breakUntil = this.breakUntil;
    return view;
  }

  private push(): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(BV_IPC.view, this.view());
  }

  private save(): void {
    const text = JSON.stringify(this.file) + '\n';
    this.writing = this.writing.then(() => writeFile(this.path, text, 'utf8')).catch((err) => log.warn('Could not save the base prices', err));
  }

  /** Opens the search itself (a ?q= address), so it costs no request and never expires. */
  private async openTrade(key: unknown, level: unknown): Promise<void> {
    const check = this.checks.find((c) => checkKey(c) === key);
    if (!check || typeof level !== 'number' || !check.levels.includes(level)) return;
    const ctx = await this.context();
    const query = baseQuery(check, level, ctx.league, ctx.config.trade.listingStatus);
    await this.openExternal(inlineTradeUrl(ctx.api.baseUrl, ctx.api.realm, ctx.league, 'search', query));
  }
}

/** The saved prices without the forgotten ones; empty when there is no file or it can't be read. */
function readPrices(path: string): PriceFile {
  const out: PriceFile = { version: 1, leagues: {} };
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8')) as Partial<PriceFile>;
    const oldest = Date.now() - FORGET_MS;
    for (const [league, quotes] of Object.entries(saved.leagues ?? {})) {
      const kept = Object.entries(quotes).filter(([, q]) => typeof q?.at === 'number' && q.at > oldest && typeof q.listed === 'number');
      if (kept.length) out.leagues[league] = Object.fromEntries(kept);
    }
  } catch {
    // No prices yet.
  }
  return out;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
