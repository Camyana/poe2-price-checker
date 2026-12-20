import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { comparedRarity, ownRarity, startingRarity } from '../src/core/pricing/rarity';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const ctx = {
  league: 'Mock',
  config: DEFAULT_CONFIG,
  data: { stats: async () => live, baseTypes: async () => ({ resolve: (b: string) => b }) },
} as unknown as PricingContext;
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx);
const rarityOf = async (text: string) => buildSearchQuery(await draftOf(text)).query.filters?.type_filters?.filters?.rarity;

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

const MAGIC_RING = `Item Class: Rings
Rarity: Magic
Gold Ring of the Kiln
--------
Requires: Level 30
--------
Item Level: 79
--------
+8% increased Rarity of Items found (implicit)
--------
+33% to Fire Resistance
`;

describe('the rarity a check searches', () => {
  it('starts a rare on any rarity but unique, with its line off', async () => {
    const d = await draftOf(RING);
    expect(d.rarity).toBe('nonunique');
    expect(ownRarity(d)).toBe('rare');
    expect(await rarityOf(RING)).toEqual({ option: 'nonunique' });
  });

  it('starts normal and magic items on their own rarity, with the line on', async () => {
    const magic = await draftOf(MAGIC_RING);
    expect(magic.rarity).toBe('magic');
    expect(ownRarity(magic)).toBe('magic');
    expect(await rarityOf(MAGIC_RING)).toEqual({ option: 'magic' });
    const base = await draftOf(fixture('items/normal-talisman-exceptional.txt'));
    expect(base.rarity).toBe('normal');
    expect(ownRarity(base)).toBe('normal');
  });

  it('switching the line off searches any rarity but unique, on only the item\'s own', async () => {
    const d = await draftOf(RING);
    d.rarity = ownRarity(d);
    expect(buildSearchQuery(d).query.filters?.type_filters?.filters).toMatchObject({ rarity: { option: 'rare' } });
    const magic = await draftOf(MAGIC_RING);
    magic.rarity = 'nonunique';
    expect(buildSearchQuery(magic).query.filters?.type_filters?.filters).toMatchObject({ rarity: { option: 'nonunique' } });
  });

  it('gives a unique, or an item with no rarity filter, no switch', async () => {
    const unique = await draftOf(fixture('items/unique-body-advanced.txt'));
    expect(unique.rarity).toBe('unique');
    expect(ownRarity(unique)).toBeUndefined();
    expect(ownRarity({})).toBeUndefined();
    expect(startingRarity('Gem')).toBeUndefined();
    expect(startingRarity('Currency')).toBeUndefined();
  });

  it("compares with the item's own rarity on any non-unique, else the one searched", () => {
    expect(comparedRarity({ rarity: 'nonunique', itemRarity: 'Rare' })).toBe('rare');
    expect(comparedRarity({ rarity: 'nonunique', itemRarity: 'Magic' })).toBe('magic');
    expect(comparedRarity({ rarity: 'nonunique', itemRarity: 'Normal' })).toBe('nonunique');
    expect(comparedRarity({ rarity: 'normal', itemRarity: 'Normal' })).toBe('normal');
    expect(comparedRarity({ rarity: 'unique', itemRarity: 'Unique' })).toBe('unique');
    expect(comparedRarity({})).toBeUndefined();
  });
});
