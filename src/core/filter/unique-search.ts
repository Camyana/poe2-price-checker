import { matchScore } from './catalog';
import { findBase } from './chase-bases';
import type { FilterDocument } from './document';
import { placeDrop, type DropResult, type SampleDrop } from './loot-preview';
import type { UniqueBase, UniquePrice } from './unlisted-uniques';

/**
 * Uniques in the designer's item search. A loot filter can't name a unique:
 * the game shows it a dropped unique's rarity and base type only, so every
 * unique on one base looks the same on the ground. Headhunter, Waistgate and
 * Zerphi's Genesis all drop as a unique Heavy Belt (trade site, Dec 19 2026).
 * Where a unique falls is where a unique of its base falls, so the filter is
 * run for that drop the way the game reads it (loot-preview.ts).
 */

/** One unique, by name and base type. */
export interface UniqueItem {
  name: string;
  base: string;
}

/** Every unique, A to Z by name, then base (a plain base before its Runemastered copy). */
export function uniqueItems(bases: UniqueBase[]): UniqueItem[] {
  return bases
    .flatMap((b) => b.uniques.map((name) => ({ name, base: b.base })))
    .sort((a, b) => a.name.localeCompare(b.name) || a.base.localeCompare(b.base));
}

/**
 * Uniques a search finds by name, base or both ("Headhunter", "heavy belt",
 * "Headhunter Heavy Belt"), best match first.
 */
export function searchUniques(bases: UniqueBase[], query: string, limit = 30): UniqueItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: [number, UniqueItem][] = [];
  for (const item of uniqueItems(bases)) {
    const scores = [matchScore(item.name, q), matchScore(item.base, q), matchScore(`${item.name} ${item.base}`, q)].filter((s) => s >= 0);
    if (scores.length) scored.push([Math.min(...scores), item]);
  }
  // Sorting is stable: ties keep uniqueItems' A to Z.
  scored.sort((a, b) => a[0] - b[0]);
  return scored.slice(0, limit).map((s) => s[1]);
}

/** The uniques that share a base, A to Z. */
export function uniquesOnBase(bases: UniqueBase[], base: string): string[] {
  return [...(bases.find((b) => b.base === base)?.uniques ?? [])].sort((a, b) => a.localeCompare(b));
}

/** A unique's poe.ninja price, when it has one. */
export function uniquePrice(prices: UniquePrice[], item: UniqueItem): UniquePrice | undefined {
  return prices.find((p) => p.name === item.name && p.base === item.base);
}

/**
 * Classes of unique bases the gear list (gear-bases.json) leaves out, by the
 * end of their name, as the game and NeverSink's 1.0.1a filter spell them
 * (checked Dec 19 2026).
 */
const CLASS_BY_ENDING: [RegExp, string][] = [
  [/ Charm$/, 'Charms'],
  [/ Life Flask$/, 'Life Flasks'],
  [/ Mana Flask$/, 'Mana Flasks'],
  [/ Jewel$/, 'Jewels'],
  [/ Tablet$/, 'Tablet'],
];
/** "Runemastered Plumed Cap" -> "Plumed Cap". */
const VARIANT = /^(?:Runemastered|Runeforged) /;

/**
 * A unique base's item class, as Class lines name it; '' when not known
 * (bases only uniques come on, such as Ancient Mail, are missing from the
 * gear list), so only rules by Class can miss it.
 */
export function uniqueBaseClass(base: string): string {
  const plain = base.replace(VARIANT, '');
  const known = findBase(base) ?? findBase(plain);
  if (known) return known.itemClass;
  return CLASS_BY_ENDING.find(([ending]) => ending.test(plain))?.[1] ?? '';
}

/** The area level the item search places drops at: a mid-tier map, like the Loot page's Maps scene. */
export const UNIQUE_AREA_LEVEL = 75;

/** A unique of this base as it drops: unidentified, uncorrupted, no quality or sockets. */
export function uniqueDrop(base: string): SampleDrop {
  return { label: base, baseType: base, itemClass: uniqueBaseClass(base), rarity: 'Unique', kind: 'unique' };
}

/** How a unique of this base drops in the filter as it stands: the rule that decides it, and its look. */
export function placeUnique(doc: FilterDocument, base: string, areaLevel = UNIQUE_AREA_LEVEL): DropResult {
  return placeDrop(doc, uniqueDrop(base), areaLevel);
}
