// Where the voice packs are, and whether this is an installed build. Pure (no
// electron import) so it can be unit tested; filter-designer.ts and
// updater.ts pass in what Electron reports.
//
// Electron's app.isPackaged is not enough on its own: it only checks that the
// exe is not called electron.exe. The Start menu shortcut and npm start run a
// renamed copy of Electron ("PoE2 Price Checker.exe", scripts/electron-dev.mjs),
// so a copy run from source also says it is packaged, and its resources
// folder (node_modules\.poe2pc-electron\...\resources) has no voices
// (Dec 16 2026, Electron 45.7.0).
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** What Electron and the environment say about this run. */
export interface RunInfo {
  /** app.isPackaged: true for an installed build, and for the renamed dev exe. */
  isPackaged: boolean;
  /** app.getAppPath(): resources\app.asar when installed, else the folder Electron was started with. */
  appPath: string;
  /** process.resourcesPath. */
  resourcesPath: string;
  /** This bundle's own folder (dist\main when run from source). */
  moduleDir: string;
  env: Record<string, string | undefined>;
  exists(path: string): boolean;
  /** Whether `dir` holds this app's package.json (the repo root, when run from source). */
  isRepoRoot(dir: string): boolean;
}

/** The npm package name in package.json, which marks the repo root. */
export const PACKAGE_NAME = 'poe2-price-checker';

/** True for an installed build: the app itself sits inside the resources folder (app.asar). */
export function isInstalledBuild(run: Pick<RunInfo, 'isPackaged' | 'appPath' | 'resourcesPath'>): boolean {
  if (!run.isPackaged) return false;
  const rel = relative(resolve(run.resourcesPath), resolve(run.appPath));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/** The first folder, going up from each start, that is the repo root. */
export function findRepoRoot(starts: string[], isRepoRoot: (dir: string) => boolean): string | undefined {
  for (const start of starts) {
    let dir = resolve(start);
    for (;;) {
      if (isRepoRoot(dir)) return dir;
      const up = dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return undefined;
}

/** A voices folder, and how it was picked (for the log). */
export interface VoicesDir {
  dir: string;
  why: string;
}

/**
 * The voice packs folder:
 * - POE2PC_VOICES_DIR, when set;
 * - none in e2e tests without it;
 * - an installed build's resources\voices;
 * - run from source: ..\voice-packs\packs beside the repo, else the repo's
 *   build\voices (what `npm run voices` gathered), else that sibling path anyway.
 */
export function resolveVoicesDir(run: RunInfo): VoicesDir {
  const fromEnv = run.env.POE2PC_VOICES_DIR;
  if (fromEnv) return { dir: fromEnv, why: 'POE2PC_VOICES_DIR' };
  if (run.env.POE2PC_E2E) return { dir: '', why: 'e2e test without POE2PC_VOICES_DIR' };
  if (isInstalledBuild(run)) return { dir: join(run.resourcesPath, 'voices'), why: 'installed build' };
  const repo = findRepoRoot([run.appPath, run.moduleDir], run.isRepoRoot);
  if (repo) {
    const sibling = resolve(repo, '..', 'voice-packs', 'packs');
    if (run.exists(sibling)) return { dir: sibling, why: 'from source: voice-packs beside the repo' };
    const built = join(repo, 'build', 'voices');
    if (run.exists(built)) return { dir: built, why: 'from source: the repo\'s build\\voices' };
    return { dir: sibling, why: 'from source: voice-packs beside the repo (missing)' };
  }
  return { dir: resolve(run.appPath, '..', 'voice-packs', 'packs'), why: 'no repo found: beside the app folder' };
}
