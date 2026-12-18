import { app, BrowserWindow, ipcMain, type BrowserWindowConstructorOptions, type WebContents } from 'electron';
import { join } from 'node:path';
import { atlasArt, dashboardArtIds, type FeatureId, type FeatureTile } from '../core/dashboard';
import { DASHBOARD_IPC, type DashboardState, type PageArea } from '../shared/dashboard-ipc';
import { HostedPage, type PageHost, type PageId, type PageShell } from './hosted-page';
import { log } from './logger';
import type { SessionTracker } from './session-tracker';

/** How often an open dashboard refreshes (the clock itself ticks in the page). */
const REFRESH_MS = 5000;
/** How long to wait before asking for the item art again after the trade site couldn't be reached. */
const ART_RETRY_MS = 5 * 60_000;
/** Where an app's page goes before the window says (dashboard.css: the narrow rail and the top bar). */
const RAIL_NARROW = 72;
const TOPBAR = 64;
const TITLE = 'PoE2 Price Checker';

export type Launchers = Partial<Record<FeatureId, () => void>>;

/** Looks up item art by Currency Exchange id: absolute image URLs, missing ids left out. */
export type ArtSource = (ids: string[]) => Promise<Record<string, string>>;

/** A page area from the renderer, checked (it comes from a web page). */
function pageArea(value: unknown): (PageArea & { narrow: boolean }) | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const n = (k: string) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? Math.round(v[k] as number) : NaN);
  const area = { x: n('x'), y: n('y'), width: n('width'), height: n('height') };
  if (Object.values(area).some((x) => Number.isNaN(x) || x < 0) || area.width < 1 || area.height < 1) return null;
  return { ...area, narrow: v.narrow === true };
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
  /** What the window shows: the dashboard or an app's page. */
  private current: PageId | 'home' = 'home';
  /** The content area with the narrow rail, as the window last reported it. */
  private area: PageArea | null = null;
  private art: Record<string, string> = {};
  private artLoading = false;
  private artTriedAt = 0;

  constructor(
    private readonly tracker: SessionTracker,
    private readonly tiles: () => FeatureTile[],
    private readonly launchers: Launchers,
    private readonly chooseLog: () => Promise<void>,
    private readonly artSource?: ArtSource,
  ) {
    ipcMain.handle(DASHBOARD_IPC.load, async () => {
      void this.tracker.ensureStarted();
      return this.state();
    });
    ipcMain.handle(DASHBOARD_IPC.launch, async (_e, id: unknown) => {
      const launch = typeof id === 'string' ? this.launchers[id as FeatureId] : undefined;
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
    ipcMain.on(DASHBOARD_IPC.area, (e, value: unknown) => {
      const area = pageArea(value);
      if (!area || !this.win || this.win.isDestroyed() || e.sender !== this.win.webContents || !area.narrow) return;
      this.area = { x: area.x, y: area.y, width: area.width, height: area.height };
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
    this.current = id;
    this.layout();
    this.bringUp(win);
    const page = this.pages.get(id);
    if (page && !page.isDestroyed()) page.webContents.focus();
    void this.push();
  }

  /** Back to the dashboard itself. */
  showHome(): void {
    this.current = 'home';
    this.layout();
    const win = this.window();
    if (win && win.isFocused()) win.webContents.focus();
    void this.push();
  }

  /** What a key press in this window goes to: the page on show, or the dashboard. */
  activeContents(win: BrowserWindow): WebContents {
    if (win === this.win && this.current !== 'home') {
      const page = this.pages.get(this.current);
      if (page && !page.isDestroyed()) return page.webContents;
    }
    return win.webContents;
  }

  /** Puts the page on show over the content area and hides the rest. */
  private layout(): void {
    const win = this.window();
    if (!win) return;
    const page = this.current === 'home' ? undefined : this.pages.get(this.current);
    win.setTitle(page ? `${page.title} - ${TITLE}` : TITLE);
    let area = this.area;
    if (!area) {
      const { width, height } = win.getContentBounds();
      area = { x: RAIL_NARROW, y: TOPBAR, width: Math.max(1, width - RAIL_NARROW), height: Math.max(1, height - TOPBAR) };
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
    win.on('closed', () => {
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
    void win.loadFile(join(__dirname, '../renderer/dashboard/index.html'));
    this.timer = setInterval(() => void this.push(), REFRESH_MS);
    this.win = win;
    return win;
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
   * Fetches the tiles' and waystones' art once (the trade site's item list,
   * which the price check caches too), and again a while after a failure.
   */
  private loadArt(): void {
    if (!this.artSource || this.artLoading || Object.keys(this.art).length) return;
    if (Date.now() - this.artTriedAt < ART_RETRY_MS) return;
    this.artLoading = true;
    this.artTriedAt = Date.now();
    this.artSource(dashboardArtIds(this.tiles()))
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
      art: { ...atlasArt(tiles), ...this.art },
      page: this.current,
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
