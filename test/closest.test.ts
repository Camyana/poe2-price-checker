import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { closestSteps, closestWarning } from '../src/core/pricing/closest';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import type { SearchQuery } from '../src/core/trade/types';
import { DEFAULT_CONFIG, type AppConfig } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

/**
 * Cam's Vigilant View (2026-12-19): +150 accuracy, +141 evasion, 16% rarity,
 * +29 Dexterity, all four rolls on. With Quick Price no listed copy was as
 * good in all four, so the check found nothing. The listings below are the
 * live ones within 5% of each roll that day (their rolls and asks), plus Cam's
 * own copy, listed a minute after the check.
 */
const ACC = 'explicit.stat_803737631';
const EV = 'explicit.stat_2144192055';
const RARITY = 'explicit.stat_3917489142';
const DEX = 'explicit.stat_3261801346';

interface Copy {
  rolls: Record<string, number>;
  price: [number, string];
  account: string;
}
const copy = (acc: number, ev: number, rarity: number, dex: number, price: [number, string], account = 'seller'): Copy => ({
  rolls: { [ACC]: acc, [EV]: ev, [RARITY]: rarity, [DEX]: dex },
  price,
  account,
});
const CLOSE: Copy[] = [
  copy(150, 134, 17, 28, [1, 'chaos']),
  copy(149, 137, 18, 29, [10, 'exalted']),
  copy(148, 149, 17, 30, [10, 'exalted']),
  copy(143, 138, 16, 29, [2, 'chaos']),
  copy(145, 135, 20, 30, [2, 'chaos']),
];
const CAMS = copy(150, 141, 16, 29, [5, 'chaos'], 'Cam');
// Better in three rolls, short in one: only "3 of 4" finds it.
const THREE_OF_FOUR = copy(150, 145, 19, 22, [8, 'exalted']);

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

/** A trade API over `copies` that applies a query's stat groups the way the site does. */
function context(copies: Copy[], config: AppConfig = quickPrice()) {
  const searches: SearchQuery[] = [];
  const matching = (query: SearchQuery) =>
    copies.filter((c) =>
      (query.query.stats ?? []).every((group) => {
        const met = group.filters.filter((f) => (c.rolls[f.id] ?? -Infinity) >= ((f.value as { min?: number } | undefined)?.min ?? -Infinity)).length;
        return group.type === 'count' ? met >= ((group.value as { min: number }).min ?? 1) : met === group.filters.length;
      }),
    );
  const results = new Map<string, Copy[]>();
  const api = {
    async search(_league: string, query: SearchQuery) {
      searches.push(query);
      const found = matching(query);
      const id = `q${searches.length}`;
      results.set(id, found);
      return { id, total: found.length, result: found.map((_, i) => `${id}-${i}`) };
    },
    async fetch(id: string, ids: string[]) {
      return ids.map((_, i) => {
        const c = results.get(id)![i]!;
        return {
          id: `${id}-${i}`,
          listing: { price: { type: '~price', amount: c.price[0], currency: c.price[1] }, account: { name: c.account }, fee: 100 },
          item: {},
        };
      });
    },
    searchPageUrl: (_league: string, id: string) => `https://trade/${id}`,
  };
  const ctx = {
    api,
    config,
    league: 'Mock',
    data: { stats: async () => live },
    findClosest: true,
  } as unknown as PricingContext;
  return { ctx, searches };
}

function quickPrice(account = ''): AppConfig {
  return { ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, exactMins: true }, sales: { ...DEFAULT_CONFIG.sales, account } };
}

const RING = parseItem(fixture('items/unique-ring-vigilant-view.txt').replace(/\r\n/g, '\n'));
const minsOf = (query: SearchQuery) => Object.fromEntries((query.query.stats ?? []).flatMap((g) => g.filters).map((f) => [f.id, (f.value as { min?: number }).min]));

async function check(copies: Copy[], config?: AppConfig) {
  const { ctx, searches } = context(copies, config);
  const provider = new SearchProvider();
  const draft = await provider.createDraft(RING, ctx);
  const result = await provider.run(draft, ctx);
  return { draft, result, searches, shown: result.draft as SearchDraft };
}

describe('closest listings when nothing matches', () => {
  it('searches all four rolls at their exact values first', async () => {
    const { draft, searches } = await check([...CLOSE, THREE_OF_FOUR]);
    expect(draft.exactMins).toBe(true);
    expect(minsOf(searches[0]!)).toEqual({ [ACC]: 150, [EV]: 141, [RARITY]: 16, [DEX]: 29 });
    expect(searches[0]!.query.stats).toHaveLength(1);
    expect(searches[0]!.query.stats![0]!.type).toBe('and');
  });

  it('shows the copies within the Broad margin of each roll (Vigilant View, 2026-12-19)', async () => {
    const { result, searches, shown } = await check([...CLOSE, THREE_OF_FOUR]);
    expect(searches).toHaveLength(2);
    expect(minsOf(searches[1]!)).toEqual({ [ACC]: 143, [EV]: 134, [RARITY]: 16, [DEX]: 28 });
    expect(result.total).toBe(5);
    expect(result.listings.map((l) => `${l.amount} ${l.currency}`)).toEqual(['1 chaos', '10 exalted', '10 exalted', '2 chaos', '2 chaos']);
    expect(result.warnings).toEqual([
      'Nothing listed matches your exact rolls, so these are the closest: within 5% of your rolls (Broad). Yours may be worth more.',
    ]);
    // The overlay shows Broad and its mins, and Search again keeps them.
    expect(shown.exactMins).toBe(false);
    expect(shown.stats.filter((s) => s.enabled).map((s) => s.min)).toEqual([143, 134, 16, 28]);
    expect(result.tradeUrl).toBe('https://trade/q2');
  });

  it('lets one roll go when nothing is that close in all of them', async () => {
    const { result, searches, shown } = await check([THREE_OF_FOUR]);
    expect(searches).toHaveLength(3);
    expect(searches[2]!.query.stats).toEqual([{ type: 'count', filters: expect.any(Array), value: { min: 3 } }]);
    expect(minsOf(searches[2]!)).toEqual({ [ACC]: 143, [EV]: 134, [RARITY]: 16, [DEX]: 28 });
    expect(result.total).toBe(1);
    expect(result.warnings).toEqual([
      'Nothing listed matches all 4 filters at your exact rolls, so these are the closest: 3 of 4, within 5% of your rolls (Broad). Yours may be worth more.',
    ]);
    // "Match 3 of 4" stays in the box, as if typed.
    expect(shown).toMatchObject({ statCount: 3, statCountTyped: true, exactMins: false });
  });

  it("counts the player's own listing as nothing listed", async () => {
    const { result, searches } = await check([CAMS, ...CLOSE], quickPrice('Cam'));
    expect(searches).toHaveLength(2);
    expect(result.total).toBe(5);
    expect(result.listings.filter((l) => l.own)).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/^Nothing listed matches your exact rolls/);
  });

  it('stops after two more searches, keeping the search as made', async () => {
    const { draft, result, searches, shown } = await check([]);
    expect(searches).toHaveLength(3);
    expect(result.total).toBe(0);
    expect(result.warnings).toEqual(['No listings matched. Try turning some filters off.']);
    expect(shown).toEqual(draft);
  });

  it('answers a search the player made with exactly what it found', async () => {
    const { ctx, searches } = context([...CLOSE, THREE_OF_FOUR]);
    const provider = new SearchProvider();
    const draft = await provider.createDraft(RING, ctx);
    // Search from the overlay and Weigh stats run without findClosest.
    const result = await provider.run(draft, { ...ctx, findClosest: false });
    expect(searches).toHaveLength(1);
    expect(result.total).toBe(0);
    expect(result.warnings).toEqual(['No listings matched. Try turning some filters off.']);
  });

  it('starts at one filter fewer when the mins are already Broad', async () => {
    const { result, searches, shown } = await check([THREE_OF_FOUR], { ...DEFAULT_CONFIG });
    expect(searches).toHaveLength(2);
    expect(result.warnings).toEqual(['Nothing listed matches all 4 filters, so these are the closest: 3 of 4. Yours may be worth more.']);
    expect(shown).toMatchObject({ statCount: 3, statCountTyped: true });
  });
});

describe('closest steps', () => {
  const base: SearchDraft = {
    kind: 'search',
    provider: 'trade-search',
    league: 'Mock',
    status: 'securable',
    misc: {},
    minPercent: 95,
    exactMins: true,
    stats: [
      { id: 'explicit.stat_a', label: '+3 to Level of all Spell Skills', source: 'explicit', enabled: true, itemValue: 3, min: 3 },
      { id: 'explicit.stat_b', label: '+2 to Level of all Minion Skills', source: 'explicit', enabled: true, itemValue: 2, min: 2 },
    ],
  };

  it('skips Broad when it would search the same mins', () => {
    // 95% of +3 and +2 still asks for 3 and 2.
    const steps = closestSteps(base);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ broad: false, match: { n: 1, of: 2, was: 2 } });
  });

  it('keeps a lone filter: without it any copy matches', () => {
    const one = { ...base, stats: base.stats.slice(0, 1) };
    expect(closestSteps(one)).toEqual([]);
  });

  it('counts down from a "match n" already set', () => {
    const steps = closestSteps({ ...base, stats: [...base.stats, { ...base.stats[0]!, id: 'explicit.stat_c' }, { ...base.stats[0]!, id: 'explicit.stat_d' }], statCount: 3 });
    expect(steps.at(-1)!.match).toEqual({ n: 2, of: 4, was: 3 });
    expect(closestWarning(steps.at(-1)!)).toBe('Nothing listed matches 3 of 4 filters, so these are the closest: 2 of 4. Yours may be worth more.');
  });
});
