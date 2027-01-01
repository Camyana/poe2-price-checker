import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import type { AppConfig } from '../core/config';
import { clampNumber, overlayBounds, type Rect } from './overlay-bounds';
import { overlayGate } from './overlay-gate';
import { pageQuery } from './page-query';
import { IPC, type OverlayState } from '../shared/ipc';
import type { WeighReport } from '../core/pricing/stat-weights';

type OverlayOptions = AppConfig['overlay'];

/** How often the cursor is checked while a number field has the keyboard. */
const CURSOR_POLL_MS = 100;
/** How far past the overlay's edge the cursor may go before the game gets the keyboard back. */
const LEAVE_MARGIN = 12;

/**
 * A frameless, transparent, always-on-top window for price results.
 *
 * It never takes focus from the game by itself: it's shown inactive and
 * can't be activated, so its switches, buttons and listings work by mouse
 * while the game keeps the keyboard, and Ctrl+click in the game (to sell
 * or disenchant) still reaches the game. Clicking one of its number fields
 * lends it the keyboard; moving the cursor off it, or clicking into the
 * game, hands the keyboard back and the overlay stays up. Escape or the
 * close button closes it. While another app is in front it steps aside
 * (see overlay-gate.ts) and comes back with the game.
 */
export class OverlayWindow {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private lastState: OverlayState | null = null;
  private readonly hiddenListeners: (() => void)[] = [];
  private readonly stateListeners: ((state: OverlayState) => void)[] = [];
  private readonly placedListeners: (() => void)[] = [];
  /** Height the page last asked for, in CSS pixels. */
  private contentHeight?: number;
  /** How much wider than the panel the page last asked to be (the Min and Max column), in CSS pixels. */
  private sideWidth = 0;
  /** Whether clicks currently go through the see-through strip to the game. */
  private passingThrough = false;
  /** Where the overlay was opened, so a resize keeps it on the same spot. */
  private anchor?: { cursor: { x: number; y: number }; display: Rect; workArea: Rect };
  /** True while a number field has the keyboard (the window is focusable then). */
  private typing = false;
  private cursorTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * `watchCursor`: hand the keyboard back to the game when the cursor leaves
   * the overlay. Off in e2e runs, where the real cursor is somewhere else.
   */
  constructor(
    private options: OverlayOptions,
    private readonly onVisibilityChange: (visible: boolean) => void,
    private readonly watchCursor = true,
  ) {
    ipcMain.on(IPC.resize, (event, height: unknown, sideWidth: unknown) => {
      if (event.sender !== this.win?.webContents) return;
      if (typeof height !== 'number' || !Number.isFinite(height) || height <= 0) return;
      const side = typeof sideWidth === 'number' && Number.isFinite(sideWidth) && sideWidth > 0 ? sideWidth : 0;
      this.fitContent(height, side);
    });
    ipcMain.on(IPC.passThrough, (event, on: unknown) => {
      if (event.sender === this.win?.webContents) this.passThrough(on === true);
    });
    ipcMain.on(IPC.wantKeyboard, (event) => {
      if (event.sender === this.win?.webContents) this.lendKeyboard();
    });
  }

  /** Applies new overlay settings (size, scale, position mode). */
  setSize(options: OverlayOptions): void {
    this.options = options;
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.setZoomFactor(this.scale);
      if (this.win.isVisible()) this.place();
      else this.applyBounds();
    }
  }

  get visible(): boolean {
    return !!this.win && this.win.isVisible();
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: this.options.width,
      height: this.options.height,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // Clicks on it don't activate it, so the game keeps the keyboard (Ctrl
      // included). lendKeyboard() makes it focusable while you type in a field.
      focusable: false,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        zoomFactor: this.scale,
      },
    });
    // "screen-saver" keeps it above borderless-fullscreen games.
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // Clicking into the game while typing in a field: the game has the
    // keyboard again, and the overlay stays up.
    win.on('blur', () => this.returnKeyboard());
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/index.html'), pageQuery());
    this.win = win;
    return win;
  }

  /** Picks the screen spot from the cursor, then sizes the window there. */
  private place(): void {
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    this.anchor = { cursor, display: display.bounds, workArea: display.workArea };
    this.applyBounds();
  }

  /** Sizes the window to the content at the spot chosen by place(). */
  private applyBounds(): void {
    const win = this.ensure();
    if (!this.anchor) return;
    const { cursor, display, workArea } = this.anchor;
    const next = overlayBounds(this.options, display, workArea, cursor, this.contentHeight, this.sideWidth);
    const now = win.getBounds();
    if (now.x !== next.x || now.y !== next.y || now.width !== next.width || now.height !== next.height) {
      win.setBounds(next);
    }
    for (const listener of this.placedListeners) listener();
  }

  /** Called after the overlay was placed or resized. */
  onPlaced(listener: () => void): void {
    this.placedListeners.push(listener);
  }

  /** Where the overlay is, for the listings panel beside it. Undefined until it was opened. */
  get spot(): { bounds: Rect; workArea: Rect } | undefined {
    if (!this.win || this.win.isDestroyed() || !this.anchor) return undefined;
    return { bounds: this.win.getBounds(), workArea: this.anchor.workArea };
  }

  /** The overlay's zoom (overlay.scale, within its limits). */
  get scale(): number {
    return clampNumber(this.options.scale, 0.5, 2, 1);
  }

  private fitContent(height: number, sideWidth: number): void {
    const next = Math.round(height);
    const side = Math.round(sideWidth);
    if (next === this.contentHeight && side === this.sideWidth) return;
    this.contentHeight = next;
    this.sideWidth = side;
    this.applyBounds();
  }

  /**
   * The window is wider than its panel while the Min and Max column shows;
   * the strip above and below that column is see-through, and the page asks
   * for clicks there to reach the game. `forward` keeps mouse moves coming,
   * so the page can take clicks back when the cursor returns to the panel.
   */
  private passThrough(on: boolean): void {
    const win = this.win;
    if (!win || win.isDestroyed() || on === this.passingThrough) return;
    this.passingThrough = on;
    win.setIgnoreMouseEvents(on, { forward: true });
  }

  /** Shows the overlay (docked or beside the cursor) without stealing focus. */
  show(): void {
    const win = this.ensure();
    this.place();
    overlayGate.show(win);
    this.onVisibilityChange(true);
  }

  /** Called with every state the overlay shows (a check under way, its result, an error). */
  onState(listener: (state: OverlayState) => void): void {
    this.stateListeners.push(listener);
  }

  /** Tells the page whether the listings panel is open, for its Listings button. */
  sendListingsOpen(open: boolean): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(IPC.listingsOpen, open);
  }

  /** Called every time the overlay is closed. */
  onHidden(listener: () => void): void {
    this.hiddenListeners.push(listener);
  }

  /**
   * Closes the overlay and clears it, so the next price check starts from a
   * blank panel rather than the last result (or a stuck spinner).
   */
  hide(): void {
    const win = this.win;
    const wasTyping = this.typing;
    this.typing = false;
    this.stopCursorWatch();
    this.passThrough(false);
    // Also closes one that's waiting for the game to come back to the front.
    // Hiding the window while it has focus gives focus back to the game.
    if (win && overlayGate.hide(win)) {
      this.onVisibilityChange(false);
      this.lastState = null;
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.state, { status: 'loading', message: 'Waiting for an item...' } satisfies OverlayState);
      }
      for (const listener of this.hiddenListeners) listener();
    }
    if (wasTyping && win && !win.isDestroyed()) this.makeUnfocusable(win);
  }

  /**
   * A number field was clicked: the overlay takes the keyboard so you can
   * type in it, until the cursor leaves the overlay (or you click the game).
   */
  private lendKeyboard(): void {
    const win = this.win;
    if (!win || win.isDestroyed() || !win.isVisible() || this.typing) return;
    this.typing = true;
    win.setFocusable(true);
    // On Windows setFocusable(true) also puts the window on the taskbar.
    win.setSkipTaskbar(true);
    win.focus();
    if (this.watchCursor) this.cursorTimer = setInterval(() => this.checkCursor(), CURSOR_POLL_MS);
  }

  private checkCursor(): void {
    const win = this.win;
    if (!win || win.isDestroyed() || !win.isVisible()) return this.returnKeyboard();
    const { x, y } = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const near =
      x >= b.x - LEAVE_MARGIN && x < b.x + b.width + LEAVE_MARGIN && y >= b.y - LEAVE_MARGIN && y < b.y + b.height + LEAVE_MARGIN;
    if (!near) this.returnKeyboard();
  }

  /**
   * Ends typing: the game gets the keyboard back and the overlay stays up,
   * unfocusable again. Hiding the focused window is what hands focus to the
   * game under it; it's then shown again without activating (it may blink
   * once). setFocusable is only changed while the window is hidden, because
   * on a visible window it also moves focus to whatever window is next.
   */
  private returnKeyboard(): void {
    if (!this.typing) return;
    // Cleared first: hide() below fires 'blur', which calls back in here.
    this.typing = false;
    this.stopCursorWatch();
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const onScreen = win.isVisible();
    if (onScreen) win.hide();
    this.makeUnfocusable(win);
    if (onScreen) overlayGate.show(win);
  }

  /** Call with the window hidden (see returnKeyboard). */
  private makeUnfocusable(win: BrowserWindow): void {
    win.setFocusable(false);
    win.setSkipTaskbar(true);
  }

  private stopCursorWatch(): void {
    if (this.cursorTimer) clearInterval(this.cursorTimer);
    this.cursorTimer = null;
  }

  async send(state: OverlayState): Promise<void> {
    this.lastState = state;
    for (const listener of this.stateListeners) listener(state);
    const win = this.ensure();
    await this.ready;
    if (!win.isDestroyed()) win.webContents.send(IPC.state, state);
  }

  /**
   * Art for the unidentified unique picker, found after the result was
   * shown. Also kept in the last state, so a redraw still has it.
   */
  async sendUniqueArt(art: Record<string, string>): Promise<void> {
    const last = this.lastState;
    if (last?.status === 'result' && last.result.draft.kind === 'search') {
      for (const u of last.result.draft.uniques ?? []) u.icon = art[u.name] ?? u.icon;
    }
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    await this.ready;
    if (!win.isDestroyed()) win.webContents.send(IPC.uniqueArt, art);
  }

  /** Progress of weighing a unique's rolls (see PriceCheckService.weigh). */
  async sendWeights(report: WeighReport): Promise<void> {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    await this.ready;
    if (!win.isDestroyed()) win.webContents.send(IPC.weights, report);
  }

  /** Forgets the last state and blanks the page (if it was ever created). */
  reset(): void {
    this.lastState = null;
    if (this.win && !this.win.isDestroyed()) {
      const win = this.win;
      void this.ready.then(() => {
        if (!win.isDestroyed() && this.lastState === null) win.webContents.send(IPC.state, { status: 'idle' } satisfies OverlayState);
      });
    }
  }

  get state(): OverlayState | null {
    return this.lastState;
  }

  /**
   * Opens the shown result's trade search, as Ctrl+O on the overlay does.
   * Resolves false when the overlay is hidden or has no search to open.
   */
  openTrade(): Promise<boolean> {
    const win = this.win;
    if (!win || win.isDestroyed() || !win.isVisible()) return Promise.resolve(false);
    return new Promise((resolve) => {
      const done = (event: Electron.IpcMainEvent, opened: unknown) => {
        if (event.sender !== win.webContents) return;
        finish(opened === true);
      };
      const timer = setTimeout(() => finish(false), 500);
      const finish = (opened: boolean) => {
        clearTimeout(timer);
        ipcMain.removeListener(IPC.openTradeDone, done);
        resolve(opened);
      };
      ipcMain.on(IPC.openTradeDone, done);
      win.webContents.send(IPC.openTrade);
    });
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.stopCursorWatch();
    this.win?.destroy();
    this.win = null;
  }
}
