// Builds src/core/filter/gear-bases.json: every gear base that can drop, with
// its loot filter item class, level requirement and defence type. Used by the
// loot filter designer's "Chase bases" picker.
//
// Data: Path of Building PoE2 fork (MIT), src/Data/Bases/*.lua. Bases a game
// patch added come from the game's own table until PoB has them.
// Run: node scripts/build-base-data.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { gameBases } from './game-additions.mjs';

const REPO = 'PathOfBuildingCommunity/PathOfBuilding-PoE2';
const BRANCH = 'dev';
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/src/Data/Bases`;
const FILES = [
  'amulet', 'axe', 'belt', 'body', 'boots', 'bow', 'claw', 'crossbow', 'dagger', 'flail', 'focus',
  'gloves', 'helmet', 'jewel', 'mace', 'quiver', 'ring', 'sceptre', 'shield', 'spear', 'staff',
  'sword', 'talisman', 'traptool', 'wand',
];

/** PoB item type -> loot filter Class. Shields and staves split by sub type below. */
const CLASSES = {
  'Body Armour': 'Body Armours', Helmet: 'Helmets', Gloves: 'Gloves', Boots: 'Boots',
  Focus: 'Foci', Quiver: 'Quivers', Bow: 'Bows', Crossbow: 'Crossbows', Spear: 'Spears',
  'One Hand Mace': 'One Hand Maces', 'Two Hand Mace': 'Two Hand Maces', Talisman: 'Talismans',
  Sceptre: 'Sceptres', Wand: 'Wands', 'One Hand Sword': 'One Hand Swords', 'Two Hand Sword': 'Two Hand Swords',
  Dagger: 'Daggers', Trap: 'Traps', Ring: 'Rings', Amulet: 'Amulets', Belt: 'Belts', Jewel: 'Jewels',
  // Claws, flails and axes are in PoB's data but not in the game yet (PoE2 1.0, December 2026):
  // no loot filter or trade class names them. Add them here once they drop.
};
const SHIELDS = { Armour: 'Tower Shields', 'Armour/Evasion': 'Targes', 'Armour/Energy Shield': 'Crest Shields', Evasion: 'Bucklers' };
/** Armour slots keep their defence type, so the picker can group them. */
const DEFENCES = {
  Armour: 'ar', Evasion: 'ev', 'Energy Shield': 'es', 'Armour/Evasion': 'arev',
  'Armour/Energy Shield': 'ares', 'Evasion/Energy Shield': 'eves', 'Armour/Evasion/Energy Shield': 'hybrid',
};
const ARMOUR_SLOTS = new Set(['Body Armour', 'Helmet', 'Gloves', 'Boots']);

const field = (body, key) => new RegExp(`\\n\\t${key} = "([^"]*)"`).exec(body)?.[1];

function classOf(type, sub) {
  if (type === 'Shield') return SHIELDS[sub];
  if (type === 'Staff') return sub === 'Warstaff' ? 'Quarterstaves' : 'Staves';
  return CLASSES[type];
}

const byName = new Map();
const known = new Set(); // every base PoB has, the ones left out too
for (const file of FILES) {
  const res = await fetch(`${RAW}/${file}.lua`);
  if (!res.ok) throw new Error(`${file}.lua: HTTP ${res.status}`);
  const src = await res.text();
  // Each base is a flat table that ends with "}" alone on a line.
  for (const m of src.matchAll(/itemBases\["[^"]+"\] = \{(.*?)\n\}/gs)) {
    const body = m[1];
    known.add(field(body, 'name'));
    if (/\n\thidden = true/.test(body)) continue; // unique-only or unobtainable
    const name = field(body, 'name');
    const type = field(body, 'type');
    const sub = field(body, 'subType');
    const cls = name && type ? classOf(type, sub) : undefined;
    if (!cls) continue;
    const level = Number(/req = \{[^}]*\blevel = (\d+)/.exec(body)?.[1] ?? 0);
    const entry = { n: name, c: cls, l: level };
    if (ARMOUR_SLOTS.has(type) && DEFENCES[sub]) entry.d = DEFENCES[sub];
    // A few names appear twice (variants); keep the lowest level.
    const seen = byName.get(name);
    if (!seen || level < seen.l) byName.set(name, entry);
  }
}

for (const [name, { type, sub, level }] of Object.entries(await gameBases())) {
  // Runemastered bases are only ever the upgrade of a unique.
  if (known.has(name) || name.startsWith('Runemastered ')) continue;
  const cls = classOf(type, sub);
  if (!cls) continue;
  byName.set(name, { n: name, c: cls, l: level, ...(ARMOUR_SLOTS.has(type) && DEFENCES[sub] ? { d: DEFENCES[sub] } : {}) });
  console.log(`Added ${name} (${cls}, level ${level}).`);
}

const bases = [...byName.values()].sort((a, b) => a.c.localeCompare(b.c) || a.l - b.l || a.n.localeCompare(b.n));
const out = {
  source: `https://github.com/${REPO} (${BRANCH}), MIT. Item data (c) Grinding Gear Games.`,
  generated: new Date().toISOString().slice(0, 10),
  bases,
};
await mkdir('src/core/filter', { recursive: true });
await writeFile('src/core/filter/gear-bases.json', JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{'));
console.log(`Wrote ${bases.length} bases.`);
