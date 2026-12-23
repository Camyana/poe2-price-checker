import { blocks, formatLine, parseRuleLine, setEnabled, setVisibility, type BlockLine, type FilterBlock, type FilterDocument } from './document';

/**
 * Strictness: NeverSink's filter comes in seven levels, from Soft (shows
 * almost everything) to Uber Plus Strict (only top drops). All seven files
 * hold the same rules in the same order; a level only switches rules off
 * ("#Show", commented out) or turns them into Hide. Which rules, and from
 * which level, is written on each rule's header:
 *
 *   Show # %D3 $type->ut->rare $tier->gear2b …   switched off above level 3
 *   Show # %H2 $type->currency $tier->supplymagic  hidden above level 2
 *   Show # %DS3 / %HS3 …                           the same, one level later
 *
 * So the slider works on any NeverSink or FilterBlade filter: it reads the
 * marks and moves each rule to where that level puts it, keeping every other
 * edit (styles, moved items, custom rules) as it is.
 */
export const STRICTNESS_LEVELS = [
  { id: 0, key: '0-SOFT', name: 'Soft', hint: 'Shows almost everything. New players, early campaign.' },
  { id: 1, key: '1-REGULAR', name: 'Regular', hint: 'Shows most useful items.' },
  { id: 2, key: '2-SEMI-STRICT', name: 'Semi-Strict', hint: 'Hides common junk. A good default.' },
  { id: 3, key: '3-STRICT', name: 'Strict', hint: 'Endgame: valuable items only.' },
  { id: 4, key: '4-VERY-STRICT', name: 'Very Strict', hint: 'Only high-value items.' },
  { id: 5, key: '5-UBER-STRICT', name: 'Uber Strict', hint: 'Only very high-value items.' },
  { id: 6, key: '6-UBER-PLUS-STRICT', name: 'Uber Plus Strict', hint: 'Only top-tier drops. Fast mapping.' },
] as const;

export type StrictnessLevel = (typeof STRICTNESS_LEVELS)[number]['id'];
export const MAX_STRICTNESS = 6;

/** How a level treats one rule. */
export type RuleState = 'show' | 'off' | 'hide';

export interface StrictnessMark {
  /** "off" switches the rule off, "hide" turns it into Hide. */
  action: 'off' | 'hide';
  /** The rule changes at every level above this one. */
  above: number;
}

const MARK = /(?:^|\s)%(DS|HS|D|H)(\d+)(?=\s|$)/;

/** The strictness mark on a rule's header, if it has one. */
export function strictnessMark(block: FilterBlock): StrictnessMark | undefined {
  const m = MARK.exec(block.headerComment ?? '');
  if (!m) return undefined;
  const n = Number(m[2]);
  const action = m[1]!.startsWith('D') ? 'off' : 'hide';
  // The "S" marks kick in one level later than the plain ones (checked against all seven files of 1.0.0a).
  return { action, above: m[1]!.endsWith('S') ? n + 1 : n };
}

export function ruleState(block: FilterBlock): RuleState {
  if (!block.enabled) return 'off';
  return block.visibility === 'Hide' ? 'hide' : 'show';
}

/**
 * Where a level puts a rule, given the state it has at the lowest level.
 * A rule that is off stays off: "hide" marks only touch rules that show.
 */
export function stateAt(base: RuleState, mark: StrictnessMark | undefined, level: number): RuleState {
  if (!mark || level <= mark.above || base === 'off') return base;
  if (mark.action === 'off') return 'off';
  return base === 'show' ? 'hide' : base;
}

/**
 * The state a rule would have at Soft, worked out from its state now.
 * At a level its mark has not reached yet, what it is now is its own
 * (including edits made in the designer or on FilterBlade). Past that, the
 * level put it there, so it shows at Soft, unless a "%base=off/hide" note
 * on its header says otherwise (written when the slider moves a rule that
 * was off or hidden on purpose past its mark, and taken off on the way back).
 */
export function baseState(block: FilterBlock, level: number): RuleState {
  const now = ruleState(block);
  const mark = strictnessMark(block);
  if (!mark || level <= mark.above) return now;
  const noted = BASE_NOTE.exec(block.headerComment ?? '')?.[1] as RuleState | undefined;
  if (noted) return noted;
  if (mark.action === 'off') return 'show';
  return now === 'hide' ? 'show' : now;
}

const BASE_NOTE = /\s%base=(show|off|hide)\b/;

/** Adds, changes or (with undefined) removes the "%base=" note on a rule's header. */
function noteBase(block: FilterBlock, base: RuleState | undefined): void {
  const comment = block.headerComment ?? '';
  const stripped = comment.replace(BASE_NOTE, '');
  const next = base ? `${stripped} %base=${base}` : stripped;
  if (next === comment) return;
  block.headerComment = next;
  if (block.rawHeader !== undefined) {
    const at = block.rawHeader.indexOf('#');
    if (at !== -1) block.rawHeader = block.rawHeader.slice(0, at + 1) + next;
  }
}

/** Whether the filter carries strictness marks (NeverSink or FilterBlade made). */
export function hasStrictness(doc: FilterDocument): boolean {
  return blocks(doc).some((b) => strictnessMark(b));
}

const TYPE_LINE = /^(#\s*TYPE:\s*)(\S.*?)\s*$/;

/** The level written in the filter's "# TYPE:" header line. */
export function declaredStrictness(doc: FilterDocument): number | undefined {
  for (const line of headerLines(doc)) {
    const m = TYPE_LINE.exec(line);
    if (!m) continue;
    const n = /^(\d)-/.exec(m[2]!)?.[1];
    if (n !== undefined && Number(n) <= MAX_STRICTNESS) return Number(n);
    const byName = STRICTNESS_LEVELS.find((l) => l.key.slice(2) === m[2]!.toUpperCase());
    if (byName) return byName.id;
  }
  return undefined;
}

/**
 * The filter's level: its "# TYPE:" line, else the lowest level that fits
 * how its marked rules stand (an "off" mark that has fired means the level
 * is above it; one that has not means it is at or below it).
 */
export function currentStrictness(doc: FilterDocument): number {
  const declared = declaredStrictness(doc);
  if (declared !== undefined) return declared;
  let low = 0;
  let high = MAX_STRICTNESS;
  for (const block of blocks(doc)) {
    const mark = strictnessMark(block);
    if (!mark || mark.action !== 'off' || mark.above >= MAX_STRICTNESS) continue;
    if (block.enabled) high = Math.min(high, mark.above);
    else low = Math.max(low, mark.above + 1);
  }
  return Math.min(low, high);
}

/** The comment lines above the first rule. */
function headerLines(doc: FilterDocument): string[] {
  const first = doc.nodes[0];
  return first?.kind === 'raw' ? first.lines : [];
}

/** Writes the level into the "# TYPE:" header line, when the filter has one. */
export function setDeclaredStrictness(doc: FilterDocument, level: number): void {
  const lines = headerLines(doc);
  const at = lines.findIndex((l) => TYPE_LINE.test(l));
  if (at === -1) return;
  lines[at] = lines[at]!.replace(TYPE_LINE, `$1${STRICTNESS_LEVELS[level]!.key}`);
}

// ---------------------------------------------------------------------------
// Moving rules between states

/** Sound, beam and minimap lines: a hidden rule keeps them as "#~" comments. */
const LOUD = /^(PlayAlertSound|PlayAlertSoundPositional|CustomAlertSound|CustomAlertSoundOptional|PlayEffect|MinimapIcon)$/;
const STASHED = /^(\s*)#~/;

/**
 * Puts a rule in a state. Hiding a rule tucks its sound, beam and minimap
 * icon away as "#~" comment lines (NeverSink's hidden rules have none), and
 * showing it again brings them back, so sliding up and down loses nothing.
 */
export function setRuleState(block: FilterBlock, state: RuleState): void {
  if (ruleState(block) === state) return;
  if (state === 'off') {
    setEnabled(block, false);
    return;
  }
  setEnabled(block, true);
  if (state === 'hide') {
    showOrHide(block, 'Hide');
    block.lines = block.lines.map((line) => (LOUD.test(line.keyword) ? stash(line) : line));
  } else {
    showOrHide(block, 'Show');
    block.lines = block.lines.map(unstash);
  }
}

/** Swaps the header's Show/Hide word, keeping the rest of the line as written. */
function showOrHide(block: FilterBlock, visibility: 'Show' | 'Hide'): void {
  const raw = block.rawHeader;
  setVisibility(block, visibility);
  if (raw !== undefined) block.rawHeader = raw.replace(/^(\s*)(Show|Hide|Minimal)/, `$1${visibility}`);
}

function stash(line: BlockLine): BlockLine {
  const text = line.raw ?? formatLine(line);
  const body = text.slice(line.indent.length);
  return { keyword: '', values: [], quoted: [], indent: '', raw: `${line.indent}#~${body}` };
}

function unstash(line: BlockLine): BlockLine {
  if (line.keyword || !line.raw || !STASHED.test(line.raw)) return line;
  const indent = STASHED.exec(line.raw)![1]!;
  const parsed = parseRuleLine(indent + line.raw.slice(indent.length + 2));
  return parsed && LOUD.test(parsed.keyword) ? parsed : line;
}

/** The rule as it is once shown: a hidden rule's tucked-away sound, beam and minimap lines are back. A copy, for reading. */
export function asShown(block: FilterBlock): FilterBlock {
  return block.visibility === 'Hide' ? { ...block, lines: block.lines.map(unstash) } : block;
}

/** Runs an edit to a rule's sound, beam or minimap icon. On a hidden rule the result stays tucked away, so it counts once the rule shows. */
export function editAsShown(block: FilterBlock, change: () => void): void {
  const tuck = block.visibility === 'Hide' && !block.lines.some((l) => LOUD.test(l.keyword));
  if (tuck) block.lines = block.lines.map(unstash);
  change();
  if (tuck) block.lines = block.lines.map((line) => (LOUD.test(line.keyword) ? stash(line) : line));
}

export interface StrictnessChange {
  block: FilterBlock;
  from: RuleState;
  to: RuleState;
}

/**
 * What moving the filter to `level` would change. `skip` leaves rules out
 * (the build settings own the campaign gear rules).
 */
export function strictnessChanges(
  doc: FilterDocument,
  level: number,
  skip?: (block: FilterBlock) => boolean,
): StrictnessChange[] {
  const from = currentStrictness(doc);
  const changes: StrictnessChange[] = [];
  for (const block of blocks(doc)) {
    if (skip?.(block)) continue;
    const mark = strictnessMark(block);
    if (!mark) continue;
    const now = ruleState(block);
    const to = stateAt(baseState(block, from), mark, level);
    if (to !== now) changes.push({ block, from: now, to });
  }
  return changes;
}

/** Moves the filter to a strictness level and records it in its header. */
export function applyStrictness(
  doc: FilterDocument,
  level: number,
  skip?: (block: FilterBlock) => boolean,
): StrictnessChange[] {
  const from = currentStrictness(doc);
  const changes: StrictnessChange[] = [];
  for (const block of blocks(doc)) {
    if (skip?.(block)) continue;
    const mark = strictnessMark(block);
    if (!mark) continue;
    const now = ruleState(block);
    const base = baseState(block, from);
    const to = stateAt(base, mark, level);
    if (to !== now) {
      setRuleState(block, to);
      changes.push({ block, from: now, to });
    }
    // Past its mark a rule's own state can't be told from the level's, so note it when it isn't "show".
    noteBase(block, level > mark.above && base !== 'show' ? base : undefined);
  }
  setDeclaredStrictness(doc, level);
  return changes;
}

/** How many rules show, are off and hide, counting only marked rules. */
export function strictnessCounts(doc: FilterDocument): Record<RuleState, number> {
  const counts: Record<RuleState, number> = { show: 0, off: 0, hide: 0 };
  for (const block of blocks(doc)) if (strictnessMark(block)) counts[ruleState(block)]++;
  return counts;
}
