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
  rewardColumnX,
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
    expect(findRewardRows(TWO_X, idFor, (id) => index.groupFor(id)).filter(isKnownRow)).toHaveLength(1);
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
