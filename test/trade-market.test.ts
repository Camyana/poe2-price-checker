import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { describeSearch } from '../src/core/trade-market/describe';
import { listingPrice, listingText } from '../src/core/trade-market/listing-text';
import {
  addRecord,
  apiRequest,
  cleanName,
  homeUrl,
  nextCheck,
  reopenUrl,
  searchBody,
  searchKey,
  stableJson,
  tradePage,
  uniqueName,
  type SavedSearch,
  type TradeRecord,
} from '../src/core/trade-market/records';

const BASE = 'https://www.pathofexile.com';
const ringSearch = {
  query: {
    status: { option: 'securable' },
    type: 'Lazuli Ring',
    stats: [{ type: 'and', filters: [{ id: 'pseudo.pseudo_total_life', value: { min: 60 } }, { id: 'explicit.stat_1', value: { min: 10, max: 20 }, disabled: true }] }],
    filters: {
      type_filters: { filters: { rarity: { option: 'nonunique' } } },
      misc_filters: { filters: { corrupted: { option: 'false' }, ilvl: { min: 75 } } },
      trade_filters: { filters: { price: { option: 'exalted_divine', max: 10 } } },
    },
  },
  sort: { price: 'asc' },
};

describe('Trade market history', () => {
  it('keys a search the same whatever its key order or league', () => {
    expect(stableJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
    const reordered = { sort: { price: 'asc' }, query: { ...ringSearch.query, type: 'Lazuli Ring', status: { option: 'securable' } } };
    expect(searchKey('search', reordered)).toBe(searchKey('search', ringSearch));
    expect(searchKey('exchange', ringSearch)).not.toBe(searchKey('search', ringSearch));
  });

  it('keeps the parts of a body the site takes back', () => {
    expect(searchBody('search', { query: { a: 1 }, sort: { price: 'asc' }, extra: 1 })).toEqual({ query: { a: 1 }, sort: { price: 'asc' } });
    expect(searchBody('exchange', { query: { want: ['divine'] }, sort: { have: 'asc' }, engine: 'new' })).toEqual({ query: { want: ['divine'] }, sort: { have: 'asc' }, engine: 'new' });
    expect(searchBody('search', { sort: {} })).toBeUndefined();
    expect(searchBody('search', 'nope')).toBeUndefined();
  });

  it('moves a search run again to the top and counts its runs', () => {
    const run = (key: string, league: string, at: number) => ({ key, kind: 'search' as const, league, body: {}, title: key, details: [], at });
    let history: TradeRecord[] = [];
    history = addRecord(history, run('a', 'L', 1));
    history = addRecord(history, run('b', 'L', 2));
    history = addRecord(history, run('a', 'L', 3));
    history = addRecord(history, run('a', 'Other', 4));
    expect(history.map((r) => [r.key, r.league, r.runs])).toEqual([
      ['a', 'Other', 1],
      ['a', 'L', 2],
      ['b', 'L', 1],
    ]);
    expect(addRecord(history, run('c', 'L', 5), 2).map((r) => r.key)).toEqual(['c', 'a']);
  });

  it('reads the trade API addresses the page calls', () => {
    expect(apiRequest(`${BASE}/api/trade2/search/poe2/Fate%20of%20the%20Vaal`, BASE)).toEqual({ bucket: 'search', kind: 'search', league: 'Fate of the Vaal' });
    expect(apiRequest(`${BASE}/api/trade2/exchange/poe2/Standard`, BASE)).toEqual({ bucket: 'exchange', kind: 'exchange', league: 'Standard' });
    expect(apiRequest(`${BASE}/api/trade2/fetch/a,b,c?query=Qx1&realm=poe2`, BASE)).toEqual({ bucket: 'fetch', searchId: 'Qx1' });
    expect(apiRequest(`${BASE}/api/trade2/data/stats`, BASE)).toBeUndefined();
    expect(apiRequest('https://evil.example/api/trade2/search/poe2/Standard', BASE)).toBeUndefined();
  });

  it('reads trade pages and makes addresses that open a search again', () => {
    expect(tradePage(`${BASE}/trade2/search/poe2/Fate%20of%20the%20Vaal/H4sIabc`, BASE)).toEqual({ kind: 'search', realm: 'poe2', league: 'Fate of the Vaal', id: 'H4sIabc' });
    expect(tradePage(`${BASE}/trade2/exchange/poe2/Standard`, BASE)).toEqual({ kind: 'exchange', realm: 'poe2', league: 'Standard' });
    expect(tradePage(`${BASE}/account/view-profile`, BASE)).toBeUndefined();
    expect(homeUrl(BASE, 'poe2', 'Fate of the Vaal')).toBe(`${BASE}/trade2/search/poe2/Fate%20of%20the%20Vaal`);

    const url = new URL(reopenUrl(BASE, 'poe2', 'Standard', 'search', ringSearch));
    expect(url.pathname).toBe('/trade2/search/poe2/Standard');
    expect(JSON.parse(url.searchParams.get('q')!)).toEqual({ query: ringSearch.query, sort: ringSearch.sort });
    const ex = new URL(reopenUrl(BASE, 'poe2', 'Standard', 'exchange', { query: { want: ['divine'], have: ['exalted'] }, engine: 'new' }));
    expect(ex.pathname).toBe('/trade2/exchange/poe2/Standard');
    expect(JSON.parse(ex.searchParams.get('q')!)).toEqual({ exchange: { want: ['divine'], have: ['exalted'] } });
  });

  it('counts listings a check has not seen before', () => {
    const first = nextCheck(undefined, ['a', 'b'], 2, 10, '5 exalted');
    expect(first).toEqual({ at: 10, total: 2, seen: ['a', 'b'], cheapest: '5 exalted' });
    const second = nextCheck(first, ['c', 'a', 'd'], 3, 20);
    expect(second.newCount).toBe(2);
    expect(second.seen).toEqual(['c', 'a', 'd']);
  });

  it('names saved searches', () => {
    const saved = [{ name: 'Lazuli Ring' }, { name: 'Lazuli Ring (2)' }] as SavedSearch[];
    expect(uniqueName('Lazuli Ring', saved)).toBe('Lazuli Ring (3)');
    expect(uniqueName('Boots', saved)).toBe('Boots');
    expect(cleanName('  my\n ring   search ')).toBe('my ring search');
    expect(cleanName('x'.repeat(100))).toHaveLength(80);
    expect(cleanName(42)).toBe('');
  });
});

describe('Trade market search names', () => {
  it('names an item search by its base and lists its filters', () => {
    const lookups = { stat: (id: string) => ({ 'pseudo.pseudo_total_life': '+# total maximum Life' })[id] };
    expect(describeSearch('search', ringSearch, lookups)).toEqual({
      title: 'Non-unique Lazuli Ring',
      details: ['+# total maximum Life ≥ 60', 'Not corrupted', 'Item level ≥ 75', 'Price ≤ 10 ex or div', 'Instant buyout'],
    });
  });

  it('names uniques, categories and empty searches', () => {
    expect(describeSearch('search', { query: { name: 'Splinterheart', type: 'Recurve Bow', status: { option: 'online' } } }).title).toBe('Splinterheart, Recurve Bow');
    expect(describeSearch('search', { query: { filters: { type_filters: { filters: { category: { option: 'armour.boots' }, rarity: { option: 'rare' } } } } } }).title).toBe('Rare Boots');
    expect(describeSearch('search', { query: {} }).title).toBe('Any item');
    const counted = describeSearch('search', { query: { stats: [{ type: 'count', value: { min: 2 }, filters: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }] } });
    expect(counted.details).toEqual(['2 of: a; b; c']);
  });

  it('names an exchange search by what it buys', () => {
    const names: Record<string, string> = { divine: 'Divine Orb', exalted: 'Exalted Orb' };
    expect(describeSearch('exchange', { query: { want: ['divine'], have: ['exalted'], status: { option: 'online' } } }, { item: (id) => names[id] })).toEqual({
      title: 'Buy Divine Orb',
      details: ['Pay with Exalted Orb', 'In person, online'],
    });
  });
});

describe('Trade market listings', () => {
  const ring = JSON.parse(readFileSync(join(__dirname, 'fixtures/listings/fetched-items.json'), 'utf8')).ring[1];

  it('writes a listing out as the game copies it', () => {
    const text = listingText(ring)!;
    const item = parseItem(text);
    expect(item).toMatchObject({ itemClass: 'Rings', rarity: 'Rare', name: 'Mind Eye', baseType: 'Sapphire Ring', itemLevel: 28 });
    expect(item.mods.find((m) => m.source === 'implicit')?.text).toBe('+29% to Cold Resistance');
    expect(item.mods.some((m) => m.text === '+38 to maximum Life' && m.source === 'explicit')).toBe(true);
    expect(listingText({ nothing: true })).toBeUndefined();
  });

  it('reads the asking price', () => {
    expect(listingPrice({ price: { amount: 12, currency: 'exalted' } })).toBe('12 exalted');
    expect(listingPrice({})).toBeUndefined();
  });
});
