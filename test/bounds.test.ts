import { describe, expect, it } from 'vitest';
import { minPercentFor, propertyMin, statBounds } from '../src/core/pricing/bounds';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG, mergeConfig } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

describe('filter bounds', () => {
  it('starts 5% under by default and exact with the switch off', () => {
    expect(DEFAULT_CONFIG.pricing.statMinPercent).toBe(95);
    // 95% of 62 is 58.9: whole numbers from 59 up are that far.
    expect(statBounds(62, 95)).toEqual({ min: 59 });
    expect(statBounds(62, 100)).toEqual({ min: 62 });
    expect(statBounds(13.5, 95)).toEqual({ min: 12.8 });
    expect(statBounds(-10, 95)).toEqual({ max: -10 });
    expect(statBounds(-30, 95)).toEqual({ max: -29 });
  });

  it('keeps small whole numbers: +3 skill levels is not searched as 2 or more', () => {
    expect(statBounds(3, 95)).toEqual({ min: 3 });
    expect(statBounds(1, 95)).toEqual({ min: 1 });
    expect(statBounds(19, 95)).toEqual({ min: 19 });
    expect(statBounds(20, 95)).toEqual({ min: 19 });
    expect(statBounds(21, 95)).toEqual({ min: 20 });
    expect(statBounds(60, 95)).toEqual({ min: 57 });
    expect(statBounds(3, 90)).toEqual({ min: 3 });
    expect(statBounds(10, 90)).toEqual({ min: 9 });
    expect(propertyMin(340, 95)).toBe(323);
    expect(propertyMin(340, 100)).toBe(340);
    expect(propertyMin(1.65, 95)).toBe(1.56);
    expect(minPercentFor({ minPercent: 95 })).toBe(95);
    expect(minPercentFor({ minPercent: 95, exactMins: true })).toBe(100);
  });
});

describe('saved configs', () => {
  it('read the old 90% default as 5% under, and keep any other choice', () => {
    expect(mergeConfig({ pricing: { statMinPercent: 90 } }).pricing.statMinPercent).toBe(95);
    expect(mergeConfig({ pricing: { statMinPercent: 85 } }).pricing.statMinPercent).toBe(85);
    expect(mergeConfig({}).pricing.exactMins).toBe(false);
  });

  it('search instant buyout listings, reading the old "online" default as that', () => {
    expect(DEFAULT_CONFIG.trade.listingStatus).toBe('securable');
    expect(mergeConfig({ trade: { listingStatus: 'online' } }).trade.listingStatus).toBe('securable');
    expect(mergeConfig({ trade: { listingStatus: 'available' } }).trade.listingStatus).toBe('available');
  });

  it('open the loot filter designer with Ctrl+F, reading the old Ctrl+Shift+F default as that', () => {
    expect(DEFAULT_CONFIG.hotkeys.filterDesigner).toBe('CommandOrControl+F');
    expect(mergeConfig({ hotkeys: { filterDesigner: 'CommandOrControl+Shift+F' } }).hotkeys.filterDesigner).toBe('CommandOrControl+F');
    expect(mergeConfig({ hotkeys: { filterDesigner: 'CommandOrControl+Shift+L' } }).hotkeys.filterDesigner).toBe('CommandOrControl+Shift+L');
    expect(mergeConfig({ hotkeys: { filterDesigner: '' } }).hotkeys.filterDesigner).toBe('');
  });

  it('open the price overlay at full size, reading the old 85% zoom default as that', () => {
    expect(DEFAULT_CONFIG.overlay.scale).toBe(1);
    expect(mergeConfig({ overlay: { scale: 0.85 } }).overlay.scale).toBe(1);
    expect(mergeConfig({ overlay: { scale: 0.9 } }).overlay.scale).toBe(0.9);
  });
});

describe('exact mins setting', () => {
  const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
  const draftFor = (exactMins: boolean) => {
    const config = { ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, exactMins } };
    const ctx = { league: 'Mock', config, data: { stats: async () => live } } as unknown as PricingContext;
    return new SearchProvider().createDraft(parseItem(fixture('items/rare-gloves.txt')), ctx);
  };

  it('uses the exact values when on, and says so in the draft', async () => {
    const under = await draftFor(false);
    const exact = await draftFor(true);
    expect(under).toMatchObject({ minPercent: 95, exactMins: false });
    expect(exact).toMatchObject({ minPercent: 95, exactMins: true });
    const life = (d: typeof under) => d.stats.find((s) => s.label === 'Total maximum Life')!;
    expect(life(under).min).toBe(108);
    expect(life(exact).min).toBe(113);
    for (const p of exact.properties ?? []) expect(p.min).toBe(p.itemValue);
  });
});
