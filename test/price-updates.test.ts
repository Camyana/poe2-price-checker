import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  blocks,
  DEFAULT_TIER_PRICES,
  DEFAULT_UPDATE_HOURS,
  dueFilters,
  gambles,
  nextUpdateAt,
  parseFilter,
  readPriceUpdateSettings,
  retierText,
  runPriceUpdate,
  serializeFilter,
  setGambles,
  updateHours,
  withoutGenerated,
  type PriceUpdateJob,
  type TierPriceData,
  type TtsSettings,
} from '../src/core/filter';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 28, 12);

const FILTER = [
  'Show # $type->currency $tier->s !apex_stier',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Mirror of Kalandra"',
  '\tSetFontSize 45',
  '\tPlayAlertSound 6 300',
  '',
  'Show # $type->currency $tier->c !currency_c',
  '\tClass == "Stackable Currency"',
  '\tBaseType == "Divine Orb" "Regal Orb"',
  '\tSetFontSize 40',
  '\tPlayAlertSound 2 300',
  '',
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Assassin Garb"',
  '\tSetFontSize 45',
  '',
  'Show # $type->uniques $tier->t3 !uniques_b',
  '\tRarity Unique',
  '\tBaseType == "Lamellar Mail"',
  '\tSetFontSize 42',
  '',
  'Show # $type->uniques $tier->hideable !uniques_c',
  '\tRarity Unique',
  '\tBaseType == "Torn Gloves"',
  '\tSetFontSize 40',
  '',
].join('\r\n');

const data: TierPriceData = {
  exaltedPerDivine: 200,
  chaosPerDivine: 25,
  items: [
    { name: 'Mirror of Kalandra', type: 'Currency', exalted: 100_000 },
    { name: 'Divine Orb', type: 'Currency', exalted: 200 },
    { name: 'Regal Orb', type: 'Currency', exalted: 1.5 },
  ],
  bases: [],
  uniquePrices: [
    { base: 'Assassin Garb', name: "Cospri's Will", value: 0.0155, listings: 2676 },
    { base: 'Lamellar Mail', name: 'The Fallen Formation', value: 30, listings: 249 },
  ],
};

const silent: TtsSettings = { offFor: [], muted: [] };
const job = (over: Partial<PriceUpdateJob> = {}): PriceUpdateJob => ({
  text: FILTER,
  fileName: 'My filter.filter',
  data,
  picks: { prices: DEFAULT_TIER_PRICES, keep: [], keepUniques: [] },
  tts: { settings: silent, files: [], packs: [] },
  catalog: [],
  ...over,
});

const basesOf = (text: string, type: string, tier: string) =>
  blocks(parseFilter(withoutGenerated(text))).find((b) => b.type === type && b.tier === tier)?.lines.find((l) => l.keyword === 'BaseType')?.values;

describe('an automatic price update', () => {
  it('re-tiers currency and uniques by price', () => {
    const result = runPriceUpdate(job());
    expect(result).toMatchObject({ currency: 1, uniques: 2, fixed: 0 });
    expect(basesOf(result.text!, 'currency', 's')).toEqual(['Divine Orb', 'Mirror of Kalandra']);
    expect(basesOf(result.text!, 'currency', 'c')).toEqual(['Regal Orb']);
    expect(basesOf(result.text!, 'uniques', 't1')).toEqual(['Lamellar Mail']);
    expect(basesOf(result.text!, 'uniques', 'hideable')).toEqual(['Assassin Garb', 'Torn Gloves']);
    expect(retierText(result)).toBe('1 item and 2 uniques changed tier');
  });

  it("keeps the player's gamble bases in step too", () => {
    const uniquePrices = [
      ...data.uniquePrices,
      { base: 'Heavy Belt', name: 'Headhunter', value: 294, listings: 357 },
      { base: 'Tribal Mask', name: 'The Vertex', value: 0.5, listings: 100 },
    ];
    const doc = parseFilter(runPriceUpdate(job()).text!);
    setGambles(doc, gambles([{ base: 'Tribal Mask', name: 'The Vertex', value: 8, listings: 100 }]), { min: { amount: 1, unit: 'divine' }, always: [], never: [] }, data);
    const text = serializeFilter(doc);
    expect(basesOf(text, 'chancing', 'gamble')).toEqual(['Tribal Mask']);
    const result = runPriceUpdate(job({ text, data: { ...data, uniquePrices } }));
    expect(basesOf(result.text!, 'chancing', 'gamble')).toEqual(['Heavy Belt']);
    expect(result).toMatchObject({ currency: 0, uniques: 0, gambles: 2 });
    expect(retierText(result)).toBe('2 gamble bases changed');
    expect(retierText({ ...result, currency: 3 })).toBe('3 items changed tier, 2 gamble bases changed');
  });

  it('writes nothing when the tiers match, so a second update leaves the file alone', () => {
    const { text } = runPriceUpdate(job());
    const again = runPriceUpdate(job({ text }));
    expect(again.text).toBeUndefined();
    expect(retierText(again)).toBeUndefined();
  });

  it('leaves locked items and unique bases where they are', () => {
    const picks = { prices: DEFAULT_TIER_PRICES, keep: ['Divine Orb'], keepUniques: ['Lamellar Mail', 'Assassin Garb'] };
    expect(runPriceUpdate(job({ picks })).text).toBeUndefined();
  });

  it("goes by the player's own tier prices", () => {
    const prices = { ...DEFAULT_TIER_PRICES, s: { amount: 2, unit: 'divine' as const } };
    const result = runPriceUpdate(job({ picks: { prices, keep: [], keepUniques: [] } }));
    // No A or B tier here: below S the next one down that shows is C, where it is.
    expect(result.currency).toBe(0);
  });

  it('writes the spoken names again, for the tiers items are in now', () => {
    const tts = { settings: silent, files: ['Divine Orb.mp3'], packs: [] };
    const catalog = [{ name: 'Divine Orb', category: 'Currency' }];
    const spoken = (text: string) => blocks(parseFilter(text)).filter((b) => b.headerComment?.includes('[SAY] Divine Orb'));
    const result = runPriceUpdate(job({ tts, catalog }));
    expect(spoken(result.text!)).toHaveLength(1);
    // A copy of the S rule now: its size, with the clip for a sound.
    expect(spoken(result.text!)[0]!.lines.map((l) => [l.keyword, ...l.values].join(' '))).toEqual(
      expect.arrayContaining(['SetFontSize 45', 'CustomAlertSound Divine Orb.mp3 300']),
    );
    // Without the trade site's list names could go missing: better no update.
    expect(() => runPriceUpdate(job({ tts }))).toThrow(/item list/);
    // Names switched off for this filter don't need it.
    expect(spoken(runPriceUpdate(job({ tts: { ...tts, settings: { offFor: ['My filter.filter'], muted: [] } } })).text!)).toHaveLength(0);
  });

  it('names the voice pack whose clips the filter plays', () => {
    const packs = [{ id: 'arena', name: 'Arena', blurb: '', order: 0, files: ['Divine Orb.wav'], preview: {} }];
    const result = runPriceUpdate(job({ tts: { settings: silent, files: [], packs }, catalog: [{ name: 'Divine Orb', category: 'Currency' }] }));
    expect(result.pack).toEqual({ id: 'arena', scale: 'full' });
    expect(result.text).toContain('"voices/arena/Divine Orb.wav"');
  });

  it('does nothing without a rate to work out tier prices in', () => {
    expect(() => runPriceUpdate(job({ data: { ...data, exaltedPerDivine: undefined } }))).toThrow(/rate/);
  });

  it("changes nothing but tiers in a filter like NeverSink's", () => {
    const text = readFileSync('test/fixtures/filters/currency-tiers.filter', 'utf8');
    const result = runPriceUpdate(job({ text }));
    const shape = (t: string) => blocks(parseFilter(t)).map((b) => [b.visibility, b.headerComment, b.lines.filter((l) => l.keyword !== 'BaseType' && l.keyword !== 'Class').length]);
    expect(result.text).toBeDefined();
    expect(shape(result.text!)).toEqual(shape(text));
  });
});

describe('when updates are due', () => {
  const settings = (last: Record<string, unknown>, hours = 6) => readPriceUpdateSettings({ hours, filters: ['a.filter', 'b.filter'], last });

  it('at once for a filter that never had one, then every so many hours', () => {
    const s = settings({ 'a.filter': { at: NOW - 6 * HOUR + 1 } });
    expect(dueFilters(s, NOW)).toEqual(['b.filter']);
    expect(dueFilters(s, NOW + 1)).toEqual(['a.filter', 'b.filter']);
  });

  it('tries again a quarter of an hour after a failure', () => {
    const run = { currency: 0, uniques: 0, gambles: 0, fixed: 0, at: NOW - 30 * HOUR, failedAt: NOW, problem: 'offline' };
    expect(nextUpdateAt(run, 6)).toBe(NOW + HOUR / 4);
  });

  it('when the clock was put back', () => {
    expect(dueFilters(settings({ 'a.filter': { at: NOW + HOUR }, 'b.filter': { at: NOW } }), NOW)).toEqual(['a.filter']);
  });
});

describe('the saved settings', () => {
  it('start with nothing switched on', () => {
    for (const raw of [undefined, null, {}, [], 'x', { hours: 'often', filters: 3, picks: 1, last: [] }]) {
      expect(readPriceUpdateSettings(raw)).toEqual({
        hours: DEFAULT_UPDATE_HOURS,
        filters: [],
        picks: { prices: DEFAULT_TIER_PRICES, keep: [], keepUniques: [] },
        last: {},
      });
    }
  });

  it('come back as they were written', () => {
    const s = {
      hours: 3,
      filters: ['a.filter'],
      picks: { prices: { ...DEFAULT_TIER_PRICES, s: { amount: 2, unit: 'chaos' as const } }, keep: ['Divine Orb'], keepUniques: ['Silk Robe'] },
      last: { 'a.filter': { at: NOW, currency: 2, uniques: 1, gambles: 0, fixed: 0, failedAt: NOW + 1, problem: 'offline' } },
    };
    expect(readPriceUpdateSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('keep the hours whole and within reason', () => {
    expect([0, 0.4, 2.6, 5000].map(updateHours)).toEqual([1, 1, 3, 168]);
    expect(updateHours(Number.NaN)).toBeUndefined();
  });
});
