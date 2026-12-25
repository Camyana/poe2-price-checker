import type { AppConfig } from '../core/config';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Smallest overlay height in CSS pixels (before scaling), so the loading
 * spinner and short errors still get a proper panel.
 */
export const MIN_OVERLAY_HEIGHT = 180;

/**
 * Where the overlay goes on a screen. Pure so it can be unit tested.
 *
 * The height fits the content: `contentHeight` is what the overlay page
 * measured, in CSS pixels before zoom. It is scaled, kept at least
 * MIN_OVERLAY_HEIGHT, and capped at the work area height (the page scrolls
 * its listings past that). Before the page has measured anything the
 * minimum is used. `sideWidth` (CSS pixels) widens the window past
 * overlay.width for the Min and Max column beside a trade search's tooltip.
 *
 * In "inventory" mode it sits flush against the left edge of the in-game
 * inventory panel, top-aligned with it. PoE2's UI scales with screen height,
 * so the panel's width is a fixed fraction of the height
 * (overlay.inventoryWidthRatio). This assumes the game fills the display
 * (windowed fullscreen), which is also what an overlay needs.
 */
type OverlayOptions = AppConfig['overlay'];

export function overlayBounds(
  options: OverlayOptions,
  display: Rect,
  workArea: Rect,
  cursor: { x: number; y: number },
  contentHeight?: number,
  sideWidth = 0,
): Rect {
  const scale = clampNumber(options.scale, 0.5, 2, 1);
  const side = clampNumber(sideWidth, 0, 400, 0);
  const width = Math.round((options.width + side) * scale);
  const wanted = Math.max(MIN_OVERLAY_HEIGHT, Number.isFinite(contentHeight) ? contentHeight! : 0);
  // Rounded up: a window a fraction of a pixel short makes the listings scroll by 1px.
  const height = Math.min(Math.ceil(wanted * scale), workArea.height);

  if (options.position !== 'cursor') {
    const panelWidth = Math.round(display.height * clampNumber(options.inventoryWidthRatio, 0.2, 1, 0.6163));
    const x = display.x + display.width - panelWidth - width;
    return { x: Math.max(display.x, x), y: workArea.y, width, height };
  }

  const gap = 24;
  // Prefer the side of the cursor with more room, like in-game tooltips.
  let x = cursor.x - workArea.x > workArea.width / 2 ? cursor.x - width - gap : cursor.x + gap;
  let y = cursor.y - height / 2;
  x = clamp(x, workArea.x, workArea.x + workArea.width - width);
  y = clamp(y, workArea.y, workArea.y + workArea.height - height);
  return { x: Math.round(x), y: Math.round(y), width, height };
}

/** The listings panel's width in CSS pixels (before scaling), the least it is squeezed to, and its gap to the price overlay. */
export const LISTINGS_WIDTH = 470;
export const LISTINGS_MIN_WIDTH = 360;
const LISTINGS_GAP = 6;

/**
 * Where the listings panel goes: beside the price overlay with their tops
 * level, as tall as its content up to the work area (it scrolls past that).
 * On the overlay's left, as the inventory is on its right; on the right when
 * only that side has room. Narrower when the room is tight, and over the
 * overlay's edge when neither side fits even the least width.
 */
export function listingsBounds(overlay: Rect, workArea: Rect, scale: number, contentHeight?: number): Rect {
  const height = Math.min(Math.ceil(Math.max(MIN_OVERLAY_HEIGHT, contentHeight ?? 0) * scale), workArea.height);
  const right = workArea.x + workArea.width;
  const roomLeft = overlay.x - LISTINGS_GAP - workArea.x;
  const roomRight = right - (overlay.x + overlay.width + LISTINGS_GAP);
  const wanted = Math.round(LISTINGS_WIDTH * scale);
  const least = Math.round(LISTINGS_MIN_WIDTH * scale);
  const onLeft = roomLeft >= least || roomLeft >= roomRight;
  const width = clamp(onLeft ? roomLeft : roomRight, least, wanted);
  const x = onLeft ? overlay.x - LISTINGS_GAP - width : overlay.x + overlay.width + LISTINGS_GAP;
  return {
    x: Math.round(clamp(x, workArea.x, right - width)),
    y: Math.round(clamp(overlay.y, workArea.y, workArea.y + workArea.height - height)),
    width,
    height,
  };
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), Math.max(min, max));
}

export function clampNumber(n: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}
