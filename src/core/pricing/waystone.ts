import type { ParsedItem } from '../item/types';
import { propertyMin } from './bounds';
import type { PropertyFilterDraft, SearchDraft } from './types';

/**
 * Waystones are priced by what running them gives, not by their mods: the
 * pack size, item rarity, monster rarity, monster effectiveness and waystone
 * drop chance the game totals on the waystone, its tier and how many mods it
 * has. The mods themselves are the dangers that pay for those totals.
 *
 * The trade site's "Endgame Filters" (map_filters) take the totals as shown:
 * "Pack Size: +26%" is map_packsize 26 (checked live Dec 19 2026: a search
 * for Pack Size 24+, Item Rarity 25+, Monster Rarity 23+, Effectiveness 15+
 * and Drop Chance 114+ on corrupted rare T15s found 1,801, each listing at
 * or over every min). The "# Modifiers" pseudo counts the mods, a mod with
 * two lines once.
 */

/** The trade site's item category for waystones (type_filters.category). */
export const WAYSTONE_CATEGORY = 'map.waystone';

/** The trade site's count of an item's prefixes and suffixes ("# Modifiers"). */
export const MODIFIER_COUNT_STAT = 'pseudo.pseudo_number_of_affix_mods';

interface WaystoneRule {
  /** map_filters key on the trade site. */
  id: string;
  /** The property line on the copied waystone ("Pack Size: +26% (augmented)"). */
  line: string;
  /** Switched on by default. */
  preferred: boolean;
}

/**
 * The waystone's totals, in the order the game lists them. The site names
 * them otherwise (Dec 19 2026: map_magic_monsters is "Monster Effectiveness",
 * map_rare_monsters "Monster Rarity", map_iir item rarity, map_bonus drop chance).
 */
export const WAYSTONE_RULES: WaystoneRule[] = [
  // Revives come off as mods go on, and most rolled waystones have none left.
  { id: 'map_revives', line: 'Revives Available', preferred: false },
  { id: 'map_iir', line: 'Item Rarity', preferred: true },
  { id: 'map_packsize', line: 'Pack Size', preferred: true },
  { id: 'map_rare_monsters', line: 'Monster Rarity', preferred: true },
  { id: 'map_magic_monsters', line: 'Monster Effectiveness', preferred: true },
  { id: 'map_bonus', line: 'Waystone Drop Chance', preferred: true },
];

/** Waystone total ids, for telling them from equipment properties. */
export const WAYSTONE_PROPERTY_IDS = new Set(WAYSTONE_RULES.map((r) => r.id));

/** A non-unique waystone: priced by its totals. Unique waystones keep the unique search. */
export function isWaystone(item: Pick<ParsedItem, 'itemClass' | 'rarity'>): boolean {
  return /^waystones?$/i.test(item.itemClass.trim()) && ['Normal', 'Magic', 'Rare'].includes(item.rarity);
}

/** A search draft for a waystone (its type is left to the tier filter). */
export function isWaystoneDraft(draft: Pick<SearchDraft, 'category'>): boolean {
  return draft.category === WAYSTONE_CATEGORY;
}

/**
 * The waystone's tier: its "Waystone Tier" line on older copies, else its
 * base ("Waystone (Tier 15)"; 1.0 copies have no tier line). A magic
 * waystone's name wraps the base in its affixes.
 */
export function waystoneTier(item: Pick<ParsedItem, 'waystoneTier' | 'baseType'>): number | undefined {
  if (item.waystoneTier !== undefined) return item.waystoneTier;
  const m = /\bWaystone \(Tier (\d+)\)/i.exec(item.baseType);
  return m ? Number(m[1]) : undefined;
}

/** "+26%" or "0": the number in a waystone property line. */
function propertyValue(text: string | undefined): number | undefined {
  const m = text === undefined ? null : /[-+]?\d+(?:\.\d+)?/.exec(text.replace(/,/g, ''));
  return m ? Number(m[0]) : undefined;
}

/**
 * Filters on the waystone's totals, each starting `minPercent` under the
 * waystone's own. The main five start on, so a waystone is compared with
 * ones that give as much; revives start off.
 */
export function waystoneDrafts(item: ParsedItem, minPercent: number): PropertyFilterDraft[] {
  const drafts: PropertyFilterDraft[] = [];
  for (const rule of WAYSTONE_RULES) {
    const key = Object.keys(item.properties).find((k) => k.toLowerCase() === rule.line.toLowerCase());
    const value = propertyValue(key === undefined ? undefined : item.properties[key]);
    if (value === undefined) continue;
    drafts.push({
      id: rule.id,
      group: 'map',
      label: rule.line,
      enabled: rule.preferred && value > 0,
      itemValue: value,
      // Each one rolls with the waystone's mods, so Weigh stats can weigh it.
      varies: rule.id !== 'map_revives',
      min: propertyMin(value, minPercent, true),
    });
  }
  return drafts;
}

/**
 * How many mods the waystone has, a mod with two lines counted once: from
 * the advanced copy's "{ Prefix Modifier ... }" headers, else `fallback`
 * (the prefix and suffix counts the mod table found).
 */
export function modifierCount(item: ParsedItem, fallback?: { prefixes: number; suffixes: number }): number | undefined {
  const headers = item.raw.split(/\r?\n/).filter((l) => /^\{\s*(?:[\w']+\s+)*(?:prefix|suffix)\s+modifier\b/i.test(l.trim()));
  if (headers.length) return headers.length;
  if (fallback) return fallback.prefixes + fallback.suffixes;
  return item.mods.length ? undefined : 0;
}

/** Why a waystone's mod line starts off, for the overlay's tooltip. */
export const WAYSTONE_MOD_WHY =
  "A waystone sells for its totals above (pack size, rarity, effectiveness...), which its mods pay for. Starts off.";
