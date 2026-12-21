import type { Range, SearchQuery } from '../trade/types';
import { groupUnits } from './stat-count';
import type { SearchDraft, StatFilterDraft } from './types';
import { MODIFIER_COUNT_STAT } from './waystone';

/**
 * Turns an editable SearchDraft into the JSON body for POST /search.
 *
 * Filter group and key names follow the trade2 site. If GGG renames one,
 * this is the only place to change.
 */
export function buildSearchQuery(draft: SearchDraft): SearchQuery {
  const query: SearchQuery['query'] = { status: { option: draft.status } };
  if (draft.name) query.name = draft.name;
  // The Base Type line off: every base of the kind, by its category instead.
  const anyBase = !!draft.base && !draft.base.enabled;
  if (draft.type && !anyBase) query.type = draft.type;

  // A filter whose words the site lists under several ids (StatFilterDraft.anyOf)
  // asks for any of them: one count group of its own, Min 1.
  const { stats: enabledStats, merged } = mergeSameStat(draft.stats.filter((s) => s.enabled));
  const filtersOf = (s: StatFilterDraft) => {
    const value = cleanRange({ min: s.min, max: s.max });
    return [s.id, ...(s.anyOf ?? [])].map((id) => (value ? { id, value } : { id }));
  };
  const statFilters = enabledStats.filter((s) => !s.anyOf?.length).flatMap(filtersOf);
  const eitherFilters = enabledStats.filter((s) => s.anyOf?.length).map(filtersOf);
  // "Any of these" groups (any-element damage...): each needs `min` of its stats.
  const groups = (draft.groups ?? [])
    .map((group) => ({
      filters: group.filters.map((f) => {
        const value = cleanRange({ min: f.min });
        return value ? { id: f.id, value } : { id: f.id };
      }),
      min: groupUnits(group),
    }))
    .filter((g) => g.min > 0);

  const units = groups.reduce((n, g) => n + g.min, statFilters.length + eitherFilters.length);
  // Lines merged into one filter are one stat to match, so "match n" counts them once.
  const count = draft.statCount === undefined ? undefined : draft.statCount - merged;
  if (count !== undefined && count >= 1 && count < units) {
    // "Match n of m": one count group over everything. A group's stats join
    // it directly, so each of its rolls a listing has counts once (a ring with
    // two damage rolls at the tier makes two of the n). A filter with several
    // ids joins with all of them: a listing has only one, so it counts once.
    const filters = [...statFilters];
    const ids = new Set(statFilters.map((f) => f.id));
    for (const f of [...eitherFilters.flat(), ...groups.flatMap((g) => g.filters)]) {
      if (ids.has(f.id)) continue;
      ids.add(f.id);
      filters.push(f);
    }
    query.stats = [{ type: 'count', filters, value: { min: Math.floor(count) } }];
  } else {
    if (statFilters.length > 0) query.stats = [{ type: 'and', filters: statFilters }];
    for (const filters of eitherFilters) (query.stats ??= []).push({ type: 'count', filters, value: { min: 1 } });
    for (const g of groups) (query.stats ??= []).push({ type: 'count', filters: g.filters, value: { min: g.min } });
  }
  // How many mods: a group of its own, so "match n of m" never counts it.
  const modifiers = draft.misc.modifiers;
  const modRange = modifiers?.enabled ? cleanRange(modifiers.value) : undefined;
  if (modRange) (query.stats ??= []).push({ type: 'and', filters: [{ id: MODIFIER_COUNT_STAT, value: modRange }] });

  const typeFilters: Record<string, unknown> = {};
  const miscFilters: Record<string, unknown> = {};
  const mapFilters: Record<string, unknown> = {};
  const equipmentFilters: Record<string, unknown> = {};
  const tradeFilters: Record<string, unknown> = {};

  for (const p of draft.properties ?? []) {
    addRange(p.group === 'map' ? mapFilters : equipmentFilters, p.id, { enabled: p.enabled, value: { min: p.min, max: p.max } });
  }

  const category = draft.category ?? (anyBase ? draft.base!.category : undefined);
  if (category) typeFilters.category = { option: category };
  if (draft.rarity) typeFilters.rarity = { option: draft.rarity };
  addRange(typeFilters, 'ilvl', draft.misc.itemLevel);
  addRange(typeFilters, 'quality', draft.misc.quality);
  // The site's "Total Augment Sockets": every socket, filled or empty.
  addRange(equipmentFilters, 'total_augment_sockets', draft.misc.sockets);
  addRange(miscFilters, 'gem_level', draft.misc.gemLevel);
  addRange(miscFilters, 'gem_sockets', draft.misc.gemSockets);
  addRange(miscFilters, 'unidentified_tier', draft.misc.unidentifiedTier);
  addRange(miscFilters, 'area_level', draft.misc.areaLevel);
  addRange(mapFilters, 'map_tier', draft.misc.waystoneTier);
  addOption(miscFilters, 'corrupted', draft.misc.corrupted);
  addOption(miscFilters, 'twice_corrupted', draft.misc.twiceCorrupted);
  addOption(miscFilters, 'mirrored', draft.misc.mirrored);
  addOption(miscFilters, 'sanctified', draft.misc.sanctified);
  // Without it the site counts every currency as its Exalted Orb equivalent.
  const price = draft.misc.priceCurrency;
  if (price?.enabled && price.value) tradeFilters.price = { option: price.value };

  const filters: NonNullable<SearchQuery['query']['filters']> = {};
  if (Object.keys(typeFilters).length) filters.type_filters = { filters: typeFilters };
  if (Object.keys(equipmentFilters).length) filters.equipment_filters = { filters: equipmentFilters };
  if (Object.keys(miscFilters).length) filters.misc_filters = { filters: miscFilters };
  if (Object.keys(mapFilters).length) filters.map_filters = { filters: mapFilters };
  if (Object.keys(tradeFilters).length) filters.trade_filters = { filters: tradeFilters };
  if (Object.keys(filters).length) query.filters = filters;

  return { query, sort: { price: 'asc' } };
}

/**
 * The site keeps one number per stat: an item with the same stat on two
 * affixes (a hybrid and a pure "increased Physical Damage", which the
 * advanced copy lists apart) has their sum. Two filters on one id would
 * each ask for part of it, so they are searched as one whose bounds are the
 * sum of theirs. `merged`: how many filters were folded into another.
 */
export function mergeSameStat(stats: StatFilterDraft[]): { stats: StatFilterDraft[]; merged: number } {
  const out: StatFilterDraft[] = [];
  const byId = new Map<string, StatFilterDraft>();
  let merged = 0;
  for (const s of stats) {
    const same = s.anyOf?.length ? undefined : byId.get(s.id);
    // A min and a max can't be added up into anything meaningful.
    const sameKind = same && (same.max === undefined) === (s.max === undefined) && (same.min === undefined) === (s.min === undefined);
    if (!same || !sameKind) {
      const copy = { ...s };
      out.push(copy);
      if (!s.anyOf?.length && !byId.has(s.id)) byId.set(s.id, copy);
      continue;
    }
    if (same.min !== undefined && s.min !== undefined) same.min = round(same.min + s.min);
    if (same.max !== undefined && s.max !== undefined) same.max = round(same.max + s.max);
    merged++;
  }
  return { stats: out, merged };
}

/** Sums of one-decimal bounds without float noise (12.8 + 0.1). */
function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** A yes/no filter: the site takes "true" or "false". */
function addOption(target: Record<string, unknown>, key: string, toggle: { enabled: boolean; value: boolean } | undefined): void {
  if (toggle?.enabled) target[key] = { option: String(toggle.value) };
}

function addRange(
  target: Record<string, unknown>,
  key: string,
  toggle: { enabled: boolean; value: Range } | undefined,
): void {
  if (!toggle?.enabled) return;
  const range = cleanRange(toggle.value);
  if (range) target[key] = range;
}

function cleanRange(range: Range): Range | undefined {
  const out: Range = {};
  if (typeof range.min === 'number' && Number.isFinite(range.min)) out.min = range.min;
  if (typeof range.max === 'number' && Number.isFinite(range.max)) out.max = range.max;
  return Object.keys(out).length ? out : undefined;
}
