import {
  blocks,
  findLine,
  hasContinue,
  insertCondition,
  type BlockLine,
  type FilterBlock,
  type FilterDocument,
} from './document';
import { customRuleName, isCustomRule } from './custom-rules';
import { tierName, typeName } from './labels';
import { refuseGemLevelName } from './gem-names';

/**
 * Tier lists: groups of blocks that share an item type. NeverSink-style
 * filters tag each block "$type->currency $tier->a"; other filters are
 * grouped by their first Class value.
 */
export interface TierCategory {
  key: string;
  label: string;
  tiers: FilterBlock[];
}

export function categoryKey(block: FilterBlock): string {
  if (block.type) return block.type;
  const cls = findLine(block, 'Class')?.values[0];
  return cls ? `class:${cls}` : 'other';
}

export function categoryLabel(key: string): string {
  if (key === 'other') return 'Other rules';
  if (key.startsWith('class:')) return key.slice(6);
  return typeName(key);
}

export function tierLabel(block: FilterBlock): string {
  if (block.tier && isCustomRule(block)) return customRuleName(block) || 'My rule';
  if (block.tier) return tierName(block.tier);
  const comment = block.headerComment?.trim();
  return comment ? comment.slice(0, 48) : `Rule at line ${block.line}`;
}

/** The raw tags behind a rule's label, e.g. "$type->currency $tier->a", for a tooltip. */
export function tierTag(block: FilterBlock): string {
  return [block.type && `$type->${block.type}`, block.tier && `$tier->${block.tier}`].filter(Boolean).join(' ');
}

/** Tier lists for currency and other stackable loot, which the designer lists first. */
export function isCurrencyLike(key: string): boolean {
  return /^currency|fragment|splinter|socket|omen|essence|catalyst|emotion|rune|soulcore|soul core|talisman|Stackable Currency/i.test(key);
}

/**
 * Whether `earlier` always catches the item before `block` does: it names
 * the item, comes first, and has no other conditions.
 */
export function shadows(earlier: FilterBlock, block: FilterBlock): boolean {
  return earlier !== block && earlier.enabled && !hasContinue(earlier) && earlier.id < block.id &&
    otherConditions(earlier).length === 0;
}

export function categories(doc: FilterDocument): TierCategory[] {
  const map = new Map<string, TierCategory>();
  for (const block of blocks(doc)) {
    const key = categoryKey(block);
    let cat = map.get(key);
    if (!cat) map.set(key, (cat = { key, label: categoryLabel(key), tiers: [] }));
    cat.tiers.push(block);
  }
  return [...map.values()];
}

/** Base types a block lists by name with "BaseType ==" (or plain BaseType). */
export function baseTypes(block: FilterBlock): string[] {
  return block.lines.filter((l) => l.keyword === 'BaseType').flatMap((l) => l.values);
}

/**
 * Item classes with a single base type, so a rule that names the class names
 * the item. The first class name is the game's: NeverSink's 1.0 filter styles
 * logbooks with only `Class == "Expedition Logbook"`, and that rule catches
 * them in game (Dec 15 2026). Older filters said "Expedition Logbooks".
 */
const ONE_ITEM_CLASSES: { item: string; classes: string[] }[] = [
  { item: 'Expedition Logbook', classes: ['Expedition Logbook', 'Expedition Logbooks'] },
];

const ITEM_BY_CLASS = new Map(ONE_ITEM_CLASSES.flatMap((e) => e.classes.map((c) => [c.toLowerCase(), e.item] as const)));

/** The class names of an item that has a class to itself, the game's first. */
export function oneItemClasses(name: string): string[] | undefined {
  return ONE_ITEM_CLASSES.find((e) => e.item === name)?.classes;
}

const isPositive = (l: { operator?: string }) => l.operator !== '!' && l.operator !== '!=';

/**
 * The one item a rule catches by its Class alone: it names no base type, and
 * every class it allows holds only that item.
 */
export function classItem(block: FilterBlock): string | undefined {
  if (block.lines.some((l) => l.keyword === 'BaseType' && isPositive(l))) return undefined;
  let item: string | undefined;
  for (const line of block.lines) {
    if (line.keyword !== 'Class' || !isPositive(line)) continue;
    for (const value of line.values) {
      const named = ITEM_BY_CLASS.get(value.toLowerCase());
      if (!named || (item && item !== named)) return undefined;
      item = named;
    }
  }
  return item;
}

/** The items a rule names: its base types, or the one item its class stands for. */
export function listedItems(block: FilterBlock): string[] {
  const item = classItem(block);
  return item ? [item] : baseTypes(block);
}

function listsByName(block: FilterBlock, name: string): boolean {
  return block.lines.some((l) => l.keyword === 'BaseType' && isPositive(l) && l.values.includes(name));
}

function listsExactly(block: FilterBlock, name: string): boolean {
  return classItem(block) === name || listsByName(block, name);
}

/** Every block that names the item in a BaseType line (or by its one-item class), in file order. */
export function blocksListing(doc: FilterDocument, name: string): FilterBlock[] {
  return blocks(doc).filter((b) => listsExactly(b, name));
}

/**
 * The block that decides how the item drops at endgame: the first enabled,
 * final (no Continue) block naming it whose other conditions don't exclude
 * it outright. Conditions such as AreaLevel are reported, not evaluated.
 */
export interface ItemPlacement {
  /** The deciding block, if the item is named anywhere. */
  block?: FilterBlock;
  /** Blocks with Continue that name the item and style it first. */
  decorators: FilterBlock[];
  /** Every block that names the item, including disabled and conditional ones. */
  listedIn: FilterBlock[];
  /** Conditions on the deciding block besides Class/BaseType, e.g. "AreaLevel <= 64". */
  conditions: string[];
}

const IGNORED_FOR_PLACEMENT = new Set(['Class', 'BaseType']);

export function placeItem(doc: FilterDocument, name: string, skip?: (block: FilterBlock) => boolean): ItemPlacement {
  const listedIn = blocksListing(doc, name).filter((b) => !skip?.(b));
  const decorators: FilterBlock[] = [];
  let decided: FilterBlock | undefined;
  for (const block of listedIn) {
    if (!block.enabled) continue;
    if (hasContinue(block)) {
      decorators.push(block);
      continue;
    }
    // Prefer a block without leveling-only limits ("AreaLevel <= 64").
    if (!decided && !isLevelingOnly(block)) decided = block;
  }
  decided ??= listedIn.find((b) => b.enabled && !hasContinue(b));
  return { block: decided, decorators, listedIn, conditions: decided ? otherConditions(decided) : [] };
}

/** A rule that stops before endgame ("AreaLevel <= 64"). */
export function isLevelingOnly(block: FilterBlock): boolean {
  const area = findLine(block, 'AreaLevel');
  return !!area && (area.operator === '<=' || area.operator === '<') && Number(area.values[0]) < 65;
}

export function otherConditions(block: FilterBlock): string[] {
  return block.lines
    .filter((l) => l.keyword && !IGNORED_FOR_PLACEMENT.has(l.keyword) && !isActionKeyword(l.keyword))
    .map((l) => [l.keyword, l.operator, ...l.values].filter(Boolean).join(' '));
}

function isActionKeyword(k: string): boolean {
  return k.startsWith('Set') || k.startsWith('Play') || k.includes('Sound') || k === 'MinimapIcon' || k === 'Continue';
}

/**
 * Whether a block can take new base types (it lists items by name, or is a
 * disabled template). A rule by a one-item class takes only its own item,
 * so it says no unless `name` is that item.
 */
export function canReceive(block: FilterBlock, name?: string): boolean {
  const own = classItem(block);
  if (own) return name === own;
  return block.lines.some((l) => l.keyword === 'BaseType' && isPositive(l)) || !block.enabled;
}

/** Whether a Class line's values take in one of these class names. */
function classLineHas(line: BlockLine, classes: string[]): boolean {
  const exact = line.operator === '==' || line.operator === '!=';
  const own = classes.map((c) => c.toLowerCase());
  return line.values.some((v) => own.some((c) => (exact ? c === v.toLowerCase() : c.includes(v.toLowerCase()))));
}

/**
 * Lets an item with a class to itself through a rule's Class lines by adding
 * its class there: a logbook put in a currency tier joins
 * `Class == "Incubators" "Stackable Currency"`, which would never catch it.
 */
function widenClass(block: FilterBlock, name: string): void {
  const classes = oneItemClasses(name);
  if (!classes) return;
  for (const line of block.lines) {
    if (line.keyword !== 'Class' || !isPositive(line) || classLineHas(line, classes)) continue;
    line.values.push(classes[0]!);
    line.quoted.push(true);
    line.raw = undefined;
  }
}

/** Undoes widenClass once the rule no longer names the item: its class leaves the Class lines it shares. */
function narrowClass(block: FilterBlock, name: string): void {
  const classes = oneItemClasses(name);
  if (!classes || listsByName(block, name)) return;
  const own = new Set(classes.map((c) => c.toLowerCase()));
  for (const line of block.lines) {
    if (line.keyword !== 'Class' || !isPositive(line)) continue;
    const keep = line.values.map((v, i) => [v, line.quoted[i] ?? true] as const).filter(([v]) => !own.has(v.toLowerCase()));
    if (!keep.length || keep.length === line.values.length) continue;
    line.values = keep.map((k) => k[0]);
    line.quoted = keep.map((k) => k[1]);
    line.raw = undefined;
  }
}

export interface MoveResult {
  /** Blocks the item was taken out of. */
  removedFrom: FilterBlock[];
  /** Blocks switched off because their last base type moved away. */
  disabled: FilterBlock[];
  /** A block earlier in the file that still catches the item first, if any. */
  shadowedBy?: FilterBlock;
}

/**
 * Moves a base type into `target`, taking it out of every other block in the
 * same tier list (except later Hide fallbacks). Moving into a disabled tier (such as an unused S tier)
 * gives it a BaseType line and switches it on. An item with a class to itself
 * (logbooks) leaves every list, and its class rule is switched off.
 */
export function moveItem(doc: FilterDocument, name: string, target: FilterBlock): MoveResult {
  refuseGemLevelName(name);
  if (!canReceive(target, name)) {
    const own = classItem(target);
    throw new Error(`"${tierLabel(target)}" ${own ? `only catches ${own}` : 'matches by class, not by item name'}.`);
  }
  // An item with a class to itself sits in one tier, whichever list it is in (its own
  // class rule, or a currency tier tiering it by price): it leaves every other list too.
  const anyList = !!oneItemClasses(name);
  const key = categoryKey(target);
  const removedFrom: FilterBlock[] = [];
  const disabled: FilterBlock[] = [];

  const all = blocks(doc);
  const targetIndex = all.indexOf(target);
  for (const [index, block] of all.entries()) {
    if (block === target || !listsExactly(block, name)) continue;
    // A rule by the item's own class holds nothing else and can't let go of it
    // by name: it is switched off, in any tier list, or it would still catch the item.
    const byClass = classItem(block) === name;
    if (byClass ? !block.enabled : !anyList && categoryKey(block) !== key) continue;
    // Later Hide tiers are strictness fallbacks ("hide everything not shown above"): keep them.
    if (index > targetIndex && block.visibility === 'Hide' && block.enabled) continue;
    // Leave leveling-only rules alone when moving an endgame tier, and vice versa.
    if (isLevelingOnly(block) !== isLevelingOnly(target)) continue;
    removeBaseType(block, name);
    removedFrom.push(block);
    if (byClass || baseTypes(block).length === 0) {
      if (!byClass) block.lines = block.lines.filter((l) => l.keyword !== 'BaseType');
      block.enabled = false;
      disabled.push(block);
    }
  }

  if (classItem(target) !== name) addBaseType(target, name);
  target.enabled = true;

  const first = placeItem(doc, name).block;
  return { removedFrom, disabled, shadowedBy: first && first !== target ? first : undefined };
}

export function removeBaseType(block: FilterBlock, name: string): void {
  let removed = false;
  for (const line of block.lines) {
    if (line.keyword !== 'BaseType') continue;
    const index = line.values.indexOf(name);
    if (index === -1) continue;
    line.values.splice(index, 1);
    line.quoted.splice(index, 1);
    line.raw = undefined;
    removed = true;
  }
  if (removed) narrowClass(block, name);
}

export function addBaseType(block: FilterBlock, name: string): void {
  refuseGemLevelName(name);
  widenClass(block, name);
  const line = block.lines.find((l) => l.keyword === 'BaseType' && l.operator !== '!' && l.operator !== '!=');
  if (!line) {
    const indent = block.lines.find((l) => l.keyword)?.indent ?? '\t';
    insertCondition(block, { keyword: 'BaseType', operator: '==', values: [name], quoted: [true], indent });
    return;
  }
  if (line.values.includes(name)) return;
  line.values.push(name);
  line.quoted.push(true);
  // Keep the list alphabetical, as most generated filters do.
  const order = line.values.map((v, i) => [v, line.quoted[i]!] as const).sort((a, b) => a[0].localeCompare(b[0]));
  line.values = order.map((o) => o[0]);
  line.quoted = order.map((o) => o[1]);
  line.raw = undefined;
}

/**
 * Every distinct base type named anywhere in the filter, with its tier list.
 * The player's overrides stand first in the file but are no list of their own,
 * so an item keeps the list the filter has it in.
 */
export function namedItems(doc: FilterDocument): Map<string, string> {
  const out = new Map<string, string>();
  const isPick = (b: FilterBlock) => b.type === 'overrides' && isCustomRule(b);
  const all = blocks(doc);
  for (const block of [...all.filter((b) => !isPick(b)), ...all.filter(isPick)]) {
    for (const name of listedItems(block)) if (!out.has(name)) out.set(name, categoryKey(block));
  }
  return out;
}
