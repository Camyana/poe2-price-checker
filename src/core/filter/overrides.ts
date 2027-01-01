import { blocks, type FilterBlock, type FilterDocument, type FilterNode, type RawChunk } from './document';
import { addCustomRule, deleteCustomRule, isCustomRule, RARITIES, readRuleSpec, updateCustomRule, type RuleSpec } from './custom-rules';
import { levelledGem } from './gem-names';
import { parentTierOf, type ParentTier } from './parent-tiers';
import { classItem, oneItemClasses } from './tiers';

/**
 * Your overrides: looks picked for one item on the designer's Items page.
 * Each is a rule of its own in a section at the very top of the filter, so
 * no rule below can beat it, whatever tier, strictness or earlier rule
 * would otherwise catch the item:
 *
 *   Hide # $type->overrides $tier->custom4 Uncut Skill Gem (Level 18)
 *   	BaseType "Uncut Skill Gem"
 *   	GemLevel 18
 *
 * They are custom rules (custom-rules.ts), so the rule builder can edit or
 * delete them too. The tier lists are left alone: taking an override away
 * gives the item back the look its tier gives it.
 *
 * Uniques share their base's name with ordinary drops of it (Forgotten By
 * Time is a unique Expedition Tablet), so each has an override of its own:
 * "Rarity Unique" for the unique, the other rarities for the base.
 */

export const OVERRIDES_TYPE = 'overrides';

/** The section's banner. item-sounds.ts keeps its own section above it. */
export const OVERRIDES_BANNER: readonly string[] = [
  '#===============================================================================================================',
  '# Your overrides: looks picked on the loot filter designer\'s Items page. They come first, so they win.',
  '#===============================================================================================================',
];

export function isOverride(block: FilterBlock): boolean {
  return block.type === OVERRIDES_TYPE && isCustomRule(block);
}

/** Every override, top to bottom. */
export function overrides(doc: FilterDocument): FilterBlock[] {
  return blocks(doc).filter(isOverride);
}

const isBanner = (node: FilterNode): node is RawChunk => node.kind === 'raw' && node.lines.some((l) => l === OVERRIDES_BANNER[1]);

/**
 * The item an override is for: "Uncut Skill Gem (Level 18)" for a gem level,
 * the base type it names, or the item its class holds (logbooks).
 */
export function overrideItem(block: FilterBlock): string | undefined {
  const bases = block.lines.filter((l) => l.keyword === 'BaseType').flatMap((l) => l.values);
  const level = block.lines.find((l) => l.keyword === 'GemLevel')?.values[0];
  if (bases.length === 1 && level !== undefined) return levelledGem(`${bases[0]} (Level ${Number(level)})`)?.name;
  if (bases.length === 1) return bases[0];
  if (bases.length) return undefined;
  return classItem(block);
}

/** Whether an override is for the uniques on its base, not for the base's ordinary drops. */
function forUniques(block: FilterBlock): boolean {
  const { rarity } = readRuleSpec(block);
  return rarity.length === 1 && rarity[0] === 'Unique';
}

/** Whether an override says nothing about rarity, as all did before 31 Dec 2026: it takes its base's uniques along. */
export function takesUniquesAlong(block: FilterBlock): boolean {
  return isOverride(block) && !readRuleSpec(block).rarity.length;
}

/** The override for an item (or for every unique on that base), if it has one. */
export function overrideFor(doc: FilterDocument, name: string, unique = false): FilterBlock | undefined {
  const own = levelledGem(name)?.name ?? name;
  return overrides(doc).find((b) => overrideItem(b) === own && forUniques(b) === unique);
}

/** The items (or the unique bases) that have an override, top to bottom. */
export function overriddenItems(doc: FilterDocument, unique = false): string[] {
  const out: string[] = [];
  for (const b of overrides(doc)) {
    if (forUniques(b) !== unique) continue;
    const item = overrideItem(b);
    if (item && !out.includes(item)) out.push(item);
  }
  return out;
}

/** The rule conditions that catch exactly this item. */
function itemSpec(name: string): Pick<RuleSpec, 'items' | 'classes' | 'gemLevel'> {
  const gem = levelledGem(name);
  // NeverSink's own form for a gem level, which the game matches: BaseType "Uncut Skill Gem" + GemLevel 18.
  if (gem) return { items: [gem.base], classes: [], gemLevel: gem.level };
  const classes = oneItemClasses(name);
  if (classes) return { items: [], classes: [classes[0]!] };
  return { items: [name], classes: [] };
}

const renumber = (doc: FilterDocument) => blocks(doc).forEach((b, i) => (b.id = i));

/**
 * Takes the section's banner out, and nothing else: once the filter has been
 * read back from a file, the banner shares its chunk of comments with
 * whatever stands above it (NeverSink's own header, your sounds).
 */
function removeBanner(doc: FilterDocument): void {
  const node = doc.nodes.find(isBanner);
  if (!node) return;
  const at = node.lines.indexOf(OVERRIDES_BANNER[1]!) - 1;
  const end = at + OVERRIDES_BANNER.length;
  node.lines.splice(at, OVERRIDES_BANNER.length + (node.lines[end] === '' ? 1 : 0));
  if (!node.lines.length) doc.nodes.splice(doc.nodes.indexOf(node), 1);
}

/** Takes an item's override out, and the section's banner with the last one. */
export function removeOverride(doc: FilterDocument, name: string, unique = false): boolean {
  const old = overrideFor(doc, name, unique);
  if (!old) return false;
  deleteCustomRule(doc, old);
  if (!overrides(doc).length) removeBanner(doc);
  renumber(doc);
  return true;
}

const ORDINARY = RARITIES.filter((r) => r !== 'Unique');

/** Keeps an override off its base's uniques, which then drop as the filter has them. */
export function leaveUniquesOut(block: FilterBlock): void {
  updateCustomRule(block, { ...readRuleSpec(block), rarity: [...ORDINARY] });
}

export interface OverrideLook {
  /** The rule whose look the item gets. */
  block: FilterBlock;
  hide: boolean;
  /** The tier it was picked as, when the look's rule doesn't say. */
  letter?: ParentTier;
  /** For a base uniques come on: whether this is for the uniques, or for everything but them. */
  rarity?: 'unique' | 'ordinary';
}

/**
 * Gives an item its own look, copied from `look.block` (or hidden), as an
 * override at the top of the filter. Replaces the item's old override.
 */
export function setOverride(doc: FilterDocument, name: string, look: OverrideLook): FilterBlock {
  const unique = look.rarity === 'unique';
  const old = overrideFor(doc, name, unique);
  const kept = overrides(doc).filter((b) => b !== old);
  let before: FilterBlock | undefined;
  if (old) {
    // Same place in the list: above the override that came after it.
    const all = blocks(doc);
    before = all[all.indexOf(old) + 1];
    deleteCustomRule(doc, old);
  } else {
    const all = blocks(doc);
    before = kept.length ? all[all.indexOf(kept[kept.length - 1]!) + 1] : all[0];
    // An override of the base that takes its uniques along has to come after theirs.
    const wide = unique ? overrideFor(doc, name) : undefined;
    if (wide && takesUniquesAlong(wide)) before = wide;
  }
  const label = levelledGem(name)?.name ?? name;
  const spec: RuleSpec = {
    name: unique ? `Unique ${label}` : label,
    type: OVERRIDES_TYPE,
    parent: look.hide ? undefined : (look.letter ?? parentTierOf(look.block)),
    visibility: look.hide ? 'Hide' : 'Show',
    rarity: unique ? ['Unique'] : look.rarity === 'ordinary' ? [...ORDINARY] : [],
    ...itemSpec(name),
  };
  const tier = addCustomRule(doc, spec, before, look.block);
  const made = blocks(doc).find((b) => b.tier === tier)!;
  // A hidden item keeps the look's colours (seen when hidden items are shown) but makes no sound.
  if (look.hide) made.lines = made.lines.filter((l) => !/Sound|^PlayEffect$|^MinimapIcon$/.test(l.keyword));
  // The first override opens the section, under a banner.
  if (!doc.nodes.some(isBanner)) {
    const at = doc.nodes.indexOf(made);
    doc.nodes.splice(at, 0, { kind: 'raw', lines: [...OVERRIDES_BANNER, ''] });
  }
  renumber(doc);
  return made;
}
