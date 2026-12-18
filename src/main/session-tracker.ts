import { app } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { SessionLog, type SessionSnapshot } from '../core/session';
import { findClientLog } from './client-log';
import { LogTailer } from './log-tailer';
import { log } from './logger';

/**
 * How much of the end of Client.txt to read when the dashboard first opens.
 * The log only grows (hundreds of MB after a few weeks); this much covers
 * several days of play, enough for today's totals and recent level-ups.
 */
const HISTORY_BYTES = 48 * 1024 * 1024;
/** How long a "is the game running" answer is good for. */
const RUNNING_TTL_MS = 8000;

/** What the dashboard remembers between runs (userData/dashboard.json). */
interface DashboardFile {
  /** Character to follow; '' = automatic. */
  character: string;
  /** "New session" time (ms), if counters were restarted by hand. */
  resetAt?: number;
}

/**
 * Is PoE2 running? Asks Windows for a PathOfExile* process (PathOfExile.exe,
 * PathOfExileSteam.exe, the x64 and Epic builds). Null when it can't tell.
 */
export function gameProcessRunning(): Promise<boolean | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FI', 'IMAGENAME eq PathOfExile*', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => resolve(err ? null : /^"PathOfExile/im.test(stdout)),
    );
  });
}

/**
 * Follows Client.txt for the dashboard's session stats (src/core/session).
 * Starts reading on first use, with the last part of the log's history, and
 * then follows new lines while the app runs. Costs nothing until the
 * dashboard is first opened.
 */
export class SessionTracker {
  private sessions = new SessionLog();
  private tailer: LogTailer | null = null;
  private path: string | null = null;
  private starting: Promise<void> | null = null;
  private loaded = false;
  private state: DashboardFile = { character: '' };
  private running: { value: boolean; at: number } | null = null;
  private changeTimer: NodeJS.Timeout | null = null;
  /** Called (debounced) when a line changes what the dashboard shows. */
  onChange?: () => void;

  constructor(
    private readonly configuredLog: () => string,
    private readonly isRunning: () => Promise<boolean | null> = gameProcessRunning,
    private readonly file = join(app.getPath('userData'), 'dashboard.json'),
  ) {
    try {
      if (existsSync(this.file)) {
        const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<DashboardFile>;
        this.state = {
          character: typeof saved.character === 'string' ? saved.character : '',
          ...(typeof saved.resetAt === 'number' ? { resetAt: saved.resetAt } : {}),
        };
      }
    } catch (err) {
      log.warn('Dashboard: could not read dashboard.json', err);
    }
  }

  get logPath(): string | null {
    return this.path;
  }

  get isLoading(): boolean {
    return !this.loaded;
  }

  get picked(): string {
    return this.state.character;
  }

  /** Starts (or, if the configured log changed, restarts) reading Client.txt. */
  ensureStarted(): Promise<void> {
    const path = findClientLog(this.configuredLog());
    const found = path && existsSync(path) ? path : null;
    if (this.starting && found === this.path) return this.starting;
    this.tailer?.stop();
    this.tailer = null;
    this.sessions = new SessionLog();
    this.loaded = false;
    this.path = found;
    this.starting = this.start(found);
    return this.starting;
  }

  private async start(path: string | null): Promise<void> {
    if (!path) {
      this.loaded = true;
      log.warn('Dashboard: Client.txt not found, so there are no session stats.');
      return;
    }
    const sessions = this.sessions;
    const tailer = new LogTailer(path, (line) => {
      if (sessions !== this.sessions) return; // restarted on another log
      const entry = sessions.addLine(line);
      if (this.loaded && entry && entry.event.type !== 'line') this.changed();
    }, 1000);
    this.tailer = tailer;
    try {
      const size = (await stat(path)).size;
      const started = Date.now();
      await tailer.start(Math.max(0, size - HISTORY_BYTES));
      log.info(`Dashboard: read ${Math.round(Math.min(size, HISTORY_BYTES) / 1048576)} MB of ${path} in ${Date.now() - started} ms`);
    } catch (err) {
      log.warn('Dashboard: could not read Client.txt', err);
    }
    if (sessions === this.sessions) {
      this.loaded = true;
      this.changed();
    }
  }

  private changed(): void {
    if (this.changeTimer) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      this.onChange?.();
    }, 250);
  }

  async snapshot(): Promise<SessionSnapshot> {
    const now = Date.now();
    if (!this.running || now - this.running.at > RUNNING_TTL_MS) {
      let value = await this.isRunning().catch(() => null);
      // Can't ask Windows: going by whether the log moved in the last 15 minutes.
      if (value === null) {
        const last = this.sessions.sessions[this.sessions.sessions.length - 1];
        value = !!last && !last.closed && now - last.last < 15 * 60_000;
      }
      this.running = { value, at: now };
    }
    return this.sessions.snapshot({
      now,
      running: this.running.value,
      character: this.state.character || undefined,
      resetAt: this.state.resetAt,
    });
  }

  /** Forgets the cached "is the game running" answer (e2e). */
  refreshRunning(): void {
    this.running = null;
  }

  setCharacter(name: string): void {
    this.state.character = name;
    this.save();
  }

  /** Restarts the session counters now, or (null) goes back to counting from the game's launch. */
  setReset(at: number | null): void {
    if (at === null) delete this.state.resetAt;
    else this.state.resetAt = at;
    this.save();
  }

  stop(): void {
    this.tailer?.stop();
    this.tailer = null;
    if (this.changeTimer) clearTimeout(this.changeTimer);
  }

  private save(): void {
    try {
      writeFileSync(this.file, JSON.stringify(this.state, null, 2));
    } catch (err) {
      log.warn('Dashboard: could not save dashboard.json', err);
    }
  }
}
