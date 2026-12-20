import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { buildSearchQuery, mergeSameStat } from '../src/core/pricing/query-builder';
import { cheapestPerSeller, estimateValue } from '../src/core/pricing/estimate';
import { usefulItemLevel } from '../src/core/pricing/item-level';
import type { Listing, PricingContext, SearchDraft, StatFilterDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

/**
 * Edge cases found by comparing the price check with Exiled Exchange 2's
 * (Dec 19 2026). Item texts marked "EE2" are real copies from its test
 * suite (renderer/specs/Parser/items.ts, MIT); the others are fixtures of
 * ours with the line in question swapped in.
 */

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const ctx = {
  league: 'Mock',
  config: DEFAULT_CONFIG,
  data: {
    stats: async () => live,
    baseTypes: async () => ({ resolve: (name: string) => ['Sapphire Ring', 'Ruby Ring'].find((b) => name.includes(b)), uniquesFor: () => [] }),
  },
} as unknown as PricingContext;
// Line endings as the clipboard gives them, whatever the checkout did to the fixtures.
const itemText = (name: string) => fixture(`items/${name}`).replace(/\r\n/g, '\n');
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx);
const miscFilters = (draft: SearchDraft) => buildSearchQuery(draft).query.filters?.misc_filters?.filters;

const RING = itemText('rare-ring.txt');

// EE2's UnidentifiedTier.
const UNID_TIER = `Item Class: Rings
Rarity: Magic
Sapphire Ring
--------
Item Level: 54
--------
{ Implicit Modifier — Elemental, Cold, Resistance }
+23(20-30)% to Cold Resistance
--------
Unidentified (Tier 4)`;

const UNID_RARE_QUALITY = `Item Class: Wands
Rarity: Rare
Superior Volatile Wand
--------
Quality: +12% (augmented)
--------
Requires: 113 Intelligence
--------
Item Level: 86
--------
Grants Skill: Level 15 Volatile Dead
--------
Unidentified`;

const BARYA = `Item Class: Trial Coins
Rarity: Normal
Djinn Barya
--------
Area Level: 77
Number of Trials: 4
--------
Item Level: 79
--------
Can be used in the Relic Altar at the Trial of the Sekhemas to access the Trial.`;

describe('item text the parser used to trip on', () => {
  it('reads "Unidentified (Tier 4)" as unidentified, with its tier', () => {
    const item = parseItem(UNID_TIER);
    expect(item.identified).toBe(false);
    expect(item.unidentifiedTier).toBe(4);
    expect(item.mods.map((m) => m.text)).toEqual(['+23% to Cold Resistance']);
  });

  it('takes "Superior" off an unidentified rare or unique base, as on a normal one', () => {
    expect(parseItem(UNID_RARE_QUALITY).baseType).toBe('Volatile Wand');
    const unique = UNID_RARE_QUALITY.replace('Rarity: Rare', 'Rarity: Unique');
    expect(parseItem(unique).baseType).toBe('Volatile Wand');
    // An identified rare's base never has it: its name line is the rare name.
    expect(parseItem(RING).baseType).toBe('Sapphire Ring');
  });

  it('reads Twice Corrupted and Unmodifiable', () => {
    const twice = parseItem(`${RING}\n--------\nTwice Corrupted`);
    expect(twice).toMatchObject({ corrupted: true, twiceCorrupted: true });
    expect(twice.mods.map((m) => m.text)).not.toContain('Twice Corrupted');
    const fixed = parseItem(`${RING}\n--------\nUnmodifiable`);
    expect(fixed).toMatchObject({ corrupted: false, unmodifiable: true });
    expect(fixed.mods.map((m) => m.text)).not.toContain('Unmodifiable');
  });

  it("skips the line a character that can't use the item gets", () => {
    const text = RING.replace('Rarity: Rare\nGloom Loop\nSapphire Ring', 'Rarity: Rare\nYou cannot use this item. Its stats will be ignored\n--------\nGloom Loop\nSapphire Ring');
    const item = parseItem(text);
    expect(item).toMatchObject({ name: 'Gloom Loop', baseType: 'Sapphire Ring', itemLevel: 79 });
    expect(item.mods).toHaveLength(6);
  });

  it('reads an "(added rune)" line as a rune line', () => {
    const item = parseItem(RING.replace('+20% to Cold Resistance (implicit)', '+20% to Cold Resistance (implicit)\n+10% to Fire Resistance (added rune)'));
    expect(item.mods[1]).toMatchObject({ text: '+10% to Fire Resistance', source: 'rune' });
  });

  it('drops the zero-width spaces the game puts around icons', () => {
    const item = parseItem(RING.replace('+82 to maximum Life', '+82 to \u200bmaximum Life\u200b'));
    expect(item.mods[1]!.text).toBe('+82 to maximum Life');
  });

  it("reads a trial item's area level", () => {
    expect(parseItem(BARYA).areaLevel).toBe(77);
  });
});

describe('search filters for edge cases', () => {
  it('compares an unidentified tiered item with that tier and up', async () => {
    const draft = await draftOf(UNID_TIER);
    expect(draft.misc.unidentifiedTier).toEqual({ enabled: true, value: { min: 4 } });
    expect(draft.misc.itemLevel).toMatchObject({ enabled: true, value: { min: 54 } });
    expect(draft.unsearchable).toBeUndefined();
    expect(miscFilters(draft)).toMatchObject({ unidentified_tier: { min: 4 } });
  });

  it('caps item level at the best mod level of the base: 81 for wands, 82 for rings', async () => {
    const draft = await draftOf(UNID_RARE_QUALITY);
    expect(draft.type).toBe('Volatile Wand');
    expect(draft.misc.itemLevel).toEqual({ enabled: true, value: { min: 81 } });
    expect(usefulItemLevel(parseItem(RING))).toBe(82);
    // Jewels and trial items: item level says nothing about them.
    expect(usefulItemLevel({ ...parseItem(RING), itemClass: 'Jewels' })).toBeUndefined();
  });

  it('leaves out corrupted, mirrored and sanctified copies of gear that can still be crafted on', async () => {
    const draft = await draftOf(RING);
    expect(miscFilters(draft)).toEqual({ corrupted: { option: 'false' }, mirrored: { option: 'false' }, sanctified: { option: 'false' } });
  });

  it('compares a corrupted item with corrupted copies, once or twice', async () => {
    const once = await draftOf(`${RING}\n--------\nCorrupted`);
    expect(miscFilters(once)).toEqual({ corrupted: { option: 'true' }, twice_corrupted: { option: 'false' } });
    const twice = await draftOf(`${RING}\n--------\nTwice Corrupted`);
    expect(miscFilters(twice)).toEqual({ corrupted: { option: 'true' }, twice_corrupted: { option: 'true' } });
  });

  it('compares a mirrored or sanctified item with its own kind, and an unmodifiable one with anything', async () => {
    expect(miscFilters(await draftOf(`${RING}\n--------\nMirrored`))).toEqual({ mirrored: { option: 'true' } });
    expect(miscFilters(await draftOf(`${RING}\n--------\nSanctified`))).toEqual({ sanctified: { option: 'true' } });
    const fixed = await draftOf(`${RING}\n--------\nUnmodifiable`);
    expect(miscFilters(fixed)).toBeUndefined();
    expect(fixed.stats.map((s) => s.label)).not.toContain('Open Prefixes');
  });

  it("searches a trial item by the area levels that award its points, not its item level", async () => {
    const barya = await draftOf(BARYA);
    expect(barya.misc.itemLevel).toBeUndefined();
    expect(barya.misc.areaLevel).toEqual({ enabled: true, value: { min: 75, max: 77 } });
    expect(miscFilters(barya)).toEqual({ area_level: { min: 75, max: 77 } });
    const ultimatum = await draftOf(BARYA.replace('Trial Coins', 'Inscribed Ultimatum').replace('Djinn Barya', 'Inscribed Ultimatum').replace('Area Level: 77', 'Area Level: 62'));
    expect(ultimatum.misc.areaLevel?.value).toEqual({ min: 60, max: 62 });
  });

  it("searches a skill gem's sockets from 3 up", async () => {
    const gem = itemText('gem.txt');
    const five = await draftOf(gem.replace(/--------\n/, '--------\nSockets: S S S S S\n--------\n'));
    expect(five.misc.gemSockets).toEqual({ enabled: true, value: { min: 5 } });
    expect(miscFilters(five)).toMatchObject({ gem_sockets: { min: 5 } });
    const two = await draftOf(gem.replace(/--------\n/, '--------\nSockets: S S\n--------\n'));
    expect(two.misc.gemSockets).toEqual({ enabled: false, value: { min: 2 } });
  });

  it("counts a rare's unrevealed mods (off) and turns item level on for them", async () => {
    const text = itemText('rare-ring-advanced.txt').replace(/(\{ Suffix Modifier)/, '{ Prefix Modifier "Veiled" }\nDesecrated Prefix\n$1');
    const draft = await draftOf(text);
    expect(draft.stats.find((s) => s.label === 'Unrevealed Modifiers')).toMatchObject({ enabled: false, min: 1, max: 1 });
    expect(draft.misc.itemLevel?.enabled).toBe(true);
    expect(draft.unsearchable).toBeUndefined();
  });

  it('offers open prefix and suffix filters, off', async () => {
    const draft = await draftOf(itemText('rare-ring-advanced.txt'));
    const open = draft.stats.filter((s) => s.id.startsWith('pseudo.pseudo_number_of_empty'));
    expect(open.map((s) => [s.label, s.enabled, s.min])).toEqual([
      ['Open Prefixes', false, 2],
      ['Open Suffixes', false, 2],
    ]);
  });

  it("searches a flask's quality past 20%", async () => {
    const flask = itemText('magic-flask.txt');
    const draft = await draftOf(flask.replace('Recovers', 'Quality: +28% (augmented)\nRecovers'));
    expect(draft.misc.quality).toEqual({ enabled: true, value: { min: 28 } });
  });
});

describe('the same stat on two affixes', () => {
  const line = (label: string, min: number): StatFilterDraft => ({ id: 'explicit.stat_1509134228', label, source: 'explicit', enabled: true, min });

  it('is searched as one filter whose min is the sum, as the site keeps one number', () => {
    const hybrid = line('170% increased Physical Damage', 162);
    const pure = line('79% increased Physical Damage', 76);
    const speed: StatFilterDraft = { id: 'explicit.stat_210067635', label: '15% increased Attack Speed', source: 'explicit', enabled: true, min: 15 };
    const { stats, merged } = mergeSameStat([hybrid, speed, pure]);
    expect(merged).toBe(1);
    expect(stats.map((s) => [s.id, s.min])).toEqual([
      ['explicit.stat_1509134228', 238],
      ['explicit.stat_210067635', 15],
    ]);
    // The draft's own filters are left as they are.
    expect(hybrid.min).toBe(162);
    const draft: SearchDraft = { kind: 'search', provider: 'trade-search', league: 'Mock', status: 'securable', stats: [hybrid, speed, pure], misc: {} };
    expect(buildSearchQuery(draft).query.stats).toEqual([
      { type: 'and', filters: [{ id: 'explicit.stat_1509134228', value: { min: 238 } }, { id: 'explicit.stat_210067635', value: { min: 15 } }] },
    ]);
    // "Match 2 of 3" still lets one stat be missing: 1 of the 2 left.
    expect(buildSearchQuery({ ...draft, statCount: 2 }).query.stats?.[0]).toMatchObject({ type: 'count', value: { min: 1 } });
    expect(buildSearchQuery({ ...draft, statCount: 3 }).query.stats?.[0]?.type).toBe('and');
  });

  it('is left alone when only one is on, or one has a max', () => {
    expect(mergeSameStat([line('a', 10)]).merged).toBe(0);
    const negative: StatFilterDraft = { ...line('b', 0), min: undefined, max: -5 };
    expect(mergeSameStat([line('a', 10), negative]).stats).toHaveLength(2);
  });
});

describe('one seller, many copies', () => {
  const ask = (account: string, amount: number): Listing => ({ account, amount, currency: 'exalted' });

  it("counts each seller once, at their cheapest, so one seller's copies can't set the expected price", () => {
    const listings = [ask('A', 2), ask('A', 2), ask('A', 3), ask('B', 9), ask('C', 10)];
    expect(cheapestPerSeller(listings).map((l) => [l.account, l.amount])).toEqual([
      ['A', 2],
      ['B', 9],
      ['C', 10],
    ]);
    expect(estimateValue(listings, 5)?.expected).toEqual({ amount: 9, currency: 'exalted' });
  });
});
