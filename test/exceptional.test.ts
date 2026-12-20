import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import { fixture } from './helpers';

// 1.0's Exceptional items: normal items with quality over the maximum or an
// extra augment socket. The game names them "Exceptional <base>"; the trade
// site lists them under the plain base (typeLine "Exceptional Spiny
// Talisman", baseType "Spiny Talisman", checked live 2026-12-17).
const TALISMAN = fixture('items/normal-talisman-exceptional.txt');
const withQuality = (text: string, quality: number) =>
  text.replace('Talisman\nPhysical', `Talisman\nQuality: +${quality}% (augmented)\nPhysical`);

async function draftFor(text: string) {
  const ctx = {
    league: 'Mock',
    config: DEFAULT_CONFIG,
    data: { stats: async () => new StatIndex([]), baseTypes: async () => ({ resolve: () => undefined }) },
  } as unknown as PricingContext;
  return new SearchProvider().createDraft(parseItem(text), ctx);
}

describe('Exceptional items (2026-12-17)', () => {
  it('parses the plain base out of the name', () => {
    const item = parseItem(TALISMAN);
    expect(item.rarity).toBe('Normal');
    expect(item.baseType).toBe('Spiny Talisman');
    expect(item.exceptional).toBe(true);
    expect(item.sockets).toBe(3);
  });

  it('still takes "Superior" off a normal item', () => {
    const item = parseItem(withQuality(TALISMAN, 15).replace('Exceptional ', 'Superior '));
    expect(item.baseType).toBe('Spiny Talisman');
    expect(item.exceptional).toBeUndefined();
  });

  it('searches the plain base with the same number of sockets', async () => {
    const draft = await draftFor(TALISMAN);
    expect(draft.type).toBe('Spiny Talisman');
    expect(draft.misc.sockets).toEqual({ enabled: true, value: { min: 3 } });
    expect(draft.misc.quality).toBeUndefined();
    const query = buildSearchQuery(draft).query;
    expect(query.type).toBe('Spiny Talisman');
    expect(query.filters?.equipment_filters).toEqual({ filters: { total_augment_sockets: { min: 3 } } });
  });

  it('compares quality over 20% when that is what makes it exceptional', async () => {
    const draft = await draftFor(withQuality(TALISMAN.replace('Sockets: S S S \n--------\n', 'Sockets: S S \n--------\n'), 23));
    expect(draft.misc.quality).toEqual({ enabled: true, value: { min: 23 } });
    expect(draft.misc.sockets).toEqual({ enabled: false, value: { min: 2 } });
    const filters = buildSearchQuery(draft).query.filters;
    expect(filters?.type_filters?.filters).toMatchObject({ quality: { min: 23 } });
    expect(filters?.equipment_filters).toBeUndefined();
  });

  it('leaves plain and Superior bases without a quality filter, their sockets off', async () => {
    // A talisman takes two sockets; past that, only an Exceptional or corrupted one has more.
    const twoSockets = TALISMAN.replace('Sockets: S S S \n', 'Sockets: S S \n');
    for (const text of [twoSockets.replace('Exceptional ', ''), withQuality(twoSockets, 15).replace('Exceptional ', 'Superior ')]) {
      const draft = await draftFor(text);
      expect(draft.type).toBe('Spiny Talisman');
      expect(draft.misc.sockets).toEqual({ enabled: false, value: { min: 2 } });
      expect(draft.misc.quality).toBeUndefined();
    }
  });
});
