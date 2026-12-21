import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { OcrLine, OcrWord } from '../core/mods/reveal';
import { gridFromBgrx, type CellGrid } from '../core/panel-watch';
import { log } from './logger';

/** One answer from the helper: lines read, or a screen sample's cells. */
interface Reply {
  lines?: OcrLine[];
  cols?: number;
  rows?: number;
  bgrx?: string;
}
type Pending = { resolve: (reply: Reply) => void; reject: (err: Error) => void };

/**
 * Windows' built-in OCR (Windows.Media.Ocr) through a long-lived PowerShell
 * helper (assets/ocr.ps1), so only the first read pays PowerShell's start-up.
 * No extra install: it uses the OCR language packs Windows already has.
 */
export class WindowsOcr {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private queue: Pending[] = [];
  /** Largest image side Windows OCR accepts (it reports it when it starts). */
  maxDimension = 2600;

  /** @param background below normal priority, so the game always comes first (Map history reads every 2 s) */
  constructor(private readonly background = false) {}

  /** Starts the helper ahead of the first read. */
  warmUp(): Promise<void> {
    return this.start();
  }

  private scriptPath(): string {
    // electron-builder unpacks the script (asarUnpack), since PowerShell can't read inside app.asar.
    return join(app.getAppPath(), 'assets', 'ocr.ps1').replace('app.asar', 'app.asar.unpacked');
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready;
    if (process.platform !== 'win32') return Promise.reject(new Error('Screen reading uses Windows OCR, so it only works on Windows.'));
    this.ready = new Promise<void>((resolve, reject) => {
      const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath()], {
        windowsHide: true,
      });
      this.proc = proc;
      if (this.background && proc.pid) {
        try {
          setPriority(proc.pid, constants.priority.PRIORITY_BELOW_NORMAL);
        } catch {
          // Not allowed: it runs at normal priority.
        }
      }
      let started = false;
      const lines = createInterface({ input: proc.stdout });
      lines.on('line', (line) => {
        let msg: Reply & { ready?: boolean; maxDimension?: number; error?: string };
        try {
          msg = JSON.parse(line);
        } catch {
          return; // PowerShell noise
        }
        if (!started) {
          started = true;
          if (msg.ready) {
            if (msg.maxDimension) this.maxDimension = msg.maxDimension;
            resolve();
          }
          else reject(new Error(msg.error ?? 'Windows OCR did not start'));
          return;
        }
        const next = this.queue.shift();
        if (!next) return;
        if (msg.error) next.reject(new Error(`Windows OCR: ${msg.error}`));
        else next.resolve(msg);
      });
      proc.stderr.on('data', (d) => log.warn(`OCR helper: ${String(d).trim()}`));
      proc.on('exit', (code) => {
        if (!started) reject(new Error(`Windows OCR helper exited (${code})`));
        for (const p of this.queue.splice(0)) p.reject(new Error('Windows OCR helper stopped'));
        this.proc = null;
        this.ready = null;
      });
    });
    return this.ready;
  }

  /** Reads text from a PNG file. Line boxes are in the image's pixels. */
  async read(pngPath: string): Promise<OcrLine[]> {
    return linesOf(await this.ask(pngPath));
  }

  /**
   * Takes a screenshot of part of the screen (physical pixels) in the helper and
   * reads it, scaled to `size` when given. Line boxes are in the scaled image's
   * pixels. Fails with "blank" when the screenshot comes back black (a game in
   * exclusive full screen, which GDI can't see).
   */
  async readScreen(rect: { x: number; y: number; width: number; height: number }, size?: { width: number; height: number }): Promise<OcrLine[]> {
    const nums = [rect.x, rect.y, rect.width, rect.height, size?.width ?? rect.width, size?.height ?? rect.height].map((n) => Math.round(n));
    return linesOf(await this.ask(`screen:${nums.join(',')}`));
  }

  /**
   * The mean colour of each cell of a `grid` over part of the screen
   * (physical pixels), taken in the helper like readScreen but with no OCR:
   * a few milliseconds, for watching a panel (core/panel-watch.ts).
   */
  async sampleScreen(rect: { x: number; y: number; width: number; height: number }, grid: { cols: number; rows: number }): Promise<CellGrid> {
    const nums = [rect.x, rect.y, Math.max(1, rect.width), Math.max(1, rect.height), grid.cols, grid.rows].map((n) => Math.round(n));
    const reply = await this.ask(`sample:${nums.join(',')}`);
    if (!reply.bgrx || !reply.cols || !reply.rows) throw new Error('Windows OCR helper sent no screen sample');
    return gridFromBgrx(new Uint8Array(Buffer.from(reply.bgrx, 'base64')), reply.cols, reply.rows);
  }

  private async ask(request: string): Promise<Reply> {
    await this.start();
    return new Promise<Reply>((resolve, reject) => {
      this.queue.push({ resolve, reject });
      this.proc!.stdin.write(`${request}\n`);
    });
  }

  stop(): void {
    this.proc?.kill();
    this.proc = null;
    this.ready = null;
  }
}

function linesOf(reply: Reply): OcrLine[] {
  return (reply.lines ?? []).map(cleanLine);
}

/** Text as a string, and the words as a list even if PowerShell sent a lone one as an object. */
function cleanLine(line: OcrLine): OcrLine {
  const raw = line.words as OcrWord[] | OcrWord | undefined;
  const words = raw === undefined ? undefined : Array.isArray(raw) ? raw : [raw];
  return { ...line, text: String(line.text), ...(words ? { words: words.map((w) => ({ ...w, text: String(w.text) })) } : {}) };
}
