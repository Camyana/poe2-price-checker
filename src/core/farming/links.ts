/**
 * Turns the guides' trade link specs into trade site queries. The window
 * posts them through the app's TradeApi (so they share its rate limiter) and
 * opens the search page the trade site returns.
 */
import type { ExchangeQuery, SearchQuery, StatFilter } from '../trade/types';
import type { SearchSpec } from './types';

/** An item search for instant buyout (or `status`) listings, cheapest first. */
export function searchQuery(spec: SearchSpec, status: string): SearchQuery {
  const query: SearchQuery['query'] = { status: { option: status } };
  if (spec.name) query.name = spec.name;
  if (spec.type) query.type = spec.type;
  if (spec.stats?.length) {
    const filters: StatFilter[] = spec.stats.map((s) => {
      const f: StatFilter = { id: s.id };
      if (s.min !== undefined || s.max !== undefined) f.value = { min: s.min, max: s.max };
      return f;
    });
    query.stats = [{ type: 'and', filters }];
  }
  const typeFilters: Record<string, unknown> = {};
  if (spec.category) typeFilters.category = { option: spec.category };
  if (spec.unique) typeFilters.rarity = { option: 'unique' };
  if (Object.keys(typeFilters).length) query.filters = { type_filters: { filters: typeFilters } };
  return { query, sort: { price: 'asc' } };
}

/** A search for a gem by its name (Lineage support gems have no bulk exchange id). */
export function gemQuery(name: string, status: string): SearchQuery {
  return { query: { status: { option: status }, type: name }, sort: { price: 'asc' } };
}

/** Bulk offers that sell `want` for `have` (trade static ids). */
export function exchangeQuery(want: string[], have: string[]): ExchangeQuery {
  return { query: { status: { option: 'online' }, want, have }, sort: { have: 'asc' }, engine: 'new' };
}

/**
 * The trade page for a query without posting it first (the page reads the
 * query from `q`). Used when the API is rate limited or unreachable.
 */
export function inlineTradeUrl(
  baseUrl: string,
  realm: string,
  league: string,
  kind: 'search' | 'exchange',
  query: SearchQuery | ExchangeQuery,
): string {
  const body = kind === 'exchange' ? { exchange: query.query } : query;
  return `${baseUrl}/trade2/${kind}/${realm}/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(body))}`;
}
