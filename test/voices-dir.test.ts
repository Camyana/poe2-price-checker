import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRepoRoot, isInstalledBuild, resolveVoicesDir, type RunInfo } from '../src/main/voices-dir';

// A PC like the one the app is built on: the repo and the voice-packs project side by side.
const dev = resolve('/Dev');
const repo = join(dev, 'poe2-price-checker');
const packs = join(dev, 'voice-packs', 'packs');
const renamedResources = join(repo, 'node_modules', '.poe2pc-electron', '45.7.0-dde92280', 'resources');
const install = resolve('/Users/me/AppData/Local/Programs/PoE2 Price Checker');

/** A run from source under the renamed exe (the Start menu shortcut), with `files` existing. */
function fromSource(over: Partial<RunInfo> = {}, files: string[] = [packs]): RunInfo {
  return {
    isPackaged: true,
    appPath: repo,
    resourcesPath: renamedResources,
    moduleDir: join(repo, 'dist', 'main'),
    env: {},
    exists: (p) => files.includes(resolve(p)),
    isRepoRoot: (d) => resolve(d) === repo,
    ...over,
  };
}

describe('installed build or run from source', () => {
  it('an installed build runs from app.asar inside its resources folder', () => {
    const resources = join(install, 'resources');
    expect(isInstalledBuild({ isPackaged: true, appPath: join(resources, 'app.asar'), resourcesPath: resources })).toBe(true);
  });

  it('the renamed dev exe says it is packaged, but the app is not in its resources folder', () => {
    expect(isInstalledBuild({ isPackaged: true, appPath: repo, resourcesPath: renamedResources })).toBe(false);
  });

  it('plain electron.exe is never an installed build', () => {
    expect(isInstalledBuild({ isPackaged: false, appPath: repo, resourcesPath: join(repo, 'node_modules', 'electron', 'dist', 'resources') })).toBe(false);
  });

  it('finds the repo root going up from a scripts or dist folder', () => {
    const isRoot = (d: string) => resolve(d) === repo;
    expect(findRepoRoot([join(repo, 'scripts')], isRoot)).toBe(repo);
    expect(findRepoRoot([join(repo, 'dist', 'main')], isRoot)).toBe(repo);
    expect(findRepoRoot([resolve('/elsewhere'), join(repo, 'dist', 'main')], isRoot)).toBe(repo);
    expect(findRepoRoot([resolve('/elsewhere')], isRoot)).toBeUndefined();
  });
});

describe('voice packs folder', () => {
  it('POE2PC_VOICES_DIR wins, even over an installed build', () => {
    const dir = resolve('/my/packs');
    expect(resolveVoicesDir(fromSource({ env: { POE2PC_VOICES_DIR: dir } })).dir).toBe(dir);
    const resources = join(install, 'resources');
    expect(resolveVoicesDir(fromSource({ appPath: join(resources, 'app.asar'), resourcesPath: resources, env: { POE2PC_VOICES_DIR: dir } })).dir).toBe(dir);
  });

  it('e2e tests get no packs unless they set one', () => {
    expect(resolveVoicesDir(fromSource({ env: { POE2PC_E2E: '1' } })).dir).toBe('');
    expect(resolveVoicesDir(fromSource({ env: { POE2PC_E2E: '1', POE2PC_VOICES_DIR: '' } })).dir).toBe('');
  });

  it('an installed build uses resources\\voices', () => {
    const resources = join(install, 'resources');
    expect(resolveVoicesDir(fromSource({ appPath: join(resources, 'app.asar'), resourcesPath: resources })).dir).toBe(join(resources, 'voices'));
  });

  it('the Start menu shortcut (renamed exe, repo as app path) uses voice-packs beside the repo', () => {
    expect(resolveVoicesDir(fromSource())).toEqual({ dir: packs, why: 'from source: voice-packs beside the repo' });
  });

  it('plain electron from the repo root does the same', () => {
    expect(resolveVoicesDir(fromSource({ isPackaged: false, resourcesPath: join(repo, 'node_modules', 'electron', 'dist', 'resources') })).dir).toBe(packs);
  });

  it('started with a scripts or dist folder as the app path, it still finds the repo', () => {
    expect(resolveVoicesDir(fromSource({ appPath: join(repo, 'scripts') })).dir).toBe(packs);
    expect(resolveVoicesDir(fromSource({ appPath: join(repo, 'dist') })).dir).toBe(packs);
    // From the bundle's own folder when the app path tells nothing.
    expect(resolveVoicesDir(fromSource({ appPath: resolve('/Temp/somewhere') })).dir).toBe(packs);
  });

  it('without voice-packs beside it, the repo\'s build\\voices; with neither, the sibling path', () => {
    const built = join(repo, 'build', 'voices');
    expect(resolveVoicesDir(fromSource({}, [built])).dir).toBe(built);
    expect(resolveVoicesDir(fromSource({}, [])).dir).toBe(packs);
  });
});
