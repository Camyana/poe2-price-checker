import { BrowserWindow, ipcMain, screen, type Display, type Point } from 'electron';
import { join } from 'node:path';
import { biomeReport, BIOME_PASSIVES, normalizeTaken } from '../core/atlas/map-biomes';
import { keepOn, nearPanel, panelPlace, type MapTooltip } from '../core/atlas/map-tooltip';
import { BIOMES_IPC, type BiomePanelState, type BiomeView } from '../shared/biomes-ipc';
import type { ConfigStore } from './config-store';
import { overlayGate } from './overlay-gate';

/** Window width by view, in CSS pixels; the height fits the content. */
const WIDTH: Record<BiomeView, number> = { map: 400, picker: 740 };
const MIN_HEIGHT = 90;
/** How far from the hovered map the pointer may go (a share of the display's height). */
const POINTER_REACH = 0.05;
const POINTER_POLL_MS = 150;
/** The pointer must be away for this many looks running, so cutting a corner doesn't close the panel. */
const POINTER_LOOKS = 4;

/**
 * The biome panel: the screen check (Ctrl+Q) opens it beside a map hovered on
 * the Atlas. It shows the map's biomes, the ones the player's Atlas passives
 * add, and what those passives do there. The game tells no other program
 * which passives are taken, so the player marks them once in the panel's
 * picker; they're kept in config.json (atlas.passives).
 *
 * Unlike the screen check's tags it takes clicks, but never the keyboard
 * (focusable: false, like the price overlay). The game's tooltip closes when
 * the pointer leaves the map; the panel stays while the pointer is on it or
 * on its way there. While the picker shows it stays until closed, so the
 * player can open their Atlas tree in the game and read the passives off it.
 */
export class BiomePanel {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private tooltip: MapTooltip | null = null;
  private view: BiomeView = 'map';
  private height = 240;
  /** Where the map was hovered; undefined in e2e runs, whose pointer is somewhere else. */
  private hovered: Point | undefined;
  private area = { x: 0, y: 0, width: 0, height: 0 };
  private reach = 0;
  private pointerWatch: NodeJS.Timeout | null = null;
  private lastState: BiomePanelState | null = null;

  constructor(
    private readonly store: ConfigStore,
    private readonly hotkeyLabel: () => string,
    private readonly onVisibilityChange: () => void,
  ) {
    const from = (event: Electron.IpcMainEvent) => !!this.win && event.sender === this.win.webContents;
    ipcMain.on(BIOMES_IPC.setTaken, (e, taken: unknown) => {
      if (!from(e)) return;
      this.store.get().atlas.passives = normalizeTaken(taken);
      this.store.save();
      void this.send();
    });
    ipcMain.on(BIOMES_IPC.setView, (e, view: unknown) => {
      if (from(e)) this.setView(view === 'picker' ? 'picker' : 'map');
    });
    ipcMain.on(BIOMES_IPC.resize, (e, height: unknown) => {
      if (from(e) && typeof height === 'number' && Number.isFinite(height)) this.fitHeight(height);
    });
    ipcMain.on(BIOMES_IPC.close, (e) => {
      if (from(e)) this.hide();
    });
  }

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  /** On screen, or waiting for the game to come back to the front. */
  get open(): boolean {
    return !!this.win && overlayGate.isOpen(this.win);
  }

  /** Test hook: the state last sent to the panel. */
  get state(): BiomePanelState | null {
    return this.lastState;
  }

  /** Opens beside a map's tooltip. `hovered`: where the pointer was, which closes the panel once it leaves. */
  async show(tooltip: MapTooltip, display: Display, hovered?: Point): Promise<void> {
    this.tooltip = tooltip;
    this.hovered = hovered;
    this.area = display.workArea;
    this.reach = display.bounds.height * POINTER_REACH;
    // The first time there is nothing to show yet: ask which passives are taken.
    this.view = this.store.get().atlas.setUp ? 'map' : 'picker';
    const win = this.ensure();
    const size = this.size();
    win.setBounds({ ...panelPlace(tooltip, size, this.area), ...size });
    await this.send();
    // Closed while the page was loading.
    if (win.isDestroyed() || this.tooltip !== tooltip) return;
    overlayGate.show(win);
    this.onVisibilityChange();
    this.watchPointer();
  }

  hide(): void {
    this.tooltip = null;
    this.stopPointerWatch();
    if (this.win && overlayGate.hide(this.win)) this.onVisibilityChange();
  }

  /** The pointer has gone to another map, so the hotkey means that one rather than "close". */
  pointerElsewhere(): boolean {
    if (!this.win || !this.hovered) return false;
    return !nearPanel(screen.getCursorScreenPoint(), this.hovered, this.win.getBounds(), this.reach / 2);
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.stopPointerWatch();
    this.win?.destroy();
    this.win = null;
  }

  private setView(view: BiomeView): void {
    // Leaving the picker is "these are my passives", none at all included.
    if (this.view === 'picker' && view === 'map' && !this.store.get().atlas.setUp) {
      this.store.get().atlas.setUp = true;
      this.store.save();
    }
    this.view = view;
    this.resize();
    void this.send();
    this.watchPointer();
  }

  private async send(): Promise<void> {
    if (!this.tooltip) return;
    const { name, biomes, biomeText } = this.tooltip;
    const { passives, setUp } = this.store.get().atlas;
    // Checked again here: config.json can be edited by hand.
    const taken = normalizeTaken(passives);
    const state: BiomePanelState = {
      view: this.view,
      map: { name, biomes, biomeText },
      report: biomeReport(biomes, taken),
      passives: BIOME_PASSIVES,
      taken,
      setUp,
      hotkey: this.hotkeyLabel(),
    };
    this.lastState = state;
    const win = this.ensure();
    await this.ready;
    if (!win.isDestroyed()) win.webContents.send(BIOMES_IPC.state, state);
  }

  private size(): { width: number; height: number } {
    return { width: Math.min(WIDTH[this.view], this.area.width), height: Math.min(this.height, this.area.height) };
  }

  private fitHeight(height: number): void {
    const next = Math.round(Math.max(MIN_HEIGHT, height));
    if (next === this.height) return;
    this.height = next;
    this.resize();
  }

  /** Sizes the window where it stands now (it can be dragged by its title bar), kept on the screen. */
  private resize(): void {
    const win = this.win;
    if (!win || win.isDestroyed() || !this.tooltip) return;
    const now = win.getBounds();
    const size = this.size();
    // One left of the map keeps its right edge, so it doesn't grow over the tooltip.
    const leftOfMap = now.x + now.width <= this.tooltip.box.x;
    win.setBounds({ ...keepOn({ x: leftOfMap ? now.x + now.width - size.width : now.x, y: now.y }, size, this.area), ...size });
  }

  private watchPointer(): void {
    this.stopPointerWatch();
    const hovered = this.hovered;
    if (!hovered || this.view === 'picker') return;
    let away = 0;
    this.pointerWatch = setInterval(() => {
      if (!this.win || this.win.isDestroyed()) return this.stopPointerWatch();
      const near = nearPanel(screen.getCursorScreenPoint(), hovered, this.win.getBounds(), this.reach);
      away = near ? 0 : away + 1;
      if (away >= POINTER_LOOKS) this.hide();
    }, POINTER_POLL_MS);
  }

  private stopPointerWatch(): void {
    if (this.pointerWatch) clearInterval(this.pointerWatch);
    this.pointerWatch = null;
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: WIDTH.map,
      height: this.height,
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
        preload: join(__dirname, '../preload/biomes.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/biomes/index.html'));
    this.win = win;
    return win;
  }
}
