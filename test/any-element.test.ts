import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { anyElementDamage, ANY_ELEMENT_KEY } from '../src/core/pricing/any-element';
import { modValues } from '../src/core/pricing/mod-value';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { clampStatCount, matchUnits } from '../src/core/pricing/stat-count';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

// live-stats.json is a snapshot of /api/trade2/data/stats (Dec 2026).
const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

const draftFor = async (name: string, autoSelectMods = true) => {
  const config = { ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, autoSelectMods } };
  const ctx = { league: 'Mock', config, data: { stats: async () => live } } as unknown as PricingContext;
  return new SearchProvider().createDraft(parseItem(fixture(`items/${name}`)), ctx);
};

describe('anyElementDamage', () => {
  it('matches the tier of the roll in every element (Cam\'s Iron Ring)', () => {
    const item = parseItem(fixture('items/rare-ring-iron.txt'));
    const result = anyElementDamage(item, modValues(item)!, live, true)!;
    // Cold 20 to 28 is tier 2; lightning 1 to 19 is a low roll and stays out.
    expect(result.draft.label).toBe('Added attack damage, any element (tier 2+)');
    expect(result.draft.enabled).toBe(true);
    expect(result.draft.count).toBe(1);
    expect(result.draft.filters.map((f) => f.label)).toEqual(['Physical', 'Fire', 'Cold', 'Lightning']);
    const mins = Object.fromEntries(result.draft.filters.map((f) => [f.label, f.min]));
    // Cold's tier 2 bottom is below Cam's own 24 average, so his ring matches itself.
    expect(mins.Cold).toBeLessThanOrEqual(24);
    expect(mins.Cold).toBeGreaterThan(18);
    // The other elements roll higher numbers at the same tier (lightning's spread is wide).
    expect(mins.Lightning!).toBeGreaterThan(mins.Cold!);
    expect(mins.Physical!).toBeLessThan(mins.Cold!);
    expect(result.modIndexes.map((i) => item.mods[i]?.text)).toEqual(['Adds 20 to 28 Cold damage to Attacks']);
  });

  it('is off when only low damage rolls are on the item', () => {
    const item = parseItem(fixture('items/rare-ring-iron.txt'));
    const values = modValues(item)!.map((v) => (v ? { ...v, verdict: 'low' as const } : v));
    const result = anyElementDamage(item, values, live, true)!;
    expect(result.draft.enabled).toBe(false);
    expect(result.draft.why).toMatch(/Only low rolls feed it/);
  });

  it('is absent on items without added attack damage', () => {
    const item = parseItem(fixture('items/rare-boots-speed.txt'));
    expect(anyElementDamage(item, modValues(item)!, live, true)).toBeUndefined();
  });
});

describe('any-element group in the search', () => {
  it('stands in for the damage line and goes out as a count group', async () => {
    const draft = await draftFor('rare-ring-iron.txt');
    const group = draft.groups?.find((g) => g.key === ANY_ELEMENT_KEY);
    expect(group?.enabled).toBe(true);
    const cold = draft.stats.find((s) => s.label === 'Adds 20 to 28 Cold damage to Attacks')!;
    expect(cold.enabled).toBe(false);
    expect(cold.why).toMatch(/already counts it/);

    const stats = buildSearchQuery(draft).query.stats!;
    const count = stats.find((s) => s.type === 'count')!;
    expect(count.value).toEqual({ min: 1 });
    expect(count.filters).toHaveLength(4);
    expect(count.filters!.every((f) => f.id.startsWith('explicit.') && typeof f.value?.min === 'number')).toBe(true);
  });

  it('counts as one filter in "Match n of m", and n below all sends one count group', async () => {
    const draft = await draftFor('rare-ring-iron.txt');
    // Chaos damage, Total Elemental Resistance and the damage group.
    expect(matchUnits(draft.stats, draft.groups)).toBe(3);
    draft.statCount = clampStatCount(2, draft.stats, draft.groups);
    const stats = buildSearchQuery(draft).query.stats!;
    // Live on 2026-12-13 this found 2 Iron Rings where "all of 3" found none.
    expect(stats).toHaveLength(1);
    expect(stats[0]!.type).toBe('count');
    expect(stats[0]!.value).toEqual({ min: 2 });
    expect(stats[0]!.filters).toHaveLength(6);
    // Typing 3 (or more) is "all" again: and group plus the damage group.
    expect(clampStatCount(3, draft.stats, draft.groups)).toBeUndefined();
  });

  it('a damage Min of 2 counts as two in "Match n of m"', async () => {
    const draft = await draftFor('rare-ring-iron.txt');
    draft.groups![0]!.count = 2;
    expect(matchUnits(draft.stats, draft.groups)).toBe(4);
    const count = buildSearchQuery(draft).query.stats!.find((s) => s.type === 'count')!;
    expect(count.value).toEqual({ min: 2 });
  });

  it('sends no count group when switched off', async () => {
    const draft = await draftFor('rare-ring-iron.txt');
    draft.groups!.forEach((g) => (g.enabled = false));
    expect(buildSearchQuery(draft).query.stats?.some((s) => s.type === 'count')).toBe(false);
  });

  it('is offered but off when auto-select is off, leaving the damage lines on', async () => {
    const draft = await draftFor('rare-ring-iron.txt', false);
    expect(draft.groups?.[0]?.enabled).toBe(false);
    expect(draft.stats.find((s) => s.label === 'Adds 20 to 28 Cold damage to Attacks')?.enabled).toBe(true);
  });
});
