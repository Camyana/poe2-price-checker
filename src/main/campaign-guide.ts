import { app, BrowserWindow, dialog, ipcMain, screen, shell } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppConfig } from '../core/config';
import { CAMPAIGN_GUIDE } from '../core/guide/campaign';
import { GuideEngine, validateGuide } from '../core/guide/engine';
import { parseLogLine } from '../core/guide/log-parser';
import type { CampaignGuide } from '../core/guide/types';
import { GUIDE_IPC, type GuideState } from '../shared/guide-ipc';
import { findClientLog } from './client-log';
import type { ConfigStore } from './config-store';
import { log } from './logger';
import { LogTailer, readLastLines } from './log-tailer';
import { overlayGate } from './overlay-gate';

interface Progress {
  position: number;
}

const MIN_HEIGHT = 120;
/** PoE2's minimap width as a share of the screen height (measured at 1440p). */
const MINIMAP_WIDTH_RATIO = 0.28;
const MAX_HEIGHT = 720;

/**
 * The campaign guide: a small click-through overlay pinned to a corner of
 * the screen that shows what to do in the current zone. It follows the
 * game's Client.txt to move on when you change zones; hotkeys step it by
 * hand.
 *
 * While switched on it shows itself only in zones the guide covers (campaign
 * zones and the act towns it lists) and hides in hideouts, maps, endgame
 * hubs and anywhere else. The toggle hotkey shows it anywhere until your
 * next zone change; hiding it where it showed by itself switches it off.
 *
 * The route comes from src/core/guide/campaign.ts unless the settings folder
 * holds a campaign-guide.json, which then replaces it.
 */
export class CampaignGuideOverlay {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private engine: GuideEngine;
  private tailer: LogTailer | null = null;
  private logPath: string | null = null;
  private locked = true;
  private height = 260;
  private lastZone = '';
  private lastZoneLevel: number | undefined;
  private pendingLevel: number | undefined;
  /** The zone the game last reported is one the guide covers. */
  private inGuidedZone = false;
  /** Shown by hand (hotkey, tray, unlocking): stays up until the next zone change. */
  private peek = false;
  /** Set by startAutoShow(). Until then zone changes never open the window. */
  private autoShow = false;

  /** Called when the window appears or disappears, e.g. to refresh the tray menu. */
  onVisibilityChange?: () => void;

  readonly guideFile = join(app.getPath('userData'), 'campaign-guide.json');
  private readonly progressFile = join(app.getPath('userData'), 'guide-progress.json');

  constructor(private readonly store: ConfigStore) {
    this.engine = new GuideEngine(this.loadGuide(), this.loadProgress().position);
    ipcMain.on(GUIDE_IPC.next, () => this.step(1));
    ipcMain.on(GUIDE_IPC.prev, () => this.step(-1));
    ipcMain.on(GUIDE_IPC.lock, () => this.setLocked(true));
    ipcMain.on(GUIDE_IPC.unlock, () => this.setLocked(false));
    ipcMain.on(GUIDE_IPC.hover, (_e, over: boolean) => {
      // While locked, only the corner button takes the mouse, and only while hovered.
      if (this.locked) this.win?.setIgnoreMouseEvents(!over, { forward: true });
    });
    ipcMain.on(GUIDE_IPC.resize, (_e, height: number) => this.fitHeight(height));
  }

  private get config(): AppConfig['guide'] {
    return this.store.get().guide;
  }

  /** Switched on and showing, or hidden only because another app is in front (overlay-gate.ts). */
  get visible(): boolean {
    return !!this.win && overlayGate.isOpen(this.win);
  }

  get isLocked(): boolean {
    return this.locked;
  }

  get followedLog(): string | null {
    return this.logPath;
  }

  /** (Re)starts following Client.txt, e.g. after the settings change. */
  async startLog(): Promise<void> {
    this.tailer?.stop();
    this.tailer = null;
    this.logPath = findClientLog(this.config.clientLog);
    if (!this.logPath || !existsSync(this.logPath)) {
      log.warn('Campaign guide: Client.txt not found. Pick it from the tray menu, or set guide.clientLog.');
      this.logPath = null;
      this.push();
      this.sync();
      return;
    }
    // Catch up with where you are right now from the end of the log.
    try {
      for (const line of await readLastLines(this.logPath)) this.handleLine(line, false);
    } catch (err) {
      log.warn('Campaign guide: could not read the end of Client.txt', err);
    }
    this.tailer = new LogTailer(this.logPath, (line) => this.handleLine(line, true));
    await this.tailer.start();
    log.info(`Campaign guide: following ${this.logPath}`);
    this.saveProgress();
    this.push();
    this.sync();
  }

  /**
   * From now on the guide shows itself in zones it covers and hides
   * everywhere else (while switched on). Called once at startup, after the
   * log has caught up.
   */
  startAutoShow(): void {
    this.autoShow = true;
    this.sync();
  }

  /** Feeds one log line. `live` lines refresh the overlay straight away. */
  handleLine(line: string, live: boolean): void {
    const event = parseLogLine(line);
    if (!event) return;
    if (event.type === 'area') {
      this.pendingLevel = event.areaLevel;
      this.engine.setAreaLevel(event.areaLevel);
    }
    else if (event.type === 'level') this.engine.setCharacter(event.character, event.characterClass, event.level);
    else {
      // The game can log the same zone twice (scene + "You have entered").
      if (event.name === this.lastZone) return;
      this.lastZone = event.name;
      // The level line comes just before the zone name; use it once.
      const level = this.pendingLevel;
      this.pendingLevel = undefined;
      this.lastZoneLevel = level;
      this.inGuidedZone = this.engine.covers(event.name, level);
      // A look you asked for ends when you change zones, unless you are moving the guide.
      if (this.locked) this.peek = false;
      if (this.engine.enterZone(event.name, level) && live) this.saveProgress();
    }
    if (live) {
      this.push();
      this.sync();
    }
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  /** Shows the guide now, wherever you are, and switches it on. */
  show(): void {
    this.remember({ showOnStart: true });
    this.peek = true;
    this.sync();
    this.push();
  }

  /**
   * Hides the guide. Closing a look you opened outside the guide's zones
   * keeps it switched on; hiding it where it showed by itself switches it
   * off until you show it again.
   */
  hide(): void {
    if (!this.peek || this.autoWanted) this.remember({ showOnStart: false });
    this.peek = false;
    this.sync();
  }

  step(delta: 1 | -1): void {
    if (delta > 0) this.engine.next();
    else this.engine.prev();
    this.saveProgress();
    this.push();
  }

  goToAct(actIndex: number): void {
    this.engine.goToAct(actIndex);
    this.saveProgress();
    this.push();
  }

  get acts(): string[] {
    return this.engine.guide.acts.map((a) => a.name);
  }

  get currentAct(): number {
    return this.engine.view().actIndex;
  }

  /**
   * Unlocked: the overlay takes the mouse so you can drag it by its header
   * and click its buttons. Locked: clicks go straight through to the game.
   */
  setLocked(locked: boolean): void {
    this.locked = locked;
    const win = this.ensure();
    win.setIgnoreMouseEvents(locked, { forward: true });
    win.setFocusable?.(!locked);
    if (!locked) this.show();
    if (locked) this.savePosition();
    this.push();
  }

  async chooseLogFile(): Promise<void> {
    const result = await dialog.showOpenDialog({
      title: 'Find Path of Exile 2\'s logs\\Client.txt',
      filters: [{ name: 'Client.txt', extensions: ['txt'] }],
      properties: ['openFile'],
    });
    const path = result.filePaths[0];
    if (result.canceled || !path) return;
    this.store.get().guide.clientLog = path;
    this.store.save();
    await this.startLog();
  }

  /** Writes the built-in route to campaign-guide.json (if missing) and opens it. */
  async editGuide(): Promise<void> {
    if (!existsSync(this.guideFile)) writeFileSync(this.guideFile, JSON.stringify(CAMPAIGN_GUIDE, null, 2) + '\n', 'utf8');
    await shell.openPath(this.guideFile);
  }

  /** Re-reads campaign-guide.json (or the built-in route) keeping your place. */
  reloadGuide(): void {
    this.engine = new GuideEngine(this.loadGuide(), this.engine.position);
    this.inGuidedZone = !!this.lastZone && this.engine.covers(this.lastZone, this.lastZoneLevel);
    this.lastZone = '';
    this.push();
    this.sync();
  }

  /** Puts the guide back in its default spot beside the minimap. */
  resetPosition(): void {
    this.remember({ x: -1, y: -1 });
    this.place();
  }

  resetProgress(): void {
    this.engine.goTo(0);
    this.saveProgress();
    this.push();
  }

  applyConfig(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.setOpacity(clampOpacity(this.config.opacity));
      this.place();
    }
    this.push();
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.tailer?.stop();
    this.win?.destroy();
    this.win = null;
  }

  /** Test hook: the state the overlay was last sent. */
  state(): GuideState {
    return this.buildState();
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: this.config.width,
      height: this.height,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      fullscreenable: false,
      hasShadow: false,
      title: 'Campaign guide',
      webPreferences: {
        preload: join(__dirname, '../preload/guide.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    // "screen-saver" keeps it above borderless-fullscreen games.
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents(this.locked, { forward: true });
    win.setOpacity(clampOpacity(this.config.opacity));
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    win.on('moved', () => {
      if (!this.locked) this.savePosition();
    });
    this.ready = win.loadFile(join(__dirname, '../renderer/guide/index.html'));
    this.ready.then(() => this.push()).catch((err) => log.error(err));
    this.win = win;
    return win;
  }

  /** In a zone the guide covers, or anywhere when it can't tell (no Client.txt). */
  private get autoWanted(): boolean {
    return this.autoShow && (!this.logPath || this.inGuidedZone);
  }

  /** Shows or hides the window to match the switch, the zone and any look you asked for. */
  private sync(): void {
    const wanted = this.config.showOnStart && (this.peek || this.autoWanted);
    if (wanted === this.visible) return;
    if (wanted) {
      const win = this.ensure();
      this.place();
      overlayGate.show(win);
      this.push();
    } else overlayGate.hide(this.win!);
    this.onVisibilityChange?.();
  }

  private place(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const { x, y, width } = this.config;
    const display = screen.getPrimaryDisplay().bounds;
    // Default: top right, just left of the game's minimap. The minimap scales
    // with screen height and is about 27% of it wide.
    const minimap = Math.round(display.height * MINIMAP_WIDTH_RATIO);
    const left = x >= 0 ? x : display.x + display.width - minimap - width - 12;
    const top = y >= 0 ? y : display.y + 12;
    win.setBounds({ x: Math.round(left), y: Math.round(top), width, height: this.height });
  }

  private fitHeight(height: number): void {
    if (!Number.isFinite(height)) return;
    this.height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)));
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    if (b.height !== this.height) win.setBounds({ ...b, height: this.height });
  }

  private savePosition(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    this.remember({ x: b.x, y: b.y });
  }

  private remember(patch: Partial<AppConfig['guide']>): void {
    const guide = this.store.get().guide;
    const changed = Object.entries(patch).some(([k, v]) => guide[k as keyof typeof guide] !== v);
    if (!changed) return;
    Object.assign(guide, patch);
    this.store.save();
  }

  private buildState(): GuideState {
    const keys = this.store.get().hotkeys;
    return {
      view: this.engine.view(),
      locked: this.locked,
      logPath: this.logPath,
      hotkeys: { next: label(keys.guideNext), prev: label(keys.guidePrev), toggle: label(keys.guideToggle) },
      opacity: clampOpacity(this.config.opacity),
    };
  }

  private push(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const state = this.buildState();
    void this.ready.then(() => {
      if (!win.isDestroyed()) win.webContents.send(GUIDE_IPC.state, state);
    });
  }

  private loadGuide(): CampaignGuide {
    if (!existsSync(this.guideFile)) return CAMPAIGN_GUIDE;
    try {
      const custom = JSON.parse(readFileSync(this.guideFile, 'utf8')) as CampaignGuide;
      const problems = validateGuide(custom);
      if (problems.length === 0) return custom;
      log.warn(`Campaign guide: ignoring ${this.guideFile}: ${problems.slice(0, 3).join(' ')}`);
    } catch (err) {
      log.warn(`Campaign guide: could not read ${this.guideFile}`, err);
    }
    return CAMPAIGN_GUIDE;
  }

  private loadProgress(): Progress {
    try {
      const p = JSON.parse(readFileSync(this.progressFile, 'utf8')) as Partial<Progress>;
      return { position: Number(p.position) || 0 };
    } catch {
      return { position: 0 };
    }
  }

  private saveProgress(): void {
    try {
      const progress: Progress = { position: this.engine.position };
      writeFileSync(this.progressFile, JSON.stringify(progress) + '\n', 'utf8');
    } catch (err) {
      log.warn('Campaign guide: could not save progress', err);
    }
  }
}

function clampOpacity(n: number): number {
  return Math.min(1, Math.max(0.3, Number.isFinite(n) ? n : 1));
}

/** "CommandOrControl+Shift+Right" -> "Ctrl+Shift+Right". */
export function label(accelerator: string): string {
  return accelerator.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl');
}
