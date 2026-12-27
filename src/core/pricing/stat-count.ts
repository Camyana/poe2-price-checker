import type { StatFilterDraft, StatGroupDraft } from './types';

/**
 * How many matches "all" means: one per enabled stat filter, plus each
 * enabled "any of these" group's own Min (one per damage roll it needs).
 */
export function matchUnits(stats: StatFilterDraft[], groups: StatGroupDraft[] = []): number {
  const stat = stats.filter((s) => s.enabled).length;
  return groups.reduce((n, g) => n + groupUnits(g), stat);
}

/** What an enabled group adds to "Match n of m": its Min, within its filters. */
export function groupUnits(group: StatGroupDraft): number {
  if (!group.enabled || group.filters.length === 0) return 0;
  return Math.min(Math.max(1, Math.floor(group.count)), group.filters.length);
}

/**
 * Which filters are on, as text to compare. When it changes, "match n" goes
 * back to all of them: an n kept from before is looser with one filter more.
 * A 2 of 3 became 2 of 4 when lightning damage was switched on, and the
 * cheapest price fell instead of rising (2026-12-26).
 */
export function selectionKey(stats: StatFilterDraft[], groups: StatGroupDraft[] = []): string {
  return [...stats.map((s) => (s.enabled ? '1' : '0')), ...groups.map(groupUnits)].join();
}

/**
 * All of the enabled filters (undefined), unless pricing.allowMissingFilters
 * lets `allowMissing` of them be absent, from 4 enabled filters up.
 * Kept free of heavy imports: the overlay recomputes it as switches change.
 */
export function defaultStatCount(
  stats: StatFilterDraft[],
  allowMissing: number,
  groups: StatGroupDraft[] = [],
): number | undefined {
  const enabled = matchUnits(stats, groups);
  if (enabled < 4 || allowMissing <= 0) return undefined;
  return Math.max(1, enabled - Math.floor(allowMissing));
}

/**
 * A "match n" the player typed, kept within the filters that are on: more
 * than that can never match, so it means all of them (undefined).
 */
export function clampStatCount(
  count: number | undefined,
  stats: StatFilterDraft[],
  groups: StatGroupDraft[] = [],
): number | undefined {
  if (count === undefined) return undefined;
  const enabled = matchUnits(stats, groups);
  return count >= enabled ? undefined : Math.max(1, Math.floor(count));
}
