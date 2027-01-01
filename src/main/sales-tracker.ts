import { app, ipcMain, powerMonitor, shell } from 'electron';
import { openAppWindow, type AppWindow, type PageHost } from './hosted-page';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseItem } from '../core/item/parser';
import { bundledModDatabase } from '../core/mods/load';
import { convert, type MarketRates } from '../core/pricing/currency-market';
import { EXPECTED_FROM } from '../core/pricing/estimate';
import { listedItem } from '../core/pricing/listed-item';
import { displayPrice, toExalted } from '../core/pricing/normalize';
import type { PriceChecker } from '../core/pricing/price-checker';
import type { PricingContext } from '../core/pricing/types';
import { itemTextFromListing } from '../core/sales/item-text';
import {
  addValuation,
  applyScan,
  emptyBook,
  enqueue,
  latestValuation,
  listedIds,
  prune,
  unpriced,
  VALUATION_VERSION,
  type SaleBook,
  type SaleRecord,
  type Valuation,
} from '../core/sales/ledger';
import { scanAccount } from '../core/sales/scan';
import { changeSettings, checksOpen, inCheckedTabs, nextChecksOpen, skippedTabs, syncAutoQueue } from '../core/sales/schedule';
import { valuationFrom } from '../core/sales/valuation';
import { userActivity } from '../core/trade/activity';
import { RateLimitWaitError } from '../core/trade/rate-limiter';
import { TradeApiError, type TradeApi } from '../core/trade/trade-api';
import { SALES_IPC, type QueueStatus, type SaleDetail, type SaleItemView, type SalesView, type ScanView } from '../shared/sales-ipc';
import type { ConfigStore } from './config-store';
import { log } from './logger';
import { pageQuery } from './page-query';

/** Share of each trade rate limit window the tracker leaves free for the player's own checks, and while they're away. */
const DAY_RESERVE = 0.35;
const NIGHT_RESERVE = 0.1;
/**
 * The queue's next price check and a scheduled look at the listings wait
 * this long after the player's own last price check, so they never queue in
 * front of the next one (the trade site takes over a second per request).
 */
const QUIET_AFTER_CHECK_MS = 30_000;
/** Away: inside the set hours, and no price check, key or mouse for this long. */
const NIGHT_IDLE_MS = 10 * 60 * 1000;
/** Pause between two price checks of the queue, on top of waiting for rate limit room. */
const DAY_GAP_MS = 6_000;
const NIGHT_GAP_MS = 2_000;
/** After the trade site says slow down. */
const BACKOFF_MS = 90_000;
/** A price check older than this is redone when an item comes back on sale. */
const STALE_MS = 24 * 3600 * 1000;
/** The first automatic look at the listings, after the app starts. */
const FIRST_SCAN_MS = 90_000;
/** Before the set hours' price checks, look at the listings again if the last look is older than this. */
const NIGHT_RESCAN_MS = 15 * 60 * 1000;
/**
 * A look at the listings is a few requests every half hour, so on the
 * 6-hour limit it leaves only this share free (the queue leaves its full
 * reserve): the player's price checks of the evening can't stop it.
 */
const SCAN_LONG_RESERVE = 0.1;
/**
 * A look at the listings that would wait longer than this for rate limit
 * room gives up and tries again once there is room, saying so, instead of
 * spinning (2026-12-15: it showed "checking for changes" for 10+ minutes).
 */
const SCAN_MAX_WAIT_MS = 60_000;
/** After a look failed for another reason, the next automatic try. */
const SCAN_RETRY_MS = 5 * 60 * 1000;
/** After Stop, automatic checks wait this long (or until their settings are changed). */
const STOP_HOLD_MS = 12 * 3600 * 1000;

interface SalesFile {
  version: 1;
  /** By league and account: "League|name#1234". */
  books: Record<string, SaleBook>;
}

class Stopped extends Error {}

/** The look at the listings would wait too long for rate limit room. */
class ScanDeferred extends Error {
  constructor(readonly waitMs: number) {
    super('rate limit');
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The sale tracker: what the player has listed on the trade site, where and for how
 * much, a log of what changed (listed, gone, back, repriced, moved), and a
 * price check of each item against everyone else's listings.
 *
 * It looks at the listings every `sales.scanMinutes` with the trade site's
 * seller account filter. New items are price checked in the hours set (or
 * right away with `sales.overnight` off, or when asked to; never by itself
 * with `sales.autoCheck` off), one at a time, through the price overlay's own
 * trade client so they share its rate limiter, and only while a share of
 * every limit window is free. core/sales/schedule.ts says what is due when.
 */
export class SalesTracker {
  private win: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  private readonly path = join(app.getPath('userData'), 'sales.json');
  private file: SalesFile = { version: 1, books: {} };
  private league?: string;
  private scanView: ScanView = { running: false };
  private queue = { running: false, done: 0, current: undefined as string | undefined, waitingUntil: undefined as number | undefined };
  private stopRequested = false;
  /** No automatic look at the listings before this (ms): it was deferred or failed. */
  private scanRetryAt = 0;
  /** No automatic price checks before this (ms): the player pressed Stop. */
  private holdUntil = 0;
  private rates?: { at: number; league: string; rates: MarketRates };
  private icons: Record<string, string> = {};
  private warning?: string;
  private saveTimer?: NodeJS.Timeout;
  private pushTimer?: NodeJS.Timeout;
  private tick?: NodeJS.Timeout;

  constructor(
    private readonly store: ConfigStore,
    private readonly checker: () => PriceChecker,
    /** Scan and work the queue by itself (off in e2e runs). */
    auto = true,
  ) {
    this.load();
    ipcMain.handle(SALES_IPC.load, () => this.refreshView());
    ipcMain.handle(SALES_IPC.setAccount, (_e, account: unknown) => this.setAccount(account));
    ipcMain.handle(SALES_IPC.changeSettings, (_e, change: unknown) => this.changeSettings(change));
    ipcMain.handle(SALES_IPC.scan, () => void this.scan(true));
    ipcMain.handle(SALES_IPC.checkUnpriced, () => this.ask((b) => inCheckedTabs(b, unpriced(b), this.config)));
    ipcMain.handle(SALES_IPC.checkAll, () => this.ask((b) => inCheckedTabs(b, listedIds(b), this.config)));
    ipcMain.handle(SALES_IPC.checkOne, (_e, id: unknown) => this.ask(() => (typeof id === 'string' ? [id] : []), true));
    ipcMain.handle(SALES_IPC.stop, () => this.stop());
    ipcMain.handle(SALES_IPC.detail, (_e, id: unknown) => this.detail(String(id)));
    ipcMain.handle(SALES_IPC.openTrade, (_e, id: unknown) => this.openTrade(String(id)));
    if (auto) {
      setTimeout(() => this.config.scanMinutes > 0 && void this.scan(), FIRST_SCAN_MS);
      this.tick = setInterval(() => void this.onTick(), 60_000);
    }
  }

  private get config() {
    return this.store.get().sales;
  }

  open(): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }
    const win = openAppWindow(this.host, 'sales', {
      width: 1280,
      height: 860,
      minWidth: 900,
      minHeight: 560,
      title: 'My Sales',
      backgroundColor: '#0d0d10',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/sales.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.on('closed', () => (this.win = null));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadFile(join(__dirname, '../renderer/sales/index.html'), pageQuery());
    this.win = win;
    // Opening the window looks for changes, unless that was done a moment ago or is only done by hand.
    const book = this.book();
    if (this.config.account && this.config.scanMinutes > 0 && (!book?.lastScan || Date.now() - book.lastScan > 3 * 60 * 1000) && Date.now() >= this.scanRetryAt) void this.scan();
    return win;
  }

  openDevTools(): void {
    this.open().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    if (this.tick) clearInterval(this.tick);
    this.saveNow();
  }

  /* ---------- storage ---------- */

  private load(): void {
    if (!existsSync(this.path)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as SalesFile;
      if (parsed?.version === 1 && parsed.books) this.file = parsed;
    } catch (err) {
      log.error(`Could not read ${this.path}; starting a new sales log`, err);
    }
  }

  private save(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), 2_000);
  }

  private saveNow(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    try {
      const temp = `${this.path}.tmp`;
      writeFileSync(temp, JSON.stringify(this.file) + '\n', 'utf8');
      renameSync(temp, this.path);
    } catch (err) {
      log.warn('Could not save the sales log', err);
    }
  }

  private key(account: string, league: string): string {
    return `${league}|${account.toLowerCase()}`;
  }

  /** The book for the configured account in the current league, made if needed. */
  private book(create = false): SaleBook | undefined {
    const account = this.config.account;
    if (!account || !this.league) return undefined;
    const key = this.key(account, this.league);
    let book = this.file.books[key];
    if (!book && create) book = this.file.books[key] = emptyBook(account, this.league);
    return book;
  }

  private async context(): Promise<PricingContext> {
    const ctx = await this.checker().context();
    this.league = ctx.league;
    return ctx;
  }

  /* ---------- scanning ---------- */

  private reserve(): number {
    return this.away() ? NIGHT_RESERVE : DAY_RESERVE;
  }

  /** In the hours set for price checks, with nobody at the PC: the hours may well be set for the day. */
  private away(): boolean {
    return this.config.overnight && this.autoOpen() && userActivity.idleMs() >= NIGHT_IDLE_MS && powerMonitor.getSystemIdleTime() * 1000 >= NIGHT_IDLE_MS;
  }

  /** Whether automatic price checks may run now. */
  private autoOpen(): boolean {
    return Date.now() >= this.holdUntil && checksOpen(this.config, new Date());
  }

  /** The item to check next: what the player asked for first, then automatic checks while they may run. */
  private nextId(book: SaleBook): string | undefined {
    return book.queue.now[0] ?? (this.autoOpen() ? book.queue.night[0] : undefined);
  }

  /**
   * Waits for the queue's share of rate limit room, and until the player's own
   * price checks have been quiet a while, showing the wait in the window's dock.
   */
  private async waitForRoom(api: TradeApi, bucket: 'search' | 'fetch'): Promise<void> {
    for (;;) {
      if (this.stopRequested) throw new Stopped();
      const wait = Math.max(api.roomWait(bucket, this.reserve()), userActivity.holdMs(QUIET_AFTER_CHECK_MS));
      if (wait <= 0) break;
      this.queue.waitingUntil = Date.now() + wait;
      this.push();
      await sleep(Math.min(wait, 15_000));
    }
    if (this.queue.waitingUntil) {
      this.queue.waitingUntil = undefined;
      this.push();
    }
  }

  /**
   * Waits for the scan's share of rate limit room, or gives up when that
   * would take long. A scan already running pauses while the player price checks.
   */
  private async waitForScanRoom(api: TradeApi, bucket: 'search' | 'fetch'): Promise<void> {
    const reserve = this.reserve();
    for (;;) {
      const wait = api.roomWait(bucket, reserve, Math.min(reserve, SCAN_LONG_RESERVE));
      if (wait > SCAN_MAX_WAIT_MS) throw new ScanDeferred(wait);
      const pause = Math.max(wait, userActivity.holdMs(0));
      if (pause <= 0) return;
      await sleep(pause);
    }
  }

  /** Looks at everything the account has on sale and logs what changed. */
  async scan(manual = false): Promise<void> {
    const account = this.config.account;
    if (!account || this.scanView.running) return;
    if (!manual && Date.now() < this.scanRetryAt) return;
    // The player is price checking: the next minute's tick starts it once they've been quiet a while.
    if (!manual && userActivity.holdMs(QUIET_AFTER_CHECK_MS) > 0) return;
    const previous = this.scanView;
    this.scanView = { running: true, at: previous.at };
    this.push();
    try {
      const ctx = await this.context();
      const api = ctx.api;
      const result = await scanAccount(account, {
        search: (q) => api.search(ctx.league, q),
        fetch: (id, ids) => api.fetch(id, ids),
        before: (bucket) => this.waitForScanRoom(api, bucket),
        progress: (done, total) => {
          this.scanView = { ...this.scanView, done, total };
          this.push();
        },
      });
      // The account was changed while this scan ran: its listings aren't the new account's.
      if (this.config.account !== account) {
        this.scanView = { running: false };
        this.push();
        return;
      }
      const book = this.book(true)!;
      const now = Date.now();
      const outcome = applyScan(book, result.listings, now, { complete: result.complete, completeSlices: result.completeSlices });
      const needs = outcome.fresh.filter((id) => needsCheck(book.items[id]));
      enqueue(book, needs, 'night');
      syncAutoQueue(book, this.config, now);
      this.scanView = { running: false, at: now };
      this.scanRetryAt = 0;
      if (!result.complete) this.scanView.partial = true;
      this.warning = undefined;
      if (outcome.events.length) log.info(`Sales: ${outcome.events.length} change(s) to ${account}'s listings`);
      this.save();
      void this.runQueue();
    } catch (err) {
      if (err instanceof ScanDeferred) {
        this.scanRetryAt = Date.now() + err.waitMs;
        const at = new Date(this.scanRetryAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        log.info(`Sales: rate limit nearly used; next look at ${at}`);
        this.scanView = { running: false, at: previous.at, error: `The trade site's limit is nearly used up, so the next look is at ${at}.`, retryAt: this.scanRetryAt };
      } else {
        log.warn('Sales: looking at the listings failed', err);
        this.scanRetryAt = Date.now() + SCAN_RETRY_MS;
        this.scanView = { running: false, at: previous.at, error: message(err) };
      }
    }
    this.push();
  }

  /** Every minute: the scheduled look at the listings, and the price checks that are due. */
  private async onTick(): Promise<void> {
    if (!this.config.account) return;
    // The league comes with the first look at the listings, which "only by hand" leaves out.
    if (!this.league) await this.context().catch(() => undefined);
    const book = this.book();
    if (book && syncAutoQueue(book, this.config, Date.now())) {
      this.save();
      this.push();
    }
    const due = this.config.scanMinutes > 0 && (!book?.lastScan || Date.now() - book.lastScan >= this.config.scanMinutes * 60_000);
    const work = !!book && !this.queue.running && !!this.nextId(book);
    // Before the set hours' checks, a fresh look, so items sold since the last one aren't checked.
    const stale = this.config.overnight && this.config.scanMinutes > 0 && !!book?.lastScan && Date.now() - book.lastScan > NIGHT_RESCAN_MS;
    if (Date.now() >= this.scanRetryAt && (due || (work && stale))) await this.scan();
    else if (work) void this.runQueue();
  }

  /* ---------- price checks ---------- */

  private async ask(pick: (book: SaleBook) => string[], front = false): Promise<void> {
    if (!this.league) await this.context().catch(() => undefined);
    const book = this.book();
    if (!book) return;
    this.stopRequested = false;
    enqueue(book, pick(book), 'now', front);
    this.save();
    this.push();
    void this.runQueue();
  }

  /** Drops what the player asked for. Automatic checks keep their place and wait. */
  private stop(): void {
    const book = this.book();
    if (!book) return;
    book.queue.now = [];
    this.holdUntil = Date.now() + STOP_HOLD_MS;
    if (this.queue.running) this.stopRequested = true;
    syncAutoQueue(book, this.config, Date.now());
    this.save();
    this.push();
  }

  private changeSettings(change: unknown): void {
    const before = { ...this.config };
    const next = changeSettings(before, change);
    // Switched on or given new hours: a Stop from before no longer holds.
    const replanned = (['autoCheck', 'overnight', 'nightStart', 'nightEnd'] as const).some((k) => next[k] !== before[k]);
    if (replanned) this.holdUntil = 0;
    Object.assign(this.config, next);
    this.store.save();
    const book = this.book();
    if (book) {
      // A tab just left out also leaves the run the player started.
      book.queue.now = inCheckedTabs(book, book.queue.now, { skipTabs: next.skipTabs.filter((t) => !skippedTabs(before).includes(t)) });
      syncAutoQueue(book, this.config, Date.now());
      const more = !!this.nextId(book);
      this.stopRequested = this.queue.running && !more;
      if (more) void this.runQueue();
      this.save();
    }
    this.push();
  }

  private async setAccount(raw: unknown): Promise<SalesView> {
    const account = typeof raw === 'string' ? raw.trim().slice(0, 64) : '';
    this.config.account = account;
    this.store.save();
    this.scanView = { running: false };
    if (account) void this.scan();
    return this.refreshView();
  }

  /** Works through the queue until nothing in it may run now. */
  private async runQueue(): Promise<void> {
    if (this.queue.running) return;
    this.queue.running = true;
    this.queue.done = 0;
    this.stopRequested = false;
    this.push();
    try {
      for (;;) {
        if (this.stopRequested) break;
        const book = this.book();
        if (!book) break;
        prune(book, Date.now());
        const id = this.nextId(book);
        if (!id) break;
        const rec = book.items[id];
        this.queue.current = id;
        this.push();
        try {
          const ctx = await this.context();
          await this.waitForRoom(ctx.api, 'search');
          await this.waitForRoom(ctx.api, 'fetch');
          const valuation = rec ? await this.value(rec, ctx) : undefined;
          if (valuation) addValuation(book, id, valuation);
          this.dequeue(book, id);
          this.queue.done++;
        } catch (err) {
          if (err instanceof Stopped) break;
          if (err instanceof RateLimitWaitError || (err instanceof TradeApiError && err.status === 429)) {
            log.info('Sales: trade rate limit reached; waiting before the next price check');
            this.queue.waitingUntil = Date.now() + BACKOFF_MS;
            this.push();
            await sleep(BACKOFF_MS);
            this.queue.waitingUntil = undefined;
            continue;
          }
          log.warn(`Sales: price check of ${rec?.name ?? rec?.baseType ?? id} failed`, err);
          addValuation(book, id, { at: Date.now(), matches: 0, error: message(err) });
          this.dequeue(book, id);
          this.queue.done++;
        }
        this.queue.current = undefined;
        this.save();
        this.push();
        await sleep(this.away() ? NIGHT_GAP_MS : DAY_GAP_MS);
      }
    } finally {
      this.queue.running = false;
      this.queue.current = undefined;
      this.queue.waitingUntil = undefined;
      this.stopRequested = false;
      this.save();
      this.push();
    }
  }

  private dequeue(book: SaleBook, id: string): void {
    book.queue.now = book.queue.now.filter((x) => x !== id);
    book.queue.night = book.queue.night.filter((x) => x !== id);
  }

  /** Prices one listed item like a Ctrl+E check, leaving the player's own listing out. */
  private async value(rec: SaleRecord, ctx: PricingContext): Promise<Valuation> {
    const text = itemTextFromListing(rec.raw, bundledModDatabase().data.bases);
    if (!text) return { at: Date.now(), matches: 0, error: "Couldn't read this item." };
    const item = parseItem(text);
    const result = await this.checker().check(item, { excludeAccount: this.config.account });
    const rates = await this.loadRates(ctx);
    return valuationFrom(result, rec.stack ?? 1, rates);
  }

  private async loadRates(ctx: PricingContext): Promise<MarketRates | undefined> {
    const hit = this.rates;
    if (hit && hit.league === ctx.league && Date.now() - hit.at < 10 * 60 * 1000) return hit.rates;
    if (!ctx.market) return hit?.rates;
    try {
      const rates = await (ctx.market.currencyRates ? ctx.market.currencyRates(ctx.league) : ctx.market.rates(ctx.league));
      this.rates = { at: Date.now(), league: ctx.league, rates };
      return rates;
    } catch (err) {
      log.warn('Sales: currency rates', err);
      return hit?.rates;
    }
  }

  private async loadIcons(ctx: PricingContext, ids: Set<string>): Promise<void> {
    const missing = [...ids].filter((id) => !(id in this.icons));
    if (!missing.length) return;
    try {
      const index = await ctx.data.static();
      for (const id of missing) {
        const image = index.imageFor(id);
        this.icons[id] = image ? (/^(https?|data):/.test(image) ? image : ctx.api.baseUrl + image) : '';
      }
    } catch {
      // Prices then show their short names.
    }
  }

  /* ---------- the window ---------- */

  private async detail(id: string): Promise<SaleDetail> {
    const rec = this.book()?.items[id];
    if (!rec) return {};
    return { item: listedItem(rec.raw), text: itemTextFromListing(rec.raw, bundledModDatabase().data.bases) };
  }

  private async openTrade(id: string): Promise<void> {
    const rec = this.book()?.items[id];
    const url = rec ? latestValuation(rec)?.tradeUrl : undefined;
    if (url && /^https:\/\/(www\.)?pathofexile\.com\//.test(url)) await shell.openExternal(url);
  }

  /** The view with fresh rates and currency art (looked up when the window asks). */
  private async refreshView(): Promise<SalesView> {
    try {
      const ctx = await this.context();
      await this.loadRates(ctx);
      const ids = new Set(['exalted', 'divine', 'chaos', 'alch']);
      for (const rec of Object.values(this.book()?.items ?? {})) {
        if (rec.price) ids.add(rec.price.currency);
        const v = latestValuation(rec);
        if (v?.value) ids.add(v.value.currency);
      }
      await this.loadIcons(ctx, ids);
      this.warning = undefined;
    } catch (err) {
      this.warning = `Couldn't reach the trade site: ${message(err)}`;
    }
    return this.view();
  }

  /** Sends the window the current view, at most a few times a second. */
  private push(): void {
    if (this.pushTimer || !this.win || this.win.isDestroyed()) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = undefined;
      if (this.win && !this.win.isDestroyed()) this.win.webContents.send(SALES_IPC.update, this.view());
    }, 250);
  }

  private view(): SalesView {
    const cfg = this.config;
    const book = this.book();
    const rates = this.rates?.rates;
    const now = book?.queue.now ?? [];
    const night = book?.queue.night ?? [];
    const open = this.autoOpen();
    const status = (id: string): QueueStatus =>
      id === this.queue.current ? 'checking' : now.includes(id) ? 'now' : night.includes(id) ? (open ? 'now' : 'night') : undefined;

    const items: SaleItemView[] = Object.values(book?.items ?? {}).map((rec) => {
      const view: SaleItemView = {
        id: rec.id,
        baseType: rec.baseType,
        rarity: rec.rarity,
        location: rec.location,
        firstSeen: rec.firstSeen,
        history: rec.valuations
          .filter((v) => !v.error)
          .map((v) => ({ at: v.at, exalted: v.v === VALUATION_VERSION ? v.exalted : undefined, low: v.lowExalted })),
        queue: status(rec.id),
      };
      if (rec.name) view.name = rec.name;
      if (rec.icon) view.icon = rec.icon;
      if (rec.stack !== undefined) view.stack = rec.stack;
      if (rec.indexed) view.indexed = rec.indexed;
      if (rec.goneAt !== undefined) view.goneAt = rec.goneAt;
      if (rec.price) {
        view.price = rec.price;
        const ex = rates ? toExalted(rec.price.amount, rec.price.currency, rates) : undefined;
        if (ex !== undefined) {
          view.priceExalted = ex;
          view.priceShown = rec.price.currency === 'exalted' || rec.price.currency === 'divine' ? displayPrice(ex, rates!) : rec.price;
        }
      }
      const valuation = latestValuation(rec);
      if (valuation) {
        // An expected price from before it was worked out as now is too
        // generous to show: the item is queued to be checked again.
        view.valuation = valuation.v === VALUATION_VERSION ? valuation : { ...valuation, value: undefined, exalted: undefined };
        if (!valuation.error && !valuation.bulk && valuation.matches < EXPECTED_FROM) view.few = true;
      }
      return view;
    });

    const active = now.length + (open ? night.length : 0);
    const { account: _account, ...settings } = cfg;
    const out: SalesView = {
      account: cfg.account,
      settings: { ...settings, skipTabs: skippedTabs(cfg) },
      items,
      log: [...(book?.log ?? [])].reverse().slice(0, 500),
      scan: { ...this.scanView, at: this.scanView.at ?? book?.lastScan },
      queue: {
        running: this.queue.running,
        done: this.queue.done,
        total: this.queue.done + active,
        tonight: open ? 0 : night.length,
      },
      currencyIcons: Object.fromEntries(Object.entries(this.icons).filter(([, v]) => v)),
    };
    if (this.league) out.league = this.league;
    if (this.queue.waitingUntil) out.queue.waitingUntil = this.queue.waitingUntil;
    if (!open) out.queue.nightAt = nextChecksOpen(cfg, new Date(Math.max(Date.now(), this.holdUntil)))?.getTime();
    if (cfg.autoCheck && Date.now() < this.holdUntil) out.queue.held = true;
    if (rates) {
      const perDiv = convert(1, 'divine', 'exalted', rates);
      if (perDiv) out.exaltedPerDivine = perDiv;
    }
    if (this.warning) out.warning = this.warning;
    return out;
  }
}

/** Whether a listed item needs a price check: never priced, or not in the last day. */
function needsCheck(rec: SaleRecord | undefined): boolean {
  if (!rec) return false;
  const v = latestValuation(rec);
  return !v || !!v.error || Date.now() - v.at > STALE_MS;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
