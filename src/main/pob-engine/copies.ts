/**
 * Which copy of Path of Building the engine runs, so nobody has to install it:
 *
 * - the copy the installer ships (resources/pob; build/pob when run from source);
 * - a newer one downloaded since, in the settings folder (pob/<version>): PoB
 *   updates after every game patch, sooner than this app does. A new version
 *   is tried out on its own first (check.ts) and only then used;
 * - failing those, the PoB (PoE2) installed on this PC, else a fresh download.
 *
 * POE2PC_POB_DIR names a folder to use instead of all of them.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { compareVersions, manifestVersion, POB_SOURCE } from '../../core/pob/pob-files';
import { log } from '../logger';
import { findPob, isPobFolder, type PobInstall } from './engine';
import { copyPob } from './pob-fetch';

export interface PobCopiesOptions {
  /** The copy shipped with the app. */
  shipped?: string;
  /** Where downloaded copies go. */
  dir: string;
  /** This app's version: one that failed its check is tried again by the next version of the app. */
  appVersion: string;
  get: (url: string) => Promise<Buffer>;
  /** Tries a copy out; rejects when the app can't use it. */
  check: (install: PobInstall) => Promise<unknown>;
  source?: string;
  installed?: () => PobInstall | undefined;
  env?: NodeJS.ProcessEnv;
  /** Tests only: whether a folder needs PoB's lua51.dll to count. */
  needLib?: boolean;
  now?: () => number;
}

/** copies.json in the downloads folder. */
interface CopiesState {
  /** The downloaded version that passed its check. */
  version?: string;
  checkedAt?: number;
  /** A version this app couldn't use. */
  failed?: { version: string; app: string };
}

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const VERSION_FOLDER = /^\d+(\.\d+)*(\.part)?$/;

/** Renames a folder just written: a virus scanner can hold its files for a moment. */
async function moveFolder(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (err) {
      if (attempt >= 5) throw err;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

export class PobCopies {
  private state: CopiesState;
  private readonly rejected = new Set<string>();
  private working?: Promise<boolean>;

  constructor(private readonly options: PobCopiesOptions) {
    this.state = this.readState();
    this.tidy();
  }

  private get env(): NodeJS.ProcessEnv {
    return this.options.env ?? process.env;
  }

  /** The copy to run: the newer of the shipped and the downloaded one, else the installed PoB. */
  find(): PobInstall | undefined {
    if (this.env.POE2PC_POB_DIR) return findPob(this.env);
    const own = [this.shipped(), this.downloaded()].filter((c) => c !== undefined);
    own.sort((a, b) => compareVersions(b.version, a.version));
    const usable = own.find((c) => !this.rejected.has(c.dir));
    if (usable) return usable;
    const installed = (this.options.installed ?? (() => findPob(this.env)))();
    return installed && !this.rejected.has(installed.dir) ? installed : undefined;
  }

  /** A copy that didn't start: find() gives the next one until the app restarts. */
  reject(install: PobInstall): void {
    this.rejected.add(install.dir);
  }

  /** Puts every copy back in the running (Try again). */
  forgive(): void {
    this.rejected.clear();
  }

  /** Downloads PoB when there is no copy at all. */
  async download(onProgress: (percent: number) => void): Promise<PobInstall> {
    const manifest = await this.manifest();
    const install = await this.fetchCopy(manifest, onProgress);
    this.rejected.delete(install.dir);
    this.save({ version: install.version, checkedAt: this.now() });
    return install;
  }

  /**
   * Looks for a newer PoB (every few hours at most), downloads what changed
   * and tries it out. True when find() gives a new copy now.
   */
  update(): Promise<boolean> {
    this.working ??= this.lookForNewer().finally(() => (this.working = undefined));
    return this.working;
  }

  private async lookForNewer(): Promise<boolean> {
    if (this.env.POE2PC_POB_DIR || this.env.POE2PC_NO_UPDATES === '1') return false;
    if (this.now() - (this.state.checkedAt ?? 0) < CHECK_EVERY_MS) return false;
    const manifest = await this.manifest();
    this.save({ checkedAt: this.now() });
    const version = manifestVersion(manifest);
    const current = this.find();
    if (!version || compareVersions(version, current?.version) <= 0) return false;
    const failed = this.state.failed;
    if (failed?.version === version && failed.app === this.options.appVersion) return false;
    log.info(`Path of Building ${version} is out (the app runs ${current?.version ?? 'none'}); downloading it`);
    const install = await this.fetchCopy(manifest);
    try {
      await this.options.check(install);
    } catch (err) {
      log.warn(`Path of Building ${version} doesn't work with this version of the app; staying on ${current?.version}`, err);
      this.save({ failed: { version, app: this.options.appVersion } });
      await rm(install.dir, { recursive: true, force: true }).catch(() => undefined);
      return false;
    }
    log.info(`Path of Building ${version} is ready`);
    this.save({ version });
    return true;
  }

  private async manifest(): Promise<string> {
    return (await this.options.get(`${this.options.source ?? POB_SOURCE}/manifest.xml`)).toString('utf8');
  }

  /** Downloads into <version>.part, kept when it fails so the next try goes on from there. */
  private async fetchCopy(manifest: string, onProgress?: (percent: number) => void): Promise<PobInstall> {
    const version = manifestVersion(manifest);
    if (!version || !VERSION_FOLDER.test(version)) throw new Error("Path of Building's file list has no version.");
    const dir = join(this.options.dir, version);
    const part = `${dir}.part`;
    await mkdir(part, { recursive: true });
    const reuse = [this.shipped()?.dir, this.downloaded()?.dir].filter((d) => d !== undefined);
    const { files, fetched } = await copyPob({
      manifest,
      target: part,
      reuse,
      get: this.options.get,
      ...(this.options.source ? { source: this.options.source } : {}),
      ...(onProgress ? { onProgress: (done, total) => onProgress(Math.floor((done / total) * 100)) } : {}),
    });
    await rm(dir, { recursive: true, force: true });
    await moveFolder(part, dir);
    log.info(`Path of Building ${version}: ${fetched} of ${files} files downloaded`);
    return { dir, version };
  }

  private shipped(): PobInstall | undefined {
    return this.options.shipped ? this.copyAt(this.options.shipped) : undefined;
  }

  private downloaded(): PobInstall | undefined {
    return this.state.version ? this.copyAt(join(this.options.dir, this.state.version)) : undefined;
  }

  /** A complete copy (manifest.xml is written last). */
  private copyAt(dir: string): PobInstall | undefined {
    if (!isPobFolder(dir, this.options.needLib)) return undefined;
    try {
      const version = manifestVersion(readFileSync(join(dir, 'manifest.xml'), 'utf8'));
      return version ? { dir, version } : undefined;
    } catch {
      return undefined;
    }
  }

  /** At start: removes downloads the app no longer uses (an older one, or one a newer app now ships). */
  private tidy(): void {
    if (!existsSync(this.options.dir)) return;
    const shipped = this.shipped();
    if (this.state.version && shipped && compareVersions(shipped.version, this.state.version) >= 0) this.save({ version: undefined });
    try {
      for (const name of readdirSync(this.options.dir)) {
        if (!VERSION_FOLDER.test(name) || name === this.state.version) continue;
        // A download that was cut off is only worth keeping while it's newer.
        if (name.endsWith('.part') && compareVersions(name, shipped?.version) > 0 && compareVersions(name, this.state.version) > 0) continue;
        rmSync(join(this.options.dir, name), { recursive: true, force: true });
      }
    } catch (err) {
      log.warn("Path of Building: couldn't tidy its downloads", err);
    }
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private readState(): CopiesState {
    try {
      const raw = JSON.parse(readFileSync(join(this.options.dir, 'copies.json'), 'utf8')) as CopiesState;
      const out: CopiesState = {};
      if (typeof raw.version === 'string' && VERSION_FOLDER.test(raw.version)) out.version = raw.version;
      if (typeof raw.checkedAt === 'number') out.checkedAt = raw.checkedAt;
      if (typeof raw.failed?.version === 'string' && typeof raw.failed.app === 'string') out.failed = raw.failed;
      return out;
    } catch {
      return {};
    }
  }

  private save(change: Partial<CopiesState>): void {
    this.state = { ...this.state, ...change };
    try {
      mkdirSync(this.options.dir, { recursive: true });
      writeFileSync(join(this.options.dir, 'copies.json'), JSON.stringify(this.state, null, 2));
    } catch (err) {
      log.warn("Path of Building: couldn't save which copy is used", err);
    }
  }
}
