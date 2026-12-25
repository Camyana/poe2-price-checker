#!/usr/bin/env node
// Builds src/core/pob/item-art.json: which picture each gear base, flask, charm, rune and unique has, for the item
// maker on the Path of Building page. Only the art's file names; the page shows poe2db's copies of them (item-art.ts).
//
// Source: RePoE (github.com/repoe-fork/poe2), base_items.json and uniques.json.
//
//   node scripts/build-item-art.mjs            download the two files
//   node scripts/build-item-art.mjs <folder>   read them from a folder (a clone's data/)

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RAW = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'pob', 'item-art.json');
const folder = process.argv[2];

async function load(file) {
  if (folder) return JSON.parse(await readFile(path.join(folder, file), 'utf8'));
  const res = await fetch(`${RAW}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.json();
}

const ROOT = 'Art/2DItems/';
/** "Art/2DItems/Rings/Uniques/X.dds" -> "Rings/Uniques/X". */
function art(item) {
  const file = item?.visual_identity?.dds_file;
  return typeof file === 'string' && file.startsWith(ROOT) && file.endsWith('.dds') ? file.slice(ROOT.length, -4) : undefined;
}

const KEPT = /^Metadata\/Items\/(Armours|Weapons|Amulets|Rings|Belts|Quivers|Flasks|SoulCores)\//i;

const bases = await load('base_items.json');
const uniques = await load('uniques.json');
/** Art -> names: many bases share a picture. */
const byArt = { bases: {}, uniques: {} };
const add = (into, file, name) => {
  const names = (into[file] ??= []);
  if (!names.includes(name)) names.push(name);
};
const seen = new Set();
const NONE = /^\[?(DNT|UNUSED)|^$/i;
for (const [id, base] of Object.entries(bases)) {
  const file = art(base);
  if (!file || !base.name || NONE.test(base.name) || seen.has(base.name)) continue;
  if (!KEPT.test(id)) continue;
  seen.add(base.name);
  add(byArt.bases, file, base.name);
}
const named = new Set();
for (const unique of Object.values(uniques)) {
  const file = art(unique);
  if (!file || !unique.name || unique.is_alternate_art || named.has(unique.name) || /Jewel/i.test(unique.item_class ?? '')) continue;
  named.add(unique.name);
  add(byArt.uniques, file, unique.name);
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, v.sort()]));
const lines = (o) => Object.entries(sorted(o)).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
await writeFile(OUT, `{\n "bases": {\n${lines(byArt.bases)}\n },\n "uniques": {\n${lines(byArt.uniques)}\n }\n}\n`);
console.log(`${seen.size} bases and runes, ${named.size} uniques -> ${path.relative(process.cwd(), OUT)}`);
