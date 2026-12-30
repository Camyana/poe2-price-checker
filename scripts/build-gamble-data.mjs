// Writes src/core/filter/gamble-data.json: which uniques an Orb of Chance can
// make from which plain base, and which on the same base only one boss or
// league mechanic drops (an orb never makes those). Run it after a patch:
//
//   node scripts/build-gamble-data.mjs            only looks up uniques it doesn't know yet
//   node scripts/build-gamble-data.mjs --all      looks every unique up again (about 5 minutes)
//   node scripts/build-gamble-data.mjs --cache d  keeps the pages it reads in folder d
//
// Sources: poe2db's unique list and each unique's page (its "Limit" names the
// only thing that drops it), Path of Building's unique list for what can no
// longer drop, and RePoE's base items for the bases only a unique comes on.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../src/core/filter/gamble-data.json');
const DB = 'https://poe2db.tw/us/';
const POB = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data/Uniques';
const ITEMS = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data/base_items.json';
/** Between two pages, so poe2db isn't hammered. */
const GAP_MS = 350;

const args = process.argv.slice(2);
const all = args.includes('--all');
const cache = args.includes('--cache') ? args[args.indexOf('--cache') + 1] : undefined;
if (cache) mkdirSync(cache, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}
async function page(slug) {
  const file = cache && join(cache, `${slug.replace(/[^\w%-]/g, '')}.html`);
  if (file && existsSync(file)) return readFileSync(file, 'utf8');
  const text = await get(DB + slug);
  if (file) writeFileSync(file, text);
  await sleep(GAP_MS);
  return text;
}
const entities = { amp: '&', quot: '"', apos: "'", '#39': "'", '#039': "'" };
const decode = (s) => s.replace(/&([#\w]+);/g, (m, e) => entities[e] ?? m).trim();

// Bases a normal item can have. The unique-only ones are "…Unique1" in RePoE,
// and "…Base" are the bare Ring and Garment, which never drop as normal items.
const plain = new Set();
for (const [id, item] of Object.entries(JSON.parse(await get(ITEMS)))) {
  if (item.release_state === 'released' && !/(Unique\d*|Base)$/.test(id) && !/^Rune(mastered|forged) /.test(item.name)) plain.add(item.name);
}

// Uniques that can't drop any more, by Path of Building.
const gone = new Set();
const lists = ['amulet', 'belt', 'body', 'boots', 'bow', 'crossbow', 'dagger', 'flask', 'focus', 'gloves', 'helmet', 'jewel', 'mace', 'quiver', 'ring', 'sceptre', 'spear', 'staff', 'sword', 'talisman', 'wand'];
for (const text of await Promise.all(lists.map((l) => get(`${POB}/${l}.lua`)))) {
  for (const [, body] of text.matchAll(/\[\[\r?\n([\s\S]*?)\]\]/g)) {
    if (/^Source: No longer obtainable/m.test(body)) gone.add(body.split(/\r?\n/)[0].trim());
  }
}

const before = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).bases : {};
const known = new Map();
for (const [base, b] of Object.entries(before)) {
  for (const name of b.can) known.set(`${name}|${base}`, undefined);
  for (const [name, why] of Object.entries(b.not ?? {})) known.set(`${name}|${base}`, why);
}

const list = await get(`${DB}Unique_item`);
const rows = [...list.matchAll(/<a class="UniqueItem"[^>]*href="\/us\/([^"]+)"><span class="uniqueName">([^<]+)<\/span>\s*<span class="uniqueTypeLine">([^<]+)<\/span><\/a>/g)];
if (rows.length < 400) throw new Error(`poe2db's unique list has only ${rows.length} uniques: has the page changed?`);

const bases = {};
let looked = 0;
for (const [, slug, rawName, rawBase] of rows) {
  const name = decode(rawName);
  const base = decode(rawBase);
  if (!plain.has(base)) continue;
  const key = `${name}|${base}`;
  let limit = known.get(key);
  if (all || !known.has(key)) {
    const text = decode((await page(slug)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    if (!text.includes('BaseType')) throw new Error(`${slug}: not a unique's page`);
    limit = /Limit 「\s*(.*?)\s*」/.exec(text)?.[1];
    looked++;
  }
  if (gone.has(name)) limit = 'No longer drops';
  const entry = (bases[base] ??= { can: [] });
  if (limit) (entry.not ??= {})[name] = limit;
  else if (!entry.can.includes(name)) entry.can.push(name);
}

const sorted = Object.fromEntries(
  Object.entries(bases)
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([base, b]) => [base, { can: b.can.sort((x, y) => x.localeCompare(y, 'en')), ...(b.not ? { not: b.not } : {}) }]),
);
const body = Object.entries(sorted).map(([base, b]) => `    ${JSON.stringify(base)}: ${JSON.stringify(b)}`).join(',\n');
const generated = new Date().toISOString().slice(0, 10);
writeFileSync(OUT, `{\n  "source": "poe2db.tw, Path of Building, RePoE",\n  "generated": "${generated}",\n  "bases": {\n${body}\n  }\n}\n`);
const can = Object.values(sorted).reduce((n, b) => n + b.can.length, 0);
const not = Object.values(sorted).reduce((n, b) => n + Object.keys(b.not ?? {}).length, 0);
console.log(`${Object.keys(sorted).length} bases: ${can} uniques an Orb of Chance can make, ${not} it can't. Looked up ${looked}.`);
