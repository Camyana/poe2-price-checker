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
 * With many filters on, requiring every one of them usually finds nothing.
 * From 4 enabled filters up, let `allowMissing` of them be absent.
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
