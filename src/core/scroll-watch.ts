import type { Box } from './mods/reveal';

/**
 * Says when a list on screen has been scrolled, so its price tags (which
 * would now point at the wrong rows) can be worked out again. The game
 * doesn't say, but the mouse does: a wheel turn over the list, or a drag
 * that starts on it (its scrollbar). The answer waits until the list has sat
 * still for SCROLL_SETTLE_MS, so a long scroll is read once, at its end.
 * Points are in whatever units the zone is (the app uses physical pixels,
 * as the mouse hook gives them).
 */

/** How long a list must sit still after the last wheel turn or drag before it's read again. */
export const SCROLL_SETTLE_MS = 450;

/**
 * Where a scroll counts, for a list whose rows (up to the tag column) fill
 * `area`: the rows themselves, a line above and below, the panel left of
 * them (where the Runeshape list draws its runes, as wide as the rows or
 * `minLeft`, whichever is more) and its scrollbar, a few lines right of the
 * tag column.
 */
export function scrollZone(area: Box, lineHeight: number, minLeft = 400): Box {
  const left = Math.max(area.width, minLeft);
  return {
    x: area.x - left,
    y: area.y - lineHeight,
    width: left + area.width + lineHeight * 4,
    height: area.height + lineHeight * 2,
  };
}

function inside(zone: Box, x: number, y: number): boolean {
  return x >= zone.x && x < zone.x + zone.width && y >= zone.y && y < zone.y + zone.height;
}

export class ScrollWatch {
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Where a button went down inside the zone, for telling a drag from a click. */
  private down: { x: number; y: number } | null = null;
  private stopped = false;

  /**
   * @param dragReach how far (up or down) a drag has to move to count as
   *   scrolling: about a row, so a click on a reward that wobbles doesn't.
   */
  constructor(
    private zone: Box,
    private readonly dragReach: number,
    private readonly onScrolled: () => void,
    private readonly settleMs = SCROLL_SETTLE_MS,
  ) {}

  wheel(x: number, y: number): void {
    if (!this.stopped && inside(this.zone, x, y)) this.arm();
  }

  mouseDown(x: number, y: number): void {
    this.down = !this.stopped && inside(this.zone, x, y) ? { x, y } : null;
  }

  mouseUp(_x: number, y: number): void {
    const from = this.down;
    this.down = null;
    if (!this.stopped && from && Math.abs(y - from.y) >= this.dragReach) this.arm();
  }

  stop(): void {
    this.stopped = true;
    this.down = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Every scroll restarts the wait: only the end of it counts. */
  private arm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.stopped) this.onScrolled();
    }, this.settleMs);
  }
}
