import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { OcrLine, OcrWord } from '../core/mods/reveal';
import { log } from './logger';

type Pending = { resolve: (lines: OcrLine[]) => void; reject: (err: Error) => void };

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
        let msg: { ready?: boolean; maxDimension?: number; lines?: OcrLine[]; error?: string };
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
        else next.resolve((msg.lines ?? []).map(cleanLine));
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
  read(pngPath: string): Promise<OcrLine[]> {
    return this.ask(pngPath);
  }

  /**
   * Takes a screenshot of part of the screen (physical pixels) in the helper and
   * reads it, scaled to `size` when given. Line boxes are in the scaled image's
   * pixels. Fails with "blank" when the screenshot comes back black (a game in
   * exclusive full screen, which GDI can't see).
   */
  readScreen(rect: { x: number; y: number; width: number; height: number }, size?: { width: number; height: number }): Promise<OcrLine[]> {
    const nums = [rect.x, rect.y, rect.width, rect.height, size?.width ?? rect.width, size?.height ?? rect.height].map((n) => Math.round(n));
    return this.ask(`screen:${nums.join(',')}`);
  }

  private async ask(request: string): Promise<OcrLine[]> {
    await this.start();
    return new Promise<OcrLine[]>((resolve, reject) => {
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

/** Text as a string, and the words as a list even if PowerShell sent a lone one as an object. */
function cleanLine(line: OcrLine): OcrLine {
  const raw = line.words as OcrWord[] | OcrWord | undefined;
  const words = raw === undefined ? undefined : Array.isArray(raw) ? raw : [raw];
  return { ...line, text: String(line.text), ...(words ? { words: words.map((w) => ({ ...w, text: String(w.text) })) } : {}) };
}
