import type { Box, OcrLine } from '../mods/reveal';

/**
 * Island Rumours: hovering an Uncharted Waters node on the Atlas shows a
 * panel ("Use a logbook to chart the area") with a few one-line rumours,
 * such as "It's dry at least..." or "Origin of the fall...". Each hints at
 * the Grand Expedition island a Logbook charts there. The screen check reads
 * the panel and says what each rumour leads to. Pure logic; OCR and drawing
 * live in src/main/reveal-overlay.ts and src/renderer/reveal/.
 */

/** How good the island is, best first: conquestcapped.com's 1.0 tier list. */
export type RumourTier = 'S' | 'A' | 'B' | 'C' | 'D';

export interface Rumour {
  /** As the panel words it, without the trailing dots. */
  text: string;
  /** The Grand Expedition island it leads to. */
  island: string;
  /** What it's for, in a few words: the tag's headline. */
  reward: string;
  /** One line more on what you find there. */
  detail: string;
  tier: RumourTier;
}

/**
 * Every rumour, best tier first. (Dec 20 2026: from conquestcapped.com's
 * Expedition rumour tier list for 1.0, updated Dec 12 2026, checked against
 * mobalytics.gg's Grand Expeditions guide.) Rumours and islands can change
 * with a patch: a rumour missing here is shown as not recognised.
 */
export const RUMOURS: readonly Rumour[] = [
  { text: 'Fallen Stars', island: 'Moor of the Fallen Skies', reward: 'Runestones', detail: 'Buffed Runic Remnants, one with 10 runes', tier: 'S' },
  { text: 'Unknown Ruins', island: 'Exhumed Ruins', reward: 'Free Logbook reveal', detail: 'Blast all 3 leylines to open a Precursor Tower', tier: 'S' },
  { text: 'Origin of the Fall', island: 'Obscure Island', reward: 'Olroth boss', detail: "Drops the Shattered Triskelion, maybe Olroth's Resolve", tier: 'S' },
  { text: 'End of the Circle', island: 'Sprawling Jungle', reward: 'Medved boss', detail: 'Medved, the Fallen Seer: a boss worth farming', tier: 'A' },
  { text: 'Endless Cliffs', island: 'Craggy Peninsula', reward: 'Rarity + Rogue Exiles', detail: 'More item rarity and extra Rogue Exiles', tier: 'A' },
  { text: 'Sulphite!', island: 'Scorched Cay', reward: 'Item rarity', detail: 'More rarity, and a hidden boss to free for Sulphite', tier: 'A' },
  { text: 'Bleak and Awful', island: 'Barren Atoll', reward: 'Extra Strongboxes', detail: "Some buried, some in a Smuggler's Den", tier: 'A' },
  { text: 'Reflective Waters', island: 'The Fractured Lake', reward: 'Ring base', detail: 'Unique map with a special ring base at the end', tier: 'A' },
  { text: 'A Good Fellow', island: 'Moment of Zen', reward: 'Random unique', detail: 'The Nameless Seer gives you a unique item', tier: 'A' },
  { text: 'Crazed Chieftain', island: 'The Jade Isles', reward: 'Lineage gem chance', detail: "Boss may drop Rakiata's Flow; the map fails on death", tier: 'A' },
  { text: 'Cold as Ice', island: 'Frigid Bluffs', reward: 'Old-style Expedition', detail: 'Vaal relics add buffs; frozen bosses, for strong builds', tier: 'B' },
  { text: 'Something Fishy', island: 'Bleached Shoals', reward: 'Amulets', detail: 'Clam chests with Pearlescent Amulets (elemental res)', tier: 'B' },
  { text: 'Warm but Risky', island: 'Grazed Prairie', reward: 'XP, Beyond, hoards', detail: 'Azmeri wisps with experience, Beyond and hoards', tier: 'B' },
  { text: "It's Dry at Least", island: 'Sloughed Gully', reward: "Woodman's Lockers", detail: 'Locker chests guarded by stronger monsters', tier: 'B' },
  { text: 'Nothing to Drink', island: 'Stagnant Basin', reward: 'Oil derricks', detail: 'Derricks that set off large explosions', tier: 'B' },
  { text: 'All that Glitters', island: 'Castaway', reward: 'Gold', detail: 'Unique map with a large amount of gold', tier: 'B' },
  { text: 'The Last to Fall', island: 'Mournful Cliffside', reward: 'Vorana boss', detail: 'Needed for the quest; later only for her drops', tier: 'C' },
  { text: 'Wild Roaming Free', island: 'Lush Isle', reward: 'Experience', detail: 'Coalesced Corruption and totems; good for levelling', tier: 'C' },
  { text: 'Almost Paradise', island: 'Untainted Paradise', reward: 'Experience, no loot', detail: 'Extra experience but no item drops', tier: 'C' },
  { text: 'Stardrinker', island: 'Secluded Temple', reward: 'Uhtred boss', detail: 'Small chance at the Drained Mana Rune', tier: 'D' },
];

/** One line of the rumour list as read off the screen. */
export interface RumourRow {
  /** The line as the OCR read it. */
  text: string;
  box: Box;
  /** The rumour it is. Undefined when it can't be told: see `maybe`. */
  rumour?: Rumour;
  /** Told by its last word alone (the rest was unreadable): a good guess, not a sure match. */
  guessed?: boolean;
  /** No sure match, but its last word fits these rumours. */
  maybe?: Rumour[];
}

/** The rumour panel found on screen. */
export interface RumourPanel {
  rows: RumourRow[];
  /** Where the panel's text starts and ends across the screen: its tags go beside it. */
  left: number;
  right: number;
}

/** Lowercase letters and digits only: OCR splits and joins words. */
function squash(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur.push(Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Whether `text` reads as `word` give or take `slack` letters. */
function near(text: string, word: string, slack: number): boolean {
  return editDistance(squash(text), word) <= slack;
}

const KEYS = RUMOURS.map((r) => ({ rumour: r, key: squash(r.text), last: squash(r.text.split(' ').pop() ?? '') }));

/**
 * The rumours are written in a handwriting font that Windows OCR reads
 * badly (Dec 20 2026, a real panel: "It's dry at least..." came back as
 * "Its at least...", "Origin of the fall..." as "OriQiw of fall...", "End
 * of the circle..." as "Eu( of doe circle..."). The list is short, so the
 * closest rumour by letters wins when it is close enough and clearly closer
 * than the next one. Those three were 0.21 to 0.33 of their length away,
 * the next closest 0.67 or more.
 */
const MAX_DISTANCE = 0.5;
const MIN_LEAD = 0.2;

/**
 * Which rumour a line of the panel is. When the letters don't settle it, the
 * last word often survives the OCR ("fall...", "circle..."): one rumour
 * ending that way is a guess, several are listed as `maybe`. That needs the
 * line to end in the rumour's dots, which the OCR keeps.
 */
export function matchRumour(text: string): Pick<RumourRow, 'rumour' | 'guessed' | 'maybe'> {
  const key = squash(text);
  if (key.length < 3) return {};
  const ranked = KEYS.map((k) => ({ ...k, d: editDistance(k.key, key) / k.key.length })).sort((a, b) => a.d - b.d);
  const [best, next] = ranked;
  if (best && best.d <= MAX_DISTANCE && (!next || next.d - best.d >= MIN_LEAD)) return { rumour: best.rumour };
  // Only a line that ends in the rumour's dots: "UNCHARTED WATERS" isn't "Reflective Waters".
  if (!/[.…]\s*$/.test(text)) return {};
  const words = text.split(/\s+/).map(squash).filter((w) => w.length >= 4);
  const last = words[words.length - 1];
  if (!last) return {};
  const ending = KEYS.filter((k) => k.last.length >= 4 && editDistance(k.last, last) <= (last.length >= 6 ? 1 : 0)).map((k) => k.rumour);
  if (ending.length === 1) return { rumour: ending[0], guessed: true };
  return ending.length ? { maybe: ending } : {};
}

/** The panel's "ISLAND RUMOURS" heading, in the plain font: it reads cleanly. */
function isHeading(line: OcrLine): boolean {
  const key = squash(line.text);
  return key.includes('rumour') || key.includes('rumor') || near(line.text, 'islandrumours', 3);
}

/** "UNCHARTED WATERS", the panel's title, over the heading. */
function isTitle(line: OcrLine): boolean {
  return near(line.text, 'unchartedwaters', 3);
}

/** "REQUIRES:" and the Logbook it names: the list ends above them. */
function isListEnd(line: OcrLine): boolean {
  return near(line.text, 'requires', 2) || near(line.text, 'expeditionlogbook', 3);
}

const centre = (b: Box) => b.x + b.width / 2;

/**
 * Finds the rumour panel in OCR lines (anywhere on screen) and matches each
 * of its rows. The rows are the lines under the "ISLAND RUMOURS" heading (or,
 * if that was missed, the title), roughly centred under it, down to
 * "REQUIRES:". Without either, two or more lines that match rumours and sit
 * centred one under the other are taken as the list. Undefined when there is
 * no panel.
 */
export function findRumourPanel(lines: readonly OcrLine[]): RumourPanel | undefined {
  const heading = lines.find(isHeading);
  const anchor = heading ?? lines.find(isTitle);
  let rows = anchor ? rowsUnder(anchor, lines) : alignedMatches(lines);
  // Under the title, the misread heading comes first: the list starts at the first rumour.
  if (!heading) rows = rows.slice(Math.max(0, rows.findIndex((r) => r.rumour || r.maybe)));
  if (!rows.length) return undefined;
  if (!rows.some((r) => r.rumour || r.maybe) && !heading) return undefined;
  if (!anchor && rows.filter((r) => r.rumour).length < 2) return undefined;
  // The panel's text: the rows, heading, title, "Use a logbook..." and "Requires" lines.
  const top = Math.min(...rows.map((r) => r.box.y), anchor?.y ?? Infinity);
  const bottom = Math.max(...rows.map((r) => r.box.y + r.box.height));
  const height = median(rows.map((r) => r.box.height));
  const mid = anchor ? centre(anchor) : median(rows.map((r) => centre(r.box)));
  const reach = Math.max(...rows.map((r) => r.box.width), anchor?.width ?? 0) + height * 4;
  const panel = lines.filter(
    (l) => l.y >= top - height * 6 && l.y <= bottom + height * 5 && Math.abs(centre(l) - mid) <= reach / 2,
  );
  const boxes = [...panel, ...rows.map((r) => r.box)];
  return {
    rows,
    left: Math.min(...boxes.map((b) => b.x)),
    right: Math.max(...boxes.map((b) => b.x + b.width)),
  };
}

/** The lines under the heading, centred under it, down to "REQUIRES:" (or a few rows down). */
function rowsUnder(anchor: OcrLine, lines: readonly OcrLine[]): RumourRow[] {
  const size = anchor.height;
  const below = lines
    .filter((l) => l !== anchor && l.y > anchor.y + anchor.height / 2 && Math.abs(centre(l) - centre(anchor)) <= Math.max(anchor.width, size * 12))
    .sort((a, b) => a.y - b.y);
  const end = below.find(isListEnd);
  const reach = end ? end.y : anchor.y + anchor.height + size * 14;
  const rows: RumourRow[] = [];
  for (const line of below) {
    if (line.y >= reach) break;
    // The heading was missed and the title anchors: skip "Use a logbook...", the heading's own row.
    if (isHeading(line) || isTitle(line) || near(line.text, 'usealogbooktochartthearea', 6)) continue;
    // Scraps of the panel's frame.
    if (squash(line.text).length < 3) continue;
    rows.push({ text: line.text, box: boxOf(line), ...matchRumour(line.text) });
  }
  return rows;
}

/** No heading read: the longest run of rumour matches centred one under the other. */
function alignedMatches(lines: readonly OcrLine[]): RumourRow[] {
  const matched = lines
    .map((l) => ({ line: l, ...matchRumour(l.text) }))
    .filter((m) => m.rumour && !m.guessed)
    .sort((a, b) => a.line.y - b.line.y);
  let best: typeof matched = [];
  for (const first of matched) {
    const run = [first];
    for (const m of matched) {
      const last = run[run.length - 1]!;
      if (m.line.y <= last.line.y) continue;
      const size = Math.max(m.line.height, last.line.height);
      if (m.line.y - last.line.y > size * 4) break;
      if (Math.abs(centre(m.line) - centre(first.line)) <= size * 3) run.push(m);
    }
    if (run.length > best.length) best = run;
  }
  return best.map((m) => ({ text: m.line.text, box: boxOf(m.line), rumour: m.rumour }));
}

function boxOf(line: OcrLine): Box {
  return { x: line.x, y: line.y, width: line.width, height: line.height };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
