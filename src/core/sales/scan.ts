/**
 * Finds everything an account has on sale, with the trade site's "Seller
 * Account" filter (checked live, Dec 14 2026: `trade_filters.account.input`
 * with status "any" finds online, offline and instant buyout listings).
 *
 * A search returns at most 100 result ids however many match. Up to 200
 * listings are covered by searching cheapest first and dearest first: two
 * searches (a test account had 176 on Dec 15; one search per category was about a
 * dozen, every half hour). An account with more is looked at one item
 * category at a time, and a category that is still too big one rarity at a
 * time. Whatever still doesn't fit is marked incomplete, so the ledger
 * doesn't take a missing item for a sold one.
 */
import type { FetchedListing, SearchQuery, SearchResponse } from '../trade/types';

/** Most result ids one search returns (live, Dec 14 2026: 861 matched, 100 ids). */
export const SEARCH_CAP = 100;

/** Top-level trade categories, for splitting a big account. */
export const CATEGORIES = ['weapon', 'armour', 'accessory', 'jewel', 'flask', 'map', 'gem', 'currency', 'card', 'sanctum.relic'];
/** Categories whose items come in rarities. */
const HAS_RARITY = new Set(['weapon', 'armour', 'accessory', 'jewel', 'flask', 'map']);
const RARITIES = ['normal', 'magic', 'rare', 'unique'];

export interface Slice {
  /** "all", "armour", "armour/rare". */
  key: string;
  category?: string;
  rarity?: string;
  /** Dearest first instead of cheapest first. */
  desc?: boolean;
}

export function accountQuery(account: string, slice: Slice = { key: 'all' }): SearchQuery {
  const filters: SearchQuery['query']['filters'] = {
    trade_filters: { filters: { account: { input: account } } },
  };
  const type: Record<string, unknown> = {};
  if (slice.category) type.category = { option: slice.category };
  if (slice.rarity) type.rarity = { option: slice.rarity };
  if (Object.keys(type).length) filters.type_filters = { filters: type };
  return { query: { status: { option: 'any' }, filters }, sort: { price: slice.desc ? 'desc' : 'asc' } };
}

export interface ScanDeps {
  search(query: SearchQuery): Promise<SearchResponse>;
  /** Fetches up to 10 result ids of a search. */
  fetch(searchId: string, ids: string[]): Promise<FetchedListing[]>;
  /** Called before every request, to wait for rate limit room. */
  before?(bucket: 'search' | 'fetch'): Promise<void>;
  /** Progress, for the window: listings fetched so far and how many there are. */
  progress?(done: number, total: number): void;
}

export interface ScanResult {
  listings: { entry: FetchedListing; slice: string }[];
  /** Every listing was found: anything not seen is no longer on sale. */
  complete: boolean;
  /** Slices whose listings were all found, when the scan as a whole wasn't. */
  completeSlices: Set<string>;
  /** Listings the account has, as the trade site counts them. */
  total: number;
}

export async function scanAccount(account: string, deps: ScanDeps): Promise<ScanResult> {
  const searches: { slice: Slice; res: SearchResponse }[] = [];
  const run = async (slice: Slice) => {
    await deps.before?.('search');
    const res = await deps.search(accountQuery(account, slice));
    return res;
  };

  const all = await run({ key: 'all' });
  const total = all.total;
  let complete = all.result.length >= all.total;
  const completeSlices = new Set<string>();
  if (!complete && total <= 2 * SEARCH_CAP) {
    // The dearest 100 and the cheapest 100 between them cover up to 200.
    const desc = await run({ key: 'all', desc: true });
    const seen = new Set(all.result);
    const rest = desc.result.filter((id) => !seen.has(id));
    if (all.result.length + rest.length >= total) {
      searches.push({ slice: { key: 'all' }, res: all }, { slice: { key: 'all' }, res: { ...desc, result: rest } });
      complete = true;
    }
  }
  if (complete) {
    if (!searches.length) searches.push({ slice: { key: 'all' }, res: all });
    completeSlices.add('all');
  } else {
    let found = 0;
    for (const category of CATEGORIES) {
      const slice: Slice = { key: category, category };
      const res = await run(slice);
      if (res.total === 0) {
        completeSlices.add(slice.key);
        continue;
      }
      found += res.total;
      if (res.result.length >= res.total) {
        searches.push({ slice, res });
        completeSlices.add(slice.key);
        continue;
      }
      if (!HAS_RARITY.has(category)) {
        searches.push({ slice, res });
        continue;
      }
      let rarityFound = 0;
      for (const rarity of RARITIES) {
        const sub: Slice = { key: `${category}/${rarity}`, category, rarity };
        const r = await run(sub);
        rarityFound += r.total;
        searches.push({ slice: sub, res: r });
        if (r.result.length >= r.total) completeSlices.add(sub.key);
      }
      // Every rarity fit: the category as a whole is complete.
      if (rarityFound >= res.total && RARITIES.every((r) => completeSlices.has(`${category}/${r}`))) completeSlices.add(slice.key);
    }
    complete = found >= total && CATEGORIES.every((c) => completeSlices.has(c));
  }

  const want = searches.reduce((n, s) => n + s.res.result.length, 0);
  const listings: ScanResult['listings'] = [];
  let done = 0;
  deps.progress?.(0, want);
  for (const { slice, res } of searches) {
    for (let i = 0; i < res.result.length; i += 10) {
      const ids = res.result.slice(i, i + 10);
      await deps.before?.('fetch');
      const got = await deps.fetch(res.id, ids);
      for (const entry of got) listings.push({ entry, slice: slice.key });
      done += ids.length;
      deps.progress?.(done, want);
    }
  }
  return { listings, complete, completeSlices, total };
}
