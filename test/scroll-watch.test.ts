import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scrollZone, ScrollWatch, SCROLL_SETTLE_MS } from '../src/core/scroll-watch';

/** The rows of a real reward list at 2560x1440 (x 280 to the tag column at 650), rows 26 px high. */
const ROWS = { x: 280, y: 120, width: 370, height: 566 };
const LINE = 26;

describe('scrollZone', () => {
  it('takes in the rows, the runes left of them and the scrollbar right of them', () => {
    const zone = scrollZone(ROWS, LINE);
    // Left: as far again as the rows are wide (at least 400 px), so the rune icons count.
    expect(zone.x).toBe(280 - 400);
    expect(zone.x + zone.width).toBe(650 + LINE * 4);
    expect(zone.y).toBe(120 - LINE);
    expect(zone.y + zone.height).toBe(686 + LINE);
  });

  it('reaches as far left as a wide list is wide', () => {
    expect(scrollZone({ x: 1000, y: 0, width: 600, height: 100 }, 20).x).toBe(400);
  });
});

describe('ScrollWatch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function make() {
    const onScrolled = vi.fn();
    const watch = new ScrollWatch(scrollZone(ROWS, LINE), LINE, onScrolled);
    return { watch, onScrolled };
  }

  it('reads the list once, after a run of wheel turns over it has stopped', () => {
    const { watch, onScrolled } = make();
    for (let i = 0; i < 6; i++) {
      watch.wheel(100, 400); // over the runes
      vi.advanceTimersByTime(100);
    }
    expect(onScrolled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    expect(onScrolled).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(onScrolled).toHaveBeenCalledTimes(1);
  });

  it('counts the scrollbar right of the tag column, not the world beyond it', () => {
    const { watch, onScrolled } = make();
    watch.wheel(670, 300);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    expect(onScrolled).toHaveBeenCalledTimes(1);
    watch.wheel(1500, 300);
    watch.wheel(400, 1000);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS * 2);
    expect(onScrolled).toHaveBeenCalledTimes(1);
  });

  it('takes a drag on the list (its scrollbar) as a scroll, but not a click', () => {
    const { watch, onScrolled } = make();
    watch.mouseDown(670, 200);
    watch.mouseUp(671, 205);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    expect(onScrolled).not.toHaveBeenCalled();
    watch.mouseDown(670, 200);
    watch.mouseUp(670, 420);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    expect(onScrolled).toHaveBeenCalledTimes(1);
    // A drag that starts away from the list (moving the Atlas) doesn't count.
    watch.mouseDown(1500, 200);
    watch.mouseUp(1500, 600);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    expect(onScrolled).toHaveBeenCalledTimes(1);
  });

  it('says nothing once stopped, even for a scroll already waiting', () => {
    const { watch, onScrolled } = make();
    watch.wheel(400, 400);
    watch.stop();
    watch.wheel(400, 400);
    vi.advanceTimersByTime(SCROLL_SETTLE_MS * 2);
    expect(onScrolled).not.toHaveBeenCalled();
  });
});
