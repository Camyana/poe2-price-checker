import { BrowserWindow, ipcMain, screen } from 'electron';
import { join } from 'node:path';
import { ItemParseError } from '../core/item/parser';
import { bundledModDatabase } from '../core/mods/load';
import { checkTiers } from '../core/mods/tier-check';
import { TIERS_IPC, type TiersState } from '../shared/tiers-ipc';
import type { ModifierKey } from '../core/copy-keys';
import { captureItemText } from './item-capture';
import { log } from './logger';
import { overlayGate } from './overlay-gate';

const WIDTH = 460;
const MIN_HEIGHT = 140;
const MAX_HEIGHT = 820;

/**
 * Mod tier checker: copies the item under the cursor with Ctrl+Alt+C and
 * shows each explicit mod's tier, roll range and roll quality, plus what
 * abyss crafting (desecration) can still do to it.
 *
 * Like the price overlay it opens beside the cursor without taking focus,
 * hides when you click back into the game, and steps aside while another
 * app is in front.
 */
export class TierChecker {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private lastState: TiersState | null = null;
  private height = 420;
  private anchor = { x: 0, y: 0 };
  /** The last item checked; the reveal badges count tiers for its base. */
  lastItem: { baseType: string; itemClass: string } | undefined;

  constructor(
    private readonly hotkeyLabel: () => string,
    private readonly onVisibilityChange: (visible: boolean) => void,
  ) {
    ipcMain.on(TIERS_IPC.resize, (_e, height: number) => this.fitHeight(height));
    ipcMain.on(TIERS_IPC.close, () => this.hide());
  }

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  /** Hotkey flow: advanced-copy the hovered item, then check it. `held`: see captureItemText. */
  async checkItemUnderCursor(held?: ReadonlySet<ModifierKey>): Promise<void> {
    const text = await captureItemText({ advanced: true, held });
    if (!text) {
      log.info('Tier check: no item text on the clipboard');
      return;
    }
    await this.checkText(text);
  }

  async checkText(text: string): Promise<void> {
    let state: TiersState;
    try {
      const report = checkTiers(text, bundledModDatabase());
      this.lastItem = { baseType: report.baseType, itemClass: report.itemClass };
      state = { status: 'result', report, hotkey: this.hotkeyLabel() };
    } catch (err) {
      if (err instanceof ItemParseError) {
        log.info(`Tier check: ${err.message}`);
        return;
      }
      log.error('Tier check failed', err);
      state = { status: 'error', message: err instanceof Error ? err.message : String(err), hotkey: this.hotkeyLabel() };
    }
    this.showAtCursor();
    await this.send(state);
  }

  /** Test hook: the state last sent to the panel. */
  get state(): TiersState | null {
    return this.lastState;
  }

  hide(): void {
    // Also closes one that's waiting for the game to come back to the front.
    if (this.win && overlayGate.hide(this.win)) this.onVisibilityChange(false);
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.win?.destroy();
    this.win = null;
  }

  private async send(state: TiersState): Promise<void> {
    this.lastState = state;
    const win = this.ensure();
    await this.ready;
    if (!win.isDestroyed()) win.webContents.send(TIERS_IPC.state, state);
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: WIDTH,
      height: this.height,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/tiers.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('blur', () => this.hide());
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/tiers/index.html'));
    this.win = win;
    return win;
  }

  private showAtCursor(): void {
    const win = this.ensure();
    this.anchor = screen.getCursorScreenPoint();
    this.place();
    overlayGate.show(win);
    this.onVisibilityChange(true);
  }

  /** Beside the cursor, on the side with more room, kept on screen. */
  private place(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const area = screen.getDisplayNearestPoint(this.anchor).workArea;
    const gap = 24;
    let x = this.anchor.x - area.x > area.width / 2 ? this.anchor.x - WIDTH - gap : this.anchor.x + gap;
    let y = this.anchor.y - this.height / 2;
    x = Math.min(Math.max(x, area.x), area.x + area.width - WIDTH);
    y = Math.min(Math.max(y, area.y), Math.max(area.y, area.y + area.height - this.height));
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: WIDTH, height: this.height });
  }

  private fitHeight(height: number): void {
    const next = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)));
    if (next === this.height) return;
    this.height = next;
    this.place();
  }
}
