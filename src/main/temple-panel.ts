import { BrowserWindow, ipcMain, screen, type Display } from 'electron';
import { join } from 'node:path';
import { changedShare, edited, GONE_SHARE, gridFromBgrx, gridSize, isBlank, SETTLE_MS, type CellGrid } from '../core/panel-watch';
import {
  boardArea,
  handAreas,
  looksLikeTemple,
  readHand,
  readMedallions,
  readTemple,
  rereadBoard,
  type Area,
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

/** The parts of the screen check (reveal-overlay.ts) the planner looks at the game through. */
export interface TempleScreen {
  capture(display: Display): Promise<Electron.NativeImage>;
  /** Part of the screen (physical pixels), shrunk to this many cells. */
  sample(rect: Area, grid: { cols: number; rows: number }): Promise<CellGrid>;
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
/** After the mouse is let go, time for the game to put the room down and close up the cards. */
const PLACED_MS = 600;
/** When something is still moving, or half gone: another look after this long. */
const SOON_MS = 350;
/** With nothing going on: a look now and then, for a console closed from the keyboard. */
const IDLE_MS = 2500;
/** For the plan to leave the screen before the screenshot, and the new one to be drawn before it is back. */
const CLEAR_MS = 120;
const DRAWN_MS = 40;
/** When a card went and no room came (a tooltip over it): another look after this long, this many times. */
const AGAIN_MS = 1200;
const AGAIN_MOST = 3;
/** Height of the display the parts are read at: the icons are still sharp enough, at under half the pixels of 1440. */
const READ_HEIGHT = 960;
/** How often the pointer is checked for being over the panel. */
const POINTER_MS = 60;
/** A press this old has surely ended, whatever was heard. */
const PRESS_MS = 10_000;

/**
 * Finds the Temple Console on a screenshot; undefined when it isn't there.
 * `sure`: the console's title was read, so an all but empty board counts too.
 */
export function seeTemple(shot: Electron.NativeImage, sure = false): TempleSight | undefined {
  const bitmap = bitmapOf(shot);
  if (!bitmap) return undefined;
  const temple = readTemple(bitmap);
  if (!sure && !looksLikeTemple(temple)) return undefined;
  const hand = readHand(bitmap, temple.grid);
  // At the Architect's console the player stands in the Architect's room, and their marker hides its icon.
  if (hand.rewards.length && temple.unsure.length === 1 && !temple.board.some((t) => t?.id === 'architect')) temple.board[temple.unsure.pop()!] = { id: 'architect' };
  return { temple, hand, medallions: readMedallions(bitmap), width: bitmap.width };
}

function bitmapOf(shot: Electron.NativeImage): Bitmap | undefined {
  const { width, height } = shot.getSize();
  const data = shot.toBitmap();
  return data.length < width * height * 4 ? undefined : { data, width, height };
}

/** Small pictures of what gives a change away: the name plate, and the cards and medallions. */
interface Glance {
  plate: CellGrid;
  hand: CellGrid[];
}

/**
 * The temple planner: the screen check (Ctrl+Q) opens it over the Temple
 * Console. It draws the biggest snake the temple can grow into on the board
 * itself (core/temple/snake.ts; the page works it out), with a panel beside
 * it.
 *
 * The window covers the display and lets every click through to the game but
 * those on its panel, so rooms are placed as usual, and the plan follows. It
 * closes with the hotkey, Esc, its close button, or by itself once the
 * console closes.
 *
 * Following must not cost the game any frames, or hold up the mouse:
 *  - it looks only after the mouse is let go, never while a card is dragged
 *    (and now and then while there is no card to see, or one is covered),
 *    and first at thumbnails of the cards and medallions. Only when those
 *    have changed does it read them, and the board after them, off pictures
 *    of just those parts;
 *  - the window doesn't ask Electron to forward mouse moves (`forward`):
 *    that hook runs on this process's main thread, so every wait there would
 *    be a wait for the mouse, in the game too. The pointer's place is checked
 *    against the panel's instead.
 */
export class TemplePanel {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private display: Display | null = null;
  private lastState: TempleState | null = null;
  private screen: TempleScreen | null = null;
  private unlisten: (() => void) | null = null;
  private pointer: NodeJS.Timeout | null = null;
  /** The panel's place on the window, and whether it's being dragged. */
  private place: Area = { x: 0, y: 0, width: 0, height: 0 };
  private held = false;
  private over = false;
  /** The next look, and whether one is going on. */
  private due: NodeJS.Timeout | null = null;
  private looking = false;
  /** What the last read was made of; null until the first look. */
  private known: Glance | null = null;
  /** The screen can't be sampled (a game in exclusive full screen), so clicks bring a whole new screenshot. */
  private blind = false;
  /** Looks running that didn't find the name plate, found the cards on the move, or left a card unaccounted for. */
  private away = 0;
  private moving = 0;
  private missing = 0;
  /** Reads made for the lit squares alone. */
  private relit = 0;
  /** The player asked for a whole new read. */
  private asked = false;
  /** Something was clicked since the cards were last looked at. */
  private clicked = false;
  /** When a mouse button went down (0: it's up), and whether any was heard since the panel opened. */
  private pressed = 0;
  private heard = false;
  private counts = { looks: 0, reads: 0 };

  constructor(
    private readonly hotkeyLabel: () => string,
    private readonly onVisibilityChange: () => void,
  ) {
    const from = (event: Electron.IpcMainEvent) => !!this.win && event.sender === this.win.webContents;
    ipcMain.on(TEMPLE_IPC.panel, (e, place: Area, held: unknown) => {
      if (!from(e)) return;
      this.place = place;
      this.held = held === true;
    });
    ipcMain.on(TEMPLE_IPC.reread, (e) => {
      if (!from(e)) return;
      this.asked = true;
      this.lookIn(0);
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

  /** Test hook: it sees this picture in place of the screen, after a click. */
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
    real.mouse.emit('mouseDown', 0, 0);
    real.mouse.emit('mouseUp', 0, 0);
  }

  /** Opens over the console seen on this display. */
  async show(sight: TempleSight, display: Display): Promise<void> {
    this.display = display;
    const state = this.stateOf(sight, display);
    this.lastState = state;
    log.info(`Temple planner: opened, ${inShort(state)}`);
    const win = this.ensure();
    win.setBounds(display.bounds);
    await this.ready;
    // Closed while the page was loading.
    if (win.isDestroyed() || this.lastState !== state) return;
    win.webContents.send(TEMPLE_IPC.state, state);
    win.setOpacity(1);
    overlayGate.show(win);
    this.onVisibilityChange();
    this.stopFollowing();
    this.listen();
    this.followPointer(win, display);
    this.lookIn(SETTLE_MS);
  }

  hide(): void {
    if (this.lastState) log.info(`Temple planner: closed after ${this.counts.looks} looks and ${this.counts.reads} reads`);
    this.lastState = null;
    this.stopFollowing();
    if (this.win && overlayGate.hide(this.win)) this.onVisibilityChange();
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.stopFollowing();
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
      hand: { cards: hand.cards.map(at), rewards: hand.rewards.map(at), unknown: hand.unknown.map(at) },
      medallions: medallions.map(at),
      unsure: temple.unsure,
      lit: temple.lit,
      hotkey: this.hotkeyLabel(),
    };
  }

  // -------------------------------------------------------------- following the player

  /** Every press and release anywhere: a look once the mouse has been let go for a moment. */
  private listen(): void {
    this.unlisten =
      this.screen?.mouse.listen({
        mouseDown: () => {
          this.heard = true;
          this.pressed = Date.now();
          this.cancelDue();
        },
        mouseUp: () => {
          this.heard = true;
          this.pressed = 0;
          this.clicked = true;
          this.lookIn(PLACED_MS);
        },
      }) ?? null;
  }

  private lookIn(ms: number): void {
    this.cancelDue();
    this.due = setTimeout(() => void this.look(), ms);
  }

  private cancelDue(): void {
    if (this.due) clearTimeout(this.due);
    this.due = null;
  }

  private async look(): Promise<void> {
    this.due = null;
    if (this.looking) {
      this.lookIn(SOON_MS);
      return;
    }
    this.looking = true;
    let next = IDLE_MS;
    try {
      if (this.asked) await this.reread(true);
      else if (overlayGate.isActive && Date.now() - this.pressed > PRESS_MS) next = await this.follow();
    } catch (err) {
      log.warn('Temple planner: could not look at the screen', err);
    } finally {
      this.looking = false;
    }
    // A click meanwhile has its own look coming.
    if (this.lastState && !this.due) this.lookIn(next);
  }

  /** Goes on from what the player has done since the last look. Returns how long to wait before the next. */
  private async follow(): Promise<number> {
    const { win, display, screen: access, lastState } = this;
    if (!win || win.isDestroyed() || !display || !access || !lastState) return IDLE_MS;
    const gone = () => this.lastState !== lastState || win.isDestroyed();
    if (this.blind) {
      if (this.clicked) await this.reread();
      return IDLE_MS;
    }
    this.counts.looks++;
    const { known } = this;
    const plate = await this.glancePlate(display, access);
    if (gone()) return IDLE_MS;
    if (known && changedShare(known.plate, plate) >= GONE_SHARE) {
      if (!this.away++) return SOON_MS;
      log.info('Temple Console closed: hiding the plan');
      this.hide();
      return IDLE_MS;
    }
    this.away = 0;
    // Nothing goes without a click. Should clicks not be heard here, the cards are looked at anyway.
    const { clicked } = this;
    const settled = !clicked && !this.missing && (!known || this.heard);
    // With no cards on screen, or one covered, there may be more to see: the console deals them a moment after it opens.
    if (known && settled && named(lastState) && !lastState.hand.unknown.length) return IDLE_MS;
    // Restricted Rooms go on the squares the game lights up: none seen yet, so a click may have brought them out.
    const relight = clicked && lastState.hand.rewards.length > 0 && !lastState.lit.length && this.relit < AGAIN_MOST;
    this.clicked = false;
    const hand = await this.glanceHand(display, access);
    if (gone()) return IDLE_MS;
    if (!known) {
      this.blind = [plate, ...hand].every(isBlank);
      if (this.blind) log.warn('Temple planner: the screen reads as black, so each click takes a whole screenshot');
      this.known = { plate, hand };
      if (this.blind) return IDLE_MS;
    } else if (!this.missing && !relight && !edited(known.hand, hand)) {
      return IDLE_MS;
    }

    const started = performance.now();
    const cards = await this.picture(display, access, handAreas(...this.sizeOf(display)));
    const k = cards.width / display.bounds.width;
    const grid = { x: lastState.grid.x * k, y: lastState.grid.y * k, dx: lastState.grid.dx * k, dy: lastState.grid.dy * k };
    let busy = performance.now();
    const read = { hand: readHand(cards, grid), medallions: readMedallions(cards) };
    let held = performance.now() - busy;
    if (gone()) return IDLE_MS;
    // A card lit up under the pointer, or picked up: the plan stands. Without a click it takes cards that weren't there before.
    if (!this.missing && !relight && (sameHand(read, lastState) || (settled && named(read) <= named(lastState)))) {
      this.known = { plate, hand };
      return IDLE_MS;
    }

    if (relight) this.relit++;
    // The plan goes see-through for the board's picture: hiding the window would hand Esc back to the game meanwhile.
    try {
      win.setOpacity(0);
      await wait(CLEAR_MS);
      const { grid: g } = lastState;
      const toScreen = this.sizeOf(display)[1] / display.bounds.height;
      const board = await this.picture(display, access, [boardArea({ x: g.x * toScreen, y: g.y * toScreen, dx: g.dx * toScreen, dy: g.dy * toScreen })]);
      // Cards still closing up: what was read is half of it.
      const now = await this.glanceHand(display, access);
      if (gone()) return IDLE_MS;
      if (edited(hand, now) && this.moving++ < AGAIN_MOST) {
        this.clicked = true;
        return SOON_MS;
      }
      this.moving = 0;
      busy = performance.now();
      const seen = rereadBoard(board, grid, lastState.board);
      held = Math.max(held, performance.now() - busy);
      const at = <T extends { x: number; y: number }>(p: T): T => ({ ...p, x: p.x / k, y: p.y / k });
      const state: TempleState = {
        ...lastState,
        ...seen,
        // With nothing lit for the moment, the squares that are still free stand.
        lit: seen.lit.length ? seen.lit : lastState.lit.filter((cell) => !seen.board[cell]),
        hand: { cards: read.hand.cards.map(at), rewards: read.hand.rewards.map(at), unknown: read.hand.unknown.map(at) },
        medallions: read.medallions.map(at),
      };
      this.known = { plate, hand: now };
      this.counts.reads++;
      const added = state.board.some((t, i) => t && !lastState.board[i]);
      const open = (this.missing > 0 || roomsHeld(state) < roomsHeld(lastState)) && !added;
      this.missing = open && this.missing < AGAIN_MOST ? this.missing + 1 : 0;
      await this.send(win, state, `in ${Math.round(performance.now() - started)} ms, ${Math.round(held)} at a time`);
      return this.missing ? AGAIN_MS : IDLE_MS;
    } finally {
      if (!win.isDestroyed()) win.setOpacity(1);
    }
  }

  private async send(win: BrowserWindow, state: TempleState, how: string): Promise<void> {
    if (JSON.stringify(state) === JSON.stringify(this.lastState)) return;
    log.info(`Temple planner: ${inShort(state)} (${how})`);
    this.lastState = state;
    win.webContents.send(TEMPLE_IPC.state, state);
    await wait(DRAWN_MS);
  }

  /**
   * Reads the whole console off a new screenshot. `asked`: by the player, so
   * whatever they changed in the panel goes too.
   */
  private async reread(asked = false): Promise<void> {
    const { win, display, screen: access, lastState } = this;
    this.asked = false;
    this.clicked = false;
    if (!win || win.isDestroyed() || !display || !access || !lastState || !overlayGate.isActive) return;
    try {
      win.setOpacity(0);
      await wait(CLEAR_MS);
      const sight = seeTemple(await access.capture(display));
      // Closed meanwhile.
      if (this.lastState !== lastState || win.isDestroyed()) return;
      if (!sight) {
        log.info('Temple planner: the console is gone');
        this.hide();
        return;
      }
      const state = this.stateOf(sight, display);
      if (asked) this.lastState = null;
      else state.board.forEach((tile, i) => (state.board[i] = tile ?? lastState.board[i]!));
      await this.send(win, state, asked ? 'asked for' : 'a whole screenshot');
      // The next look starts from here.
      this.known = null;
      this.missing = 0;
      this.lookIn(SETTLE_MS);
    } catch (err) {
      log.warn('Temple planner: could not look again', err);
    } finally {
      if (!win.isDestroyed()) win.setOpacity(1);
    }
  }

  private sizeOf(display: Display): [number, number] {
    const { width, height } = toPhysical(display.bounds, display);
    return [width, height];
  }

  private glancePlate(display: Display, access: TempleScreen): Promise<CellGrid> {
    const { x, y, width, height } = toPhysical(display.bounds, display);
    const plate = {
      x: Math.round(x + width / 2 - PLATE.halfWidth * height),
      y: Math.round(y + PLATE.top * height),
      width: Math.round(2 * PLATE.halfWidth * height),
      height: Math.round((PLATE.bottom - PLATE.top) * height),
    };
    return access.sample(plate, gridSize(plate.width, plate.height, plate.height / 4));
  }

  private async glanceHand(display: Display, access: TempleScreen): Promise<CellGrid[]> {
    const { x, y, width, height } = toPhysical(display.bounds, display);
    const grids: CellGrid[] = [];
    for (const a of handAreas(width, height)) grids.push(await access.sample({ ...a, x: a.x + x, y: a.y + y }, gridSize(a.width, a.height, height / 90)));
    return grids;
  }

  /** These parts of the display (its physical pixels), in a picture of all of it that is black elsewhere, READ_HEIGHT high at most. */
  private async picture(display: Display, access: TempleScreen, areas: readonly Area[]): Promise<Bitmap> {
    const { x, y, width, height } = toPhysical(display.bounds, display);
    const scale = Math.min(1, READ_HEIGHT / height);
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    const whole: Bitmap = { data: new Uint8Array(w * h * 4), width: w, height: h };
    for (const a of areas) {
      const part = await access.sample({ ...a, x: a.x + x, y: a.y + y }, { cols: Math.round(a.width * scale), rows: Math.round(a.height * scale) });
      const [left, top] = [Math.round(a.x * scale), Math.round(a.y * scale)];
      for (let r = 0; r < part.rows; r++) {
        for (let c = 0; c < part.cols; c++) {
          const from = (r * part.cols + c) * 3;
          const to = ((top + r) * w + left + c) * 4;
          whole.data[to] = part.rgb[from + 2]!;
          whole.data[to + 1] = part.rgb[from + 1]!;
          whole.data[to + 2] = part.rgb[from]!;
        }
      }
    }
    return whole;
  }

  /** Clicks are the panel's while the pointer is over it, and the game's anywhere else. */
  private followPointer(win: BrowserWindow, display: Display): void {
    this.pointer = setInterval(() => {
      if (win.isDestroyed()) return;
      const at = screen.getCursorScreenPoint();
      const [x, y] = [at.x - display.bounds.x - this.place.x, at.y - display.bounds.y - this.place.y];
      const over = this.held || (x >= 0 && y >= 0 && x < this.place.width && y < this.place.height);
      if (over === this.over) return;
      this.over = over;
      win.setIgnoreMouseEvents(!over);
    }, POINTER_MS);
  }

  private stopFollowing(): void {
    this.cancelDue();
    this.unlisten?.();
    this.unlisten = null;
    if (this.pointer) clearInterval(this.pointer);
    this.pointer = null;
    if (this.over && this.win && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(true);
    this.over = false;
    this.held = false;
    this.known = null;
    this.blind = false;
    this.away = 0;
    this.moving = 0;
    this.missing = 0;
    this.relit = 0;
    this.asked = false;
    this.clicked = false;
    this.pressed = 0;
    this.heard = false;
    this.counts = { looks: 0, reads: 0 };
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
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/temple/index.html'));
    this.win = win;
    return win;
  }
}

/** Whether these are the cards and medallions the plan was made for. */
function sameHand(read: { hand: HandRead; medallions: MedallionSpot[] }, { hand, medallions }: TempleState): boolean {
  const names = (h: HandRead, m: MedallionSpot[]) => JSON.stringify([h.cards.map((c) => c.card), h.rewards.map((r) => r.id), h.unknown.length, m.map((s) => [s.id, s.room])]);
  return names(read.hand, read.medallions) === names(hand, medallions);
}

/** How many cards and medallions were read. */
const named = ({ hand, medallions }: { hand: HandRead; medallions: MedallionSpot[] }) => hand.cards.length + hand.rewards.length + medallions.length;

const inShort = ({ board, hand, medallions, lit }: TempleState) =>
  `${board.filter(Boolean).length} squares filled, ${hand.cards.length} cards${hand.rewards.length ? `, ${hand.rewards.length} Restricted Rooms for ${lit.length} squares` : ''}${hand.unknown.length ? ` and ${hand.unknown.length} not known` : ''}, ${medallions.length} medallions`;

/** How many rooms the player can still place. */
const roomsHeld = ({ hand, medallions }: TempleState) => hand.cards.length + hand.rewards.length + medallions.filter((m) => m.room).length;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
