import { utilityProcess, type UtilityProcess } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { manifestVersion } from '../../core/pob/pob-files';
import type { PlayersPlan, PlayersTarget, PlayersTry, SlotAnswer } from '../../core/pob/players';
import type { EngineGems, GemEdit, GemFits, GemRank, GemTipLine, GemTry, PobGemData } from '../../core/pob/gems';
import type { EnginePassives, TreePoints } from '../../core/pob/tree';
import type { JewelCheck } from '../../shared/trade-market-ipc';
import { log } from '../logger';

/**
 * Path of Building's own calculations, from a copy of PoB (PoE2) (copies.ts
 * picks it: the one the app ships, a newer download, or an installed PoB):
 * its LuaJIT and code run in a utility process (host.ts) with bridge.lua on
 * top, so DPS and defences match PoB's sheet exactly.
 *
 * One process, started on first use and kept; calls run one at a time. If
 * the process dies the next call starts a new one.
 */

export interface PobInstall {
  dir: string;
  /** From PoB's manifest.xml ("0.27.0"). */
  version?: string;
}

export interface EngineStatus {
  /** missing: no copy of PoB, and none could be downloaded; downloading: getting one. */
  state: 'missing' | 'idle' | 'downloading' | 'starting' | 'ready' | 'failed';
  install?: PobInstall;
  message?: string;
  /** Percent, while downloading. */
  progress?: number;
}

/** A gem as PoB has it: its skill icon is an art path into PoB's icon sheet. */
export interface PobGem {
  name: string;
  icon?: string;
  level?: number;
  quality?: number;
  colour?: 'str' | 'dex' | 'int';
  support: boolean;
  active?: boolean;
}

/** What bridge.lua's load gives back. */
export interface LoadInfo {
  skills: {
    group: number;
    skill: number;
    name: string;
    groupLabel: string;
    statSets: { index: number; label: string }[];
    statSet: number;
    main: boolean;
    fullDps: boolean;
    slot?: string;
    /** The group's gems, the skill's own first (bridge.lua's gemsOf). */
    gems?: PobGem[];
    /** The weapon sets the skill can be used with, when not all of them (a weapon's own skill). */
    weaponSets?: number[];
  }[];
  level?: number;
  className?: string;
  ascendancy?: string;
  treeVersion?: string;
  mainDps?: number;
  /** The build's skills with every gem, off ones too (gems.lua's gemGroups). */
  groups?: EngineGems;
  /** The totals PoB would save in the build file, as it works them out now. */
  totals?: Record<string, number>;
}

/** A skill (one of its stat sets, for a skill with parts) to work numbers out for. */
export interface SkillPick {
  group: number;
  skill: number;
  statSet?: number;
}

/** What bridge.lua's passives takes: the passives as edited, one more edit, and what to work out. */
export interface PassivesRequest {
  /** The passives as edited so far; the build's own when left out. */
  draft?: EnginePassives;
  /** One more change, made by PoB itself (AllocNode takes the path to a passive). */
  edit?: { op: 'alloc' | 'dealloc' | 'attribute'; node: number; mode?: 0 | 1 | 2; attribute?: string };
  /** The path preview (where each passive is reached from, what drops with each). Default on. */
  hints?: boolean;
  /** Work out before (the build as loaded) and after: defences, other stats, each skill picked. */
  calc?: boolean;
  skills?: SkillPick[];
  /** Jewels in sockets for the "after": socket id -> item text, or '' for an empty socket. */
  jewels?: Record<string, string>;
}

export interface PassivesAnswer {
  state: EnginePassives;
  points: TreePoints;
  /** Set for an "alloc": whether PoB could take it (it can't without a way to it). */
  taken?: boolean;
  next?: Record<string, number>;
  depends?: Record<string, number[]>;
  /** A weapon set passive that paths start from -> the weapon set passives a tree point taken through it moves onto the tree. */
  promotes?: Record<string, number[]>;
  sheet?: unknown;
}

/** What bridge.lua's versus takes: each skill as it is now, with the one it was in the build as imported (none for a new skill). */
export interface SkillPair {
  before?: SkillPick;
  after: SkillPick;
}

export interface EngineOptions {
  /** The bundled host script (dist/main/pob-host.js). */
  hostScript: string;
  /** Where bridge.lua and simplegraphic.lua are (dist/pob). */
  appDir: string;
  /** A scratch folder PoB may treat as its user folder. */
  userDir: string;
  /** The copy of PoB to run; the default looks in the folders PoB's installer uses. */
  find?: () => PobInstall | undefined;
  /** Gets a copy when there's none to find. */
  download?: (onProgress: (percent: number) => void) => Promise<PobInstall>;
  /** Told about a copy that didn't start; find() should then give another, if there is one. */
  onBroken?: (install: PobInstall) => void;
  /** Try again was pressed: copies that didn't start may be tried once more. */
  onRetry?: () => void;
  /** PoB is up. */
  onStarted?: () => void;
  /** Tests only: a stock LuaJIT and where a PoB checkout keeps its Lua modules. */
  lua?: { lib: string; cpath?: string; luaPath?: string };
  /** How long PoB may take to start (its data loads in a few seconds). */
  startTimeoutMs?: number;
  callTimeoutMs?: number;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const buildKey = (xml: string) => createHash('sha1').update(xml).digest('hex');
const pickKey = (p: SkillPick) => `${p.group}:${p.skill}:${p.statSet ?? ''}`;

export class PobEngineError extends Error {
  override name = 'PobEngineError';
}

const PROCESS_NAME = 'Path of Building';

/** The folders PoB (PoE2)'s installer uses, newest first. */
export function pobCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  if (env.POE2PC_POB_DIR) out.push(env.POE2PC_POB_DIR);
  if (env.APPDATA) out.push(join(env.APPDATA, 'Path of Building Community (PoE2)'));
  if (env.LOCALAPPDATA) out.push(join(env.LOCALAPPDATA, 'Programs', 'Path of Building Community (PoE2)'));
  if (env.ProgramFiles) out.push(join(env.ProgramFiles, 'Path of Building Community (PoE2)'));
  if (env['ProgramFiles(x86)']) out.push(join(env['ProgramFiles(x86)'], 'Path of Building Community (PoE2)'));
  return out;
}

/** A folder that holds PoB (PoE2)'s code and, on Windows, its LuaJIT. */
export function isPobFolder(dir: string, needLib = process.platform === 'win32'): boolean {
  return existsSync(join(dir, 'Launch.lua')) && existsSync(join(dir, 'Modules', 'Calcs.lua')) && (!needLib || existsSync(join(dir, 'lua51.dll')));
}

export function findPob(env: NodeJS.ProcessEnv = process.env): PobInstall | undefined {
  for (const dir of pobCandidates(env)) {
    if (!isPobFolder(dir, process.platform === 'win32' || !env.POE2PC_POB_LUA)) continue;
    let version: string | undefined;
    for (const manifest of [join(dir, 'manifest.xml'), join(dir, '..', 'manifest.xml')]) {
      try {
        version = manifestVersion(readFileSync(manifest, 'utf8'));
        if (version) break;
      } catch {
        // No manifest there.
      }
    }
    return version ? { dir, version } : { dir };
  }
  return undefined;
}

export class PobEngine {
  private proc?: UtilityProcess;
  private starting?: Promise<void>;
  private ready = false;
  private failure?: string;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private loadedKey?: string;
  /** What PoB said about the last few builds loaded, by key (going back and forth between a build and its changes). */
  private readonly infos = new Map<string, LoadInfo>();
  /** The snapshots PoB holds (bridge.lua's snapshot): a build's key -> the skills in it. */
  private readonly snapshots = new Map<string, Set<string>>();
  private install?: PobInstall | null;
  /** Percent, while a copy of PoB is downloading. */
  private downloading?: number;
  /** Called while a copy of PoB downloads (status() says how far it is). */
  onProgress: () => void = () => undefined;
  /** Called when the engine moved to a newer PoB: what it was asked before may read differently now. */
  onAdopted: () => void = () => undefined;

  constructor(private readonly options: EngineOptions) {}

  /** Where PoB is, looked up once (call refresh() to look again). */
  private where(): PobInstall | undefined {
    if (this.install === undefined) {
      this.install = this.find() ?? null;
      if (this.install) log.info(`Path of Building: ${this.install.dir} (${this.install.version ?? 'version unknown'})`);
    }
    return this.install ?? undefined;
  }

  private find(): PobInstall | undefined {
    return (this.options.find ?? (() => findPob()))();
  }

  /** Looks for PoB again (Try again, or after the user installed it). */
  refresh(): void {
    if (this.ready || this.starting) return;
    this.options.onRetry?.();
    this.install = undefined;
    this.failure = undefined;
  }

  status(): EngineStatus {
    if (this.downloading !== undefined) return { state: 'downloading', progress: this.downloading };
    const install = this.where();
    if (!install) {
      if (this.failure) return { state: 'missing', message: this.failure };
      // Downloaded when first needed.
      return { state: this.options.download ? 'idle' : 'missing' };
    }
    if (this.failure) return { state: 'failed', install, message: this.failure };
    if (this.ready) return { state: 'ready', install };
    if (this.starting) return { state: 'starting', install };
    return { state: 'idle', install };
  }

  /** Starts PoB if it isn't running, getting a copy first when there is none. */
  private start(): Promise<void> {
    if (this.ready) return Promise.resolve();
    this.failure = undefined;
    this.starting ??= this.begin().then(
      () => {
        this.starting = undefined;
      },
      (err: Error) => {
        this.starting = undefined;
        this.failure = err.message;
        throw err;
      },
    );
    return this.starting;
  }

  /** Starts the copy find() gives, and the next one when that doesn't start. */
  private async begin(): Promise<void> {
    for (;;) {
      const install = this.where() ?? (await this.getCopy());
      try {
        await this.launch(install);
        this.options.onStarted?.();
        return;
      } catch (err) {
        this.options.onBroken?.(install);
        const other = this.find();
        if (!other || other.dir === install.dir) throw err;
        log.warn(`Path of Building in ${install.dir} didn't start; using ${other.dir}`, err);
        this.install = other;
      }
    }
  }

  private async getCopy(): Promise<PobInstall> {
    if (!this.options.download) throw new PobEngineError('Path of Building (PoE2) is not installed.');
    this.downloading = 0;
    this.onProgress();
    try {
      this.install = await this.options.download((percent) => {
        if (percent === this.downloading) return;
        this.downloading = percent;
        this.onProgress();
      });
      return this.install;
    } catch (err) {
      log.warn('Path of Building could not be downloaded', err);
      const why = err instanceof Error ? err.message : String(err);
      throw new PobEngineError(`Path of Building couldn't be downloaded (${why.startsWith('net::') ? 'no connection to GitHub' : why}).`);
    } finally {
      this.downloading = undefined;
    }
  }

  private launch(install: PobInstall): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const proc = utilityProcess.fork(this.options.hostScript, [], { serviceName: PROCESS_NAME, stdio: 'ignore' });
      this.proc = proc;
      let settled = false;
      const timer = setTimeout(() => {
        fail(new PobEngineError("Path of Building took too long to start."));
        proc.kill();
      }, this.options.startTimeoutMs ?? 90_000);
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      };
      proc.on('message', (msg: { id: number; ok: boolean; result?: unknown; error?: string }) => {
        if (msg.id === 0) {
          // The host is up: start PoB in it.
          const start = {
            op: 'start',
            pobDir: install.dir,
            appDir: this.options.appDir,
            userDir: this.options.userDir,
            ...(this.options.lua ?? {}),
          };
          this.send(start, this.options.startTimeoutMs ?? 90_000).then(
            () => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              this.ready = true;
              resolve();
            },
            (err: Error) => {
              fail(new PobEngineError(`Path of Building didn't start: ${err.message}`));
              proc.kill();
            },
          );
          return;
        }
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new PobEngineError(msg.error ?? 'Path of Building failed.'));
      });
      proc.on('exit', (code) => {
        fail(new PobEngineError(`Path of Building stopped while starting (code ${code}).`));
        // A copy that didn't start may already have made way for the next one.
        if (this.proc !== proc) return;
        const wasReady = this.ready;
        this.ready = false;
        this.proc = undefined;
        this.loadedKey = undefined;
        this.infos.clear();
        this.snapshots.clear();
        for (const [id, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new PobEngineError(`Path of Building stopped (code ${code}).`));
          this.pending.delete(id);
        }
        if (wasReady && code !== 0) log.warn(`Path of Building engine stopped (code ${code}); it starts again when needed.`);
      });
    });
  }

  /**
   * Moves to the copy find() gives now (a newer PoB was downloaded), once the
   * calls in hand are done; the next call starts it. False when it's the one
   * already in use.
   */
  adopt(): Promise<boolean> {
    const run = async () => {
      const next = this.find();
      if (!next || next.dir === this.install?.dir) return false;
      await this.halt();
      log.info(`Path of Building: now ${next.dir} (${next.version ?? 'version unknown'})`);
      this.install = next;
      this.failure = undefined;
      this.onAdopted();
      return true;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private halt(): Promise<void> {
    const proc = this.proc;
    this.ready = false;
    if (!proc) return Promise.resolve();
    return new Promise((resolve) => {
      proc.once('exit', () => resolve());
      proc.kill();
    });
  }

  private send(message: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    const proc = this.proc;
    if (!proc) return Promise.reject(new PobEngineError('Path of Building is not running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PobEngineError('Path of Building took too long to answer.'));
        // A stuck calculation: start afresh next time.
        proc.kill();
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      proc.postMessage({ ...message, id });
    });
  }

  /** One job at a time, in order: a job's calls run together, with no other job's between them. */
  private job<T>(run: () => Promise<T>): Promise<T> {
    const start = async () => {
      await this.start();
      return run();
    };
    const next = this.queue.then(start, start);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private ask<T>(op: string, args: unknown, timeoutMs = this.options.callTimeoutMs ?? 60_000): Promise<T> {
    return this.send({ op, args }, timeoutMs) as Promise<T>;
  }

  private call<T>(op: string, args: unknown): Promise<T> {
    return this.job(() => this.ask<T>(op, args));
  }

  /** Has PoB hold this build, within a job. */
  private async hold(xml: string): Promise<LoadInfo> {
    const key = buildKey(xml);
    const known = this.infos.get(key);
    if (this.loadedKey === key && known) return known;
    this.loadedKey = undefined;
    const info = await this.ask<LoadInfo>('load', { xml, name: 'Build' }, 120_000);
    this.loadedKey = key;
    this.infos.delete(key);
    this.infos.set(key, info);
    for (const old of this.infos.keys()) if (this.infos.size > 4) this.infos.delete(old);
    return info;
  }

  /** Loads a build into PoB (skipped when it's the one already loaded). */
  async load(xml: string): Promise<LoadInfo> {
    return this.job(() => this.hold(xml));
  }

  /** A call about a build: loaded first when it isn't, with no other build's call in between. */
  private with<T>(xml: string, op: string, args: unknown): Promise<T> {
    return this.job(async () => {
      await this.hold(xml);
      return this.ask<T>(op, args);
    });
  }

  async compare<T>(xml: string, request: { slot?: string; item?: string; skills: SkillPick[] }): Promise<T> {
    return this.with<T>(xml, 'compare', request);
  }

  /** Passive tree edits worked out by PoB (see bridge.lua's passives). */
  async passives(xml: string, request: PassivesRequest): Promise<PassivesAnswer> {
    return this.with<PassivesAnswer>(xml, 'passives', request);
  }

  /** Keeps a build's numbers in PoB, within a job, for versus. */
  private async snap(xml: string, skills: SkillPick[]): Promise<string> {
    const key = buildKey(xml);
    const have = this.snapshots.get(key);
    const missing = skills.filter((s) => !have?.has(pickKey(s)));
    if (have && !missing.length) return key;
    await this.hold(xml);
    await this.ask('snapshot', { key, skills: missing });
    const known = have ?? new Set<string>();
    for (const s of missing) known.add(pickKey(s));
    if (!have) this.snapshots.set(key, known);
    // PoB keeps as many, the oldest going first (SNAPSHOTS_MAX in bridge.lua).
    for (const old of this.snapshots.keys()) if (this.snapshots.size > 3) this.snapshots.delete(old);
    return key;
  }

  /** Keeps the numbers of a build that's about to be changed, while PoB has it loaded. */
  async snapshot(xml: string, skills: SkillPick[]): Promise<void> {
    await this.job(() => this.snap(xml, skills));
  }

  /** The sheet of a changed build against the build it was (bridge.lua's versus). */
  async versus<T>(before: string, after: string, pairs: SkillPair[]): Promise<T> {
    return this.job(async () => {
      const key = await this.snap(
        before,
        pairs.flatMap((p) => (p.before ? [p.before] : [])),
      );
      await this.hold(after);
      return this.ask<T>('versus', { key, pairs });
    });
  }

  /** Every gem that can be picked (gems.lua's gemData). */
  async gemData(): Promise<{ gems: PobGemData[] }> {
    return this.call('gemData', {});
  }

  /** One change to the build's gems, made by PoB: its <Skills> section after it, for the build's XML. */
  async gemEdit(xml: string, edit: GemEdit): Promise<{ skills: string; main: number }> {
    return this.job(async () => {
      await this.hold(xml);
      // PoB's copy of the build has the change in it from here on, so it's loaded again before the next call.
      this.loadedKey = undefined;
      return this.ask<{ skills: string; main: number }>('gemEdit', { edit });
    });
  }

  async gemFits(xml: string, place: { group?: number; kind: 'support' | 'skill' }): Promise<GemFits> {
    return this.with<GemFits>(xml, 'gemFits', place);
  }

  async gemRank(xml: string, request: GemTry): Promise<GemRank> {
    return this.with<GemRank>(xml, 'gemRank', request);
  }

  /** What of poe.ninja's usage lists can be tried on the build, and what numbers can be measured on (players.lua). */
  async playersPlan(xml: string, request: { uniques?: string[]; supports?: string[]; anoints?: string[]; group: number; skill?: number; target?: PlayersTarget }): Promise<PlayersPlan> {
    return this.with<PlayersPlan>(xml, 'playersPlan', request);
  }

  /** One unique, support gem or anointment tried where it does best. */
  async playersTry(xml: string, request: { target: PlayersTarget; kind: 'unique' | 'support' | 'anoint'; name: string; everywhere?: boolean }): Promise<PlayersTry> {
    return this.with<PlayersTry>(xml, 'playersTry', request);
  }

  /** The gear slots there are best stats for. */
  async playersSlots(xml: string, target: PlayersTarget): Promise<{ slots: { slot: string; name?: string; type?: string; base?: string; rarity?: string; unique?: boolean }[] }> {
    return this.with(xml, 'playersSlots', { target });
  }

  /** What a slot's item gives, and the best modifiers it could have. */
  async playersSlot(xml: string, target: PlayersTarget, slot: string): Promise<SlotAnswer> {
    return this.with<SlotAnswer>(xml, 'playersSlot', { target, slot });
  }

  async gemTip(xml: string, gem: { id: string; level?: number } | { group: number; gem: number }): Promise<{ lines: GemTipLine[] }> {
    return this.with(xml, 'gemTip', gem);
  }

  /** What the jewel maker offers: jewel bases, modifiers and unique jewels as PoB has them (bridge.lua's jewelData). */
  async jewelData(): Promise<unknown> {
    return this.call<unknown>('jewelData', {});
  }

  /** A jewel's lines as PoB reads them, with whether it understands each (bridge.lua's jewelCheck). */
  async jewelCheck(text: string): Promise<JewelCheck> {
    return this.call<JewelCheck>('jewelCheck', { text });
  }

  /** What the item maker offers: bases, modifiers, runes, uniques as PoB has them (item-maker.lua's itemData). */
  async itemData(): Promise<unknown> {
    return this.call<unknown>('itemData', {});
  }

  /** An item as PoB reads it, with its full text and numbers (item-maker.lua's itemCheck). */
  async itemCheck(text: string): Promise<unknown> {
    return this.call<unknown>('itemCheck', { text });
  }

  /** For each line, whether PoB understands it (item-maker.lua's itemKnown). */
  async itemKnown(lines: string[]): Promise<{ known: boolean[] }> {
    return this.call<{ known: boolean[] }>('itemKnown', { lines });
  }

  stop(): Promise<void> {
    return this.halt();
  }
}
