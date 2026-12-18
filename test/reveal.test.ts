import { describe, expect, it } from 'vitest';
import { bundledModDatabase } from '../src/core/mods/load';
import { cleanOcr, groupRevealOptions, matchRevealOptions, splitLinesByRects, type OcrLine } from '../src/core/mods/reveal';

const L = (text: string, y: number, x = 400, width = 600): OcrLine => ({ text, x, y, width, height: 24 });

/** A real Well of Souls screenshot: a sceptre with three "Allies in your Presence" options. */
const SCEPTRE = [
  L('THE WELL OF SOULS', 285),
  L('ALLIES IN YOUR PRESENCE DEAL 18 TO 28 ADDED ATTACK FIRE', 684),
  L('DAMAGE', 714, 672, 89),
  L('ALLIES IN YOUR PRESENCE DEAL 2 TO 4 ADDED ATTACK', 792),
  L('PHYSICAL DAMAGE', 822, 619, 194),
  L('ALLIES IN YOUR PRESENCE DEAL 51% INCREASED DAMAGE', 915),
  L('CONFIRM', 1006),
];

describe('groupRevealOptions', () => {
  it('joins wrapped lines into options and drops the screen chrome', () => {
    const options = groupRevealOptions(SCEPTRE);
    expect(options.map((o) => o.text)).toEqual([
      'ALLIES IN YOUR PRESENCE DEAL 18 TO 28 ADDED ATTACK FIRE DAMAGE',
      'ALLIES IN YOUR PRESENCE DEAL 2 TO 4 ADDED ATTACK PHYSICAL DAMAGE',
      'ALLIES IN YOUR PRESENCE DEAL 51% INCREASED DAMAGE',
    ]);
    expect(options[0]!.box).toEqual({ x: 400, y: 684, width: 600, height: 54 });
  });
});

describe('cleanOcr', () => {
  it('fixes letters read in place of digits', () => {
    expect(cleanOcr('deal 5l % increased damage')).toBe('deal 51% increased damage');
    expect(cleanOcr('+1O to Strength')).toBe('+10 to Strength');
  });
});

describe('matchRevealOptions', () => {
  const db = bundledModDatabase();

  it('tiers the sceptre options, guessing the base from them', () => {
    const r = matchRevealOptions(db, groupRevealOptions(SCEPTRE));
    expect(r.baseGuessed).toBe(true);
    expect(r.baseLabel).toBe('Sceptre');
    expect(r.options.map((o) => [o.tier, o.tierMax, o.tierCount, o.status])).toEqual([
      [3, undefined, 9, 'matched'],
      [8, 9, 9, 'matched'], // 2 to 4 fits both of the two lowest tiers
      [6, undefined, 8, 'matched'],
    ]);
    expect(r.options[0]!.rollPercent).toBe(42);
  });

  it('uses the item you last checked when the options fit it', () => {
    const r = matchRevealOptions(db, groupRevealOptions(SCEPTRE), { baseType: 'Rattling Sceptre', itemClass: 'Sceptres' });
    expect(r.baseGuessed).toBe(false);
    expect(r.baseLabel).toBe('Rattling Sceptre');
  });

  it('still matches text the OCR got slightly wrong', () => {
    const r = matchRevealOptions(db, [{ text: 'ALLIES IN YOUR PRESENCE DEAL 5l% INCREASEO DAMAGE', box: { x: 0, y: 0, width: 1, height: 1 } }]);
    expect(r.options[0]).toMatchObject({ tier: 6, tierCount: 8, status: 'fuzzy' });
  });

  it('tags abyss lord mods', () => {
    const r = matchRevealOptions(db, [{ text: '+15% to Lightning and Chaos Resistances', box: { x: 0, y: 0, width: 1, height: 1 } }]);
    expect(r.options[0]).toMatchObject({ lord: 'Ulaman', desecratedOnly: true, tier: 1, tierCount: 1 });
  });

  it('marks text it cannot place', () => {
    const r = matchRevealOptions(db, [{ text: 'Grants a shiny pony', box: { x: 0, y: 0, width: 1, height: 1 } }]);
    expect(r.options[0]!.status).toBe('unknown');
  });
});

describe('splitLinesByRects', () => {
  // The price overlay over the right of the screen, as the screen check sees the app's own windows.
  const overlay = { x: 1000, y: 0, width: 600, height: 1000 };

  it('leaves out lines whose centre is inside one of the windows', () => {
    const inside = L('Exalted Orb', 300, 1100, 160);
    const outside = L('2x Exalted Orb', 300, 495, 160);
    // Reaches into the window, but its centre is outside: the game's text.
    const edge = L('1x Greater Orb of Transmutation', 400, 700, 366);
    const { kept, covered } = splitLinesByRects([inside, outside, edge], [overlay]);
    expect(kept).toEqual([outside, edge]);
    expect(covered).toEqual([inside]);
  });

  it('keeps every line with no windows on screen', () => {
    const lines = SCEPTRE;
    expect(splitLinesByRects(lines, []).kept).toEqual(lines);
    expect(splitLinesByRects(lines, [{ x: 0, y: 2000, width: 100, height: 100 }]).covered).toEqual([]);
  });
});
