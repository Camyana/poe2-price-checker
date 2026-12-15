import { app } from 'electron';
import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extractAlertSounds } from '../core/filter/fmod-bank';
import type { AlertSoundsResult } from '../shared/filter-designer-ipc';
import { log } from './logger';

/**
 * The game's 16 item filter alert sounds, read from the player's own PoE2
 * install (FMOD/Desktop/Four_ItemFilter.bank) and cached as .ogg files in
 * the app's data folder. Nothing from the game ships with this app.
 */
const BANK = join('FMOD', 'Desktop', 'Four_ItemFilter.bank');

interface CacheMeta {
  bank: string;
  size: number;
  mtimeMs: number;
  ids: string[];
}

const dataDir = () => join(app.getPath('userData'), 'filter-designer');
const cacheDir = () => join(dataDir(), 'alert-sounds');
const settingsFile = () => join(dataDir(), 'settings.json');

export async function loadAlertSounds(): Promise<AlertSoundsResult> {
  const folder = await findGameFolder();
  if (!folder) {
    return { source: 'none', reason: 'Path of Exile 2 was not found. Use "Find PoE2…" to point at its install folder.' };
  }
  const bank = join(folder, BANK);
  try {
    const info = await stat(bank);
    const cached = await readCache(bank, info.size, info.mtimeMs);
    if (cached) return { source: 'game', gameFolder: folder, sounds: cached };

    const sounds = extractAlertSounds(new Uint8Array(await readFile(bank)));
    if (!sounds.size) return { source: 'none', reason: 'The game sound bank has no alert sounds in it.' };
    await mkdir(cacheDir(), { recursive: true });
    for (const [id, ogg] of sounds) await writeFile(join(cacheDir(), `alert-${id}.ogg`), ogg);
    const meta: CacheMeta = { bank, size: info.size, mtimeMs: info.mtimeMs, ids: [...sounds.keys()] };
    await writeFile(join(cacheDir(), 'cache.json'), JSON.stringify(meta, null, 2));
    log.info(`Extracted ${sounds.size} alert sounds from ${bank}`);
    return { source: 'game', gameFolder: folder, sounds: Object.fromEntries(sounds) };
  } catch (err) {
    log.warn('Could not read the game alert sounds', err);
    return { source: 'none', reason: `Could not read the game's sounds: ${(err as Error).message}` };
  }
}

/** Remembers a folder the user picked, if it really is a PoE2 install. */
export async function rememberGameFolder(folder: string): Promise<boolean> {
  if (!isGameFolder(folder)) return false;
  await mkdir(dataDir(), { recursive: true });
  await writeFile(settingsFile(), JSON.stringify({ gameFolder: folder }, null, 2));
  return true;
}

async function readCache(bank: string, size: number, mtimeMs: number): Promise<Record<string, Uint8Array> | null> {
  try {
    const meta = JSON.parse(await readFile(join(cacheDir(), 'cache.json'), 'utf8')) as CacheMeta;
    if (meta.bank !== bank || meta.size !== size || meta.mtimeMs !== mtimeMs) return null;
    const out: Record<string, Uint8Array> = {};
    for (const id of meta.ids) out[id] = new Uint8Array(await readFile(join(cacheDir(), `alert-${id}.ogg`)));
    return out;
  } catch {
    return null;
  }
}

function isGameFolder(folder: string): boolean {
  return existsSync(join(folder, BANK));
}

/**
 * Where PoE2 is installed: POE2PC_GAME_DIR (tests), a folder picked before,
 * any Steam library, then the standalone client's default folders.
 */
export async function findGameFolder(): Promise<string | undefined> {
  if (process.env.POE2PC_GAME_DIR !== undefined) {
    return isGameFolder(process.env.POE2PC_GAME_DIR) ? process.env.POE2PC_GAME_DIR : undefined;
  }
  const candidates: string[] = [];
  try {
    const saved = JSON.parse(await readFile(settingsFile(), 'utf8')) as { gameFolder?: string };
    if (saved.gameFolder) candidates.push(saved.gameFolder);
  } catch {
    // Nothing saved yet.
  }
  const programFiles = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter((p): p is string => !!p);
  for (const pf of programFiles) {
    for (const library of await steamLibraries(join(pf, 'Steam'))) {
      candidates.push(join(library, 'steamapps', 'common', 'Path of Exile 2'));
    }
    candidates.push(join(pf, 'Grinding Gear Games', 'Path of Exile 2'));
  }
  return candidates.find(isGameFolder);
}

/** Steam library folders listed in steamapps/libraryfolders.vdf. */
async function steamLibraries(steamRoot: string): Promise<string[]> {
  const libraries = [steamRoot];
  try {
    const vdf = await readFile(join(steamRoot, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libraries.push(m[1]!.replace(/\\\\/g, '\\'));
  } catch {
    // No Steam here.
  }
  return libraries;
}
