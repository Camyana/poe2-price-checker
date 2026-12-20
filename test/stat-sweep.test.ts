import { describe, expect, it } from 'vitest';
import { parseItem, parseModLine } from '../src/core/item/parser';
import type { ItemMod, ModSource } from '../src/core/item/types';
import { compareWithYours } from '../src/core/pricing/compare';
import type { ListedItem } from '../src/core/pricing/listed-item';
import { markMatches } from '../src/core/pricing/listed-item';
import { isLocalLine } from '../src/core/pricing/local-stats';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { statDrafts } from '../src/core/pricing/search-provider';
import type { SearchDraft, StatFilterDraft } from '../src/core/pricing/types';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

// The 1.0 stat list (/api/trade2/data/stats, 2026-12-19). The expected ids
// below are the trade ids Path of Building's PoE2 mod tables record for each
// mod (ModItem, ModItemExclusive, ModJewel, ModVeiled, ModRunes), which a
// sweep of every mod line against this list checked on 2026-12-19.
const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

const line = (text: string, source: ModSource = 'explicit'): ItemMod => ({ ...parseModLine(text), source });
const ids = (m: { id: string; alternatives?: string[] } | undefined) => (m ? [m.id, ...(m.alternatives ?? [])] : []);

const drafts = (itemClass: string, lines: string[], source: ModSource = 'explicit') =>
  statDrafts(
    {
      raw: '',
      itemClass,
      rarity: 'Rare',
      baseType: 'Test',
      requirements: {},
      properties: {},
      identified: true,
      corrupted: false,
      mirrored: false,
      mods: lines.map((t) => line(t, source)),
    },
    live,
    { minPercent: 100, enableByDefault: true, preferPseudo: false },
  ).filter((d) => d.source !== 'pseudo');

describe('stats the site words alike under several ids', () => {
  // Cam's copy (2026-12-19) found 0 listings: "more Spell Fire Damage" was
  // searched as the wand's stat. Asking for either id found 487.
  it("searches The Searing Touch's spell fire damage as any of its ids", () => {
    const item = parseItem(fixture('items/unique-staff-searing-touch.txt'));
    const stats = statDrafts(item, live, { minPercent: 95, enableByDefault: false, preferPseudo: true });
    const fire = stats.find((s) => s.label === '59% more Spell Fire Damage')!;
    expect([fire.id, ...(fire.anyOf ?? [])].sort()).toEqual(['explicit.stat_1727490735', 'explicit.stat_2819922232']);

    const draft: SearchDraft = {
      kind: 'search',
      provider: 'trade-search',
      league: 'Mock',
      status: 'securable',
      name: 'The Searing Touch',
      type: 'Pyrophyte Staff',
      stats: stats.map((s) => ({ ...s, enabled: s === fire || s.label === '17% increased Cast Speed' })),
      misc: {},
    };
    expect(buildSearchQuery(draft).query.stats).toEqual([
      { type: 'and', filters: [{ id: 'explicit.stat_2891184298', value: { min: 17 } }] },
      {
        type: 'count',
        value: { min: 1 },
        filters: [
          { id: fire.id, value: { min: 57 } },
          { id: fire.anyOf![0], value: { min: 57 } },
        ],
      },
    ]);
  });

  it('reads the two-line ignite spread as one stat with no number to filter on', () => {
    const item = parseItem(fixture('items/unique-staff-searing-touch.txt'));
    const stats = statDrafts(item, live, { minPercent: 95, enableByDefault: false, preferPseudo: true });
    const spread = stats.find((s) => s.label.startsWith('Ignites you inflict spread'))!;
    expect(spread).toMatchObject({ id: 'explicit.stat_3314057862', label: 'Ignites you inflict spread to other Enemies that stay within 1.5 metres for 0.5 seconds' });
    // The site writes 1.5 and 0.5 out: they aren't a value to search on.
    expect(spread.itemValue).toBeUndefined();
    expect(spread.min).toBeUndefined();
  });

  it.each([
    // [kind, line, every id of the site's that a copy can carry]
    ['explicit', '23% more Spell Damage', ['explicit.stat_586295982', 'explicit.stat_3217704906', 'explicit.stat_2886964002']],
    ['explicit', '+49 to maximum Runic Ward', ['explicit.stat_774059442', 'explicit.stat_3336230913']],
    ['explicit', '+10 to all Attributes', ['explicit.stat_1379411836', 'explicit.stat_2897413282']],
    ['explicit', '15% increased Spirit', ['explicit.stat_3984865854', 'explicit.stat_1416406066']],
    ['explicit', '5% increased Experience gain', ['explicit.stat_57434274', 'explicit.stat_3666934677']],
    ['explicit', 'Enemies in your Presence are Blinded', ['explicit.stat_2080373320', 'explicit.stat_1464727508']],
    ['rune', '+50 to Spirit', ['rune.stat_3981240776', 'rune.stat_2704225257']],
    ['desecrated', '37% more Spell Damage', ['desecrated.stat_586295982', 'desecrated.stat_3217704906', 'desecrated.stat_2886964002']],
  ] as [ModSource, string, string[]][])('%s "%s"', (source, text, want) => {
    expect(ids(live.match(line(text, source))).sort()).toEqual([...want].sort());
  });

  it('keeps the local and global crit chance apart rather than asking for either', () => {
    expect(ids(live.match(line('40% increased Critical Hit Chance'), { local: true }))).toEqual(['explicit.stat_2375316951']);
    expect(ids(live.match(line('40% increased Critical Hit Chance')))).toEqual(['explicit.stat_587431675']);
  });

  it("finds a tagged stat by the game's untagged words, beside the plain one", () => {
    // Jewels and desecrated jewellery roll the "(Jewel)" one.
    expect(ids(live.match(line('Recover 2% of maximum Mana on Kill'))).sort()).toEqual(['explicit.stat_1030153674', 'explicit.stat_1604736568']);
    expect(live.match(line('+2 Charm Slot'))).toMatchObject({ id: 'explicit.stat_554899692', value: 2 });
    expect(ids(live.match(line('250% increased Duration'))).sort()).toEqual(['explicit.stat_1256719186', 'explicit.stat_2541588185']);
  });

  it('picks the stat whose written-out number is the item\'s, and takes only the # as its value', () => {
    expect(live.match(line('1% increased Attack Speed per 20 Dexterity'))).toMatchObject({ id: 'explicit.stat_720908147', value: 1 });
    expect(live.match(line('1% increased Attack Speed per 10 Dexterity'))).toMatchObject({ id: 'explicit.stat_889691035', value: 1 });
    expect(live.match(line('1% increased Attack Speed per 10 Dexterity'))?.alternatives).toBeUndefined();
  });
});

describe('stats the site words over several lines', () => {
  it('reads a stat whose first line alone is another stat as one', () => {
    const [rarity, ...rest] = drafts('Rings', [
      '70% increased Rarity of Items found',
      'Your other Modifiers to Rarity of Items found do not apply',
    ]);
    expect(rest).toHaveLength(0);
    expect([rarity!.id, ...(rarity!.anyOf ?? [])].sort()).toEqual(['explicit.stat_1602191394', 'explicit.stat_2261942307']);
    expect(rarity).toMatchObject({ itemValue: 70, label: '70% increased Rarity of Items found Your other Modifiers to Rarity of Items found do not apply' });
  });

  it('turns every line of a three-line stat round', () => {
    const [taken] = drafts('Body Armours', ['Alternating every 5 seconds:', 'Take 40% less Damage from Hits', 'Take 40% less Damage over time']);
    expect(taken).toMatchObject({ id: 'explicit.stat_258955603', itemValue: -40 });
  });

  it('leaves two separate stats apart', () => {
    expect(drafts('Rings', ['+80 to maximum Life', '+30% to Fire Resistance']).map((d) => d.id)).toEqual([
      'explicit.stat_3299347043',
      'explicit.stat_3372524247',
    ]);
  });
});

describe('lines the site words another way', () => {
  it.each([
    ['Leech Life 25% slower', 'explicit.stat_1570501432', -25],
    ['Lose 10 Life per enemy killed', 'explicit.stat_3695891184', -10],
    ['Lose 2% of maximum Life on Kill', 'explicit.stat_2023107756', -2],
    ['Lose 10% of your maximum Mana when you Block', 'explicit.stat_3041288981', -10],
    ['Require 4 fewer enemies to be Surrounded', 'explicit.stat_2267564181', -4],
    ['50% increased Spirit Reservation Efficiency', 'explicit.stat_53386210', 50],
    ['-12% to amount of Damage Prevented by Deflection', 'explicit.stat_3552135623', -12],
    ['Always Poison on Hit with this weapon', 'explicit.stat_3885634897', 100],
    ['Skill Mana Costs Converted to Life Costs', 'explicit.stat_2480498143', 100],
    ['Current Energy Shield also grants Elemental Damage reduction', 'explicit.stat_2342939473', 100],
  ] as [string, string, number][])('"%s"', (text, id, value) => {
    expect(live.match(line(text))).toMatchObject({ id, value });
  });

  it('turns an Idol of Thruldana\'s "slower" round', () => {
    expect(live.match(line('Poisons you inflict deal Damage 10% slower', 'rune'))).toMatchObject({ id: 'rune.stat_2907156609', value: -10 });
  });

  it('matches a stat the site only has as "(Local)" on any item', () => {
    expect(live.match(line('Culling Strike', 'implicit'))?.id).toBe('implicit.stat_1574531783');
  });
});

describe('local stats on 1.0 classes', () => {
  it('counts Targes as shields and Traps as weapons', () => {
    expect(isLocalLine('Targes', '+30 to Armour')).toBe(true);
    expect(isLocalLine('Targes', '15% increased Block chance')).toBe(true);
    expect(isLocalLine('Traps', '+126 to Accuracy Rating')).toBe(true);
    expect(drafts('Targes', ['+30 to Armour'], 'rune')[0]?.id).toBe('rune.stat_3484657501');
  });
});

describe('a filter with several ids', () => {
  const fire: StatFilterDraft = {
    id: 'explicit.stat_1727490735',
    anyOf: ['explicit.stat_2819922232'],
    label: '59% more Spell Fire Damage',
    source: 'explicit',
    enabled: true,
    itemValue: 59,
    min: 56,
  };
  const base: SearchDraft = { kind: 'search', provider: 'trade-search', league: 'Mock', status: 'securable', stats: [], misc: {} };

  it('joins "Match n of m" with every id, counted once', () => {
    const life: StatFilterDraft = { id: 'explicit.stat_3299347043', label: '+80 to maximum Life', source: 'explicit', enabled: true, min: 80 };
    const res: StatFilterDraft = { id: 'explicit.stat_3372524247', label: '+30% to Fire Resistance', source: 'explicit', enabled: true, min: 30 };
    const q = buildSearchQuery({ ...base, stats: [life, res, fire], statCount: 2 });
    expect(q.query.stats).toEqual([
      {
        type: 'count',
        value: { min: 2 },
        filters: [
          { id: life.id, value: { min: 80 } },
          { id: res.id, value: { min: 30 } },
          { id: fire.id, value: { min: 56 } },
          { id: 'explicit.stat_2819922232', value: { min: 56 } },
        ],
      },
    ]);
  });

  const listing = (): ListedItem => ({
    name: 'The Searing Touch',
    baseType: 'Pyrophyte Staff',
    rarity: 'Unique',
    identified: true,
    properties: [],
    mods: [{ text: '61% more Spell Fire Damage', kind: 'explicit', stat: 'explicit.stat_2819922232' }],
    flags: [],
  });

  it('marks a listed line carrying any of the ids as matched, and compares it', () => {
    const draft = { ...base, stats: [fire] };
    expect(markMatches(listing(), draft).mods[0]!.matched).toBe(true);
    expect(compareWithYours(listing(), draft).mods[0]!.vs?.dir).toBe('up');
  });
});
