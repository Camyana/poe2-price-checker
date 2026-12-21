import { describe, expect, it } from 'vitest';
import {
  affinityFor,
  baseColour,
  cannotAdd,
  clampRoll,
  corruptionsFor,
  craftableBases,
  craftText,
  limitNote,
  magicName,
  modsFor,
  parseUnique,
  rangesIn,
  rareName,
  readJewelData,
  rollLine,
  uniqueChoices,
  uniqueLines,
  uniqueText,
  type CraftPick,
} from '../src/core/pob/jewel-maker';
import { jewelArt } from '../src/core/pob/jewel-art';
import { parseItem } from '../src/core/item/parser';
import { baseClass, isPobItemText, pobItemText } from '../src/core/pob/item';

/** As the Trade market reads pasted or made item text (main/trade-market.ts's readItemText). */
function readItemText(text: string) {
  const item = parseItem(isPobItemText(text) ? pobItemText(text) : text);
  if (!item.itemClass) item.itemClass = baseClass(item.baseType) ?? '';
  return item;
}

/** A slice of bridge.lua's jewelData, in its shape (dkjson's [] for an empty map included). */
const RAW = {
  bases: [
    { name: 'Diamond', tags: ['default', 'dexjewel', 'intjewel', 'jewel', 'not_for_sale', 'strjewel'] },
    { name: 'Emerald', tags: ['default', 'dexjewel', 'jewel'] },
    { name: 'Ruby', tags: ['default', 'jewel', 'strjewel'] },
    { name: 'Time-Lost Ruby', tags: ['default', 'jewel', 'not_for_sale', 'radius_jewel', 'str_radius_jewel'], radius: true },
    { name: 'Timeless Jewel', tags: ['default', 'dexjewel', 'intjewel', 'jewel', 'not_for_sale', 'strjewel'] },
  ],
  mods: [
    { id: 'JewelAccuracy', type: 'Prefix', affix: 'Accurate', lines: ['(6-9)% increased Accuracy Rating'], ok: true, group: 'IncreasedAccuracyPercent', keys: ['dexjewel'], tags: ['attack'] },
    { id: 'JewelAttackDamage', type: 'Prefix', affix: 'Combat', lines: ['(8-12)% increased Attack Damage'], ok: true, group: 'AttackDamage', keys: ['strjewel', 'dexjewel'], tags: ['damage', 'attack'] },
    { id: 'JewelAttackDamage2', type: 'Prefix', affix: 'Brutal', lines: ['(13-16)% increased Attack Damage'], ok: true, group: 'AttackDamage', keys: ['dexjewel'], tags: ['damage', 'attack'] },
    { id: 'JewelBowDamage', type: 'Prefix', affix: 'Fletcher', lines: ['(10-15)% increased Damage with Bows'], ok: true, group: 'BowDamage', keys: ['dexjewel'], tags: ['attack'] },
    { id: 'JewelShock', type: 'Suffix', affix: 'of Shocking', lines: ['(12-18)% increased chance to Shock'], ok: true, group: 'ShockChance', keys: ['dexjewel'], tags: ['lightning'] },
    { id: 'JewelFork', type: 'Suffix', affix: 'of Forking', lines: ['Projectiles have (10-15)% chance for an additional Projectile when Forking'], ok: false, group: 'Fork', keys: ['dexjewel'], tags: [] },
    { id: 'JewelRadiusSmall', type: 'Suffix', affix: 'of Supremacy', lines: ['(16-24)% increased Effect of Small Passive Skills in Radius'], ok: true, group: 'SmallEffect', keys: ['str_radius_jewel'], tags: [] },
  ],
  corrupted: [{ id: 'CorruptionJewelStrength1', lines: ['+(4-6) to Strength'], ok: true, group: 'Strength', keys: ['jewel'], tags: ['attribute'] }],
  uniques: [
    {
      raw: 'Controlled Metamorphosis\nDiamond\nSource: Drops from unique{Xesht, We That Are One} in normal{Twisted Domain}\nVersion: Pre 0.4.0\nVersion: Current\nSelected Variant: 2\nVariant: Small Ring\nVariant: Medium Ring\nVariant: Large Ring\nLimited to: 1\nRadius: Variable\n{variant:1}Only affects Passives in Small Ring\n{variant:2}Only affects Passives in Medium Ring\n{variant:3}Only affects Passives in Large Ring\nPassives in Radius can be Allocated without being connected to your tree\n{tags:resistance}-(20-5)% to all Elemental Resistances\n{version:1}{tags:chaos}-(23-3)% to Chaos Resistance\n',
      flavour: 'Our world was dying,\nbut we chose to survive.',
    },
    {
      raw: 'Grand Spectrum\nSapphire\nVariant: Pre 0.4.0\nVariant: Current\nLimited to: 3\n{variant:1}+4% to all Elemental Resistances per socketed Grand Spectrum\n{variant:2}+6% to all Elemental Resistances per socketed Grand Spectrum\n',
    },
    {
      raw: "Pale Sovereign's Demand\nDiamond\nSelected Variant Group: 1=2\nSelected Variant Group: 2=4\nSelected Variant Group: 3=6\nVariant: Lesser Molten Affinity\nVariant: Lesser Glacial Affinity\nVariant: Moderate Molten Affinity\nVariant: Moderate Glacial Affinity\nVariant: Greater Molten Affinity\nVariant: No Greater Affinity\nLimited to: 1\n{variant:1}{group:1}Grants Lesser Molten Affinity\n{variant:2}{group:1}Grants Lesser Glacial Affinity\n{variant:3}{group:2}Grants Moderate Molten Affinity\n{variant:4}{group:2}Grants Moderate Glacial Affinity\n{variant:5}{group:3}Grants Greater Molten Affinity\n{variant:6}{group:3}\nCorrupted\n",
    },
    {
      raw: 'The Adorned\nDiamond\nVersion: Pre 1.0.0\nVersion: Current\nLimited to: 1\nSelected Variant Group: 1=1\nVariant: Uncultivated\nVariant: Cultivated\n{version:2}{variant:2}{group:1}(3-29)% increased Effect of Jewel Socket Passive Skills\n{version:2}{variant:2}{group:1}containing Corrupted Rare Jewels\n{version:1}{variant:1}{group:1}(0-150)% increased Effect of Jewel Socket Passive Skills\n{version:2}{variant:1}{group:1}(13-127)% increased Effect of Jewel Socket Passive Skills\n{version:1,2}{variant:1}{group:1}containing Corrupted Magic Jewels\n',
    },
    {
      raw: 'Undying Hate\nTimeless Jewel\nLimited to: 1 Historic\nVariant: Amanamu\nVariant: Kulemak\nRadius: Very Large\n{variant:1}Glorifying the defilement of (79-30977) souls in tribute to Amanamu\n{variant:2}Glorifying the defilement of (79-30977) souls in tribute to Kulemak\nPassives in radius are Conquered by the Abyssals\nHistoric\n',
    },
  ],
  affinities: {
    'lesser glacial affinity': { tag: 'cold', lines: [{ text: '10% increased Cold Damage', ok: true }, { text: '+12% to Cold Resistance', ok: true }, { text: 'Something new', ok: false }] },
  },
};

const data = readJewelData(RAW);
const unique = (name: string) => {
  const u = data.uniques.find((x) => x.raw.startsWith(name))!;
  return parseUnique(u.raw, u.flavour);
};

describe('jewel maker data', () => {
  it('reads what PoB gives, dropping anything odd', () => {
    expect(data.mods).toHaveLength(7);
    expect(data.affinities['lesser glacial affinity']!.lines[2]).toEqual({ text: 'Something new', ok: false });
    expect(readJewelData({ bases: 'x', mods: [{ id: 'a', type: 'Implicit', lines: ['x'] }], affinities: [] })).toEqual({ bases: [], mods: [], corrupted: [], uniques: [], affinities: {} });
  });

  it('offers magic and rare jewels on the one-colour bases only', () => {
    expect(craftableBases(data).map((b) => b.name)).toEqual(['Ruby', 'Emerald', 'Time-Lost Ruby']);
    expect(data.bases.map(baseColour)).toEqual(['all', 'dex', 'str', 'str', 'timeless']);
  });

  it("lists a base's modifiers, prefixes first", () => {
    const emerald = data.bases.find((b) => b.name === 'Emerald')!;
    expect(modsFor(data, emerald).map((m) => m.id)).toEqual(['JewelAccuracy', 'JewelAttackDamage', 'JewelAttackDamage2', 'JewelBowDamage', 'JewelShock', 'JewelFork']);
    expect(modsFor(data, data.bases.find((b) => b.name === 'Time-Lost Ruby')!).map((m) => m.id)).toEqual(['JewelRadiusSmall']);
    expect(corruptionsFor(data, emerald)).toHaveLength(1);
  });
});

describe('rolls', () => {
  it('finds ranges, low to high', () => {
    expect(rangesIn('-(20-5)% to all Elemental Resistances')).toEqual([{ min: 5, max: 20, step: 1 }]);
    expect(rangesIn('Adds (1-2) to (3.5-4.5) Fire')).toEqual([
      { min: 1, max: 2, step: 1 },
      { min: 3.5, max: 4.5, step: 0.1 },
    ]);
  });

  it('puts rolls in, the middle when not given, kept in range and on step', () => {
    expect(rollLine('(6-9)% increased Accuracy Rating', [8])).toBe('8% increased Accuracy Rating');
    expect(rollLine('-(20-5)% to all Elemental Resistances', [12])).toBe('-12% to all Elemental Resistances');
    expect(rollLine('(10-15)% x')).toBe('13% x');
    expect(rollLine('(10-15)% x', [99])).toBe('15% x');
    expect(clampRoll({ min: 1.5, max: 2.5, step: 0.1 }, 2.04)).toBe(2);
  });
});

describe('magic and rare jewels', () => {
  const pick = (over: Partial<CraftPick> = {}): CraftPick => ({ base: 'Emerald', rarity: 'Rare', name: 'Storm Eye', mods: [], ...over });
  const mod = (id: string) => data.mods.find((m) => m.id === id)!;

  it('keeps to the rules: base, one of a kind, prefix and suffix room', () => {
    expect(cannotAdd(data, pick(), mod('JewelAccuracy'))).toBeUndefined();
    expect(cannotAdd(data, pick({ base: 'Ruby' }), mod('JewelAccuracy'))).toMatch(/doesn't roll on Ruby/);
    expect(cannotAdd(data, pick({ mods: [{ id: 'JewelAttackDamage' }] }), mod('JewelAttackDamage2'))).toMatch(/same kind/);
    expect(cannotAdd(data, pick({ mods: [{ id: 'JewelAccuracy' }, { id: 'JewelAttackDamage' }] }), mod('JewelBowDamage'))).toBe('A rare jewel has room for 2 prefixes.');
    expect(cannotAdd(data, pick({ rarity: 'Magic', mods: [{ id: 'JewelShock' }] }), mod('JewelFork'))).toBe('A magic jewel has room for 1 suffix.');
  });

  it("writes PoB's item text: prefixes, then suffixes, the implicit and Corrupted", () => {
    const text = craftText(data, pick({ mods: [{ id: 'JewelShock', values: [15] }, { id: 'JewelAccuracy', values: [8] }], corrupted: true, implicit: { id: 'CorruptionJewelStrength1', values: [6] } }));
    expect(text).toBe('Rarity: RARE\nStorm Eye\nEmerald\nImplicits: 1\n+6 to Strength\n8% increased Accuracy Rating\n15% increased chance to Shock\nCorrupted');
    // The app reads it as a jewel, with its mods.
    const item = readItemText(text);
    expect(item.itemClass).toBe('Jewels');
    expect(item.rarity).toBe('Rare');
    expect(item.name).toBe('Storm Eye');
  });

  it('gives Time-Lost jewels their small radius, and magic ones their game name', () => {
    expect(craftText(data, pick({ base: 'Time-Lost Ruby', rarity: 'Magic', mods: [{ id: 'JewelRadiusSmall', values: [20] }] }))).toBe(
      'Rarity: MAGIC\nTime-Lost Ruby\nRadius: Small\nImplicits: 0\n20% increased Effect of Small Passive Skills in Radius',
    );
    expect(magicName(data, pick({ rarity: 'Magic', mods: [{ id: 'JewelAccuracy' }, { id: 'JewelShock' }] }))).toBe('Accurate Emerald of Shocking');
  });

  it('names rares', () => {
    expect(rareName(0)).toBe('Ancient Bead');
    expect(rareName(0.999)).toMatch(/^\w+ \w+$/);
  });
});

describe('unique jewels', () => {
  it("reads a unique's choices, limits and source", () => {
    const u = unique('Controlled Metamorphosis');
    expect(u).toMatchObject({ name: 'Controlled Metamorphosis', base: 'Diamond', limit: '1', radius: 'Variable', source: 'Drops from Xesht, We That Are One in Twisted Domain', selectedVariant: 2 });
    expect(u.flavour).toContain('chose to survive');
    expect(uniqueChoices(u)).toEqual([
      {
        id: 'variant',
        options: [
          { value: 1, label: 'Small Ring' },
          { value: 2, label: 'Medium Ring' },
          { value: 3, label: 'Large Ring' },
        ],
        value: 2,
      },
    ]);
  });

  it('writes the latest version with the choices and rolls picked', () => {
    const u = unique('Controlled Metamorphosis');
    const lines = uniqueLines(u, { variant: 3 });
    expect(lines.map((l) => l.rolled)).toEqual(['Only affects Passives in Large Ring', 'Passives in Radius can be Allocated without being connected to your tree', '-13% to all Elemental Resistances']);
    const rolled = lines.find((l) => l.ranges.length)!;
    expect(uniqueText(u, { variant: 3, rolls: { [rolled.index]: [7] } })).toBe(
      'Rarity: UNIQUE\nControlled Metamorphosis\nDiamond\nLimited to: 1\nRadius: Variable\nImplicits: 0\nOnly affects Passives in Large Ring\nPassives in Radius can be Allocated without being connected to your tree\n-7% to all Elemental Resistances',
    );
    // The app reads it as the unique jewel it is.
    const item = readItemText(uniqueText(u));
    expect(item).toMatchObject({ itemClass: 'Jewels', rarity: 'Unique', name: 'Controlled Metamorphosis', baseType: 'Diamond' });
  });

  it('uses the current patch where variants are only old patches', () => {
    const u = unique('Grand Spectrum');
    expect(uniqueChoices(u)).toEqual([]);
    expect(uniqueLines(u).map((l) => l.rolled)).toEqual(['+6% to all Elemental Resistances per socketed Grand Spectrum']);
  });

  it("picks one option per group, never the same twice, with PoB's defaults", () => {
    const u = unique("Pale Sovereign's Demand");
    const choices = uniqueChoices(u);
    expect(choices.map((c) => [c.id, c.value, c.options.map((o) => o.value)])).toEqual([
      ['group:1', 2, [1, 2]],
      ['group:2', 4, [3, 4]],
      ['group:3', 6, [5, 6]],
    ]);
    // "No Greater Affinity" is a tag-only line: pickable, but it writes nothing.
    expect(uniqueText(u)).toBe("Rarity: UNIQUE\nPale Sovereign's Demand\nDiamond\nLimited to: 1\nImplicits: 0\nGrants Lesser Glacial Affinity\nGrants Moderate Glacial Affinity\nCorrupted");
    expect(uniqueLines(u, { groups: { 1: 1, 3: 5 } }).map((l) => l.rolled)).toEqual(['Grants Lesser Molten Affinity', 'Grants Moderate Glacial Affinity', 'Grants Greater Molten Affinity', 'Corrupted']);
  });

  it('follows versions and groups together (The Adorned)', () => {
    const u = unique('The Adorned');
    expect(uniqueChoices(u)[0]!.options.map((o) => o.label)).toEqual(['Uncultivated', 'Cultivated']);
    expect(uniqueLines(u).map((l) => l.text)).toEqual(['(13-127)% increased Effect of Jewel Socket Passive Skills', 'containing Corrupted Magic Jewels']);
    expect(uniqueLines(u, { groups: { 1: 2 } }).map((l) => l.text)).toEqual(['(3-29)% increased Effect of Jewel Socket Passive Skills', 'containing Corrupted Rare Jewels']);
  });

  it("rolls a Timeless jewel's seed", () => {
    const u = unique('Undying Hate');
    const seed = uniqueLines(u, { variant: 2 })[0]!;
    expect(seed.ranges).toEqual([{ min: 79, max: 30977, step: 1 }]);
    expect(uniqueText(u, { variant: 2, rolls: { [seed.index]: [12345] } })).toContain('Glorifying the defilement of 12345 souls in tribute to Kulemak');
    expect(readItemText(uniqueText(u)).itemClass).toBe('Jewels');
  });

  it('explains limits and affinities', () => {
    expect(limitNote('1')).toBe('Only one of these can be socketed at once.');
    expect(limitNote('3')).toBe('Up to 3 of these can be socketed at once.');
    expect(limitNote('1 Historic')).toBe('Only 1 Historic jewel can be socketed at once, of any name.');
    expect(affinityFor(data, 'Grants Lesser Glacial Affinity')).toMatchObject({ name: 'Lesser Glacial Affinity', info: { tag: 'cold' } });
    expect(affinityFor(data, 'Lesser Glacial Affinity')?.info.lines).toHaveLength(3);
    expect(affinityFor(data, 'Grants Lesser Molten Affinity')).toBeUndefined();
  });
});

describe('unique jewels PoB builds from game data', () => {
  // Shaped like Data/Uniques/Special/Generated.lua's Megalomaniac (a typo'd second "Selected Alt Variant" included).
  const megalomaniac = parseUnique(
    [
      'Megalomaniac',
      'Diamond',
      'Source: Drops from unique{Kosis, The Revelation}',
      'Limited to: 1',
      'Has Alt Variant: true',
      'Has Alt Variant Two: true',
      'Variant: A Debt to Darkness',
      'Variant: Abasement',
      'Variant: Acceleration',
      'Variant: Zone of Control',
      'Selected Variant: 1',
      'Selected Alt Variant: 2',
      'Selected Alt Variant: 3',
      'Implicits: 4',
      '{variant:1}{enchant}Allocates A Debt to Darkness',
      '{variant:2}{enchant}Allocates Abasement',
      '{variant:3}{enchant}Allocates Acceleration',
      '{variant:4}{enchant}Allocates Zone of Control',
      'Corrupted',
    ].join('\n'),
  );

  it('offers several picks from one list, each different', () => {
    expect(megalomaniac.alts).toBe(2);
    const choices = uniqueChoices(megalomaniac);
    expect(choices.map((c) => c.id)).toEqual(['variant', 'alt:1', 'alt:2']);
    expect(choices.map((c) => c.value)).toEqual([1, 3, 2]);
    // Each pick's options leave out what the other picks hold.
    expect(choices[0]!.options.map((o) => o.value)).toEqual([1, 4]);
    expect(uniqueChoices(megalomaniac, { variant: 4, alts: [4, 1] }).map((c) => c.value)).toEqual([4, 1, 2]);
  });

  it('keeps line flags in the item text, so PoB reads enchantments', () => {
    const text = uniqueText(megalomaniac, { variant: 4, alts: [1, 2] });
    expect(text.split('\n').slice(5)).toEqual(['{enchant}Allocates A Debt to Darkness', '{enchant}Allocates Abasement', '{enchant}Allocates Zone of Control', 'Corrupted']);
    expect(uniqueLines(megalomaniac).map((l) => l.text)).toContain('Allocates A Debt to Darkness');
    const card = readItemText(text);
    expect(card.mods.filter((m) => m.source === 'enchant').map((m) => m.text)).toHaveLength(3);
  });

  it("never offers PoB's test-only variants", () => {
    const fromNothing = parseUnique(
      [
        'From Nothing',
        'Diamond',
        'Limited to: 1',
        'Radius: Small',
        'Selected Variant: 1',
        'Variant: Ancestral Bond',
        'Variant: Blood Magic',
        'Variant: Everything (QoL Test Variant)',
        '{variant:1,3}Passives in radius of Ancestral Bond can be Allocated without being connected to your tree',
        '{variant:2,3}Passives in radius of Blood Magic can be Allocated without being connected to your tree',
        'Corrupted',
      ].join('\n'),
    );
    const [choice] = uniqueChoices(fromNothing, { variant: 3 });
    expect(choice!.options.map((o) => o.label)).toEqual(['Ancestral Bond', 'Blood Magic']);
    expect(choice!.value).toBe(1);
    expect(uniqueLines(fromNothing, { variant: 2 }).map((l) => l.text)).toEqual(['Passives in radius of Blood Magic can be Allocated without being connected to your tree', 'Corrupted']);
  });
});

describe('jewel art', () => {
  const root = 'https://cdn.poe2db.tw/image/Art/2DItems/Jewels/';
  it("uses a unique's own picture, else its base's", () => {
    expect(jewelArt('Ruby')).toBe(`${root}RubyJewel.webp`);
    expect(jewelArt('Time-Lost Diamond')).toBe(`${root}TimelostDiamondJewel.webp`);
    expect(jewelArt('Diamond', 'Megalomaniac', 'Unique')).toBe(`${root}DeliriumJewel.webp`);
    expect(jewelArt('Emerald', 'Grand Spectrum', 'Unique')).toBe(`${root}Uniques/GrandSpectrum_Emerald.webp`);
    expect(jewelArt('Timeless Jewel', 'Undying Hate')).toBe(`${root}Uniques/UndyingHatred.webp`);
    // A rare that happens to share a unique's name looks like its base; a unique PoB adds later does too.
    expect(jewelArt('Diamond', 'Megalomaniac', 'Rare')).toBe(`${root}DiamondJewel.webp`);
    expect(jewelArt('Sapphire', 'Some New Unique', 'Unique')).toBe(`${root}SapphireJewel.webp`);
    expect(jewelArt('Vile Robe', 'Kaom')).toBeUndefined();
  });
});
