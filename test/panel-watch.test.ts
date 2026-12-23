import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changedShare,
  GONE_SHARE,
  gridFromBgrx,
  gridSize,
  isBlank,
  rowsArea,
  watchChanges,
  watchPanel,
  type CellGrid,
} from '../src/core/panel-watch';

/** Real pictures of a reward list and the Atlas behind it (see the fixture's note). */
const fixture = JSON.parse(readFileSync(join(__dirname, 'fixtures/panel-watch-grids.json'), 'utf8')) as Record<string, string | number>;
const real = (name: string): CellGrid => ({
  cols: fixture.cols as number,
  rows: fixture.rows as number,
  rgb: new Uint8Array(Buffer.from(fixture[name] as string, 'base64')),
});
const OPEN = real('open');

/** The open list with a dark tooltip over `rows` rows of cells from the top, all but the first 3 columns. */
function withTooltip(grid: CellGrid, rows: number): CellGrid {
  const rgb = grid.rgb.slice();
  for (let r = 0; r < rows; r++) {
    for (let c = 3; c < grid.cols; c++) rgb.set([20, 18, 15], (r * grid.cols + c) * 3);
  }
  return { ...grid, rgb };
}

const solid = (cols: number, rows: number, colour: [number, number, number]): CellGrid => {
  const rgb = new Uint8Array(cols * rows * 3);
  for (let i = 0; i < cols * rows; i++) rgb.set(colour, i * 3);
  return { cols, rows, rgb };
};

describe('changedShare on a real reward list', () => {
  it('sees no change while the list stays open', () => {
    expect(changedShare(OPEN, OPEN)).toBe(0);
    // A little flicker in every cell (a glowing rune, the game's lighting) isn't a change.
    const flicker = { ...OPEN, rgb: OPEN.rgb.map((v, i) => Math.max(0, Math.min(255, v + ((i % 7) - 3) * 4))) };
    expect(changedShare(OPEN, flicker)).toBe(0);
  });

  it('sees nearly every cell change once the list closes over the Atlas', () => {
    expect(changedShare(OPEN, real('closedSea'))).toBeGreaterThan(0.95);
    expect(changedShare(OPEN, real('closedIslands'))).toBeGreaterThanOrEqual(GONE_SHARE);
  });

  it('does not count a tooltip over part of the list, or a scrolled list, as closed', () => {
    expect(changedShare(OPEN, withTooltip(OPEN, 9))).toBeLessThan(GONE_SHARE);
    expect(changedShare(OPEN, real('scrolledHalfRow'))).toBeLessThan(GONE_SHARE);
  });

  it('treats pictures of different sizes as changed', () => {
    expect(changedShare(OPEN, solid(3, 3, [0, 0, 0]))).toBe(1);
  });
});

describe('grids', () => {
  it('reads the helper bytes as blue, green, red, unused', () => {
    const grid = gridFromBgrx(new Uint8Array([10, 20, 30, 0, 40, 50, 60, 255]), 2, 1);
    expect([...grid.rgb]).toEqual([30, 20, 10, 60, 50, 40]);
    expect(() => gridFromBgrx(new Uint8Array(4), 2, 1)).toThrow(/too short/);
  });

  it('sizes cells to about a text line and keeps the picture small', () => {
    expect(gridSize(370, 566, 24)).toEqual({ cols: 15, rows: 24 });
    expect(gridSize(200, 22, 22)).toEqual({ cols: 9, rows: 1 });
    expect(gridSize(2, 2, 24)).toEqual({ cols: 1, rows: 1 });
    const big = gridSize(2560, 1440, 8);
    expect(big.cols * big.rows).toBeLessThanOrEqual(2400);
  });

  it('knows a black picture (a game GDI cannot see) from a dark one', () => {
    expect(isBlank(solid(4, 4, [0, 0, 0]))).toBe(true);
    expect(isBlank(solid(4, 4, [12, 30, 40]))).toBe(false);
  });

  it('watches from the leftmost row to the tag column, top row to bottom row', () => {
    const rows = [
      { x: 470, y: 120, width: 180, height: 26 },
      { x: 280, y: 552, width: 372, height: 26 },
    ];
    // One row read 2 px long doesn't reach past the column the tags start at.
    expect(rowsArea(rows, 650)).toEqual({ x: 280, y: 120, width: 370, height: 458 });
    expect(rowsArea(rows)).toEqual({ x: 280, y: 120, width: 372, height: 458 });
    expect(rowsArea([])).toBeUndefined();
  });
});

describe('watchPanel', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A watch over a scripted screen: each look takes the next picture (the last one repeats). */
  function watch(pictures: (CellGrid | undefined | Error)[], options: { goneLooks?: number } = {}) {
    let n = 0;
    const onGone = vi.fn();
    const onError = vi.fn();
    const grab = vi.fn(async () => {
      const p = pictures[Math.min(n++, pictures.length - 1)];
      if (p instanceof Error) throw p;
      return p;
    });
    const handle = watchPanel({ grab, onGone, onError, intervalMs: 400, settleMs: 300, ...options });
    return { handle, onGone, onError, grab };
  }

  it('says the list has gone after two looks at the world behind it', async () => {
    const { onGone, grab } = watch([OPEN, OPEN, OPEN, real('closedSea')]);
    await vi.advanceTimersByTimeAsync(300 + 400 * 2);
    expect(onGone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(onGone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(onGone.mock.calls[0]![0]).toBeGreaterThan(0.95);
    // It stops looking once it has said so.
    const looks = grab.mock.calls.length;
    await vi.advanceTimersByTimeAsync(4000);
    expect(grab.mock.calls.length).toBe(looks);
  });

  it('keeps the tags through a moment of change, a tooltip and a scroll', async () => {
    const closed = real('closedSea');
    const { onGone } = watch([OPEN, closed, OPEN, withTooltip(OPEN, 9), real('scrolledHalfRow'), OPEN]);
    await vi.advanceTimersByTimeAsync(300 + 400 * 10);
    expect(onGone).not.toHaveBeenCalled();
  });

  it('skips looks it cannot judge (another app in front) without losing count of the list', async () => {
    const closed = real('closedSea');
    const { onGone } = watch([OPEN, undefined, undefined, OPEN, closed, undefined, closed, closed]);
    await vi.advanceTimersByTimeAsync(300 + 400 * 6);
    // closed, then a skipped look, then closed: the skip breaks the run.
    expect(onGone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it('waits for a clear first look before it has something to compare with', async () => {
    const { onGone } = watch([undefined, undefined, OPEN, OPEN, real('closedSea')]);
    // The third look is the first picture of the list; the fifth sees it gone once.
    await vi.advanceTimersByTimeAsync(300 + 400 * 4);
    expect(onGone).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(onGone).toHaveBeenCalledTimes(1);
  });

  it('gives up when the screen reads as black or cannot be read', async () => {
    const black = watch([solid(15, 24, [0, 0, 0]), real('closedSea')]);
    await vi.advanceTimersByTimeAsync(300 + 400 * 5);
    expect(black.onGone).not.toHaveBeenCalled();
    expect(black.onError).toHaveBeenCalledTimes(1);
    expect(black.grab).toHaveBeenCalledTimes(1);

    const broken = watch([OPEN, new Error('Windows OCR helper stopped')]);
    await vi.advanceTimersByTimeAsync(300 + 400 * 5);
    expect(broken.onError).toHaveBeenCalledTimes(1);
    expect(broken.grab).toHaveBeenCalledTimes(2);
  });

  it('stops looking when stopped (tags hidden by hand)', async () => {
    const { handle, onGone, grab } = watch([OPEN, real('closedSea')]);
    await vi.advanceTimersByTimeAsync(300 + 400);
    handle.stop();
    await vi.advanceTimersByTimeAsync(4000);
    expect(onGone).not.toHaveBeenCalled();
    expect(grab).toHaveBeenCalledTimes(2);
  });

  it('drops a look that was under way when it was stopped', async () => {
    let release: (g: CellGrid) => void = () => undefined;
    const onGone = vi.fn();
    let n = 0;
    const grab = () =>
      n++ === 0 ? Promise.resolve(OPEN) : new Promise<CellGrid>((r) => (release = r));
    const handle = watchPanel({ grab, onGone, intervalMs: 400, settleMs: 300, goneLooks: 1 });
    await vi.advanceTimersByTimeAsync(300 + 400);
    handle.stop();
    release(real('closedSea'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onGone).not.toHaveBeenCalled();
  });
});

describe('watchChanges', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const dark = solid(10, 40, [20, 18, 15]);
  /** The dark area with cards on these rows: a bronze line across it for each. */
  const cards = (...rows: number[]): CellGrid => {
    const rgb = dark.rgb.slice();
    for (const r of rows) for (let c = 2; c < 8; c++) rgb.set([120, 90, 50], (r * 10 + c) * 3);
    return { ...dark, rgb };
  };
  function watch(pictures: (CellGrid[] | undefined | Error)[]) {
    let n = 0;
    const onChange = vi.fn();
    const onError = vi.fn();
    const grab = async () => {
      const p = pictures[Math.min(n++, pictures.length - 1)];
      if (p instanceof Error) throw p;
      return p;
    };
    return { handle: watchChanges({ grab, onChange, onError, intervalMs: 300 }), onChange, onError };
  }

  it('speaks up once for a card that goes, when the rest have closed up', async () => {
    const [three, sliding, two] = [cards(5, 15, 25), cards(8, 13, 22), cards(10, 20)];
    const { onChange } = watch([[three], [three], [sliding], [two], [two]]);
    await vi.advanceTimersByTimeAsync(300 * 4);
    expect(onChange).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(onChange).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('watches every area, again and again', async () => {
    const [a, b] = [cards(5), cards(9)];
    const { onChange } = watch([[a, a], [a, a], [a, b], [a, b], undefined, [a, b], [b, b], [b, b]]);
    await vi.advanceTimersByTimeAsync(300 * 8);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('takes no notice of something passing by', async () => {
    const { onChange } = watch([[cards(5)], [cards(5)], [cards(9)], [cards(5)]]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives up on a screen it cannot see, and stops when told', async () => {
    const black = watch([[solid(4, 4, [0, 0, 0])]]);
    await vi.advanceTimersByTimeAsync(300);
    expect(black.onError).toHaveBeenCalledTimes(1);
    const { handle, onChange } = watch([[cards(5)], [cards(9)]]);
    handle.stop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(onChange).not.toHaveBeenCalled();
  });
});
