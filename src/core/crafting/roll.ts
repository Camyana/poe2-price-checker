import { openSides, rollAffix, sortAffixes, takenGroups } from './item';
import type { Affix, CraftItem, CraftMod, ItemPool, PoolMod, Random, Side } from './types';

/** What a currency adds: how many mods, and which ones may come up. */
export interface AddRule {
  count: number;
  /** Greater, Perfect and Ancient currencies skip tiers below this level. */
  minLevel?: number;
  /** Only these sides (the omens that pick prefixes or suffixes). */
  sides?: Side[];
  /** Marks the added mod, e.g. fractured at the Reforging Bench. */
  extra?: Partial<Affix>;
}

/**
 * One way a currency can go before it rolls new mods: a Chaos Orb on an item
 * with four mods has four, one for each mod it may take off. Applying a
 * currency picks one of them and rolls; its odds are the average over all, so
 * what the list promises and what a click does can't drift apart.
 */
export interface Scenario {
  chance: number;
  item: CraftItem;
  add?: AddRule;
}

/**
 * The mods that can be added to an item right now.
 *
 * A minimum modifier level drops the tiers below it, "except if a specific
 * Modifier type would be excluded entirely" (the game's own help text): a
 * stat whose best tier at this item level is under the minimum keeps that tier.
 */
export function candidates(pool: ItemPool, item: CraftItem, rule: Pick<AddRule, 'minLevel' | 'sides'> = {}): PoolMod[] {
  const sides = openSides(item).filter((side) => !rule.sides || rule.sides.includes(side));
  if (!sides.length) return [];
  const taken = takenGroups(item);
  return pool.families.flatMap((family) => {
    if (!sides.includes(family.side)) return [];
    const free = family.tiers.filter((t) => t.mod.level <= item.itemLevel && !t.mod.groups.some((g) => taken.has(g)));
    const high = free.filter((t) => t.mod.level >= (rule.minLevel ?? 0));
    return high.length ? high : free.slice(0, 1);
  });
}

export function pickWeighted<T>(list: T[], weight: (entry: T) => number, random: Random): T | undefined {
  let left = random() * list.reduce((sum, entry) => sum + weight(entry), 0);
  for (const entry of list) {
    left -= weight(entry);
    if (left < 0) return entry;
  }
  return list[list.length - 1];
}

export function pickOne<T>(list: T[], random: Random): T | undefined {
  return list[Math.floor(random() * list.length)];
}

/** Adds up to `rule.count` mods; fewer when the item runs out of room or mods. */
export function addMods(pool: ItemPool, item: CraftItem, rule: AddRule, random: Random): CraftItem {
  let next = item;
  for (let i = 0; i < rule.count; i++) {
    const pick = pickWeighted(candidates(pool, next, rule), (c) => c.weight, random);
    if (!pick) break;
    next = { ...next, affixes: sortAffixes([...next.affixes, rollAffix(pick.mod, random, rule.extra)]) };
  }
  return next;
}

export function runScenario(pool: ItemPool, scenarios: Scenario[], random: Random): CraftItem | undefined {
  const scenario = pickWeighted(scenarios, (s) => s.chance, random);
  if (!scenario) return undefined;
  return scenario.add ? addMods(pool, scenario.item, scenario.add, random) : scenario.item;
}

/** Each mod's chance to be the (first) one added, over every way the currency can go. */
export function odds(pool: ItemPool, scenarios: Scenario[]): Map<CraftMod, number> {
  const out = new Map<CraftMod, number>();
  for (const { chance, item, add } of scenarios) {
    if (!add) continue;
    const list = candidates(pool, item, add);
    const total = list.reduce((sum, c) => sum + c.weight, 0);
    for (const c of list) out.set(c.mod, (out.get(c.mod) ?? 0) + (chance * c.weight) / total);
  }
  return out;
}
