import { utilityProcess } from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { CatalogItem } from '../core/filter/catalog';
import {
  dueFilters,
  readPriceUpdateSettings,
  readTierPicks,
  retierText,
  updateHours,
  type PriceUpdateJob,
  type PriceUpdateResult,
  type PriceUpdateSettings,
  type TierPriceData,
} from '../core/filter/price-updates';
import type { VoiceScale } from '../core/filter/voices';
import type { PriceUpdateChange, PriceUpdateEvent, PriceUpdateState } from '../shared/filter-designer-ipc';
import { log } from './logger';
import type { PriceUpdateAnswer } from './price-update-host';

/** The first look after the app starts, once its own start-up requests are done. */
const FIRST_LOOK_MS = 45_000;
const LOOK_EVERY_MS = 60_000;
/** The work takes about a second; a process still going after this is stuck. */
const HOST_TIMEOUT_MS = 60_000;
/** How often an update starts over because the file was saved while it was worked out. */
const MAX_TRIES = 3;

/** What an update needs from the designer (filter-designer.ts). */
export interface PriceUpdateSources {
  /** Today's prices. Throws when there are none. */
  prices(): Promise<TierPriceData>;
  /** The trade site's items, or none when it can't be reached. */
  catalog(): Promise<CatalogItem[]>;
  tts(): Promise<PriceUpdateJob['tts']>;
  /** Copies a voice pack's clips to where the filter plays them from. */
  installVoice(id: string, scale: VoiceScale): Promise<unknown>;
  /** Writes the filter, keeping the original of the first save as Save does. */
  save(path: string, text: string): Promise<unknown>;
  /** Tells the open page. */
  changed(event: PriceUpdateEvent): void;
}

/**
 * Keeps filters' price tiers up to date while the app runs: every few hours,
 * for the filters the player switched it on for. The game reads a filter only
 * when told to, and nothing is ever typed into it from here: `notify` lets the
 * player reload with a click.
 */
export class PriceUpdates {
  private readonly settings: PriceUpdateSettings;
  private running?: string;
  /** The look going on now: a second one waits for it, as two would write the same file. */
  private looking: Promise<void> = Promise.resolve();
  private timers: NodeJS.Timeout[] = [];
  /** Called when an update changed a filter, with what changed in words. */
  notify?: (path: string, what: string) => void;

  constructor(
    private readonly file: string,
    private readonly sources: PriceUpdateSources,
  ) {
    this.settings = readPriceUpdateSettings(this.saved());
  }

  private saved(): unknown {
    try {
      return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
    } catch (err) {
      log.warn(`Price updates: could not read ${this.file}`, err);
      return {};
    }
  }

  start(): void {
    this.stop();
    this.timers = [setTimeout(() => void this.look(), FIRST_LOOK_MS), setInterval(() => void this.look(), LOOK_EVERY_MS)];
  }

  stop(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  state(): PriceUpdateState {
    const { hours, filters, last } = this.settings;
    return { hours, filters, last, ...(this.running ? { running: this.running } : {}) };
  }

  /** What the page asked for. Switching a filter on updates it at once. */
  async change(change: PriceUpdateChange): Promise<PriceUpdateState> {
    const { settings } = this;
    settings.hours = updateHours(change?.hours) ?? settings.hours;
    if (change?.picks) settings.picks = readTierPicks(change.picks);
    const { path, on } = change?.filter ?? {};
    if (typeof path === 'string' && extname(path).toLowerCase() === '.filter') {
      settings.filters = settings.filters.filter((f) => f !== path);
      delete settings.last[path];
      if (on === true) settings.filters.push(path);
    }
    await this.store();
    if (change?.filter?.on === true) void this.look();
    return this.state();
  }

  /** The designer renamed a filter: its updates go on under the new name. */
  async renamed(from: string, to: string): Promise<void> {
    const { filters, last } = this.settings;
    if (!filters.includes(from)) return;
    this.settings.filters = filters.map((f) => (f === from ? to : f));
    const run = last[from];
    delete last[from];
    if (run) last[to] = run;
    await this.store();
    this.sources.changed({ state: this.state() });
  }

  /** Updates every filter that is due. */
  look(now = Date.now()): Promise<void> {
    this.looking = this.looking
      .then(async () => {
        for (const path of dueFilters(this.settings, now)) await this.update(path);
      })
      .catch((err: unknown) => log.error('Price updates', err));
    return this.looking;
  }

  private async update(path: string): Promise<void> {
    if (!existsSync(path)) {
      log.info(`Price updates: ${path} is gone, so its updates are off`);
      this.settings.filters = this.settings.filters.filter((f) => f !== path);
      delete this.settings.last[path];
      await this.store();
      this.sources.changed({ state: this.state() });
      return;
    }
    this.running = path;
    this.sources.changed({ state: this.state() });
    let result: PriceUpdateResult | undefined;
    let problem = '';
    try {
      result = await this.retier(path);
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
      log.warn(`Price updates: ${basename(path)} not updated: ${problem}`);
    }
    this.running = undefined;
    // Switched off or renamed in the meantime: nothing to remember here.
    if (this.settings.filters.includes(path)) {
      const { currency, uniques, gambles, fixed } = result ?? { currency: 0, uniques: 0, gambles: 0, fixed: 0 };
      this.settings.last[path] = result
        ? { at: Date.now(), currency, uniques, gambles, fixed }
        : { ...(this.settings.last[path] ?? { currency, uniques, gambles, fixed }), failedAt: Date.now(), problem };
      await this.store();
    }
    const { text } = result ?? {};
    const what = result && retierText(result);
    if (result) log.info(`Price updates: ${basename(path)}: ${what ?? 'already matches the prices'}`);
    this.sources.changed({ state: this.state(), ...(text === undefined ? {} : { saved: { name: basename(path), path, text } }) });
    if (text !== undefined && what) this.notify?.(path, what);
  }

  /** Works out one filter's new text and saves it, if anything changed. */
  private async retier(path: string): Promise<PriceUpdateResult> {
    const [data, catalog, tts] = await Promise.all([this.sources.prices(), this.sources.catalog(), this.sources.tts()]);
    for (let tries = 1; ; tries++) {
      const text = await readFile(path, 'utf8');
      const result = await inHost({ text, fileName: basename(path), data, picks: this.settings.picks, tts, catalog });
      if (result.text === undefined) return result;
      if (result.pack) await this.sources.installVoice(result.pack.id, result.pack.scale);
      // Saved by the player in the meantime: work from that instead of writing over it.
      if ((await readFile(path, 'utf8')) !== text) {
        if (tries === MAX_TRIES) throw new Error('the filter kept changing');
        continue;
      }
      await this.sources.save(path, result.text);
      return result;
    }
  }

  private async store(): Promise<void> {
    try {
      await mkdir(dirname(this.file), { recursive: true });
      await writeFile(this.file, JSON.stringify(this.settings, null, 2) + '\n', 'utf8');
    } catch (err) {
      log.warn('Price updates: could not save the settings', err);
    }
  }
}

/** Runs one job in a process of its own (price-update-host.ts), which ends with it. */
function inHost(job: PriceUpdateJob): Promise<PriceUpdateResult> {
  return new Promise((resolve, reject) => {
    const host = utilityProcess.fork(join(__dirname, 'price-update-host.js'), [], { serviceName: 'PoE2 Buddy price update', stdio: 'ignore' });
    const timer = setTimeout(() => done(() => reject(new Error('working it out took too long'))), HOST_TIMEOUT_MS);
    const done = (settle: () => void) => {
      clearTimeout(timer);
      settle();
      host.kill();
    };
    host.once('message', (answer: PriceUpdateAnswer) => done(() => (answer.ok ? resolve(answer.result) : reject(new Error(answer.error)))));
    host.once('exit', (code) => done(() => reject(new Error(`the update stopped (code ${code})`))));
    host.postMessage(job);
  });
}
