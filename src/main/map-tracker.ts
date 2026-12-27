import { app, shell } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { AppConfig } from '../core/config';
import { defaultMapsFolder } from '../core/maps/folder';
import {
  buildWatchList,
  cleanWatchSettings,
  clipItem,
  clipSpan,
  clockTime,
  dayStart,
  DropMatcher,
  dropText,
  ENCODER_NAMES,
  fileStamp,
  footageLength,
  footageTime,
  footageToDelete,
  hasVideo,
  isClipQuality,
  isValueUnit,
  MapRunTracker,
  MONTAGE_SECONDS,
  montageSnaps,
  parseClipItem,
  RitualReader,
  safeName,
  snapTitle,
  totals,
  trimRuns,
  type ClipQuality,
  type Drop,
  type MapDrop,
  type MapFootage,
  type MapRunRecord,
  type MontageSnap,
  type MediaKind,
  type WatchList,
  type WatchSettings,
} from '../core/maps';
import type { OcrLine } from '../core/mods/reveal';
import type { MarketCatalog } from '../core/pricing/currency-market';
import { formatAmount, priceIn, UNIT_SHORT as PRICE_UNITS } from '../core/pricing/exchange-lookup';
import type { ClipPick, FfmpegStatus, FilterTierInfo, MapsPreview, MapsSettings, MapsState, MontagePick } from '../shared/dashboard-ipc';
import { findClientLog } from './client-log';
import { bundledFfmpeg, checkFfmpeg, findFfmpeg, isFfmpegInfo, type FfmpegInfo, type FfmpegProblem } from './ffmpeg';
import { isFilterTier, type FilterTier } from './filter-tier';
import { LogTailer } from './log-tailer';
import { log } from './logger';
import { MapRecorder, THUMB_FILE } from './map-recorder';
import { gameProcessRunning } from './session-tracker';

/** The history file (userData/map-history.json). */
interface HistoryFile {
  /** Finished runs, oldest first. */
  runs: MapRunRecord[];
  /** The run that was going when the app last saved. */
  open?: MapRunRecord;
  /** The last watch list, for when prices can't be fetched. */
  watch?: WatchList;
}

/** How much of the end of Client.txt to read on start, to know which map you're in. */
const REPLAY_BYTES = 2 * 1024 * 1024;
/** A watch list older than this is built again when a map starts. */
const WATCH_TTL_MS = 30 * 60_000;
const TICK_MS = 10_000;
/** How often an open run asks whether the game still runs (a crash writes nothing to the log). */
const RUNNING_EVERY_MS = 30_000;
/** Runs the page shows. */
const PAGE_RUNS = 300;

export interface MapTrackerOptions {
  config: () => AppConfig['maps'];
  /** Saves the settings file after `config()` was changed. */
  save: () => void;
  /** The Client.txt set in the settings ('' = found automatically). */
  clientLog: () => string;
  /** Currency Exchange prices (poe.ninja) for the league played. */
  catalog: () => Promise<MarketCatalog>;
  /** Reads the screen's text; null never reads (e2e tests feed lines instead). */
  readScreen: (() => Promise<OcrLine[]>) | null;
  /** The game is in front (undefined when unknown). Screen reads wait while another app is. */
  gameInFront: () => boolean | undefined;
  isRunning?: () => Promise<boolean | null>;
  /** The S tier of the loot filter the game uses (main/filter-tier.ts). */
  filterTier?: () => FilterTier | { problem: string };
  /** Off in e2e runs: no ffmpeg, no capture. */
  recording?: boolean;
  /** The page turned it on or off (the foreground watcher follows). */
  onToggle?: () => void;
  /** A map started, was named or ended (the tray menu's End map follows). */
  onOpenMap?: () => void;
  file?: string;
}

/**
 * The Map history (off until set up): follows Client.txt for map runs
 * (core/maps/map-runs.ts), reads the screen every few seconds while you're
 * in a map to note valuable drops (core/maps/drop-matcher.ts), prices them
 * with the Currency Exchange, optionally records each map with ffmpeg
 * (map-recorder.ts) to cut clips from, and keeps it all in map-history.json.
 * The dashboard's Map history page shows it.
 */
export class MapTracker {
  private runs: MapRunRecord[] = [];
  private savedOpen: MapRunRecord | undefined;
  private watch: WatchList | undefined;
  private tracker = new MapRunTracker();
  private matcher: DropMatcher | null = null;
  /** Items bought at a Ritual altar, for the run going on. */
  private ritual: RitualReader | null = null;
  private tailer: LogTailer | null = null;
  private logPath: string | null = null;
  private replaying = false;
  /** The open run (id and name) onOpenMap last heard of. */
  private toldOpen: string | undefined;
  private started = false;
  private readTimer: NodeJS.Timeout | null = null;
  /** When the last screen read started (ms). */
  private readStarted = 0;
  private tickTimer: NodeJS.Timeout | null = null;
  private reading = false;
  private lastRunningCheck = 0;
  private watchLoading: Promise<void> | null = null;
  /** The filter (FilterTier.stamp) the watch list was last built from; '' for none. */
  private watchFilter: string | undefined;
  private ffmpeg: FfmpegInfo | FfmpegProblem | null = null;
  private ffmpegChecking: Promise<void> | null = null;
  private ffmpegFor = '';
  private readonly recorder: MapRecorder;
  /** Runs whose video is being joined. */
  private readonly joining = new Set<string>();
  private saveTimer: NodeJS.Timeout | null = null;
  private clipping: string | null = null;
  private note: MapsState['note'] = null;
  /** The montage being made: snaps cut, of how many. */
  private montaging: { done: number; total: number } | null = null;
  /** The last montage made, for the note's Open and Show in folder. */
  private lastMontage: string | null = null;
  private readonly file: string;
  /** Called (debounced) when what the page shows changed. */
  onChange?: () => void;
  private changeTimer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: MapTrackerOptions) {
    this.file = opts.file ?? join(app.getPath('userData'), 'map-history.json');
    this.recorder = new MapRecorder(
      () => (this.ffmpeg && isFfmpegInfo(this.ffmpeg) ? this.ffmpeg : null),
      () => this.opts.config(),
      () => join(this.folder, 'Clips'),
    );
    this.load();
  }

  // ---------------------------------------------------------------- settings

  /** Where videos and clips go. */
  get folder(): string {
    return this.opts.config().folder || defaultMapsFolder(app.getPath('videos'), existsSync);
  }

  private get recordingWanted(): boolean {
    const c = this.opts.config();
    return c.enabled && c.record && this.opts.recording !== false;
  }

  /** Starts or stops following the game to match the settings (start-up, settings changes). */
  applyConfig(): void {
    const c = this.opts.config();
    if (c.enabled && !this.started) void this.start();
    else if (!c.enabled && this.started) this.turnOff();
    else if (this.started && this.logPath !== this.findLog()) {
      // Another Client.txt: follow that one.
      this.stopFollowing();
      void this.start();
    }
    // Only looked for once recording is on (or the page asks): nothing runs for players who don't use it.
    if (c.enabled && c.record) void this.checkFfmpeg();
    this.syncRecording();
    this.changed();
  }

  private findLog(): string | null {
    const path = findClientLog(this.opts.clientLog());
    return path && existsSync(path) ? path : null;
  }

  /** What the setup would watch for with these settings. */
  async preview(value: unknown): Promise<MapsPreview> {
    const settings = cleanWatchSettings(value, this.watchSettings());
    const tier = this.readFilterTier();
    const useFilter = !!value && typeof value === 'object' && (value as Partial<MapsSettings>).filterTier === true;
    if (useFilter && isFilterTier(tier)) settings.filterItems = tier.items;
    const filter = filterInfo(tier);
    try {
      const list = buildWatchList(await this.opts.catalog(), settings, Date.now());
      return { count: list.items.length, sample: list.items.slice(0, 8), filter };
    } catch (err) {
      const named = [...settings.extraItems, ...(settings.filterItems ?? [])];
      return { count: named.length, sample: named.slice(0, 8), filter, error: `No prices right now (${err instanceof Error ? err.message : String(err)}).` };
    }
  }

  private readFilterTier(): FilterTier | { problem: string } {
    return this.opts.filterTier?.() ?? { problem: 'No loot filter.' };
  }

  /** The filter's S tier while it's noted, else null. */
  private usedFilterTier(): FilterTier | { problem: string } | null {
    return this.opts.config().filterTier ? this.readFilterTier() : null;
  }

  private watchSettings(tier = this.usedFilterTier()): WatchSettings {
    const c = this.opts.config();
    return {
      minValue: c.minValue,
      minUnit: isValueUnit(c.minUnit) ? c.minUnit : 'divine',
      extraItems: c.extraItems,
      ...(tier && isFilterTier(tier) ? { filterItems: tier.items } : {}),
    };
  }

  /** Names noted whatever they're worth, for when there are no prices. */
  private namedItems(): string[] {
    const s = this.watchSettings();
    return [...s.extraItems, ...(s.filterItems ?? [])];
  }

  /** The filter changed (saved, or another picked) since the watch list was built. */
  private filterChanged(): boolean {
    const tier = this.usedFilterTier();
    return (tier && isFilterTier(tier) ? tier.stamp : '') !== this.watchFilter;
  }

  /** Saves the setup and turns it on. */
  setup(value: unknown): void {
    const c = this.opts.config();
    const v = (value && typeof value === 'object' ? value : {}) as Partial<MapsSettings>;
    const watch = cleanWatchSettings(v, this.watchSettings());
    c.minValue = watch.minValue;
    c.minUnit = watch.minUnit;
    c.extraItems = watch.extraItems;
    if (typeof v.filterTier === 'boolean') c.filterTier = v.filterTier;
    c.record = v.record === true;
    applyRecording(c, v);
    c.setUp = true;
    c.enabled = true;
    this.opts.save();
    void this.refreshWatch(true);
    this.applyConfig();
    this.opts.onToggle?.();
  }

  /**
   * Saves the recording settings the page changed (only those it sends).
   * Quality and frame rate apply from the next part: the one being recorded
   * goes on as it started.
   */
  setRecording(value: unknown): void {
    const c = this.opts.config();
    const v = (value && typeof value === 'object' ? value : {}) as Partial<MapsSettings>;
    if (typeof v.record === 'boolean') c.record = v.record;
    applyRecording(c, v);
    this.opts.save();
    this.applyConfig();
  }

  setEnabled(on: boolean): void {
    const c = this.opts.config();
    c.enabled = on;
    this.opts.save();
    this.applyConfig();
    this.opts.onToggle?.();
  }

  setFfmpeg(path: string): void {
    this.opts.config().ffmpeg = path;
    this.opts.save();
    this.ffmpegFor = '\0';
    void this.checkFfmpeg();
  }

  setFolder(path: string): void {
    this.opts.config().folder = path;
    this.opts.save();
    this.changed();
  }

  /** Looks for ffmpeg again (the setup's Find button). */
  findFfmpegAgain(): Promise<void> {
    this.ffmpegFor = '\0';
    return this.checkFfmpeg();
  }

  private checkFfmpeg(): Promise<void> {
    if (this.opts.recording === false) return Promise.resolve();
    const configured = this.opts.config().ffmpeg;
    if (this.ffmpegFor === configured && (this.ffmpeg || this.ffmpegChecking)) return this.ffmpegChecking ?? Promise.resolve();
    this.ffmpegFor = configured;
    const checking = (async () => {
      const path = await findFfmpeg(configured);
      this.ffmpeg = path ? await checkFfmpeg(path) : { path: null, problem: 'ffmpeg was not found.' };
    })()
      .catch((err) => {
        this.ffmpeg = { path: null, problem: err instanceof Error ? err.message : String(err) };
      })
      .finally(() => {
        if (this.ffmpegChecking === checking) this.ffmpegChecking = null;
        this.syncRecording();
        this.joinLeftovers();
        this.changed();
      });
    this.ffmpegChecking = checking;
    this.changed();
    return checking;
  }

  // ---------------------------------------------------------------- following the game

  private async start(): Promise<void> {
    this.started = true;
    const path = this.findLog();
    this.logPath = path;
    void this.refreshWatch(false);
    if (path) {
      const tracker = new MapRunTracker();
      this.tracker = tracker;
      this.replaying = true;
      const tailer = new LogTailer(path, (line) => this.onLine(tracker, line), 500);
      this.tailer = tailer;
      try {
        const size = (await stat(path)).size;
        // The last part of the log says which map you're in, if any.
        await tailer.start(Math.max(0, size - REPLAY_BYTES));
      } catch (err) {
        log.warn('Map history: could not read Client.txt', err);
      }
      if (this.tracker !== tracker) return;
      this.replaying = false;
      this.afterReplay();
    } else {
      log.warn('Map history: Client.txt not found');
    }
    this.tickTimer ??= setInterval(() => this.tick(), TICK_MS);
    this.scheduleRead();
    this.changed();
  }

  /** The run that was going when the app stopped: taken back if the log says it still is, else ended. */
  private afterReplay(): void {
    const saved = this.savedOpen;
    this.savedOpen = undefined;
    // Already in the history: it ended before the app stopped (by hand, or after time away), so it isn't taken up again.
    const openId = this.tracker.openId;
    if (openId && this.runs.some((r) => r.id === openId)) this.tracker.discard();
    if (saved && !this.tracker.restore(saved)) {
      const closed = { ...saved };
      delete closed.open;
      this.addRun(closed);
    }
    if (this.tracker.openId) this.matcher = this.newMatcher();
    this.syncRecording();
    this.joinLeftovers();
    this.saveSoon();
  }

  private onLine(tracker: MapRunTracker, line: string): void {
    if (tracker !== this.tracker) return; // restarted on another log
    const wasInside = tracker.inside;
    const change = tracker.addLine(line);
    // Runs ended while reading the log's past weren't watched: they aren't history.
    if (this.replaying) return;
    if (change.finished) this.finishRun(change.finished);
    if (change.started) this.matcher = this.newMatcher();
    if (wasInside && !tracker.inside) this.flushMatcher();
    if (change.changed) {
      this.syncRecording();
      this.saveSoon();
      this.changed();
    }
  }

  private newMatcher(): DropMatcher {
    if (!this.watch || Date.now() - this.watch.at > WATCH_TTL_MS || this.filterChanged()) void this.refreshWatch(false);
    const items = this.watch?.items ?? this.namedItems();
    this.ritual = new RitualReader(items);
    return new DropMatcher(items, this.watch?.vocabulary ?? items);
  }

  /** Builds the watch list from fresh prices (kept on disk for when they can't be fetched). */
  private refreshWatch(force: boolean): Promise<void> {
    if (this.watchLoading) return this.watchLoading;
    if (!force && this.watch && Date.now() - this.watch.at < WATCH_TTL_MS && !this.filterChanged()) return Promise.resolve();
    const tier = this.usedFilterTier();
    const settings = this.watchSettings(tier);
    // Noted even when prices fail, so a filter that can't be priced isn't asked for again every tick.
    this.watchFilter = tier && isFilterTier(tier) ? tier.stamp : '';
    this.watchLoading = this.opts
      .catalog()
      .then((catalog) => {
        this.watch = buildWatchList(catalog, settings, Date.now());
        // A map already going watches for the new list too.
        if (this.tracker.openId && this.matcher) {
          const drops = this.matcher.flush();
          this.noteDrops(drops);
          this.matcher = new DropMatcher(this.watch.items, this.watch.vocabulary);
          this.ritual = new RitualReader(this.watch.items);
        }
        this.saveSoon();
        log.info(`Map history: watching ${this.watch.items.length} items`);
      })
      .catch((err) => log.warn('Map history: no prices for the watch list', err))
      .finally(() => {
        this.watchLoading = null;
        this.changed();
      });
    return this.watchLoading;
  }

  private scheduleRead(): void {
    if (this.readTimer) clearTimeout(this.readTimer);
    // A Ritual's Favours window open: as often as OCR keeps up, to catch the price of what's bought.
    const seconds = this.ritual?.open ? 0.5 : Math.min(10, Math.max(1, this.opts.config().readSeconds || 2));
    // Counted from the start of the last read, so a read's own time doesn't stretch the gap:
    // a drop picked up within a couple of seconds is only seen if a read lands in between.
    const wait = Math.max(250, seconds * 1000 - (Date.now() - this.readStarted));
    this.readTimer = setTimeout(() => {
      this.readStarted = Date.now();
      void this.readOnce().finally(() => this.started && this.scheduleRead());
    }, wait);
  }

  private async readOnce(): Promise<void> {
    const read = this.opts.readScreen;
    if (!read || this.reading || this.replaying || !this.tracker.inside || !this.matcher) return;
    // Another app in front: its text isn't the game's.
    if (this.opts.gameInFront() === false) return;
    this.reading = true;
    try {
      const time = Date.now();
      const lines = await read();
      if (this.matcher) this.noteDrops(this.matcher.add(time, lines.map((l) => l.text)));
      if (this.ritual) this.noteDrops(this.ritual.add(time, lines).map((b) => ({ name: b.name, count: 1, time: b.time, ritual: true })));
    } catch (err) {
      log.warn('Map history: screen read failed', err);
    } finally {
      this.reading = false;
    }
  }

  /** Lines read off the screen (e2e tests): judged at once. */
  feed(lines: string[], time = Date.now()): void {
    if (!this.matcher || !this.tracker.inside) return;
    this.noteDrops(this.matcher.add(time, lines));
    this.flushMatcher();
  }

  private flushMatcher(): void {
    if (this.matcher) this.noteDrops(this.matcher.flush());
  }

  private noteDrops(drops: (Drop & { ritual?: true })[]): void {
    if (!drops.length) return;
    const noted: MapDrop[] = drops.map((d) => {
      const value = this.watch?.values[d.name];
      return value !== undefined ? { ...d, value } : { ...d };
    });
    if (this.tracker.addDrops(noted)) {
      log.info(`Map history: ${dropText(noted)}`);
      this.saveSoon();
      this.changed();
    }
  }

  private tick(): void {
    const now = Date.now();
    const idle = Math.max(1, this.opts.config().idleMinutes || 10) * 60_000;
    const change = this.tracker.tick(now, idle);
    if (change.finished) this.finishRun(change.finished);
    // The loot filter saved (or another picked) mid-map: its S tier is watched for at once.
    if (this.tracker.openId && !this.watchLoading && this.filterChanged()) void this.refreshWatch(true);
    // The game gone without a word in the log (a crash, or still loading the next launch).
    if (this.tracker.openId && now - this.lastRunningCheck > RUNNING_EVERY_MS) {
      this.lastRunningCheck = now;
      void (this.opts.isRunning ?? gameProcessRunning)().then((running) => {
        if (running !== false || !this.tracker.openId) return;
        this.flushMatcher();
        const finished = this.tracker.finishAtLastLine();
        if (finished) this.finishRun(finished);
      });
    }
    if (this.tracker.openId) this.saveSoon();
    this.changed();
  }

  private finishRun(run: MapRunRecord): void {
    // Drops read in its last seconds.
    if (this.matcher) for (const d of this.matcher.flush()) run.drops.push({ ...d, ...(this.watch?.values[d.name] !== undefined ? { value: this.watch.values[d.name] } : {}) });
    this.matcher = null;
    this.ritual = null;
    this.addRun(run);
    log.info(`Map history: ${run.name} done, ${Math.round(run.ms / 60_000)} min, ${run.drops.length} drops`);
    if (run.footage) void this.finishVideo(run);
    this.saveSoon();
    this.changed();
  }

  private addRun(run: MapRunRecord): void {
    const i = this.runs.findIndex((r) => r.id === run.id);
    if (i >= 0) this.runs[i] = run;
    else this.runs.push(run);
    this.runs.sort((a, b) => a.start - b.start);
    this.runs = trimRuns(this.runs);
  }

  // ---------------------------------------------------------------- recording

  /** Records while you're inside a map, when recording is on and ffmpeg can. */
  private syncRecording(): void {
    const runId = this.tracker.openId;
    const want = this.recordingWanted && this.started && !this.replaying && this.tracker.inside && !!runId;
    const now = this.recorder.recordingRun;
    if (want && runId && now !== runId) {
      const run = this.tracker.current(Date.now());
      if (!run) return;
      const footage: MapFootage = run.footage ?? { dir: join(this.folder, 'Maps', safeName(`${fileStamp(run.start)} ${run.name || run.areaId}`)), parts: [] };
      if (!run.footage) this.tracker.setFootage(footage);
      void this.recorder.start(runId, footage).then(() => this.changed());
    } else if (!want && now) {
      void this.recorder.stop().then(() => {
        this.saveSoon();
        this.changed();
      });
    }
  }

  /** Joins a finished run's video and makes room for it. */
  private async finishVideo(run: MapRunRecord): Promise<void> {
    if (!run.footage || !this.ffmpeg || !isFfmpegInfo(this.ffmpeg) || this.joining.has(run.id)) return;
    this.joining.add(run.id);
    const title = `${fileStamp(run.start)} ${run.name} (L${run.areaLevel})`;
    const markers = run.drops.map((d) => ({ time: d.time, title: d.count > 1 ? `${d.count}x ${d.name}` : d.name }));
    try {
      const footage = await this.recorder.finish(run.id, run.footage, title, markers);
      const stored = this.runs.find((r) => r.id === run.id);
      if (stored) stored.footage = footage;
      this.makeRoom();
    } catch (err) {
      log.warn(`Map history: could not finish the video of ${run.name}`, err);
    } finally {
      this.joining.delete(run.id);
    }
    this.saveSoon();
    this.changed();
  }

  /** Runs whose parts were never joined (the app quit mid-run): joined once ffmpeg is known. */
  private joinLeftovers(): void {
    if (!this.ffmpeg || !isFfmpegInfo(this.ffmpeg)) return;
    for (const run of this.runs) {
      if (run.footage && !run.footage.video && !run.footage.deleted && run.footage.parts.length) void this.finishVideo(run);
    }
  }

  /** Deletes the oldest map videos past the age and size limits. Clips stay. */
  private makeRoom(): void {
    const c = this.opts.config();
    const ids = new Set(footageToDelete(this.runs, Date.now(), c.keepDays, c.keepGb * 1e9));
    for (const run of this.runs) {
      if (!ids.has(run.id) || !run.footage) continue;
      log.info(`Map history: deleting the video of ${run.name} (${new Date(run.start).toLocaleString()}) to keep within the limits`);
      run.footage = this.recorder.deleteVideo(run.footage);
    }
  }

  /**
   * Cuts a clip of a drop from its map's video: the settings' length around
   * it, or as picked on a finished map's timeline (ClipPick).
   */
  async clip(runId: unknown, index: unknown, pick?: unknown): Promise<void> {
    const found = this.findDrop(runId, index);
    if (!found) return;
    const { run, drop } = found;
    if (!run.footage || run.footage.deleted) {
      this.note = { text: "That map's video isn't there.", ok: false };
      return;
    }
    const picked = pick === undefined ? undefined : this.picked(run, pick);
    if (picked === null || this.clipping) return;
    this.clipping = `${run.id}#${index}`;
    this.note = null;
    this.changed();
    try {
      const path = await this.recorder.clip(run.footage, drop.time, `${run.name} - ${drop.name}`, picked);
      if (run.open) this.tracker.setClip(index as number, path);
      else drop.clip = path;
      this.note = { text: `Clip saved: ${path}`, ok: true, clip: { runId: run.id, target: index as number } };
      this.saveSoon();
    } catch (err) {
      this.note = { text: err instanceof Error ? err.message : String(err), ok: false };
    } finally {
      this.clipping = null;
      this.changed();
    }
  }

  /** Opens a clip or a map's video, or shows it in its folder. */
  open(runId: unknown, target: unknown, how: unknown): void {
    const run = this.findRun(runId);
    if (!run) return;
    let path: string | undefined;
    if (target === 'video') {
      const f = run.footage;
      if (f && !f.deleted) path = f.video ? join(f.dir, f.video) : f.parts[0] ? join(f.dir, f.parts[0].file) : undefined;
    } else if (typeof target === 'string') {
      const c = parseClipItem(target);
      path = c?.kind === 'clip' ? run.clips?.[c.index]?.path : undefined;
    } else {
      path = this.findDrop(runId, target)?.drop.clip;
    }
    if (!path || !existsSync(path)) {
      this.note = { text: 'That file is gone.', ok: false };
      this.changed();
      return;
    }
    if (how === 'folder') shell.showItemInFolder(path);
    else void shell.openPath(path);
  }

  /** Stars a run, or takes its star off. */
  star(runId: unknown, on: unknown): void {
    if (typeof runId !== 'string') return;
    if (runId === this.tracker.openId) this.tracker.setStar(on === true);
    else {
      const run = this.runs.find((r) => r.id === runId);
      if (!run) return;
      if (on === true) run.starred = true;
      else delete run.starred;
    }
    this.saveSoon();
    this.changed();
  }

  /**
   * The montage panel (MontageRequest, from the page: checked): makes a
   * montage of the drops in the maps picked (core/maps/montage.ts), stops the
   * one being made, or opens the last one made or shows it in Explorer.
   */
  montage(request: unknown): void {
    const r = (request && typeof request === 'object' ? request : {}) as { make?: unknown; act?: unknown };
    if (r.act === 'cancel') this.recorder.cancelMontage();
    else if (r.act === 'open' || r.act === 'folder') {
      const path = this.lastMontage;
      if (!path || !existsSync(path)) {
        this.note = { text: 'That file is gone.', ok: false };
        this.changed();
      } else if (r.act === 'folder') shell.showItemInFolder(path);
      else void shell.openPath(path);
    } else {
      const pick = montagePick(r.make);
      if (pick) void this.makeMontage(pick);
    }
  }

  private async makeMontage(pick: MontagePick): Promise<void> {
    if (this.montaging) return;
    const c = this.opts.config();
    c.montageSeconds = pick.seconds;
    c.montageQuality = pick.quality;
    c.montageCaptions = pick.captions;
    this.opts.save();
    const ids = new Set(pick.runIds);
    const snaps = montageSnaps(this.runs.filter((r) => ids.has(r.id)), { seconds: pick.seconds, minValue: pick.minValue });
    if (!snaps.length) {
      this.note = { text: 'Those maps have no drops on video.', ok: false };
      this.changed();
      return;
    }
    const maps = new Set(snaps.map((s) => s.runId)).size;
    const drops = snaps.reduce((n, s) => n + s.drops.length, 0);
    const title = `${maps === 1 ? `${snaps[0]!.map} - Montage` : `Montage - ${maps} maps`}, ${drops} ${drops === 1 ? 'drop' : 'drops'}`;
    this.montaging = { done: 0, total: snaps.length };
    this.note = null;
    this.changed();
    try {
      const path = await this.recorder.montage(
        snaps,
        { quality: pick.quality, title, ...(pick.captions ? { captions: (snap: MontageSnap) => this.snapCaption(snap) } : {}) },
        (done, total) => {
          this.montaging = { done, total };
          this.changed();
        },
      );
      this.lastMontage = path;
      this.note = { text: `Montage saved: ${path}`, ok: true, montage: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message !== 'cancelled') log.warn('Map history: montage failed', err);
      this.note = message === 'cancelled' ? { text: 'Montage stopped.', ok: false } : { text: `The montage could not be made: ${message}`, ok: false };
    } finally {
      this.montaging = null;
      this.changed();
    }
  }

  /** A snap's caption: what dropped, then its worth and the map ("1 div \u00b7 Vaal City"). */
  private snapCaption(snap: MontageSnap): { title: string; sub: string } {
    const divine = snap.drops.reduce((sum, d) => sum + (d.value ?? 0) * Math.max(1, d.count), 0);
    const rates = this.watch?.rates;
    const price = divine > 0 && rates ? priceIn(divine, 'auto', rates) : undefined;
    const worth = price ? `${formatAmount(price.amount)} ${PRICE_UNITS[price.currency]}` : divine > 0 ? `${formatAmount(divine)} div` : '';
    return { title: snapTitle(snap), sub: worth ? `${worth}  \u00b7  ${snap.map}` : snap.map };
  }

  /** Cuts the clip picked on a finished run's timeline (ClipPick). */
  async clipAt(runId: unknown, pick: unknown): Promise<void> {
    const run = this.findRun(runId);
    if (!run || run.open) return;
    const footage = run.footage;
    if (!footage || !hasVideo(run)) {
      this.note = { text: "That map's video isn't there.", ok: false };
      this.changed();
      return;
    }
    const picked = this.picked(run, pick);
    const time = picked ? footageTime(footage.parts, picked.span.from * 1000) : undefined;
    if (!picked || time === undefined || this.clipping) return;
    this.clipping = `${run.id}@`;
    this.note = null;
    this.changed();
    try {
      const path = await this.recorder.clip(footage, time, `${run.name} - Clip at ${clockTime(picked.span.from).replace(/:/g, '.')}`, picked);
      (run.clips ??= []).push({ time, path });
      this.note = { text: `Clip saved: ${path}`, ok: true, clip: { runId: run.id, target: clipItem('clip', run.clips.length - 1) } };
      this.saveSoon();
    } catch (err) {
      this.note = { text: err instanceof Error ? err.message : String(err), ok: false };
    } finally {
      this.clipping = null;
      this.changed();
    }
  }

  /** A finished run's video, for the Recycle Bin question. */
  videoOf(runId: unknown): { name: string; path: string } | undefined {
    const run = this.findRun(runId);
    const f = run?.footage;
    return run && f?.video && hasVideo(run) ? { name: run.name, path: join(f.dir, f.video) } : undefined;
  }

  /** The map being run now, if any (the tray menu's End map). */
  get openMap(): { id: string; name: string } | undefined {
    const run = this.tracker.current(Date.now());
    return run ? { id: run.id, name: run.name || run.areaId } : undefined;
  }

  /**
   * Ends the map being run now, by hand (Dec 20 2026: Cam's ask), rather than
   * when the next map starts or after time away: its recording stops and its
   * video is joined at once. Going back into it doesn't start it again.
   * `runId` (from the page) must be the open run's; none ends whichever is open.
   */
  endMap(runId?: unknown): void {
    const open = this.tracker.openId;
    if (!open || (runId !== undefined && runId !== open)) return;
    this.flushMatcher();
    const finished = this.tracker.end(Date.now());
    if (finished) this.finishRun(finished);
    this.syncRecording();
    this.saveSoon();
  }

  /** Moves a finished run's video to the Recycle Bin. The run stays in the history, and its clips stay. */
  async deleteVideo(runId: unknown): Promise<void> {
    const video = this.videoOf(runId);
    const run = this.findRun(runId);
    if (!video || !run?.footage) return;
    try {
      if (existsSync(video.path)) await shell.trashItem(video.path);
      run.footage = this.recorder.deleteVideo(run.footage);
      this.note = { text: `The video of ${video.name} is in the Recycle Bin.`, ok: true };
      this.saveSoon();
    } catch (err) {
      this.note = { text: `Couldn't delete the video: ${err instanceof Error ? err.message : String(err)}`, ok: false };
    }
    this.changed();
  }

  /**
   * The file behind a media address (src/main/map-media.ts), or null. Only
   * this history's own videos, clips and their thumbnails: the page can't
   * name any other file. A thumbnail is made the first time it's asked for.
   */
  async mediaFile(kind: MediaKind, runId: string, item?: string): Promise<string | null> {
    const run = this.findRun(runId);
    if (!run) return null;
    const clip = item ? this.clipFile(run, item) : undefined;
    if (item && !clip) return null;
    if (kind === 'clip') return clip ?? null;
    const f = run.footage;
    if (kind === 'video') return !clip && f?.video && hasVideo(run) ? existing(join(f.dir, f.video)) : null;
    if (clip) {
      const out = join(dirname(clip), '.thumbs', `${basename(clip, extname(clip))}.jpg`);
      return (await this.recorder.thumbnail(clip, out, this.opts.config().clipLeadSeconds)) ? out : null;
    }
    if (!f?.video || !hasVideo(run)) return null;
    const out = join(f.dir, THUMB_FILE);
    return (await this.recorder.thumbnail(join(f.dir, f.video), out, (footageLength(f.parts) / 1000) * 0.35)) ? out : null;
  }

  /** A drop's clip ("d3") or one of the run's own ("c0"), while the file is there. */
  private clipFile(run: MapRunRecord, item: string): string | undefined {
    const c = parseClipItem(item);
    const path = c?.kind === 'drop' ? run.drops[c.index]?.clip : c ? run.clips?.[c.index]?.path : undefined;
    return path ? (existing(path) ?? undefined) : undefined;
  }

  private findRun(runId: unknown): MapRunRecord | undefined {
    if (typeof runId !== 'string') return undefined;
    if (runId === this.tracker.openId) return this.tracker.current(Date.now()) ?? undefined;
    return this.runs.find((r) => r.id === runId);
  }

  /**
   * A clip picked on a finished run's timeline (from the page: checked), kept
   * inside its video; null when it can't be cut so. Its quality becomes the
   * one the picker starts on next time.
   */
  private picked(run: MapRunRecord, pick: unknown): { span: { from: number; seconds: number }; quality: ClipQuality } | null {
    const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    const p = (pick && typeof pick === 'object' ? pick : {}) as Partial<Record<keyof ClipPick, unknown>>;
    if (run.open || !run.footage || !hasVideo(run) || !ok(p.from) || !ok(p.to)) return null;
    const c = this.opts.config();
    const quality = isClipQuality(p.quality) ? p.quality : isClipQuality(c.clipQuality) ? c.clipQuality : 'original';
    if (c.clipQuality !== quality) {
      c.clipQuality = quality;
      this.opts.save();
    }
    return { span: clipSpan(p.from, p.to, footageLength(run.footage.parts) / 1000), quality };
  }

  private findDrop(runId: unknown, index: unknown): { run: MapRunRecord; drop: MapDrop } | undefined {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) return undefined;
    const run = this.findRun(runId);
    const drop = run?.drops[index];
    return run && drop ? { run, drop } : undefined;
  }

  // ---------------------------------------------------------------- the page

  private ffmpegStatus(): FfmpegStatus {
    if (this.opts.recording === false) return { path: null, checking: false, problem: 'Recording is off in tests.' };
    // First look on the page: find it now.
    if (!this.ffmpeg && !this.ffmpegChecking) void this.checkFfmpeg();
    const f = this.ffmpeg;
    const checking = !!this.ffmpegChecking;
    if (!f) return { path: null, checking };
    if (isFfmpegInfo(f)) {
      const bundled = f.path === bundledFfmpeg();
      return { path: f.path, checking, version: f.version, encoder: ENCODER_NAMES[f.encoder], ...(f.av1 ? { av1: true } : {}), ...(bundled ? { bundled } : {}) };
    }
    return { path: f.path, checking, problem: f.problem };
  }

  private status(): string {
    const c = this.opts.config();
    if (!c.enabled) return 'Off.';
    if (!this.logPath) return 'Client.txt was not found: choose it on the General page.';
    const run = this.tracker.current(Date.now());
    if (!run) return 'Waiting for a map.';
    if (!this.tracker.inside) {
      return `${run.name || run.areaId} is still open: it ends when you start another map, after ${c.idleMinutes} minutes away, or with End map.`;
    }
    const parts = [`In ${run.name || run.areaId}, reading the screen every ${c.readSeconds} s.`];
    if (this.recorder.recordingRun === run.id) parts.push('Recording.');
    else if (this.recordingWanted && this.recorder.problem) parts.push(`Not recording: ${this.recorder.problem}`);
    return parts.join(' ');
  }

  state(): MapsState {
    const c = this.opts.config();
    const now = Date.now();
    const open = this.tracker.current(now);
    const all = open ? [...this.runs, open] : this.runs;
    const settings: MapsSettings = {
      minValue: c.minValue,
      minUnit: isValueUnit(c.minUnit) ? c.minUnit : 'divine',
      extraItems: [...c.extraItems],
      filterTier: c.filterTier,
      record: c.record,
      gameSound: c.gameSound,
      fps: c.fps,
      quality: c.quality,
      maxMbps: c.maxMbps,
      codec: c.codec === 'av1' ? 'av1' : 'h264',
      keepDays: c.keepDays,
      keepGb: c.keepGb,
      clipLeadSeconds: c.clipLeadSeconds,
      clipSeconds: c.clipSeconds,
      clipQuality: isClipQuality(c.clipQuality) ? c.clipQuality : 'original',
      montageSeconds: (MONTAGE_SECONDS as readonly number[]).includes(c.montageSeconds) ? c.montageSeconds : 2,
      montageQuality: isClipQuality(c.montageQuality) ? c.montageQuality : '1080p60',
      montageCaptions: c.montageCaptions,
    };
    return {
      enabled: c.enabled,
      setUp: c.setUp,
      settings,
      folder: this.folder,
      watching: this.watch?.items.length ?? this.namedItems().length,
      filter: c.filterTier ? filterInfo(this.readFilterTier()) : null,
      status: this.status(),
      recording: !!open && this.recorder.recordingRun === open.id,
      runs: all.slice(-PAGE_RUNS).reverse(),
      totals: { today: totals(all, dayStart(now)), week: totals(all, dayStart(now) - 6 * 86_400_000), all: totals(all, 0) },
      ...(this.watch?.rates ? { rates: this.watch.rates } : {}),
      ffmpeg: this.ffmpegStatus(),
      clipping: this.clipping,
      montage: this.montaging,
      note: this.note,
    };
  }

  private changed(): void {
    // Its name comes a line after it starts.
    const open = this.openMap;
    const told = open && `${open.id}\n${open.name}`;
    if (told !== this.toldOpen) {
      this.toldOpen = told;
      this.opts.onOpenMap?.();
    }
    if (this.changeTimer) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      this.onChange?.();
    }, 250);
  }

  // ---------------------------------------------------------------- stopping

  /** Turned off: the open run ends now and following stops. */
  private turnOff(): void {
    this.flushMatcher();
    const finished = this.tracker.finish(Date.now());
    this.stopFollowing();
    if (finished) this.finishRun(finished);
    this.saveNow();
  }

  private stopFollowing(): void {
    this.started = false;
    this.tailer?.stop();
    this.tailer = null;
    if (this.readTimer) clearTimeout(this.readTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.readTimer = null;
    this.tickTimer = null;
    this.matcher = null;
    this.tracker = new MapRunTracker();
    void this.recorder.stop();
  }

  /** The app is quitting: the open run is saved as open, to be taken back next time. */
  stop(): void {
    this.flushMatcher();
    this.recorder.stopNow();
    this.saveNow();
    this.tailer?.stop();
    if (this.readTimer) clearTimeout(this.readTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.changeTimer) clearTimeout(this.changeTimer);
  }

  // ---------------------------------------------------------------- the history file

  private load(): void {
    try {
      if (!existsSync(this.file)) return;
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<HistoryFile>;
      const isRun = (r: unknown): r is MapRunRecord =>
        !!r && typeof r === 'object' && typeof (r as MapRunRecord).id === 'string' && typeof (r as MapRunRecord).start === 'number' && Array.isArray((r as MapRunRecord).drops);
      this.runs = Array.isArray(saved.runs) ? saved.runs.filter(isRun) : [];
      if (isRun(saved.open)) this.savedOpen = saved.open;
      if (saved.watch && Array.isArray(saved.watch.items) && Array.isArray(saved.watch.vocabulary)) this.watch = saved.watch;
    } catch (err) {
      log.warn('Map history: could not read map-history.json', err);
    }
  }

  private saveSoon(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 2000);
  }

  private saveNow(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const open = this.tracker.current(Date.now()) ?? this.savedOpen;
    const data: HistoryFile = { runs: this.runs, ...(open ? { open } : {}), ...(this.watch ? { watch: this.watch } : {}) };
    try {
      writeFileSync(this.file, JSON.stringify(data));
    } catch (err) {
      log.warn('Map history: could not save map-history.json', err);
    }
  }
}

/** What the page shows of the filter's S tier. */
function filterInfo(tier: FilterTier | { problem: string }): FilterTierInfo {
  if (!isFilterTier(tier)) return { count: 0, sample: [], problem: tier.problem };
  return { name: tier.name, count: tier.items.length, sample: tier.items.slice(0, 6) };
}

/** The path, while the file is there. */
function existing(path: string): string | null {
  return existsSync(path) ? path : null;
}

/** Puts the recording settings the page sent into the config, each kept in range; what wasn't sent stays. */
function applyRecording(c: AppConfig['maps'], v: Partial<MapsSettings>): void {
  const n = (x: unknown, lo: number, hi: number, fallback: number) =>
    typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : fallback;
  if (typeof v.gameSound === 'boolean') c.gameSound = v.gameSound;
  c.fps = n(v.fps, 15, 120, c.fps);
  c.quality = n(v.quality, 15, 35, c.quality);
  c.maxMbps = n(v.maxMbps, 0, 200, c.maxMbps);
  if (v.codec === 'h264' || v.codec === 'av1') c.codec = v.codec;
  c.keepDays = n(v.keepDays, 0, 3650, c.keepDays);
  c.keepGb = n(v.keepGb, 0, 100_000, c.keepGb);
  c.clipLeadSeconds = n(v.clipLeadSeconds, 0, 120, c.clipLeadSeconds);
  c.clipSeconds = n(v.clipSeconds, 5, 300, c.clipSeconds);
  if (isClipQuality(v.clipQuality)) c.clipQuality = v.clipQuality;
}

/** A montage picked on the page, checked: null when it isn't one. */
function montagePick(v: unknown): MontagePick | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Partial<Record<keyof MontagePick, unknown>>;
  const ids = Array.isArray(p.runIds) ? p.runIds.filter((id): id is string => typeof id === 'string').slice(0, 2000) : [];
  if (!ids.length || !(MONTAGE_SECONDS as readonly unknown[]).includes(p.seconds) || !isClipQuality(p.quality)) return null;
  const min = typeof p.minValue === 'number' && Number.isFinite(p.minValue) ? Math.min(1e6, Math.max(0, p.minValue)) : 0;
  return { runIds: ids, seconds: p.seconds as number, quality: p.quality, minValue: min, captions: p.captions === true };
}
