import { app, BrowserWindow, desktopCapturer, screen, type Display } from 'electron';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findRumourPanel, type RumourPanel } from '../core/expedition/rumours';
import { windowOverGame } from '../core/game-focus';
import { bundledModDatabase } from '../core/mods/load';
import { groupRevealOptions, matchRevealOptions, splitLinesByRects, type OcrLine, type OcrWord } from '../core/mods/reveal';
import {
  findRewardList,
  fuzzyNameLookup,
  isKnownRow,
  priceRewardRows,
  type RewardList,
  type RewardPrices,
  type RewardRow,
} from '../core/pricing/reward-rows';
import { RewardTradePrices } from '../core/pricing/reward-trade';
import type { PricingContext } from '../core/pricing/types';
import { REVEAL_IPC, type RevealState } from '../shared/reveal-ipc';
import { log } from './logger';
import { overlayGate } from './overlay-gate';
import { WindowsOcr } from './windows-ocr';

/**
 * Where the reveal options sit, as fractions of the game window. The Well of
 * Souls panel is centred; this box leaves room for other resolutions and UI
 * scales while keeping the inventory and minimap out of the OCR.
 */
const SCAN = { left: 0.2, top: 0.3, right: 0.8, bottom: 0.85 };
/** The whole display, for reward lists that can sit anywhere. */
const FULL = { left: 0, top: 0, right: 1, bottom: 1 };
/** Small game text OCRs better a bit larger. */
const MIN_SCAN_HEIGHT = 1100;
const AUTO_HIDE_MS = 60_000;
/**
 * Island Rumours show while the pointer is on an Uncharted Waters node: once
 * it moves this far (a share of the display's height) the game's panel is
 * gone, and so are the tags.
 */
const RUMOUR_POINTER_REACH = 0.05;
/** Room the in-progress pill needs (CSS px), to keep it on the display. */
const BUSY_PILL = { width: 220, height: 40 };

type Area = typeof SCAN;
type Rect = { x: number; y: number; width: number; height: number };

/** One OCR read of a screen check, as saved in screen-check-last.json. */
interface ReadRecord {
  /**
   * 'full': the whole display, where a reward list or Island Rumours are found;
   * 'list': a reward list read again, larger; 'well of souls': the middle.
   */
  read: 'full' | 'list' | 'well of souls';
  /** Fractions of the display. */
  area: Area;
  /** Screenshot pixels. */
  crop: Rect;
  zoom: number;
  /** Lines in screen DIPs, the app's own windows left out. */
  lines: OcrLine[];
  /** Lines inside the app's own windows, left out. */
  covered: OcrLine[];
  /** The reward list found in this read, with the matches left out of it. */
  list?: RewardList;
}

/** What the last screen check saw and did, saved for diagnosis (screen-check-last.json). */
interface CheckRecord {
  note: string;
  time: string;
  display: { id: number; bounds: Rect; scaleFactor: number };
  cursor: { x: number; y: number };
  screenshot?: { width: number; height: number };
  /** The app's own windows over the game when the screen was captured. */
  appWindows: { title: string; bounds: Rect }[];
  reads: ReadRecord[];
  /** What was shown: reward prices, Well of Souls badges, Island Rumours, or a message. */
  shown?: 'rewards' | 'well of souls' | 'rumours' | 'message';
  /** Island Rumours: each row as read, and the rumour it was matched to. */
  rumours?: { text: string; rumour?: string; guessed?: boolean; maybe?: string[] }[];
  message?: string;
  /** Where the price tags start (screen DIPs), for a reward list. */
  columnX?: number;
  /** Closed (hotkey again or Esc) before it finished: nothing was shown. */
  cancelled?: boolean;
}

/**
 * Tier badges for the Well of Souls reveal screen. The three options there
 * can't be copied, so a hotkey grabs the screen, reads it with Windows OCR,
 * matches each option to its mod and tier, and draws a badge to the right of
 * each option in a click-through overlay. The same hotkey prices a reward
 * list (Runes of Aldur...) and says what each Island Rumour on an Uncharted
 * Waters panel leads to. Press the hotkey again (or Esc) to hide it. Like
 * the other overlays it steps aside while another app is in front.
 */
export class RevealOverlay {
  private win: BrowserWindow | null = null;
  private ready: Promise<void> = Promise.resolve();
  private readonly ocr = new WindowsOcr();
  private hideTimer: NodeJS.Timeout | null = null;
  private lastState: RevealState | null = null;
  private busy = false;
  /** Set when the check under way was closed (hotkey again or Esc): its result is dropped. */
  private cancelled = false;
  private lookup: { index: object; idFor: (name: string) => string | undefined } | undefined;
  private gemLookup: { index: object; gemFor: (name: string) => string | undefined } | undefined;
  /** Trade prices of reward gems, kept between checks. */
  private readonly tradePrices = new RewardTradePrices();
  /** The reward list on screen while its gem rows are still being priced; `stopped` once it's closed. */
  private rewardRun: { stopped: boolean } | null = null;
  /** Hides Island Rumour tags when the pointer leaves the node (see RUMOUR_POINTER_REACH). */
  private pointerWatch: NodeJS.Timeout | null = null;

  constructor(
    private readonly hotkeyLabel: () => string,
    /** The item last checked with the tier checker, used for exact tier counts. */
    private readonly lastItem: () => { baseType: string; itemClass: string } | undefined,
    private readonly onVisibilityChange: (visible: boolean) => void,
    /** Pricing context (trade data + Currency Exchange prices), for reward lists. */
    private readonly pricing?: () => Promise<PricingContext>,
    /** Whether the game is the window in front; undefined when the foreground isn't followed. */
    private readonly gameInFront: () => boolean | undefined = () => undefined,
  ) {}

  get visible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  get state(): RevealState | null {
    return this.lastState;
  }

  /**
   * Hotkey: show badges for what's on screen now, or hide them if they're up.
   * Pressed again while the screen is still being read, it cancels the check.
   */
  async toggle(): Promise<void> {
    if (this.busy || (this.win && overlayGate.isOpen(this.win))) {
      this.hide();
      return;
    }
    this.busy = true;
    this.cancelled = false;
    this.stopRewardRun();
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const record: CheckRecord = {
      note: 'Boxes, lines and columnX are in screen DIPs; crops are in screenshot pixels. Overwritten by every screen check.',
      time: new Date().toISOString(),
      display: { id: display.id, bounds: display.bounds, scaleFactor: display.scaleFactor },
      cursor,
      appWindows: [],
      reads: [],
    };
    let shot: Electron.NativeImage | undefined;
    // Loads the overlay page (first use only) while the screen is captured.
    this.ensure();
    try {
      shot = await this.capture(display);
      record.screenshot = shot.getSize();
      // The app's own windows on screen with it: text read inside them is left out.
      record.appWindows = this.windowsOverGame();
      const covers = record.appWindows.map((w) => w.bounds);
      const read = async (name: ReadRecord['read'], area: Area, scale?: number): Promise<ReadRecord> => {
        const { lines, crop, zoom } = await this.readShot(display, shot!, area, scale);
        const { kept, covered } = splitLinesByRects(lines, covers);
        const result: ReadRecord = { read: name, area, crop, zoom, lines: kept, covered };
        record.reads.push(result);
        return result;
      };
      // Only once the screenshot is taken, so the indicator can't be read as part of the page.
      await this.showBusy(display, cursor);
      // First the whole screen: a reward list (Runes of Aldur...) can be anywhere.
      const full = await read('full', FULL);
      // An Uncharted Waters panel on the Atlas. Read at full size only: a
      // closer read of its handwriting came out worse (Dec 20 2026).
      const rumours = findRumourPanel(full.lines);
      if (rumours) {
        record.shown = 'rumours';
        record.rumours = rumours.rows.map((r) => ({
          text: r.text,
          rumour: r.rumour?.text,
          ...(r.guessed ? { guessed: true } : {}),
          ...(r.maybe ? { maybe: r.maybe.map((m) => m.text) } : {}),
        }));
        await this.showRumourPanel(rumours, display, cursor);
        return;
      }
      let found = await this.findList(full.lines);
      if (found) full.list = found.list;
      if (found && isList(found.list)) {
        // Read the list again, larger, so short rows and small text aren't missed.
        const near = await read('list', listArea(found.list.rows, display), 2);
        const again = await this.findList(near.lines);
        if (again) near.list = again.list;
        if (again && known(again.list.rows) >= known(found.list.rows)) found = again;
        record.shown = 'rewards';
        record.columnX = found.list.columnX;
        await this.showRewardRows(found.list, found.ctx, display);
        return;
      }
      // Otherwise the Well of Souls reveal, read again from the middle at a
      // larger size so its small text reads cleanly.
      const middle = await read('well of souls', SCAN);
      record.shown = await this.showLines(middle.lines, display);
    } catch (err) {
      log.error('Reveal tiers failed', err);
      record.shown = 'message';
      record.message = err instanceof Error ? err.message : String(err);
      await this.showMessage(display, record.message);
    } finally {
      record.cancelled = this.cancelled;
      this.busy = false;
      // Nothing replaced the indicator: don't leave it spinning.
      if (this.lastState?.status === 'busy') this.hide();
      if (shot) void saveCheck(shot, record);
    }
  }

  /**
   * Prices a reward list on screen (rows like "2x Exalted Orb") and shows a
   * price beside each row. Returns false when the lines hold no such list.
   * Test hook too (lines in screen DIPs).
   */
  async showRewards(lines: OcrLine[], display: Display = screen.getPrimaryDisplay()): Promise<boolean> {
    const found = await this.findList(lines);
    if (!found || !isList(found.list)) return false;
    await this.showRewardRows(found.list, found.ctx, display);
    return true;
  }

  /**
   * Shows what each Island Rumour on an Uncharted Waters panel leads to.
   * Returns false when the lines hold no such panel. Test hook too (lines in
   * screen DIPs).
   */
  async showRumours(lines: OcrLine[], display: Display = screen.getPrimaryDisplay()): Promise<boolean> {
    const panel = findRumourPanel(lines);
    if (!panel) return false;
    await this.showRumourPanel(panel, display);
    return true;
  }

  /** `pointer`: where the pointer was when the screen was read; moving it away hides the tags. */
  private async showRumourPanel(panel: RumourPanel, display: Display, pointer?: Electron.Point): Promise<void> {
    const { x: ox, y: oy } = display.bounds;
    await this.show(display, {
      status: 'rumours',
      rows: panel.rows.map((r) => ({ ...r, box: { ...r.box, x: r.box.x - ox, y: r.box.y - oy } })),
      left: panel.left - ox,
      right: panel.right - ox,
      hotkey: this.hotkeyLabel(),
    });
    if (pointer && this.win && overlayGate.isOpen(this.win)) this.watchPointer(pointer, display);
  }

  /**
   * The game's rumour panel is a hover tooltip: when the pointer moves off
   * the node it closes, and the tags beside it would point at nothing.
   */
  private watchPointer(from: Electron.Point, display: Display): void {
    this.stopPointerWatch();
    const reach = display.bounds.height * RUMOUR_POINTER_REACH;
    this.pointerWatch = setInterval(() => {
      const at = screen.getCursorScreenPoint();
      if (Math.hypot(at.x - from.x, at.y - from.y) > reach) this.hide();
    }, 150);
  }

  private stopPointerWatch(): void {
    if (this.pointerWatch) clearInterval(this.pointerWatch);
    this.pointerWatch = null;
  }

  /**
   * The app's own windows that sit over the game: the always-on-top overlays
   * (price overlay, campaign guide, tier checker), and any other window only
   * while it is in front (see windowOverGame). A window behind the game isn't
   * in the screenshot, and leaving out the text where it sits would leave out
   * the game's own: a one-row list behind the dashboard was lost that way.
   */
  private windowsOverGame(): { title: string; bounds: Rect }[] {
    const gameInFront = this.gameInFront();
    return BrowserWindow.getAllWindows()
      .filter((w) => w !== this.win && !w.isDestroyed() && w.isVisible() && !w.isMinimized())
      .filter((w) => windowOverGame({ alwaysOnTop: w.isAlwaysOnTop(), focused: w.isFocused() }, gameInFront))
      .map((w) => ({ title: w.getTitle(), bounds: w.getBounds() }));
  }

  /** The reward list in these lines (it may have no rows); undefined when trade data won't load. */
  private async findList(lines: OcrLine[]): Promise<{ list: RewardList; ctx: PricingContext } | undefined> {
    if (!this.pricing) return undefined;
    let ctx: PricingContext;
    let index;
    try {
      ctx = await this.pricing();
      index = await ctx.data.static();
    } catch (err) {
      log.warn('Reward prices: trade data unavailable', err);
      return undefined;
    }
    if (this.lookup?.index !== index) {
      const idFor = (n: string) => index.idFor(n);
      this.lookup = { index, idFor: fuzzyNameLookup(idFor, index.names()) };
    }
    const list = findRewardList(lines, this.lookup.idFor, (id) => index.groupFor(id), await this.gemNames(ctx));
    return { list, ctx };
  }

  /** Gem names for "Skill Level 20: ..." rows, from the trade site's item list. Undefined if it won't load. */
  private async gemNames(ctx: PricingContext): Promise<((name: string) => string | undefined) | undefined> {
    try {
      const bases = await ctx.data.baseTypes();
      if (this.gemLookup?.index !== bases) {
        this.gemLookup = { index: bases, gemFor: fuzzyNameLookup((n) => bases.gemFor(n), bases.gemNames()) };
      }
      return this.gemLookup.gemFor;
    } catch (err) {
      log.warn('Reward prices: gem list unavailable', err);
      return undefined;
    }
  }

  /**
   * Shows the list with its Currency Exchange prices at once, then prices
   * its gems on the trade site and fills each in as it comes.
   */
  private async showRewardRows(list: RewardList, ctx: PricingContext, display: Display): Promise<void> {
    this.stopRewardRun();
    const priced = await priceRewardRows(list.rows, ctx);
    const state = () => this.rewardState(priced, display, list.columnX);
    await this.show(display, state());
    if (!priced.rows.some((r) => r.pending) || !this.win || !overlayGate.isOpen(this.win)) return;
    const run = { stopped: false };
    this.rewardRun = run;
    const win = this.win;
    void this.tradePrices
      .priceGems(priced, ctx, () => this.update(state()), () => run.stopped || !overlayGate.isOpen(win))
      .catch((err) => log.warn('Reward gem prices failed', err))
      .finally(() => {
        if (this.rewardRun === run) this.rewardRun = null;
      });
  }

  /** `columnX` is in screen DIPs, like the rows; both move to window coordinates. */
  private rewardState(priced: RewardPrices, display: Display, columnX: number | undefined): RevealState {
    const { x: ox, y: oy } = display.bounds;
    return {
      status: 'rewards',
      rows: priced.rows.map((r) => ({ ...r, box: { ...r.box, x: r.box.x - ox, y: r.box.y - oy } })),
      ...(columnX !== undefined ? { columnX: columnX - ox } : {}),
      currency: priced.currency,
      source: priced.source,
      best: priced.best,
      warning: priced.warning,
      hotkey: this.hotkeyLabel(),
    };
  }

  /** Gem prices still coming in for the list on screen stop coming. */
  private stopRewardRun(): void {
    if (this.rewardRun) this.rewardRun.stopped = true;
    this.rewardRun = null;
  }

  /** New prices for the list already up: redrawn in place, and it stays up a while longer. */
  private update(state: RevealState): void {
    const win = this.win;
    if (!win || win.isDestroyed() || !overlayGate.isOpen(win)) return;
    this.lastState = state;
    win.webContents.send(REVEAL_IPC.state, state);
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), AUTO_HIDE_MS);
  }

  /** Matches OCR lines (in screen DIPs) and shows the badges, or a message when none match. Test hook too. */
  async showLines(lines: OcrLine[], display: Display = screen.getPrimaryDisplay()): Promise<'well of souls' | 'message'> {
    const options = groupRevealOptions(lines);
    const result = options.length ? matchRevealOptions(bundledModDatabase(), options, this.lastItem()) : undefined;
    // Stray HUD text or a list it can't price matches nothing: a "Not recognised"
    // badge beside each line of it would only get in the way.
    const known = result?.options.filter((o) => o.status !== 'unknown') ?? [];
    if (!result || !known.length) {
      await this.showMessage(
        display,
        'No reveal options found. Open the Well of Souls reveal or a reward list, or hover an Uncharted Waters node on the Atlas, then press the hotkey.',
      );
      return 'message';
    }
    // Badges are drawn in window coordinates.
    const { x: ox, y: oy } = display.bounds;
    const shifted = known.map((o) => ({ ...o, box: { ...o.box, x: o.box.x - ox, y: o.box.y - oy } }));
    await this.show(display, { status: 'result', ...result, options: shifted, hotkey: this.hotkeyLabel() });
    return 'well of souls';
  }

  hide(): void {
    if (this.busy) this.cancelled = true;
    this.stopRewardRun();
    this.stopPointerWatch();
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    // Also closes badges waiting for the game to come back to the front.
    if (this.win && overlayGate.hide(this.win)) this.onVisibilityChange(false);
  }

  openDevTools(): void {
    this.ensure().webContents.openDevTools({ mode: 'detach' });
  }

  destroy(): void {
    this.stopPointerWatch();
    this.ocr.stop();
    this.win?.destroy();
    this.win = null;
  }

  /** Grabs the middle of the display and OCRs it. Returns lines in screen DIPs. */
  private async capture(display: Display): Promise<Electron.NativeImage> {
    const sf = display.scaleFactor;
    const size = { width: Math.round(display.bounds.width * sf), height: Math.round(display.bounds.height * sf) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
    if (!source) throw new Error('Could not capture the screen.');
    return source.thumbnail;
  }

  /**
   * OCRs part of a screenshot (`area` in fractions of the display); lines and
   * their words come back in screen DIPs, with the crop (screenshot pixels)
   * and zoom they were read at.
   */
  private async readShot(
    display: Display,
    shot: Electron.NativeImage,
    area: Area,
    scale?: number,
  ): Promise<{ lines: OcrLine[]; crop: Rect; zoom: number }> {
    const real = shot.getSize();
    const crop = {
      x: Math.round(real.width * area.left),
      y: Math.round(real.height * area.top),
      width: Math.round(real.width * (area.right - area.left)),
      height: Math.round(real.height * (area.bottom - area.top)),
    };
    let image = shot.crop(crop);
    await this.ocr.warmUp();
    let zoom = scale ?? (area === SCAN && crop.height < MIN_SCAN_HEIGHT ? MIN_SCAN_HEIGHT / crop.height : 1);
    // Windows OCR refuses images past its size limit.
    zoom = Math.min(zoom, this.ocr.maxDimension / Math.max(crop.width, crop.height));
    if (zoom !== 1) image = image.resize({ width: Math.round(crop.width * zoom), quality: 'best' });
    // A fresh file per read: Windows can still hold the last one open in the
    // OCR helper, and writing over it then fails ("UNKNOWN: unknown error, open").
    const dir = join(app.getPath('temp'), 'poe2pc-ocr');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `screen-${process.pid}-${Date.now()}-${++ocrFileCount}.png`);
    writeFileSync(file, image.toPNG());
    let lines;
    try {
      lines = await this.ocr.read(file);
    } finally {
      // Best effort: files still locked or recent are left for the next sweep.
      sweepOcrFiles(dir);
    }
    // Image pixels -> screenshot pixels -> screen DIPs.
    const toScreenX = (px: number) => display.bounds.x + ((crop.x + px / zoom) * display.bounds.width) / real.width;
    const toScreenY = (py: number) => display.bounds.y + ((crop.y + py / zoom) * display.bounds.height) / real.height;
    const scaleX = display.bounds.width / real.width / zoom;
    const scaleY = display.bounds.height / real.height / zoom;
    log.info(`Reveal OCR: ${lines.map((l) => l.text).join(' | ')}`);
    const toScreen = (b: OcrWord): OcrWord => ({
      text: b.text,
      x: toScreenX(b.x),
      y: toScreenY(b.y),
      width: b.width * scaleX,
      height: b.height * scaleY,
    });
    const mapped = lines.map((l): OcrLine => (l.words ? { ...toScreen(l), words: l.words.map(toScreen) } : toScreen(l)));
    return { lines: mapped, crop, zoom };
  }

  private async showMessage(display: Display, message: string): Promise<void> {
    const at = { x: display.bounds.width / 2, y: display.bounds.height * 0.42 };
    await this.show(display, { status: 'message', message, at, hotkey: this.hotkeyLabel() }, 6000);
  }

  /** A small "Checking..." pill beside the cursor while the screen is read and priced. Test hook too. */
  async showBusy(display: Display = screen.getPrimaryDisplay(), cursor: Electron.Point = screen.getCursorScreenPoint()): Promise<void> {
    const { x: ox, y: oy, width, height } = display.bounds;
    // Below-right of the pointer, kept on the display.
    const at = {
      x: Math.max(8, Math.min(cursor.x - ox + 20, width - BUSY_PILL.width)),
      y: Math.max(8, Math.min(cursor.y - oy + 24, height - BUSY_PILL.height)),
    };
    await this.show(display, { status: 'busy', at, hotkey: this.hotkeyLabel() }, 0);
  }

  /** `hideAfter` 0 keeps it up until something replaces or hides it. */
  private async show(display: Display, state: RevealState, hideAfter = AUTO_HIDE_MS): Promise<void> {
    // The check this belongs to was cancelled: the overlay stays closed.
    if (this.busy && this.cancelled) return;
    // Whatever replaces Island Rumour tags no longer follows the pointer.
    this.stopPointerWatch();
    this.lastState = state;
    const win = this.ensure();
    win.setBounds(display.bounds);
    await this.ready;
    // Cancelled while the page was loading.
    if (win.isDestroyed() || (this.busy && this.cancelled)) return;
    win.webContents.send(REVEAL_IPC.state, state);
    overlayGate.show(win);
    this.onVisibilityChange(true);
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = hideAfter ? setTimeout(() => this.hide(), hideAfter) : null;
  }

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, '../preload/reveal.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    // Clicks go through to the game (you still pick an option there).
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.on('closed', () => (this.win = null));
    overlayGate.track(win);
    this.ready = win.loadFile(join(__dirname, '../renderer/reveal/index.html'));
    this.win = win;
    return win;
  }
}

function known(rows: RewardRow[]): number {
  return rows.filter(isKnownRow).length;
}

/**
 * findRewardList only returns rows when it found a list (two rows lined up,
 * or one row that can only be a reward row); one known row is enough to show.
 */
function isList(list: RewardList): boolean {
  return known(list.rows) >= 1;
}

/**
 * Keeps the last screen check for diagnosis, overwriting the one before:
 * screen-check-last.jpg (the screenshot) and screen-check-last.json (every
 * read's lines, the rows kept and left out and why, the tag column, what was
 * shown) in the settings folder. Best effort: a failure is only logged.
 */
async function saveCheck(shot: Electron.NativeImage, record: CheckRecord): Promise<void> {
  try {
    const dir = app.getPath('userData');
    await writeFile(join(dir, 'screen-check-last.jpg'), shot.toJPEG(80));
    await writeFile(join(dir, 'screen-check-last.json'), JSON.stringify(record, null, 1));
  } catch (err) {
    log.warn('Could not save the last screen check', err);
  }
}

/**
 * The part of the screen around a reward list, as fractions of the display:
 * rows are right-aligned, so longer rows reach further left, and the list may
 * run a couple of rows past the ones found. Above, it reaches far enough to
 * take in the list's heading even when the first read missed the top row.
 */
function listArea(rows: RewardRow[], display: Display): Area {
  const b = display.bounds;
  const right = Math.max(...rows.map((r) => r.box.x + r.box.width));
  const left = Math.min(...rows.map((r) => r.box.x));
  const height = Math.max(...rows.map((r) => r.box.height));
  const top = Math.min(...rows.map((r) => r.box.y));
  const bottom = Math.max(...rows.map((r) => r.box.y + r.box.height));
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return {
    left: clamp((Math.min(left, right - b.width * 0.35) - b.x) / b.width),
    right: clamp((right + height * 2 - b.x) / b.width),
    top: clamp((top - height * 10 - b.y) / b.height),
    bottom: clamp((bottom + height * 8 - b.y) / b.height),
  };
}

let ocrFileCount = 0;

/** Removes old OCR screenshots, skipping any Windows still has open. The Map history's drop reader uses it too. */
export function sweepOcrFiles(dir: string): void {
  try {
    for (const name of readdirSync(dir)) {
      try {
        const path = join(dir, name);
        // Leave files from a read that may still be under way.
        if (Date.now() - statSync(path).mtimeMs < 30_000) continue;
        rmSync(path, { force: true });
      } catch {
        // still open; try again next time
      }
    }
  } catch {
    // folder gone
  }
}
