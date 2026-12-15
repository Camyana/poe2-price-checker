// Gathers the voice packs for a build: every folder with a pack.json in the
// packs folder is copied into build/voices/, which electron-builder ships as
// resources\voices (package.json "extraResources"). The loot filter
// designer lists them on its Voice page (src/main/filter-designer.ts).
//
// Packs folder: the first argument, else POE2PC_VOICES_DIR, else the
// voice-packs project next to this one (..\voice-packs\packs). With no packs
// the build ships an empty folder and the Voice page offers only the clips in
// the player's filter folder.
//
//   node scripts/voices.mjs ["D:\\path\\to\\packs"]
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const outDir = resolve('build', 'voices');
const sourceDir = resolve(process.argv[2] || process.env.POE2PC_VOICES_DIR || join('..', 'voice-packs', 'packs'));

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

let packs = [];
try {
  for (const entry of await readdir(sourceDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(entry.name) || entry.name === 'original') continue;
    try {
      const meta = JSON.parse(await readFile(join(sourceDir, entry.name, 'pack.json'), 'utf8'));
      if (meta.id !== entry.name) continue;
    } catch {
      continue;
    }
    await cp(join(sourceDir, entry.name), join(outDir, entry.name), {
      recursive: true,
      filter: (src) => !/\.(tmp|wav)$/i.test(src),
    });
    packs.push(entry.name);
  }
} catch (err) {
  console.warn(`voices: can't read ${sourceDir} (${err.code ?? err.message}); building without voice packs.`);
}
console.log(`voices: ${packs.length} pack(s) from ${sourceDir}${packs.length ? `: ${packs.join(', ')}` : ''}`);
