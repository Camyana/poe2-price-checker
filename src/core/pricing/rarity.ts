import type { SearchDraft } from './types';

/** A trade site Item Rarity option a search can use. */
export type SearchRarity = NonNullable<SearchDraft['rarity']>;

/** One rarity the overlay offers to search: the trade site's option, its label and its colour class. */
export interface RarityChoice {
  id: SearchRarity;
  label: string;
  /** The item rarity it is coloured as (rarity-Rare...), or none for Any. */
  rarity?: 'Normal' | 'Magic' | 'Rare';
  title: string;
}

const CHOICES: RarityChoice[] = [
  { id: 'nonunique', label: 'Any', title: 'Any rarity but unique: normal, magic and rare items' },
  { id: 'normal', label: 'Normal', rarity: 'Normal', title: 'Normal (white) items only' },
  { id: 'magic', label: 'Magic', rarity: 'Magic', title: 'Magic items only' },
  { id: 'rare', label: 'Rare', rarity: 'Rare', title: 'Rare items only' },
];

/**
 * The rarities the player can pick for a search, or none when there is no
 * choice to make: a unique is searched by its name (or its base's uniques),
 * and gems, currency and the like have no rarity filter. A non-unique starts
 * on Any (any rarity but unique), as before there was a choice.
 */
export function rarityChoices(draft: Pick<SearchDraft, 'rarity'>): RarityChoice[] {
  if (!draft.rarity || draft.rarity === 'unique') return [];
  return CHOICES;
}

/**
 * The rarity Weigh stats compares the item with: the one the player picked,
 * or, on Any, the item's own (a rare with other rares, not plain bases).
 */
export function comparedRarity(draft: Pick<SearchDraft, 'rarity' | 'itemRarity'>): SearchRarity | undefined {
  if (draft.rarity !== 'nonunique') return draft.rarity;
  if (draft.itemRarity === 'Rare') return 'rare';
  if (draft.itemRarity === 'Magic') return 'magic';
  return 'nonunique';
}
