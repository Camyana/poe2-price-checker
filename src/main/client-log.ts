/**
 * Finds the game's logs\Client.txt for the campaign guide: the configured
 * path (guide.clientLog, or POE2PC_CLIENT_LOG in tests), else the usual
 * standalone and Steam install folders, including every Steam library.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const GAME_FOLDERS = [
  ['Program Files (x86)', 'Grinding Gear Games', 'Path of Exile 2'],
  ['Program Files', 'Grinding Gear Games', 'Path of Exile 2'],
  ['Grinding Gear Games', 'Path of Exile 2'],
  ['Games', 'Path of Exile 2'],
  ['Games', 'Grinding Gear Games', 'Path of Exile 2'],
  ['Program Files (x86)', 'Steam', 'steamapps', 'common', 'Path of Exile 2'],
  ['Program Files', 'Steam', 'steamapps', 'common', 'Path of Exile 2'],
  ['SteamLibrary', 'steamapps', 'common', 'Path of Exile 2'],
  ['Steam', 'steamapps', 'common', 'Path of Exile 2'],
  ['Games', 'Steam', 'steamapps', 'common', 'Path of Exile 2'],
  ['Games', 'SteamLibrary', 'steamapps', 'common', 'Path of Exile 2'],
];

/** Steam library folders listed in Steam's libraryfolders.vdf. */
export function steamLibraries(vdfText: string): string[] {
  return [...vdfText.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1]!.replace(/\\\\/g, '\\'));
}

/**
 * Every place Client.txt might be on this PC, most likely first. The game
 * writes it to <install folder>\logs\Client.txt.
 */
export function candidateLogPaths(): string[] {
  const out: string[] = [];
  const drives = 'CDEFGH'.split('').map((d) => `${d}:\\`);
  for (const drive of drives) for (const parts of GAME_FOLDERS) out.push(join(drive, ...parts, 'logs', 'Client.txt'));
  for (const vdf of [
    'C:\\Program Files (x86)\\Steam\\steamapps\\libraryfolders.vdf',
    'C:\\Program Files\\Steam\\steamapps\\libraryfolders.vdf',
  ]) {
    try {
      for (const lib of steamLibraries(readFileSync(vdf, 'utf8'))) {
        out.push(join(lib, 'steamapps', 'common', 'Path of Exile 2', 'logs', 'Client.txt'));
      }
    } catch {
      // No Steam here.
    }
  }
  return [...new Set(out)];
}

/**
 * The Client.txt to follow: the configured one, else the most recently
 * written of the usual locations. Null when none exists.
 */
export function findClientLog(configured: string): string | null {
  const override = process.env.POE2PC_CLIENT_LOG || configured;
  if (override) return override;
  let best: { path: string; mtime: number } | null = null;
  for (const path of candidateLogPaths()) {
    if (!existsSync(path)) continue;
    const mtime = statSync(path).mtimeMs;
    if (!best || mtime > best.mtime) best = { path, mtime };
  }
  return best?.path ?? null;
}
