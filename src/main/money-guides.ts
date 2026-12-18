import { ipcMain, shell } from 'electron';
import { openAppWindow, type AppWindow, type PageHost } from './hosted-page';
import { join } from 'node:path';
import {
  exchangeQuery,
  gemQuery,
  GUIDES,
  GUIDES_CHECKED,
  guideItemNames,
  inlineTradeUrl,
  priceGuideItems,
  searchQuery,
  TIERS,
  type PricedItem,
} from '../core/farming';
import type { PricingContext } from '../core/pricing/types';
import type { ExchangeQuery, SearchQuery } from '../core/trade/types';
import { MONEY_IPC, type MoneyGuidesData, type OpenResult } from '../shared/money-guides-ipc';
import { log } from './logger';

/** Every source page the guides cite: the only URLs openSource will open. */
const SOURCE_URLS = new Set(GUIDES.flatMap((g) => g.sources.map((s) => s.url)));

/**
 * The money making guides: an ordinary desktop window (not an overlay) with
 * farming strategies in tiers, live Currency Exchange prices and trade
 * searches. Trade searches go through the price checker's TradeApi, so they
 * share its rate limiter.
 */
export class MoneyGuides {
  private win: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  private data?: MoneyGuidesData;

  constructor(
    private readonly context: () => Promise<PricingContext>,
    private readonly openFilterDesigner: () => void,
  ) {
    ipcMain.handle(MONEY_IPC.load, (_e, refresh?: boolean) => this.load(refresh === true));
    ipcMain.handle(MONEY_IPC.openLink, (_e, guideId: string, index: number) => this.openLink(guideId, index));
    ipcMain.handle(MONEY_IPC.openItem, (_e, name: string) => this.openItem(name));
    ipcMain.handle(MONEY_IPC.openSource, async (_e, url: string) => {
      if (typeof url === 'string' && SOURCE_URLS.has(url)) await shell.openExternal(url);
    });
    ipcMain.handle(MONEY_IPC.openFilterDesigner, () => this.openFilterDesigner());
  }

  open(): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }
    const win = openAppWindow(this.host, 'moneyGuides', {
      width: 1320,
      height: 900,
      minWidth: 980,
      minHeight: 620,
      title: 'Money Making Guides',
      backgroundColor: '#0d0d10',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/money-guides.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.on('closed', () => (this.win = null));
    // Links in the page open in the browser, never inside the app.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadFile(join(__dirname, '../renderer/money-guides/index.html'));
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

  private async load(refresh: boolean): Promise<MoneyGuidesData> {
    // poe.ninja answers are cached by the market for 15 minutes; a refresh
    // re-reads that cache, so it only fetches again once the data is stale.
    if (this.data && !refresh && Date.now() - (this.data.pricedAt ?? 0) < 5 * 60 * 1000) return this.data;
    const base: MoneyGuidesData = { guides: GUIDES, tiers: TIERS, checked: GUIDES_CHECKED, items: {} };
    const names = guideItemNames();
    let ctx: PricingContext;
    try {
      ctx = await this.context();
    } catch (err) {
      log.warn('Money guides: no trade league', err);
      return { ...base, items: priceGuideItems(names, undefined, undefined, ''), warning: `Couldn't reach the trade site: ${message(err)}` };
    }
    const [catalog, statics] = await Promise.allSettled([
      ctx.market?.catalog ? ctx.market.catalog(ctx.league) : Promise.reject(new Error('no price source')),
      ctx.data.static(),
    ]);
    const warnings: string[] = [];
    if (catalog.status === 'rejected') warnings.push(`Prices are unavailable (${message(catalog.reason)}).`);
    if (statics.status === 'rejected') log.warn('Money guides: trade static data', statics.reason);
    const market = catalog.status === 'fulfilled' ? catalog.value : undefined;
    const data: MoneyGuidesData = {
      ...base,
      league: ctx.league,
      items: priceGuideItems(names, market, statics.status === 'fulfilled' ? statics.value : undefined, ctx.api.baseUrl),
      pricedAt: Date.now(),
    };
    if (market) {
      data.exaltedPerDivine = market.rates.exalted;
      data.chaosPerDivine = market.rates.chaos;
    }
    if (warnings.length) data.warning = warnings.join(' ');
    if (market) this.data = data;
    return data;
  }

  private async openLink(guideId: string, index: number): Promise<OpenResult> {
    const spec = GUIDES.find((g) => g.id === guideId)?.links[index];
    if (!spec) return { ok: false, message: 'That search no longer exists.' };
    const ctx = await this.context();
    if (spec.search) return this.runSearch(ctx, searchQuery(spec.search, ctx.config.trade.listingStatus || 'securable'));
    if (spec.exchange) {
      const ids = await this.tradeIds(ctx, [...spec.exchange.want, ...(spec.exchange.have ?? ['Exalted Orb', 'Divine Orb'])]);
      const want = spec.exchange.want.map((n) => ids.get(n)).filter((id): id is string => !!id);
      const have = (spec.exchange.have ?? ['Exalted Orb', 'Divine Orb']).map((n) => ids.get(n)).filter((id): id is string => !!id);
      if (!want.length || !have.length) return { ok: false, message: 'The trade site doesn\'t list that item for bulk trade.' };
      return this.runExchange(ctx, exchangeQuery(want, have));
    }
    return { ok: false, message: 'Nothing to search.' };
  }

  private async openItem(name: string): Promise<OpenResult> {
    const ctx = await this.context();
    const item: PricedItem | undefined = this.data?.items[name] ?? (await this.load(false)).items[name];
    if (item?.gem) return this.runSearch(ctx, gemQuery(name, ctx.config.trade.listingStatus || 'securable'));
    if (!item?.tradeId) return { ok: false, message: `${name} isn't listed for bulk trade.` };
    // Pay with exalts or divines, whichever the item isn't.
    const have = ['exalted', 'divine', 'chaos'].filter((c) => c !== item.tradeId).slice(0, 2);
    return this.runExchange(ctx, exchangeQuery([item.tradeId], have));
  }

  private async tradeIds(ctx: PricingContext, names: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const statics = await ctx.data.static().catch(() => undefined);
    for (const n of names) {
      const id = statics?.idFor(n) ?? this.data?.items[n]?.tradeId;
      if (id) out.set(n, id);
    }
    return out;
  }

  private async runSearch(ctx: PricingContext, query: SearchQuery): Promise<OpenResult> {
    try {
      const res = await ctx.api.search(ctx.league, query);
      await shell.openExternal(ctx.api.searchPageUrl(ctx.league, res.id));
      return { ok: true, total: res.total };
    } catch (err) {
      log.warn('Money guides: trade search failed', err);
      await shell.openExternal(inlineTradeUrl(ctx.api.baseUrl, ctx.api.realm, ctx.league, 'search', query));
      return { ok: true, message: `The trade API said no (${message(err)}), so the search was opened directly on the site.` };
    }
  }

  private async runExchange(ctx: PricingContext, query: ExchangeQuery): Promise<OpenResult> {
    try {
      const res = await ctx.api.exchange(ctx.league, query);
      await shell.openExternal(ctx.api.exchangePageUrl(ctx.league, res.id));
      return { ok: true, total: res.total };
    } catch (err) {
      log.warn('Money guides: exchange search failed', err);
      await shell.openExternal(inlineTradeUrl(ctx.api.baseUrl, ctx.api.realm, ctx.league, 'exchange', query));
      return { ok: true, message: `The trade API said no (${message(err)}), so the search was opened directly on the site.` };
    }
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
