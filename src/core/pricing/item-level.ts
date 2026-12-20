import type { ParsedItem } from '../item/types';
import { bundledModDatabase } from '../mods/load';
import type { ModDatabase } from '../mods/mod-db';

/**
 * The highest item level that still changes what a base can roll. Past the
 * level of its best mod, a higher item level adds nothing, so an item level
 * 86 base is worth the same as an 82 one and is compared with both (Exiled
 * Exchange 2 caps the filter the same way: 82, 81 for wands and staves).
 */

/** When the mod table doesn't know the base: the highest mod level in 1.0. */
const DEFAULT_CAP = 82;

/** Item classes whose item level says nothing about their mods (Exiled Exchange 2, Dec 2026). */
const NO_ITEM_LEVEL = /^(Jewels?|Tablets?|Waystones?|Trial Coins|Inscribed Ultimatum|Expedition Logbooks?)$/i;

const caps = new Map<string, number>();

/** The item level filter's highest useful min for this item; undefined when item level doesn't matter for it. */
export function usefulItemLevel(item: ParsedItem, db: ModDatabase = bundledModDatabase()): number | undefined {
  if (NO_ITEM_LEVEL.test(item.itemClass)) return undefined;
  const key = `${item.itemClass}|${item.baseType}`;
  let cap = caps.get(key);
  if (cap === undefined) {
    cap = highestModLevel(item, db) ?? DEFAULT_CAP;
    caps.set(key, cap);
  }
  return cap;
}

/** The level of the best prefix or suffix that can roll on the item's base (desecrated mods left out). */
function highestModLevel(item: ParsedItem, db: ModDatabase): number | undefined {
  const { tags } = db.resolveBase(item.baseType, item.itemClass);
  if (!tags.size) return undefined;
  let best: number | undefined;
  for (const mod of db.data.mods) {
    if (mod.desecrated || (mod.type !== 'Prefix' && mod.type !== 'Suffix')) continue;
    if (db.spawnWeight(mod, tags) <= 0) continue;
    if (best === undefined || mod.level > best) best = mod.level;
  }
  return best;
}
