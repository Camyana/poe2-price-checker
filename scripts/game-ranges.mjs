// The current roll ranges of every mod, for the scripts that build the app's
// mod tables.
//
// Those take their mods from Path of Building and CraftedExile, which can lag a
// game patch by days. RePoE's export is made from the game files within hours
// of one and uses the same mod ids, so its numbers go over theirs. Only the
// numbers: which mods exist, where they roll and their weights stay as the
// source has them until it catches up.
const REPO = 'https://raw.githubusercontent.com/repoe-fork/poe2/master';
const NUMBER = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|-?\d+(?:\.\d+)?/g;

/** The export's text as lines, with its keyword links ("[Fire|Fire Damage]", "[Spell]") as the game shows them. */
export const asLines = (text) => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').split('\n').map((l) => l.trim()).filter(Boolean);
const template = (line) => line.replace(NUMBER, '#').toLowerCase();
/** A "(min-max)" or a number as [min, max]; the export writes "10% reduced" ranges the other way round. */
const range = (m) => (m[1] === undefined ? [Number(m[0]), Number(m[0])] : [Number(m[1]), Number(m[2])].sort((a, b) => a - b));
const ranges = (line) => [...line.matchAll(NUMBER)].map(range);

/** `lines` with the numbers of the same lines in `text`; the same array when none differ. */
export function withRanges(lines, text) {
  const fresh = asLines(text);
  let changed = false;
  const out = lines.map((line) => {
    const match = fresh.find((l) => template(l) === template(line));
    const now = match && ranges(match);
    if (!now || JSON.stringify(now) === JSON.stringify(ranges(line))) return line;
    changed = true;
    let i = 0;
    return line.replace(NUMBER, () => {
      const [min, max] = now[i++];
      return min === max ? String(min) : `(${min}-${max})`;
    });
  });
  return changed ? out : lines;
}

async function get(path) {
  const res = await fetch(`${REPO}/${path}`);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.text();
}

/**
 * Puts the game's current numbers on `mods` ({ id, lines }) and says which
 * changed. Without the export the mods stay as they are, with a warning.
 */
export async function updateRanges(mods) {
  try {
    const [version, table] = await Promise.all([get('exported-version.txt'), get('data/mods.json')]);
    const game = JSON.parse(table);
    const changed = [];
    for (const mod of mods) {
      const text = game[mod.id]?.text;
      const lines = text ? withRanges(mod.lines, text) : mod.lines;
      if (lines === mod.lines) continue;
      changed.push(`${mod.id}: ${mod.lines.join(' / ')} -> ${lines.join(' / ')}`);
      mod.lines = lines;
    }
    console.log(`Game export ${version.trim()}: ${changed.length} mods had newer numbers.`);
    for (const line of changed) console.log(`  ${line}`);
  } catch (err) {
    console.warn(`Couldn't read the game's export, so the ranges are the source's own: ${err.message}`);
  }
}
