import { blocks, hasContinue, type BlockLine, type FilterBlock, type FilterDocument } from './document';
import { RARITIES } from './custom-rules';
import { classItem } from './tiers';

/**
 * Every rule an item can land on, not just the ones that name it: rules by
 * class, rarity, item level, mod tier… The filter is read top to bottom like
 * the game does, until a rule is sure to catch the item.
 */

export type ItemRarity = (typeof RARITIES)[number];

export interface ItemRule {
  block: FilterBlock;
  /** "always": nothing left to check, the item stops here (unless the rule has Continue). */
  match: 'always' | 'maybe';
  /** What must also hold for the rule to catch it, in plain English. */
  conditions: string[];
  /** Whether the rule names the item itself (BaseType, or a class that holds only this item). */
  named: boolean;
  /**
   * A rule about this item rather than a property it might roll: it names
   * the item in a short list and checks nothing about the drop beyond
   * rarity, class, area level or stack size (its tier, a rule of your own).
   * Rules like "best bases with 27%+ quality" or "mod tier 5+, good bases"
   * name it too, but only among dozens of bases, for a lucky roll.
   */
  specific: boolean;
  /** A Continue rule: it adds its style, then the game keeps looking. */
  continues: boolean;
}

export interface ItemRulesOptions {
  /** The item's class ("Sceptres"); unknown classes leave Class lines as conditions. */
  itemClass?: string;
  /** Only this rarity; unset leaves Rarity lines as conditions. */
  rarity?: ItemRarity;
  /** Where it drops, as an area level range: [65, 83] for maps, [1, 64] for the campaign. */
  area?: [number, number];
  /** Rules to skip (the designer passes its generated spoken-name rules). */
  skip?: (block: FilterBlock) => boolean;
}

/** A rule naming more bases than this is a general list (a tier of bases), not about one item. */
const SPECIFIC_MAX_BASES = 40;

/** Conditions that depend only on what the item is, decided here. */
const IDENTITY = new Set(['BaseType', 'Class', 'Rarity']);

/** Whether a BaseType line lets this item through. */
export function baseTypeMatch(line: BlockLine, item: string): boolean {
  const op = line.operator;
  const has = op === '==' || op === '!=' ? line.values.includes(item) : line.values.some((v) => item.includes(v));
  return op === '!' || op === '!=' ? !has : has;
}

/** Whether a Class line lets this item class through. */
export function classMatch(line: BlockLine, cls: string): boolean {
  const op = line.operator;
  const has = op === '==' || op === '!=' ? line.values.includes(cls) : line.values.some((v) => cls.includes(v));
  return op === '!' || op === '!=' ? !has : has;
}

/** Whether a Rarity line lets this rarity through. */
export function rarityMatch(line: BlockLine, rarity: ItemRarity): boolean {
  const rank = (r: string) => RARITIES.findIndex((x) => x.toLowerCase() === r.toLowerCase());
  const mine = rank(rarity);
  const op = line.operator ?? '==';
  if (op === '!' || op === '!=') return line.values.every((v) => rank(v) !== mine);
  return line.values.some((v) => {
    const r = rank(v);
    if (op === '<') return mine < r;
    if (op === '<=') return mine <= r;
    if (op === '>') return mine > r;
    if (op === '>=') return mine >= r;
    return mine === r;
  });
}

export function itemRules(doc: FilterDocument, item: string, options: ItemRulesOptions = {}): ItemRule[] {
  const out: ItemRule[] = [];
  for (const block of blocks(doc)) {
    if (!block.enabled || options.skip?.(block)) continue;
    let fits = true;
    let named = false;
    const conditions: string[] = [];
    for (const line of block.lines) {
      const k = line.keyword;
      if (!k || isAction(k)) continue;
      if (k === 'BaseType') {
        if (!baseTypeMatch(line, item)) fits = false;
        else if (line.operator !== '!' && line.operator !== '!=') named = true;
      } else if (k === 'Class') {
        if (options.itemClass) {
          if (!classMatch(line, options.itemClass)) fits = false;
        } else {
          conditions.push(describeCondition(line));
        }
      } else if (k === 'Rarity') {
        if (options.rarity) {
          if (!rarityMatch(line, options.rarity)) fits = false;
        } else {
          conditions.push(describeCondition(line));
        }
      } else if (k === 'AreaLevel' && options.area) {
        const verdict = rangeTest(line, options.area);
        if (verdict === 'never') fits = false;
        else if (verdict === 'some') conditions.push(describeCondition(line));
      } else {
        conditions.push(describeCondition(line));
      }
      if (!fits) break;
    }
    if (!fits) continue;
    // A rule by a class that holds only this item (logbooks) names it as surely as a BaseType line.
    if (classItem(block) === item) named = true;
    const continues = hasContinue(block);
    const match = conditions.length ? 'maybe' : 'always';
    const bases = block.lines.filter((l) => l.keyword === 'BaseType' && l.operator !== '!' && l.operator !== '!=').reduce((n, l) => n + l.values.length, 0);
    const specific =
      named &&
      bases <= SPECIFIC_MAX_BASES &&
      block.lines.every((l) => !l.keyword || isAction(l.keyword) || IDENTITY.has(l.keyword) || l.keyword === 'AreaLevel' || l.keyword === 'StackSize');
    out.push({ block, match, conditions, named, specific, continues });
    if (match === 'always' && !continues) break;
  }
  return out;
}

/** Whether a number condition holds for every, some or no value in [lo, hi]. */
function rangeTest(line: BlockLine, [lo, hi]: [number, number]): 'all' | 'some' | 'never' {
  const n = Number(line.values[0]);
  if (!Number.isFinite(n)) return 'some';
  const test = (x: number) => {
    switch (line.operator) {
      case '>=': return x >= n;
      case '>': return x > n;
      case '<=': return x <= n;
      case '<': return x < n;
      case '!':
      case '!=': return !line.values.map(Number).includes(x);
      default: return line.values.map(Number).includes(x);
    }
  };
  let yes = 0;
  for (let x = lo; x <= hi; x++) if (test(x)) yes++;
  return yes === 0 ? 'never' : yes === hi - lo + 1 ? 'all' : 'some';
}

function isAction(k: string): boolean {
  return k.startsWith('Set') || k.startsWith('Play') || k.includes('Sound') || k === 'MinimapIcon' || k === 'Continue' || k === 'DisableDropSound' || k === 'EnableDropSound';
}

/**
 * The class an item belongs to ("Sceptres" for Rattling Sceptre): the only
 * class the rules naming it allow, else the class whose name ends the
 * item's name. Undefined when neither says.
 */
export function itemClassOf(doc: FilterDocument, item: string): string | undefined {
  const named = new Set<string>();
  const all = new Set<string>();
  for (const block of blocks(doc)) {
    const lists = block.lines.some((l) => l.keyword === 'BaseType' && l.operator === '==' && l.values.includes(item));
    for (const line of block.lines) {
      if (line.keyword !== 'Class' || line.operator === '!' || line.operator === '!=') continue;
      for (const v of line.values) {
        all.add(v);
        if (lists) named.add(v);
      }
    }
  }
  if (named.size === 1) return [...named][0];
  const words = item.toLowerCase().split(/\s+/);
  const fits = (cls: string) => {
    const tail = singular(cls).toLowerCase().split(/\s+/);
    return tail.length <= words.length && tail.every((w, i) => words[words.length - tail.length + i] === w);
  };
  const pool = named.size ? [...named] : [...all];
  return pool.filter(fits).sort((a, b) => b.length - a.length)[0] ?? [...all].filter(fits).sort((a, b) => b.length - a.length)[0];
}

function singular(cls: string): string {
  if (/staves$/i.test(cls)) return cls.replace(/staves$/i, 'staff');
  if (/ies$/i.test(cls)) return cls.replace(/ies$/i, 'y');
  return cls.replace(/s$/i, '');
}

// ---------------------------------------------------------------------------
// Plain English

const NAMES: Record<string, string> = {
  ItemLevel: 'item level',
  AreaLevel: 'area level',
  DropLevel: 'base level',
  Quality: 'quality',
  Sockets: 'sockets',
  StackSize: 'stack size',
  GemLevel: 'gem level',
  WaystoneTier: 'waystone tier',
  UnidentifiedItemTier: 'mod tier (unidentified)',
  BaseArmour: 'base armour',
  BaseEvasion: 'base evasion',
  BaseEnergyShield: 'base energy shield',
  Width: 'width',
  Height: 'height',
};

const FLAGS: Record<string, [string, string]> = {
  Corrupted: ['corrupted', 'not corrupted'],
  TwiceCorrupted: ['twice corrupted', 'not twice corrupted'],
  Mirrored: ['mirrored', 'not mirrored'],
  Identified: ['identified', 'unidentified'],
  AnyEnchantment: ['enchanted', 'not enchanted'],
  IsVaalUnique: ['a Vaal unique', 'not a Vaal unique'],
};

function list(values: string[], word = 'or'): string {
  if (values.length <= 1) return values[0] ?? '';
  if (values.length > 4) return `${values.slice(0, 3).join(', ')} ${word} ${values.length - 3} more`;
  return `${values.slice(0, -1).join(', ')} ${word} ${values[values.length - 1]}`;
}

/** "ItemLevel >= 82" → "item level 82+"; "Corrupted False" → "not corrupted". */
export function describeCondition(line: BlockLine): string {
  const k = line.keyword;
  const op = line.operator;
  const v = line.values;
  if (FLAGS[k]) {
    const yes = /^true$/i.test(v[0] ?? 'true');
    return FLAGS[k]![yes === (op !== '!=' && op !== '!') ? 0 : 1];
  }
  if (k === 'Rarity') {
    const r = v.map((x) => x.toLowerCase());
    if (op === '>=') return `${r[0]} or better`;
    if (op === '<=') return `${r[0]} or worse`;
    if (op === '<') return `below ${r[0]}`;
    if (op === '>') return `above ${r[0]}`;
    if (op === '!' || op === '!=') return `not ${list(r)}`;
    return list(r);
  }
  if (k === 'Class') return `${op === '!' || op === '!=' ? 'not ' : ''}${list(v)}`;
  if (k === 'BaseType') return `${op === '!' || op === '!=' ? 'not ' : ''}${list(v)}`;
  if (k === 'HasExplicitMod' || k === 'HasEnchantment') {
    const count = op && /^\d/.test(v[0] ?? '') ? v.shift() : undefined;
    const mods = list(v.filter((x) => x.length > 1));
    const n = count ? ` (${op}${count})` : '';
    return mods ? `has mod ${mods}${n}` : `${count ?? ''}${op === '>=' ? '+' : ''} explicit mods`.trim();
  }
  const name = NAMES[k] ?? k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const n = v[0] ?? '';
  const unit = k === 'Quality' ? '%' : '';
  switch (op) {
    case '>=': return `${name} ${n}${unit}+`;
    case '>': return `${name} over ${n}${unit}`;
    case '<=': return `${name} up to ${n}${unit}`;
    case '<': return `${name} under ${n}${unit}`;
    case '!':
    case '!=': return `${name} not ${list(v)}`;
    default: return `${name} ${list(v)}${unit}`;
  }
}
