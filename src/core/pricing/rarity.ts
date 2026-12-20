import type { ParsedItem } from '../item/types';
import type { SearchDraft } from './types';

/** A trade site Item Rarity option a search can use. */
export type SearchRarity = NonNullable<SearchDraft['rarity']>;

/** The item's own rarity as a trade site option, for the overlay's Item Rarity line. */
const OWN: Partial<Record<string, SearchRarity>> = { Normal: 'normal', Magic: 'magic', Rare: 'rare' };

/**
 * The rarity a check starts with. A normal or magic item is compared with
 * items of its own rarity: a plain base with plain bases, not with cheap
 * magic and rare copies of it that would set its price. A rare starts on any
 * rarity but unique, its rarity line off until the player switches it on
 * (asked for 2026-12-19). A unique is a unique.
 */
export function startingRarity(rarity: ParsedItem['rarity']): SearchRarity | undefined {
  if (rarity === 'Unique') return 'unique';
  if (rarity === 'Normal' || rarity === 'Magic') return OWN[rarity];
  if (rarity === 'Rare') return 'nonunique';
  return undefined;
}

/**
 * The item's own rarity as a trade site option, when its Item Rarity line
 * is a filter: on searches only that rarity, off any rarity but unique. None
 * for a unique (its name or base already pins it) or an item with no rarity
 * filter.
 */
export function ownRarity(draft: Pick<SearchDraft, 'rarity' | 'itemRarity'>): SearchRarity | undefined {
  if (!draft.rarity || draft.rarity === 'unique' || !draft.itemRarity) return undefined;
  return OWN[draft.itemRarity];
}

/**
 * The rarity Weigh stats compares the item with: the one searched, or, on
 * any rarity but unique, the item's own (a rare with other rares, not plain
 * bases).
 */
export function comparedRarity(draft: Pick<SearchDraft, 'rarity' | 'itemRarity'>): SearchRarity | undefined {
  if (draft.rarity !== 'nonunique') return draft.rarity;
  if (draft.itemRarity === 'Rare') return 'rare';
  if (draft.itemRarity === 'Magic') return 'magic';
  return 'nonunique';
}
