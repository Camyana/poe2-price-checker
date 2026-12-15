import { describe, expect, it } from 'vitest';
import { listedItem, markMatches, stripMarkup, type ListedItem } from '../src/core/pricing/listed-item';
import type { SearchDraft, StatFilterDraft } from '../src/core/pricing/types';
// Real /fetch items from the trade site (Dec 13, Conquerors of Wraeclast), sellers' notes removed.
import fetched from './fixtures/listings/fetched-items.json';

const staff = fetched.staff;
const ring = fetched.ring;
const bow = fetched.bow;

function draft(stats: Partial<StatFilterDraft>[], extra: Partial<SearchDraft> = {}): SearchDraft {
  return {
    kind: 'search',
    provider: 'trade-search',
    league: 'Conquerors of Wraeclast',
    status: 'online',
    stats: stats.map((s) => ({ id: '', label: '', source: 'explicit', enabled: true, ...s })),
    misc: {},
    ...extra,
  };
}

function item(raw: unknown): ListedItem {
  const out = listedItem(raw);
  if (!out) throw new Error('no item');
  return out;
}

const matched = (i: ListedItem) => i.mods.filter((m) => m.matched).map((m) => m.text);

describe('stripMarkup', () => {
  it('keeps the shown half of tagged words', () => {
    expect(stripMarkup('+30% to [Resistances|Cold Resistance]')).toBe('+30% to Cold Resistance');
    expect(stripMarkup('18% increased [Curse] [BuffMagnitude|Magnitudes]')).toBe('18% increased Curse Magnitudes');
  });
});

describe('listedItem', () => {
  it('reads a rare staff: name, base, level, requirements, granted skill and tiered mods', () => {
    const i = item(staff[0]);
    expect(i).toMatchObject({ name: 'Onslaught Chant', baseType: 'Chiming Staff', rarity: 'Rare', itemLevel: 52, identified: true });
    expect(i.requirements).toBe('Level 36, 46 Int');
    expect(i.properties).toEqual([{ label: 'Staff', values: [] }]);
    // The staff's skill gem is no rune socket.
    expect(i.sockets).toBeUndefined();
    expect(i.mods[0]).toEqual({ text: 'Grants Skill: Level 13 Sigil of Power', kind: 'skill', stat: 'skill.sigil_of_power' });
    expect(i.mods.find((m) => m.text === '18% increased Curse Magnitudes')).toEqual({
      text: '18% increased Curse Magnitudes',
      kind: 'explicit',
      stat: 'explicit.stat_2353576063',
      tiers: ['S2'],
      affixes: ['of Affliction'],
    });
    expect(i.flags).toEqual([]);
  });

  it('gives a hybrid line both of its affix tiers', () => {
    const mana = item(staff[1]).mods.find((m) => m.text === '+160 to maximum Mana');
    expect(mana?.tiers).toEqual(['P8', 'P5']);
    expect(mana?.affixes).toEqual(['Sapphire', "Wizard's"]);
  });

  it('reads a corrupted bow: damage colours, DPS, runes, enchant and a fractured line', () => {
    const i = item(bow[0]);
    expect(i.properties.find((p) => p.label === 'Physical Damage')).toEqual({ label: 'Physical Damage', values: [{ text: '37-77', tone: 'augmented' }] });
    expect(i.properties.find((p) => p.label === 'Lightning Damage')?.values).toEqual([{ text: '4-64', tone: 'lightning' }]);
    expect(i.properties.find((p) => p.label === 'Quality')?.values).toEqual([{ text: '+20%', tone: 'augmented' }]);
    expect(i.dps).toEqual({ total: 111.02, physical: 69.54, elemental: 41.48 });
    expect(i.sockets).toEqual({ count: 2, filled: ['Storm Rune', 'Storm Rune'] });
    expect(i.flags).toEqual([{ text: 'Corrupted', danger: true }]);
    expect(i.mods.map((m) => m.kind)).toEqual(['enchant', 'rune', 'rune', 'fractured', 'explicit', 'explicit', 'explicit', 'explicit', 'explicit']);
    expect(i.mods[2]?.text).toBe('Bonded: 60% increased Magnitude of Shock you inflict');
    expect(i.mods[3]).toMatchObject({ text: '64% increased Physical Damage', stat: 'fractured.stat_1509134228', tiers: ['P7'] });
  });

  it('lists an empty rune socket by count', () => {
    const raw = { ...bow[1], socketedItems: bow[1]!.socketedItems!.slice(0, 1) };
    expect(item(raw).sockets).toEqual({ count: 3, filled: ['Lesser Storm Rune'] });
  });

  it('reads old-style string mod lines, taking stat ids from extended.hashes', () => {
    const i = item({
      typeLine: 'Sapphire Ring',
      baseType: 'Sapphire Ring',
      frameType: 1,
      name: '',
      identified: true,
      ilvl: 40,
      implicitMods: ['+25% to [Resistances|Cold Resistance]'],
      explicitMods: ['+30 to maximum Life'],
      extended: { hashes: { implicit: [['implicit.stat_4220027924', [0]]], explicit: [['explicit.stat_3299347043', [0]]] } },
    });
    expect(i.rarity).toBe('Magic');
    expect(i.mods).toEqual([
      { text: '+25% to Cold Resistance', kind: 'implicit', stat: 'implicit.stat_4220027924' },
      { text: '+30 to maximum Life', kind: 'explicit', stat: 'explicit.stat_3299347043' },
    ]);
  });

  it('names a magic item by its whole type line', () => {
    const i = item({ name: '', typeLine: 'Sanguine Sapphire Ring', baseType: 'Sapphire Ring', rarity: 'Magic', identified: true });
    expect(i.name).toBe('Sanguine Sapphire Ring');
  });

  it('flags an unidentified item and skips results with no item', () => {
    expect(item({ typeLine: 'Recurve Bow', rarity: 'Rare', identified: false }).flags).toEqual([{ text: 'Unidentified', danger: true }]);
    expect(listedItem({})).toBeUndefined();
    expect(listedItem(null)).toBeUndefined();
  });
});

describe('markMatches', () => {
  it('marks lines of the enabled stat filters only', () => {
    const i = markMatches(
      item(staff[0]),
      draft([
        { id: 'explicit.stat_2353576063' },
        { id: 'explicit.stat_1050105434', enabled: false },
        { id: 'skill.sigil_of_power', source: 'skill' },
      ]),
    );
    expect(matched(i)).toEqual(['Grants Skill: Level 13 Sigil of Power', '18% increased Curse Magnitudes']);
  });

  it('lets an explicit filter find a fractured line, but keeps runes and implicits apart', () => {
    const i = markMatches(item(bow[0]), draft([{ id: 'explicit.stat_1509134228' }, { id: 'explicit.stat_3336890334' }]));
    expect(matched(i)).toEqual(['64% increased Physical Damage', 'Adds 2 to 24 Lightning Damage']);
    const r = markMatches(item(ring[0]), draft([{ id: 'explicit.stat_4220027924' }]));
    expect(matched(r)).toEqual([]);
  });

  it('marks the lines that feed an enabled pseudo total, implicits included', () => {
    const i = markMatches(
      item(ring[1]),
      draft([
        { id: 'pseudo.pseudo_total_elemental_resistance', label: 'Total Elemental Resistance', source: 'pseudo' },
        { id: 'pseudo.pseudo_total_life', label: 'Total maximum Life', source: 'pseudo' },
      ]),
    );
    expect(matched(i)).toEqual(['+29% to Cold Resistance', '+38 to maximum Life', '+19% to Lightning Resistance']);
  });

  it('counts superseded totals toward Total Resistance', () => {
    const i = markMatches(item(ring[0]), draft([{ id: 'pseudo.pseudo_total_resistance', label: 'Total Resistance', source: 'pseudo' }]));
    expect(matched(i)).toEqual(['+30% to Cold Resistance', '+18% to Fire Resistance']);
  });

  it('marks properties, DPS, item level and corruption the search filtered on', () => {
    const i = markMatches(
      item(bow[0]),
      draft([], {
        properties: [
          { id: 'pdps', label: 'Physical DPS', enabled: true, itemValue: 70 },
          { id: 'aps', label: 'Attacks per Second', enabled: false, itemValue: 1.2 },
        ],
        misc: { itemLevel: { enabled: true, value: { min: 20 } }, corrupted: { enabled: true, value: true } },
      }),
    );
    expect(i.properties.filter((p) => p.matched).map((p) => p.label)).toEqual(['Physical Damage']);
    expect(i.dps?.matched).toEqual(['pdps']);
    expect(i.itemLevelMatched).toBe(true);
    expect(i.flags).toEqual([{ text: 'Corrupted', danger: true, matched: true }]);
  });
});
