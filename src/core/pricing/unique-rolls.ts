import type { ItemMod, ParsedItem } from '../item/types';

/**
 * Which of a unique's mods are worth searching on (added 2026-12-14:
 * uniques opened with every filter off, so the search matched every copy).
 *
 * A unique always has the same mods; what sets one copy's price above
 * another is how well the mods that can vary rolled. So those start on, with
 * the usual margin under the item's value, and fixed ones (every copy has
 * them) start off. The ranges come from the advanced copy, which the price
 * check asks the game for. Without them every numbered mod starts on: a
 * fixed line matches every copy anyway, so it costs nothing.
 */
export interface UniqueRoll {
  /** The mod can roll different values on different copies. */
  rolled: boolean;
  /** How far up its range this copy rolled, 0 to 1, when known. */
  position?: number;
  /** "150-200" (or "6-10 to 12-16"), for the tooltip. */
  range?: string;
  /** The line rolls a word, not a number: "Very Small-Massive Ring" (ItemMod.choices). */
  choices?: string;
}

/** Only the unique's own mods: implicits come with the base, runes are added by players. */
const OWN_SOURCES = new Set(['explicit']);

export function uniqueRolls(item: ParsedItem): (UniqueRoll | undefined)[] {
  const known = item.mods.some((m) => m.ranges !== undefined || m.choices !== undefined);
  return item.mods.map((mod) => {
    if (!OWN_SOURCES.has(mod.source)) return undefined;
    // A Controlled Metamorphosis's ring size: one of a list, none further up it than another.
    if (mod.choices && mod.values.length === 0) return { rolled: true, choices: mod.choices };
    if (mod.values.length === 0) return undefined;
    if (!known) return { rolled: true };
    return rollOf(mod);
  });
}

function rollOf(mod: ItemMod): UniqueRoll {
  const varying = (mod.ranges ?? []).flatMap((r, i) => (r && r.max > r.min ? [{ r, value: mod.values[i]! }] : []));
  if (!varying.length) return { rolled: false };
  const position = varying.reduce((sum, { r, value }) => sum + clamp((Math.abs(value) - absMin(r)) / (absMax(r) - absMin(r))), 0) / varying.length;
  return { rolled: true, position, range: varying.map(({ r }) => `${r.min}-${r.max}`).join(' to ') };
}

// "-15 to -5" rolls from 5 to 15 of the thing: as written, the bigger number is the bigger roll.
const absMin = (r: { min: number; max: number }) => Math.min(Math.abs(r.min), Math.abs(r.max));
const absMax = (r: { min: number; max: number }) => Math.max(Math.abs(r.min), Math.abs(r.max));
const clamp = (n: number) => Math.max(0, Math.min(1, n));
