import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import type { OcrLine } from '../src/core/mods/reveal';
import type { MarketSource } from '../src/core/pricing/currency-market';
import { findRewardRows, fuzzyNameLookup, priceRewardRows, splitCount } from '../src/core/pricing/reward-rows';
import { StaticIndex } from '../src/core/trade/static-index';
import type { TradeStaticGroup } from '../src/core/trade/types';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PricingContext } from '../src/core/pricing/types';

/** Right-aligned rows, as Windows OCR reads Cam's Runes of Aldur page. */
const right = (text: string, y: number, width: number): OcrLine => ({ text, x: 655 - width, y, width, height: 22 });
const ALDUR: OcrLine[] = [
  right('1x Orb of Alchemy', 32, 202),
  right('Verisium Pile', 94, 146),
  right('1x Greater Orb of Transmutation', 158, 366),
  right('1x Greater Orb of Augmentation', 221, 359),
  right('1x Chaos Orb', 284, 145),
  right('2x Exalted Orb', 347, 160),
  right('2x Regal Orb', 410, 140),
  right('1x Regal Orb', 473, 137),
  right('1x Exalted Orb', 536, 158),
  { text: '1,778/1,778', x: 40, y: 600, width: 100, height: 22 },
];

const IDS: Record<string, string> = {
  'orb of alchemy': 'alch',
  'greater orb of transmutation': 'greater-orb-of-transmutation',
  'greater orb of augmentation': 'greater-orb-of-augmentation',
  'chaos orb': 'chaos',
  'exalted orb': 'exalted',
  'regal orb': 'regal',
};
const idFor = (n: string) => IDS[n.toLowerCase()];

describe('splitCount', () => {
  it('reads the stack count', () => {
    expect(splitCount('2x Exalted Orb')).toEqual({ count: 2, name: 'Exalted Orb' });
    expect(splitCount('12 x Chaos Orb')).toEqual({ count: 12, name: 'Chaos Orb' });
    expect(splitCount('Verisium Pile')).toEqual({ count: 1, name: 'Verisium Pile' });
  });
});

describe('findRewardRows', () => {
  it('finds every row of the list, including items the exchange lacks', () => {
    const rows = findRewardRows(ALDUR, idFor);
    expect(rows.map((r) => [r.count, r.name, r.id])).toEqual([
      [1, 'Orb of Alchemy', 'alch'],
      [1, 'Verisium Pile', undefined],
      [1, 'Greater Orb of Transmutation', 'greater-orb-of-transmutation'],
      [1, 'Greater Orb of Augmentation', 'greater-orb-of-augmentation'],
      [1, 'Chaos Orb', 'chaos'],
      [2, 'Exalted Orb', 'exalted'],
      [2, 'Regal Orb', 'regal'],
      [1, 'Regal Orb', 'regal'],
      [1, 'Exalted Orb', 'exalted'],
    ]);
  });

  it('ignores screens without a list', () => {
    expect(findRewardRows([right('Allies in your Presence deal 51% increased Damage', 10, 500)], idFor)).toEqual([]);
  });
});

describe('priceRewardRows', () => {
  // 1 divine = 70 exalted; values are in divine.
  const values: Record<string, number> = { alch: 0.2 / 70, chaos: 6 / 70, exalted: 1 / 70, regal: 0.5 / 70 };
  const market: MarketSource = {
    name: 'poe.ninja',
    price: async (_l, id) => (values[id] ? { value: values[id]!, primary: 'divine', rates: { exalted: 70 } } : undefined),
    rates: async () => ({ primary: 'divine', rates: { exalted: 70 } }),
    history: async () => undefined,
  };
  const ctx = { config: DEFAULT_CONFIG, league: 'Test', market } as unknown as PricingContext;

  it('prices each row in exalted and picks the best', async () => {
    const r = await priceRewardRows(findRewardRows(ALDUR, idFor), ctx);
    expect(r.currency).toBe('exalted');
    const byName = (i: number) => [r.rows[i]!.name, r.rows[i]!.each, r.rows[i]!.total];
    expect(byName(4)).toEqual(['Chaos Orb', 6, 6]);
    expect(byName(5)).toEqual(['Exalted Orb', 1, 2]);
    expect(r.rows[1]!.total).toBeUndefined(); // Verisium Pile
    expect(r.rows[2]!.total).toBeUndefined(); // no exchange price
    expect(r.best).toBe(4);
    expect(r.warning).toBeUndefined();
  });

  it('warns when prices fail to load', async () => {
    const broken = { ...ctx, market: { ...market, price: async () => { throw new Error('down'); } } } as PricingContext;
    const r = await priceRewardRows(findRewardRows(ALDUR, idFor), broken);
    expect(r.warning).toMatch(/Couldn't load/);
    expect(r.best).toBeUndefined();
  });
});

describe("Cam's live Runes of Aldur page (Windows OCR of test/fixtures/reveal/aldur-live.png)", () => {
  const live = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-static.json'), 'utf8')) as { result: TradeStaticGroup[] };
  const index = new StaticIndex(live.result);
  const lookup = fuzzyNameLookup((n) => index.idFor(n), index.names());
  const line = (x: number, y: number, width: number, height: number, text: string): OcrLine => ({ text, x, y, width, height });
  // Read at 1x, with the overlay's own badges still on screen. OCR drops the
  // "2x Exalted Orb" row at this size and reads every "1x" as "IX".
  const ONE_X = [
    line(305, 85, 82, 27, 'Cuneuv'),
    line(470, 140, 202, 26, 'IX Orb of Alchemy'),
    line(525, 203, 147, 20, 'Verisium Pile'),
    line(306, 266, 365, 20, 'IX Greater Orb of Transmutation'),
    line(314, 329, 357, 20, 'IX Greater Orb of Au mentation'),
    line(412, 361, 156, 12, 'Currency Exchange prices from'),
    line(628, 361, 64, 10, 'Ctrl*Q hides'),
    line(528, 392, 144, 20, 'IX Chaos Orb'),
    line(534, 518, 138, 26, '2x Regal Orb'),
    line(536, 581, 136, 26, 'IX Regal Orb'),
    line(515, 644, 157, 20, 'IX Exalted Orb'),
    line(553, 754, 120, 24, 'UUiscovered'),
    line(717, 398, 106, 12, 'Not on the exchange'),
    line(737, 461, 106, 9, 'I ex each - Best value'),
    line(765, 527, 67, 9, '0.214 ex each'),
    line(717, 590, 106, 12, 'Not on the exchange'),
  ];
  // The same list read at 2x, as the screen check does once it finds a list.
  const TWO_X = [
    line(72, 1014, 191, 85, 'ag'),
    line(610, 170, 163, 53, 'Cuneutå'),
    line(941, 279, 404, 54, 'lx Orb of Alchemy'),
    line(1050, 406, 295, 40, 'Verisium Pile'),
    line(612, 531, 730, 41, 'lx Greater Orb of Transmutation'),
    line(628, 657, 714, 41, 'lx Greater Orb of Au mentation'),
    line(823, 721, 313, 25, 'Currency Exchange prices from'),
    line(1246, 722, 140, 20, '• Ctrl+Q hides'),
    line(1057, 783, 287, 41, 'lx Chaos Orb'),
    line(1025, 910, 319, 40, '2x Exalted Orb'),
    line(1067, 1035, 277, 53, '2x Regal Orb'),
    line(1072, 1161, 272, 53, 'lx Regal Orb'),
    line(1030, 1287, 314, 41, 'lx Exalted Orb'),
    line(1105, 1508, 241, 48, 'UUiscovereÅ'),
    line(1433, 796, 213, 25, 'Not on the exchange'),
    line(1402, 919, 57, 24, '2 ex'),
    line(1474, 922, 212, 19, '1 ex each • Best value'),
    line(1402, 1051, 113, 24, '0.429 ex'),
    line(1530, 1054, 134, 19, '0214 ex each'),
    line(1433, 1180, 213, 25, 'Not on the exchange'),
  ];
  const summary = (lines: OcrLine[]) =>
    findRewardRows(lines, lookup, (id) => index.groupFor(id)).map((r) => `${r.count}x ${r.id ?? `(${r.name})`}`);

  it('reads "IX" and "lx" as 1x', () => {
    expect(splitCount('IX Chaos Orb')).toEqual({ count: 1, name: 'Chaos Orb' });
    expect(splitCount('lx Regal Orb')).toEqual({ count: 1, name: 'Regal Orb' });
    expect(splitCount('|x Exalted Orb')).toEqual({ count: 1, name: 'Exalted Orb' });
  });

  it('matches names OCR split or misread', () => {
    expect(lookup('Greater Orb of Au mentation')).toBe('greater-orb-of-augmentation');
    expect(lookup('Chaos 0rb')).toBe('chaos');
    expect(lookup('Verisium Pile')).toBeUndefined();
    expect(lookup('UUiscovered')).toBeUndefined();
    expect(lookup('Currency Exchange prices from')).toBeUndefined();
  });

  it('finds every row read at 1x', () => {
    expect(summary(ONE_X)).toEqual([
      '1x alch',
      '1x (Verisium Pile)',
      '1x greater-orb-of-transmutation',
      '1x greater-orb-of-augmentation',
      '1x chaos',
      '2x regal',
      '1x regal',
      '1x exalted',
    ]);
  });

  it('finds all nine rows read at 2x', () => {
    expect(summary(TWO_X)).toEqual([
      '1x alch',
      '1x (Verisium Pile)',
      '1x greater-orb-of-transmutation',
      '1x greater-orb-of-augmentation',
      '1x chaos',
      '2x exalted',
      '2x regal',
      '1x regal',
      '1x exalted',
    ]);
  });
});
