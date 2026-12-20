// Builds src/core/pricing/heart-mods.json: every mod the unique Diamond
// "Heart of the Well" can roll (its "Custom Desecrated" pool, 35 prefixes and
// 38 suffixes as of 2026-12-19), with its roll ranges and trade stat.
//
// Source: Path of Building Community's PoE2 fork (MIT), Data/ModVeiled.lua,
// the mods named UniqueHeart*. Their weight keys say prefix or suffix; their
// tradeHashes are the trade site's stat numbers, searched in the site's
// "desecrated" stat group (the domain trade listings give these lines).
// PoB's own mod names mix up the elements of the four "Extra Damage" mods,
// so only the text and the trade hash are kept.
//
//   node scripts/build-heart-mods.mjs            download from GitHub
//   node scripts/build-heart-mods.mjs <folder>   read ModVeiled.lua from a folder
//
// Re-run after a patch that changes the jewel.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const REPO = 'PathOfBuildingCommunity/PathOfBuilding-PoE2';
const BRANCH = 'dev';
const FILE = 'ModVeiled.lua';
const localDir = process.argv[2];

const src = localDir
  ? await readFile(join(localDir, FILE), 'utf8')
  : await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/src/Data/${FILE}`).then((res) => {
      if (!res.ok) throw new Error(`${FILE}: HTTP ${res.status}`);
      return res.text();
    });

const strings = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"'));

const mods = [];
for (const line of src.split('\n')) {
  const m = /^\s*\["(UniqueHeart[^"]+)"\] = \{ (.*)\},?\s*$/.exec(line);
  if (!m) continue;
  const body = m[2];
  // The mod's lines: the strings between `affix = ""` and `statOrder`.
  const lines = strings(/affix = "[^"]*", (.*?), statOrder/.exec(body)?.[1] ?? '');
  const keys = strings(/weightKey = \{([^}]*)\}/.exec(body)?.[1] ?? '');
  const side = keys.includes('heart_unique_jewel_prefix') ? 'prefix' : keys.includes('heart_unique_jewel_suffix') ? 'suffix' : undefined;
  const hashes = [...(/tradeHashes = \{(.*)\}/.exec(body)?.[1] ?? '').matchAll(/\[(\d+)\] = \{/g)].map((h) => h[1]);
  if (!side || !lines.length || hashes.length !== 1) throw new Error(`Can't read ${m[1]}: ${body}`);
  mods.push({ side, text: lines.join('\n'), stat: `desecrated.stat_${hashes[0]}` });
}
if (mods.length < 60) throw new Error(`Only ${mods.length} Heart of the Well mods found; did PoB rename them?`);

const out = {
  source: `https://github.com/${REPO} (${BRANCH}) src/Data/${FILE}, MIT. Item data (c) Grinding Gear Games.`,
  generated: new Date().toISOString().slice(0, 10),
  mods,
};
await writeFile('src/core/pricing/heart-mods.json', JSON.stringify(out, null, 1) + '\n');
const count = (side) => mods.filter((x) => x.side === side).length;
console.log(`Wrote ${mods.length} Heart of the Well mods (${count('prefix')} prefixes, ${count('suffix')} suffixes).`);
