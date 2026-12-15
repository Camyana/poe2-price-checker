import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider, defaultStatCount, statDrafts } from '../src/core/pricing/search-provider';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

// live-stats.json is a snapshot of /api/trade2/data/stats (Dec 2026).
const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

describe('against the live trade stat list', () => {
  const item = parseItem(fixture('items/rare-gloves.txt'));
  const drafts = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true });
  const on = drafts.filter((d) => d.enabled).map((d) => d.id);

  it('matches every mod line', () => {
    expect(drafts.filter((d) => d.source !== 'pseudo')).toHaveLength(item.mods.length);
  });

  it('uses one Total Resistance when the item has elemental and chaos resistance', () => {
    expect(on).toContain('pseudo.pseudo_total_resistance');
    expect(on).not.toContain('pseudo.pseudo_total_elemental_resistance');
    expect(on).not.toContain('pseudo.pseudo_total_chaos_resistance');
    expect(drafts.find((d) => d.id === 'pseudo.pseudo_total_resistance')?.itemValue).toBe(57);
  });

  it('prefers total life over the life line', () => {
    expect(on).toContain('pseudo.pseudo_total_life');
    expect(on).not.toContain('explicit.stat_3299347043');
  });

  it('lets one filter be missing when 4 or more are on', () => {
    expect(on).toHaveLength(5);
    const statCount = defaultStatCount(drafts, 1);
    expect(statCount).toBe(4);
    const q = buildSearchQuery({
      kind: 'search',
      provider: 'trade-search',
      league: 'Standard',
      status: 'online',
      type: item.baseType,
      stats: drafts,
      statCount,
      misc: {},
    });
    expect(q.query.stats?.[0]).toMatchObject({ type: 'count', value: { min: 4 } });
  });
});

describe('defaultStatCount', () => {
  const s = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, label: '', source: 'explicit', enabled: true }));
  it('requires all filters below 4', () => expect(defaultStatCount(s(3), 1)).toBeUndefined());
  it('allows missing ones from 4 up', () => expect(defaultStatCount(s(6), 2)).toBe(4));
  it('can be turned off', () => expect(defaultStatCount(s(6), 0)).toBeUndefined());
});

describe('advanced copy of a rare crossbow (real item text)', () => {
  const item = parseItem(fixture('items/rare-crossbow-advanced.txt'));
  const drafts = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true });
  const find = (label: string) => drafts.find((d) => d.label === label);

  it('reads the implicit from its header line', () => {
    expect(item.mods.find((m) => m.text.startsWith('Grenade'))?.source).toBe('implicit');
    expect(find('Grenade Skills Fire an additional Projectile')?.id).toBe('implicit.stat_1980802737');
  });

  it('matches rune mods (the trade site files them under "augment")', () => {
    expect(find('Gain 30 Mana per enemy killed')).toMatchObject({ id: 'rune.stat_1368271171', source: 'rune', enabled: false });
    expect(find('Recover 5% of maximum Life on Kill')).toMatchObject({ id: 'rune.stat_2023107756', enabled: false });
  });

  it('keeps explicit mods explicit', () => {
    expect(find('Adds 14 to 32 Physical Damage')).toMatchObject({ source: 'explicit', enabled: true });
    expect(find('Gain 3 Mana per enemy killed')?.id).toBe('explicit.stat_1368271171');
  });
});

describe("Prospero's Coin, advanced copy (real item text, 2026-12-15)", () => {
  async function coinDraft(text = fixture('items/magic-coin-advanced.txt')) {
    const ctx = {
      league: 'Mock',
      config: DEFAULT_CONFIG,
      data: { stats: async () => live, baseTypes: async () => ({ resolve: () => "Prospero's Coin" }) },
    } as unknown as PricingContext;
    return new SearchProvider().createDraft(parseItem(text), ctx);
  }

  it('searches both affixes, the numberless Ruin suffix too', async () => {
    const draft = await coinDraft();
    expect(draft.type).toBe("Prospero's Coin");
    expect(draft.stats.map((s) => [s.id, s.label, s.enabled])).toEqual([
      ['explicit.stat_280731498', '8% increased Area of Effect', true],
      ['explicit.stat_3675300253', 'Strikes deal Splash Damage', true],
    ]);
    expect(draft.unsearchable).toBeUndefined();
    const q = buildSearchQuery(draft);
    expect(q.query.stats?.[0]?.filters.map((f) => f.id)).toEqual(['explicit.stat_280731498', 'explicit.stat_3675300253']);
  });

  it('compares a corrupted item with corrupted ones', async () => {
    const draft = await coinDraft();
    expect(draft.misc.corrupted).toEqual({ enabled: true, value: true });
    expect(buildSearchQuery(draft).query.filters?.misc_filters?.filters).toMatchObject({ corrupted: { option: 'true' } });
  });

  it('lists a labelled line without a number when the site has no filter for it', async () => {
    const text = fixture('items/magic-coin-advanced.txt').replace('Strikes deal Splash Damage', 'Strikes deal Glorp Damage');
    const draft = await coinDraft(text);
    expect(draft.unsearchable).toEqual(['Strikes deal Glorp Damage']);
  });
});

describe('unique lines tagged "Unscalable Value" (Goregirdle, real item text)', () => {
  const item = parseItem(fixture('items/unique-belt-advanced.txt'));
  const unmatched: string[] = [];
  const drafts = statDrafts(item, live, { minPercent: 90, enableByDefault: false, preferPseudo: false, unmatched });

  it('matches them to their trade stats', () => {
    expect(drafts.find((d) => d.label === 'Defend with 200% of Armour')?.id).toBe('explicit.stat_3387008487');
    expect(drafts.find((d) => d.label === 'Maximum Physical Damage Reduction is 50%')?.id).toBe('explicit.stat_3960211755');
  });

  it('leaves the flavour text out of the unsearchable lines', () => {
    expect(unmatched).toEqual([]);
  });
});

describe('advanced copy of a rare jewel (real item text)', () => {
  const item = parseItem(fixture('items/rare-jewel-advanced.txt'));
  const drafts = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true });

  // The suffix is named "of Enchanting": it once searched the enchant stat and found nothing.
  it('searches cast speed as an explicit mod', () => {
    expect(drafts.find((d) => d.label === '3% increased Cast Speed')).toMatchObject({
      id: 'explicit.stat_2891184298',
      source: 'explicit',
    });
    expect(drafts.some((d) => d.id.startsWith('enchant.'))).toBe(false);
  });
});
