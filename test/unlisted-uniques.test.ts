import { describe, expect, it } from 'vitest';
import {
  applyUniqueTiers,
  blocks,
  isUniqueTierRise,
  parseFilter,
  placeUnlistedUniques,
  planUniqueTiers,
  priceTier,
  serializeFilter,
  uniqueBasesFromTrade,
  unlistedUniques,
} from '../src/core/filter';
import type { UniquePrice } from '../src/core/filter';
import type { TradeItemGroup } from '../src/core/trade/types';

// The shape of NeverSink's 1.0 unique tiers, cut down.
const filter = [
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Abyss Tablet" "Plumed Cap"',
  '\tSetFontSize 45',
  '',
  'Show # %H8 $type->uniques $tier->t2',
  '\tRarity Unique',
  '\tBaseType == "Burnished Gauntlets"',
  '\tSetFontSize 45',
  '',
  'Show # $type->uniques $tier->multispecialhigh',
  '\tRarity Unique',
  '\tBaseType == "Heavy Belt"',
  '\tSetFontSize 45',
  '',
  'Show # %D5 $type->uniques $tier->oversocketuniques2 !uniques_exceptional',
  '\tSockets >= 2',
  '\tRarity Unique',
  '\tClass == "Boots"',
  '\tSetFontSize 42',
  '',
  'Show # %H5 $type->uniques $tier->t3 !uniques_b',
  '\tRarity Unique',
  '\tBaseType == "Ancient Mail" "Threaded Shoes"',
  '\tSetFontSize 42',
  '',
  'Show # %H4 $type->uniques $tier->hideable !uniques_c',
  '\tRarity Unique',
  '\tBaseType == "Torn Gloves"',
  '\tSetFontSize 40',
  '',
  'Show # $type->uniques $tier->restex !utility_unknownitem',
  '\tRarity Unique',
  '\tSetFontSize 45',
  '\tSetTextColor 0 255 255 255',
  '\tSetBackgroundColor 255 0 255 255',
  '',
].join('\r\n');

// The trade site's /data/items, as it listed these on Dec 18 2026.
const items: TradeItemGroup[] = [
  {
    id: 'armour',
    label: 'Armour',
    entries: [
      { type: 'Frayed Shoes' },
      { type: 'Frayed Shoes', name: 'Nightwalker', text: 'Nightwalker Frayed Shoes', flags: { unique: true } },
      { type: 'Threaded Shoes', name: 'Ghostmarch', text: 'Ghostmarch Threaded Shoes', flags: { unique: true } },
      { type: 'Runemastered Threaded Shoes', name: 'Ghostmarch', flags: { unique: true } },
      { type: 'Runemastered Plumed Cap', name: "Alpha's Howl", flags: { unique: true } },
      { type: 'Plumed Cap', name: "Alpha's Howl", flags: { unique: true } },
      { type: 'Runeforged Torn Gloves', name: 'Painter\'s Servant', flags: { unique: true } },
    ],
  },
  {
    id: 'weapon',
    label: 'Weapons',
    entries: [
      // Placeholders for uniques the game doesn't have yet.
      { type: 'Simple Dagger', name: 'INCOMPLETE', flags: { unique: true } },
      { type: 'Shortsword', name: 'Bluetongue', flags: { unique: true } },
      { type: 'Shortsword', name: 'Redbeak', flags: { unique: true } },
    ],
  },
];

const tierOf = (text: string, base: string) =>
  blocks(parseFilter(text)).find((b) => b.lines.some((l) => l.keyword === 'BaseType' && l.values.includes(base)))?.tier;

describe('uniqueBasesFromTrade', () => {
  it('lists each base with its uniques and skips placeholders', () => {
    const bases = uniqueBasesFromTrade(items);
    expect(bases.find((b) => b.base === 'Shortsword')?.uniques).toEqual(['Bluetongue', 'Redbeak']);
    expect(bases.map((b) => b.base)).not.toContain('Simple Dagger');
    expect(bases.find((b) => b.base === 'Frayed Shoes')?.uniques).toEqual(['Nightwalker']);
  });
});

describe('placeUnlistedUniques', () => {
  it('finds the uniques that fall to the magenta warning', () => {
    const doc = parseFilter(filter);
    expect(unlistedUniques(doc, uniqueBasesFromTrade(items)).map((u) => u.base).sort()).toEqual([
      'Frayed Shoes',
      'Runeforged Torn Gloves',
      'Runemastered Plumed Cap',
      'Runemastered Threaded Shoes',
      'Shortsword',
    ]);
  });

  it('puts new bases in Tier 3 and Runemastered/Runeforged ones where their plain base is', () => {
    const doc = parseFilter(filter);
    const placed = placeUnlistedUniques(doc, uniqueBasesFromTrade(items));
    expect(placed).toHaveLength(5);
    const out = serializeFilter(doc);
    expect(tierOf(out, 'Frayed Shoes')).toBe('t3');
    expect(tierOf(out, 'Shortsword')).toBe('t3');
    expect(tierOf(out, 'Runemastered Plumed Cap')).toBe('t1');
    expect(tierOf(out, 'Runemastered Threaded Shoes')).toBe('t3');
    expect(tierOf(out, 'Runeforged Torn Gloves')).toBe('hideable');
    // Kept alphabetical, as NeverSink writes them; nothing else moves.
    expect(out).toContain('\tBaseType == "Ancient Mail" "Frayed Shoes" "Runemastered Threaded Shoes" "Shortsword" "Threaded Shoes"\r\n');
    expect(out.replace(/\tBaseType ==.*\r\n/g, '')).toBe(filter.replace(/\tBaseType ==.*\r\n/g, ''));
    // Opening it again finds nothing left to place.
    expect(placeUnlistedUniques(parseFilter(out), uniqueBasesFromTrade(items))).toEqual([]);
  });

  it('leaves filters without the warning rule alone', () => {
    const text = filter.replace(/Show # \$type->uniques \$tier->restex[\s\S]*$/, '');
    const doc = parseFilter(text);
    expect(placeUnlistedUniques(doc, uniqueBasesFromTrade(items))).toEqual([]);
    expect(serializeFilter(doc)).toBe(text);
  });
});

const price = (base: string, name: string, value: number, listings = 100): UniquePrice => ({ base, name, value, listings });

describe('priceTier', () => {
  it('tiers a base by its uniques\' poe.ninja prices', () => {
    expect(priceTier([])).toBeUndefined();
    expect(priceTier([price('A', 'a', 2)])).toBe('t1');
    expect(priceTier([price('A', 'a', 0.5)])).toBe('t2');
    expect(priceTier([price('A', 'a', 0.05)])).toBe('t3');
    expect(priceTier([price('A', 'a', 0.01)])).toBe('hideable');
  });

  it('keeps a price from a handful of listings out of Tier 1', () => {
    expect(priceTier([price('A', 'a', 30, 2)])).toBe('t2');
    expect(priceTier([price('A', 'a', 0.05, 1)])).toBe('t3');
  });

  it('uses NeverSink\'s mixed tiers for a base with a cheap and a dear unique', () => {
    expect(priceTier([price('A', 'a', 2), price('A', 'b', 0.01)])).toBe('multispecialhigh');
    expect(priceTier([price('A', 'a', 0.5), price('A', 'b', 0.01)])).toBe('multispecial');
    expect(priceTier([price('A', 'a', 0.05), price('A', 'b', 0.01)])).toBe('t3');
  });
});

describe('placeUnlistedUniques with prices', () => {
  it('lets the price pick the tier, and falls back without one', () => {
    const doc = parseFilter(filter);
    const prices = [
      price('Frayed Shoes', 'Nightwalker', 0.004, 527),
      price('Shortsword', 'Redbeak', 2, 40),
      price('Shortsword', 'Bluetongue', 0.01),
      price('Runemastered Plumed Cap', "Alpha's Howl", 0.5),
      // Other bases' prices don't matter.
      price('Plumed Cap', "Alpha's Howl", 0.7),
    ];
    const placed = placeUnlistedUniques(doc, uniqueBasesFromTrade(items), prices);
    const out = serializeFilter(doc);
    expect(tierOf(out, 'Frayed Shoes')).toBe('hideable');
    expect(tierOf(out, 'Shortsword')).toBe('multispecialhigh');
    // Priced below its plain base's Tier 1.
    expect(tierOf(out, 'Runemastered Plumed Cap')).toBe('t2');
    // No price: where the plain base is, else Tier 3.
    expect(tierOf(out, 'Runemastered Threaded Shoes')).toBe('t3');
    expect(tierOf(out, 'Runeforged Torn Gloves')).toBe('hideable');
    expect(placed.find((p) => p.base === 'Shortsword')?.top).toEqual(price('Shortsword', 'Redbeak', 2, 40));
    expect(placed.find((p) => p.base === 'Runemastered Threaded Shoes')?.top).toBeUndefined();
    expect(out).toContain('\tBaseType == "Heavy Belt" "Shortsword"\r\n');
  });

  it('places by base when the filter lacks the priced tier', () => {
    const text = filter.replace(/Show # \$type->uniques \$tier->multispecialhigh[\s\S]*?\r\n\r\n/, '');
    const doc = parseFilter(text);
    placeUnlistedUniques(doc, uniqueBasesFromTrade(items), [price('Shortsword', 'Redbeak', 2), price('Shortsword', 'Bluetongue', 0.01)]);
    expect(tierOf(serializeFilter(doc), 'Shortsword')).toBe('t3');
  });
});

describe('planUniqueTiers / applyUniqueTiers', () => {
  const today = [
    price('Abyss Tablet', 'Glimpse of Chaos', 0.05),
    price('Plumed Cap', "Alpha's Howl", 0.5),
    price('Ancient Mail', 'Pragmatism', 2),
    price('Torn Gloves', 'Cheap', 0.01),
    price('Heavy Belt', 'Waistgate', 2),
    price('Heavy Belt', 'Cheap', 0.001),
    price('Burnished Gauntlets', 'Cheap', 0.01),
  ];

  it('moves named bases to the tier their price says, and leaves the rest', () => {
    const doc = parseFilter(filter);
    const moves = planUniqueTiers(doc, today);
    expect(moves.map((m) => [m.base, m.from.tier, m.to.tier])).toEqual([
      ['Abyss Tablet', 't1', 't3'],
      ['Plumed Cap', 't1', 't2'],
      ['Burnished Gauntlets', 't2', 'hideable'],
      ['Ancient Mail', 't3', 't1'],
    ]);
    expect(moves.filter(isUniqueTierRise).map((m) => m.base)).toEqual(['Ancient Mail']);
    expect(moves.find((m) => m.base === 'Ancient Mail')?.top.name).toBe('Pragmatism');
    applyUniqueTiers(doc, moves);
    const out = serializeFilter(doc);
    expect(tierOf(out, 'Abyss Tablet')).toBe('t3');
    expect(tierOf(out, 'Ancient Mail')).toBe('t1');
    // No price: stays.
    expect(tierOf(out, 'Threaded Shoes')).toBe('t3');
    expect(out).toContain('$tier->t1 !apex_stier\r\n\tRarity Unique\r\n\tBaseType == "Ancient Mail"\r\n');
    expect(out).toContain('\tBaseType == "Abyss Tablet" "Threaded Shoes"\r\n');
    expect(planUniqueTiers(parseFilter(out), today)).toEqual([]);
  });

  it('switches off a tier that runs out of bases, and on again when one comes back', () => {
    const doc = parseFilter(filter);
    applyUniqueTiers(doc, planUniqueTiers(doc, [price('Burnished Gauntlets', 'Cheap', 0.01)]));
    const t2 = blocks(doc).find((b) => b.tier === 't2')!;
    expect(t2.enabled).toBe(false);
    // An empty BaseType line would stop the game loading the filter.
    expect(serializeFilter(doc)).not.toMatch(/BaseType ==\s*\r\n/);
    const back = planUniqueTiers(doc, [price('Torn Gloves', 'Better now', 0.5)]);
    expect(back.map((m) => [m.base, m.to.tier])).toEqual([['Torn Gloves', 't2']]);
    applyUniqueTiers(doc, back);
    expect(t2.enabled).toBe(true);
    expect(tierOf(serializeFilter(doc), 'Torn Gloves')).toBe('t2');
  });

  it("leaves NeverSink's own picks (early league, boss drops) alone", () => {
    const text = filter.replace(
      'Show # %H5 $type->uniques $tier->t3 !uniques_b',
      ['Show # %H6 $type->uniques $tier->earlyleague !uniques_b', '\tRarity Unique', '\tBaseType == "Gold Ring"', '\tSetFontSize 42', '', 'Show # %H5 $type->uniques $tier->t3 !uniques_b'].join('\r\n'),
    );
    expect(planUniqueTiers(parseFilter(text), [price('Gold Ring', 'Ventor', 5)])).toEqual([]);
  });
});
