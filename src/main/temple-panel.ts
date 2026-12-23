import { BrowserWindow, ipcMain, type Display } from 'electron';
import { join } from 'node:path';
import { gridFromBgrx, gridSize, watchChanges, watchPanel, type CellGrid } from '../core/panel-watch';
import {
  handAreas,
  looksLikeTemple,
  onBoard,
  readHand,
  readMedallions,
  readTemple,
  type Bitmap,
  type HandRead,
  type MedallionSpot,
  type TempleRead,
} from '../core/temple/screen';
import { TEMPLE_IPC, type TempleState } from '../shared/temple-ipc';
import type { GlobalMouse } from './global-mouse';
import { log } from './logger';
import { overlayGate } from './overlay-gate';
import { toPhysical } from './screen-pixels';

type Rect = { x: number; y: number; width: number; height: number };

/** The parts of the screen check (reveal-overlay.ts) the planner looks at the game through. */
export interface TempleScreen {
  capture(display: Display): Promise<Electron.NativeImage>;
  /** A coarse picture of part of the screen (physical pixels). */
  sample(rect: Rect, grid: { cols: number; rows: number }): Promise<CellGrid>;
  mouse: GlobalMouse;
}

/** What the Temple Console showed, in screenshot pixels. */
export interface TempleSight {
  temple: TempleRead;
  hand: HandRead;
  medallions: MedallionSpot[];
  width: number;
}

/** The console's gold name plate, in shares of the display's height around its middle: it goes when the console closes. */
const PLATE = { halfWidth: 0.1, top: 0.016, bottom: 0.044 };
/** After a click on the board, time for the game to put the room down. */
const PLACED_MS = 700;
/** For the plan to leave the screen before the screenshot, and the new one to be drawn before it is back. */
const CLEAR_MS = 120;
const DRAWN_MS = 40;
/** How often the cards and medallions are looked at. */
const HAND_LOOK_MS = 300;
/** When something on the board can't be made out (a tooltip over it, a room still landing): another look after this long, this many times. */
const AGAIN_MS = 1500;
const AGAIN_MOST = 3;

/**
 * Finds the Temple Console on a screenshot; undefined when it isn't there.
 * `sure`: the console's title was read, so an all but empty board counts too.
 */
export function seeTemple(shot: Electron.NativeImage, sure = false): TempleSight | undefined {
  const bitmap = bitmapOf(shot);
  if (!bitmap) return undefined;
  const temple = readTemple(bitmap);
  if (!sure && !looksLikeTemple(temple)) return undefined;
  return { temple, hand: readHand(bitmap, temple.grid), medallions: readMedallions(bitmap), width: bitmap.width };
}

function bitmapOf(shot: Electron.NativeImage): Bitmap | undefined {
  const { width, height } = shot.getSize();
  const data = shot.toBitmap();
  return data.length < width * height * 4 ? undefined : { data, width, height };
}

/**
 * The temple planner: the screen check (Ctrl+Q) opens it over the Temple
 * Console. It draws the biggest snake the temple can grow into on the board
 * itself (core/temple/snake.ts; the page works it out), with a panel beside
 * it.
 *
 * The window covers the display and lets every click through to the game but
 * those on its panel, so rooms are placed as usual. When a card or a
 * medallion is used, or after a click on the board, it looks again and goes
 * on from there. It closes with the hotkey, Esc, its close button, or by
 * itself once the console closes.
 */
export class TemplePanel {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private display: Display | null = null;
  private lastState: TempleState | null = null;
  private screen: TempleScreen | null = null;
  private unlisten: (() => void) | null = null;
  private watch: { stop(): void } | null = null;
  private handWatch: { stop(): void } | null = null;
  /** The next look at the board, when one is due. */
  private due: NodeJS.Timeout | null = null;
  private looksAgain = 0;
  private reading = false;

  constructor(
    private readonly hotkeyLabel: () => string,
    private readonly onVisibilityChange: () => void,
  ) {
    const from = (event: Electron.IpcMainEvent) => !!this.win && event.sender === this.win.webContents;
    ipcMain.on(TEMPLE_IPC.hover, (e, over: unknown) => {
      if (from(e)) this.win!.setIgnoreMouseEvents(over !== true, { forward: true });
    });
    ipcMain.on(TEMPLE_IPC.reread, (e) => {
      if (from(e)) void this.reread(true);
    });
    ipcMain.on(TEMPLE_IPC.close, (e) => {
      if (from(e)) this.hide();
    });
  }

  /** The screen check hands over its eyes and ears once it exists. */
  connect(access: TempleScreen): void {
    this.screen = access;
  }

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  /** On screen, or waiting for the game to come back to the front. */
  get open(): boolean {
    return !!this.win && overlayGate.isOpen(this.win);
  }

  /** Test hook: the state last sent to the page. */
  get state(): TempleState | null {
    return this.lastState;
  }

  /** Test hook: it sees this picture in place of the screen. */
  pretend(picture: Electron.NativeImage): void {
    const { screen: real } = this;
    if (!real) return;
    this.screen = {
      ...real,
      capture: async () => picture,
      sample: async (rect, { cols, rows }) => {
        const k = picture.getSize().width / toPhysical(this.display!.bounds, this.display!).width;
        const part = { x: Math.round(rect.x * k), y: Math.round(rect.y * k), width: Math.round(rect.width * k), height: Math.round(rect.height * k) };
        return gridFromBgrx(picture.crop(part).resize({ width: cols, height: rows }).toBitmap(), cols, rows);
      },
    };
  }

  /** Opens over the console seen on this display. */
  async show(sight: TempleSight, display: Display): Promise<void> {
    this.display = display;
    const state = this.stateOf(sight, display);
    this.lastState = state;
    const win = this.ensure();
    win.setBounds(display.bounds);
    win.setIgnoreMouseEvents(true, { forward: true });
    await this.ready;
    // Closed while the page was loading.
    if (win.isDestroyed() || this.lastState !== state) return;
    win.webContents.send(TEMPLE_IPC.state, state);
    win.setOpacity(1);
    overlayGate.show(win);
    this.onVisibilityChange();
    this.looksAgain = 0;
    this.listen(display);
    this.watchConsole(display);
    this.watchHand(display);
  }

  hide(): void {
    this.lastState = null;
    this.stopWatching();
    if (this.win && overlayGate.hide(this.win)) this.onVisibilityChange();
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.stopWatching();
    this.win?.destroy();
    this.win = null;
  }

  /** Screenshot pixels to the window's CSS pixels. */
  private stateOf({ temple, hand, medallions, width }: TempleSight, display: Display): TempleState {
    const k = display.bounds.width / width;
    const at = <T extends { x: number; y: number }>(p: T): T => ({ ...p, x: p.x * k, y: p.y * k });
    return {
      grid: { ...at(temple.grid), dx: temple.grid.dx * k, dy: temple.grid.dy * k },
      board: temple.board,
      hand: { cards: hand.cards.map(at), unknown: hand.unknown.map(at) },
      medallions: medallions.map(at),
      unsure: temple.unsure,
      hotkey: this.hotkeyLabel(),
    };
  }

  /**
   * Looks at the console again. The plan goes see-through for the
   * screenshot: hiding the window would hand Esc back to the game meanwhile.
   * `asked`: by the player, so whatever they changed in the panel goes too.
   */
  private async reread(asked = false): Promise<void> {
    const { win, display, screen: access, lastState } = this;
    if (!win || win.isDestroyed() || !display || !access || !lastState || !overlayGate.isActive) return;
    if (this.reading) {
      this.lookIn(PLACED_MS);
      return;
    }
    this.cancelDue();
    this.reading = true;
    try {
      win.setOpacity(0);
      await new Promise((r) => setTimeout(r, CLEAR_MS));
      const sight = seeTemple(await access.capture(display));
      // Closed meanwhile.
      if (this.lastState !== lastState || win.isDestroyed()) return;
      if (!sight) {
        log.info('Temple planner: the console is gone');
        this.hide();
        return;
      }
      const state = this.stateOf(sight, display);
      if (!asked) this.keepCovered(state, lastState);
      if (!asked && JSON.stringify(state) === JSON.stringify(lastState)) return;
      const rooms = state.board.filter(Boolean).length;
      log.info(`Temple planner: ${rooms} squares filled, ${state.hand.cards.length} cards, ${state.medallions.length} medallions`);
      this.lastState = state;
      win.webContents.send(TEMPLE_IPC.state, state);
      await new Promise((r) => setTimeout(r, DRAWN_MS));
    } catch (err) {
      log.warn('Temple planner: could not look again', err);
    } finally {
      this.reading = false;
      if (!win.isDestroyed()) win.setOpacity(1);
    }
  }

  /**
   * Rooms don't leave the board while the console is open, so a square that
   * can't be read any more has the pointer or a tooltip over it and keeps its
   * room. The same goes for a room just placed: it gets another look.
   */
  private keepCovered(state: TempleState, before: TempleState): void {
    let added = false;
    state.board.forEach((tile, i) => {
      if (tile) added ||= !before.board[i];
      else if (before.board[i]) state.board[i] = before.board[i]!;
    });
    state.unsure = state.unsure.filter((i) => !state.board[i]);
    const missing = state.hand.cards.length < before.hand.cards.length && !added;
    if (!missing && state.unsure.length <= before.unsure.length) {
      this.looksAgain = 0;
    } else if (this.looksAgain < AGAIN_MOST) {
      this.looksAgain++;
      this.lookIn(AGAIN_MS);
    }
  }

  /** Looks again when the cards or medallions change: most of what the player does on the console uses one. */
  private watchHand(display: Display): void {
    this.handWatch?.stop();
    if (!this.screen) return;
    const { x, y, width, height } = toPhysical(display.bounds, display);
    const areas = handAreas(width, height).map((a) => ({ ...a, x: a.x + x, y: a.y + y }));
    const watch = watchChanges({
      grab: async () => {
        const access = this.screen;
        if (!overlayGate.isActive || !access) return undefined;
        const grids: CellGrid[] = [];
        for (const area of areas) grids.push(await access.sample(area, gridSize(area.width, area.height, height / 90)));
        return grids;
      },
      onChange: async () => {
        if (this.handWatch === watch && (await this.handChanged(display))) await this.reread();
      },
      onError: (err) => log.warn('Temple planner: stopped watching the cards', err),
      intervalMs: HAND_LOOK_MS,
    });
    this.handWatch = watch;
  }

  /**
   * Whether the cards or medallions are others than the plan was made for,
   * and not just lit up under the pointer. Read with the plan left up: its
   * marks keep clear of them.
   */
  private async handChanged(display: Display): Promise<boolean> {
    const { lastState, screen: access } = this;
    if (!lastState || !access || this.reading) return !!lastState;
    const bitmap = bitmapOf(await access.capture(display));
    if (!bitmap || this.lastState !== lastState) return false;
    const k = bitmap.width / display.bounds.width;
    const { grid } = lastState;
    const hand = readHand(bitmap, { x: grid.x * k, y: grid.y * k, dx: grid.dx * k, dy: grid.dy * k });
    const names = (h: HandRead, m: MedallionSpot[]) => JSON.stringify([h.cards.map((c) => c.card), h.unknown.length, m.map((s) => [s.id, s.room])]);
    return names(hand, readMedallions(bitmap)) !== names(lastState.hand, lastState.medallions);
  }

  /** A click on the board may have placed a room: look again once it has settled. */
  private listen(display: Display): void {
    this.unlisten?.();
    const origin = toPhysical(display.bounds, display);
    this.unlisten =
      this.screen?.mouse.listen({
        mouseUp: (x, y) => {
          const state = this.lastState;
          if (!state) return;
          const k = display.bounds.width / origin.width;
          if (onBoard(state.grid, (x - origin.x) * k, (y - origin.y) * k)) this.lookIn(PLACED_MS);
        },
      }) ?? null;
  }

  private lookIn(ms: number): void {
    this.cancelDue();
    this.due = setTimeout(() => void this.reread(), ms);
  }

  private cancelDue(): void {
    if (this.due) clearTimeout(this.due);
    this.due = null;
  }

  /** Closes the planner once the console's name plate is gone (core/panel-watch.ts); the plan never covers it. */
  private watchConsole(display: Display): void {
    this.watch?.stop();
    const access = this.screen;
    if (!access) return;
    const { x, y, width, height } = toPhysical(display.bounds, display);
    const plate = {
      x: Math.round(x + width / 2 - PLATE.halfWidth * height),
      y: Math.round(y + PLATE.top * height),
      width: Math.round(2 * PLATE.halfWidth * height),
      height: Math.round((PLATE.bottom - PLATE.top) * height),
    };
    const cells = gridSize(plate.width, plate.height, plate.height / 4);
    const watch = watchPanel({
      grab: async () => (overlayGate.isActive ? access.sample(plate, cells) : undefined),
      onGone: () => {
        if (this.watch !== watch) return;
        log.info('Temple Console closed: hiding the plan');
        this.hide();
      },
      onError: (err) => log.warn('Temple planner: stopped watching for the console to close', err),
    });
    this.watch = watch;
  }

  private stopWatching(): void {
    this.cancelDue();
    this.unlisten?.();
    this.unlisten = null;
    this.watch?.stop();
    this.watch = null;
    this.handWatch?.stop();
    this.handWatch = null;
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      // Clicks on the panel work without activating it, so the game keeps the keyboard.
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/temple.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/temple/index.html'));
    this.win = win;
    return win;
  }
}
