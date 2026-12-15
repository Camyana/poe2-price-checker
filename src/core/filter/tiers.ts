import {
  blocks,
  findLine,
  hasContinue,
  insertCondition,
  type FilterBlock,
  type FilterDocument,
} from './document';
import { customRuleName, isCustomRule } from './custom-rules';
import { tierName, typeName } from './labels';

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
 * the item. NeverSink's 1.0 filter styles logbooks with only
 * `Class == "Expedition Logbook"` (Dec 15 2026); older filters said "Expedition Logbooks".
 */
const ONE_ITEM_CLASSES: Record<string, string> = {
  'expedition logbook': 'Expedition Logbook',
  'expedition logbooks': 'Expedition Logbook',
};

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
      const named = ONE_ITEM_CLASSES[value.toLowerCase()];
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

function listsExactly(block: FilterBlock, name: string): boolean {
  return classItem(block) === name || block.lines.some(
    (l) => l.keyword === 'BaseType' && isPositive(l) && l.values.includes(name),
  );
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

export function placeItem(doc: FilterDocument, name: string): ItemPlacement {
  const listedIn = blocksListing(doc, name);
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

function isLevelingOnly(block: FilterBlock): boolean {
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
  if (name !== undefined && !classLetsThrough(block, name)) return false;
  return block.lines.some((l) => l.keyword === 'BaseType' && isPositive(l)) || !block.enabled;
}

/**
 * Whether a rule's Class lines let the item through. Only answered for items
 * whose class is known (a one-item class such as logbooks): a logbook named
 * in a currency tier with `Class == "Stackable Currency"` would never show.
 */
function classLetsThrough(block: FilterBlock, name: string): boolean {
  const own = Object.keys(ONE_ITEM_CLASSES).filter((c) => ONE_ITEM_CLASSES[c] === name);
  if (!own.length) return true;
  return block.lines.every((l) => {
    if (l.keyword !== 'Class') return true;
    const exact = l.operator === '==' || l.operator === '!=';
    const hit = l.values.some((v) => own.some((c) => (exact ? c === v.toLowerCase() : c.includes(v.toLowerCase()))));
    return isPositive(l) ? hit : !hit;
  });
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
 * gives it a BaseType line and switches it on.
 */
export function moveItem(doc: FilterDocument, name: string, target: FilterBlock): MoveResult {
  if (!canReceive(target, name)) {
    const own = classItem(target);
    const why = own
      ? `only catches ${own}`
      : classLetsThrough(target, name) ? 'matches by class, not by item name' : `is for another class of item than ${name}`;
    throw new Error(`"${tierLabel(target)}" ${why}.`);
  }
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
    if (byClass ? !block.enabled : categoryKey(block) !== key) continue;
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
  for (const line of block.lines) {
    if (line.keyword !== 'BaseType') continue;
    const index = line.values.indexOf(name);
    if (index === -1) continue;
    line.values.splice(index, 1);
    line.quoted.splice(index, 1);
    line.raw = undefined;
  }
}

export function addBaseType(block: FilterBlock, name: string): void {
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

/** Every distinct base type named anywhere in the filter, with its tier list. */
export function namedItems(doc: FilterDocument): Map<string, string> {
  const out = new Map<string, string>();
  for (const block of blocks(doc)) {
    for (const name of listedItems(block)) if (!out.has(name)) out.set(name, categoryKey(block));
  }
  return out;
}
