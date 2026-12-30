import { filterBounds, propertyMin } from './bounds';
import { buildSearchQuery } from './query-builder';
import { matchUnits } from './stat-count';
import type { SearchDraft } from './types';

/**
 * When a price check matches nothing, the listings closest to the item still
 * say what it is worth. A Vigilant View (2026-12-19) rolled 100%, 82%, 60%
 * and 90% of its four ranges; no listed copy was as good in all four, so the
 * check showed nothing at all, while 11 copies within 5% of each roll were
 * listed at 1 chaos to 20 ex.
 *
 * Tried in order, at most two searches more, and only for a check of an
 * item (PricingContext.findClosest), not a search the player edited or
 * Weigh stats, where "nothing" is the answer:
 *  1. Broad: with Quick Price (mins at the item's exact values), each min
 *     the usual margin under it, as the overlay's Broad option does.
 *  2. One filter fewer: "Match n-1 of m", with Broad's mins when 1 ran.
 * A Timeless jewel's number has nothing close to it, so its one step is the
 * cheapest copies with any number, as a floor price (timeless.ts).
 * The step that finds listings is the draft shown, so the overlay's
 * Quick Price / Broad choice and Match box say what was searched, and
 * searching again keeps it. Switching a filter on or off puts Match back to
 * all of them (selectionKey in stat-count.ts).
 */
export interface ClosestStep {
  draft: SearchDraft;
  /** Its mins moved from the item's exact values to the Broad margin. */
  broad: boolean;
  /** The "Match n of m" it searched, when it let one filter go, and the n it had. */
  match?: { n: number; of: number; was: number };
  /** Any copy of a Timeless jewel, as nobody else is selling this number: a floor price. */
  floor?: { number: number };
}

export function closestSteps(draft: SearchDraft): ClosestStep[] {
  const seed = draft.stats.find((s) => s.seed && s.enabled && s.itemValue !== undefined);
  if (seed) {
    const stats = draft.stats.map((s) => (s === seed ? { ...s, enabled: false } : s));
    return [{ draft: { ...draft, stats, statCount: undefined }, broad: false, floor: { number: seed.itemValue! } }];
  }
  const steps: ClosestStep[] = [];
  let base = draft;
  let broad = false;
  if (draft.exactMins && margin(draft) > 0) {
    const loosened = withBroadMins(draft);
    // Whole numbers can come out the same (95% of +3 is still 3): no search for nothing.
    if (JSON.stringify(buildSearchQuery(loosened)) !== JSON.stringify(buildSearchQuery(draft))) {
      base = loosened;
      broad = true;
      steps.push({ draft: base, broad });
    }
  }
  const of = matchUnits(base.stats, base.groups);
  const was = Math.min(base.statCount ?? of, of);
  // One filter alone stays: without it the search is any copy at all.
  if (was >= 2) {
    steps.push({ draft: { ...base, statCount: was - 1, statCountTyped: true }, broad, match: { n: was - 1, of, was } });
  }
  return steps;
}

/** The overlay's note on a result found by a closest step. */
export function closestWarning(step: ClosestStep): string {
  if (step.floor) {
    return `Nobody else has number ${step.floor.number} listed, so these are the cheapest with any number: a floor price. Yours may be worth more.`;
  }
  const within = `within ${margin(step.draft)}% of your rolls (Broad)`;
  const m = step.match;
  const what = m
    ? `Nothing listed matches ${m.was === m.of ? `all ${m.of}` : `${m.was} of ${m.of}`} filters${step.broad ? ' at your exact rolls' : ''}, so these are the closest: ${m.n} of ${m.of}${step.broad ? `, ${within}` : ''}.`
    : `Nothing listed matches your exact rolls, so these are the closest: ${within}.`;
  return `${what} Yours may be worth more.`;
}

const margin = (draft: SearchDraft) => 100 - (draft.minPercent ?? 100);

/** Every min at the draft's Broad margin under the item's value, as the overlay's Broad option sets them. */
function withBroadMins(draft: SearchDraft): SearchDraft {
  const percent = draft.minPercent ?? 100;
  const stats = draft.stats.map((s) =>
    s.itemValue === undefined ? s : { ...s, min: undefined, max: undefined, ...filterBounds(s, percent) },
  );
  const properties = draft.properties?.map((p) => ({ ...p, min: propertyMin(p.itemValue, percent, p.group === 'map') }));
  return { ...draft, exactMins: false, stats, ...(properties ? { properties } : {}) };
}
