// Sweeps the price check's stat matching: every mod line Path of Building's
// PoE2 mod tables know (affixes, uniques, jewels, desecrated, corruption and
// augment mods) goes through the app's own parser and filter builder
// (statDrafts) against the trade site's stat list, and the id it picks is
// compared with the trade id PoB records for that mod (`tradeHashes`).
// Re-run after a patch, when price checks of some lines start finding
// nothing (first used 2026-12-19).
//
//   npm run stat-sweep                       live stat list (one request to the trade site)
//   npm run stat-sweep -- --stats <file>     a saved /api/trade2/data/stats answer
//   npm run stat-sweep -- --pob <folder>     PoB's src/Data .lua files from a folder
//   npm run stat-sweep -- --json <file>      also write every result
//
// Outcomes: ok (the right id), any-of (the right id among the filter's
// "any of these" ids), wrong / unmatched (worth a look), needs-class (a
// local stat whose mod names no item class here, so the sweep can't tell
// local from global), not-on-site (PoB's id isn't searchable: a legacy
// mod, or a stat the site lists under a combined id).
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const POB = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data';
const STATS = 'https://www.pathofexile.com/api/trade2/data/stats';
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

// The app's own matching code, bundled from src.
const bundled = await build({
  stdin: {
    contents: [
      "export { StatIndex, toTemplate } from './src/core/trade/stat-index';",
      "export { parseModLine } from './src/core/item/parser';",
      "export { statDrafts } from './src/core/pricing/search-provider';",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'warning',
});
const { StatIndex, toTemplate, parseModLine, statDrafts } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
);

async function pob(file) {
  const local = arg('--pob');
  if (local) return readFile(join(local, file), 'utf8');
  const res = await fetch(`${POB}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.text();
}

async function stats() {
  const file = arg('--stats');
  if (file) return JSON.parse(await readFile(file, 'utf8')).result;
  const res = await fetch(STATS, { headers: { 'User-Agent': `poe2-price-checker/${version} (stat sweep)` } });
  if (!res.ok) throw new Error(`stat list: HTTP ${res.status}`);
  return (await res.json()).result;
}

const strings = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'));
const hashesOf = (body) => [...body.matchAll(/\[(\d+)\] = \{([^}]*)\}/g)].map((h) => ({ hash: h[1], lines: strings(h[2]) }));

/** One-mod-per-line tables: ModItem.lua and the like. */
function flatMods(file, src) {
  const out = [];
  for (const line of src.split('\n')) {
    const m = /^\s*\["([^"]+)"\] = \{ (.*)\},?\s*$/.exec(line);
    if (!m) continue;
    const body = m[2];
    const keys = strings(/weightKey = \{([^}]*)\}/.exec(body)?.[1] ?? '');
    const vals = (/weightVal = \{([^}]*)\}/.exec(body)?.[1] ?? '').split(',').map(Number);
    const th = /tradeHashes = \{(.*)\}\s*,?\s*\}?\s*$/.exec(body);
    out.push({ file, name: m[1], tags: keys.filter((_, i) => vals[i] > 0), hashes: th ? hashesOf(th[1]) : [] });
  }
  return out;
}

/** ModRunes.lua: rune -> slot -> mod. */
function runeMods(src) {
  const out = [];
  let rune = '';
  let slot = '';
  let body = [];
  for (const line of src.split('\n')) {
    const r = /^\t\["(.+)"\] = \{\s*$/.exec(line);
    const s = /^\t\t\["(.+)"\] = \{\s*$/.exec(line);
    if (r) rune = r[1];
    else if (s) [slot, body] = [s[1], []];
    else if (/^\t\t\},?\s*$/.test(line)) {
      const th = /tradeHashes = \{(.*)\}/.exec(body.join('\n'));
      out.push({ file: 'ModRunes.lua', name: `${rune} (${slot})`, tags: [slot], hashes: th ? hashesOf(th[1]) : [] });
    } else body.push(line);
  }
  return out;
}

// A weight tag or rune slot -> item classes as the game copies them.
const TAG_CLASSES = {
  mace: ['One Hand Maces', 'Two Hand Maces'], 'one hand mace': ['One Hand Maces'], 'two hand mace': ['Two Hand Maces'],
  axe: ['One Hand Axes'], sword: ['One Hand Swords'], 'one hand sword': ['One Hand Swords'], 'two hand sword': ['Two Hand Swords'],
  bow: ['Bows'], claw: ['Claws'], dagger: ['Daggers'], wand: ['Wands'], caster: ['Wands'], staff: ['Staves'],
  warstaff: ['Quarterstaves'], quarterstaff: ['Quarterstaves'], sceptre: ['Sceptres'], spear: ['Spears'], flail: ['Flails'],
  crossbow: ['Crossbows'], talisman: ['Talismans'], traptool: ['Traps'], trap: ['Traps'], quiver: ['Quivers'],
  weapon: ['One Hand Swords'], ring: ['Rings'], amulet: ['Amulets'], belt: ['Belts'], focus: ['Foci'],
  shield: ['Shields'], str_shield: ['Shields'], 'tower shield': ['Tower Shields'], 'crest shield': ['Crest Shields'],
  buckler: ['Bucklers'], dex_shield: ['Bucklers'], targe: ['Targes'], int_shield: ['Foci'],
  helmet: ['Helmets'], gloves: ['Gloves'], boots: ['Boots'], body_armour: ['Body Armours'], 'body armour': ['Body Armours'],
  armour: ['Body Armours'], str_armour: ['Body Armours', 'Helmets'], dex_armour: ['Body Armours', 'Gloves'],
  int_armour: ['Body Armours', 'Boots'], str_dex_armour: ['Body Armours'], str_int_armour: ['Body Armours'],
  dex_int_armour: ['Body Armours'], str_dex_int_armour: ['Body Armours'],
  jewel: ['Jewels'], strjewel: ['Jewels'], dexjewel: ['Jewels'], intjewel: ['Jewels'], abyss_jewel: ['Abyss Jewels'],
};

// Which trade stat group a table's mods are searched in. The game copies
// corruption mods as enchants.
const SOURCE = {
  'ModItem.lua': 'explicit', 'ModItemExclusive.lua': 'explicit', 'ModJewel.lua': 'explicit', 'ModCharm.lua': 'explicit',
  'ModFlask.lua': 'explicit', 'ModVeiled.lua': 'desecrated', 'ModCorrupted.lua': 'enchant', 'ModRunes.lua': 'rune',
};

/** A copy of a PoB line: each range rolled to its far end. */
const roll = (text) =>
  text.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (_, a, b) => (Math.abs(Number(b)) >= Math.abs(Number(a)) ? b : a));

const groups = await stats();
const index = new StatIndex(groups);
const textOf = new Map(groups.flatMap((g) => g.entries.map((e) => [e.id, e.text])));
const flatFiles = ['ModItem.lua', 'ModItemExclusive.lua', 'ModJewel.lua', 'ModVeiled.lua', 'ModCorrupted.lua', 'ModCharm.lua', 'ModFlask.lua'];
const mods = [
  ...(await Promise.all(flatFiles.map(async (f) => flatMods(f, await pob(f))))).flat(),
  ...runeMods(await pob('ModRunes.lua')),
];

const results = [];
const seen = new Set();
for (const mod of mods) {
  // A unique's implicit is copied as an implicit.
  const source = mod.file === 'ModItemExclusive.lua' && /Implicit/.test(mod.name) ? 'implicit' : SOURCE[mod.file];
  const classes = [...new Set(mod.tags.flatMap((t) => TAG_CLASSES[t] ?? []))];
  for (const { hash, lines } of mod.hashes) {
    const text = roll(lines.join('\n'));
    for (const itemClass of classes.length ? classes : ['']) {
      const key = `${source}|${toTemplate(text)}|${hash}|${itemClass}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const item = {
        raw: '', itemClass, rarity: 'Rare', baseType: '', requirements: {}, properties: {}, identified: true,
        corrupted: false, mirrored: false, mods: text.split('\n').map((t) => ({ ...parseModLine(t), source })),
      };
      const draft = statDrafts(item, index, { minPercent: 100, enableByDefault: true, preferPseudo: false }).find(
        (d) => d.source !== 'pseudo',
      );
      const want = `${source}.stat_${hash}`;
      const wantText = textOf.get(want);
      let outcome;
      if (wantText === undefined) outcome = 'not-on-site';
      else if (!draft) outcome = 'unmatched';
      else if (draft.id === want || draft.id.startsWith(`${want}|`)) outcome = 'ok';
      else if (draft.anyOf?.includes(want)) outcome = 'any-of';
      // Local and global stats differ by class: "(Local)", or the same words.
      else if (!itemClass && (/ \(Local\)$/.test(wantText) || textOf.get(draft.id) === wantText)) outcome = 'needs-class';
      else outcome = 'wrong';
      results.push({ outcome, file: mod.file, mod: mod.name, itemClass, text, want, wantText, got: draft?.id, anyOf: draft?.anyOf, value: draft?.itemValue });
    }
  }
}

const tally = {};
for (const r of results) {
  tally[r.file] ??= {};
  tally[r.file][r.outcome] = (tally[r.file][r.outcome] ?? 0) + 1;
}
console.table(tally);
for (const outcome of ['wrong', 'unmatched']) {
  const list = results.filter((r) => r.outcome === outcome);
  console.log(`\n${outcome} (${list.length}):`);
  for (const r of list) {
    const got = r.got ? `${r.got}${r.anyOf ? ` +${r.anyOf.join(',')}` : ''}` : 'nothing';
    console.log(`  ${r.mod}${r.itemClass ? ` [${r.itemClass}]` : ''}: ${JSON.stringify(r.text)} -> ${got}; PoB: ${r.want} ${JSON.stringify(r.wantText)}`);
  }
}
const out = arg('--json');
if (out) await writeFile(out, JSON.stringify(results, null, 1));
