import type { TradeItemGroup } from '../trade/types';
import { blocks, type FilterBlock, type FilterDocument } from './document';
import { itemSoundFor, removeItemSound } from './item-sounds';
import { removeOverride } from './overrides';
import { currentBase } from './renamed-bases';
import { addBaseType, baseTypes, otherConditions, removeBaseType } from './tiers';

/**
 * Uniques a NeverSink filter has no tier for. NeverSink tiers every unique by
 * its base type ("$type->uniques $tier->t1" down to "$tier->hideable"); a
 * unique on any other base falls through to the list's last rule,
 * "$tier->restex": his "unknown item" warning, a magenta box with cyan text,
 * a pink beam and a pink pentagon, there so a player notices the filter is
 * out of date. Each patch brings uniques the tiers don't name yet: PoE2 1.0
 * added about 60 (Nightwalker on Frayed Shoes, Alpha's Howl on Plumed Cap…)
 * and Runemastered and Runeforged copies of older ones, and NeverSink's
 * 1.0.1a still missed them (checked Dec 18 2026).
 *
 * The designer gives those bases a tier when it opens a filter. With
 * poe.ninja prices the price picks it (priceTier); without, a Runemastered
 * or Runeforged base goes where its plain base is and any other to Tier 3,
 * the regular unique look. The warning stays for whatever the trade site
 * doesn't know either.
 *
 * A patch can also rename or drop such a base, and one name the game no
 * longer has stops the whole filter loading. dropGoneUniques takes out the
 * ones the trade site no longer lists.
 *
 * Prices drift over a league, so planUniqueTiers / applyUniqueTiers re-tier
 * the bases the filter already names too (the Prices page's Update uniques
 * button), within NeverSink's value tiers only.
 */

/** A base type that has uniques, and their names. */
export interface UniqueBase {
  base: string;
  uniques: string[];
}

/** A unique's price in a league, from poe.ninja (uncorrupted copies). */
export interface UniquePrice {
  /** Base type, e.g. "Frayed Shoes". */
  base: string;
  /** Unique name, e.g. "Nightwalker". */
  name: string;
  /** In divine orbs. */
  value: number;
  /** Copies listed for sale: a price from a handful of listings says little. */
  listings: number;
  /** Art URL. */
  icon?: string;
}

export interface UniquePlacement extends UniqueBase {
  /** The tier rule the base was added to. */
  tier: FilterBlock;
  /** The base's priciest unique, when poe.ninja priced it. */
  top?: UniquePrice;
}

/**
 * Lowest price (in divine orbs) for each of NeverSink's unique tiers; under
 * the last floor a unique is "can be hidden". Set against poe.ninja on
 * Dec 18 2026, when 1 div was 248 ex: Tier 1 from 1 div, Tier 2 from about
 * 25 ex, Tier 3 from about 5 ex.
 */
export const UNIQUE_TIER_FLOORS: readonly { tier: string; min: number }[] = [
  { tier: 't1', min: 1 },
  { tier: 't2', min: 0.1 },
  { tier: 't3', min: 0.02 },
];
const LOWEST_TIER = 'hideable';
/**
 * NeverSink's unique tiers that go by value, best first. His others
 * (early league, boss drops, Sekhema rings…) are his own picks and stay.
 */
export const VALUE_TIERS: readonly string[] = ['t1', 't2', 'multispecialhigh', 'multispecial', 't3', LOWEST_TIER];
/** With fewer listings than this a price can't lift a unique above Tier 2: one seller can ask anything. */
export const FEW_LISTINGS = 5;

/** The trade site's name for a unique it lists before the game has it. */
const PLACEHOLDER = 'INCOMPLETE';
const UNIQUES = 'uniques';
const WARNING_TIER = 'restex';
const DEFAULT_TIER = 't3';
/** "Runemastered Plumed Cap" -> "Plumed Cap". */
const VARIANT = /^(?:Runemastered|Runeforged) (.+)$/;

/** Every base type with a unique, from the trade site's /data/items, by the name the game has for it now. */
export function uniqueBasesFromTrade(groups: TradeItemGroup[]): UniqueBase[] {
  const byBase = new Map<string, string[]>();
  for (const group of groups) {
    for (const entry of group.entries) {
      if (!entry.flags?.unique || !entry.type || !entry.name || entry.name === PLACEHOLDER) continue;
      // Around a patch the site can still list a base by its old name, which the game refuses.
      const base = currentBase(entry.type);
      const names = byBase.get(base) ?? [];
      if (!names.includes(entry.name)) names.push(entry.name);
      byBase.set(base, names);
    }
  }
  return [...byBase].map(([base, uniques]) => ({ base, uniques }));
}

/** NeverSink's warning rule for uniques nothing above it catches, if the filter has one. */
export function uniqueWarningRule(doc: FilterDocument): FilterBlock | undefined {
  return blocks(doc).find((b) => b.type === UNIQUES && b.tier === WARNING_TIER);
}

/** Unique bases that no rule of the uniques list names, so the warning catches them. */
export function unlistedUniques(doc: FilterDocument, known: UniqueBase[]): UniqueBase[] {
  if (!uniqueWarningRule(doc)) return [];
  const named = new Set(blocks(doc).filter((b) => b.type === UNIQUES).flatMap(baseTypes));
  return known.filter((u) => !named.has(u.base));
}

const tierRank = (tier: string) => {
  const i = UNIQUE_TIER_FLOORS.findIndex((f) => f.tier === tier);
  return i === -1 ? UNIQUE_TIER_FLOORS.length : i;
};

function tierForValue(value: number): string {
  return UNIQUE_TIER_FLOORS.find((f) => value >= f.min)?.tier ?? LOWEST_TIER;
}

/**
 * Each unique's best price from enough listings to trust, on any base: a
 * Runemastered copy listed once is backed by its plain copy listed often
 * (Temporalis: 1 Runemastered Silk Robe at 1,350 div, 14 plain ones at
 * 1,440 div, poe.ninja Dec 19 2026).
 */
export function trustedPrices(prices: UniquePrice[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of prices) if (p.listings >= FEW_LISTINGS) out.set(p.name, Math.max(out.get(p.name) ?? 0, p.value));
  return out;
}

/**
 * A unique's tier by its price. A price from a handful of listings lifts it
 * no higher than Tier 2, unless a well-listed copy of the same unique
 * (`trusted`) is worth more.
 */
function uniqueTier(p: UniquePrice, trusted: ReadonlyMap<string, number>): string {
  const tier = tierForValue(p.value);
  if (p.listings >= FEW_LISTINGS) return tier;
  const backed = trusted.get(p.name);
  const twoTier = UNIQUE_TIER_FLOORS[1]!.tier;
  const cap = backed !== undefined && tierRank(tierForValue(backed)) < tierRank(twoTier) ? tierForValue(backed) : twoTier;
  return tierRank(tier) < tierRank(cap) ? cap : tier;
}

/**
 * The tier poe.ninja's prices put a base in, NeverSink's way: by price when
 * all its uniques agree, else one of his tiers for bases with a cheap and a
 * dear unique ("multispecialhigh" when one is Tier 1, "multispecial" when
 * one is Tier 2). `trusted` (trustedPrices of every base) can back a thinly
 * listed price. Undefined without prices.
 */
export function priceTier(prices: UniquePrice[], trusted: ReadonlyMap<string, number> = trustedPrices(prices)): string | undefined {
  if (!prices.length) return undefined;
  const tiers = prices.map((p) => uniqueTier(p, trusted));
  const best = tiers.reduce((a, b) => (tierRank(b) < tierRank(a) ? b : a));
  const worst = tiers.reduce((a, b) => (tierRank(b) > tierRank(a) ? b : a));
  if (best === worst) return best;
  if (best === 't1') return 'multispecialhigh';
  if (best === 't2') return 'multispecial';
  return DEFAULT_TIER;
}

/**
 * The unique tiers proper: rules that name bases with no condition but
 * Rarity. A tier switched off for running out of bases (no BaseType line
 * left) still counts, so it can fill up again.
 */
function tierRules(doc: FilterDocument): FilterBlock[] {
  return blocks(doc).filter(
    (b) => b.type === UNIQUES && b.tier !== WARNING_TIER &&
      (b.enabled ? baseTypes(b).length > 0 : !b.lines.some((l) => l.keyword === 'BaseType')) &&
      otherConditions(b).every((c) => /^Rarity\b/.test(c)),
  );
}

/** The unique tiers a base can be put in, in filter order (the warning rule is not one). */
export function uniqueTierRules(doc: FilterDocument): FilterBlock[] {
  return tierRules(doc);
}

/**
 * Adds a base to a tier, switching on a tier that had run out of bases. A
 * tier the loot level switched off (it still names bases) stays off.
 */
function addTo(tier: FilterBlock, base: string): void {
  const empty = !tier.lines.some((l) => l.keyword === 'BaseType');
  addBaseType(tier, base);
  if (empty) tier.enabled = true;
}

/**
 * Every rule of the uniques list that names bases with no condition but
 * Rarity, on or off: a base leaves all of them when it moves, so a tier the
 * loot level switched off doesn't keep a second copy.
 */
function namingRules(doc: FilterDocument): FilterBlock[] {
  return blocks(doc).filter(
    (b) => b.type === UNIQUES && b.tier !== WARNING_TIER && b.lines.some((l) => l.keyword === 'BaseType') &&
      otherConditions(b).every((c) => /^Rarity\b/.test(c)),
  );
}

/**
 * Moves bases between unique tiers: each leaves every other tier and joins
 * its new one. A tier left with no bases is switched off.
 */
function moveBases(doc: FilterDocument, moves: { base: string; to: FilterBlock }[]): void {
  const rules = namingRules(doc);
  for (const move of moves) {
    for (const rule of rules) if (rule !== move.to) removeBaseType(rule, move.base);
    addTo(move.to, move.base);
  }
  switchOffEmpty(rules);
}

/** Switches off tiers left with no bases: a BaseType line with no names would stop the game loading the filter. */
function switchOffEmpty(rules: FilterBlock[]): void {
  for (const rule of rules) {
    if (baseTypes(rule).length) continue;
    rule.lines = rule.lines.filter((l) => l.keyword !== 'BaseType');
    rule.enabled = false;
  }
}

/** Puts a base in one unique tier (one of uniqueTierRules), taking it out of the others. */
export function moveUniqueBase(doc: FilterDocument, base: string, to: FilterBlock): void {
  moveBases(doc, [{ base, to }]);
}

/**
 * Adds every unlisted unique base to a tier: the one its poe.ninja prices
 * pick (`prices`, any league's list), else for a Runemastered or Runeforged
 * base the first tier naming its plain base, else Tier 3. Returns what went
 * where; nothing changes in a filter without NeverSink's warning rule.
 */
export function placeUnlistedUniques(doc: FilterDocument, known: UniqueBase[], prices: UniquePrice[] = []): UniquePlacement[] {
  const missing = unlistedUniques(doc, known);
  if (!missing.length) return [];
  const rules = tierRules(doc);
  const byTag = (tag: string) => rules.find((b) => b.tier === tag);
  const fallback = byTag(DEFAULT_TIER);
  const tierOf = (base: string) => rules.find((b) => b.enabled && baseTypes(b).includes(base));
  const priced = new Map<string, UniquePrice[]>();
  for (const p of prices) {
    const base = currentBase(p.base);
    priced.set(base, [...(priced.get(base) ?? []), p]);
  }
  const trusted = trustedPrices(prices);
  // Pick every tier first, so a plain base placed here doesn't pull its variants along.
  const plan = missing.map((u) => {
    const own = priced.get(u.base) ?? [];
    const byPrice = priceTier(own, trusted);
    const plain = VARIANT.exec(u.base)?.[1];
    const top = own.length ? own.reduce((a, b) => (b.value > a.value ? b : a)) : undefined;
    return { ...u, top, tier: (byPrice && byTag(byPrice)) || (plain && tierOf(plain)) || fallback };
  });
  const placed: UniquePlacement[] = [];
  for (const p of plan) {
    if (!p.tier) continue;
    addTo(p.tier, p.base);
    placed.push({ base: p.base, uniques: p.uniques, tier: p.tier, ...(p.top ? { top: p.top } : {}) });
  }
  return placed;
}

/** A base the filter names whose price now says another of NeverSink's value tiers. */
export interface UniqueTierMove extends UniqueBase {
  from: FilterBlock;
  to: FilterBlock;
  /** Its priciest unique. */
  top: UniquePrice;
}

/**
 * Takes out Runemastered and Runeforged bases the trade site no longer lists
 * a unique on: patch 1.0.1 renamed "Runemastered Torment Jacket", and a
 * filter still naming it would not load ("No base types found exactly
 * matching …"). Only those copies, because the designer put them there from
 * the same list; a plain base missing from it is NeverSink's own pick. An
 * override or sound picked for the base goes too, as each writes a rule
 * naming it. Returns the names taken out; without the list nothing changes.
 */
export function dropGoneUniques(doc: FilterDocument, known: UniqueBase[]): string[] {
  const listed = new Set(known.map((u) => u.base));
  // A list without any such copy says nothing about which are gone.
  if (![...listed].some((base) => VARIANT.test(base))) return [];
  const rules = namingRules(doc);
  const gone = [...new Set(rules.flatMap(baseTypes))].filter((base) => VARIANT.test(base) && !listed.has(base));
  for (const base of gone) {
    for (const rule of rules) removeBaseType(rule, base);
    removeOverride(doc, base);
    removeOverride(doc, base, true);
    const sound = { item: base, unique: true };
    if (itemSoundFor(doc, sound)) removeItemSound(doc, sound);
  }
  if (gone.length) switchOffEmpty(rules);
  return gone;
}

/** Whether the filter has NeverSink's unique value tiers to re-tier. */
export function hasUniqueTiers(doc: FilterDocument): boolean {
  return tierRules(doc).some((b) => VALUE_TIERS.includes(b.tier ?? ''));
}

/**
 * How high each value tier sits, for the arrows: a mixed tier sits just
 * under the tier its dear unique is worth ("Mixed: one is Tier 1" between
 * Tier 1 and Tier 2), not under Tier 2 as NeverSink orders his rules.
 */
const TIER_HEIGHT: Record<string, number> = { t1: 0, multispecialhigh: 0.5, t2: 1, multispecial: 1.5, t3: 2, [LOWEST_TIER]: 3 };

/** Whether a move lifts a base (Tier 3 -> Tier 1) rather than drops it. */
export function isUniqueTierRise(move: UniqueTierMove): boolean {
  return (TIER_HEIGHT[move.to.tier ?? ''] ?? 9) < (TIER_HEIGHT[move.from.tier ?? ''] ?? 9);
}

/**
 * How `prices` would re-tier the unique bases the filter already names: each
 * base in one of NeverSink's value tiers (VALUE_TIERS) whose priceTier is
 * another of them. Bases without a price, those only in his other tiers, and
 * those whose priced tier the filter lacks stay where they are. So does a
 * base already in the tier its priciest unique's price reaches: priceTier
 * would put Mageblood's Utility Belt in a mixed tier for its cheap Ingenuity,
 * and a Runemastered copy listed once no higher than Tier 2, but neither is a
 * reason to take a unique worth hundreds of divines out of Tier 1. Thin or
 * mixed prices only hold a base back from rising. Bases in `keep` stay too.
 */
export function planUniqueTiers(doc: FilterDocument, prices: UniquePrice[], keep: ReadonlySet<string> = new Set()): UniqueTierMove[] {
  const rules = tierRules(doc).filter((b) => VALUE_TIERS.includes(b.tier ?? ''));
  const byTag = (tag: string) => rules.find((b) => b.tier === tag);
  const priced = new Map<string, UniquePrice[]>();
  for (const p of prices) priced.set(p.base, [...(priced.get(p.base) ?? []), p]);
  const trusted = trustedPrices(prices);
  const moves: UniqueTierMove[] = [];
  const seen = new Set<string>();
  for (const from of rules) {
    if (!from.enabled) continue;
    for (const base of baseTypes(from)) {
      if (seen.has(base) || keep.has(base)) continue;
      seen.add(base);
      const own = priced.get(base);
      const tag = own && priceTier(own, trusted);
      const to = tag && byTag(tag);
      if (!own || !to || to === from) continue;
      const top = own.reduce((a, b) => (b.value > a.value ? b : a));
      if (from.tier === tierForValue(top.value)) continue;
      moves.push({ base, uniques: [...new Set(own.map((p) => p.name))], from, to, top });
    }
  }
  return moves;
}

/**
 * Applies planUniqueTiers' moves: each base leaves every value tier and joins
 * its new one. A tier left with no bases is switched off (a BaseType line
 * with no names would stop the game loading the filter).
 */
export function applyUniqueTiers(doc: FilterDocument, moves: UniqueTierMove[]): void {
  const rules = tierRules(doc).filter((b) => VALUE_TIERS.includes(b.tier ?? ''));
  for (const move of moves) {
    for (const rule of rules) if (rule !== move.to) removeBaseType(rule, move.base);
    addTo(move.to, move.base);
  }
  for (const rule of rules) {
    if (!rule.enabled || baseTypes(rule).length) continue;
    rule.lines = rule.lines.filter((l) => l.keyword !== 'BaseType');
    rule.enabled = false;
  }
}
