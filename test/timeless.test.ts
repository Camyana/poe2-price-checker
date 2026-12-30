import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '../src/core/config';
import { parseItem } from '../src/core/item/parser';
import { filterBounds } from '../src/core/pricing/bounds';
import { closestSteps, closestWarning } from '../src/core/pricing/closest';
import { compareWithYours } from '../src/core/pricing/compare';
import { itemSignature, lastPriceKey } from '../src/core/pricing/last-prices';
import type { ListedItem } from '../src/core/pricing/listed-item';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { weighableLines } from '../src/core/pricing/stat-weights';
import { isSeedStat, seedOf } from '../src/core/pricing/timeless';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { StatIndex } from '../src/core/trade/stat-index';
import type { SearchQuery, TradeStatGroup } from '../src/core/trade/types';
import { fixtureJson } from './helpers';

/*
 * Item text made from the trade site's wording of its listings (Dec 30 2026),
 * not copied in game: the advanced copy's brackets are how the game writes
 * other uniques' rolls.
 */
const jewel = (name: string, lines: string[]) =>
  ['Item Class: Jewels', 'Rarity: Unique', name, 'Timeless Jewel', '--------', 'Limited to: 1 Historic', 'Radius: Very Large', '--------', 'Item Level: 82', '--------', ...lines, '--------', 'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.'].join('\n');
const tragedy = (seed: number | string, name: string) =>
  jewel('Heroic Tragedy', [`Remembrancing ${seed} songworthy deeds by the line of ${name}`, 'Passives in radius are Conquered by the Kalguur', 'Historic']);
const ADVANCED = jewel('Heroic Tragedy', [
  '{ Unique Modifier }',
  'Remembrancing 4321(100-8000) songworthy deeds by the line of Medved(Vorana-Olroth)',
  'Passives in radius are Conquered by the Kalguur',
  '{ Unique Modifier }',
  'Historic',
]);
const HATE = jewel('Undying Hate', [
  'Glorifying the defilement of 20123 souls in tribute to Kurgal',
  'Passives in radius are Conquered by the Abyssals',
  'Desecration makes this item unstable',
  'Historic',
]);

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const SEED = 'explicit.stat_3418580811';
const [VORANA, MEDVED, OLROTH] = [21, 22, 23].map((n) => `${SEED}|${n}`) as [string, string, string];

const pricing = (over: Partial<AppConfig['pricing']> = {}): AppConfig => ({ ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, ...over } });
const ctxOf = (config: AppConfig) => ({ league: 'Mock', config, data: { stats: async () => live } }) as unknown as PricingContext;
const draftOf = (text: string, over?: Partial<AppConfig['pricing']>) => new SearchProvider().createDraft(parseItem(text), ctxOf(pricing(over)));
const statsOf = (draft: SearchDraft) => buildSearchQuery(draft).query.stats;
const exactly = (n: number, ids: string[]) => ({ type: 'count', filters: ids.map((id) => ({ id, value: { min: n, max: n } })), value: { min: 1 } });

describe("a Timeless jewel's number", () => {
  // Dec 30 2026: 4321 was searched as 4105 or more, by Vorana only.
  it('is searched exactly, under any name', async () => {
    const draft = await draftOf(tragedy(4321, 'Vorana'));
    expect(statsOf(draft)).toEqual([exactly(4321, [VORANA, MEDVED, OLROTH])]);
    expect(draft.name).toBe('Heroic Tragedy');
  });

  it('is the same from the advanced copy, and shows no roll', async () => {
    const draft = await draftOf(ADVANCED);
    expect(statsOf(draft)).toEqual([exactly(4321, [MEDVED, VORANA, OLROTH])]);
    const line = draft.stats.find((s) => s.seed)!;
    expect(line.roll).toBeUndefined();
    expect(line.why).toContain('Medved, Vorana, Olroth');
  });

  it('is exact whichever way the mins are set', async () => {
    for (const over of [{ exactMins: true }, { exactMins: false, statMinPercent: 70 }, { autoSelectMods: false }]) {
      expect(statsOf(await draftOf(tragedy(4321, 'Vorana'), over))).toEqual([exactly(4321, [VORANA, MEDVED, OLROTH])]);
    }
    // What the overlay's Quick Price and Broad set.
    expect(filterBounds({ itemValue: 4321, seed: true }, 95)).toEqual({ min: 4321, max: 4321 });
    expect(filterBounds({ itemValue: 100 }, 95)).toEqual({ min: 95 });
  });

  it("keeps Undying Hate to its own names, not the other jewel's", async () => {
    const draft = await draftOf(HATE);
    const [filters] = statsOf(draft)!;
    expect(filters!.filters.map((f) => f.id).sort()).toEqual([24, 25, 26, 27, 28].map((n) => `${SEED}|${n}`));
    expect(filters!.filters[0]).toEqual({ id: `${SEED}|26`, value: { min: 20123, max: 20123 } });
  });

  it('can keep to its own name', async () => {
    const draft = await draftOf(tragedy(4321, 'Olroth'));
    const own = draft.stats.find((s) => s.label === 'Only Olroth')!;
    expect(own).toMatchObject({ id: OLROTH, enabled: false });
    own.enabled = true;
    expect(statsOf(draft)).toEqual([{ type: 'and', filters: [{ id: OLROTH }] }, exactly(4321, [OLROTH, VORANA, MEDVED])]);
  });

  it('is never weighed or called better or worse', async () => {
    const draft = await draftOf(tragedy(4321, 'Vorana'));
    expect(weighableLines(draft)).toEqual([]);
    const listed = {
      name: 'Heroic Tragedy', baseType: 'Timeless Jewel', rarity: 'Unique', properties: [], flags: [],
      mods: [{ text: 'Remembrancing 7367 songworthy deeds by the line of Vorana', kind: 'explicit', stat: VORANA }],
    } as unknown as ListedItem;
    expect(compareWithYours(listed, draft).mods[0]!.vs).toBeUndefined();
  });

  it('is told from other stats and items', () => {
    expect(isSeedStat(VORANA)).toBe(true);
    expect(isSeedStat('explicit.stat_3831171903|4')).toBe(false);
    expect(isSeedStat('explicit.stat_3787436548')).toBe(false);
    expect(seedOf(parseItem(ADVANCED))).toBe(4321);
    expect(seedOf(parseItem(HATE))).toBe(20123);
    expect(seedOf(parseItem(HATE.replace('Timeless Jewel', 'Diamond')))).toBeUndefined();
  });

  it('has a last price of its own', () => {
    const [a, b, other] = [tragedy(4321, 'Vorana'), tragedy(4321, 'Medved'), tragedy(4322, 'Vorana')].map((t) => parseItem(t));
    expect(lastPriceKey(a!)).toBe('Heroic Tragedy | Timeless Jewel | 4321');
    // Another name is found by the same search, but it is another copy.
    expect(lastPriceKey(b!)).toBe(lastPriceKey(a!));
    expect(itemSignature(b!)).not.toBe(itemSignature(a!));
    expect(lastPriceKey(other!)).not.toBe(lastPriceKey(a!));
  });
});

describe('when nobody is selling that number', () => {
  /** A trade site with one search answer per call: how many match, and at what price. */
  async function check(answers: { price: number; account?: string }[][], options: { findClosest?: boolean; account?: string } = {}) {
    const searches: SearchQuery[] = [];
    const api = {
      search: async (_league: string, query: SearchQuery) => {
        searches.push(query);
        const found = answers[searches.length - 1] ?? [];
        return { id: `q${searches.length}`, total: found.length, result: found.map((_, i) => String(i)) };
      },
      fetch: async (id: string, ids: string[]) =>
        ids.map((i) => {
          const { price, account = `seller${i}` } = answers[Number(id.slice(1)) - 1]![Number(i)]!;
          return { id: i, listing: { price: { type: '~price', amount: price, currency: 'divine' }, account: { name: account } }, item: {} };
        }),
      searchPageUrl: (_league: string, id: string) => `https://trade/${id}`,
    };
    const config = { ...DEFAULT_CONFIG, sales: { ...DEFAULT_CONFIG.sales, account: options.account ?? '' } };
    const ctx = { ...ctxOf(config), api, findClosest: options.findClosest ?? true } as unknown as PricingContext;
    const provider = new SearchProvider();
    const draft = await provider.createDraft(parseItem(tragedy(4321, 'Vorana')), ctx);
    return { searches, result: await provider.run(draft, ctx) };
  }

  it('shows the cheapest of any number, as a floor price', async () => {
    const { searches, result } = await check([[], [{ price: 13 }, { price: 14 }, { price: 14 }]]);
    expect(searches).toHaveLength(2);
    expect(searches[1]!.query).toMatchObject({ name: 'Heroic Tragedy', type: 'Timeless Jewel' });
    expect(searches[1]!.query.stats).toBeUndefined();
    expect(result.floor).toEqual({ number: 4321 });
    expect(result.listings.map((l) => l.amount)).toEqual([13, 14, 14]);
    expect(result.warnings).toEqual([
      'Nobody else has number 4321 listed, so these are the cheapest with any number: a floor price. Yours may be worth more.',
    ]);
    // The number is switched off, not lost: switching it on searches it exactly again.
    expect((result.draft as SearchDraft).stats.find((s) => s.seed)).toMatchObject({ enabled: false, min: 4321, max: 4321 });
  });

  it('is no floor price when the number is listed', async () => {
    const { searches, result } = await check([[{ price: 77 }]]);
    expect(searches).toHaveLength(1);
    expect(result.floor).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  it("doesn't count the player's own listing", async () => {
    const { result } = await check([[{ price: 90, account: 'Me#1' }], [{ price: 13 }]], { account: 'me#1' });
    expect(result.floor).toEqual({ number: 4321 });
  });

  it('finds nothing for a search the player made', async () => {
    const { searches, result } = await check([[], [{ price: 13 }]], { findClosest: false });
    expect(searches).toHaveLength(1);
    expect(result.floor).toBeUndefined();
    expect(result.total).toBe(0);
  });

  it('has the floor as its only step, whatever else is on', async () => {
    const draft = await draftOf(tragedy(4321, 'Vorana'), { exactMins: true });
    draft.stats.find((s) => s.label === 'Only Vorana')!.enabled = true;
    const steps = closestSteps(draft);
    expect(steps).toHaveLength(1);
    expect(statsOf(steps[0]!.draft)).toEqual([{ type: 'and', filters: [{ id: VORANA }] }]);
    expect(closestWarning(steps[0]!)).toContain('floor price');
  });
});
