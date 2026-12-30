import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyStrictness,
  baseTypes,
  blocks,
  breakEven,
  CHANCE_COUNTS,
  countedOdds,
  findBase,
  gambleBases,
  gambleChange,
  gambleRule,
  gambles,
  gambleSettings,
  GAMBLE_STYLE,
  ownGambleBases,
  parseFilter,
  pickGamble,
  readStyle,
  removeGambleRule,
  serializeFilter,
  setGambles,
  updateGambles,
  type FilterDocument,
  type GambleSettings,
  type UniquePrice,
} from '../src/core/filter';
import data from '../src/core/filter/gamble-data.json';

const price = (base: string, name: string, value: number, listings = 100): UniquePrice => ({ base, name, value, listings });
const PRICES = [
  price('Utility Belt', 'Mageblood', 560, 3630),
  price('Utility Belt', "Cat O' Nine Tails", 0.02, 900),
  price('Utility Belt', 'Ingenuity', 40, 200),
  price('Heavy Belt', 'Headhunter', 294, 357),
  price('Wide Belt', 'The Gnashing Sash', 179, 20),
  price('Wide Belt', 'Byrnabas', 0.01),
  price('Tribal Mask', 'The Vertex', 8.5),
  price('Leather Vest', 'The Wanderer', 6),
  price('Stellar Amulet', 'Fellflight', 90, 2),
  price('Stellar Amulet', 'Astramentis', 1.18),
  price('Fierce Greathelm', 'Blood Price', 4, 3),
  price('Jade Amulet', 'Defiance of Destiny', 0.29),
];
const RATES = { exaltedPerDivine: 350, chaosPerDivine: 25 };
const list = gambles(PRICES);
const g = (base: string) => list.find((x) => x.base === base)!;
const from = (amount: number, unit: GambleSettings['min']['unit'] = 'divine'): GambleSettings => ({ min: { amount, unit }, always: [], never: [] });

const FILTER = [
  'Show # $type->currency $tier->s !apex_stier',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Mirror of Kalandra"',
  '\tSetFontSize 45',
  '',
  '#Show # %D9 $type->chancing $tier->chances !apex_stier',
  '#\tRarity Normal',
  '#\tSetFontSize 45',
  '',
  'Show # %D9 $type->chancing $tier->chancea !itemproperty_achancing',
  '\tMirrored False',
  '\tCorrupted False',
  '\tRarity Normal',
  '\tBaseType == "Fierce Greathelm" "Heavy Belt"',
  '\tSetFontSize 45',
  '\tSetTextColor 125 255 89 255',
  '\tPlayAlertSound 1 300',
  '\tMinimapIcon 0 Red Diamond',
  '',
  'Hide # $type->hidelayer $tier->normalmagic',
  '\tRarity Normal Magic',
  '\tSetFontSize 18',
  '',
].join('\r\n');
const open = (text = FILTER): FilterDocument => parseFilter(text);

describe('what an orb can make', () => {
  it('names only bases the game has, and never a unique both ways', () => {
    for (const [base, b] of Object.entries(data.bases) as [string, { can: string[]; not?: Record<string, string> }][]) {
      expect(b.can.length + Object.keys(b.not ?? {}).length, base).toBeGreaterThan(0);
      for (const name of b.can) expect(b.not?.[name], name).toBeUndefined();
    }
    for (const base of ['Heavy Belt', 'Utility Belt', 'Tribal Mask', 'Leather Vest']) expect(findBase(base)?.name).toBe(base);
    // Every counted unique is one an orb can make.
    const can = Object.values(data.bases).flatMap((b) => b.can);
    for (const name of Object.keys(CHANCE_COUNTS)) expect(can).toContain(name);
  });

  it('ranks bases by the best unique the orb makes, leaving out what only a boss drops', () => {
    expect(list.map((x) => x.base).slice(0, 4)).toEqual(['Utility Belt', 'Heavy Belt', 'Tribal Mask', 'Leather Vest']);
    expect(g('Utility Belt').target).toMatchObject({ name: 'Mageblood', value: 560, thin: false });
    expect(g('Utility Belt').others.map((o) => o.name)).toEqual(["Cat O' Nine Tails"]);
    expect(g('Utility Belt').never.map((n) => n.name)).toEqual(['Ingenuity']);
    expect(g('Wide Belt').target.name).toBe('Byrnabas');
    expect(g('Wide Belt').never).toContainEqual({ name: 'The Gnashing Sash', from: 'Corrupted Nexus' });
  });

  it('takes a price from enough sellers before a higher one from two', () => {
    expect(g('Stellar Amulet').target).toMatchObject({ name: 'Astramentis', thin: false });
    expect(g('Stellar Amulet').others[0]).toMatchObject({ name: 'Fellflight', thin: true });
    expect(g('Fierce Greathelm').target.thin).toBe(true);
  });

  it('turns counts into odds, and no hits into the best they could be', () => {
    expect(countedOdds({ hits: 2, orbs: 250, when: '' })).toEqual({ oneIn: 125, atBest: false });
    expect(countedOdds({ hits: 0, orbs: 3000, when: '' })).toEqual({ oneIn: 1000, atBest: true });
    expect(breakEven(8.5, 0.05)).toBeCloseTo(170);
  });
});

describe('the gamble rule', () => {
  it("shows the bases worth it, above the filter's own chancing rules and in their look", () => {
    const doc = open();
    const rule = setGambles(doc, list, from(1), RATES)!;
    expect(baseTypes(rule)).toEqual(['Heavy Belt', 'Leather Vest', 'Stellar Amulet', 'Tribal Mask', 'Utility Belt']);
    expect(blocks(doc).map((b) => b.tier)).toEqual(['s', 'gamble', 'chances', 'chancea', 'normalmagic']);
    expect(readStyle(rule)).toEqual(readStyle(blocks(doc)[3]!));
    expect([...ownGambleBases(doc)]).toEqual(['Fierce Greathelm', 'Heavy Belt']);
    const text = serializeFilter(doc);
    expect(text).toContain(
      [
        'Show # $type->chancing $tier->gamble !itemproperty_achancing Gamble bases (picked in the loot filter designer)',
        '\tMirrored False',
        '\tCorrupted False',
        '\tRarity Normal',
        '\tBaseType == "Heavy Belt" "Leather Vest" "Stellar Amulet" "Tribal Mask" "Utility Belt"',
        '\tSetFontSize 45',
      ].join('\r\n'),
    );
    expect(text).toContain('\t# @gamble from 1 divine\r\n');
    // Read back from the file it is the same rule.
    const again = gambleRule(open(text))!;
    expect(baseTypes(again)).toEqual(baseTypes(rule));
    expect(gambleSettings(again)).toEqual(from(1));
    expect(serializeFilter(open(text))).toBe(text);
  });

  it('goes away without a trace', () => {
    const doc = open();
    setGambles(doc, list, from(1), RATES);
    removeGambleRule(doc);
    expect(serializeFilter(doc)).toBe(FILTER);
  });

  it('takes the price in any currency, and does nothing without its rate', () => {
    const doc = open();
    expect(baseTypes(setGambles(doc, list, from(350 * 7, 'exalted'), RATES)!)).toEqual(['Heavy Belt', 'Tribal Mask', 'Utility Belt']);
    expect(baseTypes(setGambles(doc, list, from(25 * 100, 'chaos'), RATES)!)).toEqual(['Heavy Belt', 'Utility Belt']);
    const before = serializeFilter(doc);
    expect(setGambles(doc, list, from(1, 'chaos'), { exaltedPerDivine: 350 })).toBeUndefined();
    expect(serializeFilter(doc)).toBe(before);
  });

  it('is switched off while no base is worth it: without a base it would show every normal item', () => {
    const doc = open();
    const rule = setGambles(doc, list, from(5000), RATES)!;
    expect(rule.enabled).toBe(false);
    const text = serializeFilter(doc);
    expect(text).toContain('#Show # $type->chancing $tier->gamble');
    const back = open(text);
    expect(gambleSettings(gambleRule(back)!)).toEqual(from(5000));
    expect(baseTypes(setGambles(back, list, from(100), RATES)!)).toEqual(['Heavy Belt', 'Utility Belt']);
    expect(gambleRule(back)!.enabled).toBe(true);
  });

  it('gets NeverSink\'s look and the top of the filter when the filter has no chancing rules', () => {
    const doc = open(FILTER.slice(0, FILTER.indexOf('#Show')));
    const rule = setGambles(doc, list, from(1), RATES)!;
    expect(blocks(doc)[0]).toBe(rule);
    expect(readStyle(rule)).toMatchObject({ fontSize: 45, textColor: GAMBLE_STYLE.textColor, minimapIcon: GAMBLE_STYLE.minimapIcon });
  });

  it('keeps bases picked by hand, whatever the price', () => {
    const doc = open();
    const settings = pickGamble(pickGamble(from(1), g('Jade Amulet'), 1, true), g('Leather Vest'), 1, false);
    expect(settings).toMatchObject({ always: ['Jade Amulet'], never: ['Leather Vest'] });
    const rule = setGambles(doc, list, settings, RATES)!;
    expect(baseTypes(rule)).toEqual(['Heavy Belt', 'Jade Amulet', 'Stellar Amulet', 'Tribal Mask', 'Utility Belt']);
    expect(gambleSettings(gambleRule(open(serializeFilter(doc)))!)).toEqual(settings);
    // Picked back to where the price puts it, it is no pick any more.
    expect(pickGamble(settings, g('Leather Vest'), 1, true)).toMatchObject({ never: [] });
  });

  it('leaves a base alone while nobody lists its unique', () => {
    const without = gambles(PRICES.filter((p) => p.name !== 'The Vertex'));
    expect(gambleBases(without, from(1), 1, ['Tribal Mask'])).toContain('Tribal Mask');
    expect(gambleBases(without, from(1), 1, ['No Such Base'])).not.toContain('No Such Base');
  });
});

describe('when prices move', () => {
  const later = PRICES.map((p) => (p.name === 'The Wanderer' ? { ...p, value: 0.4 } : p.name === 'Defiance of Destiny' ? { ...p, value: 2 } : p));

  it('brings bases in and out, keeping the threshold and picks', () => {
    const doc = open();
    setGambles(doc, list, pickGamble(from(1), g('Tribal Mask'), 1, false), RATES);
    expect(gambleChange(doc, list, RATES)).toEqual({ added: [], removed: [] });
    expect(gambleChange(doc, gambles(later), RATES)).toEqual({ added: ['Jade Amulet'], removed: ['Leather Vest'] });
    expect(updateGambles(doc, later, RATES)).toBe(2);
    expect(baseTypes(gambleRule(doc)!)).toEqual(['Heavy Belt', 'Jade Amulet', 'Stellar Amulet', 'Utility Belt']);
    expect(gambleSettings(gambleRule(doc)!).never).toEqual(['Tribal Mask']);
  });

  it('changes nothing without prices, or in a filter without the rule', () => {
    const doc = open();
    expect(updateGambles(doc, later, RATES)).toBe(0);
    expect(serializeFilter(doc)).toBe(FILTER);
    setGambles(doc, list, from(1), RATES);
    const before = serializeFilter(doc);
    expect(updateGambles(doc, [], RATES)).toBe(0);
    expect(serializeFilter(doc)).toBe(before);
  });
});

it('fits a real filter: byte for byte the same outside the rule, at any strictness', () => {
  const text = readFileSync(join(__dirname, 'fixtures/filters/build-strictness.filter'), 'utf8');
  const doc = parseFilter(text);
  setGambles(doc, list, from(1), RATES);
  expect(serializeFilter(parseFilter(serializeFilter(doc)))).toBe(serializeFilter(doc));
  applyStrictness(doc, 6);
  expect(gambleRule(doc)).toMatchObject({ enabled: true, visibility: 'Show' });
  applyStrictness(doc, 0);
  removeGambleRule(doc);
  const plain = parseFilter(text);
  applyStrictness(plain, 6);
  applyStrictness(plain, 0);
  expect(serializeFilter(doc)).toBe(serializeFilter(plain));
});
