import { createWriteStream, mkdirSync, renameSync, statSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';

/**
 * The app's log. It prints to the terminal (`npm start`) and, once
 * startFileLog runs, goes to logs/app.log in the settings folder too, so it
 * can be read afterwards (by the player, or by Claude through folder access).
 * app.log rolls over to app.1.log at 2 MB.
 */
export const log = {
  info: (...args: unknown[]) => {
    console.log('[info]', ...args);
    toFile('info', args);
  },
  warn: (...args: unknown[]) => {
    console.warn('[warn]', ...args);
    toFile('warn', args);
  },
  error: (...args: unknown[]) => {
    console.error('[error]', ...args);
    toFile('error', args);
  },
};

const FILE_MAX = 2 * 1024 * 1024;
let logDir: string | undefined;
let stream: WriteStream | undefined;
let size = 0;

/** Starts writing the log to `<dir>/app.log` as well. */
export function startFileLog(dir: string): void {
  try {
    mkdirSync(dir, { recursive: true });
    logDir = dir;
    open();
  } catch (err) {
    console.warn('[warn] Could not start the log file', err);
  }
}

function open(): void {
  if (!logDir) return;
  const file = join(logDir, 'app.log');
  try {
    size = statSync(file).size;
  } catch {
    size = 0;
  }
  stream = createWriteStream(file, { flags: 'a' });
  stream.on('error', () => {
    stream = undefined;
  });
}

function toFile(level: string, args: unknown[]): void {
  if (!stream) return;
  const text = args.map((a) => (typeof a === 'string' ? a : a instanceof Error ? (a.stack ?? a.message) : inspect(a, { depth: 3, breakLength: Infinity }))).join(' ');
  const line = `${new Date().toISOString()} [${level}] ${text.length > 4000 ? `${text.slice(0, 4000)}...` : text}\n`;
  stream.write(line);
  size += Buffer.byteLength(line);
  if (size > FILE_MAX && logDir) {
    const old = stream;
    stream = undefined;
    old.end(() => {
      try {
        renameSync(join(logDir!, 'app.log'), join(logDir!, 'app.1.log'));
      } catch {
        // Keep writing to the same file.
      }
      open();
    });
  }
}
