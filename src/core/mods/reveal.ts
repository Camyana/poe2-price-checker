import { extractNumbers } from '../item/parser';
import { lineRanges, ModDatabase, modTemplate } from './mod-db';
import type { AbyssLord, AffixType, ModEntry } from './types';

/**
 * The Well of Souls reveal screen: three desecrated options you can't copy.
 * We OCR the screen, group the text into options, and find each option's
 * mod and tier here. Pure logic; OCR and drawing live in src/main.
 */

/** One OCR'd word, in screen pixels. */
export interface OcrWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One OCR'd line, in screen pixels. */
export interface OcrLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Its words, left to right, when the OCR gave them (older fixtures have none). */
  words?: OcrWord[];
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Splits OCR lines by whether their centre lies inside one of `rects`. The
 * screen check passes the app's own windows that sit over the game (price
 * overlay, campaign guide, tier checker): their text is never part of the
 * game's page, and an item name in one would read as a reward row.
 */
export function splitLinesByRects(lines: OcrLine[], rects: readonly Box[]): { kept: OcrLine[]; covered: OcrLine[] } {
  const kept: OcrLine[] = [];
  const covered: OcrLine[] = [];
  for (const line of lines) {
    const cx = line.x + line.width / 2;
    const cy = line.y + line.height / 2;
    const inside = rects.some((r) => cx >= r.x && cx < r.x + r.width && cy >= r.y && cy < r.y + r.height);
    (inside ? covered : kept).push(line);
  }
  return { kept, covered };
}

export interface RevealOption {
  /** The option's text as one string (its OCR lines joined). */
  text: string;
  box: Box;
}

export interface RevealMatch {
  text: string;
  box: Box;
  /** The cleaned stat text we matched. */
  modText?: string;
  type?: AffixType;
  /** Best guess. When the roll fits two tiers (ranges overlap), tierMax is the other one. */
  tier?: number;
  tierMax?: number;
  tierCount?: number;
  modLevel?: number;
  lord?: AbyssLord;
  desecratedOnly?: boolean;
  /** 0-100 within the tier range, when the tier is certain. */
  rollPercent?: number;
  /** 'matched' (exact), 'fuzzy' (OCR text corrected), 'out-of-range' or 'unknown'. */
  status: 'matched' | 'fuzzy' | 'out-of-range' | 'unknown';
}

export interface RevealResult {
  options: RevealMatch[];
  /** What the tier counts are based on: the item you last checked, or a guess from the options. */
  baseLabel: string;
  baseGuessed: boolean;
}

/** Text on the reveal screen that is never an option. */
const CHROME = /^(the well of souls|confirm|reroll|reveal|lurking creature)$/i;

/** OCR quirks: small caps and the game font produce these. */
export function cleanOcr(text: string): string {
  return text
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    // Digits misread as letters when next to digits or %.
    .replace(/(?<=\d)[oO](?=[\d%\s]|$)/g, '0')
    .replace(/(?<=\s|^|[+-])[oO](?=\d)/g, '0')
    .replace(/(?<=\d)[lI|](?=\s*[\d%])/g, '1')
    .replace(/(?<=\s|^|[+-])[lI|](?=\d)/g, '1')
    .replace(/(\d)\s*%/g, '$1%')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Groups OCR lines into options. Lines of one option sit close together;
 * a bigger vertical gap starts the next option.
 */
export function groupRevealOptions(lines: OcrLine[]): RevealOption[] {
  const useful = lines
    .map((l) => ({ ...l, text: cleanOcr(l.text) }))
    .filter((l) => l.text.length > 3 && !CHROME.test(l.text))
    .sort((a, b) => a.y - b.y);
  if (!useful.length) return [];
  const lineHeight = median(useful.map((l) => l.height)) || 20;

  const groups: (typeof useful)[] = [];
  for (const line of useful) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    // A wrapped line starts within ~0.9 line heights of the previous one's bottom.
    if (prev && line.y - (prev.y + prev.height) < lineHeight * 0.9) last!.push(line);
    else groups.push([line]);
  }
  return groups.map((g) => {
    const x = Math.min(...g.map((l) => l.x));
    const y = Math.min(...g.map((l) => l.y));
    const right = Math.max(...g.map((l) => l.x + l.width));
    const bottom = Math.max(...g.map((l) => l.y + l.height));
    return { text: g.map((l) => l.text).join(' '), box: { x, y, width: right - x, height: bottom - y } };
  });
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Levenshtein distance, capped: returns cap + 1 once it is clearly further. */
function distance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Mods whose (joined) wording matches the option, allowing a few OCR mistakes. */
function findCandidates(db: ModDatabase, text: string): { mods: ModEntry[]; fuzzy: boolean } {
  const template = modTemplate(text);
  const exact = db.data.mods.filter((m) => joinedTemplate(m) === template);
  if (exact.length) return { mods: exact, fuzzy: false };
  const cap = Math.max(2, Math.floor(template.length * 0.12));
  let best = cap + 1;
  let mods: ModEntry[] = [];
  for (const m of db.data.mods) {
    const d = distance(template, joinedTemplate(m), cap);
    if (d < best) {
      best = d;
      mods = [m];
    } else if (d === best && d <= cap) mods.push(m);
  }
  return { mods: best <= cap ? mods : [], fuzzy: true };
}

const joinedCache = new WeakMap<ModEntry, string>();
function joinedTemplate(m: ModEntry): string {
  let t = joinedCache.get(m);
  if (t === undefined) {
    t = modTemplate(m.lines.join(' '));
    joinedCache.set(m, t);
  }
  return t;
}

function fitsValues(mod: ModEntry, values: number[]): boolean {
  const ranges = mod.lines.flatMap(lineRanges);
  return ranges.length === values.length && ranges.every(([min, max], i) => values[i]! >= min && values[i]! <= max);
}

/**
 * Base tags to count tiers with. Uses the item you last checked when the
 * options can roll on it; otherwise picks the base type most options roll on.
 */
export function chooseRevealBase(
  db: ModDatabase,
  candidates: ModEntry[][],
  lastItem?: { baseType: string; itemClass: string },
): { tags: Set<string>; label: string; guessed: boolean } {
  const rolls = (tags: Set<string>) => candidates.filter((c) => c.some((m) => db.spawnWeight(m, tags) > 0)).length;
  const known = candidates.filter((c) => c.length).length;
  if (lastItem) {
    const base = db.resolveBase(lastItem.baseType, lastItem.itemClass);
    if (known && rolls(base.tags) === known) return { tags: base.tags, label: base.name, guessed: false };
  }
  let best: { tags: Set<string>; label: string; score: number } | null = null;
  const seenTypes = new Set<string>();
  for (const base of Object.values(db.data.bases)) {
    const key = `${base.type}|${base.sub ?? ''}`;
    if (seenTypes.has(key)) continue;
    seenTypes.add(key);
    const tags = new Set(base.tags);
    const score = rolls(tags);
    if (!best || score > best.score) best = { tags, label: base.sub ? `${base.type} (${base.sub})` : base.type, score };
  }
  return best ? { tags: best.tags, label: best.label, guessed: true } : { tags: new Set(), label: 'unknown base', guessed: true };
}

/** Matches each reveal option to a mod and tier. */
export function matchRevealOptions(
  db: ModDatabase,
  options: RevealOption[],
  lastItem?: { baseType: string; itemClass: string },
): RevealResult {
  options = options.map((o) => ({ ...o, text: cleanOcr(o.text) }));
  const found = options.map((o) => findCandidates(db, o.text));
  const base = chooseRevealBase(db, found.map((f) => f.mods), lastItem);

  const matches = options.map((option, i): RevealMatch => {
    const { mods, fuzzy } = found[i]!;
    if (!mods.length) return { text: option.text, box: option.box, status: 'unknown' };
    const values = extractNumbers(option.text);
    const rollable = mods.filter((m) => db.spawnWeight(m, base.tags) > 0);
    const pool = rollable.length ? rollable : mods;
    const fitting = pool.filter((m) => fitsValues(m, values)).sort((a, b) => b.level - a.level);
    const pick = fitting[0] ?? pool.sort((a, b) => b.level - a.level)[0]!;
    const family = db.family(pick, base.tags);
    const tierOf = (m: ModEntry) => family.tiers.indexOf(m) + 1;
    const tiers = fitting.map(tierOf).filter((t) => t > 0);
    const tier = tiers.length ? Math.min(...tiers) : tierOf(pick);
    const tierMax = tiers.length > 1 ? Math.max(...tiers) : undefined;
    let rollPercent: number | undefined;
    if (fitting.length === 1) {
      const ranges = pick.lines.flatMap(lineRanges).filter(([a, b]) => b > a);
      const vals = pick.lines.flatMap(lineRanges).map((r, j) => [r, values[j]!] as const).filter(([[a, b]]) => b > a);
      if (ranges.length) {
        rollPercent = Math.round((vals.reduce((s, [[a, b], v]) => s + (v - a) / (b - a), 0) / vals.length) * 100);
      }
    }
    return {
      text: option.text,
      box: option.box,
      modText: pick.lines.join(' / '),
      type: pick.type,
      tier,
      tierMax,
      tierCount: family.tiers.length,
      modLevel: pick.level,
      lord: pick.lord,
      desecratedOnly: pick.desecrated || undefined,
      rollPercent,
      status: !fitting.length ? 'out-of-range' : fuzzy ? 'fuzzy' : 'matched',
    };
  });
  return { options: matches, baseLabel: base.label, baseGuessed: base.guessed };
}
