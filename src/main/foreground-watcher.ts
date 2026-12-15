import { app } from 'electron';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseForegroundLine, type ForegroundWindow } from '../core/game-focus';
import { log } from './logger';

const RESTART_DELAY_MS = 5000;
const MAX_RESTARTS = 5;

/**
 * Follows which window is in front through a long-lived PowerShell helper
 * (assets/foreground.ps1) that polls GetForegroundWindow and prints a line
 * when it changes. No native module to build, same as the OCR helper.
 *
 * If the helper can't run (or keeps dying), `onUnavailable` fires so the
 * overlays can fall back to staying on top.
 */
export class ForegroundWatcher {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private stopped = true;
  private restarts = 0;
  private restartTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly onChange: (fg: ForegroundWindow) => void,
    private readonly onUnavailable: () => void,
  ) {}

  private scriptPath(): string {
    // electron-builder unpacks the script (asarUnpack), since PowerShell can't read inside app.asar.
    return join(app.getAppPath(), 'assets', 'foreground.ps1').replace('app.asar', 'app.asar.unpacked');
  }

  /** Starts following the foreground window (no-op if already running). */
  start(): void {
    if (!this.stopped) return;
    if (process.platform !== 'win32') {
      this.onUnavailable();
      return;
    }
    this.stopped = false;
    this.restarts = 0;
    this.spawn();
  }

  stop(): void {
    this.stopped = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.proc?.kill();
    this.proc = null;
  }

  private spawn(): void {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath(), '-ParentPid', String(process.pid)];
    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn('powershell.exe', args, { windowsHide: true });
    } catch (err) {
      log.warn('Foreground watcher could not start; overlays will stay on top', err);
      this.onUnavailable();
      return;
    }
    this.proc = proc;
    createInterface({ input: proc.stdout }).on('line', (line) => {
      const fg = parseForegroundLine(line);
      if (!fg) return;
      this.restarts = 0;
      this.onChange(fg);
    });
    proc.stderr.on('data', (d) => log.warn(`Foreground helper: ${String(d).trim()}`));
    let ended = false;
    const onEnd = (code: number | string | null) => {
      if (ended) return;
      ended = true;
      if (this.proc === proc) this.proc = null;
      if (this.stopped) return;
      if (this.restarts >= MAX_RESTARTS) {
        log.warn(`Foreground helper keeps exiting (${code}); overlays will stay on top`);
        this.onUnavailable();
        return;
      }
      this.restarts++;
      log.warn(`Foreground helper exited (${code}); restarting`);
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        if (!this.stopped) this.spawn();
      }, RESTART_DELAY_MS);
    };
    proc.on('error', (err) => {
      log.warn('Foreground helper failed', err);
      onEnd(err.message);
    });
    proc.on('exit', onEnd);
  }
}
