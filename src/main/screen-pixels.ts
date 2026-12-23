import { screen, type Display } from 'electron';

type Rect = { x: number; y: number; width: number; height: number };

/** Screen DIPs to the physical pixels the OCR helper's screenshots and the mouse hook use. */
export function toPhysical(rect: Rect, display: Display): Rect {
  if (process.platform === 'win32') return screen.dipToScreenRect(null, rect);
  const sf = display.scaleFactor;
  return { x: rect.x * sf, y: rect.y * sf, width: rect.width * sf, height: rect.height * sf };
}
