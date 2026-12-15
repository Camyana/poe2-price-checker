import { describe, expect, it, vi } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { PriceChecker } from '../src/core/pricing/price-checker';
import { UniqueArt, artQuery, type UniqueArtStore } from '../src/core/pricing/unique-art';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { BaseTypeIndex } from '../src/core/trade/static-index';
import type { TradeApi } from '../src/core/trade/trade-api';
import { UserActivity } from '../src/core/trade/activity';
import type { FetchedListing, SearchQuery, TradeItemGroup } from '../src/core/trade/types';

/** A real unidentified unique Shortsword, copied 2026-12-15. */
const UNID_SHORTSWORD = `Item Class: One Hand Swords
Rarity: Unique
Shortsword
--------
One Hand Sword
Physical Damage: 6-9
Critical Hit Chance: 5.00%
Attacks per Second: 1.55
--------
Requires: Level 6, 11 Str, 11 Dex
--------
Item Level: 79
--------
Unidentified
`;

const ITEMS: TradeItemGroup[] = [
  {
    id: 'weapon',
    label: 'Weapons',
    entries: [
      { type: 'Shortsword' },
      { type: 'Shortsword', name: 'Redbeak', text: 'Redbeak Shortsword', flags: { unique: true } },
      { type: 'Shortsword', name: 'Redbeak', text: 'Redbeak Shortsword', flags: { unique: true }, disc: 'legacy' },
      { type: 'Shortsword', name: 'Bluefang', text: 'Bluefang Shortsword', flags: { unique: true } },
      { type: 'Broadsword' },
      { type: 'Broadsword', name: 'Lone Edge', text: 'Lone Edge Broadsword', flags: { unique: true } },
    ],
  },
];

const ART = {
  Redbeak: 'https://web.poecdn.com/gen/image/redbeak/1/Redbeak.png',
  Bluefang: 'https://web.poecdn.com/gen/image/bluefang/1/Bluefang.png',
};

function listing(item: Record<string, unknown>, price = 1): FetchedListing {
  return { id: `h-${String(item.name)}`, listing: { price: { amount: price, currency: 'chaos' }, account: { name: 'Seller#1' } }, item };
}

/** A trade API stand-in: each unique name maps to the listings a search by name finds. */
function fakeApi(listed: Record<string, Record<string, FetchedListing[]>>, wait: () => number = () => 0) {
  const searches: { league: string; query: SearchQuery }[] = [];
  const byId = new Map<string, FetchedListing[]>();
  const api = {
    searches,
    roomWait: vi.fn(wait),
    search: vi.fn(async (league: string, query: SearchQuery) => {
      searches.push({ league, query });
      const found = listed[league]?.[query.query.name ?? query.query.type ?? ''] ?? [];
      const id = `s${searches.length}`;
      byId.set(id, found);
      return { id, result: found.map((f) => f.id), total: found.length };
    }),
    fetch: vi.fn(async (id: string, hashes: string[]) => (byId.get(id) ?? []).filter((f) => hashes.includes(f.id))),
    searchPageUrl: (league: string, id: string) => `https://trade/${league}/${id}`,
  };
  return api;
}

function memoryStore(initial: Record<string, string> = {}): UniqueArtStore & { saved: Record<string, string>[] } {
  const saved: Record<string, string>[] = [];
  return { saved, load: () => initial, save: (art) => saved.push({ ...art }) };
}

describe('uniques by base type', () => {
  const index = new BaseTypeIndex(ITEMS);

  it('lists each unique on a base once, legacy versions folded in', () => {
    expect(index.uniquesFor('Shortsword')).toEqual(['Redbeak', 'Bluefang']);
    expect(index.uniquesFor('Broadsword')).toEqual(['Lone Edge']);
    expect(index.uniquesFor('Spear')).toEqual([]);
  });

  it('still finds base types in magic names', () => {
    expect(index.resolve('Sharp Shortsword of the Lynx')).toBe('Shortsword');
  });
});

describe('unidentified unique draft', () => {
  const ctxWith = (art?: UniqueArt, items: () => Promise<BaseTypeIndex> = async () => new BaseTypeIndex(ITEMS)) =>
    ({ league: 'Mock', config: DEFAULT_CONFIG, data: { baseTypes: items }, art }) as unknown as PricingContext;

  it('offers every unique on the base, searching them all until one is picked', async () => {
    const d = await new SearchProvider().createDraft(parseItem(UNID_SHORTSWORD), ctxWith());
    expect(d.type).toBe('Shortsword');
    expect(d.rarity).toBe('unique');
    expect(d.uniques).toEqual([{ name: 'Redbeak' }, { name: 'Bluefang' }]);
    expect(d.name).toBeUndefined();
  });

  it('fills in art it has seen before', async () => {
    const art = new UniqueArt({ store: memoryStore({ Bluefang: ART.Bluefang }) });
    const d = await new SearchProvider().createDraft(parseItem(UNID_SHORTSWORD), ctxWith(art));
    expect(d.uniques).toEqual([{ name: 'Redbeak' }, { name: 'Bluefang', icon: ART.Bluefang }]);
  });

  it('names the only unique a base has', async () => {
    const text = UNID_SHORTSWORD.replace('\nShortsword\n', '\nBroadsword\n');
    const d = await new SearchProvider().createDraft(parseItem(text), ctxWith());
    expect(d.uniques).toEqual([{ name: 'Lone Edge' }]);
    expect(d.name).toBe('Lone Edge');
  });

  it('checks without the picker when the item list fails to load', async () => {
    const d = await new SearchProvider().createDraft(
      parseItem(UNID_SHORTSWORD),
      ctxWith(undefined, async () => {
        throw new Error('offline');
      }),
    );
    expect(d.uniques).toBeUndefined();
    expect(d.type).toBe('Shortsword');
  });

  it('has no picker for identified uniques', async () => {
    const text = UNID_SHORTSWORD.replace('\nShortsword\n', '\nRedbeak\nShortsword\n').replace('Unidentified\n', '');
    const d = await new SearchProvider().createDraft(parseItem(text), { ...ctxWith(), data: { baseTypes: async () => new BaseTypeIndex(ITEMS), stats: async () => ({ match: () => undefined }) } } as unknown as PricingContext);
    expect(d.uniques).toBeUndefined();
    expect(d.name).toBe('Redbeak');
  });

  it('remembers art from the listings a search brings back', async () => {
    const store = memoryStore();
    const art = new UniqueArt({ store });
    const api = fakeApi({ Mock: { Shortsword: [listing({ rarity: 'Unique', name: 'Redbeak', typeLine: 'Shortsword', baseType: 'Shortsword', icon: ART.Redbeak, identified: true })] } });
    const ctx = { ...ctxWith(art), api, market: undefined } as unknown as PricingContext;
    const provider = new SearchProvider();
    const draft = await provider.createDraft(parseItem(UNID_SHORTSWORD), ctx);
    const result = await provider.run(draft, ctx);
    expect((result.draft as SearchDraft).uniques).toEqual([{ name: 'Redbeak', icon: ART.Redbeak }, { name: 'Bluefang' }]);
    expect(art.get('Redbeak')).toBe(ART.Redbeak);
    expect(store.saved.at(-1)).toEqual({ Redbeak: ART.Redbeak });
  });
});

describe('unique art lookup', () => {
  const sword = { rarity: 'Unique', typeLine: 'Shortsword', baseType: 'Shortsword' };

  it('searches each unique by name, in any status, and keeps its art', async () => {
    const store = memoryStore();
    const art = new UniqueArt({ store });
    const api = fakeApi({
      Mock: {
        Redbeak: [listing({ ...sword, name: 'Redbeak', icon: ART.Redbeak })],
        // An unidentified copy can come back without its name: the search was by name, so it's still Bluefang.
        Bluefang: [listing({ ...sword, name: '', identified: false, icon: ART.Bluefang })],
      },
    });
    const found: Record<string, string> = {};
    await art.lookup(api as unknown as TradeApi, ['Mock'], [{ name: 'Redbeak', type: 'Shortsword' }, { name: 'Bluefang', type: 'Shortsword' }], (n, i) => (found[n] = i));
    expect(found).toEqual(ART);
    expect(api.searches.map((s) => s.query)).toEqual([artQuery({ name: 'Redbeak', type: 'Shortsword' }), artQuery({ name: 'Bluefang', type: 'Shortsword' })]);
    expect(api.searches[0]!.query.query.status.option).toBe('any');
    expect(api.fetch).toHaveBeenCalledTimes(2);
    expect(store.saved.at(-1)).toEqual(ART);

    // Known now: no more requests, and a fresh start reads it from disk.
    await art.lookup(api as unknown as TradeApi, ['Mock'], [{ name: 'Redbeak', type: 'Shortsword' }], () => undefined);
    expect(api.search).toHaveBeenCalledTimes(2);
    expect(new UniqueArt({ store: memoryStore(store.saved.at(-1)) }).get('Bluefang')).toBe(ART.Bluefang);
  });

  it('tries Standard when nobody sells it in the league, and stops asking when nobody does', async () => {
    const art = new UniqueArt();
    const api = fakeApi({ Standard: { Redbeak: [listing({ ...sword, name: 'Redbeak', icon: ART.Redbeak })] } });
    const found: Record<string, string> = {};
    const ask = [{ name: 'Redbeak', type: 'Shortsword' }, { name: 'Bluefang', type: 'Shortsword' }];
    await art.lookup(api as unknown as TradeApi, ['Mock', 'Standard'], ask, (n, i) => (found[n] = i));
    expect(found).toEqual({ Redbeak: ART.Redbeak });
    expect(api.searches.map((s) => `${s.league}:${s.query.query.name}`)).toEqual(['Mock:Redbeak', 'Standard:Redbeak', 'Mock:Bluefang', 'Standard:Bluefang']);
    await art.lookup(api as unknown as TradeApi, ['Mock', 'Standard'], ask, () => undefined);
    expect(api.search).toHaveBeenCalledTimes(4);
  });

  it('asks once when two checks want the same art', async () => {
    const art = new UniqueArt();
    const api = fakeApi({ Mock: { Redbeak: [listing({ ...sword, name: 'Redbeak', icon: ART.Redbeak })] } });
    const ask = [{ name: 'Redbeak', type: 'Shortsword' }];
    const a = vi.fn();
    const b = vi.fn();
    await Promise.all([art.lookup(api as unknown as TradeApi, ['Mock'], ask, a), art.lookup(api as unknown as TradeApi, ['Mock'], ask, b)]);
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledWith('Redbeak', ART.Redbeak);
    expect(b).toHaveBeenCalledWith('Redbeak', ART.Redbeak);
  });

  it('waits for rate limit room, leaving some for price checks, and gives up on a long wait', async () => {
    const slept: number[] = [];
    const waits = [3000, 0, 0];
    const api = fakeApi({ Mock: { Redbeak: [listing({ ...sword, name: 'Redbeak', icon: ART.Redbeak })] } }, () => waits.shift() ?? 0);
    const art = new UniqueArt({ sleep: async (ms) => void slept.push(ms) });
    const found = vi.fn();
    await art.lookup(api as unknown as TradeApi, ['Mock'], [{ name: 'Redbeak', type: 'Shortsword' }], found);
    expect(slept).toEqual([3000]);
    expect(api.roomWait).toHaveBeenCalledWith('search', 0.4, 0.5);
    expect(found).toHaveBeenCalledWith('Redbeak', ART.Redbeak);

    const busy = fakeApi({ Mock: { Bluefang: [listing({ ...sword, name: 'Bluefang', icon: ART.Bluefang })] } }, () => 90_000);
    const none = vi.fn();
    await art.lookup(busy as unknown as TradeApi, ['Mock'], [{ name: 'Bluefang', type: 'Shortsword' }], none);
    expect(busy.search).not.toHaveBeenCalled();
    expect(none).not.toHaveBeenCalled();
  });

  it('waits while a price check runs, so it never sits in front of one', async () => {
    const api = fakeApi({ League: { Bluefang: [listing({ name: 'Bluefang', rarity: 'Unique', icon: ART.Bluefang })] } });
    const activity = new UserActivity(() => 0);
    const done = activity.begin();
    const slept: number[] = [];
    const art = new UniqueArt({
      activity,
      sleep: async (ms) => {
        slept.push(ms);
        // The player's check ends while the lookup waits.
        if (slept.length === 2) done();
      },
    });
    await art.lookup(api as unknown as TradeApi, ['League'], [{ name: 'Bluefang', type: 'Shortsword' }], () => undefined);
    expect(slept).toEqual([250, 250]);
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(art.get('Bluefang')).toBe(ART.Bluefang);
  });

  it('looks up only what the shown draft is missing, in the league and Standard', async () => {
    const art = new UniqueArt();
    const api = fakeApi({ Mock: { Bluefang: [listing({ ...sword, name: 'Bluefang', icon: ART.Bluefang })] } });
    const checker = new PriceChecker(api as unknown as TradeApi, () => ({ ...DEFAULT_CONFIG, league: 'Mock' }), [], undefined, art);
    const draft: SearchDraft = {
      kind: 'search',
      provider: 'trade-search',
      league: 'Mock',
      status: 'securable',
      type: 'Shortsword',
      stats: [],
      misc: {},
      uniques: [{ name: 'Redbeak', icon: ART.Redbeak }, { name: 'Bluefang' }],
    };
    const found = vi.fn();
    await checker.findUniqueArt(draft, found);
    expect(api.searches.map((s) => `${s.league}:${s.query.query.name}`)).toEqual(['Mock:Bluefang']);
    expect(found).toHaveBeenCalledWith('Bluefang', ART.Bluefang);
  });
});
