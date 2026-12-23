// Builds src/core/farming/atlas-tree.json, the Atlas passive trees the money
// making guides draw.
//
// Source: the RePoE fork's PoE2 export (repoe-fork.github.io/poe2), which is
// read from the game files (tree data (c) Grinding Gear Games). GGG publishes
// no Atlas export for PoE2. We keep each node's place, links, name, text and
// icon path; icons are drawn from poe2db's CDN at run time.
//
//   node scripts/build-atlas-data.mjs           download the current export
//   node scripts/build-atlas-data.mjs <file>    read a saved Atlas.json
//
// Re-run after a game patch that changes the Atlas trees.
import { readFile, writeFile } from 'node:fs/promises';

const URL = 'https://repoe-fork.github.io/poe2/passive_skill_trees/Atlas.json';
const COMMITS = 'https://api.github.com/repos/repoe-fork/poe2/commits?path=data/passive_skill_trees/Atlas.json&per_page=1';
const OUT = 'src/core/farming/atlas-tree.json';
const UA = { 'User-Agent': 'poe2-price-checker (build script)' };

const localFile = process.argv[2];
const atlas = JSON.parse(localFile ? await readFile(localFile, 'utf8') : await (await get(URL)).text());

// The export's commit message names the game version: "Export 1.0.0.2.4".
let version = 'unknown';
if (!localFile) {
  try {
    const [commit] = await (await get(COMMITS)).json();
    version = /Export ([\d.]+)/.exec(commit.commit.message)?.[1] ?? version;
  } catch (err) {
    console.warn(`Couldn't read the export's version: ${err.message}`);
  }
}

async function get(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

// "[ContainsRitual|Ritual Altars]" -> "Ritual Altars", "[Omen]" -> "Omen"
const plain = (s) => s.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');
const round = (n) => Math.round(n * 10) / 10;

const radii = atlas.orbit_radii;
const slots = atlas.skills_per_orbit;
const placed = new Map(); // hash -> { x, y, group, orbit }
const links = []; // [from, to, spline]
atlas.groups.forEach((group, g) => {
  for (const p of group.passives) {
    const angle = (2 * Math.PI * p.position_clockwise) / slots[p.radius];
    const r = radii[p.radius];
    placed.set(p.hash, { x: group.x + r * Math.sin(angle), y: group.y - r * Math.cos(angle), angle, group: g, orbit: p.radius });
    p.connections.forEach((to, i) => links.push([p.hash, to, p.splines[i] ?? 0]));
  }
});

const trees = {};
for (const p of Object.values(atlas.passives)) {
  const at = placed.get(p.hash);
  if (!at) continue; // not drawn on any tree
  const tree = p.atlas_subtree?.id ?? 'Main';
  const t = (trees[tree] ??= { root: 0, nodes: {} });
  if (p.is_atlas_root) t.root = p.hash;
  t.nodes[p.hash] = {
    name: p.name,
    kind: p.is_atlas_root ? 'root' : p.is_keystone ? 'keystone' : p.is_notable ? 'notable' : 'small',
    x: round(at.x),
    y: round(at.y),
    icon: p.icon ? p.icon.replace(/\.dds$/, '') : undefined,
    stats: p.stat_text.flatMap((s) => plain(s).split('\n')).filter(Boolean),
    // The unique map nodes cost no point.
    ...(p.is_free ? { free: true } : {}),
  };
}

// Links, once per pair, kept on the tree both ends belong to. `arc` is the
// radius of a curved link: positive bends clockwise from `from` to `to` (the
// SVG sweep flag), negative the other way.
const seen = new Set();
for (const [from, to, spline] of links) {
  const key = from < to ? `${from}-${to}` : `${to}-${from}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const tree = Object.values(trees).find((t) => t.nodes[from] && t.nodes[to]);
  if (!tree) continue;
  const a = placed.get(from);
  const b = placed.get(to);
  // Two nodes on the same orbit of one group are joined along that orbit.
  const sameOrbit = a.group === b.group && a.orbit === b.orbit && a.orbit > 0;
  let arc = 0;
  if (spline) {
    // As Path of Building draws them: the circle's centre sits left of the
    // from -> to direction for a positive spline, so the arc runs
    // anticlockwise. Too short a radius to reach: a straight line.
    const r = radii[Math.abs(spline)];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 2 * r) arc = -Math.sign(spline) * r;
  } else if (sameOrbit) {
    // The short way round: angles grow clockwise from the top.
    let turn = b.angle - a.angle;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn <= -Math.PI) turn += 2 * Math.PI;
    arc = (turn > 0 ? 1 : -1) * radii[a.orbit];
  }
  (tree.links ??= []).push(arc ? [from, to, arc] : [from, to]);
}

const out = {
  source: 'RePoE fork PoE2 export (game files), passive_skill_trees/Atlas.json',
  version,
  built: new Date().toISOString().slice(0, 10),
  trees,
};
await writeFile(OUT, JSON.stringify(out) + '\n');
const counts = Object.entries(trees).map(([id, t]) => `${id} ${Object.keys(t.nodes).length}`);
console.log(`Wrote ${OUT}: version ${version}; ${counts.join(', ')}`);
