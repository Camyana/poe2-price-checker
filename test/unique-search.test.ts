import { describe, expect, it } from 'vitest';
import {
  baseTypes,
  blocks,
  moveUniqueBase,
  parseFilter,
  placementKey,
  placeUnique,
  searchUniques,
  serializeFilter,
  tierLabel,
  uniqueBaseClass,
  uniqueItems,
  uniquePrice,
  uniquesByRule,
  uniquesOnBase,
  uniqueTierRules,
  type UniqueBase,
} from '../src/core/filter';

// The shape of NeverSink's 1.0.1a unique section, cut down, with a rule from
// further up that names a base for every rarity.
const filter = [
  'Show # %D7 $type->chancing $tier->chancea !itemproperty_achancing',
  '\tMirrored False',
  '\tCorrupted False',
  '\tRarity Normal',
  '\tBaseType == "Heavy Belt"',
  '\tSetFontSize 45',
  '',
  'Show # $type->endgame->normalcraft->any $tier->rattlingsceptre',
  '\tClass == "Sceptres"',
  '\tBaseType == "Rattling Sceptre"',
  '\tSetFontSize 40',
  '',
  'Show # $type->uniques $tier->sekhemaring !uniques_a',
  '\tSockets > 0',
  '\tRarity Unique',
  '\tBaseType == "Ring"',
  '\tSetFontSize 45',
  '',
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Abyss Tablet" "Ring"',
  '\tSetFontSize 45',
  '\tSetBackgroundColor 255 255 255 255',
  '',
  'Show # %H8 $type->uniques $tier->t2 !uniques_a',
  '\tRarity Unique',
  '\tBaseType == "Plumed Cap"',
  '\tSetFontSize 45',
  '',
  'Show # $type->uniques $tier->multispecialhigh !uniques_x',
  '\tRarity Unique',
  '\tBaseType == "Heavy Belt" "Rattling Sceptre"',
  '\tSetFontSize 42',
  '',
  'Show # %D5 $type->uniques $tier->loreweaverecipe !uniques_b',
  '\tRarity Unique',
  '\tClass == "Rings"',
  '\tSetFontSize 42',
  '',
  'Show # %H5 $type->uniques $tier->t3 !uniques_b',
  '\tRarity Unique',
  '\tBaseType == "Ancient Mail" "Threaded Shoes"',
  '\tSetFontSize 42',
  '',
  'Hide # %H4 $type->uniques $tier->hideable !uniques_c',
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

// The trade site's uniques on these bases (Dec 19 2026).
const bases: UniqueBase[] = [
  { base: 'Heavy Belt', uniques: ['Headhunter', "Zerphi's Genesis", 'Waistgate'] },
  { base: 'Runemastered Heavy Belt', uniques: ['Waistgate'] },
  { base: 'Plumed Cap', uniques: ["Alpha's Howl"] },
  { base: 'Runemastered Plumed Cap', uniques: ["Alpha's Howl"] },
  { base: 'Ring', uniques: ["Kalandra's Touch", "Safrin's Resolve"] },
  { base: 'Amethyst Ring', uniques: ['Ming\'s Heart'] },
  { base: 'Ringmail Gauntlets', uniques: ['Jarngreipr'] },
  { base: 'Frayed Shoes', uniques: ['Nightwalker'] },
  { base: 'Torn Gloves', uniques: ['Painter\'s Servant'] },
  { base: 'Rattling Sceptre', uniques: ['Font of Power'] },
];

const names = (found: { name: string; base: string }[]) => found.map((u) => `${u.name} (${u.base})`);

describe('searchUniques', () => {
  it('finds a unique by its name, its base, or both', () => {
    expect(names(searchUniques(bases, 'headhunter'))).toEqual(['Headhunter (Heavy Belt)']);
    expect(names(searchUniques(bases, 'Headhunter Heavy Belt'))).toEqual(['Headhunter (Heavy Belt)']);
    expect(names(searchUniques(bases, 'heavy belt'))).toEqual([
      'Headhunter (Heavy Belt)',
      'Waistgate (Heavy Belt)',
      "Zerphi's Genesis (Heavy Belt)",
      'Waistgate (Runemastered Heavy Belt)',
    ]);
  });

  it('ranks the whole name first and keeps a plain base before its Runemastered copy', () => {
    expect(names(searchUniques(bases, 'ring')).slice(0, 4)).toEqual([
      "Kalandra's Touch (Ring)",
      "Safrin's Resolve (Ring)",
      'Jarngreipr (Ringmail Gauntlets)',
      "Ming's Heart (Amethyst Ring)",
    ]);
    expect(names(searchUniques(bases, 'alpha'))).toEqual(["Alpha's Howl (Plumed Cap)", "Alpha's Howl (Runemastered Plumed Cap)"]);
    expect(searchUniques(bases, '  ')).toEqual([]);
    expect(searchUniques(bases, 'mirror')).toEqual([]);
    expect(searchUniques(bases, 'belt', 2)).toHaveLength(2);
  });

  it('lists every unique once per base', () => {
    expect(uniqueItems(bases)).toHaveLength(13);
    expect(uniquesOnBase(bases, 'Heavy Belt')).toEqual(['Headhunter', 'Waistgate', "Zerphi's Genesis"]);
    expect(uniquesOnBase(bases, 'Mirror')).toEqual([]);
  });

  it('finds a unique\'s own price, not another base\'s', () => {
    const prices = [
      { base: 'Runemastered Heavy Belt', name: 'Waistgate', value: 3, listings: 4 },
      { base: 'Heavy Belt', name: 'Waistgate', value: 0.02, listings: 40, icon: 'https://web.poecdn.com/w.png' },
    ];
    expect(uniquePrice(prices, { name: 'Waistgate', base: 'Heavy Belt' })?.value).toBe(0.02);
    expect(uniquePrice(prices, { name: 'Headhunter', base: 'Heavy Belt' })).toBeUndefined();
  });
});

describe('uniqueBaseClass', () => {
  it('knows gear bases, their Runemastered copies, and flasks, charms, jewels and tablets by name', () => {
    expect(uniqueBaseClass('Heavy Belt')).toBe('Belts');
    expect(uniqueBaseClass('Runemastered Plumed Cap')).toBe('Helmets');
    expect(uniqueBaseClass('Ruby')).toBe('Jewels');
    expect(uniqueBaseClass('Timeless Jewel')).toBe('Jewels');
    expect(uniqueBaseClass('Golden Charm')).toBe('Charms');
    expect(uniqueBaseClass('Ultimate Life Flask')).toBe('Life Flasks');
    expect(uniqueBaseClass('Gargantuan Mana Flask')).toBe('Mana Flasks');
    expect(uniqueBaseClass('Abyss Tablet')).toBe('Tablet');
    // A base only uniques come on is missing from the gear list.
    expect(uniqueBaseClass('Ancient Mail')).toBe('');
  });
});

describe('placeUnique', () => {
  const tierOf = (text: string, base: string) => {
    const placed = placeUnique(parseFilter(text), base);
    return placed.block?.tier;
  };

  it('finds the tier a unique of the base drops in, like the game reads the filter', () => {
    const doc = parseFilter(filter);
    const headhunter = placeUnique(doc, 'Heavy Belt');
    // The chancing rule above names Heavy Belt for normal ones only.
    expect(headhunter.block?.tier).toBe('multispecialhigh');
    expect(tierLabel(headhunter.block!)).toBe('Mixed: one is Tier 1');
    expect(headhunter.shown).toBe(true);
    expect(headhunter.style.fontSize).toBe(42);
    expect(tierOf(filter, 'Ring')).toBe('t1'); // no sockets: not the Sekhema ring
    expect(tierOf(filter, 'Torn Gloves')).toBe('hideable');
    expect(placeUnique(doc, 'Torn Gloves').shown).toBe(false);
  });

  it('reports rules that catch it before the unique tiers, and the warning for unnamed bases', () => {
    // A rule for every rarity of the base catches unique ones too.
    expect(tierOf(filter, 'Rattling Sceptre')).toBe('rattlingsceptre');
    expect(tierOf(filter, 'Frayed Shoes')).toBe('restex');
    // NeverSink shows every unique ring before Tier 3.
    expect(tierOf(filter, 'Amethyst Ring')).toBe('loreweaverecipe');
    expect(tierOf(filter.replace('\tClass == "Rings"', '\tClass == "Amulets"'), 'Amethyst Ring')).toBe('restex');
    expect(placeUnique(parseFilter('Show\r\n\tRarity Rare\r\n'), 'Heavy Belt').block).toBeUndefined();
  });

  it('follows the loot level the filter is at', () => {
    const off = filter.replace('Show # $type->uniques $tier->multispecialhigh', 'Hide # $type->uniques $tier->multispecialhigh');
    expect(placeUnique(parseFilter(off), 'Heavy Belt').shown).toBe(false);
    const doc = parseFilter(filter);
    blocks(doc).find((b) => b.tier === 'multispecialhigh')!.enabled = false;
    expect(placeUnique(doc, 'Heavy Belt').block?.tier).toBe('restex');
  });
});

describe('uniquesByRule', () => {
  const prices = [
    { base: 'Heavy Belt', name: 'Headhunter', value: 400, listings: 92 },
    { base: 'Heavy Belt', name: 'Waistgate', value: 0.007, listings: 40 },
    { base: 'Heavy Belt', name: "Zerphi's Genesis", value: 0.004, listings: 30 },
    { base: 'Runemastered Heavy Belt', name: 'Waistgate', value: 0.5, listings: 6 },
  ];
  const summary = (doc: ReturnType<typeof parseFilter>) =>
    uniquesByRule(doc, bases, prices).map((g) => `${g.block?.tier ?? 'none'}: ${names(g.uniques).join(', ')}`);

  it('lists the uniques each rule catches, in filter order, priciest first', () => {
    expect(summary(parseFilter(filter))).toEqual([
      'rattlingsceptre: Font of Power (Rattling Sceptre)',
      "t1: Kalandra's Touch (Ring), Safrin's Resolve (Ring)",
      "t2: Alpha's Howl (Plumed Cap)",
      "multispecialhigh: Headhunter (Heavy Belt), Waistgate (Heavy Belt), Zerphi's Genesis (Heavy Belt)",
      "loreweaverecipe: Ming's Heart (Amethyst Ring)",
      "hideable: Painter's Servant (Torn Gloves)",
      "restex: Waistgate (Runemastered Heavy Belt), Alpha's Howl (Runemastered Plumed Cap), Jarngreipr (Ringmail Gauntlets), Nightwalker (Frayed Shoes)",
    ]);
  });

  it('says how each group drops and which bases it holds', () => {
    const groups = uniquesByRule(parseFilter(filter), bases);
    const hideable = groups.find((g) => g.block?.tier === 'hideable')!;
    expect(hideable.shown).toBe(false);
    expect(hideable.bases).toEqual(['Torn Gloves']);
    const warning = groups.find((g) => g.block?.tier === 'restex')!;
    expect(warning.bases).toEqual(['Frayed Shoes', 'Ringmail Gauntlets', 'Runemastered Heavy Belt', 'Runemastered Plumed Cap']);
    expect(warning.style.backgroundColor).toEqual({ r: 255, g: 0, b: 255, a: 255 });
    // Without prices, A to Z.
    expect(names(groups.find((g) => g.block?.tier === 'multispecialhigh')!.uniques)).toEqual([
      'Headhunter (Heavy Belt)',
      'Waistgate (Heavy Belt)',
      "Zerphi's Genesis (Heavy Belt)",
    ]);
  });

  it('keys placements by what decides them, not by styles', () => {
    const doc = parseFilter(filter);
    const key = placementKey(doc);
    blocks(doc).find((b) => b.tier === 't1')!.lines.find((l) => l.keyword === 'SetFontSize')!.values = ['30'];
    expect(placementKey(doc)).toBe(key);
    moveUniqueBase(doc, 'Heavy Belt', blocks(doc).find((b) => b.tier === 't1')!);
    expect(placementKey(doc)).not.toBe(key);
    const hidden = parseFilter(filter);
    blocks(hidden).find((b) => b.tier === 't3')!.visibility = 'Hide';
    expect(placementKey(hidden)).not.toBe(key);
    const off = parseFilter(filter);
    blocks(off).find((b) => b.tier === 't3')!.enabled = false;
    expect(placementKey(off)).not.toBe(key);
  });

  it('follows the loot level, and puts uniques no rule catches last', () => {
    const doc = parseFilter(filter.replace('Show # $type->uniques $tier->restex', 'Show # $type->uniques $tier->restex\r\n\tAreaLevel > 80'));
    blocks(doc).find((b) => b.tier === 't2')!.enabled = false;
    const groups = summary(doc);
    expect(groups.at(-1)).toBe(
      "none: Waistgate (Runemastered Heavy Belt), Alpha's Howl (Plumed Cap), Alpha's Howl (Runemastered Plumed Cap), Jarngreipr (Ringmail Gauntlets), Nightwalker (Frayed Shoes)",
    );
    expect(groups.some((g) => g.startsWith('t2:'))).toBe(false);
  });
});

describe('moveUniqueBase', () => {
  const rule = (doc: ReturnType<typeof parseFilter>, tier: string) => blocks(doc).find((b) => b.tier === tier)!;

  it('offers the unique tiers proper', () => {
    expect(uniqueTierRules(parseFilter(filter)).map((b) => b.tier)).toEqual(['t1', 't2', 'multispecialhigh', 't3', 'hideable']);
  });

  it('moves a base to one tier and out of the others', () => {
    const doc = parseFilter(filter);
    moveUniqueBase(doc, 'Heavy Belt', rule(doc, 't1'));
    expect(placeUnique(doc, 'Heavy Belt').block?.tier).toBe('t1');
    expect(baseTypes(rule(doc, 't1'))).toContain('Heavy Belt');
    expect(baseTypes(rule(doc, 'multispecialhigh'))).toEqual(['Rattling Sceptre']);
    // The chancing rule for normal Heavy Belts is not a unique tier: it keeps it.
    expect(serializeFilter(doc)).toContain('\tRarity Normal\r\n\tBaseType == "Heavy Belt"\r\n');
  });

  it('switches off a tier it empties and switches it back on when a base comes back', () => {
    const doc = parseFilter(filter);
    moveUniqueBase(doc, 'Plumed Cap', rule(doc, 't3'));
    const t2 = rule(doc, 't2');
    expect(t2.enabled).toBe(false);
    expect(t2.lines.some((l) => l.keyword === 'BaseType')).toBe(false);
    expect(uniqueTierRules(doc)).toContain(t2);
    moveUniqueBase(doc, 'Plumed Cap', t2);
    expect(t2.enabled).toBe(true);
    expect(placeUnique(doc, 'Plumed Cap').block?.tier).toBe('t2');
    expect(baseTypes(rule(doc, 't3'))).toEqual(['Ancient Mail', 'Threaded Shoes']);
  });

  it('takes the base out of a tier the loot level switched off, and leaves that tier off', () => {
    const doc = parseFilter(filter);
    const t3 = rule(doc, 't3');
    t3.enabled = false;
    moveUniqueBase(doc, 'Ancient Mail', rule(doc, 't1'));
    expect(baseTypes(t3)).toEqual(['Threaded Shoes']);
    moveUniqueBase(doc, 'Ancient Mail', t3);
    expect(t3.enabled).toBe(false);
    expect(baseTypes(t3)).toEqual(['Ancient Mail', 'Threaded Shoes']);
  });
});
