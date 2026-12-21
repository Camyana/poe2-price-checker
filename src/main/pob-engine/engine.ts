import { utilityProcess, type UtilityProcess } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { EnginePassives, TreePoints } from '../../core/pob/tree';
import type { JewelCheck } from '../../shared/trade-market-ipc';
import { log } from '../logger';

/**
 * Path of Building's own calculations, from the PoB (PoE2) the user has
 * installed: its LuaJIT and code run in a utility process (host.ts) with
 * bridge.lua on top, so DPS and defences match PoB's sheet exactly.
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
  state: 'missing' | 'idle' | 'starting' | 'ready' | 'failed';
  install?: PobInstall;
  message?: string;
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

export interface EngineOptions {
  /** The bundled host script (dist/main/pob-host.js). */
  hostScript: string;
  /** Where bridge.lua and simplegraphic.lua are (dist/pob). */
  appDir: string;
  /** A scratch folder PoB may treat as its user folder. */
  userDir: string;
  /** Finds PoB; the default looks in the usual install folders. */
  find?: () => PobInstall | undefined;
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

/** PoB's version from its manifest.xml. */
export function manifestVersion(xml: string): string | undefined {
  return /<Version\b[^>]*\bnumber="([^"]+)"/.exec(xml)?.[1];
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
  private loadedInfo?: LoadInfo;
  private install?: PobInstall | null;

  constructor(private readonly options: EngineOptions) {}

  /** Where PoB is, looked up once (call refresh() to look again). */
  private where(): PobInstall | undefined {
    if (this.install === undefined) {
      this.install = (this.options.find ?? (() => findPob()))() ?? null;
      if (this.install) log.info(`Path of Building found: ${this.install.dir} (${this.install.version ?? 'version unknown'})`);
    }
    return this.install ?? undefined;
  }

  /** Looks for PoB again (after the user installed or moved it). */
  refresh(): void {
    if (this.ready || this.starting) return;
    this.install = undefined;
    this.failure = undefined;
  }

  status(): EngineStatus {
    const install = this.where();
    if (!install) return { state: 'missing' };
    if (this.failure) return { state: 'failed', install, message: this.failure };
    if (this.ready) return { state: 'ready', install };
    if (this.starting) return { state: 'starting', install };
    return { state: 'idle', install };
  }

  /** Starts PoB if it isn't running. */
  private start(): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (this.starting) return this.starting;
    const install = this.where();
    if (!install) return Promise.reject(new PobEngineError('Path of Building (PoE2) is not installed.'));
    this.failure = undefined;
    this.starting = new Promise<void>((resolve, reject) => {
      const proc = utilityProcess.fork(this.options.hostScript, [], { serviceName: PROCESS_NAME, stdio: 'ignore' });
      this.proc = proc;
      const timer = setTimeout(() => {
        fail(new PobEngineError("Path of Building took too long to start."));
        proc.kill();
      }, this.options.startTimeoutMs ?? 90_000);
      const fail = (err: Error) => {
        clearTimeout(timer);
        this.failure = err.message;
        this.starting = undefined;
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
              clearTimeout(timer);
              this.ready = true;
              this.starting = undefined;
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
        const wasReady = this.ready;
        this.ready = false;
        this.proc = undefined;
        this.loadedKey = undefined;
        this.loadedInfo = undefined;
        for (const [id, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new PobEngineError(`Path of Building stopped (code ${code}).`));
          this.pending.delete(id);
        }
        if (this.starting) fail(new PobEngineError(`Path of Building stopped while starting (code ${code}).`));
        else if (wasReady && code !== 0) log.warn(`Path of Building engine stopped (code ${code}); it starts again when needed.`);
      });
    });
    return this.starting;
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

  /** One call at a time, in order. */
  private call<T>(op: string, args: unknown, timeoutMs = this.options.callTimeoutMs ?? 60_000): Promise<T> {
    const run = async () => {
      await this.start();
      return (await this.send({ op, args }, timeoutMs)) as T;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Loads a build into PoB (skipped when it's the one already loaded). */
  async load(xml: string): Promise<LoadInfo> {
    const key = createHash('sha1').update(xml).digest('hex');
    if (this.loadedKey === key && this.loadedInfo) return this.loadedInfo;
    const info = await this.call<LoadInfo>('load', { xml, name: 'Build' }, 120_000);
    this.loadedKey = key;
    this.loadedInfo = info;
    return info;
  }

  async compare<T>(xml: string, request: { slot?: string; item?: string; skills: SkillPick[] }): Promise<T> {
    await this.load(xml);
    return this.call<T>('compare', request);
  }

  /** Passive tree edits worked out by PoB (see bridge.lua's passives). */
  async passives(xml: string, request: PassivesRequest): Promise<PassivesAnswer> {
    await this.load(xml);
    return this.call<PassivesAnswer>('passives', request);
  }

  /** What the jewel maker offers: jewel bases, modifiers and unique jewels as PoB has them (bridge.lua's jewelData). */
  async jewelData(): Promise<unknown> {
    return this.call<unknown>('jewelData', {});
  }

  /** A jewel's lines as PoB reads them, with whether it understands each (bridge.lua's jewelCheck). */
  async jewelCheck(text: string): Promise<JewelCheck> {
    return this.call<JewelCheck>('jewelCheck', { text });
  }

  stop(): void {
    this.proc?.kill();
  }
}
