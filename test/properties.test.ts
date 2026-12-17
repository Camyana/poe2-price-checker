import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { atQuality, propertyDrafts, tradeQuality } from '../src/core/pricing/properties';
import { statDrafts } from '../src/core/pricing/search-provider';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import type { SearchDraft } from '../src/core/pricing/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

describe('parsing defences', () => {
  it('reads armour, evasion and energy shield as numbers', () => {
    expect(parseItem(fixture('items/rare-gloves.txt')).equipment).toEqual({ evasion: 120, energyShield: 40 });
    expect(parseItem(fixture('items/rare-body-quality.txt'))).toMatchObject({ quality: 8, equipment: { armour: 993 } });
  });

  it('reads block chance', () => {
    expect(parseItem(fixture('items/rare-shield.txt')).equipment).toEqual({ block: 28, armour: 450 });
  });

  it('leaves jewellery without equipment stats', () => {
    expect(parseItem(fixture('items/rare-ring.txt')).equipment).toBeUndefined();
  });
});

describe('quality', () => {
  it('assumes 20% quality unless the item is corrupted', () => {
    expect(tradeQuality(parseItem(fixture('items/rare-body-quality.txt')))).toBe(20);
    expect(tradeQuality(parseItem(fixture('items/rare-shield.txt')))).toBe(0);
  });

  it('scales quality as its own multiplier', () => {
    // Live check: 919 armour at 0% quality is searched as 1103.
    expect(atQuality(919, 0, 20)).toBe(1103);
    expect(atQuality(993, 8, 20)).toBe(1103);
    expect(atQuality(500, 20, 20)).toBe(500);
  });
});

describe('propertyDrafts', () => {
  it('filters on armour at 20% quality and switches off the local armour lines', () => {
    const item = parseItem(fixture('items/rare-body-quality.txt'));
    const { drafts, coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    expect(drafts).toEqual([{ id: 'ar', label: 'Armour', enabled: true, itemValue: 1103, atQuality: 20, min: 992, varies: true }]);
    expect([...coveredMods].map((i) => item.mods[i]!.text)).toEqual(['+76 to Armour', '86% increased Armour']);
  });

  it('turns on both defences of a hybrid base', () => {
    const item = parseItem(fixture('items/rare-gloves.txt'));
    const { drafts, coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    expect(drafts.map((d) => [d.id, d.enabled, d.itemValue])).toEqual([
      ['ev', true, 144],
      ['es', true, 48],
    ]);
    expect([...coveredMods].map((i) => item.mods[i]!.text)).toEqual(['79% increased Evasion and Energy Shield']);
  });

  it('keeps block off and does not scale a corrupted item', () => {
    const item = parseItem(fixture('items/rare-shield.txt'));
    const { drafts, coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    expect(drafts).toEqual([
      { id: 'ar', label: 'Armour', enabled: true, itemValue: 450, min: 405, varies: true },
      // A mod raises each, so they differ from shield to shield (Weigh stats weighs them).
      { id: 'block', label: 'Block chance', enabled: false, itemValue: 28, min: 25, varies: true },
    ]);
    expect([...coveredMods].map((i) => item.mods[i]!.text)).toEqual(['62% increased Armour']);
  });

  it('leaves everything off when asked to', () => {
    const { drafts, coveredMods } = propertyDrafts(parseItem(fixture('items/unique-body.txt')), {
      minPercent: 90,
      enableByDefault: false,
    });
    expect(drafts.every((d) => !d.enabled)).toBe(true);
    expect(coveredMods.size).toBe(0);
  });
});

describe('statDrafts with property filters and attributes', () => {
  const item = parseItem(fixture('items/rare-body-quality.txt'));
  const { coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
  const drafts = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true, coveredMods });
  const byLabel = (label: string) => drafts.find((d) => d.label === label);

  it('switches off the armour lines the Armour filter covers', () => {
    expect(byLabel('86% increased Armour')?.enabled).toBe(false);
    expect(byLabel('+76 to Armour')?.enabled).toBe(false);
    expect(byLabel('+29 to maximum Life')?.enabled).toBe(false); // covered by total life
  });

  it('adds an all-Attributes total and a total of every attribute point', () => {
    expect(byLabel('Total to all Attributes')).toMatchObject({
      id: 'pseudo.pseudo_total_all_attributes',
      enabled: true,
      itemValue: 12,
      min: 10,
    });
    expect(byLabel('Total Attributes')).toMatchObject({ id: 'pseudo.pseudo_total_attributes', enabled: false, itemValue: 54 });
  });

  it('drops attribute totals that only repeat the all-Attributes line', () => {
    expect(byLabel('Total Strength')).toMatchObject({ enabled: true, itemValue: 30 });
    expect(byLabel('Total Dexterity')).toMatchObject({ enabled: false, itemValue: 12 });
    expect(byLabel('Total Intelligence')).toMatchObject({ enabled: false, itemValue: 12 });
    expect(byLabel('+12 to all Attributes')?.enabled).toBe(false);
    expect(byLabel('+18 to Strength')?.enabled).toBe(false);
  });
});

describe('buildSearchQuery with property filters', () => {
  it('sends enabled properties as equipment filters', () => {
    const draft: SearchDraft = {
      kind: 'search',
      provider: 'trade-search',
      league: 'Standard',
      status: 'online',
      type: 'Secured Wraps',
      properties: [
        { id: 'ev', label: 'Evasion Rating', enabled: true, itemValue: 144, min: 129 },
        { id: 'es', label: 'Energy Shield', enabled: false, itemValue: 48, min: 43 },
      ],
      stats: [],
      misc: {},
    };
    expect(buildSearchQuery(draft).query.filters).toEqual({ equipment_filters: { filters: { ev: { min: 129 } } } });
  });
});
