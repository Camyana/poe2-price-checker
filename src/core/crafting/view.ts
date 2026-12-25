import { essenceFlags, ORBS, type CraftAction, type EssenceAction, type OrbTier } from './actions';
import type { AffixFlags } from './hand';
import { modText, openSides, takenGroups } from './item';
import { essenceMods } from './pools';
import type { Affix, CraftItem, CraftMod, Family, ItemPool, Side } from './types';

/** One tier in the "What can roll" list. */
export interface TierRow {
  mod: CraftMod;
  /** 1 is the best tier these items have. */
  tier: number;
  text: string;
  weight: number;
  guess: boolean;
  /** Chance to be the mod the currency adds; 0 when it can't be. */
  chance: number;
  /** The item's level is too low for it. */
  tooHigh: boolean;
}

/** One stat in the "What can roll" list, with its tiers. */
export interface FamilyRow {
  key: string;
  /** The best tier the item's level allows, or the lowest tier when none does. */
  text: string;
  /** Weight of all its tiers the item's level allows. */
  weight: number;
  guess: boolean;
  chance: number;
  /** The item already has a mod of this kind, so it can't roll. */
  taken: boolean;
  tiers: TierRow[];
}

/**
 * The stats one side can roll, most common first. The order doesn't depend
 * on `chances`, so the list holds still while the pointer moves over the
 * currencies.
 */
export function familyRows(pool: ItemPool, item: CraftItem, side: Side, chances: ReadonlyMap<CraftMod, number>): FamilyRow[] {
  const taken = takenGroups(item);
  return pool.families
    .filter((f) => f.side === side)
    .map((f) => familyRow(f, item, chances, taken))
    .sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text));
}

function familyRow(family: Family, item: CraftItem, chances: ReadonlyMap<CraftMod, number>, taken: Set<string>): FamilyRow {
  const tiers = family.tiers.map(({ mod, weight, guess }, i) => ({
    mod,
    tier: i + 1,
    text: modText(mod),
    weight,
    guess,
    chance: chances.get(mod) ?? 0,
    tooHigh: mod.level > item.itemLevel,
  }));
  const reachable = tiers.filter((t) => !t.tooHigh);
  return {
    key: family.key,
    text: (reachable[0] ?? tiers[tiers.length - 1]!).text,
    weight: reachable.reduce((sum, t) => sum + t.weight, 0),
    guess: reachable.some((t) => t.guess),
    chance: tiers.reduce((sum, t) => sum + t.chance, 0),
    taken: family.tiers.some((t) => t.mod.groups.some((g) => taken.has(g))),
    tiers,
  };
}

export type SpecialKind = 'desecrated' | 'essence' | 'rune' | 'bloodforged';

/** A modifier no orb adds. */
export interface SpecialMod {
  mod: CraftMod;
  text: string;
  /** What it's like once it's on an item. */
  flags: AffixFlags;
  /** The abyss lord, the essence or the rune it's from. */
  from?: string;
}

/** The modifiers on one side that only bones, only essences and alloys, only Bloodvials give, or that need a rune the pool isn't for. */
export function specialMods(pool: ItemPool, side: Side): { kind: SpecialKind; mods: SpecialMod[] }[] {
  const ordinary = new Set(pool.mods.map((m) => m.mod));
  const only = (mods: CraftMod[], flags: AffixFlags): SpecialMod[] =>
    mods.filter((m) => m.side === side).map((mod) => ({ mod, text: modText(mod), flags, ...(mod.lord ? { from: mod.lord } : {}) }));
  const essences = essenceMods(pool).filter(([, mod]) => mod.side === side && !ordinary.has(mod));
  const runes = [...pool.runes].flatMap(([from, mods]) => mods.map((m) => ({ mod: m.mod, from }))).filter(({ mod }) => mod.side === side && !ordinary.has(mod));
  const groups: { kind: SpecialKind; mods: SpecialMod[] }[] = [
    { kind: 'desecrated', mods: only(pool.desecrated, { desecrated: true }) },
    { kind: 'essence', mods: essences.map(([from, mod]) => ({ mod, text: modText(mod), flags: essenceFlags(from), from })) },
    { kind: 'rune', mods: runes.map(({ mod, from }) => ({ mod, text: modText(mod), flags: {}, from })) },
    { kind: 'bloodforged', mods: only(pool.bloodforged, { bloodforged: true, fractured: true }) },
  ];
  return groups.filter((g) => g.mods.length);
}

/** What an essence adds: "+(17-20) to Strength, Dexterity or Intelligence" where it's one of a few. */
export function essenceText({ mods }: EssenceAction): string {
  const texts = mods.map(modText);
  const first = texts[0]!;
  let same = first.length;
  while (!texts.every((t) => t.startsWith(first.slice(0, same)))) same--;
  const rest = texts.map((t) => t.slice(same));
  return texts.length < 2 ? first : `${first.slice(0, same)}${rest.slice(0, -1).join(', ')} or ${rest[rest.length - 1]}`;
}

/** The tiers of an affix's stat next to its own, for one step up or down; none for mods outside the ordinary pool. */
export function nextTiers(pool: ItemPool, affix: Affix): { better?: CraftMod; worse?: CraftMod } {
  const tiers = pool.families.find((f) => f.tiers.some((t) => t.mod === affix.mod))?.tiers;
  const at = tiers?.findIndex((t) => t.mod === affix.mod) ?? -1;
  return tiers ? { better: tiers[at - 1]?.mod, worse: tiers[at + 1]?.mod } : {};
}

/** An affix's tier, 1 being the best; undefined for mods outside the ordinary pool. */
export function affixTier(pool: ItemPool, affix: Affix): number | undefined {
  if (!affix.mod) return undefined;
  const mod = affix.mod;
  const family = pool.families.find((f) => f.tiers.some((t) => t.mod === mod));
  return family ? family.tiers.findIndex((t) => t.mod === mod) + 1 : undefined;
}

/** The orb that adds the item's next mod: what the list shows the chances of until another is pointed at. */
export function nextOrb(item: CraftItem, tier: OrbTier): CraftAction | undefined {
  const label =
    item.rarity === 'Normal' ? 'Transmute' : item.rarity === 'Magic' ? (openSides(item).length ? 'Augment' : 'Regal') : openSides(item).length ? 'Exalt' : 'Chaos';
  return ORBS.find((o) => o.label === label && o.tier === tier);
}

/** "12%", "4.2%", "0.35%": three digits at most, and never a flat 0 for something that can happen. */
export function percent(chance: number): string {
  const p = chance * 100;
  if (p === 0) return '0%';
  if (p < 0.01) return '<0.01%';
  if (p < 1) return `${Number(p.toFixed(2))}%`;
  return p < 10 ? `${Number(p.toFixed(1))}%` : `${Math.round(p)}%`;
}
