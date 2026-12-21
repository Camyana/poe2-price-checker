import { watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from './logger';

/** What became of a drop: written beside it in done/ as <name>.result.json for the sender to read. */
export interface InboxResult {
  ok: boolean;
  /** One line per thing added, "Search: Double Limb Bow (Mock League)". */
  added: string[];
  problems: string[];
}

/** A file this big isn't a drop. */
const FILE_MAX = 2 * 1024 * 1024;
/** A file that isn't JSON yet may still be being written: tried again until it's this old (ms). */
const SETTLE_MS = 10_000;
/** done/ keeps the newest this many drops (and their results). */
const DONE_KEEP = 40;
/** Looked at this often too, in case the folder watch misses a file (ms). */
const POLL_MS = 20_000;

/**
 * The app's inbox: a folder another program (Claude, through the player's
 * folder access) drops JSON files into for the app to take in. Each file is
 * handed to `take` once it reads as JSON, then moved to done/ with a
 * <name>.result.json beside it saying what was added and what wasn't.
 * The format of a drop is `take`'s business (src/core/trade-market/inbox.ts).
 */
export class InboxFolder {
  private watcher?: FSWatcher;
  private timer?: ReturnType<typeof setInterval>;
  private scanning = false;
  private again = false;
  private soon?: ReturnType<typeof setTimeout>;

  constructor(
    readonly dir: string,
    private readonly take: (raw: unknown, file: string) => Promise<InboxResult>,
  ) {}

  async start(): Promise<void> {
    try {
      await mkdir(join(this.dir, 'done'), { recursive: true });
    } catch (err) {
      log.warn(`Inbox: could not make ${this.dir}`, err);
      return;
    }
    try {
      this.watcher = watch(this.dir, () => this.queue());
      this.watcher.on('error', () => undefined);
    } catch (err) {
      log.warn('Inbox: could not watch the folder; looking every 20 s instead', err);
    }
    this.timer = setInterval(() => this.queue(), POLL_MS);
    this.timer.unref?.();
    log.info(`Inbox: ${this.dir}`);
    await this.scan();
  }

  stop(): void {
    this.watcher?.close();
    clearInterval(this.timer);
    clearTimeout(this.soon);
  }

  /** Looks for drops shortly (a burst of folder events is one look). */
  queue(delay = 250): void {
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.scan(), delay);
  }

  /** Takes in every drop that's there now. */
  async scan(): Promise<void> {
    if (this.scanning) {
      this.again = true;
      return;
    }
    this.scanning = true;
    let unsettled = false;
    try {
      const names = (await readdir(this.dir)).filter((n) => n.toLowerCase().endsWith('.json') && !n.startsWith('.') && !n.endsWith('.result.json'));
      for (const name of names.sort()) {
        if ((await this.takeFile(name)) === 'later') unsettled = true;
      }
    } catch (err) {
      log.warn('Inbox: could not read the folder', err);
    } finally {
      this.scanning = false;
    }
    if (this.again) {
      this.again = false;
      void this.scan();
    } else if (unsettled) this.queue(1000);
  }

  private async takeFile(name: string): Promise<'done' | 'later'> {
    const file = join(this.dir, name);
    let text: string;
    let age = 0;
    try {
      const info = await stat(file);
      if (!info.isFile()) return 'done';
      age = Date.now() - info.mtimeMs;
      if (info.size > FILE_MAX) {
        await this.finish(name, { ok: false, added: [], problems: [`The file is over ${FILE_MAX / 1024 / 1024} MB.`] });
        return 'done';
      }
      text = await readFile(file, 'utf8');
    } catch {
      // Gone, or still locked by whatever is writing it.
      return 'later';
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (err) {
      if (age < SETTLE_MS) return 'later';
      await this.finish(name, { ok: false, added: [], problems: [`Not JSON: ${err instanceof Error ? err.message : String(err)}`] });
      return 'done';
    }
    let result: InboxResult;
    try {
      result = await this.take(raw, name);
    } catch (err) {
      log.warn(`Inbox: ${name} failed`, err);
      result = { ok: false, added: [], problems: [`The app failed on it: ${err instanceof Error ? err.message : String(err)}`] };
    }
    await this.finish(name, result);
    log.info(`Inbox: took ${name}: ${result.added.length} added${result.problems.length ? `, ${result.problems.length} problem(s)` : ''}`);
    return 'done';
  }

  /** Moves a drop to done/ and writes what became of it beside it. */
  private async finish(name: string, result: InboxResult): Promise<void> {
    const done = join(this.dir, 'done');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `${stamp} ${name.replace(/\.json$/i, '')}`;
    try {
      await rename(join(this.dir, name), join(done, `${base}.json`));
    } catch {
      await unlink(join(this.dir, name)).catch(() => undefined);
    }
    await writeFile(join(done, `${base}.result.json`), JSON.stringify({ file: name, at: new Date().toISOString(), ...result }, null, 2) + '\n', 'utf8').catch(
      (err) => log.warn('Inbox: could not write the result', err),
    );
    await this.prune(done);
  }

  private async prune(done: string): Promise<void> {
    try {
      const names = (await readdir(done)).filter((n) => n.endsWith('.json') && !n.endsWith('.result.json')).sort();
      for (const old of names.slice(0, Math.max(0, names.length - DONE_KEEP))) {
        await unlink(join(done, old)).catch(() => undefined);
        await unlink(join(done, old.replace(/\.json$/, '.result.json'))).catch(() => undefined);
      }
    } catch {
      // Nothing to tidy.
    }
  }
}
