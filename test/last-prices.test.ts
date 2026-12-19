import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import {
  LAST_PRICE_MAX_AGE_MS,
  LAST_PRICES_VERSION,
  LastPrices,
  MAX_LAST_PRICES,
  itemSignature,
  lastPriceKey,
  type LastPricesStore,
  type SavedLastPrices,
} from '../src/core/pricing/last-prices';
import type { PriceResult, SearchDraft } from '../src/core/pricing/types';
import type { ListedItem } from '../src/core/pricing/listed-item';
import { fixture } from './helpers';

const ADVANCED = fixture('items/unique-body-advanced.txt');
/** The same Waveshaper as a plain copy (Ctrl+C): no mod headers, no roll ranges. */
const PLAIN = ADVANCED.split(/\r?\n/)
  .filter((l) => !l.startsWith('{'))
  .map((l) => l.replace(/(\d)\([^)]*\)/g, '$1'))
  .join('\n');

/** A trade search result in `league`, its cheapest listing asking `amount` ex. */
function result(league: string, amount = 5): PriceResult {
  const draft = { kind: 'search', provider: 'search', league, status: 'any', name: 'Waveshaper', type: 'Tideseer Mantle', stats: [], misc: {} };
  const card = { name: 'Waveshaper', baseType: 'Tideseer Mantle', rarity: 'Unique', properties: [], mods: [], flags: [] } as unknown as ListedItem;
  return {
    provider: 'search',
    draft: draft as unknown as SearchDraft,
    league,
    total: 12,
    listings: [{ amount, currency: 'exalted', account: 'seller#1234', item: card }],
    summary: null,
    warnings: [],
  };
}

/** A store that keeps what was saved, as the JSON file would. */
function memoryStore(initial?: unknown): LastPricesStore & { saved?: SavedLastPrices; saves: number } {
  const store = {
    saved: initial as SavedLastPrices | undefined,
    saves: 0,
    load: () => {
      if (store.saved === undefined) throw new Error('ENOENT');
      return JSON.parse(JSON.stringify(store.saved)) as unknown;
    },
    save: (data: SavedLastPrices) => {
      store.saved = JSON.parse(JSON.stringify(data)) as SavedLastPrices;
      store.saves++;
    },
  };
  return store;
}

const DAY = 86_400_000;
const T0 = Date.parse('2026-12-19T12:00:00Z');

describe('which unique an item is', () => {
  it('keys a unique by its name and base, and nothing else', () => {
    expect(lastPriceKey(parseItem(ADVANCED))).toBe('Waveshaper | Tideseer Mantle');
    expect(lastPriceKey(parseItem(fixture('items/unique-body.txt')))).toBe('Bristleboar | Rusted Cuirass');
    expect(lastPriceKey(parseItem(fixture('items/rare-ring.txt')))).toBeUndefined();
    expect(lastPriceKey(parseItem(fixture('items/currency.txt')))).toBeUndefined();
  });

  it('keys an unidentified unique by its base alone', () => {
    const unid = `Item Class: One Hand Swords
Rarity: Unique
Shortsword
--------
Item Level: 79
--------
Unidentified
`;
    expect(lastPriceKey(parseItem(unid))).toBe('(unidentified) | Shortsword');
  });

  it('tells the same item, copied either way, from another copy', () => {
    const advanced = itemSignature(parseItem(ADVANCED));
    expect(itemSignature(parseItem(PLAIN))).toBe(advanced);
    // Another Waveshaper, with more Spirit.
    const other = itemSignature(parseItem(PLAIN.replace('+20 to Spirit', '+36 to Spirit')));
    expect(other).not.toBe(advanced);
  });
});

describe('LastPrices', () => {
  const KEY = 'Waveshaper | Tideseer Mantle';

  it('finds the last check of a unique in the league asked for', () => {
    const now = T0;
    const prices = new LastPrices(undefined, () => now);
    prices.remember(KEY, 'sig-a', result('Mock League', 5));
    prices.remember(KEY, 'sig-a', result('Standard', 50));
    expect(prices.find(KEY, 'Mock League')?.result.listings[0]?.amount).toBe(5);
    expect(prices.find(KEY, 'Standard')?.result.listings[0]?.amount).toBe(50);
    expect(prices.find(KEY, 'Other League')).toBeUndefined();
    expect(prices.find('Headhunter | Heavy Belt', 'Mock League')).toBeUndefined();
    const found = prices.find(KEY, 'Mock League')!;
    expect(found).toMatchObject({ key: KEY, league: 'Mock League', signature: 'sig-a', at: new Date(T0).toISOString() });
  });

  it('takes the league of the newest check when the league is not known yet', () => {
    const prices = new LastPrices(undefined, () => T0);
    prices.remember(KEY, 'sig', result('Standard', 50));
    prices.remember('Headhunter | Heavy Belt', 'sig', result('Mock League', 400));
    // The newest check was in Mock League, where this unique was never checked.
    expect(prices.find(KEY)).toBeUndefined();
    prices.remember(KEY, 'sig', result('Mock League', 6));
    expect(prices.find(KEY)?.result.listings[0]?.amount).toBe(6);
  });

  it('keeps one check per unique and league, the newest', () => {
    let now = T0;
    const prices = new LastPrices(undefined, () => now);
    prices.remember(KEY, 'sig-a', result('Mock League', 5));
    now += 60_000;
    prices.remember(KEY, 'sig-b', result('Mock League', 7));
    expect(prices.toJSON().entries).toHaveLength(1);
    expect(prices.find(KEY, 'Mock League')).toMatchObject({ signature: 'sig-b', at: new Date(T0 + 60_000).toISOString() });
  });

  it('leaves out the listed items, and is not changed by later changes to the result', () => {
    const prices = new LastPrices(undefined, () => T0);
    const checked = result('Mock League');
    prices.remember(KEY, 'sig', checked);
    (checked.draft as SearchDraft).name = 'Changed';
    checked.listings[0]!.amount = 99;
    const kept = prices.find(KEY, 'Mock League')!.result;
    expect(kept.listings[0]).toEqual({ amount: 5, currency: 'exalted', account: 'seller#1234' });
    expect((kept.draft as SearchDraft).name).toBe('Waveshaper');
  });

  it('drops checks over two weeks old, and the oldest past the cap', () => {
    let now = T0;
    const prices = new LastPrices(undefined, () => now);
    prices.remember(KEY, 'sig', result('Mock League'));
    now += LAST_PRICE_MAX_AGE_MS - 1;
    expect(prices.find(KEY, 'Mock League')).toBeDefined();
    now += 2;
    expect(prices.find(KEY, 'Mock League')).toBeUndefined();

    for (let i = 0; i <= MAX_LAST_PRICES; i++) prices.remember(`Unique ${i} | Ring`, 'sig', result('Mock League'));
    const keys = prices.toJSON().entries.map((e) => e.key);
    expect(keys).toHaveLength(MAX_LAST_PRICES);
    expect(keys[0]).toBe('Unique 1 | Ring');
    expect(keys.at(-1)).toBe(`Unique ${MAX_LAST_PRICES} | Ring`);
  });

  it('saves every check and reads them back in the next run', () => {
    const store = memoryStore();
    const first = new LastPrices(store, () => T0);
    expect(first.find(KEY)).toBeUndefined();
    first.remember(KEY, 'sig', result('Mock League', 8));
    expect(store.saves).toBe(1);
    expect(store.saved?.version).toBe(LAST_PRICES_VERSION);

    const next = new LastPrices(store, () => T0 + DAY);
    expect(next.find(KEY)?.result.listings[0]?.amount).toBe(8);
  });

  it('starts empty from a missing, broken or other-version file, and drops entries it cannot use', () => {
    expect(new LastPrices(memoryStore(), () => T0).find(KEY)).toBeUndefined();
    const broken: LastPricesStore = { load: () => JSON.parse('{oops'), save: () => {} };
    expect(new LastPrices(broken, () => T0).find(KEY)).toBeUndefined();

    const entry = { key: KEY, league: 'Mock League', at: new Date(T0).toISOString(), signature: 'sig', result: result('Mock League') };
    const other = memoryStore({ version: LAST_PRICES_VERSION + 1, entries: [entry] });
    expect(new LastPrices(other, () => T0).find(KEY)).toBeUndefined();

    const mixed = memoryStore({
      version: LAST_PRICES_VERSION,
      entries: [entry, { ...entry, key: 'No Result | Ring', result: null }, { ...entry, key: 'Bad Date | Ring', at: 'yesterday' }, 'nonsense'],
    });
    const prices = new LastPrices(mixed, () => T0);
    expect(prices.toJSON().entries.map((e) => e.key)).toEqual([KEY]);
  });
});
