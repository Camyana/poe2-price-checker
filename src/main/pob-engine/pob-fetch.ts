/**
 * Puts a copy of the Path of Building (PoE2) files the app needs
 * (core/pob/pob-files.ts) into a folder: files a copy at hand already has are
 * reused, the rest come from PoB's GitHub, and every one is checked against
 * PoB's manifest. No Electron here: scripts/pob.mjs uses it too, for the copy
 * the installer ships.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { localManifest, manifestVersion, neededFiles, POB_SOURCE, type PobFile } from '../../core/pob/pob-files';

export interface PobCopyOptions {
  /** PoB's manifest.xml, as its GitHub has it. */
  manifest: string;
  /** The folder to fill. Whatever else is in it is removed. */
  target: string;
  /** Copies of PoB to take unchanged files from. */
  reuse?: string[];
  get: (url: string) => Promise<Buffer>;
  source?: string;
  onProgress?: (done: number, total: number) => void;
  /** First wait before trying a download again. */
  retryMs?: number;
}

const PARALLEL = 12;
const TRIES = 4;

const sha1 = (data: Buffer | string) => createHash('sha1').update(data).digest('hex');

/** Whether the bytes are the manifest's file, as they are or with Windows line endings (as PoB's own updater checks). */
export function isFile(data: Buffer, want: string): boolean {
  if (sha1(data) === want) return true;
  return sha1(Buffer.from(data.toString('latin1').replace(/\n/g, '\r\n'), 'latin1')) === want;
}

async function read(path: string): Promise<Buffer | undefined> {
  return readFile(path).catch(() => undefined);
}

/** Fills `target`. manifest.xml is written last, so a folder that has one is complete. */
export async function copyPob(options: PobCopyOptions): Promise<{ version: string; files: number; fetched: number }> {
  const version = manifestVersion(options.manifest);
  if (!version || !/^\d+(\.\d+)*$/.test(version)) throw new Error("Path of Building's file list has no version.");
  const files = neededFiles(options.manifest);
  const { target } = options;
  await mkdir(target, { recursive: true });
  await rm(join(target, 'manifest.xml'), { force: true });
  for (const dir of new Set(files.map((f) => dirname(join(target, f.name))))) await mkdir(dir, { recursive: true });

  let done = 0;
  let fetched = 0;
  const one = async (file: PobFile) => {
    const to = join(target, file.name);
    const have = await read(to);
    if (have && isFile(have, file.sha1)) return;
    for (const dir of options.reuse ?? []) {
      const from = join(dir, file.name);
      const data = await read(from);
      if (!data || !isFile(data, file.sha1)) continue;
      await copyFile(from, to);
      return;
    }
    await writeFile(to, await download(options, file));
    fetched++;
  };
  const waiting = [...files];
  let failed: unknown;
  const worker = async () => {
    for (let file = waiting.shift(); file && !failed; file = waiting.shift()) {
      try {
        await one(file);
      } catch (err) {
        failed ??= err;
        return;
      }
      options.onProgress?.(++done, files.length);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (failed) throw failed;

  await removeOthers(target, new Set(files.map((f) => f.name)));
  // Tells PoB it's installed, so it keeps its settings in the folder it's given and not in its own.
  await writeFile(join(target, 'installed.cfg'), '');
  await writeFile(join(target, 'manifest.xml'), localManifest(version, files));
  return { version, files: files.length, fetched };
}

async function download(options: PobCopyOptions, file: PobFile): Promise<Buffer> {
  const url = `${options.source ?? POB_SOURCE}/${file.path.split('/').map(encodeURIComponent).join('/')}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const data = await options.get(url);
      // PoB published a new version while this one was coming down, or the answer was cut short.
      if (!isFile(data, file.sha1)) throw new Error(`${file.name} isn't the file Path of Building's list names`);
      return data;
    } catch (err) {
      if (attempt >= TRIES) throw err;
      await new Promise((r) => setTimeout(r, (options.retryMs ?? 1500) * attempt ** 2));
    }
  }
}

/** Files an older version had and this one doesn't. */
async function removeOthers(target: string, keep: Set<string>): Promise<void> {
  for (const entry of await readdir(target, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const name = path.slice(target.length + 1).replaceAll('\\', '/');
    if (!keep.has(name)) await rm(path, { force: true });
  }
}
