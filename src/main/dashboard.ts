import { app, BrowserWindow, dialog, ipcMain, shell, type BrowserWindowConstructorOptions, type WebContents } from 'electron';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { dashboardArtIds, isViewId, type FeatureId, type FeatureTile, type ViewId } from '../core/dashboard';
import { acceleratorFromPress, isHotkeyId, type HotkeyId, type KeybindCheck, type KeybindRow, type KeyPress } from '../core/keybinds';
import { updateBanner, type UpdateState } from '../core/update-status';
import { DASHBOARD_IPC, type DashboardState, type PageArea } from '../shared/dashboard-ipc';
import { HostedPage, type PageHost, type PageId, type PageShell } from './hosted-page';
import { log } from './logger';
import { pageQuery } from './page-query';
import type { MapTracker } from './map-tracker';
import type { SessionTracker } from './session-tracker';

/** How often an open dashboard refreshes (the clock itself ticks in the page). */
const REFRESH_MS = 5000;
/** How long to wait before asking for the item art again after the trade site couldn't be reached. */
const ART_RETRY_MS = 5 * 60_000;
/** Where an app's page goes before the window says (dashboard.css: the expanded rail and the top bar). */
const RAIL_WIDTH = 264;
const TOPBAR = 64;
const TITLE = 'PoE2 Buddy';
/** How long the Keybinds page waits for a key press before giving up. */
const CAPTURE_MS = 15_000;
const VIEW_TITLES: Record<ViewId, string> = { maps: 'Map history', keybinds: 'Keybinds', general: 'General settings' };

export type Launchers = Partial<Record<Exclude<FeatureId, ViewId>, () => void>>;

/** What the settings pages and the update banner read and change, from src/main/index.ts. */
export interface SettingsHooks {
  keybinds(): KeybindRow[];
  /** Checks, saves and registers a hotkey's new key ('' turns it off). */
  setHotkey(id: HotkeyId, accelerator: string): KeybindCheck;
  /** The key a hotkey has out of the box. */
  defaultKey(id: HotkeyId): string;
  /** Lets go of every global hotkey while a new key is pressed (true), then takes them back (false). */
  suspendHotkeys(on: boolean): void;
  guideVisible(): boolean;
  toggleGuide(): void;
  signedIn(): boolean;
  /** Signs in to pathofexile.com, or out when signed in. */
  toggleSignIn(): Promise<void>;
  settingsPath(): string;
  openSettingsFile(): void;
  reloadSettings(): Promise<void>;
  /** The app update's state (src/main/updater.ts). */
  updateState(): UpdateState;
  /** Quits and installs the downloaded update. */
  installUpdate(): void;
}

/** Looks up item art by Currency Exchange id: absolute image URLs, missing ids left out. */
export type ArtSource = (ids: string[]) => Promise<Record<string, string>>;

/** A key press from the renderer, checked (it comes from a web page). */
function keyPress(value: unknown): KeyPress | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.code !== 'string' || v.code.length > 32) return null;
  return { code: v.code, control: v.control === true, alt: v.alt === true, shift: v.shift === true, meta: v.meta === true };
}

/** A page area from the renderer, checked (it comes from a web page). */
function pageArea(value: unknown): PageArea | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const n = (k: string) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? Math.round(v[k] as number) : NaN);
  const area = { x: n('x'), y: n('y'), width: n('width'), height: n('height') };
  if (Object.values(area).some((x) => Number.isNaN(x) || x < 0) || area.width < 1 || area.height < 1) return null;
  return area;
}

/**
 * The app's main window: an ordinary desktop window (not an overlay) with
 * every feature down the left. It shows this play session's stats from
 * Client.txt (time played, maps, deaths, level-ups and experience per hour),
 * and the apps (currency exchange, loot filter designer, money making
 * guides, My sales, overlay appearance) open as pages inside it instead of
 * windows of their own. Clicking the tray icon opens it.
 */
export class DashboardWindow implements PageHost, PageShell {
  private win: BrowserWindow | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly pages = new Map<PageId, HostedPage>();
  /** What the window shows: the dashboard, an app's page or a settings page. */
  private current: PageId | ViewId | 'home' = 'home';
  /** The hotkey waiting for its new key, on the Keybinds page. */
  private capturing: HotkeyId | null = null;
  private captureTimer: NodeJS.Timeout | null = null;
  private keyNote: DashboardState['keyNote'] = null;
  /** The content area beside the rail, as the window last reported it. */
  private area: PageArea | null = null;
  private art: Record<string, string> = {};
  private artLoading = false;
  private artTriedAt = 0;
  /** The update version the player closed the banner for ("Later"). */
  private updateHidden: string | null = null;

  constructor(
    private readonly tracker: SessionTracker,
    private readonly tiles: () => FeatureTile[],
    private readonly launchers: Launchers,
    private readonly chooseLog: () => Promise<void>,
    private readonly settings: SettingsHooks,
    private readonly artSource?: ArtSource,
    private readonly maps?: MapTracker,
  ) {
    ipcMain.handle(DASHBOARD_IPC.load, async () => {
      void this.tracker.ensureStarted();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.launch, async (_e, id: unknown) => {
      if (isViewId(id)) {
        this.showView(id);
        return this.state();
      }
      const launch = typeof id === 'string' ? this.launchers[id as keyof Launchers] : undefined;
      if (launch) {
        try {
          launch();
        } catch (err) {
          log.warn(`Dashboard: could not open ${String(id)}`, err);
        }
      }
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.setCharacter, async (_e, name: unknown) => {
      this.tracker.setCharacter(typeof name === 'string' ? name.slice(0, 64) : '');
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.newSession, async (_e, on: unknown) => {
      this.tracker.setReset(on === true ? Date.now() : null);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.chooseLog, async () => {
      await this.chooseLog();
      await this.tracker.ensureStarted();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.home, async () => {
      this.showHome();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.captureKey, async (_e, id: unknown) => {
      if (isHotkeyId(id) && this.current === 'keybinds') this.startCapture(id);
      else this.stopCapture();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.pressKey, async (e, press: unknown) => {
      const key = keyPress(press);
      if (key && this.win && !this.win.isDestroyed() && e.sender === this.win.webContents) this.onCapturePress(key);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.editKey, async (_e, id: unknown, action: unknown) => {
      this.stopCapture();
      if (isHotkeyId(id) && (action === 'reset' || action === 'clear')) {
        this.setKey(id, action === 'reset' ? this.settings.defaultKey(id) : '');
      }
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.toggleGuide, async () => {
      this.settings.toggleGuide();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.account, async () => {
      await this.settings.toggleSignIn();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.settingsFile, async (_e, action: unknown) => {
      if (action === 'open') this.settings.openSettingsFile();
      else if (action === 'reload') await this.settings.reloadSettings();
      return this.state();
    });
    // ---- the Map history page (its settings are checked in MapTracker)
    ipcMain.handle(
      DASHBOARD_IPC.mapsPreview,
      async (_e, settings: unknown) => this.maps?.preview(settings) ?? { count: 0, sample: [], filter: { count: 0, sample: [] } },
    );
    ipcMain.handle(DASHBOARD_IPC.mapsSetup, async (_e, settings: unknown) => {
      this.maps?.setup(settings);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsEnable, async (_e, on: unknown) => {
      this.maps?.setEnabled(on === true);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsRecording, async (_e, settings: unknown) => {
      this.maps?.setRecording(settings);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsFfmpeg, async (_e, action: unknown) => {
      if (action === 'find') await this.maps?.findFfmpegAgain();
      else if (action === 'choose' && this.win && this.maps) {
        const picked = await dialog.showOpenDialog(this.win, {
          title: 'Where is ffmpeg.exe?',
          properties: ['openFile'],
          filters: [{ name: 'ffmpeg', extensions: ['exe'] }],
        });
        if (!picked.canceled && picked.filePaths[0]) this.maps.setFfmpeg(picked.filePaths[0]);
      }
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsFolder, async (_e, action: unknown) => {
      if (!this.maps) return this.state();
      if (action === 'open') {
        mkdirSync(this.maps.folder, { recursive: true });
        void shell.openPath(this.maps.folder);
      } else if (action === 'choose' && this.win) {
        const picked = await dialog.showOpenDialog(this.win, {
          title: 'Where should map videos and clips go?',
          defaultPath: this.maps.folder,
          properties: ['openDirectory', 'createDirectory'],
        });
        if (!picked.canceled && picked.filePaths[0]) this.maps.setFolder(picked.filePaths[0]);
      }
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsClip, async (_e, runId: unknown, drop: unknown, pick: unknown) => {
      // Answers at once; the page hears when the clip is cut.
      void this.maps?.clip(runId, drop, pick);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsOpen, async (_e, runId: unknown, target: unknown, how: unknown) => {
      this.maps?.open(runId, target, how);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsStar, async (_e, runId: unknown, on: unknown) => {
      this.maps?.star(runId, on);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsClipAt, async (_e, runId: unknown, pick: unknown) => {
      // Answers at once; the page hears when the clip is cut.
      void this.maps?.clipAt(runId, pick);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsDeleteVideo, async (_e, runId: unknown) => {
      const video = this.maps?.videoOf(runId);
      if (video && this.maps && this.win) {
        const answer = await dialog.showMessageBox(this.win, {
          type: 'question',
          buttons: ['Move to Recycle Bin', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          title: 'Delete video',
          message: `Delete the video of ${video.name}?`,
          detail: 'It goes to the Recycle Bin. The map stays in your history, with its drops and clips.',
        });
        if (answer.response === 0) await this.maps.deleteVideo(runId);
      }
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsMontage, async (_e, request: unknown) => {
      // Making one answers at once; the page hears as each snap is cut.
      this.maps?.montage(request);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.mapsEnd, async (_e, runId: unknown) => {
      this.maps?.endMap(runId);
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.appUpdate, async (_e, action: unknown) => {
      const update = this.settings.updateState();
      if (update.kind === 'ready') {
        if (action === 'restart') this.settings.installUpdate();
        else if (action === 'later') this.updateHidden = update.version;
      }
      return this.state();
    });
    if (this.maps) this.maps.onChange = () => {
      if (this.current === 'maps') void this.push();
    };

    ipcMain.on(DASHBOARD_IPC.area, (e, value: unknown) => {
      const area = pageArea(value);
      if (!area || !this.win || this.win.isDestroyed() || e.sender !== this.win.webContents) return;
      this.area = area;
      this.layout();
    });
    this.tracker.onChange = () => void this.push();
  }

  /** The launchers the tiles can use (a tile without one is greyed). */
  get launchable(): ReadonlySet<FeatureId> {
    return new Set(Object.keys(this.launchers) as FeatureId[]);
  }

  /** Brings the window up on the dashboard itself (tray click, its hotkey). */
  open(): BrowserWindow {
    const win = this.ensureWindow();
    this.showHome();
    this.bringUp(win);
    return win;
  }

  // ---------------------------------------------------------------- pages (PageHost, PageShell)

  window(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  isShowing(id: PageId): boolean {
    return this.current === id;
  }

  /** An app's page: made the first time it opens, then shown in the window. */
  page(id: PageId, options: BrowserWindowConstructorOptions): HostedPage {
    const existing = this.pages.get(id);
    if (existing && !existing.isDestroyed()) {
      this.show(id);
      return existing;
    }
    const win = this.ensureWindow();
    const page = new HostedPage(id, options.title ?? id, this, options);
    page.on('closed', () => {
      if (this.pages.get(id) !== page) return;
      this.pages.delete(id);
      if (this.current === id) this.showHome();
    });
    page.view.setVisible(false);
    win.contentView.addChildView(page.view);
    this.pages.set(id, page);
    this.show(id);
    return page;
  }

  /** Shows an app's page (it must have been made with page()). */
  show(id: PageId): void {
    const win = this.ensureWindow();
    this.stopCapture();
    this.current = id;
    this.layout();
    this.bringUp(win);
    const page = this.pages.get(id);
    if (page && !page.isDestroyed()) page.webContents.focus();
    void this.push();
  }

  /** A settings page the dashboard draws itself (Keybinds, General). */
  showView(id: ViewId): void {
    const win = this.ensureWindow();
    this.stopCapture();
    this.keyNote = null;
    this.current = id;
    this.layout();
    this.bringUp(win);
    win.webContents.focus();
    void this.push();
  }

  /** Back to the dashboard itself. */
  showHome(): void {
    this.stopCapture();
    this.current = 'home';
    this.layout();
    const win = this.window();
    if (win && win.isFocused()) win.webContents.focus();
    void this.push();
  }

  /** What a key press in this window goes to: the page on show, or the dashboard. */
  activeContents(win: BrowserWindow): WebContents {
    if (win === this.win && this.current !== 'home' && !isViewId(this.current)) {
      const page = this.pages.get(this.current);
      if (page && !page.isDestroyed()) return page.webContents;
    }
    return win.webContents;
  }

  /** Puts the page on show over the content area and hides the rest. */
  private layout(): void {
    const win = this.window();
    if (!win) return;
    const page = this.current === 'home' || isViewId(this.current) ? undefined : this.pages.get(this.current);
    const view = isViewId(this.current) ? VIEW_TITLES[this.current] : page?.title;
    win.setTitle(view ? `${view} - ${TITLE}` : TITLE);
    let area = this.area;
    if (!area) {
      const { width, height } = win.getContentBounds();
      area = { x: RAIL_WIDTH, y: TOPBAR, width: Math.max(1, width - RAIL_WIDTH), height: Math.max(1, height - TOPBAR) };
    }
    for (const [id, p] of this.pages) {
      if (p.isDestroyed()) continue;
      const on = id === this.current;
      if (on) p.view.setBounds(area);
      p.view.setVisible(on);
    }
  }

  private bringUp(win: BrowserWindow): void {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  private ensureWindow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    void this.tracker.ensureStarted();
    const win = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1080,
      minHeight: 660,
      title: TITLE,
      backgroundColor: '#0b0b0e',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/dashboard.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    // The window's title names the page on show, not the dashboard page's own <title>.
    win.on('page-title-updated', (e) => e.preventDefault());
    win.on('blur', () => this.stopCapture());
    win.on('closed', () => {
      this.stopCapture();
      this.win = null;
      this.area = null;
      this.current = 'home';
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      // The apps' pages close with the window.
      for (const page of [...this.pages.values()]) page.destroy();
      this.pages.clear();
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadFile(join(__dirname, '../renderer/dashboard/index.html'), pageQuery());
    this.timer = setInterval(() => void this.push(), REFRESH_MS);
    this.win = win;
    return win;
  }

  // ---------------------------------------------------------------- keybinds

  /** Waits for the next key pressed in the window, with every global hotkey let go so it gets here. */
  private startCapture(id: HotkeyId): void {
    if (!this.capturing) this.settings.suspendHotkeys(true);
    this.capturing = id;
    this.keyNote = null;
    if (this.captureTimer) clearTimeout(this.captureTimer);
    this.captureTimer = setTimeout(() => this.stopCapture(), CAPTURE_MS);
  }

  /** Stops waiting for a key; the global hotkeys come back. */
  private stopCapture(): void {
    if (this.captureTimer) clearTimeout(this.captureTimer);
    this.captureTimer = null;
    if (!this.capturing) return;
    this.capturing = null;
    this.settings.suspendHotkeys(false);
    void this.push();
  }

  /** A key pressed on the Keybinds page while a hotkey waits for its new key. */
  private onCapturePress(press: KeyPress): void {
    const id = this.capturing;
    if (!id) return;
    if (press.code === 'Escape' && !press.control && !press.alt && !press.shift && !press.meta) {
      this.stopCapture();
      return;
    }
    const accelerator = acceleratorFromPress(press);
    // A modifier on its own: wait for the rest of the key.
    if (!accelerator) return;
    if (this.captureTimer) clearTimeout(this.captureTimer);
    this.captureTimer = null;
    this.capturing = null;
    // Registering the new key brings every hotkey back; a refused key needs them back by hand.
    if (!this.setKey(id, accelerator)) this.settings.suspendHotkeys(false);
    void this.push();
  }

  /** Changes a hotkey's key, noting on its row why when it can't. True when it changed. */
  private setKey(id: HotkeyId, accelerator: string): boolean {
    const result = this.settings.setHotkey(id, accelerator);
    this.keyNote = result.ok ? null : { id, text: result.reason, ok: false };
    return result.ok;
  }

  /** Hotkey behaviour: bring the dashboard up, or minimise the window if the dashboard is already in front. */
  toggle(): void {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible() && this.win.isFocused() && this.current === 'home') {
      this.win.minimize();
      return;
    }
    this.open();
  }

  /** Redraws the tiles (a hotkey or the guide's visibility changed). */
  refresh(): void {
    void this.push();
  }

  openDevTools(): void {
    this.open().webContents.openDevTools({ mode: 'detach' });
  }

  /** Uses this art instead of the trade site's (e2e runs). */
  setArt(art: Record<string, string>): void {
    this.art = { ...art };
    this.artTriedAt = Date.now();
    void this.push();
  }

  /**
   * Fetches the waystones' art once (the trade site's item list,
   * which the price check caches too), and again a while after a failure.
   */
  private loadArt(): void {
    if (!this.artSource || this.artLoading || Object.keys(this.art).length) return;
    if (Date.now() - this.artTriedAt < ART_RETRY_MS) return;
    this.artLoading = true;
    this.artTriedAt = Date.now();
    this.artSource(dashboardArtIds())
      .then((art) => {
        if (!Object.keys(this.art).length && Object.keys(art).length) {
          this.art = art;
          void this.push();
        }
      })
      .catch((err) => log.warn('Dashboard: no item art from the trade site', err))
      .finally(() => {
        this.artLoading = false;
      });
  }

  async state(): Promise<DashboardState> {
    this.loadArt();
    const tiles = this.tiles();
    return {
      version: app.getVersion(),
      tiles,
      snapshot: await this.tracker.snapshot(),
      logPath: this.tracker.logPath,
      picked: this.tracker.picked,
      loading: this.tracker.isLoading,
      art: { ...this.art },
      page: this.current,
      keybinds: this.settings.keybinds(),
      capturing: this.capturing,
      keyNote: this.keyNote,
      guideVisible: this.settings.guideVisible(),
      signedIn: this.settings.signedIn(),
      settingsPath: this.settings.settingsPath(),
      maps: this.current === 'maps' && this.maps ? this.maps.state() : null,
      update: updateBanner(this.settings.updateState(), this.updateHidden),
    };
  }

  private async push(): Promise<void> {
    const win = this.win;
    if (!win || win.isDestroyed() || win.webContents.isLoading()) return;
    try {
      const state = await this.state();
      if (!win.isDestroyed()) win.webContents.send(DASHBOARD_IPC.update, state);
    } catch (err) {
      log.warn('Dashboard: refresh failed', err);
    }
  }
}
