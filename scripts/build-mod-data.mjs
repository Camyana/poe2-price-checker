// Builds src/core/mods/mod-data.json, the modifier table the tier checker uses.
//
// Source: Path of Building Community's PoE2 fork (MIT), which exports the
// game's own mod tables (item data (c) Grinding Gear Games). We only read
// its generated Lua data files and keep what the tier checker needs.
//
//   node scripts/build-mod-data.mjs            download from GitHub
//   node scripts/build-mod-data.mjs <folder>   read the .lua files from a folder
//                                             (ModItem.lua, ModVeiled.lua,
//                                             ModJewel.lua, Bases/*.lua)
//
// Re-run after a game patch (PoB usually updates within a day or two; until
// then game-ranges.mjs brings the mods it has up to the game's numbers, and
// game-additions.mjs adds the bases it lacks).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gameBases } from './game-additions.mjs';
import { updateRanges } from './game-ranges.mjs';

const REPO = 'PathOfBuildingCommunity/PathOfBuilding-PoE2';
const BRANCH = 'dev';
const RAW = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/src/Data`;
const MOD_FILES = ['ModItem.lua', 'ModJewel.lua', 'ModVeiled.lua'];
const BASE_FILES = [
  'amulet', 'axe', 'belt', 'body', 'boots', 'bow', 'claw', 'crossbow', 'dagger', 'flail', 'focus',
  'gloves', 'helmet', 'jewel', 'mace', 'quiver', 'ring', 'sceptre', 'shield', 'spear', 'staff',
  'sword', 'talisman', 'traptool', 'wand',
];
const LORDS = { amanamu_mod: 'Amanamu', ulaman_mod: 'Ulaman', kurgal_mod: 'Kurgal' };

const localDir = process.argv[2];

async function load(path) {
  if (localDir) return readFile(join(localDir, path), 'utf8');
  const res = await fetch(`${RAW}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

// ---------- A small parser for the Lua table literals PoB generates ----------

function parseLuaTable(src, start) {
  let i = start;
  const ws = () => {
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src.startsWith('--', i)) {
        while (i < src.length && src[i] !== '\n') i++;
      } else return;
    }
  };
  const string = () => {
    const quote = src[i++];
    let out = '';
    while (src[i] !== quote) {
      if (src[i] === '\\') {
        const next = src[i + 1];
        out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
        i += 2;
      } else out += src[i++];
    }
    i++;
    return out;
  };
  const value = () => {
    ws();
    const c = src[i];
    if (c === '{') return table();
    if (c === '"' || c === "'") return string();
    const m = /^(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?|true|false|nil)/i.exec(src.slice(i, i + 40));
    if (!m) throw new Error(`Unexpected "${src.slice(i, i + 30)}" at ${i}`);
    i += m[0].length;
    if (m[0] === 'true') return true;
    if (m[0] === 'false') return false;
    if (m[0] === 'nil') return null;
    return Number(m[0]);
  };
  const table = () => {
    i++; // {
    const list = [];
    const map = {};
    let keyed = false;
    for (;;) {
      ws();
      if (src[i] === '}') {
        i++;
        break;
      }
      let key = null;
      if (src[i] === '[') {
        i++;
        ws();
        key = String(value());
        ws();
        i++; // ]
        ws();
        i++; // =
      } else {
        const m = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(src.slice(i, i + 80));
        if (m) {
          key = m[1];
          i += m[0].length;
        }
      }
      const v = value();
      if (key === null) list.push(v);
      else {
        map[key] = v;
        keyed = true;
      }
      ws();
      if (src[i] === ',' || src[i] === ';') i++;
    }
    if (!keyed) return list;
    if (list.length) map['#list'] = list;
    return map;
  };
  i = src.indexOf('{', start);
  const result = table();
  return { value: result, end: i };
}

// ---------- Mods ----------

function convertMod(id, m, source) {
  const lines = m['#list'] ?? [];
  const keys = m.weightKey ?? [];
  const vals = m.weightVal ?? [];
  const weights = keys.map((k, n) => [k, vals[n] ?? 0]);
  const modTags = Array.isArray(m.modTags) ? m.modTags : [];
  const lordTag = modTags.find((t) => LORDS[t]);
  const out = {
    id,
    type: m.type,
    affix: m.affix ?? '',
    lines,
    level: m.level ?? 1,
    group: m.group ?? id,
    weights,
    tags: modTags.filter((t) => !LORDS[t] && t !== 'unveiled_mod'),
  };
  if (source === 'veiled') {
    out.desecrated = true;
    if (lordTag) out.lord = LORDS[lordTag];
  }
  return out;
}

async function buildMods() {
  const mods = [];
  for (const file of MOD_FILES) {
    const src = await load(file);
    const { value } = parseLuaTable(src, src.indexOf('return'));
    const veiled = file === 'ModVeiled.lua';
    for (const [id, m] of Object.entries(value)) {
      if (m.type !== 'Prefix' && m.type !== 'Suffix') continue;
      if (veiled) {
        // Keep the abyss lords' desecrated mods for equipment (not unique-only or jewel extras).
        const tags = m.modTags ?? [];
        if (!tags.some((t) => LORDS[t])) continue;
      }
      const mod = convertMod(id, m, veiled ? 'veiled' : 'item');
      // Mods that can never roll anywhere (all weights 0) only add noise.
      if (!mod.weights.some(([, w]) => w > 0)) continue;
      mods.push(mod);
    }
  }
  return mods;
}

// ---------- Bases ----------

async function buildBases() {
  const bases = {};
  for (const file of BASE_FILES) {
    const src = await load(`Bases/${file}.lua`);
    const re = /itemBases\["([^"]+)"\]\s*=\s*\{/g;
    let m;
    while ((m = re.exec(src))) {
      const { value, end } = parseLuaTable(src, m.index + m[0].length - 1);
      re.lastIndex = end;
      if (!value.name || !value.tags) continue;
      const tags = Object.keys(value.tags).filter((t) => value.tags[t] && t !== 'default' && !t.startsWith('genesis_tree'));
      bases[value.name] = { type: value.type, sub: value.subType ?? undefined, tags };
    }
  }
  return bases;
}

const [mods, bases] = await Promise.all([buildMods(), buildBases()]);
if (!localDir) {
  await updateRanges(mods);
  // Bases Path of Building doesn't have yet.
  for (const [name, { type, sub, tags }] of Object.entries(await gameBases())) {
    if (bases[name]) continue;
    bases[name] = { type, sub, tags };
    console.log(`Added ${name} (${[type, sub].filter(Boolean).join(', ')}).`);
  }
}
const out = {
  source: `https://github.com/${REPO} (${BRANCH}), MIT. Item data (c) Grinding Gear Games.`,
  generated: new Date().toISOString().slice(0, 10),
  mods,
  bases,
};
await mkdir('src/core/mods', { recursive: true });
await writeFile('src/core/mods/mod-data.json', JSON.stringify(out));
console.log(`Wrote ${mods.length} mods (${mods.filter((m) => m.desecrated).length} desecrated-only) and ${Object.keys(bases).length} bases.`);
