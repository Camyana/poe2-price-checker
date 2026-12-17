import { describe, expect, it } from 'vitest';
import { equipmentStats, parseItem } from '../src/core/item/parser';
import { propertyDrafts, weaponDps } from '../src/core/pricing/properties';
import { fixture } from './helpers';

describe('weapon properties', () => {
  it('parses damage ranges, attack speed and crit', () => {
    expect(parseItem(fixture('items/rare-bow-elemental.txt')).equipment).toEqual({
      physical: [68, 101],
      elemental: [
        [19, 28],
        [3, 74],
      ],
      critChance: 5,
      attacksPerSecond: 1.15,
    });
    expect(equipmentStats({ 'Elemental Damage': '19-28, 3-74', 'Fire Damage': '5-10' })?.elemental).toEqual([
      [19, 28],
      [3, 74],
      [5, 10],
    ]);
  });

  it('works DPS out the way the trade site does', () => {
    // The site lists this bow (0% quality) at 188.02 dps, 116.73 pdps, 71.3 edps.
    const item = parseItem(fixture('items/rare-bow-elemental.txt'));
    expect(weaponDps(item.equipment!, 0, 20)).toEqual({ physical: 116.73, elemental: 71.3, total: 188.02 });
    // And a 48-72 physical, 19-26 fire bow at 82.8 pdps.
    expect(weaponDps({ physical: [48, 72], elemental: [[19, 26]], attacksPerSecond: 1.15 }, 0, 20)?.physical).toBe(82.8);
  });

  it('switches on total DPS, and physical DPS when it is most of it', () => {
    const item = parseItem(fixture('items/rare-bow-elemental.txt'));
    const { drafts, coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    expect(drafts.map((d) => [d.id, d.enabled, d.itemValue, d.min])).toEqual([
      ['dps', true, 188.02, 169],
      ['pdps', false, 116.73, 105], // 62% of the total
      ['edps', false, 71.3, 64],
      ['aps', false, 1.15, 1.03],
      ['crit', false, 5, 4.5],
    ]);
    expect(drafts[0]!.atQuality).toBe(20);
    expect(drafts[2]!.atQuality).toBeUndefined();
    expect([...coveredMods].map((i) => item.mods[i]!.text)).toEqual([
      '84% increased Physical Damage',
      'Adds 19 to 28 Cold Damage',
      'Adds 3 to 74 Lightning Damage',
    ]);
  });

  it('gives a physical weapon just physical DPS', () => {
    const item = parseItem(fixture('items/rare-crossbow-advanced.txt'));
    const { drafts, coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    // Already at 20% quality: (77 + 253) / 2 * 1.65
    expect(drafts[0]).toEqual({ id: 'pdps', label: 'Physical DPS', enabled: true, itemValue: 272.25, min: 245, varies: true });
    expect(drafts.map((d) => d.id)).not.toContain('dps');
    expect([...coveredMods].map((i) => item.mods[i]!.text)).toEqual([
      'Adds 14 to 32 Physical Damage',
      '73% increased Physical Damage',
    ]);
  });
});
