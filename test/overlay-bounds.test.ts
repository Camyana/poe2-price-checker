import { describe, expect, it } from 'vitest';
import { LISTINGS_MIN_WIDTH, LISTINGS_WIDTH, listingsBounds, MIN_OVERLAY_HEIGHT, overlayBounds } from '../src/main/overlay-bounds';
import { DEFAULT_CONFIG } from '../src/core/config';

const display = { x: 0, y: 0, width: 2560, height: 1440 };
const workArea = { x: 0, y: 0, width: 2560, height: 1400 };
const scale = DEFAULT_CONFIG.overlay.scale;

describe('overlayBounds', () => {
  it('docks left of the inventory panel, top-aligned', () => {
    const b = overlayBounds(DEFAULT_CONFIG.overlay, display, workArea, { x: 2000, y: 700 }, 600);
    const panel = Math.round(1440 * DEFAULT_CONFIG.overlay.inventoryWidthRatio); // 887
    expect(b.y).toBe(0);
    expect(b.width).toBe(Math.round(DEFAULT_CONFIG.overlay.width * scale));
    expect(b.x + b.width).toBe(2560 - panel);
  });

  it('widens for the Min and Max column, still flush with the inventory panel', () => {
    const plain = overlayBounds(DEFAULT_CONFIG.overlay, display, workArea, { x: 2000, y: 700 }, 600);
    const b = overlayBounds({ ...DEFAULT_CONFIG.overlay, scale: 1 }, display, workArea, { x: 2000, y: 700 }, 600, 106);
    expect(b.width).toBe(DEFAULT_CONFIG.overlay.width + 106);
    expect(b.x + b.width).toBe(plain.x + plain.width);
  });

  it('fits the height to the content, scaled by the zoom', () => {
    const b = overlayBounds(DEFAULT_CONFIG.overlay, display, workArea, { x: 2000, y: 700 }, 600);
    expect(b.height).toBe(Math.round(600 * scale));
    const big = overlayBounds({ ...DEFAULT_CONFIG.overlay, scale: 1.5 }, display, workArea, { x: 2000, y: 700 }, 600);
    expect(big.height).toBe(900);
  });

  it('caps the height at the work area', () => {
    const b = overlayBounds(DEFAULT_CONFIG.overlay, display, workArea, { x: 2000, y: 700 }, 5000);
    expect(b.height).toBe(1400);
    const c = overlayBounds({ ...DEFAULT_CONFIG.overlay, position: 'cursor' }, display, workArea, { x: 2000, y: 1300 }, 5000);
    expect(c.height).toBe(1400);
    expect(c.y).toBe(0);
  });

  it('keeps a minimum height for the loading state and before the first measurement', () => {
    const tiny = overlayBounds(DEFAULT_CONFIG.overlay, display, workArea, { x: 2000, y: 700 }, 40);
    expect(tiny.height).toBe(Math.round(MIN_OVERLAY_HEIGHT * scale));
    const unmeasured = overlayBounds(DEFAULT_CONFIG.overlay, display, workArea, { x: 2000, y: 700 });
    expect(unmeasured.height).toBe(Math.round(MIN_OVERLAY_HEIGHT * scale));
  });

  it('respects a display offset (second monitor)', () => {
    const b = overlayBounds(DEFAULT_CONFIG.overlay, { ...display, x: 2560 }, { ...workArea, x: 2560 }, { x: 4000, y: 10 }, 600);
    expect(b.x).toBeGreaterThan(2560);
  });

  it('floats beside the cursor in cursor mode and stays on screen', () => {
    const b = overlayBounds({ ...DEFAULT_CONFIG.overlay, position: 'cursor' }, display, workArea, { x: 2000, y: 1350 }, 800);
    expect(b.x + b.width).toBeLessThan(2000);
    expect(b.height).toBe(Math.round(800 * scale));
    expect(b.y + b.height).toBeLessThanOrEqual(1400);
  });
});

describe('listingsBounds', () => {
  const overlay = { x: 1067, y: 0, width: 606, height: 900 };

  it('sits on the left of the price overlay, tops level', () => {
    const b = listingsBounds(overlay, workArea, 1, 700);
    expect(b).toEqual({ x: 1067 - 6 - LISTINGS_WIDTH, y: 0, width: LISTINGS_WIDTH, height: 700 });
  });

  it('is as tall as the screen allows, and scales with the overlay', () => {
    expect(listingsBounds(overlay, workArea, 1, 9000).height).toBe(1400);
    const small = listingsBounds(overlay, workArea, 0.8, 500);
    expect([small.width, small.height]).toEqual([Math.round(LISTINGS_WIDTH * 0.8), 400]);
  });

  it('narrows to the room beside the overlay, and moves up to stay on screen', () => {
    const b = listingsBounds({ x: 400, y: 600, width: 606, height: 300 }, workArea, 1, 1000);
    expect(b).toEqual({ x: 0, y: 400, width: 394, height: 1000 });
  });

  it('goes on the right when only that side has room', () => {
    const b = listingsBounds({ x: 40, y: 0, width: 606, height: 900 }, workArea, 1, 700);
    expect(b.x).toBe(40 + 606 + 6);
    expect(b.width).toBe(LISTINGS_WIDTH);
  });

  it('keeps its least width, on screen, when neither side has room', () => {
    const b = listingsBounds({ x: 100, y: 0, width: 606, height: 700 }, { x: 0, y: 0, width: 900, height: 700 }, 1, 700);
    expect(b.width).toBe(LISTINGS_MIN_WIDTH);
    expect(b.x + b.width).toBe(900);
  });
});
