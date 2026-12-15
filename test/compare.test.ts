import { describe, expect, it } from 'vitest';
import { compareWithYours } from '../src/core/pricing/compare';
import type { ListedItem } from '../src/core/pricing/listed-item';
import type { SearchDraft, StatFilterDraft } from '../src/core/pricing/types';

const stat = (id: string, label: string, itemValue: number, source = 'explicit'): StatFilterDraft => ({ id, label, source, enabled: false, itemValue });

// A real Treefingers (2026-12-13) against a listed copy.
const yours: SearchDraft = {
  kind: 'search',
  provider: 'trade-search',
  league: 'Mock',
  status: 'online',
  type: 'Riveted Mitts',
  properties: [{ id: 'ar', label: 'Armour', enabled: false, itemValue: 60, atQuality: 20 }],
  stats: [
    stat('explicit.armour_pct', '31% increased Armour', 31),
    stat('explicit.added_phys', 'Adds 8 to 13 Physical Damage to Attacks', 10.5),
    stat('explicit.attack_speed', '5% reduced Attack Speed', -5),
    stat('explicit.strength', '+18 to Strength', 18),
    stat('pseudo.pseudo_total_strength', 'Total Strength', 18, 'pseudo'),
  ],
  misc: {},
};

const listed = (): ListedItem => ({
  name: 'Treefingers',
  baseType: 'Riveted Mitts',
  rarity: 'Unique',
  identified: true,
  properties: [
    { label: 'Gloves', values: [] },
    { label: 'Quality', values: [{ text: '+10%', tone: 'augmented' }] },
    { label: 'Armour', values: [{ text: '63', tone: 'augmented' }] },
  ],
  mods: [
    { text: '50% increased Armour', kind: 'explicit', stat: 'explicit.armour_pct' },
    { text: 'Adds 6 to 14 Physical Damage to Attacks', kind: 'explicit', stat: 'explicit.added_phys' },
    { text: '5% reduced Attack Speed', kind: 'explicit', stat: 'explicit.attack_speed' },
    { text: '+15 to Strength', kind: 'explicit', stat: 'explicit.strength' },
    { text: 'Giant\'s Blood', kind: 'explicit' },
  ],
  flags: [],
});

describe('compareWithYours', () => {
  it('marks each stat both items have as higher, lower or the same', () => {
    const item = compareWithYours(listed(), yours);
    expect(item.mods.map((m) => m.vs?.dir)).toEqual(['up', 'down', 'same', 'down', undefined]);
    expect(item.mods[0]!.vs!.yours).toBe('31% increased Armour');
  });

  it('counts less "reduced" as higher', () => {
    const item = listed();
    item.mods[2]!.text = '3% reduced Attack Speed';
    expect(compareWithYours(item, yours).mods[2]!.vs!.dir).toBe('up');
  });

  it('counts more reduction as higher on "reduced" stats', () => {
    // The trade site takes 8% reduced Mana Cost as 8, not -8.
    const ring = { ...yours, stats: [stat('explicit.mana_cost', '8% reduced Mana Cost of Skills', 8)] };
    const item = { ...listed(), mods: [{ text: '10% reduced Mana Cost of Skills', kind: 'explicit' as const, stat: 'explicit.mana_cost' }] };
    expect(compareWithYours(item, ring).mods[0]!.vs!.dir).toBe('up');
  });

  it('compares defences at 20% quality, unless the listing is corrupted', () => {
    // 63 at 10% quality is 69 at 20%, over your 60.
    expect(compareWithYours(listed(), yours).properties[2]!.vs).toEqual({ dir: 'up', yours: '60 at 20% quality' });
    const corrupted = listed();
    corrupted.properties[2]!.values[0]!.text = '58';
    corrupted.flags.push({ text: 'Corrupted', danger: true });
    expect(compareWithYours(corrupted, yours).properties[2]!.vs!.dir).toBe('down');
  });

  it('compares weapon DPS', () => {
    const bow: SearchDraft = {
      ...yours,
      properties: [
        { id: 'dps', label: 'Total DPS', enabled: true, itemValue: 188.02, atQuality: 20 },
        { id: 'pdps', label: 'Physical DPS', enabled: false, itemValue: 116.73, atQuality: 20 },
      ],
    };
    const item = { ...listed(), properties: [], dps: { total: 201.5, physical: 99 } };
    expect(compareWithYours(item, bow).dps!.vs).toEqual({ dps: { dir: 'up', yours: '188.02' }, pdps: { dir: 'down', yours: '116.73' } });
  });

  it("leaves lines your item doesn't have alone", () => {
    const item = compareWithYours(listed(), { ...yours, stats: [], properties: [] });
    expect(item.mods.every((m) => m.vs === undefined)).toBe(true);
    expect(item.properties.every((p) => p.vs === undefined)).toBe(true);
  });
});
