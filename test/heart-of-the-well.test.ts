import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { heartModOf, heartPoolSize, UNREVEALED_STAT, unrevealedSide } from '../src/core/pricing/heart-of-the-well';
import heartData from '../src/core/pricing/heart-mods.json';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { listedItem, markMatches } from '../src/core/pricing/listed-item';
import { itemTextFromListing } from '../src/core/sales/item-text';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => live } } as unknown as PricingContext;
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx);
const on = (d: SearchDraft) => d.stats.filter((s) => s.enabled).map((s) => s.label);
const stat = (d: SearchDraft, label: string) => d.stats.find((s) => s.label === label)!;

/** A Heart of the Well copy with these mod lines. */
const heart = (lines: string[], extra: string[] = []) =>
  [
    'Item Class: Jewels',
    'Rarity: Unique',
    'Heart of the Well',
    'Diamond',
    '--------',
    'Limited to: 1',
    '--------',
    'Item Level: 82',
    '--------',
    ...lines,
    '--------',
    ...extra,
    'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.',
  ].join('\n');

// Real listings from the trade site (2026-12-19), the item part of /fetch.
const listings = fixtureJson<Record<'revealed' | 'maxRes' | 'unrevealed', unknown>>('listings/heart-of-the-well.json');

describe('Heart of the Well mod pool', () => {
  it('has the jewel’s 73 mods: 35 prefixes and 38 suffixes', () => {
    expect(heartPoolSize()).toBe(73);
    expect(heartData.mods.filter((m) => m.side === 'prefix')).toHaveLength(35);
    expect(heartData.mods.filter((m) => m.side === 'suffix')).toHaveLength(38);
  });

  // Every mod it can roll, at its top roll, gets a filter on its desecrated
  // stat, whether the copy marks the line desecrated or not.
  it('searches every mod it can roll by its trade stat', async () => {
    const top = (text: string) => text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '$2');
    for (const mod of heartData.mods) {
      for (const mark of ['', ' (desecrated)']) {
        const line = top(mod.text);
        const d = await draftOf(heart([line + mark]));
        expect(d.unsearchable, line).toBeUndefined();
        expect(d.stats.find((s) => s.source !== 'pseudo')?.id, line).toBe(mod.stat);
        expect(stat(d, line).affix, line).toBe(mod.side);
      }
    }
  });

  it('tells a prefix from a suffix of the same stat by its value', () => {
    expect(heartModOf({ text: '12% increased Skill Effect Duration', values: [12] })?.side).toBe('prefix');
    expect(heartModOf({ text: '5% increased Skill Effect Duration', values: [5] })?.side).toBe('suffix');
    expect(heartModOf({ text: '3% increased Cooldown Recovery Rate', values: [3] })).toMatchObject({ side: 'suffix', range: '2-3', position: 1 });
    expect(heartModOf({ text: '+25% to Fire Resistance', values: [25] })).toBeUndefined();
  });

  it('reads the likely wordings of an unrevealed mod', () => {
    expect(unrevealedSide('Unrevealed Desecrated Prefix')).toBe('prefix');
    expect(unrevealedSide('Unrevealed Desecrated Suffix')).toBe('suffix');
    expect(unrevealedSide('Unrevealed Prefix Modifier')).toBe('prefix');
    expect(unrevealedSide('Desecrated Modifier')).toBe('unknown');
    expect(unrevealedSide('Veiled Suffix')).toBe('suffix');
    expect(unrevealedSide('Desecrated Prefix Modifier')).toBe('prefix');
    expect(unrevealedSide('8% increased Skill Effect Duration')).toBeUndefined();
    expect(unrevealedSide('Prefix Modifier')).toBeUndefined();
  });
});

describe('Heart of the Well price check', () => {
  // The advanced copy's wording is modelled on other desecrated mods; the
  // mods are a real listing's.
  it('searches its Extra Damage mod and leaves the rest off', async () => {
    const d = await draftOf(fixture('items/unique-jewel-heart-advanced.txt'));
    expect(d.name).toBe('Heart of the Well');
    expect(d.type).toBe('Diamond');
    expect(on(d)).toEqual(['Gain 15% of Damage as Extra Lightning Damage']);
    const lightning = stat(d, 'Gain 15% of Damage as Extra Lightning Damage');
    expect(lightning).toMatchObject({ id: 'desecrated.stat_3278136794', affix: 'prefix', min: 15, roll: { percent: 100, range: '9-15' } });
    expect(lightning.why).toMatch(/Extra Damage is what sets/);
    // +1% maximum resistance would lift a copy without Extra Damage, but not this one.
    expect(stat(d, '+1% to Maximum Cold Resistance')).toMatchObject({ enabled: false, affix: 'suffix' });
    expect(stat(d, '+1% to Maximum Cold Resistance').why).toMatch(/adds little/);
    expect(stat(d, '8% increased Skill Effect Duration')).toMatchObject({ enabled: false, affix: 'suffix', roll: { percent: 100, range: '3-8' } });
    expect(stat(d, "Regenerate 1.3% of maximum Life per Second if you've used a Life Flask in the past 10 seconds")).toMatchObject({
      enabled: false,
      affix: 'prefix',
      roll: { percent: 60, range: '1-1.5' },
    });
    expect(d.affixCounts).toEqual({ prefixes: 2, suffixes: 2 });
    expect(d.unsearchable).toBeUndefined();
    expect(d.misc.corrupted).toEqual({ enabled: true, value: false });
    expect(buildSearchQuery(d).query.stats).toEqual([{ type: 'and', filters: [{ id: 'desecrated.stat_3278136794', value: { min: 15 } }] }]);
  });

  it('takes the roll range from the pool when the copy has none', async () => {
    const d = await draftOf(heart(['Gain 12% of Damage as Extra Cold Damage (desecrated)', '3% increased Attack Speed (desecrated)']));
    expect(on(d)).toEqual(['Gain 12% of Damage as Extra Cold Damage']);
    expect(stat(d, 'Gain 12% of Damage as Extra Cold Damage').roll).toEqual({ percent: 50, range: '9-15' });
    expect(stat(d, '3% increased Attack Speed')).toMatchObject({ enabled: false, affix: 'suffix', id: 'desecrated.stat_681332047' });
  });

  // Copies that call the mods unique (explicit) ones: still judged by the
  // pool, not all switched on as a unique's rolled mods would be.
  it('judges unmarked lines the same', async () => {
    const d = await draftOf(
      heart(['{ Unique Modifier }', 'Gain 9(7-13)% of Damage as Extra Chaos Damage', '{ Unique Modifier }', '6(4-8)% increased Skill Speed']),
    );
    expect(on(d)).toEqual(['Gain 9% of Damage as Extra Chaos Damage']);
    expect(stat(d, 'Gain 9% of Damage as Extra Chaos Damage')).toMatchObject({ id: 'desecrated.stat_3398787959', roll: { percent: 33, range: '7-13' } });
    expect(stat(d, '6% increased Skill Speed')).toMatchObject({ enabled: false, id: 'desecrated.stat_970213192' });
  });

  it('searches +1% maximum resistance when there is no Extra Damage', async () => {
    const text = itemTextFromListing(listings.maxRes)!;
    const d = await draftOf(text);
    expect(on(d)).toEqual(['+1% to Maximum Lightning Resistance']);
    expect(stat(d, '+1% to Maximum Lightning Resistance').why).toMatch(/lifts a Heart of the Well a little/);
    expect(stat(d, '13% increased Cooldown Recovery Rate')).toMatchObject({ affix: 'prefix', enabled: false, roll: { percent: 38, range: '10-18' } });
    expect(d.affixCounts).toEqual({ prefixes: 2, suffixes: 2 });
  });

  it('keeps an unrevealed copy to copies with as many unrevealed', async () => {
    const text = itemTextFromListing(listings.unrevealed)!;
    expect(text).toContain('Unrevealed Desecrated Prefix\nUnrevealed Desecrated Prefix\nUnrevealed Desecrated Suffix\nUnrevealed Desecrated Suffix');
    const d = await draftOf(text);
    expect(d.stats.filter((s) => s.enabled)).toEqual([
      expect.objectContaining({ id: UNREVEALED_STAT, source: 'pseudo', itemValue: 4, min: 4, max: 4 }),
    ]);
    expect(d.unsearchable).toBeUndefined();
    expect(d.affixCounts).toEqual({ prefixes: 2, suffixes: 2 });
    expect(buildSearchQuery(d).query.stats).toEqual([{ type: 'and', filters: [{ id: UNREVEALED_STAT, value: { min: 4, max: 4 } }] }]);
  });

  it('searches the revealed mods of a half-revealed copy and counts the rest', async () => {
    const d = await draftOf(
      heart(['Gain 13% of Damage as Extra Fire Damage (desecrated)', 'Unrevealed Desecrated Prefix', '3% increased Attack Speed (desecrated)', 'Unrevealed Desecrated Suffix']),
    );
    expect(on(d)).toEqual(['Gain 13% of Damage as Extra Fire Damage', 'Unrevealed Modifiers']);
    expect(stat(d, 'Unrevealed Modifiers')).toMatchObject({ min: 2, max: 2 });
    expect(d.affixCounts).toEqual({ prefixes: 2, suffixes: 2 });
  });

  it('leaves other uniques as they were', async () => {
    const d = await draftOf(fixture('items/unique-body-advanced.txt'));
    expect(d.stats.some((s) => s.id === UNREVEALED_STAT || s.id.startsWith('desecrated.'))).toBe(false);
    expect(d.affixCounts).toBeUndefined();
  });
});

describe('Heart of the Well listings', () => {
  it('shows an unrevealed listing’s hidden mods, matched by the unrevealed filter', async () => {
    const item = listedItem(listings.unrevealed)!;
    expect(item.mods.map((m) => m.text)).toEqual(['Unrevealed Prefix', 'Unrevealed Prefix', 'Unrevealed Suffix', 'Unrevealed Suffix']);
    const d = await draftOf(itemTextFromListing(listings.unrevealed)!);
    expect(markMatches(item, d).mods.every((m) => m.matched)).toBe(true);
  });

  it('matches a listing’s Extra Damage line to the search', async () => {
    const d = await draftOf(fixture('items/unique-jewel-heart-advanced.txt'));
    const item = markMatches(listedItem(listings.revealed)!, d);
    expect(item.mods.filter((m) => m.matched).map((m) => m.text)).toEqual(['Gain 15% of Damage as Extra Lightning Damage']);
    expect(item.mods.every((m) => m.kind === 'desecrated')).toBe(true);
  });

  it('price checks a listed copy from My Sales like a copied one', async () => {
    const d = await draftOf(itemTextFromListing(listings.revealed)!);
    expect(on(d)).toEqual(['Gain 15% of Damage as Extra Lightning Damage']);
    expect(stat(d, 'Gain 15% of Damage as Extra Lightning Damage').roll).toEqual({ percent: 100, range: '9-15' });
  });
});
