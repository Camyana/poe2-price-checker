import { describe, expect, it } from 'vitest';
import {
  categoryLabel,
  convertItems,
  findItems,
  formatAmount,
  formatCompact,
  matchScore,
  perUnit,
  priceIn,
  priceLine,
  sortItems,
  unitFor,
  type LookupItem,
} from '../src/core/pricing/exchange-lookup';

// poe.ninja rates on Dec 18 2026: 1 div = 263 ex = 18.29 chaos.
const MARKET = { primary: 'divine', rates: { exalted: 263, chaos: 18.29 } };

const item = (name: string, value: number, extra: Partial<LookupItem> = {}): LookupItem => ({
  id: name.toLowerCase().replace(/[^a-z]+/g, '-'),
  name,
  type: 'Currency',
  value,
  ...extra,
});

const ITEMS: LookupItem[] = [
  item('Divine Orb', 1, { id: 'divine', volume: 48900 }),
  item('Exalted Orb', 1 / 263, { id: 'exalted', volume: 14300 }),
  item('Chaos Orb', 1 / 18.29, { id: 'chaos', volume: 40000 }),
  item('Orb of Alchemy', 0.005595, { volume: 388 }),
  item('Orb of Annulment', 0.2, { volume: 1210 }),
  item("Perfect Jeweller's Orb", 0.9, { volume: 300 }),
  item("Greater Jeweller's Orb", 0.05, { volume: 500 }),
  item("Gemcutter's Prism", 0.004, { volume: 90 }),
  item('Omen of Light', 2.5, { type: 'Ritual', volume: 30 }),
  item('Divine Vessel', 0.03, { type: 'Fragments', volume: 12 }),
  item('Mirror of Kalandra', 2100, { volume: 5000 }),
];

const names = (query: string) => findItems(ITEMS, query).map((i) => i.name);

describe('finding an item by what was typed', () => {
  it('knows the shorthand players use', () => {
    expect(names('div')[0]).toBe('Divine Orb');
    expect(names('ex')[0]).toBe('Exalted Orb');
    expect(names('c')[0]).toBe('Chaos Orb');
    expect(names('gcp')[0]).toBe("Gemcutter's Prism");
    expect(names('mirror')[0]).toBe('Mirror of Kalandra');
  });

  it('matches the start of any word, ignoring apostrophes and case', () => {
    expect(names('alch')).toEqual(['Orb of Alchemy']);
    expect(names('ANNUL')).toEqual(['Orb of Annulment']);
    expect(names('jewellers')).toEqual(["Greater Jeweller's Orb", "Perfect Jeweller's Orb"]);
    expect(names('light')).toEqual(['Omen of Light']);
  });

  it('matches several words, initials and letters in order', () => {
    expect(names('perf jew')[0]).toBe("Perfect Jeweller's Orb");
    expect(names('pjo')[0]).toBe("Perfect Jeweller's Orb");
    expect(names('omnlight')).toEqual(['Omen of Light']);
  });

  it('leaves out letters-in-order matches when something matches better', () => {
    const list = [item("Gemcutter's Prism", 0.004), item('Greater Essence of the Mind', 0.01)];
    // g-e-m in order is in both names, but only the prism starts with "gem".
    expect(findItems(list, 'gem').map((i) => i.name)).toEqual(["Gemcutter's Prism"]);
    expect(findItems(list, 'gsm')).toHaveLength(2);
  });

  it('puts the whole name before the start of the name, and that before a word', () => {
    expect(matchScore('Divine Orb', 'divine orb')).toBeGreaterThan(matchScore('Divine Orb', 'divine'));
    expect(matchScore('Divine Orb', 'divine')).toBeGreaterThan(matchScore('Orb of Divinity', 'divine'));
    // Both start with "div": the most traded wins the tie.
    expect(names('divi')).toEqual(['Divine Orb', 'Divine Vessel']);
  });

  it('keeps everything, most traded first, for an empty search', () => {
    expect(names('  ')[0]).toBe('Divine Orb');
    expect(names('')).toHaveLength(ITEMS.length);
  });

  it('finds nothing for nonsense', () => {
    expect(names('zzq')).toEqual([]);
    expect(matchScore('Chaos Orb', 'xo')).toBe(0);
  });
});

describe('prices in exalted, chaos or divine orbs', () => {
  it('shows auto prices in divine from one divine up, else exalted', () => {
    expect(unitFor(2.5, 'auto')).toBe('divine');
    expect(unitFor(0.2, 'auto')).toBe('exalted');
    expect(unitFor(2.5, 'chaos')).toBe('chaos');
    expect(priceIn(0.2, 'auto', MARKET)).toEqual({ amount: 52.6, currency: 'exalted' });
    expect(priceIn(2.5, 'auto', MARKET)).toEqual({ amount: 2.5, currency: 'divine' });
    expect(priceIn(1, 'chaos', MARKET)?.amount).toBeCloseTo(18.29);
    expect(priceIn(1, 'chaos', { primary: 'divine', rates: {} })).toBeUndefined();
  });

  it('says how many one orb buys', () => {
    expect(perUnit(0.005595, 'chaos', MARKET)).toBeCloseTo(9.77, 2);
    expect(perUnit(1 / 263 / 4, 'exalted', MARKET)).toBeCloseTo(4);
    expect(perUnit(0, 'exalted', MARKET)).toBeUndefined();
  });

  it('converts an amount of one item into another', () => {
    const chaos = ITEMS[2]!;
    const exalted = ITEMS[1]!;
    expect(convertItems(10, chaos, exalted)).toBeCloseTo(143.8, 1);
    expect(convertItems(263, exalted, ITEMS[0]!)).toBeCloseTo(1);
    expect(convertItems(1, chaos, { value: 0 })).toBeUndefined();
  });

  it('writes amounts the way players read them', () => {
    expect(formatAmount(263.4)).toBe('263');
    expect(formatAmount(2100)).toBe('2,100');
    expect(formatAmount(14.38)).toBe('14.4');
    expect(formatAmount(10)).toBe('10');
    expect(formatAmount(1.5)).toBe('1.5');
    expect(formatAmount(0.054)).toBe('0.054');
    expect(formatAmount(0.5)).toBe('0.5');
    expect(formatAmount(1.234)).toBe('1.23');
    expect(formatAmount(0.0038)).toBe('0.0038');
    expect(formatAmount(0)).toBe('0');
    expect(formatCompact(48900)).toBe('49k');
    expect(formatCompact(1210)).toBe('1.2k');
    expect(formatCompact(1_250_000)).toBe('1.3M');
    expect(formatCompact(388)).toBe('388');
  });

  it('copies a price line for chat', () => {
    expect(priceLine(ITEMS[2]!, 'exalted', MARKET)).toBe('Chaos Orb: 14.4 ex');
    expect(priceLine(ITEMS[8]!, 'auto', MARKET)).toBe('Omen of Light: 2.5 div');
  });
});

describe('sorting and categories', () => {
  it('sorts by price, change, volume or name', () => {
    expect(sortItems(ITEMS, 'value', true)[0]!.name).toBe('Mirror of Kalandra');
    expect(sortItems(ITEMS, 'value', false)[0]!.name).toBe('Exalted Orb');
    expect(sortItems(ITEMS, 'name', false)[0]!.name).toBe('Chaos Orb');
    const changed = [item('A', 1, { change: 5 }), item('B', 1), item('C', 1, { change: -20 })];
    expect(sortItems(changed, 'change', true).map((i) => i.name)).toEqual(['A', 'C', 'B']);
    expect(sortItems(ITEMS, 'match', true)).toEqual(ITEMS);
  });

  it('names poe.ninja categories the way the game does', () => {
    expect(categoryLabel('Ritual')).toBe('Omens');
    expect(categoryLabel('LineageSupportGems')).toBe('Lineage gems');
    expect(categoryLabel('SomethingNew')).toBe('Something New');
  });
});
