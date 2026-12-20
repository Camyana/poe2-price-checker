import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { listedItem, markMatches } from '../src/core/pricing/listed-item';
import { compareWithYours } from '../src/core/pricing/compare';
import { anyCopyDraft, weighableLines, weighKey } from '../src/core/pricing/stat-weights';
import {
  isWaystone,
  MODIFIER_COUNT_STAT,
  modifierCount,
  WAYSTONE_CATEGORY,
  waystoneTier,
} from '../src/core/pricing/waystone';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
// No baseTypes: a magic waystone must not need the trade site's item list.
const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => live } } as unknown as PricingContext;
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx);
const prop = (d: SearchDraft, id: string) => d.properties?.find((p) => p.id === id);

// The player's real advanced copy (Ctrl+Alt+C), Dec 19 2026: a corrupted T15
// with 4 prefixes and 3 suffixes, "Destructive" being one mod of two lines.
const DESTINY_FRONTIER = fixture('items/waystone-advanced.txt');

describe('waystone price check', () => {
  it('reads the tier from the base when the copy has no tier line (1.0)', () => {
    const item = parseItem(DESTINY_FRONTIER);
    expect(isWaystone(item)).toBe(true);
    expect(item.waystoneTier).toBeUndefined();
    expect(waystoneTier(item)).toBe(15);
    expect(item.properties['Pack Size']).toBe('+26%');
    expect(item.properties['Item Rarity']).toBe('+27%');
    expect(modifierCount(item)).toBe(7);
    // Older copies have a tier line.
    expect(waystoneTier(parseItem(fixture('items/waystone.txt')))).toBe(15);
    expect(waystoneTier({ baseType: 'Waystone (Tier 3) of the Prism' })).toBe(3);
  });

  it('searches its tier and totals, not its mods', async () => {
    const d = await draftOf(DESTINY_FRONTIER);
    expect(d.type).toBeUndefined();
    expect(d.category).toBe(WAYSTONE_CATEGORY);
    expect(d.misc.waystoneTier).toEqual({ enabled: true, value: { min: 15, max: 15 } });
    expect(d.misc.corrupted).toEqual({ enabled: true, value: true });
    expect(d.misc.itemLevel?.enabled).toBe(false);
    // Mins 5% under its own totals; revives start off.
    const shown = (d.properties ?? []).map((p) => [p.label, p.itemValue, p.min, p.enabled]);
    expect(shown).toEqual([
      ['Revives Available', 0, 0, false],
      ['Item Rarity', 27, 25, true],
      ['Pack Size', 26, 24, true],
      ['Monster Rarity', 25, 23, true],
      ['Monster Effectiveness', 16, 15, true],
      ['Waystone Drop Chance', 120, 114, true],
    ]);
    // Every mod line is still there to switch on, but none starts on.
    expect(d.stats.length).toBeGreaterThanOrEqual(7);
    expect(d.stats.filter((s) => s.enabled)).toEqual([]);
    expect(d.statCount).toBeUndefined();
    expect(d.misc.modifiers).toEqual({ enabled: false, value: { min: 7 }, itemValue: 7 });

    const q = buildSearchQuery(d).query;
    expect(q.type).toBeUndefined();
    expect(q.stats).toBeUndefined();
    expect(q.filters?.type_filters?.filters).toMatchObject({ category: { option: 'map.waystone' } });
    expect(q.filters?.map_filters?.filters).toEqual({
      map_tier: { min: 15, max: 15 },
      map_iir: { min: 25 },
      map_packsize: { min: 24 },
      map_rare_monsters: { min: 23 },
      map_magic_monsters: { min: 15 },
      map_bonus: { min: 114 },
    });
    expect(q.filters?.equipment_filters).toBeUndefined();
    expect(q.filters?.misc_filters?.filters).toEqual({ corrupted: { option: 'true' } });
  });

  it('asks for a number of mods in a group of its own', async () => {
    const d = await draftOf(DESTINY_FRONTIER);
    d.misc.modifiers!.enabled = true;
    d.misc.modifiers!.value = { min: 7, max: 8 };
    const first = d.stats[0]!;
    const second = d.stats[1]!;
    first.enabled = true;
    second.enabled = true;
    d.statCount = 1;
    const stats = buildSearchQuery(d).query.stats;
    expect(stats).toEqual([
      { type: 'count', filters: expect.any(Array), value: { min: 1 } },
      { type: 'and', filters: [{ id: MODIFIER_COUNT_STAT, value: { min: 7, max: 8 } }] },
    ]);
    expect(stats?.[0]?.filters.map((f) => f.id)).toEqual([first.id, second.id]);
  });

  it('takes in other tiers when Max is cleared', async () => {
    const d = await draftOf(DESTINY_FRONTIER);
    d.misc.waystoneTier!.value = { min: 15 };
    expect(buildSearchQuery(d).query.filters?.map_filters?.filters).toMatchObject({ map_tier: { min: 15 } });
  });

  it('prices a magic waystone without the item list', async () => {
    const d = await draftOf(
      [
        'Item Class: Waystones',
        'Rarity: Magic',
        'Penetrating Waystone (Tier 12) of the Prism',
        '--------',
        'Monster Level: 76',
        'Revives Available: 3 (augmented)',
        'Item Rarity: +8% (augmented)',
        'Pack Size: +4% (augmented)',
        '--------',
        'Item Level: 77',
        '--------',
        '+31% Monster Elemental Resistances',
        '19% increased Monster Damage',
      ].join('\n'),
    );
    expect(d.type).toBeUndefined();
    expect(d.misc.waystoneTier?.value).toEqual({ min: 12, max: 12 });
    // A clean waystone is compared with clean ones.
    expect(d.misc.corrupted).toEqual({ enabled: true, value: false });
    expect(prop(d, 'map_revives')).toMatchObject({ itemValue: 3, enabled: false });
    expect(prop(d, 'map_packsize')).toMatchObject({ itemValue: 4, min: 3, enabled: true });
    // A plain copy says nothing of which lines make one mod: no count rather than a wrong one.
    expect(d.misc.modifiers).toBeUndefined();
  });

  it('leaves a unique waystone to the unique search', async () => {
    const item = parseItem(['Item Class: Waystones', 'Rarity: Unique', 'Untainted Paradise', 'Waystone (Tier 15)', '--------', 'Item Level: 80'].join('\n'));
    expect(isWaystone(item)).toBe(false);
    const d = await draftOf(item.raw);
    expect(d.type).toBe('Waystone (Tier 15)');
    expect(d.category).toBeUndefined();
  });

  it('weighs its totals only', async () => {
    const d = await draftOf(DESTINY_FRONTIER);
    expect(weighableLines(d).map((l) => l.label)).toEqual([
      'Item Rarity',
      'Pack Size',
      'Monster Rarity',
      'Monster Effectiveness',
      'Waystone Drop Chance',
    ]);
    d.misc.modifiers!.enabled = true;
    const any = anyCopyDraft(d);
    expect(any.misc.modifiers?.enabled).toBe(false);
    expect(any.properties?.every((p) => !p.enabled)).toBe(true);
    expect(any.misc.waystoneTier?.enabled).toBe(true);
    expect(any.rarity).toBe('rare');
    // Another tier is another waystone.
    const t16 = structuredClone(d);
    t16.misc.waystoneTier!.value = { min: 16, max: 16 };
    expect(weighKey(t16)).not.toBe(weighKey(d));
  });

  it('marks and compares the totals of listed waystones', async () => {
    const d = await draftOf(DESTINY_FRONTIER);
    // Real listings, Dec 19 2026: a search with Destiny Frontier's five mins.
    const [first] = fixtureJson<unknown[]>('listings/waystone.json');
    const item = compareWithYours(markMatches(listedItem(first)!, d), d);
    const line = (label: string) => item.properties.find((p) => p.label === label);
    expect(line('Pack Size')).toMatchObject({ matched: true, vs: { dir: 'down', yours: '26' } });
    expect(line('Item Rarity')).toMatchObject({ matched: true, vs: { dir: 'down' } });
    expect(line('Monster Rarity')).toMatchObject({ matched: true, vs: { dir: 'down' } });
    expect(line('Monster Effectiveness')).toMatchObject({ matched: true, vs: { dir: 'same' } });
    expect(line('Waystone Drop Chance')).toMatchObject({ matched: true, vs: { dir: 'down' } });
    expect(line('Revives Available')?.matched).toBeUndefined();
    expect(line('Monster Level')?.matched).toBeUndefined();
    expect(item.flags.find((f) => f.text === 'Corrupted')?.matched).toBe(true);
  });
});
