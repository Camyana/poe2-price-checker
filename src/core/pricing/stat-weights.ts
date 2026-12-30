/**
 * Weighs an item's stats: which of them raise its price (the player asked
 * 2026-12-17: price check a unique with no stat selected, then press a
 * button to see which stats make it worth more; then "can weapons also
 * have dps checked" and "don't restrict this to uniques").
 *
 * It prices any copy (a unique with no stat filters, or any rare or magic
 * item of the base), then each line alone at this item's value or better,
 * and compares the two: a line whose copies ask twice what any copy asks is
 * what the price rides on. Weapon damage and defences are weighed as their
 * totals (Physical DPS, Energy Shield...) in place of the mods that raise
 * them, and on rares and magic items resistances and attributes fed by two
 * or more lines as their pseudo total. Each line costs one trade search (and
 * a fetch), so it runs only when asked, one line at a time through the
 * shared rate limiter.
 *
 * It reads asking prices, not sales, and weighs lines one at a time: two
 * rolls that only matter together show as small on their own, and on a rare
 * the combination is worth more than any one mod.
 *
 * Kept free of heavy imports: the overlay uses weighKey and weighableLines.
 */
import { expectedOf } from './estimate';
import { comparedRarity } from './rarity';
import type { Listing, Price, PriceResult, PropertyFilterDraft, SearchDraft, StatFilterDraft } from './types';
import { describeCheckError } from '../trade/check-error';
import { explicitId } from '../trade/stat-index';
import { isWaystoneDraft } from './waystone';

/** How much a line raises the price: drives it, some, none, or no other copy listed has a value this good. */
export type WeightVerdict = 'drives' | 'some' | 'none' | 'unlisted';

/** At this many times any copy's price or more, a line drives the price. */
export const DRIVES_AT = 1.5;
/** From this many times any copy's price, a line adds something. Under it the gap is noise between asks. */
export const SOME_AT = 1.15;
/** At most this many lines are weighed: each one is a search (2 per 5 s at the live limits). */
export const MAX_WEIGHED = 10;

/** The item's own mod lines that are weighed: not implicits (the base's), runes or enchants (added by players). */
const OWN_SOURCES = new Set(['explicit', 'fractured', 'desecrated', 'crafted', 'sanctified']);
/** Totals weighed first, in this order: damage, then defences, then a waystone's totals. */
const MAIN_PROPERTIES = [
  'dps', 'pdps', 'edps', 'ar', 'ev', 'es', 'ward', 'spirit',
  'map_iir', 'map_packsize', 'map_rare_monsters', 'map_magic_monsters', 'map_bonus',
];
/** Weighed after the mod lines. Attacks per second isn't: DPS already counts it. */
const LATE_PROPERTIES = ['crit', 'block'];

/** One line to weigh: a stat filter, or a property filter (DPS, armour...). */
export interface WeighLine {
  kind: 'stat' | 'property';
  id: string;
  /** A stat's other ids the site words alike (StatFilterDraft.anyOf). */
  anyOf?: string[];
  label: string;
  itemValue: number;
  min?: number;
  max?: number;
}

/** What the listings of one search say the item goes for. */
export interface WeighedPrice {
  /** Listings that match, not counting the player's own. */
  count: number;
  /**
   * The expected sale price (the middle of the 3 cheapest, as the Estimated
   * Value card) or, with fewer listed, the cheapest; in `unit`.
   */
  worth?: number;
  /** "exalted" when currency rates were loaded, else the currency the asks were in. */
  unit?: string;
  /** The same price for display (divine, exalted or alchemy). */
  price?: Price;
  /** Fewer than 3 listed: the price is the cheapest ask alone. */
  thin?: boolean;
}

export interface StatWeight extends Partial<WeighedPrice> {
  kind: 'stat' | 'property';
  /** The filter's id: the line of the draft it weighs. */
  id: string;
  label: string;
  /** The filter searched: the line's min (or max), this item's value or better. */
  min?: number;
  max?: number;
  state: 'waiting' | 'running' | 'done' | 'failed';
  /** Its price over any copy's. */
  lift?: number;
  verdict?: WeightVerdict;
}

export interface WeighReport {
  /** The item and its values (weighKey), so a report never lands on another item. */
  key: string;
  /** Any copy: the unique, or any item of the base and rarity, with no stat filters. */
  base?: WeighedPrice;
  baseState: 'running' | 'done' | 'failed';
  stats: StatWeight[];
  /** Lines not searched because every copy listed has the same roll as this one. */
  same: { kind: 'stat' | 'property'; id: string; label: string }[];
  done: boolean;
  /** Why weighing stopped early. */
  error?: string;
}

/** A line's key in the draft: a stat's id and text (two lines can share a stat), or a property's id. */
export function weighLineKey(line: { kind?: 'stat' | 'property'; id: string; label: string }): string {
  return line.kind === 'property' ? `property:${line.id}` : `${line.id}|${line.label}`;
}

/**
 * Names an item and its values: the same item checked again (or searched
 * again with other filters) has the same key, another one doesn't.
 */
export function weighKey(draft: SearchDraft): string {
  const lines = draft.stats.filter((s) => s.source !== 'pseudo').map((s) => `${s.id}=${s.itemValue ?? ''}`);
  const props = (draft.properties ?? []).map((p) => `${p.id}=${p.itemValue}`);
  // The rarity compared with, so picking another one in the overlay weighs again.
  const rarity = comparedRarity(draft) ?? '';
  // A waystone has no type: its tier is part of what it is.
  const tier = isWaystoneDraft(draft) ? `${draft.category}:${draft.misc.waystoneTier?.value.min ?? ''}` : '';
  // With the Base Type line off, any base of the kind: weighed apart from the base's own.
  const type = draft.base && !draft.base.enabled ? `any ${draft.base.category}` : (draft.type ?? '');
  return [draft.name ?? '', type, tier, rarity, String(draft.misc.corrupted?.value ?? ''), ...props, ...lines].join('|');
}

/** "Any copy" for a unique, "Any rare" for a rare...: what the lines are compared with. */
export function anyCopyLabel(draft: SearchDraft): string {
  const rarity = comparedRarity(draft);
  if (rarity === 'unique') return 'Any copy';
  if (rarity === 'rare') return 'Any rare';
  if (rarity === 'magic') return 'Any magic';
  if (rarity === 'normal') return 'Any normal';
  return 'Any';
}

const statLine = (s: StatFilterDraft): WeighLine => ({
  kind: 'stat',
  id: s.id,
  ...(s.anyOf ? { anyOf: s.anyOf } : {}),
  label: s.label,
  itemValue: s.itemValue!,
  min: s.min,
  max: s.max,
});
const propertyLine = (p: PropertyFilterDraft): WeighLine => ({
  kind: 'property',
  id: p.id,
  label: p.label,
  itemValue: p.itemValue,
  min: p.min,
  max: p.max,
});

/**
 * The lines worth weighing, most telling first (at most MAX_WEIGHED):
 *
 * 1. Damage and defence totals that a mod on the item raises (Total,
 *    Physical and Elemental DPS, Armour, Evasion, Energy Shield, Spirit),
 *    and a waystone's item rarity, pack size, monster rarity, effectiveness
 *    and drop chance. A waystone has nothing else weighed.
 * 2. On rares and magic items, key pseudo totals (resistances, life,
 *    attributes) that two or more of its lines feed, once per set of lines.
 * 3. The item's own mod lines with a number that goes up, unless they feed a
 *    total already weighed. Left out: lines the advanced copy shows are the
 *    same on every copy of a unique, drawbacks ("reduced", where a smaller
 *    roll is the better copy, which a minimum can't ask for), implicits (the
 *    base's), runes (the player's) and a Timeless jewel's number, which has
 *    no better or worse.
 * 4. Critical hit and block chance that a mod raises.
 */
export function weighableLines(draft: SearchDraft): WeighLine[] {
  // An unidentified unique isn't one unique yet.
  if (draft.rarity === 'unique' && !draft.name) return [];
  const props = (draft.properties ?? []).filter((p) => p.varies && p.itemValue > 0);
  const main = MAIN_PROPERTIES.flatMap((id) => props.filter((p) => p.id === id));
  const late = LATE_PROPERTIES.flatMap((id) => props.filter((p) => p.id === id));
  const weighed = new Set([...main, ...late].map((p) => `property:${p.id}`));

  const totals: StatFilterDraft[] = [];
  if (draft.rarity !== 'unique' && !isWaystoneDraft(draft)) {
    const sets = new Set<string>();
    for (const total of draft.stats) {
      if (total.source !== 'pseudo' || !total.keyTotal || !((total.itemValue ?? 0) > 0)) continue;
      const feeders = draft.stats.filter((s) => s.feeds?.includes(total.id) && !s.feeds.some((f) => weighed.has(f)));
      const set = feeders.map((s) => weighLineKey(s)).sort().join(',');
      if (feeders.length < 2 || sets.has(set)) continue;
      sets.add(set);
      totals.push(total);
    }
    for (const t of totals) weighed.add(t.id);
  }

  // A waystone's mods are its dangers: its totals above are what they buy.
  const lines = isWaystoneDraft(draft)
    ? []
    : draft.stats.filter(
        (s) => OWN_SOURCES.has(s.source) && !s.fixed && !s.seed && s.itemValue !== undefined && s.itemValue > 0 && !s.feeds?.some((f) => weighed.has(f)),
      );
  return [...main.map(propertyLine), ...totals.map(statLine), ...lines.map(statLine), ...late.map(propertyLine)].slice(0, MAX_WEIGHED);
}

/**
 * The same search with every stat, group and property filter off: any copy
 * of the unique, or any rare (magic) item of the base for a rare (magic)
 * one, so a rare isn't compared with plain bases; or the rarity picked in
 * the overlay. Every currency counts, by
 * its exalted worth: asks are compared that way anyway, and "exalted or
 * divine only" would make each line nobody lists cost two more searches
 * (see SearchProvider.run).
 */
export function anyCopyDraft(draft: SearchDraft): SearchDraft {
  const copy = structuredClone(draft);
  for (const s of copy.stats) s.enabled = false;
  for (const g of copy.groups ?? []) g.enabled = false;
  for (const p of copy.properties ?? []) p.enabled = false;
  if (copy.misc.modifiers) copy.misc.modifiers = { ...copy.misc.modifiers, enabled: false };
  copy.statCount = undefined;
  copy.statCountTyped = false;
  if (copy.misc.priceCurrency) copy.misc.priceCurrency = { ...copy.misc.priceCurrency, enabled: false };
  copy.rarity = comparedRarity(draft);
  return copy;
}

/** Any copy with just this line on, at the item's value or better (the line's own Min, as set in the overlay). */
export function oneLineDraft(base: SearchDraft, line: WeighLine): SearchDraft {
  const copy = structuredClone(base);
  const filter =
    line.kind === 'property'
      ? copy.properties?.find((p) => p.id === line.id)
      : (copy.stats.find((s) => s.id === line.id && s.label === line.label) ?? copy.stats.find((s) => s.id === line.id));
  if (filter) {
    filter.enabled = true;
    filter.min = line.min;
    filter.max = line.max;
    // A Min cleared in the overlay: the item's own value.
    if (filter.min === undefined && filter.max === undefined) filter.min = line.itemValue;
  }
  return copy;
}

/** What a search's listings say the item goes for, read the way the Estimated Value card reads them. */
export function priceOf(result: PriceResult): WeighedPrice {
  const others = result.listings.filter((l) => !l.own);
  const out: WeighedPrice = { count: result.total };
  const worth = worths(others);
  if (!worth) return out;
  const expected = expectedOf(worth.values);
  out.worth = expected ?? worth.values[0];
  out.unit = worth.unit;
  if (expected === undefined) out.thin = true;
  const shown = result.estimate ? (result.estimate.expected ?? result.estimate.low) : undefined;
  if (shown) out.price = shown;
  return out;
}

/** Each listing's worth, cheapest first: in exalted when rates were loaded, else in the currency most asks use. */
function worths(listings: Listing[]): { values: number[]; unit: string } | null {
  const inExalted = listings.map((l) => l.exalted).filter((v): v is number => v !== undefined && v > 0);
  if (inExalted.length) return { values: inExalted.sort((a, b) => a - b), unit: 'exalted' };
  const counts = new Map<string, number>();
  for (const l of listings) if (l.amount > 0) counts.set(l.currency, (counts.get(l.currency) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (!top) return null;
  const values = listings.filter((l) => l.currency === top[0] && l.amount > 0).map((l) => l.amount);
  return { values: values.sort((a, b) => a - b), unit: top[0] };
}

/** How much a line's price says about it, against any copy's. */
export function judge(line: WeighedPrice, base: WeighedPrice | undefined): { lift?: number; verdict?: WeightVerdict } {
  if (line.count === 0) return { verdict: 'unlisted' };
  if (!base?.worth || line.worth === undefined || line.unit !== base.unit) return {};
  const lift = line.worth / base.worth;
  return { lift, verdict: lift >= DRIVES_AT ? 'drives' : lift >= SOME_AT ? 'some' : 'none' };
}

/** Normalises a line's text for comparing it with a listing's: "+33% to Fire Resistance". */
const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Whether every copy listed (3 or more of them) has this mod line exactly
 * as the item does: a line that is the same on every copy (a fixed mod,
 * read off a plain copy that has no roll ranges) or that only the item's
 * own value is ever listed at. Searching on it would find those same
 * copies, so it can't raise the price and isn't worth a search.
 */
export function sameOnEveryCopy(line: WeighLine, listings: Listing[]): boolean {
  if (line.kind !== 'stat') return false;
  const items = listings.filter((l) => !l.own && l.item).map((l) => l.item!);
  if (items.length < 3) return false;
  const want = plain(line.label);
  const ids = [line.id, ...(line.anyOf ?? [])].map(explicitId);
  return items.every((item) => item.mods.some((m) => m.stat !== undefined && ids.includes(explicitId(m.stat)) && plain(m.text) === want));
}

/**
 * Prices any copy, then each weighable line alone, reporting after every
 * step so the overlay can fill in as answers come. `run` runs one search
 * (PriceChecker.rerun's provider); `stopped` ends it early (the overlay
 * closed or searched again).
 */
export async function weighStats(
  draft: SearchDraft,
  run: (d: SearchDraft) => Promise<PriceResult>,
  onProgress: (report: WeighReport) => void,
  stopped: () => boolean = () => false,
): Promise<WeighReport> {
  const lines = weighableLines(draft);
  const report: WeighReport = {
    key: weighKey(draft),
    baseState: 'running',
    stats: lines.map((l) => ({ kind: l.kind, id: l.id, label: l.label, min: l.min, max: l.max, state: 'waiting' })),
    same: [],
    done: false,
  };
  const tell = () => onProgress(structuredClone(report));
  const finish = (error?: string) => {
    report.done = true;
    if (error) report.error = error;
    tell();
    return report;
  };
  if (!lines.length) return finish('This item has no lines to weigh.');
  tell();

  const base = anyCopyDraft(draft);
  let baseResult: PriceResult;
  try {
    baseResult = await run(base);
  } catch (err) {
    report.baseState = 'failed';
    return finish(`Couldn't price any copy. ${message(err)}`);
  }
  report.baseState = 'done';
  report.base = priceOf(baseResult);
  if (report.base.count === 0) return finish('Nothing else like it is listed, so there is nothing to compare with.');

  // Lines every listed copy shares with this one can't raise the price: skip their searches.
  report.stats = report.stats.filter((w, i) => {
    if (!sameOnEveryCopy(lines[i]!, baseResult.listings)) return true;
    report.same.push({ kind: w.kind, id: w.id, label: w.label });
    return false;
  });
  tell();

  for (const weight of report.stats) {
    if (stopped()) return finish('Stopped.');
    weight.state = 'running';
    tell();
    const line = lines.find((l) => weighLineKey(l) === weighLineKey(weight))!;
    try {
      const priced = priceOf(await run(oneLineDraft(base, line)));
      Object.assign(weight, priced, judge(priced, report.base));
      weight.state = 'done';
    } catch (err) {
      weight.state = 'failed';
      // A rate limit or a site error stops the rest too: each would fail the same way.
      for (const w of report.stats) if (w.state === 'waiting') w.state = 'failed';
      return finish(`Stopped. ${message(err)}`);
    }
    tell();
  }
  return finish();
}

/** The lines a finished report says raise the price. */
export function linesThatMatter(report: WeighReport): StatWeight[] {
  return report.stats.filter((w) => w.verdict === 'drives' || w.verdict === 'some');
}

/** The failure in one line: whose problem it is and whether to try again (see check-error.ts). */
function message(err: unknown): string {
  return describeCheckError(err).summary;
}
