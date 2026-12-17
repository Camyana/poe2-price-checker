/**
 * Weighs a unique's rolls: which of them raise its price (Cam asked
 * 2026-12-17: price check a unique with no stat selected, then press a
 * button to see which stats make it worth more).
 *
 * A unique always has the same mods, so what one copy is worth over another
 * comes from how well its mods rolled. This prices any copy (no stat
 * filters), then each rolled line alone at this item's roll or better, and
 * compares the two: a line whose copies ask twice what any copy asks is what
 * the price rides on. Each line costs one trade search (and a fetch), so it
 * runs only when asked, one line at a time through the shared rate limiter.
 *
 * It reads asking prices, not sales, and weighs lines one at a time: two
 * rolls that only matter together show as small on their own.
 *
 * Kept free of heavy imports: the overlay uses weighKey and weighableStats.
 */
import { expectedOf } from './estimate';
import type { Listing, Price, PriceResult, SearchDraft, StatFilterDraft } from './types';

/** How much a line raises the price: drives it, some, none, or no other copy listed has a roll this good. */
export type WeightVerdict = 'drives' | 'some' | 'none' | 'unlisted';

/** At this many times any copy's price or more, a roll drives the price. */
export const DRIVES_AT = 1.5;
/** From this many times any copy's price, a roll adds something. Under it the gap is noise between asks. */
export const SOME_AT = 1.15;
/** At most this many lines are weighed: each one is a search (2 per 5 s at the live limits). */
export const MAX_WEIGHED = 8;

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
  /** The stat filter's id: the line of the draft it weighs. */
  id: string;
  label: string;
  /** The filter searched: the line's min (or max), this item's roll or better. */
  min?: number;
  max?: number;
  state: 'waiting' | 'running' | 'done' | 'failed';
  /** Its price over any copy's. */
  lift?: number;
  verdict?: WeightVerdict;
}

export interface WeighReport {
  /** The item and rolls it is for (weighKey), so a report never lands on another item. */
  key: string;
  /** Any copy: the unique with no stat filters. */
  base?: WeighedPrice;
  baseState: 'running' | 'done' | 'failed';
  stats: StatWeight[];
  /** Lines not searched because every copy listed has the same roll as this one. */
  same: { id: string; label: string }[];
  done: boolean;
  /** Why weighing stopped early. */
  error?: string;
}

/**
 * Names an item and its rolls: the same copy checked again (or searched
 * again with other filters) has the same key, another copy doesn't.
 */
export function weighKey(draft: SearchDraft): string {
  const lines = draft.stats.filter((s) => s.source !== 'pseudo').map((s) => `${s.id}=${s.itemValue ?? ''}`);
  return [draft.name ?? '', draft.type ?? '', String(draft.misc.corrupted?.value ?? ''), ...lines].join('|');
}

/**
 * The lines worth weighing: an identified unique's own rolled mods with a
 * number that goes up. Lines the advanced copy shows are the same on every
 * copy are left out, as are drawbacks ("reduced", where a smaller roll is
 * the better copy, which a minimum can't ask for), implicits (the base's)
 * and runes (the player's).
 */
export function weighableStats(draft: SearchDraft): StatFilterDraft[] {
  if (draft.rarity !== 'unique' || !draft.name) return [];
  return draft.stats
    .filter((s) => s.source === 'explicit' && !s.fixed && s.itemValue !== undefined && s.itemValue > 0)
    .slice(0, MAX_WEIGHED);
}

/**
 * The same search with every stat, group and property filter off: any copy
 * of the unique. Every currency counts, by its exalted worth: asks are
 * compared that way anyway, and "exalted or divine only" would make each
 * line nobody lists cost two more searches (see SearchProvider.run).
 */
export function anyCopyDraft(draft: SearchDraft): SearchDraft {
  const copy = structuredClone(draft);
  for (const s of copy.stats) s.enabled = false;
  for (const g of copy.groups ?? []) g.enabled = false;
  for (const p of copy.properties ?? []) p.enabled = false;
  copy.statCount = undefined;
  copy.statCountTyped = false;
  if (copy.misc.priceCurrency) copy.misc.priceCurrency = { ...copy.misc.priceCurrency, enabled: false };
  return copy;
}

/** Any copy with just this line on, at the item's roll or better (the line's own Min, as set in the overlay). */
export function oneLineDraft(base: SearchDraft, stat: StatFilterDraft): SearchDraft {
  const copy = structuredClone(base);
  const line = copy.stats.find((s) => s.id === stat.id && s.label === stat.label) ?? copy.stats.find((s) => s.id === stat.id);
  if (line) {
    line.enabled = true;
    line.min = stat.min;
    line.max = stat.max;
    // A Min cleared in the overlay: the item's own value.
    if (line.min === undefined && line.max === undefined) line.min = stat.itemValue;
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
 * Whether every copy listed (3 or more of them) has this line exactly as the
 * item does: a line that is the same on every copy (a fixed mod, read off a
 * plain copy that has no roll ranges) or that only the item's own value is
 * ever listed at. Searching on it would find those same copies, so it
 * can't raise the price and isn't worth a search.
 */
export function sameOnEveryCopy(stat: StatFilterDraft, listings: Listing[]): boolean {
  const items = listings.filter((l) => !l.own && l.item).map((l) => l.item!);
  if (items.length < 3) return false;
  const want = plain(stat.label);
  return items.every((item) => item.mods.some((m) => m.stat === stat.id && plain(m.text) === want));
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
  const lines = weighableStats(draft);
  const report: WeighReport = {
    key: weighKey(draft),
    baseState: 'running',
    stats: lines.map((s) => ({ id: s.id, label: s.label, min: s.min, max: s.max, state: 'waiting' })),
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
  if (!lines.length) return finish('This item has no rolled lines to weigh.');
  tell();

  const base = anyCopyDraft(draft);
  let baseResult: PriceResult;
  try {
    baseResult = await run(base);
  } catch (err) {
    report.baseState = 'failed';
    return finish(`Couldn't price any copy: ${message(err)}`);
  }
  report.baseState = 'done';
  report.base = priceOf(baseResult);
  if (report.base.count === 0) return finish('No other copy is listed, so there is nothing to compare with.');

  // Lines every listed copy shares with this one can't raise the price: skip their searches.
  report.stats = report.stats.filter((w, i) => {
    if (!sameOnEveryCopy(lines[i]!, baseResult.listings)) return true;
    report.same.push({ id: w.id, label: w.label });
    return false;
  });
  tell();

  for (const weight of report.stats) {
    if (stopped()) return finish('Stopped.');
    weight.state = 'running';
    tell();
    const line = lines.find((l) => l.id === weight.id && l.label === weight.label)!;
    try {
      const priced = priceOf(await run(oneLineDraft(base, line)));
      Object.assign(weight, priced, judge(priced, report.base));
      weight.state = 'done';
    } catch (err) {
      weight.state = 'failed';
      // A rate limit or a site error stops the rest too: each would fail the same way.
      for (const w of report.stats) if (w.state === 'waiting') w.state = 'failed';
      return finish(`The trade site stopped answering: ${message(err)}`);
    }
    tell();
  }
  return finish();
}

/** The lines a finished report says raise the price, by stat id and label. */
export function linesThatMatter(report: WeighReport): { id: string; label: string }[] {
  return report.stats.filter((w) => w.verdict === 'drives' || w.verdict === 'some').map((w) => ({ id: w.id, label: w.label }));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
