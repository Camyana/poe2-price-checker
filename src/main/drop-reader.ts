import { app, BrowserWindow, desktopCapturer, screen } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { windowOverGame } from '../core/game-focus';
import { splitLinesByRects, type OcrLine } from '../core/mods/reveal';
import { sweepOcrFiles } from './reveal-overlay';
import { WindowsOcr } from './windows-ocr';

let shots = 0;

/**
 * Reads the screen for the Map history's drop matcher: a screenshot of the
 * display the mouse is on, read with Windows OCR (the screen check's helper),
 * with the text inside this app's own windows over the game left out. Returns
 * the lines in OCR's order, placed on the screen (DIPs). Costs a screenshot and an OCR read (a few
 * hundred ms of one core, in the helper); the tracker only asks while you're
 * in a map.
 *
 * The helper takes the screenshot itself (GDI, about 40 ms at 1440p).
 * Electron's desktopCapturer held up the main process for 0.6 to 0.9 s each
 * time (Dec 19 2026): the app froze every few seconds in a map, and the game
 * sound piped through it to ffmpeg lost as much. desktopCapturer is still the
 * fallback for a game in exclusive full screen, which GDI sees as black.
 */
export class DropReader {
  private readonly ocr = new WindowsOcr(true);
  /** GDI gave a black screen: use Electron's screenshot from now on. */
  private gdiBlank = false;

  constructor(private readonly gameInFront: () => boolean | undefined) {}

  async read(): Promise<OcrLine[]> {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    await this.ocr.warmUp();
    let lines: OcrLine[] | null = null;
    // The image's size in physical pixels, and the scale it was read at.
    let real = { width: 0, height: 0 };
    let zoom = 1;
    if (!this.gdiBlank && process.platform === 'win32') {
      const rect = screen.dipToScreenRect(null, display.bounds);
      real = { width: rect.width, height: rect.height };
      // Windows OCR refuses images past its size limit.
      zoom = Math.min(1, this.ocr.maxDimension / Math.max(rect.width, rect.height));
      try {
        lines = await this.ocr.readScreen(rect, { width: rect.width * zoom, height: rect.height * zoom });
      } catch (err) {
        if (!/blank/.test(String(err))) throw err;
        this.gdiBlank = true;
      }
    }
    if (!lines) {
      const shot = await this.electronShot(display);
      if (!shot) return [];
      ({ lines, real, zoom } = shot);
    }
    // Image pixels -> screen DIPs, to leave out what sits under this app's windows.
    const sx = display.bounds.width / real.width / zoom;
    const sy = display.bounds.height / real.height / zoom;
    const mapped = lines.map((l) => ({ ...l, x: display.bounds.x + l.x * sx, y: display.bounds.y + l.y * sy, width: l.width * sx, height: l.height * sy }));
    const inFront = this.gameInFront();
    const covers = BrowserWindow.getAllWindows()
      .filter((w) => !w.isDestroyed() && w.isVisible() && !w.isMinimized())
      .filter((w) => windowOverGame({ alwaysOnTop: w.isAlwaysOnTop(), focused: w.isFocused() }, inFront))
      .map((w) => w.getBounds());
    // OCR's own order: a tooltip's heading is followed by its body lines (the matcher checks that).
    return splitLinesByRects(mapped, covers).kept;
  }

  /** Electron's screenshot of the display, read from a file (slow: see above). */
  private async electronShot(display: Electron.Display): Promise<{ lines: OcrLine[]; real: { width: number; height: number }; zoom: number } | null> {
    const sf = display.scaleFactor;
    const size = { width: Math.round(display.bounds.width * sf), height: Math.round(display.bounds.height * sf) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
    if (!source) return null;
    let image = source.thumbnail;
    const real = image.getSize();
    if (!real.width || !real.height) return null;
    const zoom = Math.min(1, this.ocr.maxDimension / Math.max(real.width, real.height));
    if (zoom < 1) image = image.resize({ width: Math.round(real.width * zoom), quality: 'good' });
    // A fresh file each read: Windows can still hold the last one open.
    const dir = join(app.getPath('temp'), 'poe2pc-maps');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `screen-${process.pid}-${++shots}.jpg`);
    writeFileSync(file, image.toJPEG(92));
    try {
      return { lines: await this.ocr.read(file), real, zoom };
    } finally {
      sweepOcrFiles(dir);
    }
  }

  stop(): void {
    this.ocr.stop();
  }
}
