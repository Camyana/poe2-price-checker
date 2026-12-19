import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { comparedRarity, rarityChoices } from '../src/core/pricing/rarity';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => live } } as unknown as PricingContext;
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx);

const RING = `Item Class: Rings
Rarity: Rare
Grim Loop
Gold Ring
--------
Requires: Level 30
--------
Item Level: 79
--------
+8% increased Rarity of Items found (implicit)
--------
+33% to Fire Resistance
+21% to Cold Resistance
`;

describe('picking the rarity to search', () => {
  it('offers Any, Normal, Magic and Rare for a non-unique, starting on Any', async () => {
    const d = await draftOf(RING);
    expect(d.rarity).toBe('nonunique');
    expect(rarityChoices(d).map((c) => c.id)).toEqual(['nonunique', 'normal', 'magic', 'rare']);
    expect(rarityChoices(d).map((c) => c.label)).toEqual(['Any', 'Normal', 'Magic', 'Rare']);
  });

  it('searches only the rarity picked', async () => {
    const d = await draftOf(RING);
    d.rarity = 'rare';
    expect(buildSearchQuery(d).query.filters?.type_filters?.filters).toMatchObject({ rarity: { option: 'rare' } });
  });

  it('offers no choice for a unique, or an item with no rarity filter', async () => {
    const unique = await draftOf(fixture('items/unique-body-advanced.txt'));
    expect(unique.rarity).toBe('unique');
    expect(rarityChoices(unique)).toEqual([]);
    expect(rarityChoices({})).toEqual([]);
  });

  it("compares with the item's own rarity on Any, else the one picked", () => {
    expect(comparedRarity({ rarity: 'nonunique', itemRarity: 'Rare' })).toBe('rare');
    expect(comparedRarity({ rarity: 'nonunique', itemRarity: 'Magic' })).toBe('magic');
    expect(comparedRarity({ rarity: 'nonunique', itemRarity: 'Normal' })).toBe('nonunique');
    expect(comparedRarity({ rarity: 'normal', itemRarity: 'Rare' })).toBe('normal');
    expect(comparedRarity({ rarity: 'unique', itemRarity: 'Unique' })).toBe('unique');
    expect(comparedRarity({})).toBeUndefined();
  });
});
