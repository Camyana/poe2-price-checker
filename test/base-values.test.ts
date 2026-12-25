import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import { parseFilter } from '../src/core/filter';
import { basesFromFilter, defaultBases } from '../src/core/pricing/base-value-lists';
import { baseQuery, BaseValueScan, quoteFrom, TradeSiteBreak } from '../src/core/pricing/base-value-scan';
import {
  ASKED_FRESH_MS,
  CHEAP_MS,
  DAY_MS,
  dueSearches,
  FRESH_MS,
  quoteKey,
  SEARCH_GAP_MS,
  worthOf,
  type BaseCheck,
  type BaseQuotes,
} from '../src/core/pricing/base-values';
import type { Listing, PricingContext } from '../src/core/pricing/types';
import { UserActivity } from '../src/core/trade/activity';
import { RateLimitWaitError } from '../src/core/trade/rate-limiter';
import { TradeApiError } from '../src/core/trade/trade-api';

const checks = basesFromFilter(parseFilter(readFileSync(join(__dirname, 'fixtures/filters/valuable-bases.filter'), 'utf8')));
const named = checks.filter((c) => !c.unlisted);
const find = (kind: string, base: string) => checks.find((c) => c.kind === kind && c.base === base)!;
const RATES = { primary: 'divine', rates: { exalted: 300, chaos: 25 } };

describe('which bases', () => {
  it("reads the filter's exceptional and economy rules, without the chancing ones", () => {
    expect(named.map((c) => `${c.kind} ${c.base} ${c.min ?? ''} ${c.levels.join('/')}`).sort()).toEqual([
      'plain Ancestral Tiara  82/81',
      'plain Golden Charm  81',
      'plain Vile Robe  82/81',
      'quality Ancestral Tiara 27 82/0',
      'quality Sirenscale Gloves 27 82/0',
      'quality Vile Robe 27 82/0',
      'sockets Ancestral Tiara 2 82/0',
      'sockets Sirenscale Gloves 2 82/0',
      'sockets Vile Robe 3 82/0',
    ]);
    expect(find('sockets', 'Vile Robe')).toMatchObject({
      itemClass: 'Body Armours',
      look: { text: 'rgba(240, 0, 0, 1.000)', background: 'rgba(70, 0, 20, 1.000)' },
    });
    // The rule for the highest item level gives the look.
    expect(find('plain', 'Vile Robe').look?.background).toBe('rgba(65, 0, 0, 1.000)');
  });

  it('adds the ones it leaves out though they sell, in the look the filter gives them', () => {
    expect(find('sockets', 'Feathered Raiment')).toMatchObject({ min: 3, levels: [82, 0], unlisted: true, look: { text: 'rgba(0, 240, 190, 1.000)' } });
    // The fixture has no rule for any other gloves with 2 sockets.
    expect(find('sockets', 'Vaal Gloves')).toMatchObject({ min: 2, unlisted: true });
    expect(find('sockets', 'Vaal Gloves').look).toBeUndefined();
    // Known sellers lead, so a first run prices them early.
    expect(defaultBases()[0]).toMatchObject({ kind: 'sockets', base: 'Ancestral Tiara' });
    expect(defaultBases().filter((c) => c.base === 'Kamasan Tiara')).toHaveLength(1);
  });

  it("has NeverSink's lists for a filter with no such rules", () => {
    expect(basesFromFilter(parseFilter('Show # $type->currency $tier->a\n\tBaseType == "Divine Orb"\n'))).toEqual([]);
    const own = defaultBases();
    expect(own.find((c) => c.kind === 'sockets' && c.base === 'Vile Robe')).toMatchObject({ min: 3, levels: [82, 0] });
    expect(own.find((c) => c.kind === 'sockets' && c.base === 'Ancestral Tiara')).toMatchObject({ min: 2 });
    expect(own.find((c) => c.kind === 'plain' && c.base === 'Sacred Focus')).toMatchObject({ levels: [82, 81, 79] });
    expect(own.some((c) => c.kind !== 'plain' && c.base === 'Primed Quiver')).toBe(false);
    expect(own.every((c) => c.itemClass)).toBe(true);
  });

  it('searches normal, uncorrupted ones from the item level up', () => {
    expect(baseQuery(find('sockets', 'Vile Robe'), 82, 'L', 'securable').query).toEqual({
      status: { option: 'securable' },
      type: 'Vile Robe',
      filters: {
        type_filters: { filters: { rarity: { option: 'normal' }, ilvl: { min: 82 } } },
        equipment_filters: { filters: { total_augment_sockets: { min: 3 } } },
        misc_filters: { filters: { corrupted: { option: 'false' } } },
      },
    });
    const quality = baseQuery(find('quality', 'Vile Robe'), 0, 'L', 'securable').query.filters;
    expect(quality?.type_filters?.filters).toEqual({ rarity: { option: 'normal' }, quality: { min: 27 } });
  });
});

const listing = (exalted: number, account: string, own = false): Listing => ({ amount: exalted, currency: 'exalted', exalted, account, ...(own ? { own } : {}) });

describe('a price', () => {
  it('is the middle of the 3 cheapest sellers, in divine', () => {
    const listings = [listing(300, 'me', true), listing(600, 'a'), listing(630, 'a'), listing(660, 'b'), listing(900, 'c'), listing(3000, 'd')];
    expect(quoteFrom({ listings, total: 30, icon: 'art.png' }, RATES, 5)).toEqual({ at: 5, listed: 30, value: 2.2, low: 2, icon: 'art.png' });
  });

  it('is only the cheapest ask with fewer than 3 sellers, and nothing with none', () => {
    const few = quoteFrom({ listings: [listing(600, 'a'), listing(900, 'b')], total: 2 }, RATES, 5);
    expect(few).toEqual({ at: 5, listed: 2, low: 2 });
    expect(worthOf(few)).toBe(2);
    expect(worthOf(quoteFrom({ listings: [], total: 0 }, RATES, 5))).toBe(0);
    expect(() => quoteFrom({ listings: [], total: 0 }, { primary: 'divine', rates: {} }, 5)).toThrow('exalted rate');
  });
});

describe('what to price', () => {
  const robe: BaseCheck = { base: 'Vile Robe', itemClass: 'Body Armours', kind: 'sockets', min: 3, levels: [82, 0] };
  const spear: BaseCheck = { base: 'Akoyan Spear', itemClass: 'Spears', kind: 'plain', levels: [82] };
  const names = (list: ReturnType<typeof dueSearches>) => list.map((d) => `${d.check.base} ${d.level}`);

  it('starts with extra sockets, and asks for a lower item level only when the top one is worth 1 div', () => {
    expect(names(dueSearches([spear, robe], {}, 0))).toEqual(['Vile Robe 82', 'Akoyan Spear 82']);
    expect(names(dueSearches([robe], { [quoteKey(robe, 82)]: { at: 0, listed: 9, value: 0.8 } }, 1))).toEqual([]);
    expect(names(dueSearches([robe], { [quoteKey(robe, 82)]: { at: 0, listed: 9, value: 22 } }, 1))).toEqual(['Vile Robe 0']);
  });

  it('prices valuable ones again sooner, dearest first, and sooner still when asked', () => {
    const quotes: BaseQuotes = {
      [quoteKey(robe, 82)]: { at: 0, listed: 9, value: 22 },
      [quoteKey(robe, 0)]: { at: 0, listed: 9, value: 6 },
      [quoteKey(spear, 82)]: { at: 0, listed: 90, value: 0.1 },
    };
    expect(names(dueSearches([spear, robe], quotes, FRESH_MS - 1))).toEqual([]);
    expect(names(dueSearches([spear, robe], quotes, FRESH_MS))).toEqual(['Vile Robe 82', 'Vile Robe 0']);
    const dagger: BaseCheck = { base: 'Ritual Dagger', itemClass: 'Daggers', kind: 'sockets', min: 2, levels: [82] };
    const middling: BaseQuotes = { [quoteKey(dagger, 82)]: { at: 0, listed: 9, value: 1 } };
    expect(names(dueSearches([dagger], middling, DAY_MS - 1))).toEqual([]);
    expect(names(dueSearches([dagger], middling, DAY_MS))).toEqual(['Ritual Dagger 82']);
    expect(names(dueSearches([dagger], middling, ASKED_FRESH_MS, true))).toEqual(['Ritual Dagger 82']);
    expect(names(dueSearches([spear, robe], quotes, CHEAP_MS))).toEqual(['Vile Robe 82', 'Vile Robe 0', 'Akoyan Spear 82']);
    expect(names(dueSearches([spear, robe], quotes, ASKED_FRESH_MS, true))).toEqual(['Vile Robe 82', 'Vile Robe 0']);
  });
});

describe('a scan', () => {
  const robe: BaseCheck = { base: 'Vile Robe', itemClass: 'Body Armours', kind: 'sockets', min: 3, levels: [82, 0] };
  const spear: BaseCheck = { base: 'Akoyan Spear', itemClass: 'Spears', kind: 'plain', levels: [82] };

  /** A trade site where every base asks 3 div, with a clock that sleeping moves on. */
  function setup(options: { roomWait?: (reserve: number) => number; pace?: number; fail?: (search: number) => Error | undefined } = {}) {
    let now = 1_000;
    const searched: string[] = [];
    let searches = 0;
    const api = {
      roomWait: (_bucket: string, reserve: number) => options.roomWait?.(reserve) ?? 0,
      pace: () => options.pace ?? 0,
      search: async (_league: string, query: { query: { type?: string } }) => {
        const failure = options.fail?.(++searches);
        if (failure) throw failure;
        searched.push(query.query.type!);
        return { id: 's', result: ['a', 'b', 'c'], total: 3 };
      },
      fetch: async (_id: string, ids: string[]) =>
        ids.map((id) => ({ id, listing: { account: { name: id }, price: { amount: 3, currency: 'divine' } }, item: {} })),
      searchPageUrl: () => '',
    };
    const market = { name: 'test', rates: async () => RATES };
    const ctx = { api, market, league: 'L', config: DEFAULT_CONFIG, data: {} } as unknown as PricingContext;
    const activity = new UserActivity(() => now);
    const scan = new BaseValueScan({ now: () => now, sleep: async (ms) => void (now += ms), activity });
    return { scan, ctx, searched, activity, clock: () => now };
  }

  it('prices everything due, then stops', async () => {
    const { scan, ctx, searched } = setup();
    const quotes: BaseQuotes = {};
    const left: number[] = [];
    const done = await scan.run([spear, robe], async () => ctx, { quotes, stopped: () => false, onStart: (_s, n) => left.push(n) });
    expect(done).toBe(true);
    // The robe is worth asking for at any item level too, once its first price is in.
    expect(searched).toEqual(['Vile Robe', 'Vile Robe', 'Akoyan Spear']);
    expect(left).toEqual([2, 2, 1]);
    expect(Object.values(quotes).map((q) => q.value)).toEqual([3, 3, 3]);
  });

  it("spreads the searches out by the trade site's limits", async () => {
    const { scan, ctx } = setup({ pace: 90_000 });
    const quotes: BaseQuotes = {};
    await scan.run([spear, robe], async () => ctx, { quotes, stopped: () => false });
    const at = Object.values(quotes).map((q) => q.at).sort((a, b) => a - b);
    expect(at.map((t) => t - at[0]!)).toEqual([0, 90_000, 180_000]);

    // The site's announced limits allow more than one a minute; it has another it doesn't announce.
    const quick = setup({ pace: 10_000 });
    const soon: BaseQuotes = {};
    await quick.scan.run([robe], async () => quick.ctx, { quotes: soon, stopped: () => false });
    expect(soon[quoteKey(robe, 0)]!.at - soon[quoteKey(robe, 82)]!.at).toBe(SEARCH_GAP_MS);
  });

  it('waits for room on the trade site and for the player to finish price checking', async () => {
    let wait = 40_000;
    const { scan, ctx, activity, clock } = setup({ roomWait: () => { const w = wait; wait = 0; return w; } });
    activity.begin()();
    const waits: number[] = [];
    await scan.run([spear], async () => ctx, { quotes: {}, stopped: () => false, onWait: (until) => waits.push(until) });
    expect(waits.length).toBeGreaterThan(0);
    expect(clock()).toBeGreaterThanOrEqual(31_000);
  });

  it('lets a search through now and then when the reserve looks used up for hours, to learn the count', async () => {
    // 6 hours for the reserve, but room for the player.
    const { scan, ctx, clock } = setup({ roomWait: (reserve) => (reserve ? 6 * 3_600_000 : 0) });
    const quotes: BaseQuotes = {};
    await scan.run([robe], async () => ctx, { quotes, stopped: () => false });
    expect(Object.keys(quotes)).toHaveLength(2);
    expect(clock()).toBeGreaterThanOrEqual(30 * 60_000);
    expect(clock()).toBeLessThan(35 * 60_000);
  });

  it('stops when told to', async () => {
    const { scan, ctx, searched } = setup();
    let stop = false;
    const done = await scan.run([spear, robe], async () => ctx, { quotes: {}, stopped: () => stop, onQuote: () => (stop = true) });
    expect(done).toBe(false);
    expect(searched).toHaveLength(1);
  });

  it('ends at the first refusal, waits for our own limiter, leaves out a base the site refuses, and gives up when nothing answers', async () => {
    const told = setup({ fail: (n) => (n === 2 ? new TradeApiError('Rate limited', 429, { retryAfterSec: 600 }) : undefined) });
    const kept: BaseQuotes = {};
    const errors: unknown[] = [];
    const run = told.scan.run([robe], async () => told.ctx, { quotes: kept, stopped: () => false, onError: (_s, err) => errors.push(err) });
    await expect(run).rejects.toEqual(new TradeSiteBreak(600_000));
    expect(Object.keys(kept)).toEqual([quoteKey(robe, 82)]);
    expect(errors).toHaveLength(1);

    const barred = setup({ fail: () => new TradeApiError('Forbidden', 403) });
    await expect(barred.scan.run([spear], async () => barred.ctx, { quotes: {}, stopped: () => false })).rejects.toBeInstanceOf(TradeSiteBreak);

    const slow = setup({ fail: (n) => (n === 1 ? new RateLimitWaitError(45_000) : undefined) });
    expect(await slow.scan.run([spear], async () => slow.ctx, { quotes: {}, stopped: () => false })).toBe(true);
    expect(slow.searched).toEqual(['Akoyan Spear']);
    expect(slow.clock()).toBeGreaterThanOrEqual(46_000);

    const refused = setup({ fail: (n) => (n === 1 ? new TradeApiError('Unknown item base type', 400) : undefined) });
    const quotes: BaseQuotes = {};
    expect(await refused.scan.run([robe, spear], async () => refused.ctx, { quotes, stopped: () => false })).toBe(true);
    expect(Object.keys(quotes)).toEqual([quoteKey(spear, 82)]);

    const down = setup({ fail: () => new TradeApiError("Couldn't reach the trade site", 0) });
    const many = [1, 2, 3, 4].map((i) => ({ ...spear, base: `Base ${i}` }));
    await expect(down.scan.run(many, async () => down.ctx, { quotes: {}, stopped: () => false })).rejects.toThrow("Couldn't reach");
  });
});
