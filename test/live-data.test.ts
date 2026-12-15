import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { defaultStatCount, statDrafts } from '../src/core/pricing/search-provider';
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
