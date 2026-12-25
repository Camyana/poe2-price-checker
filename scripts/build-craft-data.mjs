// Builds src/core/crafting/craft-data.json, the modifier pools the crafting
// simulator rolls from.
//
// The game's own files say which mods can roll on an item, but not how often:
// every spawn weight in them is 0 or 1 (checked in Path of Building's and
// RePoE's exports, Dec 22 2026). The real weights are kept on GGG's servers.
// The ones here are the community's estimates that poe2db.tw publishes, as
// joined with the game's mod table by CraftedExile (MIT, notice below).
//
// Also builds src/core/crafting/currency-art.json: the art file of every
// currency the simulator uses, from the game's item table (RePoE's export).
// Only the file names; the app shows the pictures from the web.
//
//   node scripts/build-craft-data.mjs                              download from GitHub
//   node scripts/build-craft-data.mjs <game.json> <base_items.json>  read local copies
//
// Re-run after a game patch, once CraftedExile has been refreshed (it says the
// game version it was built from, printed at the end). Until then
// game-ranges.mjs brings the mods it has up to the game's numbers, and
// game-additions.mjs adds the new mods, odds and bases it lacks, and the
// modifiers that runes let on an item, which it never had.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { addCraftBases, addCrafts, addRunes, fixEssences } from './game-additions.mjs';
import { updateRanges } from './game-ranges.mjs';

const REPO = 'XtremeBOSSNL/crafted-exile';
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const OUT = 'src/core/crafting/craft-data.json';
const ITEMS = 'https://raw.githubusercontent.com/repoe-fork/poe2/master/data/base_items.json';
const ART_OUT = 'src/core/crafting/currency-art.json';

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}
const load = (path) => get(`${RAW}/${path}`);

const [local, localItems] = process.argv.slice(2);
const game = JSON.parse(local ? await readFile(local, 'utf8') : await load('public/data/game.json'));
const license = local ? await readFile(new URL('../src/core/crafting/CRAFTED-EXILE-LICENSE.txt', import.meta.url), 'utf8') : await load('LICENSE');

const entities = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&#39;': "'", '&quot;': '"' };

/**
 * "+{0} to Strength" with its ranges -> ["+(5-8) to Strength"], as
 * mod-data.json writes mods. A range keeps its decimals ("(8.0-8.9)"), which
 * tell the simulator how finely it rolls.
 */
function lines(mod) {
  const text = mod.t.replace(/\{(\d+)\}/g, (_, k) => {
    const [min, max, decimals] = mod.r[Number(k)];
    return min === max ? String(min) : `(${min.toFixed(decimals)}-${max.toFixed(decimals)})`;
  });
  return text
    .replace(/&(lt|gt|amp|quot|#39);/g, (e) => entities[e])
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

// ---------- Weights ----------
// poe2db lists 1 for a mod nobody has a figure for, on classes it otherwise
// covers, and has whole classes without figures (`est` there: swords, axes,
// daggers, jewels...). Those get a stand-in, marked as a guess: the same mod's
// weight on other items, else its family's, else the item's usual weight.
const pages = Object.entries(game.pages);
const byMod = new Map();
const byFamily = new Map();
const note = (map, key, weight) => map.set(key, [...(map.get(key) ?? []), weight]);
const familyKey = (i) => `${game.mods[i].g}|${game.mods[i].f.join('+')}`;
for (const [, page] of pages) {
  if (page.est) continue;
  for (const [i, weight] of page.pool) {
    if (weight <= 1) continue;
    note(byMod, i, weight);
    note(byFamily, familyKey(i), weight);
  }
}
const USUAL = 1000;
function weigh(page, i, weight) {
  if (!page.est && weight > 1) return [weight, false];
  return [median(byMod.get(i) ?? byFamily.get(familyKey(i)) ?? [USUAL]), true];
}

// ---------- Mods, only the ones a pool uses ----------
const mods = [];
const index = new Map();
function use(i) {
  if (index.has(i)) return index.get(i);
  const m = game.mods[i];
  const out = { id: m.id, side: m.g === 'prefix' ? 'P' : m.g === 'suffix' ? 'S' : '-', affix: m.n, level: m.l, groups: m.f, lines: lines(m) };
  const tags = m.tg.filter((t) => t !== 'unveiled_mod');
  if (tags.length) out.tags = tags;
  const lord = ['Amanamu', 'Ulaman', 'Kurgal'].find((name) => m.n.includes(name)) ?? ['Amanamu', 'Ulaman', 'Kurgal'].find((name) => m.id.includes(name));
  if (lord && m.d === 'desecrated') out.lord = lord;
  index.set(i, mods.length);
  mods.push(out);
  return mods.length - 1;
}

const pools = {};
let guessed = 0;
let total = 0;
for (const [name, page] of pages) {
  const pool = [];
  for (const [i, weight] of page.pool) {
    const [w, guess] = weigh(page, i, weight);
    total++;
    if (guess) guessed++;
    pool.push(guess ? [use(i), w, 1] : [use(i), w]);
  }
  pools[name] = {
    pool,
    desecrated: page.des.map(([i]) => use(i)),
    bloodforged: (page.blood ?? []).map(([i]) => use(i)),
    corrupted: page.cor.map(([i]) => use(i)),
    essences: Object.fromEntries(Object.entries(page.ess).map(([essence, i]) => [essence, use(i)])),
  };
}

if (!local) await updateRanges(mods);

const bases = {};
for (const b of game.bases) if (pools[b.p]) bases[b.n] = [b.c, b.p];

const data = {
  source: `https://github.com/${REPO} (MIT): the game's mod table with poe2db.tw's community weights. Item data (c) Grinding Gear Games.`,
  game: game.version,
  generated: game.built,
  mods,
  pools,
  bases,
};
if (!local) {
  await addCrafts(data);
  await addCraftBases(data);
  await addRunes(data);
  await fixEssences(data);
}
await mkdir('src/core/crafting', { recursive: true });
await writeFile(OUT, JSON.stringify(data));
await writeFile('src/core/crafting/CRAFTED-EXILE-LICENSE.txt', license);

// ---------- Currency art ----------
// The table still holds PoE1's currency, so only the folders and names the
// simulator's currencies have (test/crafting.test.ts checks none is missing).
const ART_ROOT = 'Art/2DItems/Currency/';
const ART_FOLDERS = new Set(['', 'Abyss', 'ConquerorsofWraeclast', 'Essence', 'Expedition2', 'Omens']);
const CRAFTS = /^(Greater |Perfect )?(Orb of (Transmutation|Augmentation|Alchemy|Annulment)|(Regal|Exalted|Chaos|Divine|Fracturing|Vaal) Orb)$|Essence of |^Bloodbound Essence$| (Alloy|Jawbone|Rib|Collarbone|Cranium|Iron|Hide|Gold|Bloodstone)$|^(Omen|Bloodvial) of |^Artificer's Orb$|^(Vorana's Carnage|Uhtred's Sidereus|Katla's Gloom|Kolr's Hunt|Medved's Tending|Thrud's Might|Serle's Triumph|Astrid's Creativity)$/;
const art = {};
for (const item of Object.values(JSON.parse(localItems ? await readFile(localItems, 'utf8') : await get(ITEMS)))) {
  const file = item.visual_identity?.dds_file ?? '';
  if (item.release_state !== 'released' || !['StackableCurrency', 'Omen', 'SoulCore'].includes(item.item_class)) continue;
  if (!file.startsWith(ART_ROOT) || !CRAFTS.test(item.name)) continue;
  const path = file.slice(ART_ROOT.length).replace(/\.dds$/, '');
  if (ART_FOLDERS.has(path.includes('/') ? path.split('/')[0] : '')) art[item.name] = path;
}
await writeFile(ART_OUT, JSON.stringify(Object.fromEntries(Object.entries(art).sort(([a], [b]) => a.localeCompare(b))), null, 1) + '\n');
console.log(
  `Game ${game.version} (${game.built}): ${mods.length} mods, ${Object.keys(pools).length} pools, ${Object.keys(bases).length} bases; ` +
    `${guessed} of ${total} weights are stand-ins. Art for ${Object.keys(art).length} currencies.`,
);
