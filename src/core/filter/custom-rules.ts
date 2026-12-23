import { blocks, findLine, type BlockLine, type FilterBlock, type FilterDocument, type FilterNode } from './document';
import type { Visibility } from './constants';
import { applyStyle, readStyle, type FilterStyle } from './style';
import type { ParentTier } from './parent-tiers';
import { copySoundMemory } from './rule-sounds';
import { levelledGem, refuseGemLevelName, UNCUT_GEM_BASES } from './gem-names';

/**
 * Rules made in the designer's rule builder. They are ordinary filter rules,
 * tagged so the designer knows it may edit or delete them:
 *
 *   Show # $type->currency $tier->custom3 !custom_a Big divine stacks
 *
 * "$type" keeps the rule in its tier list, "$tier->customN" marks it as
 * custom, "!custom_a" puts it in parent tier A, and the rest is its name.
 */

export const RARITIES = ['Normal', 'Magic', 'Rare', 'Unique'] as const;

export interface RuleSpec {
  name: string;
  /** Tier list ($type) it belongs to; missing for rules outside a list. */
  type?: string;
  parent?: ParentTier;
  visibility: Visibility;
  /** Exact item names (BaseType ==). */
  items: string[];
  /** Item classes (Class ==). */
  classes: string[];
  rarity: string[];
  quality?: number;
  sockets?: number;
  itemLevel?: number;
  areaLevel?: number;
  stackSize?: number;
  /** Exactly this gem level ("GemLevel 18"): an uncut gem's level, see gem-levels.ts. */
  gemLevel?: number;
  /** true: only corrupted, false: only uncorrupted, undefined: either. */
  corrupted?: boolean;
}

const CUSTOM_TIER = /^custom\d+$/;

export function isCustomRule(block: FilterBlock): boolean {
  return CUSTOM_TIER.test(block.tier ?? '');
}

/** The name written after the tags of a custom rule. */
export function customRuleName(block: FilterBlock): string {
  return (block.headerComment ?? '')
    .split(/\s+/)
    .filter((w) => w && !w.startsWith('$') && !w.startsWith('!') && !/^%[A-Z]\d+$/.test(w))
    .join(' ');
}

/** Whether the spec would match anything narrower than "every item". */
export function hasConditions(spec: RuleSpec): boolean {
  return (
    spec.items.length > 0 ||
    spec.classes.length > 0 ||
    (spec.rarity.length > 0 && spec.rarity.length < RARITIES.length) ||
    [spec.quality, spec.sockets, spec.itemLevel, spec.areaLevel, spec.stackSize, spec.gemLevel].some((n) => n !== undefined) ||
    spec.corrupted !== undefined
  );
}

function line(keyword: string, values: (string | number)[], operator?: string, quoted?: boolean): BlockLine {
  const vals = values.map(String);
  return { keyword, operator, values: vals, quoted: vals.map(() => !!quoted), indent: '\t' };
}

/**
 * A rule for one uncut gem level ("Uncut Skill Gem (Level 18)") names the
 * part every level shares and the level, as NeverSink does (gem-names.ts).
 */
function withGemLevel(spec: RuleSpec): RuleSpec {
  const gem = spec.items.length === 1 && spec.gemLevel === undefined ? levelledGem(spec.items[0]!) : undefined;
  if (gem) return { ...spec, items: [gem.base], gemLevel: gem.level };
  spec.items.forEach(refuseGemLevelName);
  return spec;
}

function conditionLines(spec: RuleSpec): BlockLine[] {
  spec = withGemLevel(spec);
  const lines: BlockLine[] = [];
  if (spec.classes.length) lines.push(line('Class', spec.classes, '==', true));
  // Uncut gems by level: "Uncut Skill Gem" is part of every level's name, so no "==".
  const partial = spec.gemLevel !== undefined && spec.items.length > 0 && spec.items.every((i) => UNCUT_GEM_BASES.includes(i));
  if (spec.items.length) lines.push(line('BaseType', spec.items, partial ? undefined : '==', true));
  if (spec.rarity.length && spec.rarity.length < RARITIES.length) lines.push(line('Rarity', spec.rarity));
  if (spec.quality !== undefined) lines.push(line('Quality', [spec.quality], '>='));
  if (spec.sockets !== undefined) lines.push(line('Sockets', [spec.sockets], '>='));
  if (spec.itemLevel !== undefined) lines.push(line('ItemLevel', [spec.itemLevel], '>='));
  if (spec.areaLevel !== undefined) lines.push(line('AreaLevel', [spec.areaLevel], '>='));
  if (spec.stackSize !== undefined) lines.push(line('StackSize', [spec.stackSize], '>='));
  // NeverSink's own form, no operator: "GemLevel 18".
  if (spec.gemLevel !== undefined) lines.push(line('GemLevel', [spec.gemLevel]));
  if (spec.corrupted !== undefined) lines.push(line('Corrupted', [spec.corrupted ? 'True' : 'False']));
  return lines;
}

function headerFor(spec: RuleSpec, tier: string): string {
  const tags = [spec.type && `$type->${spec.type}`, `$tier->${tier}`, spec.parent && `!custom_${spec.parent}`].filter(Boolean);
  const name = spec.name.replace(/[\r\n#]/g, ' ').trim();
  return ` ${tags.join(' ')}${name ? ` ${name}` : ''}`;
}

/** A free "customN" tier tag. */
function nextTier(doc: FilterDocument): string {
  let max = 0;
  for (const b of blocks(doc)) {
    const m = /^custom(\d+)$/.exec(b.tier ?? '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `custom${max + 1}`;
}

const STYLE_KEYS: (keyof FilterStyle)[] = ['fontSize', 'textColor', 'borderColor', 'backgroundColor', 'alertSound', 'customSound', 'effect', 'minimapIcon', 'dropSound'];

/**
 * Adds a rule built from `spec` right above `before` (rules match top down,
 * so it wins over the rules below it), looking like `lookOf`. Returns the
 * new rule's tier tag, which finds it again after the document is re-read.
 */
export function addCustomRule(doc: FilterDocument, spec: RuleSpec, before: FilterBlock | undefined, lookOf?: FilterBlock): string {
  if (!hasConditions(spec)) throw new Error('Pick at least one condition, or the rule would catch every item.');
  const tier = nextTier(doc);
  const block: FilterBlock = {
    kind: 'block',
    id: -1,
    visibility: spec.visibility,
    enabled: true,
    headerComment: headerFor(spec, tier),
    type: spec.type,
    tier,
    lines: conditionLines(spec),
    line: before?.line ?? 0,
  };
  if (lookOf) {
    const look = readStyle(lookOf);
    applyStyle(block, Object.fromEntries(STYLE_KEYS.map((k) => [k, look[k]])));
    copySoundMemory(lookOf, block);
  }
  const at = before ? doc.nodes.indexOf(before) : -1;
  const added: FilterNode[] = [block, { kind: 'raw', lines: [''] }];
  if (at >= 0) doc.nodes.splice(at, 0, ...added);
  else doc.nodes.push({ kind: 'raw', lines: [''] }, block);
  return tier;
}

/** Reads a custom rule back into the builder's form. */
export function readRuleSpec(block: FilterBlock): RuleSpec {
  const num = (k: string) => {
    const l = findLine(block, k);
    return l && l.values[0] !== undefined ? Number(l.values[0]) : undefined;
  };
  const corrupted = findLine(block, 'Corrupted')?.values[0];
  const parent = /!custom_([a-e]|s)\b/.exec(block.headerComment ?? '')?.[1] as ParentTier | undefined;
  return {
    name: customRuleName(block),
    type: block.type,
    parent,
    visibility: block.visibility,
    items: findLine(block, 'BaseType')?.values ?? [],
    classes: findLine(block, 'Class')?.values ?? [],
    rarity: findLine(block, 'Rarity')?.values ?? [],
    quality: num('Quality'),
    sockets: num('Sockets'),
    itemLevel: num('ItemLevel'),
    areaLevel: num('AreaLevel'),
    stackSize: num('StackSize'),
    gemLevel: num('GemLevel'),
    corrupted: corrupted === undefined ? undefined : /^true$/i.test(corrupted),
  };
}

/** Rewrites a custom rule's name, tags and conditions; its look stays. */
export function updateCustomRule(block: FilterBlock, spec: RuleSpec): void {
  if (!isCustomRule(block)) throw new Error('Only rules made in the rule builder can be edited here.');
  if (!hasConditions(spec)) throw new Error('Pick at least one condition, or the rule would catch every item.');
  const conditions = new Set(['Class', 'BaseType', 'Rarity', 'Quality', 'Sockets', 'ItemLevel', 'AreaLevel', 'StackSize', 'GemLevel', 'Corrupted']);
  const style = block.lines.filter((l) => !conditions.has(l.keyword));
  block.lines = [...conditionLines(spec), ...style];
  block.visibility = spec.visibility;
  block.headerComment = headerFor(spec, block.tier!);
  block.type = spec.type;
  block.rawHeader = undefined;
}

/** Takes a custom rule (and the blank line after it) out. */
export function deleteCustomRule(doc: FilterDocument, block: FilterBlock): void {
  if (!isCustomRule(block)) throw new Error('Only rules made in the rule builder can be deleted here.');
  const at = doc.nodes.indexOf(block);
  if (at < 0) return;
  const next = doc.nodes[at + 1];
  const blank = next?.kind === 'raw' && next.lines.length === 1 && next.lines[0] === '';
  doc.nodes.splice(at, blank ? 2 : 1);
}

/** Every item class the filter's rules mention, A to Z. */
export function filterClasses(doc: FilterDocument): string[] {
  const out = new Set<string>();
  for (const b of blocks(doc)) for (const l of b.lines) if (l.keyword === 'Class' && l.operator !== '!=' && l.operator !== '!') l.values.forEach((v) => out.add(v));
  return [...out].sort((a, b) => a.localeCompare(b));
}
