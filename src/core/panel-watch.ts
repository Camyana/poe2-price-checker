import type { Box } from './mods/reveal';

/**
 * Watches one of the game's panels (the reward list a screen check priced)
 * and says when it has closed, so the tags beside it can go too. The game
 * draws its panels itself and tells nobody when one closes, so the only way
 * to know is to look: a coarse picture of the panel's area (the mean colour
 * of cells about a text line high) is taken when the tags go up, and again
 * every WATCH_INTERVAL_MS. Once most of the cells have changed colour, twice
 * running, the panel is gone.
 *
 * Most of the cells, not some: a tooltip from hovering a row covers part of
 * the list and goes again, and a glowing rune flickers, while a closed
 * panel's parchment gives way to the world behind it everywhere at once.
 */

/** A coarse picture of part of the screen: the mean colour of each cell. */
export interface CellGrid {
  cols: number;
  rows: number;
  /** Red, green and blue of each cell, row by row. */
  rgb: Uint8Array;
}

/** How often the panel is looked at while its tags are up. */
export const WATCH_INTERVAL_MS = 400;
/**
 * Wait before the first look, which every later one is compared to: the
 * overlay has to have redrawn ("Checking..." gone) by then.
 */
export const SETTLE_MS = 300;
/** A cell has changed when one of its colour channels moved more than this (0-255). */
export const CELL_TOLERANCE = 30;
/** The panel is gone once this share of its cells has changed... */
export const GONE_SHARE = 0.65;
/** ...on this many looks in a row (a moment's flicker isn't a closed panel). */
export const GONE_LOOKS = 2;
/** Cells in one picture at most: the helper sends them as text. */
const MAX_CELLS = 2400;

/** A grid from the helper's bytes: 4 a cell (blue, green, red, unused), row by row. */
export function gridFromBgrx(bgrx: Uint8Array, cols: number, rows: number): CellGrid {
  const cells = cols * rows;
  if (!cells || bgrx.length < cells * 4) throw new Error(`Screen sample too short: ${bgrx.length} bytes for ${cols}x${rows} cells`);
  const rgb = new Uint8Array(cells * 3);
  for (let i = 0; i < cells; i++) {
    rgb[i * 3] = bgrx[i * 4 + 2]!;
    rgb[i * 3 + 1] = bgrx[i * 4 + 1]!;
    rgb[i * 3 + 2] = bgrx[i * 4]!;
  }
  return { cols, rows, rgb };
}

/** How many cells about `cell` pixels square cover an area, at least one each way. */
export function gridSize(width: number, height: number, cell: number): { cols: number; rows: number } {
  let size = Math.max(4, cell);
  // A huge area with small text: bigger cells, not a longer message.
  while (Math.max(1, Math.round(width / size)) * Math.max(1, Math.round(height / size)) > MAX_CELLS) size *= 1.25;
  return { cols: Math.max(1, Math.round(width / size)), rows: Math.max(1, Math.round(height / size)) };
}

/** Share of the cells (0 to 1) whose colour moved more than `tolerance` between two pictures of one area. */
export function changedShare(before: CellGrid, after: CellGrid, tolerance = CELL_TOLERANCE): number {
  if (before.cols !== after.cols || before.rows !== after.rows) return 1;
  const cells = before.cols * before.rows;
  let changed = 0;
  for (let i = 0; i < cells; i++) {
    const o = i * 3;
    const moved = Math.max(
      Math.abs(before.rgb[o]! - after.rgb[o]!),
      Math.abs(before.rgb[o + 1]! - after.rgb[o + 1]!),
      Math.abs(before.rgb[o + 2]! - after.rgb[o + 2]!),
    );
    if (moved > tolerance) changed++;
  }
  return changed / cells;
}

/**
 * Nothing in the picture is lit. GDI sees a game in exclusive full screen as
 * black, and a black panel can't be told from a closed one.
 */
export function isBlank(grid: CellGrid): boolean {
  return grid.rgb.every((v) => v <= 10);
}

/**
 * The part of the screen to watch for a list: from its leftmost row to its
 * tag column (the tags start a little right of `right`, and must not be in
 * the picture), top row to bottom row. Same units as the boxes. Undefined
 * when there's nothing to watch.
 */
export function rowsArea(boxes: readonly Box[], right?: number): Box | undefined {
  if (!boxes.length) return undefined;
  const left = Math.min(...boxes.map((b) => b.x));
  const edge = Math.min(right ?? Infinity, Math.max(...boxes.map((b) => b.x + b.width)));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  if (edge - left < 4 || bottom - top < 4) return undefined;
  return { x: left, y: top, width: edge - left, height: bottom - top };
}

/** What counts as a change to a list whose own entries matter: far less than the whole picture (watchChanges). */
export const EDIT_TOLERANCE = 14;
export const EDIT_SHARE = 0.02;

export interface ChangeWatchOptions {
  /** Takes pictures of the watched areas now; undefined when they can't be judged at the moment. Throwing stops the watch. */
  grab: () => Promise<CellGrid[] | undefined>;
  /** An area changed, and has been still again for a look. Awaited before the next look. */
  onChange: () => Promise<void> | void;
  onError?: (err: unknown) => void;
  intervalMs?: number;
}

/**
 * Watches parts of the screen whose contents come and go (the Temple
 * Console's cards and medallions) and says each time they have changed and
 * settled, until `stop` is called.
 */
export function watchChanges(options: ChangeWatchOptions): { stop(): void } {
  const interval = options.intervalMs ?? WATCH_INTERVAL_MS;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** What was there when a change was last reported, and at the last look. */
  let known: CellGrid[] | undefined;
  let last: CellGrid[] | undefined;
  const differs = (a: CellGrid[], b: CellGrid[]) => a.some((grid, i) => changedShare(grid, b[i]!, EDIT_TOLERANCE) >= EDIT_SHARE);
  const look = async (): Promise<void> => {
    timer = null;
    try {
      const now = await options.grab();
      if (stopped) return;
      if (now) {
        if (!known && now.every(isBlank)) throw new Error('The screen reads as black');
        known ??= now;
        const settled = last && !differs(last, now);
        last = now;
        if (settled && differs(known, now)) {
          known = now;
          await options.onChange();
        }
      }
    } catch (err) {
      if (!stopped) options.onError?.(err);
      stopped = true;
    }
    if (!stopped) timer = setTimeout(() => void look(), interval);
  };
  timer = setTimeout(() => void look(), interval);
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

export interface PanelWatchOptions {
  /**
   * Takes a picture of the watched area now. Undefined when it can't be
   * judged at the moment (another app in front, one of this app's windows
   * over it): that look is skipped. Throwing stops the watch.
   */
  grab: () => Promise<CellGrid | undefined>;
  /** Called once, when the panel has gone. `share`: how much of it changed. */
  onGone: (share: number) => void;
  /** The watch stopped without an answer (the screen can't be read). */
  onError?: (err: unknown) => void;
  intervalMs?: number;
  settleMs?: number;
  tolerance?: number;
  goneShare?: number;
  goneLooks?: number;
}

/**
 * Looks at a panel until it has gone (see the top of this file) or `stop`
 * is called. The first picture is what "still there" looks like.
 */
export function watchPanel(options: PanelWatchOptions): { stop(): void } {
  const interval = options.intervalMs ?? WATCH_INTERVAL_MS;
  const goneShare = options.goneShare ?? GONE_SHARE;
  const goneLooks = options.goneLooks ?? GONE_LOOKS;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let reference: CellGrid | undefined;
  let streak = 0;
  const end = (err?: unknown): void => {
    stopped = true;
    if (err !== undefined) options.onError?.(err);
  };
  const next = (ms: number): void => {
    if (!stopped) timer = setTimeout(() => void look(), ms);
  };
  const look = async (): Promise<void> => {
    timer = null;
    let grid: CellGrid | undefined;
    try {
      grid = await options.grab();
    } catch (err) {
      if (!stopped) end(err);
      return;
    }
    if (stopped) return;
    if (!grid) {
      // Nothing to judge by right now: wait for a clear look.
      streak = 0;
      return next(interval);
    }
    if (!reference) {
      if (isBlank(grid)) return end(new Error('The screen reads as black'));
      reference = grid;
      return next(interval);
    }
    const share = changedShare(reference, grid, options.tolerance);
    streak = share >= goneShare ? streak + 1 : 0;
    if (streak >= goneLooks) {
      end();
      options.onGone(share);
      return;
    }
    next(interval);
  };
  next(options.settleMs ?? SETTLE_MS);
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
