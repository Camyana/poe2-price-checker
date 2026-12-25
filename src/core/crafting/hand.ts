import { affixLimits, countSide, magicOnly, modRanges, sortAffixes } from './item';
import { modKey } from './pools';
import { noMoreCrafted, runesOn } from './runes';
import type { Affix, CraftItem, CraftMod, CraftRarity } from './types';

/**
 * Setting an item up by hand: any modifier in any free place, at any value.
 * It costs nothing and no currency's rules apply, but the result is still an
 * item the game could have: the number of modifiers, their item levels, one of
 * a kind and the runes some need are kept to.
 */

/** What makes a modifier special. Crafted, desecrated and Bloodforged ones come once per item. */
export type AffixFlags = Pick<Affix, 'crafted' | 'fractured' | 'desecrated' | 'bloodforged'>;

const ONCE = [
  ['desecrated', 'It already has a desecrated modifier.'],
  ['bloodforged', 'It already has a Bloodforged modifier.'],
] as const;

const RARITIES: CraftRarity[] = ['Normal', 'Magic', 'Rare'];

const sameStat = (a: Affix, mod: CraftMod) => !!a.mod && modKey(a.mod) === modKey(mod);

function flagsOf({ crafted, fractured, desecrated, bloodforged }: Affix): AffixFlags {
  return { ...(crafted && { crafted }), ...(fractured && { fractured }), ...(desecrated && { desecrated }), ...(bloodforged && { bloodforged }) };
}

/** Values as far up their ranges as `like` rolled, or halfway. */
function valuesFor(mod: CraftMod, like?: Affix): number[] {
  const before = like?.mod ? modRanges(like.mod) : [];
  return modRanges(mod).map(({ min, max, decimals }, i) => {
    const old = before[i];
    const value = like?.values[i];
    const part = old && value !== undefined && old.max > old.min ? Math.min(Math.max((value - old.min) / (old.max - old.min), 0), 1) : 0.5;
    return Number((min + part * (max - min)).toFixed(decimals));
  });
}

/**
 * The modifiers that make way for `mod`: ones of the same kind, else the one
 * in the place the player picked.
 */
function makesWay(item: CraftItem, mod: CraftMod, place?: Affix): Affix[] {
  const alike = item.affixes.filter((a) => a.mod?.groups.some((g) => mod.groups.includes(g)));
  if (alike.length) return alike;
  return place && place.side === mod.side ? [place] : [];
}

/** Why a modifier can't be put on the item by hand, or null. */
export function cantSet(item: CraftItem, mod: CraftMod, flags: AffixFlags = {}, place?: Affix): string | null {
  if (mod.side === '-') return 'It isn’t a prefix or a suffix.';
  if (mod.level > item.itemLevel) return `Needs item level ${mod.level}. Click the item level to change it.`;
  const gone = makesWay(item, mod, place);
  const rest = { ...item, affixes: item.affixes.filter((a) => !gone.includes(a)) };
  if (mod.rune && !runesOn(item).includes(mod.rune)) return `Needs ${mod.rune} in a socket first.`;
  const crafted = flags.crafted ? noMoreCrafted(item, rest.affixes) : null;
  if (crafted) return crafted;
  for (const [flag, reason] of ONCE) if (flags[flag] && rest.affixes.some((a) => a[flag])) return reason;
  const side = mod.side;
  if (countSide(rest, side) < affixLimits(rest, magicOnly(item) ? 'Magic' : 'Rare')[side]) return null;
  return `No room for another ${side === 'P' ? 'prefix' : 'suffix'}. Click the one to replace on the item first.`;
}

/** The item with the rarity its modifiers need, if it had a lower one. */
function atLeast(item: CraftItem): CraftItem {
  const rarity = RARITIES.slice(RARITIES.indexOf(item.rarity)).find((r) => fitsRarity(item, r));
  return rarity && rarity !== item.rarity ? { ...item, rarity } : item;
}

/** Puts a modifier on the item. Another tier of one it has keeps how well that one rolled. */
export function setMod(item: CraftItem, mod: CraftMod, flags: AffixFlags = {}, place?: Affix): { item: CraftItem; affix: Affix } {
  const gone = makesWay(item, mod, place);
  const before = gone.find((a) => sameStat(a, mod));
  const affix: Affix = { side: mod.side === 'S' ? 'S' : 'P', mod, values: valuesFor(mod, before), ...(before && flagsOf(before)), ...flags };
  const spot = gone.find((a) => a.side === affix.side);
  const affixes = item.affixes.flatMap((a) => (a === spot ? [affix] : gone.includes(a) ? [] : [a]));
  return { item: atLeast({ ...item, affixes: spot ? affixes : sortAffixes([...affixes, affix]) }), affix };
}

/** Changes one modifier where it is: its values, or whether it's fractured. */
export function changeAffix(item: CraftItem, affix: Affix, change: Partial<Pick<Affix, 'values' | 'fractured'>>): { item: CraftItem; affix: Affix } {
  const next = { ...affix, ...change };
  return { item: { ...item, affixes: item.affixes.map((a) => (a === affix ? next : a)) }, affix: next };
}

export function removeAffix(item: CraftItem, affix: Affix): CraftItem {
  return { ...item, affixes: item.affixes.filter((a) => a !== affix) };
}

/** Whether the item's modifiers fit a rarity. */
export function fitsRarity(item: CraftItem, rarity: CraftRarity): boolean {
  if (rarity === 'Rare' && magicOnly(item)) return false;
  const limits = affixLimits(item, rarity);
  return (['P', 'S'] as const).every((side) => countSide(item, side) <= limits[side]);
}
