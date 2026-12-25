/**
 * What a path (plan.ts) starts from: a white base, or a blue one that already
 * has a modifier or two, bought like that or found.
 */
import { setMod } from './hand';
import { sortAffixes } from './item';
import { modKey } from './pools';
import type { Affix, CraftItem, CraftMod, ItemPool } from './types';

/** Whether a modifier can be on a blue base: one that rolls on its own, not from a rune, an essence or the Well of Souls. */
export const canStartWith = (pool: ItemPool, mod: CraftMod): boolean => mod.side !== '-' && pool.mods.some((m) => m.mod === mod);

/** Whether something on the base is this stat, at this tier or a better one. */
export const isOn = (on: readonly Affix[], mod: CraftMod): boolean => on.some((a) => a.mod && modKey(a.mod) === modKey(mod) && a.mod.level >= mod.level);

/** Puts a modifier on a blue base, over the one on its side: it has room for one of each. */
export function startWith(white: CraftItem, on: readonly Affix[], mod: CraftMod): Affix[] {
  return [...on.filter((a) => a.side !== mod.side && !a.mod?.groups.some((g) => mod.groups.includes(g))), setMod(white, mod).affix];
}

/** Whether an item from the game can be the blue base itself. */
export const isBlueBase = (item: CraftItem): boolean => item.rarity === 'Magic' && item.affixes.length > 0 && !item.corrupted && !item.mirrored && !item.sanctified && !item.affixes.some((a) => a.pending);

/** The item every try starts from. */
export const startItem = (white: CraftItem, on?: readonly Affix[]): CraftItem => (on?.length ? { ...white, rarity: 'Magic', affixes: sortAffixes([...on]) } : white);
