// Builds the dictionary loot filter share codes are squeezed against
// (src/main/filter-share.ts): NeverSink's PoE2 filter in a few versions, and
// the newest one again in the app's styles, strictness levels and classes, with
// the sections the designer adds, and the item names NeverSink's text lacks.
//
// A code only opens with the dictionary it was made with, so a dictionary that
// has shipped is never rebuilt: this refuses to replace one. Make a new one
// (and a new SHARE_VERSION, keeping the old version readable) when NeverSink's
// filters have moved on so far that codes got long.
//
// Data: https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2 (MIT, see
// assets/filter-share/LICENSE-NeverSink.txt), item names from our own data files.
// Run: node scripts/build-share-dictionary.mjs <version> <NeverSink tag> [older tags...]
// Version 1 was made with: 1 1.0.3a 1.0.1a 1.0.0a

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { constants, zstdCompressSync } from 'node:zlib';
import { build } from 'esbuild';

const REPO = 'https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2';
const FILE = encodeURIComponent("NeverSink's filter 2 - 2-SEMI-STRICT.filter");
const OUT = 'assets/filter-share';

const [version, newest, ...older] = process.argv.slice(2);
if (!/^\d+$/.test(version ?? '') || !newest) {
  console.error('Usage: node scripts/build-share-dictionary.mjs <version> <NeverSink tag> [older tags...]');
  process.exit(1);
}
const out = `${OUT}/${version}.txt.zst`;
if (existsSync(out)) {
  console.error(`${out} exists. Codes made with it would stop opening, so it is not replaced.`);
  process.exit(1);
}

async function neversink(tag) {
  const res = await fetch(`${REPO}/${tag}/${FILE}`);
  if (!res.ok) throw new Error(`NeverSink ${tag}: HTTP ${res.status}`);
  return (await res.text()).replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
}

/** The designer's own editing code, so the variants read exactly like filters it saved. */
async function core() {
  const dir = await mkdtemp(join(tmpdir(), 'share-dictionary-'));
  try {
    const outfile = join(dir, 'filter-core.mjs');
    await build({ entryPoints: ['src/core/filter/index.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const f = await core();
const text = await neversink(newest);
const variant = (change) => {
  const doc = f.parseFilter(text);
  change(doc);
  return f.serializeFilter(doc);
};
const level = (doc, n) => {
  f.applyLevel(doc, n);
  f.setDeclaredStrictness(doc, n);
};

const names = async (file, pick) => [...new Set(pick(await readFile(file, 'utf8')))].sort();
const list = (all) => `\tBaseType == ${all.map((n) => `"${n}"`).join(' ')}\n`;
const gear = f.GEAR_BASES.map((b) => b.name).sort();
const copies = await names('src/core/pob/item-art.json', (t) => [...t.matchAll(/"(Rune(?:forged|mastered) [^"]+)"/g)].map((m) => m[1]));

const parts = [
  list(gear),
  list(copies),
  variant((doc) => {
    f.addChase(doc, { name: 'Sapphire Ring', rarity: [...f.CHASE_RARITIES], itemLevel: 82 });
    f.addChase(doc, { name: 'Falconer\'s Jacket', rarity: ['Normal'] });
    const rule = f.blocks(doc).find((b) => b.enabled && b.tier === 'b');
    f.setOverride(doc, 'Regal Orb', { block: rule, hide: false });
    f.setOverride(doc, 'Uncut Skill Gem (Level 18)', { block: rule, hide: true });
    f.setItemSound(doc, { item: 'Divine Orb', file: 'sounds/sound.mp3', volume: 300 });
    f.setItemSound(doc, { item: 'Heavy Belt', unique: true, alert: '6', volume: 300 });
    for (const b of f.blocks(doc)) if (f.takesRarityBorder(b) && b.type?.startsWith('ut->')) f.setRarityBorder(b, true);
  }),
  ...f.FILTER_THEMES.slice(1).map((t) => variant((doc) => f.applyTheme(doc, t.id))),
  ...['Shadow', 'Witch', 'Warrior', 'Ranger'].map((c) =>
    variant((doc) => {
      f.applyBuild(doc, f.buildForClass(c));
      level(doc, 4);
    }),
  ),
  variant((doc) => level(doc, 6)),
  variant((doc) => level(doc, 0)),
  ...(await Promise.all(older.reverse().map(neversink))),
  text,
];
const dictionary = Buffer.from(parts.map(f.foldOffRules).join('\n'), 'utf8');
const squeezed = zstdCompressSync(dictionary, { params: { [constants.ZSTD_c_compressionLevel]: 22, [constants.ZSTD_c_windowLog]: 24, [constants.ZSTD_c_checksumFlag]: 1 } });
await mkdir(OUT, { recursive: true });
await writeFile(out, squeezed);
console.log(`${out}: ${dictionary.length} bytes of text in ${squeezed.length}`);
