import type { Range, SearchQuery } from '../trade/types';
import { groupUnits } from './stat-count';
import type { SearchDraft, StatFilterDraft } from './types';

/**
 * Turns an editable SearchDraft into the JSON body for POST /search.
 *
 * Filter group and key names follow the trade2 site. If GGG renames one,
 * this is the only place to change.
 */
export function buildSearchQuery(draft: SearchDraft): SearchQuery {
  const query: SearchQuery['query'] = { status: { option: draft.status } };
  if (draft.name) query.name = draft.name;
  if (draft.type) query.type = draft.type;

  // A filter whose words the site lists under several ids (StatFilterDraft.anyOf)
  // asks for any of them: one count group of its own, Min 1.
  const enabledStats = draft.stats.filter((s) => s.enabled);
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
  const count = draft.statCount;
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

  const typeFilters: Record<string, unknown> = {};
  const miscFilters: Record<string, unknown> = {};
  const mapFilters: Record<string, unknown> = {};
  const equipmentFilters: Record<string, unknown> = {};
  const tradeFilters: Record<string, unknown> = {};

  for (const p of draft.properties ?? []) {
    addRange(equipmentFilters, p.id, { enabled: p.enabled, value: { min: p.min, max: p.max } });
  }

  if (draft.rarity) typeFilters.rarity = { option: draft.rarity };
  addRange(typeFilters, 'ilvl', draft.misc.itemLevel);
  addRange(typeFilters, 'quality', draft.misc.quality);
  // The site's "Total Augment Sockets": every socket, filled or empty.
  addRange(equipmentFilters, 'total_augment_sockets', draft.misc.sockets);
  addRange(miscFilters, 'gem_level', draft.misc.gemLevel);
  addRange(mapFilters, 'map_tier', draft.misc.waystoneTier);
  if (draft.misc.corrupted?.enabled) {
    miscFilters.corrupted = { option: String(draft.misc.corrupted.value) };
  }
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
