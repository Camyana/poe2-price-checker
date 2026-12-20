import { describe, expect, it } from 'vitest';
import { findRumourPanel, matchRumour, RUMOURS } from '../src/core/expedition/rumours';
import type { OcrLine } from '../src/core/mods/reveal';

const line = (text: string, x: number, y: number, width: number, height: number): OcrLine => ({ text, x, y, width, height });

/**
 * Windows OCR of a real Uncharted Waters panel (Dec 20 2026), read off a
 * whole 2560x1440 screen: the plain-font lines read cleanly, the
 * handwritten rumours ("It's dry at least...", "Origin of the fall...",
 * "End of the circle...") don't.
 */
const PANEL: OcrLine[] = [
  line('UNCHARTED WATERS', 1114, 526, 330, 27),
  line('USE A LOGBOOK TO CHART THE AREA', 1097, 582, 366, 19),
  line('ISLAND RUMOURS', 1183, 626, 196, 22),
  line('Its at least...', 1189, 671, 179, 25),
  line('OriQiw of fall...', 1181, 716, 195, 31),
  line('Ebd of die circle...', 1185, 767, 187, 29),
  line('REQUIRES:', 1217, 822, 125, 26),
  line('Expedition Logbook', 1187, 864, 235, 27),
];

/** The same panel read at twice the size: the middle row lost all but its last word. */
const PANEL_2X: OcrLine[] = [
  line('UNCHARTED WATERS', 228, 51, 660, 55),
  line('USE A LOGBOOKJO CHART THE AREA', 192, 164, 734, 44),
  line('ISLAND RUMOURS', 366, 252, 392, 43),
  line('Its at least...', 377, 342, 358, 49),
  line('fall...', 636, 432, 116, 59),
  line('Ebd of doe circle...', 370, 534, 374, 59),
  line('REQUIRES:', 435, 644, 249, 52),
  line('Expedition Logbook', 374, 728, 470, 55),
];

const named = (text: string) => RUMOURS.find((r) => r.text === text);

describe('matchRumour', () => {
  it('matches every rumour by its own words', () => {
    for (const r of RUMOURS) expect(matchRumour(`${r.text}...`).rumour).toBe(r);
  });

  it('matches what Windows OCR made of the handwriting', () => {
    expect(matchRumour('Its at least...').rumour?.text).toBe("It's Dry at Least");
    expect(matchRumour('OriQiw of fall...').rumour?.text).toBe('Origin of the Fall');
    expect(matchRumour('Eu( of doe circle...').rumour?.text).toBe('End of the Circle');
    expect(matchRumour('Ebd of die circle...').rumour?.text).toBe('End of the Circle');
  });

  it('falls back to the last word, and lists every rumour it could be', () => {
    expect(matchRumour('xq circle...')).toEqual({ rumour: named('End of the Circle'), guessed: true });
    const fall = matchRumour('fall...');
    expect(fall.rumour).toBeUndefined();
    expect(fall.maybe?.map((r) => r.text)).toEqual(['Origin of the Fall', 'The Last to Fall']);
  });

  it('matches nothing in the panel\'s other text', () => {
    for (const text of ['UNCHARTED WATERS', 'USE A LOGBOOK TO CHART THE AREA', 'REQUIRES:', 'Expedition Logbook', 'Waystone (Tier 15)', 'Kingsmarch']) {
      expect(matchRumour(text)).toEqual({});
    }
  });
});

describe('findRumourPanel', () => {
  it('reads the rows under the heading, down to "Requires"', () => {
    const panel = findRumourPanel(PANEL)!;
    expect(panel.rows.map((r) => r.rumour?.text)).toEqual(["It's Dry at Least", 'Origin of the Fall', 'End of the Circle']);
    expect(panel.rows[1]!.box).toEqual({ x: 1181, y: 716, width: 195, height: 31 });
    // The panel's widest text, "USE A LOGBOOK...", sets its edges.
    expect(panel.left).toBe(1097);
    expect(panel.right).toBe(1097 + 366);
  });

  it('keeps a row it can only half read, with the rumours it could be', () => {
    const panel = findRumourPanel(PANEL_2X)!;
    expect(panel.rows).toHaveLength(3);
    expect(panel.rows[1]!.rumour).toBeUndefined();
    expect(panel.rows[1]!.maybe?.map((r) => r.reward)).toEqual(['Olroth boss', 'Vorana boss']);
    expect(panel.rows[2]!.rumour?.text).toBe('End of the Circle');
  });

  it('anchors on the title when the heading is misread', () => {
    const lines = PANEL.map((l) => (l.text === 'ISLAND RUMOURS' ? { ...l, text: 'ISL4ND' } : l));
    const panel = findRumourPanel(lines)!;
    expect(panel.rows.map((r) => r.rumour?.text)).toEqual(["It's Dry at Least", 'Origin of the Fall', 'End of the Circle']);
  });

  it('takes two rumours centred one under the other with no heading read', () => {
    const lines = PANEL.filter((l) => !/RUMOURS|WATERS/.test(l.text));
    expect(findRumourPanel(lines)!.rows.map((r) => r.rumour?.text)).toEqual(["It's Dry at Least", 'Origin of the Fall', 'End of the Circle']);
  });

  it('finds no panel in other screens', () => {
    expect(findRumourPanel([line('2x Exalted Orb', 700, 300, 160, 22), line('Verisium Pile', 714, 363, 146, 22)])).toBeUndefined();
    // One stray rumour-like line alone is not a list.
    expect(findRumourPanel([line('Almost Paradise', 700, 300, 160, 22)])).toBeUndefined();
    expect(findRumourPanel([])).toBeUndefined();
  });
});
