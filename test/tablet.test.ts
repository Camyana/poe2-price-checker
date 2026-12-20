import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture } from './helpers';

// The two 1.0 trade stats on a real tablet (live /api/trade2/data/stats, Dec 13).
const index = new StatIndex([
  {
    id: 'explicit',
    label: 'Explicit',
    entries: [
      { id: 'explicit.stat_1083387327', text: '#% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map', type: 'explicit' },
      { id: 'explicit.stat_57434274', text: '#% increased Experience gain in Map', type: 'explicit' },
    ],
  },
] as TradeStatGroup[]);

const LOGBOOK = '21% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map';

async function draftFor(text: string) {
  const ctx = {
    league: 'Mock',
    config: DEFAULT_CONFIG,
    data: { stats: async () => index, baseTypes: async () => ({ resolve: () => 'Expedition Tablet' }) },
  } as unknown as PricingContext;
  return new SearchProvider().createDraft(parseItem(text), ctx);
}

describe('Expedition tablet (2026-12-13)', () => {
  it('starts the logbook mod on and experience off', async () => {
    const draft = await draftFor(fixture('items/magic-tablet-expedition.txt'));
    expect(draft.type).toBe('Expedition Tablet');
    expect(draft.stats.map((s) => [s.label, s.enabled])).toEqual([
      [LOGBOOK, true],
      ['15% increased Experience gain in Map', false],
      ['Uses Remaining', true],
    ]);
    // Its 10 uses left, searched as the site's "# uses remaining" pseudo.
    expect(draft.stats[2]).toMatchObject({ id: 'pseudo.pseudo_number_of_uses_remaining', itemValue: 10, min: 10 });
    // 95% of the tablet's 21 is 19.95, so 20 (pricing.statMinPercent 95).
    expect(draft.stats[0]!.min).toBe(20);
    // The implicit and the reminder text aren't mods worth listing.
    expect(draft.unsearchable).toBeUndefined();
  });

  // The game draws a logbook icon inside this line; however it comes through
  // in the copied text, the line must still match.
  it.each([
    ['an object character', LOGBOOK.replace('of ', 'of ￼ ')],
    ['a private-use glyph', LOGBOOK.replace('of ', 'of ')],
    ['keyword markup', '21% increased Quantity of [Logbook|Expedition Logbooks] dropped by [Runic] Monsters in Map'],
    ['an image tag', LOGBOOK.replace('of ', 'of <img:Logbook> ')],
    ['a line break', LOGBOOK.replace('of ', 'of\n')],
  ])('matches the logbook line with %s', async (_what, line) => {
    const text = fixture('items/magic-tablet-expedition.txt').replace(LOGBOOK, line);
    const draft = await draftFor(text);
    expect(draft.stats.find((s) => s.id === 'explicit.stat_1083387327')).toMatchObject({ enabled: true, itemValue: 21, label: LOGBOOK });
    expect(draft.unsearchable).toBeUndefined();
  });

  it('lists a mod line the trade site has no filter for', async () => {
    const text = fixture('items/magic-tablet-expedition.txt').replace(LOGBOOK, '21% increased Glorp in Map');
    const draft = await draftFor(text);
    expect(draft.unsearchable).toEqual(['21% increased Glorp in Map']);
  });
});
