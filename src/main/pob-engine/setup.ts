/**
 * The app's Path of Building engine with its copies of PoB: the one it
 * ships, and newer ones fetched while the engine is in use (copies.ts).
 */
import { app, net } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { findRepoRoot, isInstalledBuild } from '../voices-dir';
import { log } from '../logger';
import { checkPob } from './check';
import { PobCopies } from './copies';
import { PobEngine, type EngineOptions, type PobInstall } from './engine';

/** After PoB starts: out of the way of the build being read. */
const FIRST_LOOK_MS = 20_000;
/** copies.ts asks GitHub every few hours at most. */
const LOOK_EVERY_MS = 60 * 60 * 1000;

/** The copy that comes with the app: the installer's resources/pob, or build/pob (npm run pob) from source. */
export function shippedPobDir(): string | undefined {
  if (isInstalledBuild({ isPackaged: app.isPackaged, appPath: app.getAppPath(), resourcesPath: process.resourcesPath })) return join(process.resourcesPath, 'pob');
  const repo = findRepoRoot([app.getAppPath(), __dirname], (dir) => existsSync(join(dir, 'src', 'pob-engine', 'bridge.lua')));
  return repo ? join(repo, 'build', 'pob') : undefined;
}

function engineOptions(): EngineOptions {
  // Tests only: a stock LuaJIT, where lua-utf8 was built, and where a PoB checkout keeps its Lua modules.
  const { POE2PC_POB_LUA: lib, POE2PC_POB_CPATH: cpath } = process.env;
  return {
    hostScript: join(__dirname, 'pob-host.js'),
    // LuaJIT reads bridge.lua itself, and it can't read inside app.asar (electron-builder unpacks dist/pob).
    appDir: join(__dirname, '../pob').replace('app.asar', 'app.asar.unpacked'),
    userDir: join(app.getPath('userData'), 'pob-engine'),
    ...(lib ? { lua: { lib, ...(cpath ? { cpath } : {}), luaPath: '../runtime/lua/?.lua;../runtime/lua/?/init.lua' } } : {}),
  };
}

/** Runs one copy on its own, beside the engine in use, and asks it what the pages ask. */
async function tryOut(install: PobInstall): Promise<{ before: number; after: number }> {
  const options = engineOptions();
  const engine = new PobEngine({ ...options, userDir: `${options.userDir}-check`, find: () => install });
  try {
    return await checkPob(engine);
  } finally {
    await engine.stop();
  }
}

export function createPobEngine(): PobEngine {
  const { POE2PC_POB_SOURCE: source, POE2PC_POB_SHIPPED: shippedEnv, POE2PC_POB_LUA: lua } = process.env;
  const shipped = shippedEnv ?? shippedPobDir();
  const copies = new PobCopies({
    ...(shipped ? { shipped } : {}),
    dir: join(app.getPath('userData'), 'pob'),
    appVersion: app.getVersion(),
    get: async (url) => {
      const res = await net.fetch(url);
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },
    check: tryOut,
    needLib: process.platform === 'win32' && !lua,
    ...(source ? { source } : {}),
  });
  let looking = false;
  const look = () =>
    copies
      .update()
      .then((newer) => (newer ? engine.adopt() : false))
      .catch((err: unknown) => log.warn("Path of Building: couldn't look for a newer version", err));
  const engine: PobEngine = new PobEngine({
    ...engineOptions(),
    find: () => copies.find(),
    download: (onProgress) => copies.download(onProgress),
    onBroken: (install) => copies.reject(install),
    onRetry: () => copies.forgive(),
    onStarted: () => {
      if (looking) return;
      looking = true;
      setTimeout(look, source ? 0 : FIRST_LOOK_MS).unref();
      setInterval(look, LOOK_EVERY_MS).unref();
    },
  });
  return engine;
}

/** --check-pob: tries out the copy the app ships and says how it went (scripts/check-pob.mjs). */
export async function checkShippedPob(): Promise<{ ok: boolean; dir?: string; version?: string; before?: number; after?: number; error?: string }> {
  const dir = shippedPobDir();
  const install = new PobCopies({ ...(dir ? { shipped: dir } : {}), dir: join(app.getPath('userData'), 'pob-none'), appVersion: app.getVersion(), get: () => Promise.reject(new Error('offline')), check: tryOut, installed: () => undefined }).find();
  if (!install) return { ok: false, ...(dir ? { dir } : {}), error: 'The app has no copy of Path of Building.' };
  try {
    return { ok: true, ...install, ...(await tryOut(install)) };
  } catch (err) {
    return { ok: false, ...install, error: err instanceof Error ? err.message : String(err) };
  }
}
