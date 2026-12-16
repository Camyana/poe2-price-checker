import {
  blocks,
  hasContinue,
  parseFilter,
  serializeFilter,
  type BlockLine,
  type FilterBlock,
  type FilterDocument,
  type FilterNode,
} from './document';
import { parentTierOf, type ParentTier } from './parent-tiers';
import { classItem, otherConditions } from './tiers';

/**
 * Spoken item names ("TTS"): sound clips in the PoE2 filter folder named
 * after an item, e.g. "Chayula_s Catalyst.mp3" (apostrophes written as
 * underscores, so the name is safe inside a quoted filter string).
 *
 * A rule can only play one sound, and tier rules list dozens of items, so an
 * item gets its own clip through a "[SAY]" rule: a copy of the rule the item
 * lands on, narrowed to that one item, with CustomAlertSound in place of the
 * alert. It sits directly above the rule it copies, so it fires exactly when
 * that rule would have played a sound. Items whose rule is silent or hidden
 * stay that way.
 */

/**
 * The volume a CustomAlertSound line can give: 0 to 300; with no number the
 * game plays a custom sound at 100 (Dec 16 2026, pathofexile.com/item-filter/about).
 */
export const MAX_ALERT_VOLUME = 300;

/** A volume the game takes: a whole number from 0 to 300 (300 when it isn't a number). */
export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return MAX_ALERT_VOLUME;
  return Math.min(MAX_ALERT_VOLUME, Math.max(0, Math.round(volume)));
}

/** Audio files the game accepts for CustomAlertSound. */
export const TTS_EXTENSIONS = ['.mp3', '.wav'];

/** Header tag of generated rules. Matches the spoken filters made before the designer wrote them, so those are recognised too. */
export const TTS_TAG = '[SAY]';
const TTS_HEADER = /^\s*\[SAY\]\s/;

export function isTtsClipFile(file: string): boolean {
  const lower = file.toLowerCase();
  return TTS_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** "Chayula_s Catalyst.mp3" -> "Chayula's Catalyst". */
export function clipItemName(file: string): string {
  return file.replace(/\.[^.]+$/, '').replace(/_/g, "'").trim();
}

/** Clips starting with "_" ("_Woah Jackpot.mp3") are reactions, not item names. */
export function isReactionClip(file: string): boolean {
  return file.startsWith('_');
}

/** Lower-case letters and digits only, so "Zarokh's Reliquary Key: Against…" matches its file name. */
export function itemKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export interface TtsClip {
  file: string;
  /** The item the clip names: the filter's or trade site's spelling when one matches. */
  item: string;
  /** False when no known item has this name (an item from an older league, a typo…). */
  known: boolean;
}

export interface ClipMatch {
  /** Item-name clips, A to Z by item. */
  clips: TtsClip[];
  /** Reaction clips ("_Woah Jackpot.mp3"), which name no item. */
  reactions: string[];
}

/**
 * Pairs clip files with item names. `known` is every item name the filter or
 * the trade site knows; a clip matches the one with the same letters and
 * digits, which fixes apostrophes, colons and case.
 */
export function matchClips(files: string[], known: Iterable<string>): ClipMatch {
  const byKey = new Map<string, string>();
  for (const name of known) {
    const key = itemKey(name);
    if (key && !byKey.has(key)) byKey.set(key, name);
  }
  const clips: TtsClip[] = [];
  const reactions: string[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    if (!isTtsClipFile(file)) continue;
    if (isReactionClip(file)) {
      reactions.push(file);
      continue;
    }
    const derived = clipItemName(file);
    const match = byKey.get(itemKey(derived));
    const item = match ?? derived;
    // Two files for one item (an .mp3 and a .wav): the first one listed wins.
    if (seen.has(item)) continue;
    seen.add(item);
    clips.push({ file, item, known: !!match });
  }
  clips.sort((a, b) => a.item.localeCompare(b.item));
  reactions.sort((a, b) => a.localeCompare(b));
  return { clips, reactions };
}

export function isTtsBlock(block: FilterBlock): boolean {
  return TTS_HEADER.test(block.headerComment ?? '');
}

// ---------------------------------------------------------------------------
// Which rules an item lands on

/**
 * Whether a block can match the item by its BaseType lines: "==" lists it,
 * a plain BaseType line contains part of its name, and no "!=" line rules it
 * out. Blocks that match by Class alone are not considered, unless the class
 * holds only this item (logbooks, see classItem).
 *
 * `classes` are the item classes other rules file the item under. A block
 * that only matches part of the name ("Rune" in "The Runebinder's Alloy")
 * must also allow one of them, or it is a different kind of item.
 */
export function blockMatchesItem(block: FilterBlock, item: string, classes?: ReadonlySet<string>): boolean {
  if (classItem(block) === item) return true;
  if (classes?.size && !listsExactly(block, item) && !classAllows(block, classes)) return false;
  let positive = 0;
  for (const line of block.lines) {
    if (line.keyword !== 'BaseType') continue;
    const op = line.operator;
    if (op === '!' || op === '!=') {
      if (line.values.some((v) => (op === '!=' ? v === item : item.includes(v)))) return false;
      continue;
    }
    positive++;
    const hit = op === '==' ? line.values.includes(item) : line.values.some((v) => item.includes(v));
    if (!hit) return false;
  }
  return positive > 0;
}

function listsExactly(block: FilterBlock, item: string): boolean {
  return block.lines.some((l) => l.keyword === 'BaseType' && l.operator === '==' && l.values.includes(item));
}

/** Whether the block's Class lines let through an item of one of these classes. */
function classAllows(block: FilterBlock, classes: ReadonlySet<string>): boolean {
  for (const line of block.lines) {
    if (line.keyword !== 'Class' || line.operator === '!' || line.operator === '!=') continue;
    const exact = line.operator === '==';
    const ok = [...classes].some((c) => line.values.some((v) => (exact ? c === v : c.includes(v))));
    if (!ok) return false;
  }
  return true;
}

/** The classes of the rules that list the item by its exact name. */
function classesOf(rules: FilterBlock[], item: string): Set<string> {
  const out = new Set<string>();
  for (const block of rules) {
    if (!listsExactly(block, item)) continue;
    for (const line of block.lines) {
      if (line.keyword === 'Class' && line.operator !== '!' && line.operator !== '!=') line.values.forEach((v) => out.add(v));
    }
  }
  return out;
}

export type TtsStatus =
  /** At least one rule that shows it plays a sound: the clip replaces it. */
  | 'spoken'
  /** Would be spoken, but turned off for this item. */
  | 'muted'
  /** Would be spoken, but spoken names are off for its whole tier (S, A…). */
  | 'tierOff'
  /** The rules that show it play no alert sound. */
  | 'quiet'
  /** The filter hides it. */
  | 'hidden'
  /** No rule names it (it falls through to a rule by class). */
  | 'unlisted';

export interface TtsPlanEntry {
  item: string;
  file: string;
  status: TtsStatus;
  /**
   * Rules that get a spoken copy (several when the item has conditional
   * tiers, e.g. by stack size). For a muted item: the rules that would;
   * for 'tierOff', the rules on tiers that are switched off.
   */
  rules: FilterBlock[];
  /** The first rule that always catches the item, when there is one. */
  decidedBy?: FilterBlock;
}

/** The alert a rule plays: the line, its volume, and the custom file if it is one. */
function alertOf(block: FilterBlock): { line: BlockLine; volume?: string; file?: string } | undefined {
  let found: { line: BlockLine; volume?: string; file?: string } | undefined;
  for (const line of block.lines) {
    const k = line.keyword;
    if (k !== 'PlayAlertSound' && k !== 'PlayAlertSoundPositional' && k !== 'CustomAlertSound' && k !== 'CustomAlertSoundOptional') continue;
    const first = line.values[0];
    if (!first || first === 'None' || (k.startsWith('Custom') && first === '')) {
      found = undefined;
      continue;
    }
    found = { line, volume: line.values[1], file: k.startsWith('Custom') ? first : undefined };
  }
  return found;
}

/**
 * Works out, for every clip, which rules would play it. Walks the filter top
 * to bottom: every visible rule that names the item and plays a sound gets a
 * spoken copy, until a rule with no other conditions catches the item for good.
 */
export interface TtsOptions {
  /** Parent tiers (see parent-tiers.ts) whose rules keep their own alert sounds. */
  offTiers?: ReadonlySet<ParentTier>;
  /**
   * The volume every spoken name plays at (0 to 300, clamped). Missing: each
   * plays at its tier's alert volume, 300 when the tier gives none.
   */
  volume?: number;
}

export function planTts(
  doc: FilterDocument,
  clips: TtsClip[],
  muted: ReadonlySet<string> = new Set(),
  options: TtsOptions = {},
): TtsPlanEntry[] {
  const offTiers = options.offTiers ?? new Set<ParentTier>();
  const tierOff = (block: FilterBlock) => {
    const tier = offTiers.size ? parentTierOf(block) : undefined;
    return !!tier && offTiers.has(tier);
  };
  const rules = blocks(doc).filter((b) => b.enabled && !isTtsBlock(b) && !hasContinue(b));
  const unconditional = new Map(rules.map((b) => [b, otherConditions(b).length === 0]));
  return clips.map(({ item, file }) => {
    const spokenRules: FilterBlock[] = [];
    let shown = false;
    let decidedBy: FilterBlock | undefined;
    const classes = classesOf(rules, item);
    for (const block of rules) {
      if (!blockMatchesItem(block, item, classes)) continue;
      if (block.visibility !== 'Hide') {
        shown = true;
        const alert = alertOf(block);
        // A rule that already plays this very clip needs no copy.
        if (alert && alert.file !== file) spokenRules.push(block);
      }
      if (unconditional.get(block)) {
        decidedBy = block;
        break;
      }
    }
    let status: TtsStatus;
    // Rules on a switched-off tier keep their own sound; the item speaks on the rest.
    const onTiers = spokenRules.filter((b) => !tierOff(b));
    let listed = onTiers;
    if (onTiers.length) status = muted.has(item) ? 'muted' : 'spoken';
    else if (spokenRules.length) {
      status = 'tierOff';
      listed = spokenRules;
    } else if (shown) status = 'quiet';
    else if (decidedBy) status = 'hidden';
    else status = 'unlisted';
    return { item, file, status, rules: listed, decidedBy };
  });
}

// ---------------------------------------------------------------------------
// Writing and removing [SAY] rules

/**
 * A copy of `source` that matches only `item` and plays `file` instead of its
 * alert, at `volume` (0 to 300) or else at the alert's own volume.
 */
export function spokenCopy(source: FilterBlock, item: string, file: string, id: number, volume?: number): FilterBlock {
  const alert = alertOf(source)!;
  const indent = source.lines.find((l) => l.keyword)?.indent ?? '\t';
  const lines: BlockLine[] = [];
  let baseTypeDone = false;
  for (const line of source.lines) {
    if (!line.keyword) continue; // stray comments stay with the original
    if (line.keyword === 'BaseType') {
      // Every positive BaseType line already matches the item, so one exact line replaces them all.
      if (line.operator === '!' || line.operator === '!=' || baseTypeDone) continue;
      baseTypeDone = true;
      lines.push({ keyword: 'BaseType', operator: '==', values: [item], quoted: [true], indent: line.indent });
      continue;
    }
    if (line === alert.line) {
      const loudness = volume === undefined ? (alert.volume ?? String(MAX_ALERT_VOLUME)) : String(clampVolume(volume));
      lines.push({ keyword: 'CustomAlertSound', values: [file, loudness], quoted: [true, false], indent: line.indent || indent });
      continue;
    }
    if (/^(PlayAlertSound|PlayAlertSoundPositional|CustomAlertSound|CustomAlertSoundOptional)$/.test(line.keyword)) continue;
    lines.push({ ...line, values: [...line.values], quoted: [...line.quoted] });
  }
  if (!baseTypeDone) {
    // A rule by the item's one-item class names no base type: say which item the copy is for.
    const after = lines.map((l) => l.keyword).lastIndexOf('Class') + 1;
    lines.splice(after, 0, { keyword: 'BaseType', operator: '==', values: [item], quoted: [true], indent });
  }
  return {
    kind: 'block',
    id,
    visibility: source.visibility,
    enabled: true,
    headerComment: ` ${TTS_TAG} ${item} - spoken copy of the rule below`,
    lines,
    line: source.line,
  };
}

/** Takes every [SAY] rule out (with the blank line written after it). Returns how many. */
export function stripTts(doc: FilterDocument): number {
  const out: FilterNode[] = [];
  let removed = 0;
  let dropBlank = false;
  for (const node of doc.nodes) {
    if (node.kind === 'block' && isTtsBlock(node)) {
      removed++;
      dropBlank = true;
      continue;
    }
    if (dropBlank && node.kind === 'raw' && node.lines[0]?.trim() === '') {
      const rest = node.lines.slice(1);
      if (rest.length) out.push({ kind: 'raw', lines: rest });
    } else {
      out.push(node);
    }
    dropBlank = false;
  }
  doc.nodes = out;
  return removed;
}

/** Puts a [SAY] rule above each rule in the plan. Returns how many rules it wrote. */
export function insertTts(doc: FilterDocument, plan: TtsPlanEntry[], volume?: number): number {
  const before = new Map<FilterBlock, FilterBlock[]>();
  let nextId = -1;
  // Copies above one rule follow the clip order (A to Z), so the output is stable.
  for (const entry of plan) {
    if (entry.status !== 'spoken') continue;
    for (const rule of entry.rules) {
      const list = before.get(rule) ?? [];
      list.push(spokenCopy(rule, entry.item, entry.file, nextId--, volume));
      before.set(rule, list);
    }
  }
  if (!before.size) return 0;
  const out: FilterNode[] = [];
  let written = 0;
  for (const node of doc.nodes) {
    const copies = node.kind === 'block' ? before.get(node) : undefined;
    if (copies) {
      for (const copy of copies) {
        out.push(copy, { kind: 'raw', lines: [''] });
        written++;
      }
    }
    out.push(node);
  }
  doc.nodes = out;
  return written;
}

export interface SpokenFilter {
  text: string;
  /** [SAY] rules written. */
  rules: number;
  /** Items that speak. */
  items: number;
}

/**
 * The filter text as it would be saved with spoken names: any old [SAY]
 * rules are replaced by fresh ones for the current tiers.
 */
export function withTts(
  text: string,
  clips: TtsClip[],
  muted: ReadonlySet<string> = new Set(),
  options: TtsOptions = {},
): SpokenFilter {
  const doc = parseFilter(text);
  stripTts(doc);
  const plan = planTts(doc, clips, muted, options);
  const rules = insertTts(doc, plan, options.volume);
  return { text: serializeFilter(doc), rules, items: plan.filter((p) => p.status === 'spoken').length };
}

/** The filter text without any [SAY] rules. */
export function withoutTts(text: string): string {
  const doc = parseFilter(text);
  return stripTts(doc) ? serializeFilter(doc) : text;
}
