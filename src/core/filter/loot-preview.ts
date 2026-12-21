import { CONDITION_KEYWORDS } from './constants';
import { RARITIES } from './custom-rules';
import { blocks, hasContinue, type BlockLine, type FilterBlock, type FilterDocument } from './document';
import { baseState, currentStrictness, ruleState, stateAt, strictnessMark, type RuleState } from './strictness';
import { readStyle, type FilterStyle } from './style';
import { categoryKey } from './tiers';

/**
 * A sample of loot run through the filter the way the game reads it, to show
 * a player what a strictness level does: which of a typical handful of drops
 * still shows up on the ground. Nothing is changed; other levels are worked
 * out from the rules' strictness marks.
 */

export type DropKind = 'currency' | 'gold' | 'gear' | 'flask' | 'gem' | 'unique' | 'map';

export interface SampleDrop {
  /** What the ground label reads. */
  label: string;
  baseType: string;
  itemClass: string;
  rarity?: (typeof RARITIES)[number];
  kind: DropKind;
  /** Anything else a rule may check, by filter keyword (StackSize, ItemLevel, WaystoneTier, Corrupted…). */
  props?: Record<string, number | boolean>;
}

export interface LootScene {
  id: 'campaign' | 'maps';
  name: string;
  areaLevel: number;
  drops: SampleDrop[];
}

const gear = (label: string, baseType: string, itemClass: string, rarity: SampleDrop['rarity'], props: SampleDrop['props'] = {}): SampleDrop => ({
  label,
  baseType,
  itemClass,
  rarity,
  kind: rarity === 'Unique' ? 'unique' : 'gear',
  props,
});
const currency = (name: string, props: SampleDrop['props'] = {}, itemClass = 'Stackable Currency'): SampleDrop => ({
  label: props.StackSize && Number(props.StackSize) > 1 ? `${props.StackSize}x ${name}` : name,
  baseType: name,
  itemClass,
  kind: 'currency',
  props,
});
const gold = (amount: number): SampleDrop => ({
  label: `${amount} Gold`,
  baseType: 'Gold',
  itemClass: 'Stackable Currency',
  kind: 'gold',
  props: { StackSize: amount },
});

/** A typical spread of drops in a campaign zone (act 3) and in a mid-tier map. */
export const LOOT_SCENES: LootScene[] = [
  {
    id: 'campaign',
    name: 'Campaign',
    areaLevel: 40,
    drops: [
      currency('Exalted Orb'),
      currency('Regal Orb'),
      currency('Orb of Augmentation'),
      currency('Orb of Transmutation'),
      currency('Scroll of Wisdom'),
      gold(900),
      gold(300),
      gold(60),
      gear('Rare Gloves', 'Ringmail Gauntlets', 'Gloves', 'Rare', { BaseArmour: 60, BaseEvasion: 0, BaseEnergyShield: 0, UnidentifiedItemTier: 2 }),
      gear('Rare Bow', 'Recurve Bow', 'Bows', 'Rare', { UnidentifiedItemTier: 2 }),
      gear('Magic Boots', 'Laced Boots', 'Boots', 'Magic', { BaseArmour: 0, BaseEvasion: 50, BaseEnergyShield: 0, UnidentifiedItemTier: 1 }),
      gear('Magic Ring', 'Iron Ring', 'Rings', 'Magic', { UnidentifiedItemTier: 1 }),
      gear('Normal Sword', 'Broadsword', 'One Hand Swords', 'Normal'),
      { label: 'Gargantuan Life Flask', baseType: 'Gargantuan Life Flask', itemClass: 'Life Flasks', rarity: 'Normal', kind: 'flask' },
      { label: 'Uncut Skill Gem (8)', baseType: 'Uncut Skill Gem (Level 8)', itemClass: 'Uncut Skill Gems', kind: 'gem', props: { GemLevel: 8 } },
      gear('Unique Helmet', 'Rusted Greathelm', 'Helmets', 'Unique'),
    ],
  },
  {
    id: 'maps',
    name: 'Maps',
    areaLevel: 75,
    drops: [
      currency('Divine Orb'),
      currency('Exalted Orb'),
      currency('Chaos Orb'),
      currency('Regal Orb'),
      currency('Orb of Augmentation'),
      currency('Orb of Transmutation'),
      currency('Lesser Essence of Abrasion'),
      gold(2500),
      gold(500),
      { label: 'Waystone (Tier 15)', baseType: 'Waystone (Tier 15)', itemClass: 'Waystones', rarity: 'Normal', kind: 'map', props: { WaystoneTier: 15 } },
      { label: 'Waystone (Tier 5)', baseType: 'Waystone (Tier 5)', itemClass: 'Waystones', rarity: 'Normal', kind: 'map', props: { WaystoneTier: 5 } },
      gear('Rare Ring', 'Amethyst Ring', 'Rings', 'Rare', { ItemLevel: 80, UnidentifiedItemTier: 2 }),
      gear('Rare Body Armour', 'Abyssal Cuirass', 'Body Armours', 'Rare', { ItemLevel: 80, UnidentifiedItemTier: 2 }),
      gear('Rare Gloves', 'Adorned Gloves', 'Gloves', 'Rare', { ItemLevel: 75, UnidentifiedItemTier: 1 }),
      gear('Magic Amulet', 'Crimson Amulet', 'Amulets', 'Magic', { ItemLevel: 75, UnidentifiedItemTier: 1 }),
      gear('Magic Boots', 'Adorned Boots', 'Boots', 'Magic', { ItemLevel: 75, UnidentifiedItemTier: 1 }),
      { label: 'Uncut Skill Gem (17)', baseType: 'Uncut Skill Gem (Level 17)', itemClass: 'Uncut Skill Gems', kind: 'gem', props: { GemLevel: 17 } },
      gear('Unique Boots', 'Leather Boots', 'Boots', 'Unique'),
    ],
  },
];

export interface DropResult {
  drop: SampleDrop;
  /** The rule that decides it, if any (none: the game shows it plainly). */
  block?: FilterBlock;
  shown: boolean;
  style: FilterStyle;
}

/** How each rule stands at `level`: marked rules move with the level, the rest stay as they are. */
export function statesAt(doc: FilterDocument, level: number, skip?: (block: FilterBlock) => boolean): Map<FilterBlock, RuleState> {
  const from = currentStrictness(doc);
  const states = new Map<FilterBlock, RuleState>();
  for (const block of blocks(doc)) {
    const mark = skip?.(block) ? undefined : strictnessMark(block);
    states.set(block, mark ? stateAt(baseState(block, from), mark, level) : ruleState(block));
  }
  return states;
}

/** Runs the scene's drops through the filter as it would be at `level`. */
export function previewDrops(doc: FilterDocument, scene: LootScene, level: number, skip?: (block: FilterBlock) => boolean): DropResult[] {
  const states = statesAt(doc, level, skip);
  return scene.drops.map((drop) => dropResult(doc, states, drop, scene.areaLevel));
}

/** Runs one drop through the filter as it stands (each rule as it is now, at the loot level the filter is at). */
export function placeDrop(doc: FilterDocument, drop: SampleDrop, areaLevel: number): DropResult {
  return placeDrops(doc, [drop], areaLevel)[0]!;
}

/** Runs several drops through the filter as it stands, like placeDrop. */
export function placeDrops(doc: FilterDocument, drops: SampleDrop[], areaLevel: number): DropResult[] {
  const states = new Map(blocks(doc).map((b) => [b, ruleState(b)]));
  return drops.map((drop) => dropResult(doc, states, drop, areaLevel));
}

function dropResult(doc: FilterDocument, states: Map<FilterBlock, RuleState>, drop: SampleDrop, areaLevel: number): DropResult {
  const styles: FilterStyle[] = [];
  let decided: FilterBlock | undefined;
  for (const block of blocks(doc)) {
    const state = states.get(block) ?? ruleState(block);
    if (state === 'off' || !matches(block, drop, areaLevel)) continue;
    styles.push(readStyle(block));
    decided = block;
    if (!hasContinue(block)) break;
  }
  const style: FilterStyle = {};
  for (const s of styles) for (const [k, v] of Object.entries(s)) if (v !== undefined) (style as Record<string, unknown>)[k] = v;
  const shown = !decided || states.get(decided) !== 'hide';
  return { drop, block: decided, shown, style };
}

/** Whether every condition of the rule holds for the drop. Conditions the sample can't answer fail. */
export function matches(block: FilterBlock, drop: SampleDrop, areaLevel: number): boolean {
  for (const line of block.lines) {
    if (!line.keyword || !CONDITION_KEYWORDS.has(line.keyword)) continue;
    if (!conditionHolds(line, drop, areaLevel)) return false;
  }
  return true;
}

const NUMBER_DEFAULTS: Record<string, number> = {
  StackSize: 1, Quality: 0, Sockets: 0, Width: 2, Height: 3, DropLevel: 1, GemLevel: 1, WaystoneTier: 0,
  BaseArmour: 0, BaseEvasion: 0, BaseEnergyShield: 0, UnidentifiedItemTier: 0,
};

function conditionHolds(line: BlockLine, drop: SampleDrop, areaLevel: number): boolean {
  const op = line.operator ?? '';
  const values = line.values;
  switch (line.keyword) {
    case 'BaseType':
      return textMatch(op, values, drop.baseType);
    case 'Class':
      return textMatch(op, values, drop.itemClass);
    case 'Rarity':
      return rarityMatch(op, values, drop.rarity ?? 'Normal');
    case 'AreaLevel':
      return numberMatch(op, values, areaLevel);
    case 'ItemLevel':
      return numberMatch(op, values, Number(drop.props?.ItemLevel ?? areaLevel));
  }
  const prop = drop.props?.[line.keyword];
  const first = values[0];
  if (first === 'True' || first === 'False') return (prop === true) === (first === 'True') ? op !== '!' && op !== '!=' : op === '!' || op === '!=';
  if (first !== undefined && /^-?\d+$/.test(first)) {
    const n = typeof prop === 'number' ? prop : NUMBER_DEFAULTS[line.keyword];
    return n !== undefined && numberMatch(op, values, n);
  }
  // Mod, enchantment and other text lists: the samples carry none.
  return false;
}

function textMatch(op: string, values: string[], text: string): boolean {
  const has = op === '==' || op === '!=' ? values.includes(text) : values.some((v) => text.includes(v));
  return op === '!' || op === '!=' ? !has : has;
}

function rarityMatch(op: string, values: string[], rarity: string): boolean {
  const rank = (r: string) => RARITIES.findIndex((x) => x.toLowerCase() === r.toLowerCase());
  const mine = rank(rarity);
  if (op === '!' || op === '!=') return values.every((v) => rank(v) !== mine);
  return values.some((v) => compare(op, mine, rank(v)));
}

function numberMatch(op: string, values: string[], n: number): boolean {
  if (op === '!' || op === '!=') return values.every((v) => Number(v) !== n);
  return values.some((v) => compare(op, n, Number(v)));
}

function compare(op: string, a: number, b: number): boolean {
  switch (op) {
    case '<':
      return a < b;
    case '<=':
      return a <= b;
    case '>':
      return a > b;
    case '>=':
      return a >= b;
    default:
      return a === b;
  }
}

export interface TierVisibility {
  key: string;
  /** Rules of the tier that show at Soft. */
  total: number;
  /** How many of those still show at the level. */
  shown: number;
  /** Tier lists (categoryKey) with something of this tier hidden at the level, in filter order. */
  hiddenLists: string[];
}

/**
 * How much of each parent tier (S, A, B…) a level still shows, counting the
 * tier's rules that show at Soft. `groups` comes from parentTiers().
 */
export function tierVisibility(
  doc: FilterDocument,
  groups: { key: string; rules: FilterBlock[] }[],
  level: number,
  skip?: (block: FilterBlock) => boolean,
): TierVisibility[] {
  const soft = statesAt(doc, 0, skip);
  const at = statesAt(doc, level, skip);
  return groups.map((g) => {
    const base = g.rules.filter((b) => soft.get(b) === 'show');
    const hidden = base.filter((b) => at.get(b) !== 'show');
    return { key: g.key, total: base.length, shown: base.length - hidden.length, hiddenLists: [...new Set(hidden.map(categoryKey))] };
  });
}
