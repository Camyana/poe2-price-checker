import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { bundledModDatabase } from '../src/core/mods/load';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { itemClassFor, itemTextFromListing, withRanges } from '../src/core/sales/item-text';
import {
  applyScan,
  emptyBook,
  enqueue,
  inNightWindow,
  nextNightStart,
  unpriced,
  addValuation,
  VALUATION_VERSION,
  type ScannedListing,
} from '../src/core/sales/ledger';
import { accountQuery, scanAccount, SEARCH_CAP } from '../src/core/sales/scan';
import { changeSettings, checksOpen, inCheckedTabs, nextChecksOpen, syncAutoQueue, type SalesSettings } from '../src/core/sales/schedule';
import type { FetchedListing, SearchQuery } from '../src/core/trade/types';
import { fixtureJson } from './helpers';

const bases = bundledModDatabase().data.bases;
const fetched = fixtureJson<Record<string, Record<string, unknown>[]>>('listings/fetched-items.json');

describe('item text from a trade listing', () => {
  it('reads back as the same rare staff', () => {
    const text = itemTextFromListing(fetched.staff![0], bases)!;
    const item = parseItem(text);
    expect(item.itemClass).toBe('Staves');
    expect(item.rarity).toBe('Rare');
    expect(item.name).toBe('Onslaught Chant');
    expect(item.baseType).toBe('Chiming Staff');
    expect(item.itemLevel).toBe(52);
    expect(item.requirements).toEqual({ level: 36, int: 46 });
    expect(item.mods.map((m) => m.text)).toEqual([
      'Grants Skill: Level 13 Sigil of Power',
      '+108 to maximum Mana',
      '+2 to Level of all Chaos Spell Skills',
      '+22 to Intelligence',
      '36% increased Mana Regeneration Rate',
      '18% increased Curse Magnitudes',
    ]);
    expect(item.mods[0]!.source).toBe('skill');
    // The trade site's tier goes in the advanced copy's header.
    expect(text).toContain('{ Prefix Modifier "Sapphire" (Tier: 8) }');
  });

  it('keeps implicits, fractured lines and weapon damage', () => {
    for (const raw of [...fetched.ring!, ...fetched.bow!]) {
      const text = itemTextFromListing(raw, bases)!;
      const item = parseItem(text);
      expect(item.baseType).toBe(raw.baseType);
      const implicits = (raw.implicitMods as unknown[] | undefined)?.length ?? 0;
      expect(item.mods.filter((m) => m.source === 'implicit')).toHaveLength(implicits);
      if (raw.fractured) expect(item.mods.some((m) => m.source === 'fractured')).toBe(true);
    }
    const bow = parseItem(itemTextFromListing(fetched.bow![0], bases)!);
    expect(bow.itemClass).toBe('Bows');
    expect(bow.equipment?.physical).toBeDefined();
    expect(bow.equipment?.attacksPerSecond).toBeGreaterThan(0);
  });

  it('names item classes the way the game copies them', () => {
    expect(itemClassFor({ baseType: 'Wrapped Quarterstaff' }, bases)).toBe('Quarterstaves');
    expect(itemClassFor({ baseType: 'Leather Buckler' }, bases)).toBe('Bucklers');
    expect(itemClassFor({ baseType: 'Pelage Targe' }, bases)).toBe('Shields');
    expect(itemClassFor({ baseType: 'Waystone (Tier 15)' }, bases)).toBe('Waystones');
    expect(itemClassFor({ baseType: 'Exalted Orb', frameType: 5 }, bases)).toBe('Stackable Currency');
  });

  it("adds a unique's roll range only when its numbers sit inside it", () => {
    expect(withRanges('+174 to maximum Energy Shield', [{ min: '100', max: '200' }])).toBe('+174(100-200) to maximum Energy Shield');
    expect(withRanges('+20 to Spirit', [{ min: 20, max: 20 }])).toBe('+20(20) to Spirit');
    // Out of range (a value the game shows per second, stored per minute): left alone.
    expect(withRanges('Regenerate 5 Life per second', [{ min: 300, max: 360 }])).toBe('Regenerate 5 Life per second');
    expect(withRanges('Adds 4 to 9 Fire Damage', [{ min: 3, max: 5 }])).toBe('Adds 4 to 9 Fire Damage');
  });

  it('prices a unique on the mods that roll', () => {
    const raw = {
      ...fetched.ring![0],
      rarity: 'Unique',
      frameType: 3,
      name: 'Test Band',
      explicitMods: [
        { description: '+30% to [Fire|Fire] Resistance', hash: 'stat.explicit.stat_3372524247', mods: [{ name: '', tier: '', magnitudes: [{ min: '25', max: '35' }] }] },
        { description: '+10 to Spirit', hash: 'stat.explicit.stat_1', mods: [{ name: '', tier: '', magnitudes: [{ min: '10', max: '10' }] }] },
      ],
    };
    const item = parseItem(itemTextFromListing(raw, bases)!);
    expect(item.rarity).toBe('Unique');
    expect(item.mods.find((m) => /Fire/.test(m.text))!.ranges).toEqual([{ min: 25, max: 35 }]);
    expect(item.mods.find((m) => /Spirit/.test(m.text))!.ranges).toEqual([{ min: 10, max: 10 }]);
  });
});

function listing(id: string, opts: { price?: [number, string]; tab?: string; fee?: number; name?: string } = {}): ScannedListing {
  const entry: FetchedListing = {
    id: `hash-${id}`,
    listing: {
      price: opts.price ? { type: '~price', amount: opts.price[0], currency: opts.price[1] } : undefined,
      ...(opts.fee !== undefined ? { fee: opts.fee } : {}),
      stash: { name: opts.tab ?? 'Sell', x: 1, y: 2 },
    } as FetchedListing['listing'],
    item: { id, baseType: 'Sapphire Ring', rarity: 'Rare', name: opts.name ?? `Ring ${id}`, icon: 'https://web.poecdn.com/x.png', w: 1, h: 1 },
  };
  return { entry };
}

describe('sales ledger', () => {
  it('starts with one entry, then logs what changed', () => {
    const book = emptyBook('Seller#1234', 'Mock');
    const first = applyScan(book, [listing('a', { price: [2, 'exalted'] }), listing('b', { price: [1, 'divine'], fee: 4000 })], 1000);
    expect(first.events.map((e) => e.kind)).toEqual(['start']);
    expect(first.fresh).toEqual(['a', 'b']);
    expect(book.items.b!.location).toMatchObject({ tab: 'Sell', x: 1, y: 2, instant: true, fee: 4000 });

    // a repriced and moved, b gone, c new.
    const second = applyScan(book, [listing('a', { price: [3, 'exalted'], tab: 'Dump' }), listing('c', { price: [5, 'exalted'] })], 2000);
    expect(second.events.map((e) => `${e.kind}:${e.id}`).sort()).toEqual(['gone:b', 'listed:c', 'moved:a', 'repriced:a']);
    const repriced = second.events.find((e) => e.kind === 'repriced')!;
    expect(repriced.from).toMatchObject({ amount: 2, currency: 'exalted' });
    expect(repriced.to).toMatchObject({ amount: 3, currency: 'exalted' });
    expect(book.items.b!.goneAt).toBe(2000);
    expect(second.fresh).toEqual(['c']);

    // b back.
    const third = applyScan(book, [listing('a', { price: [3, 'exalted'], tab: 'Dump' }), listing('b', { price: [1, 'divine'] }), listing('c', { price: [5, 'exalted'] })], 3000);
    expect(third.events.map((e) => `${e.kind}:${e.id}`)).toEqual(['back:b']);
    expect(book.items.b!.goneAt).toBeUndefined();
    expect(book.log.map((e) => e.kind)).toEqual(['start', 'repriced', 'moved', 'listed', 'gone', 'back']);
  });

  it("doesn't take a missing item for a sold one when the scan was incomplete", () => {
    const book = emptyBook('Seller#1234', 'Mock');
    applyScan(book, [{ ...listing('a'), slice: 'armour/rare' }, { ...listing('b'), slice: 'accessory' }], 1000);
    const out = applyScan(book, [], 2000, { complete: false, completeSlices: new Set(['armour']) });
    // a's search (armour) came back whole; b's didn't.
    expect(out.events.map((e) => `${e.kind}:${e.id}`)).toEqual(['gone:a']);
    expect(book.items.b!.goneAt).toBeUndefined();
  });

  it('queues unpriced items and moves them between lanes', () => {
    const book = emptyBook('Seller#1234', 'Mock');
    applyScan(book, [listing('a'), listing('b'), listing('c')], 1000);
    addValuation(book, 'c', { at: 1, matches: 4, exalted: 3 });
    addValuation(book, 'b', { at: 1, matches: 0, error: 'boom' });
    expect(unpriced(book).sort()).toEqual(['a', 'b']);
    enqueue(book, ['a', 'b'], 'night');
    enqueue(book, ['b'], 'now');
    expect(book.queue).toEqual({ now: ['b'], night: ['a'] });
    enqueue(book, ['c'], 'now', true);
    expect(book.queue.now).toEqual(['c', 'b']);
    // Already waiting for now: the night lane doesn't take it back.
    enqueue(book, ['b'], 'night');
    expect(book.queue.night).toEqual(['a']);
  });

  it('knows a night window that crosses midnight', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m);
    expect(inNightWindow(at(1, 30), '01:00', '07:00')).toBe(true);
    expect(inNightWindow(at(7), '01:00', '07:00')).toBe(false);
    expect(inNightWindow(at(23, 30), '23:00', '06:00')).toBe(true);
    expect(inNightWindow(at(3), '23:00', '06:00')).toBe(true);
    expect(inNightWindow(at(12), '23:00', '06:00')).toBe(false);
    expect(nextNightStart(at(22), '01:00', '07:00')).toEqual(new Date(2026, 11, 15, 1, 0));
    expect(nextNightStart(at(0, 30), '01:00', '07:00')).toEqual(new Date(2026, 11, 14, 1, 0));
  });
});

describe('price check settings', () => {
  const HOUR = 3600 * 1000;
  const now = new Date(2026, 11, 27, 12, 0).getTime();
  const { account: _account, ...defaults } = DEFAULT_CONFIG.sales;
  const settings = (over: Partial<SalesSettings> = {}): SalesSettings => ({ ...defaults, ...over });
  /** Items a and b in tab "Shop", c in "Dump", none priced. */
  const shop = () => {
    const book = emptyBook('Seller#1234', 'Mock');
    const entry = (id: string, tab: string) => ({ entry: { id, listing: { stash: { name: tab, x: 0, y: 0 } }, item: { id, baseType: 'Ring' } } }) as unknown as ScannedListing;
    applyScan(book, [entry('a', 'Shop'), entry('b', 'Shop'), entry('c', 'Dump')], now);
    return book;
  };
  const priced = (hoursAgo: number, v: number | undefined = VALUATION_VERSION) => ({ at: now - hoursAgo * HOUR, matches: 5, ...(v ? { v } : {}) });

  it('queues what was never priced, except in tabs left out', () => {
    const book = shop();
    expect(syncAutoQueue(book, settings(), now)).toBe(true);
    expect(book.queue.night).toEqual(['a', 'b', 'c']);
    expect(syncAutoQueue(book, settings(), now)).toBe(false);
    expect(syncAutoQueue(book, settings({ skipTabs: ['Shop'] }), now)).toBe(true);
    expect(book.queue.night).toEqual(['c']);
    expect(inCheckedTabs(book, ['a', 'b', 'c'], { skipTabs: ['Shop'] })).toEqual(['c']);
  });

  it('empties the automatic queue when switched off, not what was asked for', () => {
    const book = shop();
    syncAutoQueue(book, settings(), now);
    enqueue(book, ['a'], 'now');
    syncAutoQueue(book, settings({ autoCheck: false }), now);
    expect(book.queue).toEqual({ now: ['a'], night: [] });
    // Asked for already: not queued twice when it comes back on.
    syncAutoQueue(book, settings(), now);
    expect(book.queue).toEqual({ now: ['a'], night: ['b', 'c'] });
  });

  it('checks priced items again once they are old enough, the oldest first', () => {
    const book = shop();
    addValuation(book, 'a', priced(30));
    addValuation(book, 'b', priced(80));
    syncAutoQueue(book, settings(), now);
    expect(book.queue.night).toEqual(['c']);
    syncAutoQueue(book, settings({ recheckHours: 24 }), now);
    expect(book.queue.night).toEqual(['c', 'b', 'a']);
    // A little early counts, so nightly checks don't slip later every night.
    const nightly = shop();
    for (const [id, hours] of [['a', 23], ['b', 12], ['c', 1]] as const) addValuation(nightly, id, priced(hours));
    syncAutoQueue(nightly, settings({ recheckHours: 24 }), now);
    expect(nightly.queue.night).toEqual(['a']);
  });

  it('refreshes checks from before the expected sale price', () => {
    const book = shop();
    for (const id of ['a', 'b', 'c']) addValuation(book, id, id === 'b' ? { at: now, matches: 5 } : priced(0));
    syncAutoQueue(book, settings(), now);
    expect(book.queue.night).toEqual(['b']);
  });

  it('runs in the hours set, as found, or not at all', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 27, h, m);
    const night = settings({ nightStart: '22:30', nightEnd: '06:00' });
    expect(checksOpen(night, at(23))).toBe(true);
    expect(checksOpen(night, at(12))).toBe(false);
    expect(nextChecksOpen(night, at(12))).toEqual(at(22, 30));
    expect(checksOpen(settings({ overnight: false }), at(12))).toBe(true);
    expect(checksOpen(settings({ nightStart: '00:00', nightEnd: '00:00' }), at(12))).toBe(true);
    expect(checksOpen(settings({ autoCheck: false, overnight: false }), at(12))).toBe(false);
    expect(nextChecksOpen(settings({ autoCheck: false }), at(12))).toBeUndefined();
  });

  it('takes only valid changes', () => {
    const next = changeSettings(settings(), { autoCheck: false, nightStart: '9:00', nightEnd: '25:00', scanMinutes: 1, recheckHours: 24, skipTabs: ['Dump', 'Dump', 4] });
    expect(next).toEqual(settings({ autoCheck: false, recheckHours: 24, skipTabs: ['Dump'] }));
    expect(changeSettings(settings({ skipTabs: {} as unknown as string[] }), null)).toEqual(settings());
  });
});

describe('account scan', () => {
  it('searches by seller account, any status', () => {
    const q = accountQuery('Seller#1234');
    expect(q.query.status.option).toBe('any');
    expect(q.query.filters?.trade_filters?.filters.account).toEqual({ input: 'Seller#1234' });
    expect(accountQuery('Seller#1234', { key: 'armour/rare', category: 'armour', rarity: 'rare' }).query.filters?.type_filters?.filters).toEqual({
      category: { option: 'armour' },
      rarity: { option: 'rare' },
    });
  });

  it('fetches in tens, and splits an account with more than a search returns', async () => {
    // 230 armour pieces (200 rare, 30 magic) and 20 rings: too many for two searches.
    const counts: Record<string, number> = { all: 250, armour: 230, 'armour/rare': 200, 'armour/magic': 30, accessory: 20 };
    const searched: string[] = [];
    const fetches: number[] = [];
    const result = await scanAccount('Seller#1234', {
      search: async (q: SearchQuery) => {
        const f = q.query.filters?.type_filters?.filters as Record<string, { option: string }> | undefined;
        const key = f ? [f.category?.option, f.rarity?.option].filter(Boolean).join('/') : 'all';
        searched.push(key);
        const total = counts[key] ?? 0;
        return { id: key, total, result: Array.from({ length: Math.min(total, SEARCH_CAP) }, (_, i) => `${key}-${i}`) };
      },
      fetch: async (searchId, ids) => {
        fetches.push(ids.length);
        return ids.map((id) => ({ id, listing: {}, item: { id, baseType: 'x' } }));
      },
    });
    expect(searched).toContain('armour/rare');
    expect(searched).not.toContain('accessory/rare');
    expect(searched.filter((k) => k === 'all')).toHaveLength(1);
    expect(fetches.every((n) => n <= 10)).toBe(true);
    // armour/rare hit the cap: 100 of 120 found, so the scan isn't complete.
    expect(result.listings).toHaveLength(100 + 30 + 20);
    expect(result.complete).toBe(false);
    expect(result.completeSlices.has('accessory')).toBe(true);
    expect(result.completeSlices.has('armour/magic')).toBe(true);
    expect(result.completeSlices.has('armour/rare')).toBe(false);
    expect(result.completeSlices.has('armour')).toBe(false);
  });

  it('covers up to 200 listings with a cheapest-first and a dearest-first search', async () => {
    // A real account on Dec 15: 176 listings.
    const ids = Array.from({ length: 176 }, (_, i) => `l${i}`);
    const sorts: string[] = [];
    const fetched: string[] = [];
    const result = await scanAccount('Seller#1234', {
      search: async (q: SearchQuery) => {
        const dir = (q.sort as { price: string }).price;
        sorts.push(dir);
        expect(q.query.filters?.type_filters).toBeUndefined();
        const order = dir === 'desc' ? [...ids].reverse() : ids;
        return { id: dir, total: ids.length, result: order.slice(0, SEARCH_CAP) };
      },
      fetch: async (_id, batch) => (fetched.push(...batch), batch.map((id) => ({ id, listing: {}, item: { id, baseType: 'x' } }))),
    });
    expect(sorts).toEqual(['asc', 'desc']);
    expect(result.complete).toBe(true);
    expect(result.listings).toHaveLength(176);
    // Each listing is fetched once, though 24 came back from both searches.
    expect(new Set(fetched).size).toBe(176);
    expect(fetched).toHaveLength(176);
  });

  it('needs one search when everything fits', async () => {
    let searches = 0;
    const result = await scanAccount('Seller#1234', {
      search: async () => (searches++, { id: 's', total: 3, result: ['a', 'b', 'c'] }),
      fetch: async (_id, ids) => ids.map((id) => ({ id, listing: {}, item: { id, baseType: 'x' } })),
    });
    expect(searches).toBe(1);
    expect(result.complete).toBe(true);
    expect(result.listings.map((l) => l.slice)).toEqual(['all', 'all', 'all']);
  });
});

describe('pricing your own listing', () => {
  /** A trade API whose search finds the player's listing (1 ex) and others at `prices`. */
  const mockApi = (...prices: number[]) => {
    const all = [1, ...prices];
    return {
      async search() {
        return { id: 'q', total: all.length, result: all.map((_, i) => String(i)) };
      },
      async fetch(_id: string, ids: string[]) {
        return ids.map((_, i) => ({
          id: String(i),
          listing: { price: { type: '~price', amount: all[i]!, currency: 'exalted' }, account: { name: i === 0 ? 'Seller#1234' : `seller${i}`, online: null }, fee: 100 },
          item: {},
        }));
      },
      searchPageUrl: () => 'https://trade/q',
    };
  };
  const draft = (extra: Partial<SearchDraft> = {}): SearchDraft => ({ kind: 'search', provider: 'trade-search', league: 'Mock', status: 'securable', stats: [], misc: {}, ...extra });

  it('shows your own listing but leaves it out of the matches and the estimate', async () => {
    const ctx = { api: mockApi(4, 5, 9), config: DEFAULT_CONFIG, league: 'Mock' } as unknown as PricingContext;
    const result = await new SearchProvider().run(draft({ excludeAccount: 'seller#1234' }), ctx);
    expect(result.total).toBe(3);
    expect(result.listings.map((l) => [l.amount, !!l.own])).toEqual([
      [1, true],
      [4, false],
      [5, false],
      [9, false],
    ]);
    expect(result.estimate?.low.amount).toBe(4);
    expect(result.estimate?.expected?.amount).toBe(5);
    expect(result.summary?.min).toBe(4);
  });

  it('knows your account from My Sales in a normal price check', async () => {
    const config = { ...DEFAULT_CONFIG, sales: { ...DEFAULT_CONFIG.sales, account: 'Seller#1234' } };
    const ctx = { api: mockApi(4, 5, 9), config, league: 'Mock' } as unknown as PricingContext;
    const result = await new SearchProvider().run(draft(), ctx);
    expect(result.total).toBe(3);
    expect(result.listings[0]!.own).toBe(true);
    expect(result.estimate?.low.amount).toBe(4);
  });

  it('has no expected sale price with only one other listing', async () => {
    // A real Blood Veil: the player's own at 10 ex and one other asking far more.
    const ctx = { api: mockApi(144), config: DEFAULT_CONFIG, league: 'Mock' } as unknown as PricingContext;
    const result = await new SearchProvider().run(draft({ excludeAccount: 'Seller#1234' }), ctx);
    expect(result.total).toBe(1);
    expect(result.estimate?.low.amount).toBe(144);
    expect(result.estimate?.expected).toBeUndefined();
    expect(result.estimate?.reliability).toBe('low');
  });
});
