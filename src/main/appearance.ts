import { app, BrowserWindow, ipcMain, type WebContents } from 'electron';
import { openAppWindow, type AppWindow, type PageHost } from './hosted-page';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  appearanceCss,
  DEFAULT_APPEARANCE,
  isOverlayPage,
  normalizeAppearance,
  normalizeOverlayScale,
  OVERLAY_SCALE,
  type AppearanceSettings,
} from '../core/appearance';
import { APPEARANCE_IPC, type AppearanceState } from '../shared/appearance-ipc';
import type { ConfigStore } from './config-store';
import { log } from './logger';

/** A theme's picture (dist/renderer/themes/) as the overlays load it. */
const themeArtUrl = (file: string): string => pathToFileURL(join(__dirname, '../renderer/themes', file)).href;

/**
 * Styles every overlay window (price check, mod tiers, screen check, campaign
 * guide) with the appearance settings: as each page loads, and again when the
 * settings change. The settings are CSS variables (src/core/appearance.ts)
 * added with insertCSS, so the overlays need no IPC of their own for it.
 * Create it before any window, so it sees every page load.
 */
export class OverlayAppearance {
  private css: string;
  /** Overlay pages and the key of the sheet each has now. */
  private readonly inserted = new Map<WebContents, string>();

  constructor(private readonly settings: () => Partial<AppearanceSettings>) {
    this.css = appearanceCss(settings(), themeArtUrl);
    app.on('web-contents-created', (_e, contents) => {
      contents.on('dom-ready', () => {
        // A new page: the last sheet went with the old one.
        this.inserted.delete(contents);
        if (isOverlayPage(contents.getURL())) void this.insert(contents);
      });
      contents.once('destroyed', () => this.inserted.delete(contents));
    });
  }

  /** Restyles every open overlay from the current settings. */
  apply(): void {
    this.css = appearanceCss(this.settings(), themeArtUrl);
    for (const contents of [...this.inserted.keys()]) void this.insert(contents);
  }

  /** The style sheet the overlays have (e2e). */
  get sheet(): string {
    return this.css;
  }

  private async insert(contents: WebContents): Promise<void> {
    try {
      const key = await contents.insertCSS(this.css);
      const old = this.inserted.get(contents);
      this.inserted.set(contents, key);
      if (old) await contents.removeInsertedCSS(old);
    } catch (err) {
      if (!contents.isDestroyed()) log.warn('Appearance: could not style an overlay', err);
    }
  }
}

/**
 * The Appearance window: an ordinary desktop window (not an overlay) where
 * the player picks the overlays' theme, font, text size, opacity and the
 * price check's size, with a preview. Each change applies to the overlays at
 * once (onChange) and is saved to config.json a moment later.
 */
export class AppearanceWindow {
  private win: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly store: ConfigStore,
    private readonly onChange: () => void,
  ) {
    ipcMain.handle(APPEARANCE_IPC.get, () => this.state());
    ipcMain.handle(APPEARANCE_IPC.set, (_e, next: unknown) => this.set(next));
    ipcMain.handle(APPEARANCE_IPC.reset, () =>
      this.set({ appearance: DEFAULT_APPEARANCE, overlayScale: OVERLAY_SCALE.default } satisfies AppearanceState),
    );
  }

  state(): AppearanceState {
    const config = this.store.get();
    return { appearance: normalizeAppearance(config.appearance), overlayScale: normalizeOverlayScale(config.overlay.scale) };
  }

  /** Takes new settings from the window (checked here: it comes from a renderer). */
  set(next: unknown): AppearanceState {
    const change = (next && typeof next === 'object' ? next : {}) as Partial<Record<keyof AppearanceState, unknown>>;
    const config = this.store.get();
    if (change.appearance && typeof change.appearance === 'object') {
      config.appearance = normalizeAppearance({ ...config.appearance, ...(change.appearance as Partial<AppearanceSettings>) });
    }
    if (change.overlayScale !== undefined) config.overlay.scale = normalizeOverlayScale(change.overlayScale);
    this.onChange();
    // Sliders send a change per step: write the file once they settle.
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 400);
    return this.state();
  }

  /** Writes a pending change now (on quit). */
  flush(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.store.save();
  }

  open(): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }
    const win = openAppWindow(this.host, 'appearance', {
      width: 1340,
      height: 860,
      minWidth: 940,
      minHeight: 620,
      title: 'Overlay appearance',
      backgroundColor: '#0b0b0e',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/appearance.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.on('closed', () => (this.win = null));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadFile(join(__dirname, '../renderer/appearance/index.html'));
    this.win = win;
    return win;
  }
}
