import { BrowserWindow, ipcMain, screen, type Display, type Rectangle } from 'electron';
import { join } from 'node:path';
import { normalizeOverlayScale } from '../core/appearance';
import type { AppConfig } from '../core/config';
import type { ModifierKey } from '../core/copy-keys';
import { catalogValue } from '../core/pricing/currency-market';
import type { PricingContext } from '../core/pricing/types';
import { CRAFTING_IPC, type CraftingItemState, type CraftingPrices, type CraftingSize } from '../shared/crafting-ipc';
import { captureItemText } from './item-capture';
import { log } from './logger';
import { clamp, overlayBounds } from './overlay-bounds';
import { overlayGate } from './overlay-gate';

/** Its width in CSS pixels until the page has measured itself. */
const WIDTH = 900;
const MAX_WIDTH = 1600;
/** How long the prices are reused before the market is asked again (it caches poe.ninja for 15 minutes). */
const REUSE_MS = 5 * 60 * 1000;

/**
 * The crafting simulator (Ctrl+T over an item): an overlay where the player
 * tries currencies on a copy of the hovered item and sees what it can roll.
 * The rules and the item live in the page (src/core/crafting); this opens the
 * window, reads the item and looks up what the currencies cost.
 *
 * It docks beside the inventory like the price check, and like it never takes
 * the keyboard from the game (focusable: false). Closing it keeps the craft:
 * the key over the same item, or over nothing, brings it back as it was.
 */
export class CraftOverlay {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  /** What the page needs, in CSS pixels before the overlay's scale. */
  private size: CraftingSize = { width: WIDTH, height: 480 };
  private display?: Pick<Display, 'bounds' | 'workArea'>;
  /** Where we last put the window, to tell when the player has dragged it. */
  private placed: Pick<Rectangle, 'x' | 'y'> = { x: 0, y: 0 };
  /** The item on the page. */
  private shown?: string;
  private prices?: { at: number; data: CraftingPrices };
  private busy = false;

  constructor(
    private readonly options: () => AppConfig['overlay'],
    /** Its own zoom, kept in the config: the price check has another. */
    private readonly zoom: { get(): number; set(scale: number): void },
    private readonly hotkeyLabel: () => string,
    private readonly context: () => Promise<PricingContext>,
    private readonly onVisibilityChange: () => void,
  ) {
    const from = (event: Electron.IpcMainEvent) => !!this.win && event.sender === this.win.webContents;
    ipcMain.on(CRAFTING_IPC.resize, (e, size: Partial<CraftingSize> | undefined) => {
      const { width, height } = size ?? {};
      if (from(e) && Number(width) > 0 && Number(height) > 0) this.fit({ width: Math.min(Math.round(width!), MAX_WIDTH), height: Math.round(height!) });
    });
    ipcMain.on(CRAFTING_IPC.scale, (e, scale: unknown) => {
      if (from(e)) this.setScale(normalizeOverlayScale(scale));
    });
    ipcMain.on(CRAFTING_IPC.close, (e) => {
      if (from(e)) this.hide();
    });
  }

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  /**
   * The hotkey: opens on the hovered item. While it's open, the key loads
   * another item, or closes it over the same one, over nothing and over the
   * simulator itself.
   */
  async toggle(held?: ReadonlySet<ModifierKey>): Promise<void> {
    if (this.busy) return;
    if (this.visible && this.pointerInside()) return this.hide();
    this.busy = true;
    try {
      // The advanced copy names every mod, which tells hybrids and tiers apart.
      const text = await captureItemText({ advanced: true, held });
      if (this.visible && (!text || text === this.shown)) return this.hide();
      await this.show(text ?? this.shown);
    } finally {
      this.busy = false;
    }
  }

  async show(text: string | undefined): Promise<void> {
    const opening = !this.visible;
    const win = this.ensure();
    if (opening) this.place();
    this.shown = text;
    await this.ready;
    if (win.isDestroyed()) return;
    win.webContents.send(CRAFTING_IPC.item, { ...(text ? { text } : {}), hotkey: this.hotkeyLabel(), scale: this.scale } satisfies CraftingItemState);
    if (opening) {
      overlayGate.show(win);
      this.onVisibilityChange();
    }
    // The simulator works without prices, so nothing waits for them.
    void this.sendPrices();
  }

  hide(): void {
    if (this.win && overlayGate.hide(this.win)) this.onVisibilityChange();
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.win?.destroy();
    this.win = null;
  }

  private pointerInside(): boolean {
    const { x, y } = screen.getCursorScreenPoint();
    const b = this.win!.getBounds();
    return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
  }

  private get scale(): number {
    return normalizeOverlayScale(this.zoom.get());
  }

  /** Opens where the price check does. */
  private place(): void {
    this.display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    this.ensure().webContents.setZoomFactor(this.scale);
    this.setBounds(this.docked());
  }

  private docked(): Rectangle {
    const { bounds, workArea } = this.display!;
    const options = { ...this.options(), width: this.size.width, scale: this.scale };
    return overlayBounds(options, bounds, workArea, screen.getCursorScreenPoint(), this.size.height);
  }

  private setBounds(bounds: Rectangle): void {
    this.win!.setBounds(bounds);
    this.placed = bounds;
  }

  private setScale(scale: number): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    this.zoom.set(scale);
    win.webContents.setZoomFactor(scale);
    this.fit(this.size);
  }

  /**
   * Fits the content. Docked, it stays beside the inventory. Once the player
   * has dragged it by its title bar, or when it floats by the mouse, it keeps
   * its place, measured from its right edge like the docked one.
   */
  private fit(size: CraftingSize): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    this.size = size;
    if (!this.display) return;
    const now = win.getBounds();
    // A pixel or two is Windows rounding on a scaled display.
    const dragged = Math.abs(now.x - this.placed.x) > 2 || Math.abs(now.y - this.placed.y) > 2;
    if (!dragged && this.options().position !== 'cursor') return this.setBounds(this.docked());
    const { x, y, height: room } = this.display.workArea;
    const width = Math.round(size.width * this.scale);
    const height = Math.min(Math.ceil(size.height * this.scale), room);
    if (width === now.width && height === now.height) return;
    win.setBounds({ x: Math.max(now.x + now.width - width, x), y: clamp(now.y, y, y + room - height), width, height });
  }

  private async sendPrices(): Promise<void> {
    if (!this.prices || Date.now() - this.prices.at > REUSE_MS) {
      try {
        this.prices = { at: Date.now(), data: await this.fetchPrices() };
      } catch (err) {
        log.warn('Crafting simulator: no currency prices', err);
      }
    }
    const win = this.win;
    if (this.prices && win && !win.isDestroyed()) win.webContents.send(CRAFTING_IPC.prices, this.prices.data);
  }

  private async fetchPrices(): Promise<CraftingPrices> {
    const ctx = await this.context();
    // The trade site draws every currency; poe.ninja prices the ones people trade.
    const [statics, catalog] = await Promise.all([
      ctx.data.static().catch(() => undefined),
      ctx.market?.catalog?.(ctx.league).catch((err: unknown) => void log.warn('Crafting simulator: no market prices', err)),
    ]);
    const art = (image: string | undefined) => image && (/^(https?|data):/.test(image) ? image : ctx.api.baseUrl + image);
    const items: CraftingPrices['items'] = {};
    for (const name of statics?.names() ?? []) {
      const icon = art(statics!.imageFor(statics!.idFor(name) ?? ''));
      if (icon) items[name] = { icon };
    }
    let divine: number | undefined;
    for (const entry of catalog?.items ?? []) {
      const name = entry.name !== entry.id ? entry.name : (statics?.nameFor(entry.id) ?? entry.name);
      const icon = items[name]?.icon ?? art(entry.image);
      const exalted = catalogValue({ name, value: entry.value }, 'exalted', { primary: catalog!.primary, rates: catalog!.rates });
      items[name] = { ...(icon ? { icon } : {}), ...(exalted !== undefined ? { exalted } : {}) };
      if (name === 'Divine Orb') divine = exalted;
    }
    return { league: ctx.league, items, ...(divine ? { divine } : {}) };
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      ...this.size,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      // Clicks work without activating it, so the game keeps the keyboard.
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/crafting.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        zoomFactor: this.scale,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/crafting/index.html'));
    this.win = win;
    return win;
  }
}
