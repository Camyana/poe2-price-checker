import { blocks, type FilterBlock, type FilterDocument } from './document';
import { categoryKey, listedItems, otherConditions } from './tiers';

/**
 * Parent tiers: NeverSink-style filters split every kind of loot into its own
 * tier list (currency, omens, essences, catalysts…), each with tiers S, A, B…
 * A parent tier gathers the rules of one letter from every list, so a whole
 * tier can be restyled, or its spoken names switched off, in one go.
 */
export const PARENT_TIERS = ['s', 'a', 'b', 'c', 'd', 'e'] as const;
export type ParentTier = (typeof PARENT_TIERS)[number];

export const PARENT_TIER_NAMES: Record<ParentTier, string> = {
  s: 'S tier',
  a: 'A tier',
  b: 'B tier',
  c: 'C tier',
  d: 'D tier',
  e: 'E tier',
};

export function isParentTier(value: string): value is ParentTier {
  return (PARENT_TIERS as readonly string[]).includes(value);
}

/**
 * The parent tier of a rule. Most value rules say it outright
 * ("$tier->a"). Others only say it through their style tag: "!apex_stier"
 * is the jackpot style, "!currency_b" or "!exotics_btier" a letter tier,
 * "!splinter1"/"!splinter2" the top splinter stacks. Rules with neither
 * (gear by item level, leveling flasks…) have no parent tier.
 */
export function parentTierOf(block: FilterBlock): ParentTier | undefined {
  const tier = block.tier?.toLowerCase();
  if (tier && isParentTier(tier)) return tier;
  const style = /!(\w+)/.exec(block.headerComment ?? '')?.[1]?.toLowerCase();
  if (!style) return undefined;
  if (style === 'apex_stier' || style === 'custom_s') return 's';
  const letter = /_([a-e])(?:tier|chancing)?$/.exec(style)?.[1];
  if (letter && isParentTier(letter)) return letter;
  const splinter = /splinter(\d)$/.exec(style)?.[1];
  if (splinter === '1') return 'a';
  if (splinter === '2') return 'b';
  return undefined;
}

export interface ParentTierGroup {
  key: ParentTier;
  label: string;
  /** Its rules, in filter order (switched-off rules included). */
  rules: FilterBlock[];
  /** Tier lists it spans, in the order they first appear. */
  lists: string[];
  /** Items named by its rules. */
  items: number;
}

/**
 * Every parent tier the filter uses, S first. `skip` leaves rules out (the
 * designer passes its generated spoken-name rules).
 */
export function parentTiers(doc: FilterDocument, skip?: (block: FilterBlock) => boolean): ParentTierGroup[] {
  const groups = new Map<ParentTier, ParentTierGroup>();
  for (const block of blocks(doc)) {
    if (skip?.(block)) continue;
    const key = parentTierOf(block);
    if (!key) continue;
    let group = groups.get(key);
    if (!group) {
      group = { key, label: PARENT_TIER_NAMES[key], rules: [], lists: [], items: 0 };
      groups.set(key, group);
    }
    group.rules.push(block);
    const list = categoryKey(block);
    if (!group.lists.includes(list)) group.lists.push(list);
    group.items += listedItems(block).length;
  }
  return PARENT_TIERS.filter((k) => groups.has(k)).map((k) => groups.get(k)!);
}

/**
 * The items a tier names by their name alone: switched-on rules of that
 * letter that show the item and ask nothing else of it (no rarity, item or
 * gem level, quality). Map history watches the ground for these, and a
 * label read gives only the name: a unique tier's "Heavy Belt" also drops
 * as plain loot, so rules with conditions are left out. In filter order,
 * without repeats.
 */
export function plainTierItems(doc: FilterDocument, tier: ParentTier, skip?: (block: FilterBlock) => boolean): string[] {
  const seen = new Set<string>();
  const items: string[] = [];
  for (const block of blocks(doc)) {
    if (!block.enabled || block.visibility === 'Hide' || skip?.(block) || parentTierOf(block) !== tier) continue;
    if (otherConditions(block).length) continue;
    for (const name of listedItems(block)) {
      if (seen.has(name)) continue;
      seen.add(name);
      items.push(name);
    }
  }
  return items;
}