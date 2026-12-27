import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import type { OcrLine } from '../src/core/mods/reveal';
import type { MarketSource } from '../src/core/pricing/currency-market';
import {
  findRewardList,
  findRewardRows,
  fuzzyNameLookup,
  isKnownRow,
  parseGemReward,
  priceRewardRows,
  tagPrice,
  rewardColumnX,
  splitAtGaps,
  splitCount,
} from '../src/core/pricing/reward-rows';
import { BaseTypeIndex, StaticIndex } from '../src/core/trade/static-index';
import type { TradeItemGroup, TradeStaticGroup } from '../src/core/trade/types';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PricingContext } from '../src/core/pricing/types';

/** Right-aligned rows, as Windows OCR reads a real Runes of Aldur page. */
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

describe('findRewardList: only the list counts', () => {
  const names = (lines: OcrLine[]) => findRewardList(lines, idFor).rows.map((r) => `${r.count}x ${r.name}`);
  const baseline = findRewardList(ALDUR, idFor);

  it('puts the tag column at the list\'s right edge', () => {
    expect(baseline.side).toBe('right');
    expect(baseline.columnX).toBe(655);
    expect(baseline.dropped).toEqual([]);
  });

  it('leaves out item names elsewhere on screen: a tooltip, chat, a label far below', () => {
    const tooltip: OcrLine = { text: 'Exalted Orb', x: 1500, y: 300, width: 160, height: 22 };
    const chat: OcrLine = { text: '1x Chaos Orb', x: 30, y: 1200, width: 150, height: 22 };
    const farBelow = right('Regal Orb', 1300, 120);
    const r = findRewardList([...ALDUR, tooltip, chat, farBelow], idFor);
    expect(r.rows.map((row) => row.name)).toEqual(baseline.rows.map((row) => row.name));
    expect(r.columnX).toBe(655);
    expect(r.dropped.map((d) => [d.row.box.y, d.reason])).toEqual([
      [300, 'not lined up with the list'],
      [1200, 'not lined up with the list'],
      [1300, 'too far from the list'],
    ]);
  });

  it('boxes a row read together with a number by its name alone', () => {
    // "1x Chaos Orb" read with a number further along the line, as Windows OCR can.
    const joined: OcrLine = {
      text: '1x Chaos Orb 1,234',
      x: 510,
      y: 284,
      width: 245,
      height: 22,
      words: [
        { text: '1x', x: 510, y: 288, width: 20, height: 17 },
        { text: 'Chaos', x: 538, y: 284, width: 66, height: 22 },
        { text: 'Orb', x: 614, y: 284, width: 41, height: 22 },
        { text: '1,234', x: 700, y: 286, width: 55, height: 19 },
      ],
    };
    const lines = ALDUR.map((l) => (l.text === '1x Chaos Orb' ? joined : l));
    const r = findRewardList(lines, idFor);
    const chaos = r.rows.find((row) => row.id === 'chaos')!;
    expect(chaos.count).toBe(1);
    expect(chaos.box).toEqual({ x: 510, y: 284, width: 145, height: 22 });
    expect(r.columnX).toBe(655);
    expect(names(lines)).toEqual(names(ALDUR));
  });

  it('leaves out such a row when the OCR gave no words, and the column stays put', () => {
    const joined: OcrLine = { text: '1x Chaos Orb 1,234', x: 510, y: 284, width: 245, height: 22 };
    const r = findRewardList(ALDUR.map((l) => (l.text === '1x Chaos Orb' ? joined : l)), idFor);
    expect(r.rows.some((row) => row.id === 'chaos')).toBe(false);
    expect(r.dropped.map((d) => d.reason)).toEqual(['not lined up with the list']);
    expect(r.columnX).toBe(655);
  });

  it('puts the column of a left-aligned list past its longest row', () => {
    const left = (text: string, y: number, width: number): OcrLine => ({ text, x: 100, y, width, height: 22 });
    const r = findRewardList(
      [left('2x Exalted Orb', 40, 160), left('1x Chaos Orb', 103, 145), left('1x Greater Orb of Transmutation', 166, 366), left('1x Regal Orb', 229, 137)],
      idFor,
    );
    expect(r.side).toBe('left');
    expect(r.rows).toHaveLength(4);
    expect(r.columnX).toBe(466);
  });

  it('finds no list when no two matches line up', () => {
    const r = findRewardList([right('2x Exalted Orb', 40, 160), { text: '1x Chaos Orb', x: 1200, y: 700, width: 145, height: 22 }], idFor);
    expect(r.rows).toEqual([]);
    expect(r.columnX).toBeUndefined();
    expect(r.dropped).toHaveLength(2);
  });

  it('rewardColumnX: the middle right edge of a right-aligned list, so one long row moves nothing', () => {
    const box = (x: number, width: number) => ({ count: 1, name: 'x', box: { x, y: 0, width, height: 22 } });
    expect(rewardColumnX([box(500, 155), box(480, 175), box(470, 199)], 'right')).toBe(655);
    expect(rewardColumnX([box(100, 155), box(100, 300)], 'left')).toBe(400);
    expect(rewardColumnX([])).toBeUndefined();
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

  it('shows a price in divines from half a divine up', async () => {
    const r = await priceRewardRows(findRewardRows(ALDUR, idFor), ctx);
    expect(r.perDivine).toBe(70);
    expect(tagPrice(34.9, 'exalted', r.perDivine)).toEqual({ amount: 34.9, currency: 'exalted' });
    expect(tagPrice(35, 'exalted', r.perDivine)).toEqual({ amount: 0.5, currency: 'divine' });
    expect(tagPrice(140, 'exalted', r.perDivine)).toEqual({ amount: 2, currency: 'divine' });
    // Already in divines, or no rate to go by: as it is.
    expect(tagPrice(0.1, 'divine', 1)).toEqual({ amount: 0.1, currency: 'divine' });
    expect(tagPrice(140, 'exalted', undefined)).toEqual({ amount: 140, currency: 'exalted' });
  });

  it('warns when prices fail to load', async () => {
    const broken = { ...ctx, market: { ...market, price: async () => { throw new Error('down'); } } } as PricingContext;
    const r = await priceRewardRows(findRewardRows(ALDUR, idFor), broken);
    expect(r.warning).toMatch(/Couldn't load/);
    expect(r.best).toBeUndefined();
  });
});

describe('A live Runes of Aldur page (Windows OCR of test/fixtures/reveal/aldur-live.png)', () => {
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
    findRewardRows(lines, lookup, (id) => index.groupFor(id)).map((r) => (r.pile ? `pile of ${r.id}` : `${r.count}x ${r.id ?? `(${r.name})`}`));

  it('reads "IX" and "lx" as 1x', () => {
    expect(splitCount('IX Chaos Orb')).toEqual({ count: 1, name: 'Chaos Orb' });
    expect(splitCount('lx Regal Orb')).toEqual({ count: 1, name: 'Regal Orb' });
    expect(splitCount('|x Exalted Orb')).toEqual({ count: 1, name: 'Exalted Orb' });
  });

  it('matches names OCR split or misread', () => {
    expect(lookup('Greater Orb of Au mentation')).toBe('greater-orb-of-augmentation');
    expect(lookup('Chaos 0rb')).toBe('chaos');
    // A pile is its own row kind (a stack of Verisium), not a name of the exchange.
    expect(lookup('Verisium Pile')).toBeUndefined();
    expect(lookup('UUiscovered')).toBeUndefined();
    expect(lookup('Currency Exchange prices from')).toBeUndefined();
  });

  it('finds every row read at 1x', () => {
    expect(summary(ONE_X)).toEqual([
      '1x alch',
      'pile of verisium',
      '1x greater-orb-of-transmutation',
      '1x greater-orb-of-augmentation',
      '1x chaos',
      '2x regal',
      '1x regal',
      '1x exalted',
    ]);
  });

  it('keeps its column at 2x with a stray Exalted Orb tooltip on screen', () => {
    const clean = findRewardList(TWO_X, lookup, (id) => index.groupFor(id));
    const stray = findRewardList([...TWO_X, line(2000, 600, 330, 50, 'Exalted Orb')], lookup, (id) => index.groupFor(id));
    expect(clean.columnX).toBe(1344);
    expect(stray.columnX).toBe(1344);
    expect(stray.rows).toHaveLength(9);
    expect(stray.dropped.map((d) => d.reason)).toEqual(['not lined up with the list']);
  });

  it('keeps rows that picked up a scrap of the frame where the closer read\'s crop ends', () => {
    // Seen live (Dec 18 2026): the 2x read ended just past the list, and two rows came
    // back as "lx Orb of Transmutation x." and "... Rune of Winter ,". The names still
    // matched, but with the scrap in their box they no longer lined up with the list.
    const withScrap = (l: OcrLine, scrap: string): OcrLine => {
      const parts = l.text.split(' ');
      const letters = parts.join('').length;
      const gap = 18;
      const per = (l.width - gap * (parts.length - 1)) / letters;
      let x = l.x;
      const words = parts.map((text) => {
        const w = { text, x, y: l.y, width: text.length * per, height: l.height };
        x += w.width + gap;
        return w;
      });
      words.push({ text: scrap, x: l.x + l.width + 90, y: l.y + 8, width: 16, height: 26 });
      return { ...l, text: `${l.text} ${scrap}`, width: l.width + 106, words };
    };
    const scrapped = TWO_X.map((l) =>
      l.text === 'lx Greater Orb of Transmutation' ? withScrap(l, 'x.') : l.text === 'lx Chaos Orb' ? withScrap(l, ',') : l,
    );
    const r = findRewardList(scrapped, lookup, (id) => index.groupFor(id));
    expect(summary(scrapped)).toEqual(summary(TWO_X));
    expect(r.columnX).toBe(1344);
    expect(r.dropped).toEqual([]);
    expect(r.rows.find((row) => row.id === 'greater-orb-of-transmutation')!.name).toBe('Greater Orb of Transmutation');
  });

  it('keeps all six rows of a real closer read whose crop cut into the frame (Dec 18 2026)', () => {
    // The 2x read of a live check, as saved in screen-check-last.json: the crop ended at x 768, just past
    // the list, and two rows picked up a scrap of the frame there ("," and "x." about 45px on). Before the
    // lines were split at wide gaps, both rows were left out as not lined up and this read lost to the 1x
    // read, where OCR had dropped "Hestra's" and the rune went unpriced.
    const w = (text: string, x: number, y: number, width: number, height: number) => ({ text, x, y, width, height });
    const read = (x: number, y: number, width: number, height: number, text: string, words: ReturnType<typeof w>[]): OcrLine => ({
      text,
      x,
      y,
      width,
      height,
      words,
    });
    const CLOSER = [
      read(275.5, 160.5, 224, 29.5, 'Ruweshape Combim\u00fcou', [w('Ruweshape', 275.5, 162, 95.5, 28), w('Combim\u00fcou', 377, 160.5, 122.5, 24.5)]),
      read(514, 268, 201, 20, 'lx Breath of Aldur', [w('lx', 514, 272, 20, 15.5), w('Breath', 544, 268, 70, 20), w('of', 625, 268, 22.5, 19.5), w('Aldur', 654, 268, 61, 20)]),
      read(353, 327.5, 362.5, 22.5, "lx Courtesan Mannan's Rune of Cruelty", [
        w('lx', 353, 331, 17, 13.5),
        w('Courtesan', 377, 329.5, 92, 15),
        w("Mannan's", 478, 327.5, 86, 17),
        w('Rune', 572.5, 329.5, 44, 15),
        w('of', 623.5, 328, 19.5, 17),
        w('Cruelty', 649, 328, 66.5, 22),
      ]),
      read(356, 388.5, 412, 26.5, "lx Lady Hestra's Rune of Winter ,", [
        w('lx', 356, 393, 20, 15.5),
        w('Lady', 386, 388.5, 49.5, 26.5),
        w("Hestra's", 446, 388.5, 89, 20.5),
        w('Rune', 546, 391, 54.5, 18),
        w('of', 610, 389, 22.5, 19.5),
        w('Winter', 639, 390.5, 77, 18.5),
        w(',', 766, 408, 2, 5.5),
      ]),
      read(483, 453.5, 232, 18.5, 'lx Lesser Stone Rune', [w('lx', 483, 456, 20, 15.5), w('Lesser', 513, 453.5, 66.5, 18.5), w('Stone', 588, 454, 61.5, 18), w('Rune', 660, 454, 55, 17.5)]),
      read(422, 516, 292.5, 24.5, 'lx Lesser Inspiration Rune', [
        w('lx', 422, 519, 20, 15.5),
        w('Lesser', 452, 517, 66.5, 18),
        w('Inspiration', 528, 516, 120, 24.5),
        w('Rune', 660, 517, 54.5, 18),
      ]),
      read(439, 577.5, 326, 20, 'lx Orb of Transmutation x.', [
        w('lx', 439, 582, 20, 15.5),
        w('Orb', 468, 577.5, 39, 20),
        w('of', 517, 578, 22.5, 19.5),
        w('Transmutation', 546, 579, 167, 18.5),
        w('x.', 757, 590, 8, 5.5),
      ]),
    ];
    const r = findRewardList(CLOSER, lookup, (id) => index.groupFor(id));
    expect(r.rows.map((row) => row.id)).toEqual([
      'breath-of-aldur',
      'courtesan-mannans-rune-of-cruelty',
      'lady-hestras-rune-of-winter',
      'lesser-stone-rune',
      'lesser-inspiration-rune',
      'transmute',
    ]);
    expect(r.columnX).toBe(715);
    expect(r.dropped).toEqual([]);
    // Without the words to split at, the two rows reach the scraps and are left out, as the app did.
    const whole = findRewardList(CLOSER.map(({ words: _, ...l }) => l), lookup, (id) => index.groupFor(id));
    expect(whole.rows).toHaveLength(4);
    expect(whole.dropped.map((d) => d.reason)).toEqual(['not lined up with the list', 'not lined up with the list']);
  });

  it('finds all nine rows read at 2x', () => {
    expect(summary(TWO_X)).toEqual([
      '1x alch',
      'pile of verisium',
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

describe('parseGemReward', () => {
  const GEMS: Record<string, string> = { 'conductive runes': 'Conductive Runes', 'fragments of the past': 'Fragments Of The Past', 'concussive runes': 'Concussive Runes' };
  const gemFor = (n: string) => GEMS[n.toLowerCase()];

  it('reads the level and kind of a Runeshape gem row', () => {
    expect(parseGemReward('Skill Level 20: Conductive Runes', gemFor)).toEqual({ name: 'Conductive Runes', level: 20, support: false });
    expect(parseGemReward('Skill: Fragments of the Past', gemFor)).toEqual({ name: 'Fragments Of The Past', support: false });
    expect(parseGemReward('Support: Concussive Runes', gemFor)).toEqual({ name: 'Concussive Runes', support: true });
  });

  it('forgives OCR slips in the prefix', () => {
    expect(parseGemReward('Skill Level 2O; Conductive Runes.', gemFor)).toEqual({ name: 'Conductive Runes', level: 20, support: false });
    expect(parseGemReward('SkiII Level 20 Conductive Runes', gemFor)).toEqual({ name: 'Conductive Runes', level: 20, support: false });
  });

  it('needs a gem after the prefix', () => {
    expect(parseGemReward('Skill: Nothing Real', gemFor)).toBeUndefined();
    expect(parseGemReward('Conductive Runes', gemFor)).toBeUndefined();
    expect(parseGemReward('Skill Level Eternal March lift', gemFor)).toBeUndefined();
  });
});

describe('A live Runeshape Combinations list (Windows OCR of test/fixtures/reveal/runeshape-live.png)', () => {
  const statics = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-static.json'), 'utf8')) as { result: TradeStaticGroup[] };
  const items = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-gems.json'), 'utf8')) as { result: TradeItemGroup[] };
  const index = new StaticIndex(statics.result);
  const bases = new BaseTypeIndex(items.result);
  const idFor = fuzzyNameLookup((n) => index.idFor(n), index.names());
  const gemFor = fuzzyNameLookup((n) => bases.gemFor(n), bases.gemNames());
  const line = (x: number, y: number, width: number, height: number, text: string): OcrLine => ({ text, x, y, width, height });
  // Read at 2x, as the screen check reads a list once it finds one. The
  // screenshot has the old "Not recognised" tags on it; one covered the
  // Eternal March row, which is put back here as the other rows read.
  const TWO_X = [
    line(471, 292, 448, 71, 'Ruweshape Combimüou'),
    line(627, 419, 720, 41, 'Skill Level 20: Conductive Runes'),
    line(813, 545, 533, 51, 'Skill Level 20: Repulsion'),
    line(661, 671, 687, 41, 'Skill Level 20: Frostflame Nova'),
    line(617, 799, 732, 49, 'Skill Level 20: Fragments Of The Past'),
    line(711, 923, 636, 41, 'Skill Level 20: Eternal March'),
    line(677, 1049, 673, 52, 'Skill Level 20: Detonate Living'),
    line(1054, 1175, 294, 40, 'Verisium Pile'),
    line(741, 1304, 606, 48, 'Support: Concussive Runes'),
    line(821, 1427, 526, 41, 'Skill: Conductive Runes'),
    line(1007, 1553, 339, 51, 'Skill: Repulsion'),
    line(855, 1679, 494, 40, 'Skill: Frostflame Nova'),
  ];
  const describeRow = (r: ReturnType<typeof findRewardRows>[number]) =>
    r.gem ? `${r.gem.support ? 'support' : 'skill'} ${r.gem.name}${r.gem.level ? ` lvl ${r.gem.level}` : ''}` : r.pile ? `pile of ${r.id}` : `${r.count}x ${r.id}`;

  it('lists the trade site gems by name', () => {
    expect(bases.gemNames().length).toBeGreaterThan(1000);
    expect(bases.gemFor('fragments of the past')).toBe('Fragments Of The Past');
    expect(bases.gemFor('Verisium')).toBeUndefined();
  });

  it('finds every gem row and the Verisium Pile', () => {
    expect(findRewardRows(TWO_X, idFor, (id) => index.groupFor(id), gemFor).map(describeRow)).toEqual([
      'skill Conductive Runes lvl 20',
      'skill Repulsion lvl 20',
      'skill Frostflame Nova lvl 20',
      'skill Fragments Of The Past lvl 20',
      'skill Eternal March lvl 20',
      'skill Detonate Living lvl 20',
      'pile of verisium',
      'support Concussive Runes',
      'skill Conductive Runes',
      'skill Repulsion',
      'skill Frostflame Nova',
    ]);
  });

  it('boxes a gem row read together with a number by the gem name alone', () => {
    const joined: OcrLine = {
      text: 'Skill Level 20: Repulsion 12',
      x: 813,
      y: 545,
      width: 647,
      height: 51,
      words: [
        { text: 'Skill', x: 813, y: 545, width: 80, height: 41 },
        { text: 'Level', x: 905, y: 545, width: 95, height: 41 },
        { text: '20:', x: 1012, y: 545, width: 50, height: 41 },
        { text: 'Repulsion', x: 1080, y: 545, width: 266, height: 51 },
        { text: '12', x: 1420, y: 547, width: 40, height: 39 },
      ],
    };
    const r = findRewardList(TWO_X.map((l) => (l.y === 545 ? joined : l)), idFor, (id) => index.groupFor(id), gemFor);
    const repulsion = r.rows.find((row) => row.box.y === 545)!;
    expect(repulsion.gem).toEqual({ name: 'Repulsion', level: 20, support: false });
    expect(repulsion.box.x + repulsion.box.width).toBe(1346);
    expect(r.rows).toHaveLength(11);
    expect(r.columnX).toBe(findRewardList(TWO_X, idFor, (id) => index.groupFor(id), gemFor).columnX);
  });

  it('without the gem list, only the pile is known: too little to call it a reward list', () => {
    // Why the list used to fall through to the Well of Souls check ("Not recognised" beside each row).
    // The pile is far below the heading and gives no count, so it can't be a list of one either.
    const r = findRewardList(TWO_X, idFor, (id) => index.groupFor(id));
    expect(r.rows).toEqual([]);
    expect(r.dropped.map((d) => [d.row.name, d.reason])).toEqual([['Verisium Pile', 'a lone match with no count or list heading']]);
  });

  it('prices the pile per Verisium and leaves the gems for the trade site', async () => {
    const market: MarketSource = {
      name: 'poe.ninja',
      price: async (_l, id) => (id === 'verisium' ? { value: 0.0001, primary: 'divine', rates: { exalted: 70 } } : undefined),
      rates: async () => ({ primary: 'divine', rates: { exalted: 70 } }),
      history: async () => undefined,
    };
    const config = { ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, exchangeCurrency: 'divine' } };
    const ctx = { config, league: 'Test', market } as unknown as PricingContext;
    const r = await priceRewardRows(findRewardRows(TWO_X, idFor, (id) => index.groupFor(id), gemFor), ctx);
    const pile = r.rows[6]!;
    expect(pile.each).toBeCloseTo(0.0001);
    expect(pile.total).toBeUndefined();
    expect(r.rows.filter((row) => row.pending)).toHaveLength(10);
    expect(r.best).toBeUndefined();
    // Trade prices are counted in exalted: 1 ex is 1/70 div.
    expect(r.perExalted).toBeCloseTo(1 / 70);
  });
});

describe('A Runeshape Combinations list of one row (Windows OCR of a live 1x read, Dec 18 2026)', () => {
  const statics = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-static.json'), 'utf8')) as { result: TradeStaticGroup[] };
  const items = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-gems.json'), 'utf8')) as { result: TradeItemGroup[] };
  const index = new StaticIndex(statics.result);
  const bases = new BaseTypeIndex(items.result);
  const idFor = fuzzyNameLookup((n) => index.idFor(n), index.names());
  const gemFor = fuzzyNameLookup((n) => bases.gemFor(n), bases.gemNames());
  const groupFor = (id: string) => index.groupFor(id);
  const line = (x: number, y: number, width: number, height: number, text: string): OcrLine => ({ text, x, y, width, height });
  // The panel with one combination, an Omen: the heading, then the row right-aligned in the panel.
  const HEADING = line(243, 145, 225, 22, 'Runeshape Combinations');
  const SAGA = line(505, 250, 178, 25, "1x Olroth's Saga");
  const HUD = [line(940, 160, 270, 30, 'GAME PAUSED'), line(612, 650, 60, 14, 'TERS')];

  it('knows the Omen', () => {
    expect(index.idFor("Olroth's Saga")).toBe('olroths-saga');
  });

  it('prices the lone row under the heading, in a column at its right edge', () => {
    const r = findRewardList([HEADING, SAGA, ...HUD], idFor, groupFor, gemFor);
    expect(r.rows.map((row) => [row.count, row.name, row.id])).toEqual([[1, "Olroth's Saga", 'olroths-saga']]);
    expect(r.side).toBe('right');
    expect(r.columnX).toBe(683);
    expect(r.dropped).toEqual([]);
  });

  it('reads it with a curly apostrophe, a dropped one, or "IX"', () => {
    for (const text of ['1x Olroth\u2019s Saga', 'IX Olroths Saga', 'lx Olroth s Saga']) {
      expect(findRewardList([HEADING, { ...SAGA, text }], idFor, groupFor, gemFor).rows.map((row) => row.id)).toEqual(['olroths-saga']);
    }
  });

  it('reads it at 2x too, with the heading as the title font reads at that size', () => {
    const r = findRewardList([line(486, 290, 450, 44, 'Ruweshape Combimüou'), line(1010, 500, 356, 50, "1x Olroth's Saga")], idFor, groupFor, gemFor);
    expect(r.rows.map((row) => row.id)).toEqual(['olroths-saga']);
    expect(r.columnX).toBe(1366);
  });

  it('a row that gives a count is a list even when the heading is missed', () => {
    expect(findRewardList([SAGA, ...HUD], idFor, groupFor, gemFor).rows.map((row) => row.id)).toEqual(['olroths-saga']);
  });

  it('a lone row with no count counts under the heading only', () => {
    const pile = line(535, 250, 148, 25, 'Verisium Pile');
    expect(findRewardList([HEADING, pile], idFor, groupFor, gemFor).rows.map((row) => row.name)).toEqual(['Verisium Pile']);
    expect(findRewardList([pile], idFor, groupFor, gemFor).rows).toEqual([]);
  });

  it('a lone gem row is a list', () => {
    const r = findRewardList([line(420, 250, 263, 25, 'Skill Level 20: Repulsion')], idFor, groupFor, gemFor);
    expect(r.rows.map((row) => row.gem)).toEqual([{ name: 'Repulsion', level: 20, support: false }]);
  });

  it('a bare item name alone (a tooltip title, a ground label) is no list', () => {
    const r = findRewardList([line(1500, 300, 160, 22, 'Exalted Orb'), ...HUD], idFor, groupFor, gemFor);
    expect(r.rows).toEqual([]);
    expect(r.dropped.map((d) => d.reason)).toEqual(['a lone match with no count or list heading']);
  });

  it('keeps the row and leaves out a stray tooltip title beside it', () => {
    const tooltip = line(1500, 300, 160, 22, 'Exalted Orb');
    const r = findRewardList([SAGA, tooltip], idFor, groupFor, gemFor);
    expect(r.rows.map((row) => row.id)).toEqual(['olroths-saga']);
    expect(r.dropped.map((d) => [d.row.name, d.reason])).toEqual([['Exalted Orb', 'not lined up with the list']]);
    expect(r.columnX).toBe(683);
  });

  it('two counted rows that don\'t line up, and no heading: no telling which is the list', () => {
    const r = findRewardList([SAGA, line(1200, 900, 150, 22, '2x Chaos Orb')], idFor, groupFor, gemFor);
    expect(r.rows).toEqual([]);
    expect(r.dropped.map((d) => d.reason)).toEqual(['no two rows line up', 'no two rows line up']);
  });
});

describe('splitAtGaps', () => {
  const word = (text: string, x: number, width: number) => ({ text, x, y: 100, width, height: 22 });
  const line = (...words: ReturnType<typeof word>[]): OcrLine => {
    const right = Math.max(...words.map((w) => w.x + w.width));
    return { text: words.map((w) => w.text).join(' '), x: words[0]!.x, y: 100, width: right - words[0]!.x, height: 22, words };
  };

  it('keeps a line whose words sit at normal spacing', () => {
    const l = line(word('1x', 500, 20), word('Chaos', 528, 66), word('Orb', 602, 41));
    expect(splitAtGaps(l)).toEqual([l]);
  });

  it('keeps a line without words whole', () => {
    const l: OcrLine = { text: '1x Chaos Orb 1,234', x: 510, y: 284, width: 245, height: 22 };
    expect(splitAtGaps(l)).toEqual([l]);
  });

  it('parts a line at a gap wider than a word height or so', () => {
    const l = line(word('1x', 500, 20), word('Chaos', 528, 66), word('Orb', 602, 41), word('x.', 688, 12));
    expect(splitAtGaps(l).map((p) => [p.text, p.x, p.width])).toEqual([
      ['1x Chaos Orb', 500, 143],
      ['x.', 688, 12],
    ]);
  });
});

describe('A real 8-row Runeshape list whose top row OCR read as "IOX Chaos Orb" (Dec 18 2026, 22:04)', () => {
  const statics = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-static.json'), 'utf8')) as { result: TradeStaticGroup[] };
  const items = JSON.parse(readFileSync(join(__dirname, 'fixtures/live-gems.json'), 'utf8')) as { result: TradeItemGroup[] };
  const index = new StaticIndex(statics.result);
  const bases = new BaseTypeIndex(items.result);
  const idFor = fuzzyNameLookup((n) => index.idFor(n), index.names());
  const gemFor = fuzzyNameLookup((n) => bases.gemFor(n), bases.gemNames());
  const groupFor = (id: string) => index.groupFor(id);
  const line = (x: number, y: number, width: number, height: number, text: string): OcrLine => ({ text, x, y, width, height });
  const word = ([text, x, y, width, height]: [string, number, number, number, number]) => ({ text, x, y, width, height });
  // The closer read as recorded (screen px). Tall rows (runes above the text)
  // are 108 px apart, the short ones below about 60. The crop cut the heading.
  const LIST: OcrLine[] = [
    { ...line(377, 168, 122.5, 17, 'comvmuows'), words: [word(['comvmuows', 377, 168, 122.5, 17])] },
    {
      ...line(556, 268, 158, 20, 'IOX Chaos Orb'),
      words: [word(['IOX', 556, 272, 34, 15.5]), word(['Chaos', 599, 268, 66, 19.5]), word(['Orb', 675, 268, 39, 20])],
    },
    {
      ...line(538, 375.5, 176.5, 26, "lx Olroth's Saga"),
      words: [word(['lx', 538, 380, 20, 15.5]), word(["Olroth's", 567, 375.5, 88, 20.5]), word(['Saga', 665, 377.5, 49.5, 24])],
    },
    line(530.5, 483.5, 184, 26.5, "1x Vorana's Saga"),
    line(532, 591.5, 182.5, 26, "1x Uhtred's Saga"),
    line(523, 699.5, 191.5, 26, "1x Medved's Saga"),
    line(527.5, 757.5, 186.5, 22, "3x Artificer's Orb"),
    line(452, 821, 262.5, 20, '1x Greater Robust Rune'),
    line(447, 883.5, 267.5, 20.5, '1x Greater Resolve Rune'),
  ];

  it('reads a letter O in the count as a 0', () => {
    expect(splitCount('IOX Chaos Orb')).toEqual({ count: 10, name: 'Chaos Orb' });
    expect(splitCount('1O x Exalted Orb')).toEqual({ count: 10, name: 'Exalted Orb' });
    // A lone O is no count.
    expect(splitCount('Ox Chaos Orb')).toEqual({ count: 1, name: 'Ox Chaos Orb' });
  });

  it('prices all eight rows, the 10 Chaos Orbs at the top too, in one column', () => {
    const r = findRewardList(LIST, idFor, groupFor, gemFor);
    expect(r.rows.map((row) => `${row.count}x ${row.id}`)).toEqual([
      '10x chaos',
      '1x olroths-saga',
      '1x voranas-saga',
      '1x uhtreds-saga',
      '1x medveds-saga',
      '3x artificers',
      '1x greater-robust-rune',
      '1x greater-resolve-rune',
    ]);
    expect(r.rows[0]!.box).toEqual({ x: 556, y: 268, width: 158, height: 20 });
    expect(r.columnX).toBe(714.5);
    expect(r.dropped).toEqual([]);
  });
});
