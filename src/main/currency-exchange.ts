import { ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { exchangeQuery, gemQuery, inlineTradeUrl } from '../core/farming';
import type { LookupItem } from '../core/pricing/exchange-lookup';
import type { HistoryRange, PriceHistory, PricingContext } from '../core/pricing/types';
import type { ExchangeQuery, SearchQuery } from '../core/trade/types';
import { CX_IPC, type ExchangeData, type OpenTradeResult } from '../shared/currency-exchange-ipc';
import { openAppWindow, type AppWindow, type PageHost } from './hosted-page';
import { log } from './logger';
import { pageQuery } from './page-query';

/** How long a price list is reused before the market is asked again (it caches poe.ninja for 15 minutes). */
const REUSE_MS = 5 * 60 * 1000;
const RANGES: HistoryRange[] = ['7d', '24h'];
const CURRENCIES = ['exalted', 'chaos', 'divine'];

/**
 * The currency exchange lookup: an ordinary desktop window (not an overlay)
 * to look up what any Currency Exchange item is worth, in exalted, chaos or
 * divine orbs, with its price history and a converter. Prices are
 * poe.ninja's, through the price checker's market and league, so it shares
 * their cache; trade searches go through its TradeApi and rate limiter.
 */
export class CurrencyExchangeWindow {
  private win: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  private data?: ExchangeData;
  private loading?: Promise<ExchangeData>;

  constructor(
    private readonly context: () => Promise<PricingContext>,
    private readonly openExternal: (url: string) => Promise<void> = (url) => shell.openExternal(url),
  ) {
    ipcMain.handle(CX_IPC.load, (_e, refresh?: boolean) => this.load(refresh === true));
    ipcMain.handle(CX_IPC.history, (_e, id: unknown, range: unknown, currency: unknown) => this.history(id, range, currency));
    ipcMain.handle(CX_IPC.openTrade, (_e, id: unknown) => this.openTrade(id));
    ipcMain.on(CX_IPC.minimize, (e) => {
      if (this.win && !this.win.isDestroyed() && e.sender === this.win.webContents) this.win.minimize();
    });
  }

  /** Opens (or brings up) the window; with a name, shows that item. */
  open(select?: string): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      if (select) this.win.webContents.send(CX_IPC.select, select);
      return this.win;
    }
    const win = openAppWindow(this.host, 'currencyExchange', {
      width: 1240,
      height: 820,
      minWidth: 960,
      minHeight: 600,
      title: 'Currency Exchange',
      backgroundColor: '#0d0d10',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/currency-exchange.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.on('closed', () => (this.win = null));
    // Links in the page open in the browser, never inside the app.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    if (select) win.webContents.once('did-finish-load', () => win.webContents.send(CX_IPC.select, select));
    void win.loadFile(join(__dirname, '../renderer/currency-exchange/index.html'), pageQuery());
    this.win = win;
    return win;
  }

  /** Hotkey behaviour: bring the window up, or minimise it if it is already in front. */
  toggle(): void {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible() && this.win.isFocused()) {
      this.win.minimize();
      return;
    }
    this.open();
  }

  openDevTools(): void {
    this.open().webContents.openDevTools({ mode: 'detach' });
  }

  private load(refresh: boolean): Promise<ExchangeData> {
    if (this.data && !refresh && Date.now() - (this.data.pricedAt ?? 0) < REUSE_MS) return Promise.resolve(this.data);
    this.loading ??= this.fetch().finally(() => (this.loading = undefined));
    return this.loading;
  }

  private async fetch(): Promise<ExchangeData> {
    const empty = (warning: string, league?: string): ExchangeData =>
      this.data ? { ...this.data, warning: `${warning} Showing the last prices.` } : { items: [], source: 'poe.ninja', rates: {}, warning, ...(league ? { league } : {}) };
    let ctx: PricingContext;
    try {
      ctx = await this.context();
    } catch (err) {
      log.warn('Currency exchange: no trade league', err);
      return empty(`Couldn't reach the trade site to pick a league (${message(err)}).`);
    }
    const market = ctx.market;
    if (!market?.catalog) return empty('No Currency Exchange price source is set up.', ctx.league);
    try {
      // The trade site's own list names and draws any item poe.ninja sends without.
      const [catalog, statics] = await Promise.all([market.catalog(ctx.league), ctx.data.static().catch(() => undefined)]);
      const items: LookupItem[] = catalog.items.map((entry) => {
        const name = entry.name !== entry.id ? entry.name : (statics?.nameFor(entry.id) ?? entry.name);
        const item: LookupItem = { id: entry.id, name, type: entry.type, value: entry.value };
        const image = entry.image ?? statics?.imageFor(entry.id);
        if (image) item.icon = /^(https?|data):/.test(image) ? image : ctx.api.baseUrl + image;
        if (entry.volume !== undefined) item.volume = entry.volume;
        if (entry.change !== undefined) item.change = entry.change;
        if (entry.trend) item.trend = entry.trend;
        if (entry.pair) item.pair = entry.pair;
        return item;
      });
      if (!items.length) throw new Error('no items in the answer');
      this.data = { items, source: market.name, league: ctx.league, rates: catalog.rates, pricedAt: Date.now() };
      return this.data;
    } catch (err) {
      log.warn('Currency exchange: prices unavailable', err);
      return empty(`Couldn't load prices from ${market.name} (${message(err)}).`, ctx.league);
    }
  }

  /** The item the renderer named, from the list it was given: never a free-form id. */
  private item(id: unknown): LookupItem | undefined {
    return typeof id === 'string' ? this.data?.items.find((i) => i.id === id) : undefined;
  }

  private async history(id: unknown, range: unknown, currency: unknown): Promise<PriceHistory | null> {
    const item = this.item(id);
    if (!item || !RANGES.includes(range as HistoryRange) || typeof currency !== 'string' || !CURRENCIES.includes(currency)) return null;
    try {
      const ctx = await this.context();
      const history = await ctx.market?.history(ctx.league, { id: item.id, name: item.name, group: item.type, range: range as HistoryRange, currency });
      return history ?? null;
    } catch (err) {
      log.warn(`Currency exchange: no ${range} history for ${item.name}`, err);
      return null;
    }
  }

  private async openTrade(id: unknown): Promise<OpenTradeResult> {
    const item = this.item(id);
    if (!item) return { ok: false, message: 'That item is no longer on the list. Refresh prices and try again.' };
    let ctx: PricingContext;
    try {
      ctx = await this.context();
    } catch (err) {
      return { ok: false, message: `Couldn't reach the trade site (${message(err)}).` };
    }
    // Lineage support gems have no bulk id: search them by name instead.
    if (item.type === 'LineageSupportGems') return this.runSearch(ctx, gemQuery(item.name, ctx.config.trade.listingStatus || 'securable'));
    const statics = await ctx.data.static().catch(() => undefined);
    const tradeId = statics?.idFor(item.name) ?? item.id;
    // Paid in exalted or divine orbs, whichever the item isn't (chaos for those two).
    const have = ['exalted', 'divine', 'chaos'].filter((c) => c !== tradeId).slice(0, 2);
    return this.runExchange(ctx, exchangeQuery([tradeId], have));
  }

  private async runSearch(ctx: PricingContext, query: SearchQuery): Promise<OpenTradeResult> {
    try {
      const res = await ctx.api.search(ctx.league, query);
      await this.openExternal(ctx.api.searchPageUrl(ctx.league, res.id));
      return { ok: true, total: res.total };
    } catch (err) {
      log.warn('Currency exchange: trade search failed', err);
      await this.openExternal(inlineTradeUrl(ctx.api.baseUrl, ctx.api.realm, ctx.league, 'search', query));
      return { ok: true, message: `The trade API said no (${message(err)}), so the search was opened directly on the site.` };
    }
  }

  private async runExchange(ctx: PricingContext, query: ExchangeQuery): Promise<OpenTradeResult> {
    try {
      const res = await ctx.api.exchange(ctx.league, query);
      await this.openExternal(ctx.api.exchangePageUrl(ctx.league, res.id));
      return { ok: true, total: res.total };
    } catch (err) {
      log.warn('Currency exchange: exchange search failed', err);
      await this.openExternal(inlineTradeUrl(ctx.api.baseUrl, ctx.api.realm, ctx.league, 'exchange', query));
      return { ok: true, message: `The trade API said no (${message(err)}), so the search was opened directly on the site.` };
    }
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
