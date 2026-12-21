import { blocks, findLine, type FilterBlock, type FilterDocument } from './document';
import { isCustomRule } from './custom-rules';
import { isParentTier, PARENT_TIERS, type ParentTier } from './parent-tiers';
import { addBaseType, baseTypes, blocksListing, canReceive, categoryKey, classItem, moveItem, otherConditions, placeItem } from './tiers';
import { setGemLook } from './gem-levels';
import { levelledGem, type LevelledGem } from './gem-names';
import { isOverride, overrideFor } from './overrides';

/**
 * The designer's Currency tab: every item sold on the Currency Exchange, the
 * tier the filter gives it, and auto-tiering by exalted value. A NeverSink
 * style filter keeps one tier list per kind of loot (currency, omens,
 * essences, lineage gems…), each with tiers S to E; auto-tiering moves an
 * item between those letters inside its own list, never into another list.
 */

/** Currency Exchange categories (poe.ninja overview types) in poe.ninja's order, with short names. */
export const EXCHANGE_CATEGORIES: readonly { type: string; label: string }[] = [
  { type: 'Currency', label: 'Currency' },
  { type: 'Fragments', label: 'Fragments' },
  { type: 'Abyss', label: 'Abyss' },
  { type: 'UncutGems', label: 'Uncut gems' },
  { type: 'LineageSupportGems', label: 'Lineage gems' },
  { type: 'Essences', label: 'Essences' },
  { type: 'SoulCores', label: 'Soul cores' },
  { type: 'Idols', label: 'Idols' },
  { type: 'Runes', label: 'Runes' },
  { type: 'Ritual', label: 'Omens' },
  { type: 'Expedition', label: 'Expedition' },
  { type: 'Delirium', label: 'Delirium' },
  { type: 'Breach', label: 'Breach' },
  { type: 'Verisium', label: 'Verisium' },
  { type: 'Forgemarks', label: 'Forgemarks' },
];

export function exchangeCategoryLabel(type: string): string {
  return EXCHANGE_CATEGORIES.find((c) => c.type === type)?.label ?? type.replace(/([a-z])([A-Z])/g, '$1 $2');
}

/**
 * Where an item the filter doesn't name yet belongs, by exchange category:
 * NeverSink tier lists to try, in order. Uncut gems are tiered by gem level,
 * not by name, so they have none.
 */
const LISTS_BY_TYPE: Record<string, string[]> = {
  Currency: ['currency'],
  Fragments: ['fragments->generic', 'fragments'],
  Abyss: ['currency'],
  UncutGems: [],
  LineageSupportGems: ['gems->lineage'],
  Essences: ['currency->essence'],
  SoulCores: ['sockets->general'],
  Idols: ['sockets->general'],
  Runes: ['sockets->general'],
  Ritual: ['currency->omen'],
  Expedition: ['currency'],
  Delirium: ['currency->emotions'],
  Breach: ['currency->catalysts'],
  Verisium: ['currency'],
  Forgemarks: ['xenotiering'],
};

/** Currencies a tier's minimum can be given in. */
export type PriceUnit = 'exalted' | 'chaos' | 'divine';

export const PRICE_UNITS: readonly { unit: PriceUnit; short: string; item: string }[] = [
  { unit: 'exalted', short: 'ex', item: 'Exalted Orb' },
  { unit: 'chaos', short: 'chaos', item: 'Chaos Orb' },
  { unit: 'divine', short: 'div', item: 'Divine Orb' },
];

export function isPriceUnit(value: unknown): value is PriceUnit {
  return PRICE_UNITS.some((u) => u.unit === value);
}

/** A tier's minimum price: an amount of one currency, such as 1 divine. */
export interface TierPrice {
  amount: number;
  unit: PriceUnit;
}

/**
 * The price an item needs for each tier. E's is a floor: 0 takes everything
 * cheaper than D, more than 0 leaves what is cheaper still for the hide rule.
 */
export type TierPrices = Record<ParentTier, TierPrice>;

export const DEFAULT_TIER_PRICES: TierPrices = {
  s: { amount: 1, unit: 'divine' },
  a: { amount: 15, unit: 'exalted' },
  b: { amount: 4, unit: 'exalted' },
  c: { amount: 1, unit: 'exalted' },
  d: { amount: 0.25, unit: 'exalted' },
  e: { amount: 0, unit: 'exalted' },
};

/** Today's exchange rates, as poe.ninja gives them. */
export interface ExchangeRates {
  exaltedPerDivine?: number;
  chaosPerDivine?: number;
}

/** How many exalted orbs one of `unit` is worth, if the rates say. */
export function exaltedPer(unit: PriceUnit, rates: ExchangeRates): number | undefined {
  if (unit === 'exalted') return 1;
  const div = rates.exaltedPerDivine;
  if (!(div! > 0)) return undefined;
  if (unit === 'divine') return div;
  return rates.chaosPerDivine! > 0 ? div! / rates.chaosPerDivine! : undefined;
}

/** Exalted value an item needs for each tier; E's is the floor below which items are hidden (0: none). */
export type TierThresholds = Record<ParentTier, number>;

/** Tier prices in exalted orbs at today's rates; undefined when a rate they need is missing. */
export function tierThresholds(prices: TierPrices, rates: ExchangeRates): TierThresholds | undefined {
  const out = {} as TierThresholds;
  for (const tier of PARENT_TIERS) {
    const { amount, unit } = prices[tier];
    const per = exaltedPer(unit, rates);
    if (per === undefined) return undefined;
    out[tier] = amount * per;
  }
  return out;
}

/** At least `min`, give or take rounding (a Divine Orb is worth 1 div however the rates were converted). */
const reaches = (exalted: number, min: number) => exalted >= min * (1 - 1e-9);

/** The tier an item worth `exalted` belongs in, or "hide" when it is cheaper than E's floor. */
export function tierForValue(exalted: number, thresholds: TierThresholds): ParentTier | 'hide' {
  if (!reaches(exalted, thresholds.e)) return 'hide';
  for (const tier of ['s', 'a', 'b', 'c', 'd'] as const) {
    if (reaches(exalted, thresholds[tier])) return tier;
  }
  return 'e';
}

/**
 * Tiers no price can land in with these minimums: one set at or above a
 * tier over it, or at or below E's floor.
 */
export function unreachableTiers(thresholds: TierThresholds): Set<ParentTier> {
  const out = new Set<ParentTier>();
  let above = Infinity;
  for (const tier of ['s', 'a', 'b', 'c', 'd'] as const) {
    if (Math.max(thresholds[tier], thresholds.e) >= above) out.add(tier);
    above = Math.min(above, thresholds[tier]);
  }
  if (thresholds.e > 0 && thresholds.e >= above) out.add('e');
  return out;
}

/** A tier list with letter tiers: the rule that takes items for each letter it has. */
export interface ValueList {
  key: string;
  tiers: Map<ParentTier, FilterBlock>;
  /**
   * Letters auto-tiering may put items in: the tiers that are on, plus tiers
   * that are off below the lowest one that is on (the filter's strictness
   * hides those) when a Hide rule after them can hide the item. Tiers that
   * are off above or between tiers that are on are unused, and skipped:
   * their items go to the next tier down that shows.
   * An empty tier that is off below the lowest one that is on was emptied
   * (moving its last item away switches a tier off, as hiding cheap items
   * does): it is usable, and filling it switches it on again.
   */
  usable: Set<ParentTier>;
  /** The list's Hide rule that hides what its switched-off low tiers hold ("exhide"). */
  hideFallback?: FilterBlock;
}

function isLevelingOnly(block: FilterBlock): boolean {
  const area = findLine(block, 'AreaLevel');
  return !!area && (area.operator === '<=' || area.operator === '<') && Number(area.values[0]) < 65;
}

/** The letter a rule's "$tier->x" tag names, if it is one of S to E. */
function letterOf(block: FilterBlock): ParentTier | undefined {
  const tier = block.tier?.toLowerCase();
  return tier && isParentTier(tier) ? tier : undefined;
}

/**
 * Tier lists that tier items by value: two or more "$tier->s".."$tier->e"
 * rules. Lists tiered another way (splinters by stack size, uncut gems by
 * level, levelling currency) don't count. The rule kept for a letter is the
 * first one of the list that can take items by name.
 */
export function valueLists(doc: FilterDocument): Map<string, ValueList> {
  const lists = new Map<string, ValueList>();
  const all = blocks(doc);
  for (const block of all) {
    const letter = letterOf(block);
    if (!letter || isCustomRule(block) || isLevelingOnly(block) || !canReceive(block)) continue;
    const key = categoryKey(block);
    let list = lists.get(key);
    if (!list) lists.set(key, (list = { key, tiers: new Map(), usable: new Set() }));
    if (!list.tiers.has(letter)) list.tiers.set(letter, block);
  }
  for (const [key, list] of lists) {
    if (list.tiers.size < 2) {
      lists.delete(key);
      continue;
    }
    const lastRule = Math.max(...[...list.tiers.values()].map((b) => all.indexOf(b)));
    // NeverSink's "exhide"; else the list's last plain Hide rule (not a supplies one in front of it).
    const hides = all.filter(
      (b, i) => i > lastRule && categoryKey(b) === key && b.enabled && b.visibility === 'Hide' && !isLevelingOnly(b) &&
        b.lines.some((l) => l.keyword === 'BaseType' && l.operator !== '!' && l.operator !== '!=') &&
        otherConditions(b).length === 0,
    );
    list.hideFallback = hides.find((b) => b.tier === 'exhide') ?? hides[hides.length - 1];
    const on = PARENT_TIERS.filter((t) => list.tiers.get(t)?.enabled);
    const lowestOn = on.length ? PARENT_TIERS.indexOf(on[on.length - 1]!) : -1;
    for (const [letter, block] of list.tiers) {
      const at = PARENT_TIERS.indexOf(letter);
      const empty = !block.enabled && baseTypes(block).length === 0;
      const hidden = !empty && at > lowestOn && !!list.hideFallback;
      const emptied = empty && on.length > 0 && at > lowestOn;
      if (block.enabled || hidden || emptied) list.usable.add(letter);
    }
  }
  return lists;
}

/** Whether a letter of the list is off because the filter's strictness hides it. */
export function isHiddenTier(list: ValueList, letter: ParentTier): boolean {
  const block = list.tiers.get(letter);
  return !!block && list.usable.has(letter) && !block.enabled && baseTypes(block).length > 0;
}

/** Whether a letter of the list is an emptied tier that auto-tiering may fill (switching it on). */
export function isEmptiedTier(list: ValueList, letter: ParentTier): boolean {
  const block = list.tiers.get(letter);
  return !!block && list.usable.has(letter) && !block.enabled && baseTypes(block).length === 0;
}

/** Why auto-tiering leaves an item alone. */
export type FixedReason =
  /** Tiered by gem level, item level or stack size, not by name (uncut gems, splinters, Verisium). */
  | 'other'
  /** In a special tier of its list (supplies, your own rule…), which auto-tiering keeps. */
  | 'special'
  /** The filter has no tier list for its kind of item. */
  | 'nolist';

export interface CurrencyStatus {
  /** The tier list the item is tiered in, or would be added to. */
  list?: string;
  /** Its letter tier in that list. */
  tier?: ParentTier;
  /** The rule of that list that names it (a letter tier, or a special one such as supplies). */
  rule?: FilterBlock;
  /** False when no rule names the item: auto-tiering would add it to `list`. */
  named: boolean;
  /** The rule that decides how it drops at endgame, if any names it. */
  shownBy?: FilterBlock;
  /** Named only in its list's Hide rule: hidden at every strictness, and auto-tier can bring it back. */
  hidden?: boolean;
  /** The player's override from the Items page, which wins over its tier. */
  override?: FilterBlock;
  fixed?: FixedReason;
}

/** The value list an exchange category's new items go to, if the filter has one. */
export function listForType(type: string, name: string, lists: Map<string, ValueList>): string | undefined {
  for (const want of LISTS_BY_TYPE[type] ?? []) {
    if (lists.has(want)) return want;
    const near = [...lists.keys()].find((k) => k.endsWith(`->${want}`) || k.startsWith(`${want}->`));
    if (near) return near;
  }
  return undefined;
}

/** How the filter tiers one Currency Exchange item. */
export function currencyStatus(
  doc: FilterDocument,
  name: string,
  type: string,
  lists: Map<string, ValueList> = valueLists(doc),
): CurrencyStatus {
  const shownBy = placeItem(doc, name).block;
  // A rule by the item's own class (NeverSink's logbook rule) isn't a tier list: the item can
  // still go into its value list, where moving it adds its class to the tier's Class line.
  // The player's override (overrides.ts) decides the look, but the item keeps its tier in the list.
  const listed = blocksListing(doc, name).filter((b) => !isLevelingOnly(b) && classItem(b) !== name && !isOverride(b));
  const status: CurrencyStatus = { named: listed.length > 0 };
  if (shownBy) status.shownBy = shownBy;
  const override = overrideFor(doc, name);
  if (override) status.override = override;

  const inValue = listed.filter((b) => lists.has(categoryKey(b)));
  if (!inValue.length) {
    if (listed.length || (LISTS_BY_TYPE[type] && !LISTS_BY_TYPE[type]!.length)) {
      // Named only in lists tiered another way (splinters, Verisium stacks, vault keys), or an uncut gem.
      status.fixed = 'other';
      return status;
    }
    const list = listForType(type, name, lists);
    if (list) status.list = list;
    else status.fixed = 'nolist';
    return status;
  }

  // Named in more than one value list (rare): prefer the one its category belongs in.
  const preferred = listForType(type, name, lists);
  status.list = inValue.some((b) => categoryKey(b) === preferred) ? preferred! : categoryKey(inValue[0]!);
  const own = inValue.filter((b) => categoryKey(b) === status.list);
  const lettered = own.filter((b) => letterOf(b) && !isCustomRule(b));
  const rule = lettered.find((b) => b.enabled) ?? lettered[0];
  if (rule) {
    status.rule = rule;
    status.tier = letterOf(rule);
    return status;
  }
  // Only in its list's Hide rule: hidden, by hand or for being cheaper than E's floor.
  const hide = lists.get(status.list)!.hideFallback;
  if (hide && own.every((b) => b === hide)) {
    status.rule = hide;
    status.hidden = true;
    return status;
  }
  // Only in supplies or your own rule: those stay as they are.
  status.rule = own.find((b) => b.visibility !== 'Hide') ?? own[0];
  status.fixed = 'special';
  return status;
}

/**
 * The usable letter of the list nearest to the wanted one. When the list
 * doesn't use the wanted letter (it lacks it, or has it switched off between
 * tiers that are on), the item goes to the next lower tier that shows: its
 * price still meets that tier's minimum, where a higher tier's it wouldn't.
 * If no lower tier shows, the next higher one (a loud drop beats a missed
 * one), else a lower tier the filter's strictness hides.
 */
export function nearestTier(list: ValueList, wanted: ParentTier): ParentTier | undefined {
  if (list.usable.has(wanted)) return wanted;
  const at = PARENT_TIERS.indexOf(wanted);
  const lower = PARENT_TIERS.slice(at + 1).filter((t) => list.usable.has(t));
  const shows = lower.find((t) => list.tiers.get(t)!.enabled || isEmptiedTier(list, t));
  if (shows) return shows;
  for (let i = at - 1; i >= 0; i--) if (list.usable.has(PARENT_TIERS[i]!)) return PARENT_TIERS[i];
  return lower[0];
}

/**
 * The list whose look stands for the tier prices: NeverSink's plain currency
 * list (omens, essences, catalysts and the rest share its colours), else the
 * value list naming the most items.
 */
export function mainValueList(lists: Map<string, ValueList>): ValueList | undefined {
  const currency = lists.get('currency');
  if (currency) return currency;
  const size = (l: ValueList) => [...l.tiers.values()].reduce((n, b) => n + baseTypes(b).length, 0);
  return [...lists.values()].sort((a, b) => size(b) - size(a))[0];
}

/** How an item auto-tiered to a letter of a list drops. */
export interface TierLook {
  /** The letter it lands in: another one when the list doesn't use the wanted one (see nearestTier). */
  tier: ParentTier;
  rule: FilterBlock;
  /** False when the filter's strictness hides that tier, so the item goes to the list's Hide rule. */
  shown: boolean;
}

/** The rule an item worth a letter lands in, and whether it shows there. */
export function tierLook(list: ValueList, wanted: ParentTier): TierLook | undefined {
  const tier = nearestTier(list, wanted);
  const rule = tier && list.tiers.get(tier);
  if (!tier || !rule) return undefined;
  // An emptied tier switches on again when auto-tiering fills it.
  const shown = rule.visibility !== 'Hide' && (rule.enabled || isEmptiedTier(list, tier));
  return { tier, rule, shown };
}

/**
 * An item to show a tier's look with: the most traded one (of exchange
 * category `type`, when given) that `tierForValue` puts in `place` at these
 * prices, so S reads "Divine Orb" rather than a rare fragment.
 */
export function tierSample<T extends ValuedItem & { volume?: number }>(
  items: readonly T[],
  thresholds: TierThresholds,
  place: TierPlace,
  type?: string,
): T | undefined {
  let best: T | undefined;
  for (const item of items) {
    if (!(item.exalted > 0) || (type && item.type !== type) || tierForValue(item.exalted, thresholds) !== place) continue;
    const more = (item.volume ?? 0) - (best?.volume ?? 0);
    if (!best || more > 0 || (more === 0 && item.exalted > best.exalted)) best = item;
  }
  return best;
}

/** An item with its Currency Exchange price. */
export interface ValuedItem {
  name: string;
  /** Exchange category (poe.ninja overview type). */
  type: string;
  /** Price of one, in exalted orbs. */
  exalted: number;
}

/** Where an item sits or goes: a letter tier, or its list's Hide rule. */
export type TierPlace = ParentTier | 'hide';

export interface TierMove {
  name: string;
  list: string;
  /** Current letter ("hide" when only the Hide rule names it), undefined for an item the filter doesn't name yet. */
  from?: TierPlace;
  to: TierPlace;
  /** The rule it goes into. */
  target: FilterBlock;
  exalted: number;
}

/**
 * Where each item should sit by value. Items already in the right tier, in
 * a special tier, tiered another way, or in `keep` don't move. A tier a list
 * doesn't have (or has switched off) sends its items to the next tier down
 * that shows (see nearestTier). Items cheaper than E's floor go to the
 * list's Hide rule (unless the filter's strictness already hides their
 * tier); a list without one puts them in its lowest tier.
 */
export function planAutoTier(
  doc: FilterDocument,
  items: ValuedItem[],
  thresholds: TierThresholds,
  keep: ReadonlySet<string> = new Set(),
): TierMove[] {
  const lists = valueLists(doc);
  const moves: TierMove[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.name) || keep.has(item.name) || !(item.exalted > 0)) continue;
    seen.add(item.name);
    const status = currencyStatus(doc, item.name, item.type, lists);
    if (status.fixed || !status.list) continue;
    const list = lists.get(status.list)!;
    const from: TierPlace | undefined = status.hidden ? 'hide' : status.tier;
    const wanted = tierForValue(item.exalted, thresholds);
    let to: TierPlace | undefined;
    if (wanted !== 'hide') to = nearestTier(list, wanted);
    else if (!list.hideFallback) to = nearestTier(list, 'e');
    else if (from === 'hide' || (from && isHiddenTier(list, from))) continue;
    else to = 'hide';
    if (!to || to === from) continue;
    const target = to === 'hide' ? list.hideFallback! : list.tiers.get(to)!;
    const move: TierMove = { name: item.name, list: list.key, to, target, exalted: item.exalted };
    if (from) move.from = from;
    moves.push(move);
  }
  return moves;
}

/**
 * Moves items to letter tiers of their lists (or their lists' Hide rules)
 * without switching any tier on or off. An item put in a tier the filter's
 * strictness hides is added to the list's Hide rule too, so it is hidden
 * like the rest of that tier instead of falling through to a catch-all rule.
 */
export function moveToTiers(doc: FilterDocument, moves: { name: string; target: FilterBlock }[]): void {
  const all = blocks(doc);
  const wasOn = new Map(all.map((b) => [b.id, b.enabled]));
  const lists = valueLists(doc);
  const hideAfter: [string, FilterBlock][] = [];
  const refilled = new Set<FilterBlock>();
  // An uncut gem level can't be named in a tier: it gets a rule of its own with the tier's look, last
  // (adding a rule renumbers the rest).
  const gems: [LevelledGem, FilterBlock][] = [];
  for (const { name, target } of moves) {
    const live = all.find((b) => b.id === target.id);
    if (!live) throw new Error(`The rule for ${name} is no longer in the filter.`);
    const gem = levelledGem(name);
    if (gem) {
      gems.push([gem, live]);
      continue;
    }
    const list = lists.get(categoryKey(live));
    const letter = letterOf(live);
    if (list?.hideFallback && letter && isHiddenTier(list, letter)) hideAfter.push([name, list.hideFallback]);
    if (list && letter && isEmptiedTier(list, letter)) refilled.add(live);
    moveItem(doc, name, live);
  }
  // moveItem switches its target on and switches off rules it empties: put back
  // every rule that still names items the way it was, except emptied tiers filled again.
  for (const block of all) {
    if (baseTypes(block).length && !refilled.has(block)) block.enabled = wasOn.get(block.id) ?? block.enabled;
  }
  for (const [name, hide] of hideAfter) addBaseType(hide, name);
  for (const [gem, look] of gems) setGemLook(doc, gem, { block: look, hide: look.visibility === 'Hide' });
}

export function moveToTier(doc: FilterDocument, name: string, target: FilterBlock): void {
  moveToTiers(doc, [{ name, target }]);
}

/**
 * Applies a plan from planAutoTier to the same document. `hidden` counts the
 * items (moved or added) that went to a Hide rule.
 */
export function applyAutoTier(doc: FilterDocument, moves: TierMove[]): { moved: number; added: number; hidden: number } {
  moveToTiers(doc, moves);
  return {
    moved: moves.filter((m) => m.from).length,
    added: moves.filter((m) => !m.from).length,
    hidden: moves.filter((m) => m.to === 'hide').length,
  };
}
