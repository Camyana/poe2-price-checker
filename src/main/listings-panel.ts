import { BrowserWindow, clipboard, ipcMain } from 'electron';
import { join } from 'node:path';
import type { PriceChecker } from '../core/pricing/price-checker';
import { buildSearchQuery } from '../core/pricing/query-builder';
import type { Listing, PriceResult, SearchDraft } from '../core/pricing/types';
import { listedItemText } from '../core/trade-market/listing-text';
import { fromSeller } from '../core/trade-market/pins';
import { reopenUrl } from '../core/trade-market/records';
import { userActivity } from '../core/trade/activity';
import { describeCheckError } from '../core/trade/check-error';
import type { OverlayState } from '../shared/ipc';
import { LISTINGS_IPC, type ListingsState, type MoreAnswer } from '../shared/listings-ipc';
import { log } from './logger';
import { listingsBounds } from './overlay-bounds';
import { overlayGate } from './overlay-gate';
import type { OverlayWindow } from './overlay-window';

/** The search on show, with every listing fetched for it so far. */
interface Shown {
  key: number;
  result: PriceResult & { draft: SearchDraft; found: NonNullable<PriceResult['found']> };
  listings: Listing[];
  fetched: number;
  currencyIcons: Record<string, string>;
  /** The next listings, while they are on their way. */
  loading?: Promise<MoreAnswer>;
}

/**
 * The market listings beside the price check: the Listings button at the top
 * left of the price overlay opens it (Dec 25 2026: the player asked for PoE
 * Overlay's market view). Each listing of the overlay's search is shown as
 * the whole item, starting with the ones the check already fetched; more are
 * fetched ten at a time as the player scrolls.
 *
 * It belongs to the price overlay: it sits beside it, follows its searches,
 * closes with it, and like it never takes the keyboard from the game.
 */
export class ListingsPanel {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private shown?: Shown;
  private keys = 0;
  /** What the panel shows when there are no listings: a search under way, or one that failed. */
  private waiting: ListingsState = { status: 'idle' };
  /** Height the page last asked for, in CSS pixels. */
  private contentHeight?: number;

  constructor(
    private readonly overlay: OverlayWindow,
    private readonly checker: () => PriceChecker,
    private readonly openExternal: (url: string) => void,
  ) {
    overlay.onState((state) => this.follow(state));
    overlay.onPlaced(() => this.place());
    overlay.onHidden(() => this.hide());
    const own = (event: { sender: unknown }) => event.sender === this.win?.webContents;
    ipcMain.on(LISTINGS_IPC.close, (e) => own(e) && this.hide());
    ipcMain.on(LISTINGS_IPC.resize, (e, height: unknown) => {
      if (!own(e) || typeof height !== 'number' || !Number.isFinite(height) || height <= 0) return;
      this.contentHeight = Math.round(height);
      this.place();
    });
    ipcMain.handle(LISTINGS_IPC.more, (e, key: unknown) => (own(e) ? this.more(key) : null));
    ipcMain.handle(LISTINGS_IPC.copy, (e, key: unknown, index: unknown) => {
      const item = own(e) ? this.listing(key, index)?.item : undefined;
      if (item) clipboard.writeText(listedItemText(item));
      return !!item;
    });
    ipcMain.on(LISTINGS_IPC.openSeller, (e, key: unknown, index: unknown) => {
      const seller = own(e) ? this.listing(key, index)?.account : undefined;
      if (seller) void this.openSeller(seller);
    });
    ipcMain.on(LISTINGS_IPC.openSearch, (e, key: unknown) => {
      const url = own(e) && key === this.shown?.key ? this.shown?.result.tradeUrl : undefined;
      if (url) this.openExternal(url);
    });
  }

  /** Open: on screen, or waiting for the game to come back to the front. */
  get isOpen(): boolean {
    return !!this.win && overlayGate.isOpen(this.win);
  }

  /** The overlay's Listings button. */
  toggle(): void {
    if (this.isOpen) return this.hide();
    if (!this.shown) return;
    const win = this.ensure();
    this.place();
    overlayGate.show(win);
    this.overlay.sendListingsOpen(true);
    void this.send();
  }

  hide(): void {
    if (this.win && overlayGate.hide(this.win)) this.overlay.sendListingsOpen(false);
  }

  destroy(): void {
    this.win?.destroy();
    this.win = null;
  }

  /** Follows the price check: its new listings, its searches, its failures. */
  private follow(state: OverlayState): void {
    this.shown = undefined;
    this.waiting = { status: 'idle' };
    if (state.status === 'loading') this.waiting = { status: 'loading' };
    else if (state.status === 'error') {
      this.waiting = { status: 'error', message: state.error?.title ?? 'The search failed.' };
    } else if (state.status === 'result') {
      const { result } = state;
      if (hasListings(result)) {
        this.shown = {
          key: ++this.keys,
          result,
          listings: [...result.listings],
          fetched: result.found.fetched,
          currencyIcons: { ...result.currencyIcons },
        };
      }
    }
    if (!this.isOpen) return;
    // Nothing to list (currency priced off the Currency Exchange, say).
    if (state.status === 'idle' || (state.status === 'result' && !this.shown && state.result.draft.kind !== 'search')) this.hide();
    else void this.send();
  }

  private state(): ListingsState {
    const s = this.shown;
    if (!s) return this.waiting.status === 'idle' ? { status: 'error', message: 'No listings matched.' } : this.waiting;
    return {
      status: 'result',
      key: s.key,
      league: s.result.league,
      total: s.result.total,
      available: s.result.found.listings.length,
      fetched: s.fetched,
      listings: s.listings,
      currencyIcons: s.currencyIcons,
    };
  }

  private async send(): Promise<void> {
    const win = this.ensure();
    await this.ready;
    if (!win.isDestroyed()) win.webContents.send(LISTINGS_IPC.state, this.state());
  }

  /** The next listings, once: asking again while they load gets the same answer. */
  private more(key: unknown): Promise<MoreAnswer> {
    const shown = this.shown;
    if (!shown || key !== shown.key) return Promise.resolve(null);
    return (shown.loading ??= this.fetchMore(shown).finally(() => (shown.loading = undefined)));
  }

  private async fetchMore(shown: Shown): Promise<MoreAnswer> {
    // Background trade work waits, as it does during a check.
    const done = userActivity.begin();
    try {
      const next = await this.checker().more(shown.result, shown.fetched);
      shown.listings.push(...next.listings);
      shown.fetched = next.fetched;
      Object.assign(shown.currencyIcons, next.currencyIcons);
      return this.shown === shown ? next : null;
    } catch (err) {
      log.warn('Could not fetch more listings', err);
      return this.shown === shown ? { error: describeCheckError(err) } : null;
    } finally {
      done();
    }
  }

  private listing(key: unknown, index: unknown): Listing | undefined {
    return key === this.shown?.key && typeof index === 'number' ? this.shown?.listings[index] : undefined;
  }

  /**
   * The trade site has no address for one listing, so this opens the same
   * search narrowed to its seller, where it can be bought.
   */
  private async openSeller(seller: string): Promise<void> {
    const draft = this.shown?.result.draft;
    if (!draft) return;
    const { api } = await this.checker().context();
    this.openExternal(reopenUrl(api.baseUrl, api.realm, draft.league, 'search', fromSeller(buildSearchQuery(draft), seller)));
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: 500,
      height: 400,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // Like the price overlay, clicks on it leave the keyboard with the game.
      focusable: false,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/listings.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        zoomFactor: this.overlay.scale,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.contentHeight = undefined;
    this.ready = win.loadFile(join(__dirname, '../renderer/listings/index.html'));
    this.win = win;
    return win;
  }

  /** Beside the price overlay, wherever that is now, at its scale. */
  private place(): void {
    const win = this.win;
    const spot = this.overlay.spot;
    if (!win || win.isDestroyed() || !spot) return;
    win.webContents.setZoomFactor(this.overlay.scale);
    const next = listingsBounds(spot.bounds, spot.workArea, this.overlay.scale, this.contentHeight);
    const now = win.getBounds();
    if (now.x !== next.x || now.y !== next.y || now.width !== next.width || now.height !== next.height) win.setBounds(next);
  }
}

/** Whether a result is a trade search that found something to list. */
function hasListings(result: PriceResult): result is Shown['result'] {
  return result.draft.kind === 'search' && !!result.found?.listings.length;
}
