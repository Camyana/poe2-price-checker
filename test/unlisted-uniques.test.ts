import { describe, expect, it } from 'vitest';
import {
  applyUniqueTiers,
  blocks,
  dropGoneUniques,
  isUniqueTierRise,
  itemSounds,
  parseFilter,
  placeUnlistedUniques,
  planUniqueTiers,
  priceTier,
  serializeFilter,
  setItemSound,
  setOverride,
  trustedPrices,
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

  it('lists a base the game renamed by its new name, even while the site still has the old one', () => {
    const stale: TradeItemGroup[] = [
      { id: 'armour', label: 'Armour', entries: [{ type: 'Runemastered Torment Jacket', name: "Zerphi's Serape", flags: { unique: true } }] },
    ];
    expect(uniqueBasesFromTrade(stale)).toEqual([{ base: 'Runemastered Reckoner Jacket', uniques: ["Zerphi's Serape"] }]);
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

describe('dropGoneUniques', () => {
  const known = uniqueBasesFromTrade(items);
  // A filter from before a patch: it still names a base the trade site no longer lists.
  const stale = filter
    .replace('"Abyss Tablet" "Plumed Cap"', '"Abyss Tablet" "Plumed Cap" "Runemastered Lost Jacket"')
    .replace('"Heavy Belt"', '"Runeforged Lost Belt"');

  it('takes out Runemastered and Runeforged bases the game no longer has', () => {
    const doc = parseFilter(stale);
    expect(dropGoneUniques(doc, known).sort()).toEqual(['Runeforged Lost Belt', 'Runemastered Lost Jacket']);
    const out = serializeFilter(doc);
    expect(out).not.toContain('Lost');
    // Plain bases the list lacks are NeverSink's own picks, so they stay.
    expect(out).toContain('BaseType == "Abyss Tablet" "Plumed Cap"\r\n');
    // The tier left empty is switched off: a BaseType line with no names would not load either.
    expect(blocks(doc).find((b) => b.tier === 'multispecialhigh')?.enabled).toBe(false);
    expect(dropGoneUniques(doc, known)).toEqual([]);
  });

  it('takes out what was picked for such a base too, as it writes rules naming it', () => {
    const doc = parseFilter(stale);
    setOverride(doc, 'Runemastered Lost Jacket', { block: blocks(doc)[0]!, hide: false });
    setItemSound(doc, { item: 'Runemastered Lost Jacket', unique: true, alert: '6', volume: 300 });
    setItemSound(doc, { item: 'Heavy Belt', unique: true, alert: '6', volume: 300 });
    dropGoneUniques(doc, known);
    expect(serializeFilter(doc)).not.toContain('Lost');
    expect(itemSounds(doc).map((s) => s.item)).toEqual(['Heavy Belt']);
  });

  it('changes nothing without the trade list', () => {
    const doc = parseFilter(stale);
    expect(dropGoneUniques(doc, [])).toEqual([]);
    expect(dropGoneUniques(doc, [{ base: 'Shortsword', uniques: ['Redbeak'] }])).toEqual([]);
    expect(serializeFilter(doc)).toBe(stale);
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

  it('lets a well-listed copy of the same unique back a thin price', () => {
    const thin = [price('Runemastered Silk Robe', 'Temporalis', 1350, 1)];
    const all = [...thin, price('Silk Robe', 'Temporalis', 1440, 14), price('Silk Robe', 'Cloak of Flame', 0.1, 1207)];
    expect(priceTier(thin, trustedPrices(all))).toBe('t1');
    // A cheap well-listed copy backs nothing above Tier 2.
    expect(priceTier([price('B', 'b', 30, 2)], trustedPrices([price('C', 'b', 0.05, 400)]))).toBe('t2');
    expect(trustedPrices(all)).toEqual(new Map([['Temporalis', 1440], ['Cloak of Flame', 0.1]]));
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

  // poe.ninja, Dec 19 2026: the four the Prices page wanted out of Tier 1.
  const dear = [
    price('Utility Belt', 'Mageblood', 404, 1352),
    price('Utility Belt', 'Ingenuity', 0.05, 10000),
    price('Heavy Belt', 'Headhunter', 400, 92),
    price('Heavy Belt', 'Waistgate', 0.007, 2353),
    price('Silk Robe', 'Temporalis', 1440, 14),
    price('Runemastered Silk Robe', 'Temporalis', 1350, 1),
    price('Runemastered Explorer Armour', 'Pragmatism', 84, 2),
    price('Runemastered Explorer Armour', 'Belly of the Beast', 0.5, 89),
    price('Maji Platemail', 'Pragmatism', 53, 326),
  ];

  it('never takes a base out of the tier its priciest unique is worth', () => {
    const text = filter.replace('\tBaseType == "Abyss Tablet" "Plumed Cap"', '\tBaseType == "Utility Belt" "Heavy Belt" "Runemastered Silk Robe" "Runemastered Explorer Armour"');
    // Mixed or thinly listed, but each is worth Tier 1: they stay.
    expect(planUniqueTiers(parseFilter(text), dear)).toEqual([]);
    // From a lower tier the thin and mixed prices still decide where they go.
    const low = filter.replace('\tBaseType == "Ancient Mail" "Threaded Shoes"', '\tBaseType == "Utility Belt" "Runemastered Silk Robe" "Ancient Mail"');
    const moves = planUniqueTiers(parseFilter(low), dear);
    expect(moves.map((m) => [m.base, m.from.tier, m.to.tier])).toEqual([
      ['Utility Belt', 't3', 'multispecialhigh'],
      ['Runemastered Silk Robe', 't3', 't1'],
    ]);
    expect(moves.every(isUniqueTierRise)).toBe(true);
  });

  it('shows a move from Tier 2 to "Mixed: one is Tier 1" as a rise', () => {
    const text = filter.replace('\tBaseType == "Burnished Gauntlets"', '\tBaseType == "Burnished Gauntlets" "Utility Belt"');
    const [move] = planUniqueTiers(parseFilter(text), dear);
    expect([move?.base, move?.to.tier, move && isUniqueTierRise(move)]).toEqual(['Utility Belt', 'multispecialhigh', true]);
  });

  it("leaves NeverSink's own picks (early league, boss drops) alone", () => {
    const text = filter.replace(
      'Show # %H5 $type->uniques $tier->t3 !uniques_b',
      ['Show # %H6 $type->uniques $tier->earlyleague !uniques_b', '\tRarity Unique', '\tBaseType == "Gold Ring"', '\tSetFontSize 42', '', 'Show # %H5 $type->uniques $tier->t3 !uniques_b'].join('\r\n'),
    );
    expect(planUniqueTiers(parseFilter(text), [price('Gold Ring', 'Ventor', 5)])).toEqual([]);
  });
});
