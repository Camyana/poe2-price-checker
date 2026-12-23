import { CONDITION_KEYWORDS } from './constants';
import {
  blocks,
  hasContinue,
  insertCondition,
  parseFilter,
  serializeFilter,
  type BlockLine,
  type FilterBlock,
  type FilterDocument,
  type FilterNode,
  type RawChunk,
} from './document';
import { levelledGem } from './gem-names';
import { isItemSoundBlock, isTtsBlock, SOUND_TAG, stripRules } from './generated';
import { baseTypeMatch, classMatch, itemClassOf, rarityMatch } from './item-rules';
import { OVERRIDES_BANNER } from './overrides';
import { applyStyle } from './style';
import { classItem } from './tiers';
import { quote, tokenize } from './tokens';
import { clampVolume, classesOf, MAX_ALERT_VOLUME } from './tts';
import { uniqueBaseClass } from './unique-search';

/**
 * Sounds picked for one item. The picks are kept in the filter itself, as a
 * comment section above its first rule, so they travel with the file and
 * undo like any other edit:
 *
 *   # Your sounds: picked for single items in the loot filter designer…
 *   # @sound "Divine Orb" "sounds/air horn.mp3" 300
 *   # @sound unique "Heavy Belt" alert 6 300
 *
 * A rule plays one sound for everything it catches, so saving writes a
 * "[SOUND]" rule above each rule that shows the item: a copy of that rule,
 * narrowed to the item, with its sound. The item keeps the look of whatever
 * tier it is in, now and after it moves, and a hidden item stays hidden.
 * Like [SAY] rules, the copies come off again when the filter is opened.
 */

/** What a sound is picked for: an item by name, or every unique on a base. */
export interface SoundTarget {
  item: string;
  /** `item` is a base type, and only uniques on it count (a filter can't tell those apart). */
  unique?: boolean;
}

export interface SoundChoice {
  /** A sound file, by its path from the filter folder. */
  file?: string;
  /** One of the game's alert sounds, "1" to "16". Neither: no sound at all. */
  alert?: string;
  /** 0 to 300. */
  volume: number;
}

export type ItemSound = SoundTarget & SoundChoice;

const BAR = OVERRIDES_BANNER[0]!;
const TITLE = '# Your sounds: picked for single items in the loot filter designer, which writes their [SOUND] rules on each save.';
const PICK = /^#\s*@sound\s+(.*)$/;

const sameTarget = (a: SoundTarget, b: SoundTarget) => a.item === b.item && !!a.unique === !!b.unique;

function readPick(line: string): ItemSound | undefined {
  const m = PICK.exec(line);
  if (!m) return undefined;
  const { tokens, quoted } = tokenize(m[1]!);
  const unique = tokens[0] === 'unique' && !quoted[0];
  const [item, what, ...rest] = unique ? tokens.slice(1) : tokens;
  if (!item || what === undefined) return undefined;
  const target: SoundTarget = unique ? { item, unique } : { item };
  const loud = (v: string | undefined) => (v === undefined ? MAX_ALERT_VOLUME : clampVolume(Number(v)));
  const bare = !quoted[unique ? 2 : 1];
  if (bare && what === 'none') return { ...target, volume: MAX_ALERT_VOLUME };
  if (bare && what === 'alert') return /^\d+$/.test(rest[0] ?? '') ? { ...target, alert: rest[0], volume: loud(rest[1]) } : undefined;
  return { ...target, file: what, volume: loud(rest[0]) };
}

function writePick(s: ItemSound): string {
  const what = s.file ? `${quote(s.file, true)} ${clampVolume(s.volume)}` : s.alert ? `alert ${s.alert} ${clampVolume(s.volume)}` : 'none';
  return `# @sound ${s.unique ? 'unique ' : ''}${quote(s.item, true)} ${what}`;
}

/** The section: which chunk of comments it is in, and its lines there (from the bar above the title to the bar below). */
function findSection(doc: FilterDocument): { node: RawChunk; start: number; end: number } | undefined {
  for (const node of doc.nodes) {
    if (node.kind !== 'raw') continue;
    const title = node.lines.indexOf(TITLE);
    if (title < 0) continue;
    let end = title + 1;
    while (end < node.lines.length && PICK.test(node.lines[end]!)) end++;
    if (node.lines[end] === BAR) end++;
    return { node, start: node.lines[title - 1] === BAR ? title - 1 : title, end };
  }
  return undefined;
}

/** Every sound picked for an item, in the order picked. */
export function itemSounds(doc: FilterDocument): ItemSound[] {
  const at = findSection(doc);
  if (!at) return [];
  const out: ItemSound[] = [];
  for (const line of at.node.lines.slice(at.start, at.end)) {
    const pick = readPick(line);
    if (pick && !out.some((o) => sameTarget(o, pick))) out.push(pick);
  }
  return out;
}

export function itemSoundFor(doc: FilterDocument, target: SoundTarget): ItemSound | undefined {
  return itemSounds(doc).find((s) => sameTarget(s, target));
}

function writeSection(doc: FilterDocument, sounds: ItemSound[]): void {
  const at = findSection(doc);
  if (!sounds.length) {
    if (!at) return;
    at.node.lines.splice(at.start, at.end - at.start + (at.node.lines[at.end] === '' ? 1 : 0));
    if (!at.node.lines.length) doc.nodes.splice(doc.nodes.indexOf(at.node), 1);
    return;
  }
  const lines = [BAR, TITLE, ...sounds.map(writePick), BAR];
  if (at) {
    at.node.lines.splice(at.start, at.end - at.start, ...lines);
    return;
  }
  // Above the first rule, and above the banner of "Your overrides" when that opens the filter.
  const first = doc.nodes.findIndex((n) => n.kind === 'block');
  const before = first < 0 ? doc.nodes[doc.nodes.length - 1] : doc.nodes[first - 1];
  if (before?.kind === 'raw') {
    const overrides = before.lines.indexOf(OVERRIDES_BANNER[1]!);
    before.lines.splice(overrides > 0 ? overrides - 1 : before.lines.length, 0, ...lines, '');
  } else {
    doc.nodes.splice(Math.max(first, 0), 0, { kind: 'raw', lines: [...lines, ''] });
  }
}

/** Gives an item a sound of its own, in place of the one it had. */
export function setItemSound(doc: FilterDocument, sound: ItemSound): void {
  const sounds = itemSounds(doc);
  const at = sounds.findIndex((s) => sameTarget(s, sound));
  if (at < 0) sounds.push(sound);
  else sounds[at] = sound;
  writeSection(doc, sounds);
}

/** Back to the sound its tier gives it. */
export function removeItemSound(doc: FilterDocument, target: SoundTarget): boolean {
  const sounds = itemSounds(doc);
  const kept = sounds.filter((s) => !sameTarget(s, target));
  if (kept.length === sounds.length) return false;
  writeSection(doc, kept);
  return true;
}

// ---------------------------------------------------------------------------
// Which rules an item's sound goes on

interface Identity {
  target: SoundTarget;
  /** Its item classes, as far as the filter or the gear list tells. More than one: unsure which. */
  classes: string[];
  /** Gear and uniques: rules that name neither its base nor its class (by rarity, quality, sockets…) can catch it too. */
  gear: boolean;
}

function identityOf(doc: FilterDocument, rules: FilterBlock[], target: SoundTarget): Identity {
  const gem = levelledGem(target.item);
  if (gem) return { target, classes: [gem.itemClass], gear: false };
  const gear = uniqueBaseClass(target.item);
  if (gear) return { target, classes: [gear], gear: true };
  const named = [...classesOf(rules, target.item)];
  const guess = named.length ? undefined : itemClassOf(doc, target.item);
  return { target, classes: guess ? [guess] : named, gear: !!target.unique };
}

/** Whether a rule catches the item: surely, only when something else holds too, or never. */
function catches(block: FilterBlock, { target, classes, gear }: Identity): 'always' | 'maybe' | 'never' {
  const gem = levelledGem(target.item);
  const named = block.lines.some((l) => l.keyword === 'BaseType' && l.operator !== '!' && l.operator !== '!=') || classItem(block) === target.item;
  let sure = true;
  let about = named;
  let conditions = 0;
  for (const line of block.lines) {
    if (!CONDITION_KEYWORDS.has(line.keyword)) continue;
    conditions++;
    if (line.keyword === 'BaseType') {
      if (!baseTypeMatch(line, target.item)) return 'never';
    } else if (line.keyword === 'Class') {
      if (classItem(block) === target.item) continue;
      if (classes.length) {
        if (!classes.some((c) => classMatch(line, c))) return 'never';
        about = true;
        if (!named && !classes.every((c) => classMatch(line, c))) sure = false;
      } else if (!named) return 'never';
      // A rule naming the item by part of its name, for a class nobody else files it under: can't tell.
      else sure = false;
    } else if (line.keyword === 'Rarity' && target.unique) {
      if (!rarityMatch(line, 'Unique')) return 'never';
    } else if ((line.keyword === 'GemLevel' || line.keyword === 'ItemLevel') && gem) {
      if (!holds(line, gem.level)) return 'never';
    } else {
      sure = false;
    }
  }
  if (conditions && !about && !gear) return 'never';
  return sure ? 'always' : 'maybe';
}

/** Whether a number condition holds for `n`. */
function holds(line: BlockLine, n: number): boolean {
  const values = line.values.map(Number);
  switch (line.operator) {
    case '>=': return values.some((v) => n >= v);
    case '>': return values.some((v) => n > v);
    case '<=': return values.some((v) => n <= v);
    case '<': return values.some((v) => n < v);
    case '!':
    case '!=': return !values.includes(n);
    default: return values.includes(n);
  }
}

export interface ItemSoundPlan {
  sound: ItemSound;
  /** Rules that show the item, each of which gets a [SOUND] copy. */
  rules: FilterBlock[];
  /** No rule is sure to catch the item, so it also gets a rule at the end of the filter. */
  atEnd: boolean;
  /** False when the filter hides the item: its sound can't play. */
  plays: boolean;
}

/** Works out, for every item with a sound of its own, which rules show it. */
export function planItemSounds(doc: FilterDocument, sounds: ItemSound[] = itemSounds(doc)): ItemSoundPlan[] {
  if (!sounds.length) return [];
  const rules = blocks(doc).filter((b) => b.enabled && !isTtsBlock(b) && !isItemSoundBlock(b) && !hasContinue(b));
  return sounds.map((sound) => {
    const identity = identityOf(doc, rules, sound);
    const shownBy: FilterBlock[] = [];
    for (const block of rules) {
      const verdict = catches(block, identity);
      if (verdict === 'never') continue;
      if (block.visibility !== 'Hide') shownBy.push(block);
      if (verdict === 'always') return { sound, rules: shownBy, atEnd: false, plays: shownBy.length > 0 };
    }
    return { sound, rules: shownBy, atEnd: true, plays: true };
  });
}

// ---------------------------------------------------------------------------
// Writing the [SOUND] rules

/** The conditions that pick out just this item, as BaseType, Rarity and GemLevel lines. */
function ownConditions(target: SoundTarget, indent: string): BlockLine[] {
  const gem = levelledGem(target.item);
  const line = (keyword: string, value: string, operator?: string, quoted = false): BlockLine => ({ keyword, operator, values: [value], quoted: [quoted], indent });
  // NeverSink's own form for a gem level, which the game matches: BaseType "Uncut Skill Gem" + GemLevel 18.
  if (gem) return [line('BaseType', gem.base, undefined, true), line('GemLevel', String(gem.level))];
  const base = line('BaseType', target.item, '==', true);
  return target.unique ? [base, line('Rarity', 'Unique')] : [base];
}

/** Puts the sound on a rule in place of its own. */
function playSound(block: FilterBlock, sound: SoundChoice): void {
  // The rule's alert stays under a file: "Optional" makes the game fall back to it when the file is gone.
  if (sound.file) applyStyle(block, { customSound: { file: sound.file, volume: sound.volume, optional: true } });
  else applyStyle(block, { customSound: undefined, alertSound: sound.alert ? { id: sound.alert, volume: sound.volume } : 'none' });
}

function soundRule(sound: ItemSound, id: number, source?: FilterBlock): FilterBlock {
  const indent = source?.lines.find((l) => l.keyword)?.indent ?? '\t';
  const own = ownConditions(sound, indent);
  const replaced = new Set(own.map((l) => l.keyword));
  const block: FilterBlock = {
    kind: 'block',
    id,
    visibility: source?.visibility ?? 'Show',
    enabled: true,
    headerComment: ` ${SOUND_TAG} ${sound.unique ? `Unique ${sound.item}` : sound.item} - its own sound${source ? ', copy of the rule below' : ''}`,
    lines: (source?.lines ?? [])
      .filter((l) => l.keyword && !replaced.has(l.keyword))
      .map((l) => ({ ...l, values: [...l.values], quoted: [...l.quoted] })),
    line: source?.line ?? 0,
  };
  // Every line of these the rule had already lets the item through, so one exact line each replaces them.
  for (const line of own) insertCondition(block, line);
  playSound(block, sound);
  return block;
}

/** Puts a [SOUND] rule above each rule in the plan. Returns how many rules it wrote. */
export function insertItemSounds(doc: FilterDocument, plan: ItemSoundPlan[]): number {
  const before = new Map<FilterBlock, FilterBlock[]>();
  const atEnd: FilterBlock[] = [];
  let nextId = -1;
  // A unique's rule goes above its base's: that one would catch the unique too.
  for (const { sound, rules, atEnd: last } of [...plan].sort((a, b) => Number(!!b.sound.unique) - Number(!!a.sound.unique))) {
    for (const rule of rules) before.set(rule, [...(before.get(rule) ?? []), soundRule(sound, nextId--, rule)]);
    if (last) atEnd.push(soundRule(sound, nextId--));
  }
  const out: FilterNode[] = [];
  const push = (rule: FilterBlock) => out.push(rule, { kind: 'raw', lines: [''] });
  for (const node of doc.nodes) {
    if (node.kind === 'block') before.get(node)?.forEach(push);
    out.push(node);
  }
  atEnd.forEach(push);
  doc.nodes = out;
  return -1 - nextId;
}

/** Takes every [SOUND] rule out. The picks stay. */
export function stripItemSounds(doc: FilterDocument): number {
  return stripRules(doc, isItemSoundBlock);
}

/**
 * The filter text as it is saved: any old [SOUND] rules are replaced by
 * fresh ones for where each item is now.
 */
export function withItemSounds(text: string): { text: string; rules: number; items: number } {
  if (!text.includes(TITLE) && !text.includes(SOUND_TAG)) return { text, rules: 0, items: 0 };
  const doc = parseFilter(text);
  stripItemSounds(doc);
  const plan = planItemSounds(doc);
  const rules = insertItemSounds(doc, plan);
  return { text: serializeFilter(doc), rules, items: plan.filter((p) => p.plays).length };
}
