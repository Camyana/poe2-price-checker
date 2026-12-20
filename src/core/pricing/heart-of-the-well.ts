import type { ItemMod, ParsedItem } from '../item/types';
import { toTemplate } from '../trade/stat-index';
import data from './heart-mods.json';

/**
 * Heart of the Well, the unique Diamond: its price check knows every affix it
 * can roll and starts on only the ones that move its price.
 *
 * Every copy has four "Custom Desecrated" mods, two prefixes and two
 * suffixes, from a pool of its own (heart-mods.json, 73 mods). They drop
 * unrevealed; the Well of Souls reveals them. What a copy is worth rides on
 * which mods it got, not on how a fixed set rolled as with other uniques, so
 * its lines are judged by the table below. Trade listings carry them in the
 * "desecrated" domain (desecrated.stat_N); an explicit filter finds them too
 * (Dec 19 2026: 5897 against 5900 for Extra Lightning).
 *
 * Asking prices, Dec 19 2026 (Conquerors of Wraeclast, about 19.5 chaos to
 * the divine; 10,000+ instant buyout copies listed): revealed copies with
 * none of the mods below asked 5 to 15 chaos; copies with an Extra Damage
 * mod 1 to 2 div (Extra Lightning at 14% or more, 2 div); +1% maximum
 * resistance 15 to 30 chaos; copies still unrevealed about 4 div. Lines like
 * 3% Attack Speed, Skill Speed or Critical Damage Bonus didn't lift the
 * cheapest asks.
 */
export const HEART_OF_THE_WELL = 'Heart of the Well';

/** How much a line moves a Heart of the Well's price. */
export type HeartWorth = 'sets' | 'lifts' | 'none';

/** Dated in the module comment above: re-check after a patch or a new league. */
const WORTH: Record<string, HeartWorth> = {
  // Gain #% of Damage as Extra Fire / Cold / Lightning / Chaos Damage.
  'desecrated.stat_3015669065': 'sets',
  'desecrated.stat_2505884597': 'sets',
  'desecrated.stat_3278136794': 'sets',
  'desecrated.stat_3398787959': 'sets',
  // +1% to all Maximum Elemental Resistances, +1% to Maximum Fire / Cold / Lightning Resistance.
  'desecrated.stat_1978899297': 'lifts',
  'desecrated.stat_4095671657': 'lifts',
  'desecrated.stat_3676141501': 'lifts',
  'desecrated.stat_1011760251': 'lifts',
};

/** One of the jewel's own mods, as the pool knows it. */
export interface HeartMod {
  side: 'prefix' | 'suffix';
  /** Trade stat id, in the site's desecrated group. */
  stat: string;
  /** "9-15", when the mod rolls a range. */
  range?: string;
  /** How far up its range this copy rolled, 0 to 1, when it rolls one. */
  position?: number;
  worth: HeartWorth;
}

interface PoolMod {
  side: 'prefix' | 'suffix';
  stat: string;
  /** Each number's range in the pool's text, in order. */
  ranges: { min: number; max: number }[];
}

/** "(9-15)" in the pool's text, or a fixed number ("Gain 1 Rage"). */
const RANGE_OR_NUMBER = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|-?\d+(?:\.\d+)?/g;

let pool: Map<string, PoolMod[]> | undefined;

/** The pool by line template: "gain #% of damage as extra fire damage". */
function poolByTemplate(): Map<string, PoolMod[]> {
  if (pool) return pool;
  pool = new Map();
  for (const mod of data.mods) {
    const ranges: PoolMod['ranges'] = [];
    for (const m of mod.text.matchAll(RANGE_OR_NUMBER)) {
      const a = parseFloat(m[1] ?? m[0]);
      const b = m[2] === undefined ? a : parseFloat(m[2]);
      ranges.push({ min: Math.min(a, b), max: Math.max(a, b) });
    }
    // Each "(a-b)" read as one number, as a copy prints it.
    const key = toTemplate(mod.text.replace(RANGE_OR_NUMBER, (n, a?: string) => a ?? n));
    const entry: PoolMod = { side: mod.side as PoolMod['side'], stat: mod.stat, ranges };
    pool.set(key, [...(pool.get(key) ?? []), entry]);
  }
  return pool;
}

/** How many mods the pool holds. */
export function heartPoolSize(): number {
  return data.mods.length;
}

/** The copied item is a Heart of the Well. */
export function isHeartOfTheWell(item: Pick<ParsedItem, 'rarity' | 'name'>): boolean {
  return item.rarity === 'Unique' && item.name === HEART_OF_THE_WELL;
}

const fits = (value: number | undefined, r: { min: number; max: number }) =>
  value !== undefined && Math.abs(value) >= Math.abs(r.min) - 1e-9 && Math.abs(value) <= Math.abs(r.max) + 1e-9;

/**
 * Which pool mod a line is. Skill Effect Duration and Cooldown Recovery Rate
 * are both a prefix and a suffix with ranges apart (10-15% and 3-8%), so the
 * value says which; a line that fits neither (the two added up) is the first.
 */
export function heartModOf(mod: Pick<ItemMod, 'text' | 'values' | 'ranges'>): HeartMod | undefined {
  const candidates = poolByTemplate().get(toTemplate(mod.text));
  if (!candidates) return undefined;
  const fitting = candidates.find((c) => c.ranges.every((r, i) => fits(mod.values[i], r)));
  const found = fitting ?? candidates[0]!;
  const out: HeartMod = { side: found.side, stat: found.stat, worth: WORTH[found.stat] ?? 'none' };
  // The advanced copy's own ranges first; else the pool's, when the value fits them.
  const ranges = mod.ranges?.some((r) => r !== undefined) ? mod.ranges : fitting ? found.ranges : undefined;
  const varying = (ranges ?? []).flatMap((r, i) => (r && r.max > r.min ? [{ r, value: mod.values[i] }] : []));
  if (varying.length) {
    out.range = varying.map(({ r }) => `${r.min}-${r.max}`).join(' to ');
    const position = varying.reduce((sum, { r, value }) => {
      const lo = Math.min(Math.abs(r.min), Math.abs(r.max));
      const hi = Math.max(Math.abs(r.min), Math.abs(r.max));
      return sum + Math.max(0, Math.min(1, (Math.abs(value ?? lo) - lo) / (hi - lo)));
    }, 0);
    out.position = position / varying.length;
  }
  return out;
}

/** For each of item.mods, the Heart of the Well mod it is; undefined for other lines. */
export function heartMods(item: ParsedItem): (HeartMod | undefined)[] {
  return item.mods.map((mod) => (mod.source === 'enchant' || mod.source === 'rune' || mod.source === 'implicit' ? undefined : heartModOf(mod)));
}

/**
 * A desecrated mod not yet revealed: which side it takes, or 'unknown' when
 * the line doesn't say. The game draws it in abyssal glyphs; how a copy
 * words it isn't confirmed, so the likely wordings all count: "Unrevealed
 * Desecrated Suffix", "Unrevealed Prefix Modifier", "Desecrated Modifier",
 * "Veiled Prefix".
 */
export function unrevealedSide(text: string): 'prefix' | 'suffix' | 'unknown' | undefined {
  const m = /^(?:(?:unrevealed|veiled)\s+(?:desecrated\s+)?|desecrated\s+)(prefix|suffix|modifier)(?:\s+modifier)?$/i.exec(text.trim());
  if (!m) return undefined;
  const side = m[1]!.toLowerCase();
  return side === 'prefix' || side === 'suffix' ? side : 'unknown';
}

/** The trade site's count of a listing's unrevealed mods. */
export const UNREVEALED_STAT = 'pseudo.pseudo_number_of_unrevealed_mods';

/** Why each kind of line starts on or off, for the overlay's tooltip. */
export function heartWhy(mod: HeartMod, setsPrice: boolean): { on: boolean; why: string } {
  if (mod.worth === 'sets') {
    return {
      on: true,
      why:
        "Extra Damage is what sets a Heart of the Well's price (Dec 19 2026: copies with it asked 1 to 2 div, " +
        '2 div at the top rolls; copies without it, 5 to 15 chaos). Starts on.',
    };
  }
  if (mod.worth === 'lifts') {
    return setsPrice
      ? { on: false, why: '+1% maximum resistance adds little beside the Extra Damage line, which sets the price. Starts off.' }
      : { on: true, why: '+1% maximum resistance lifts a Heart of the Well a little (Dec 19 2026: about 1 div, against 5 to 15 chaos). Starts on.' };
  }
  return {
    on: false,
    why: "Barely moves a Heart of the Well's price (Dec 19 2026: copies with only lines like this asked 5 to 15 chaos). Starts off.",
  };
}
