/**
 * The runes a hidden desecrated modifier shows until the Well of Souls
 * reveals it. The game writes them in a font of its own; these are drawn here
 * in its manner (square, worn, green burning to yellow at the foot), as the
 * app ships none of the game's files.
 */
const NS = 'http://www.w3.org/2000/svg';

/** Each on a grid 8 wide and 10 tall. */
const GLYPHS = {
  gate: 'M1.2 1.2H6.8V8.8H1.2Z',
  tomb: 'M1.2 1.2H6.8V8.8H1.2Z M3.2 1.2V4 M4.9 1.2V4',
  eye: 'M1.2 1.2H6.8V8.8H1.2Z M3.3 3.6H4.8V6.3H3.3Z',
  hook: 'M1.2 4.8V1.2H6.6V8.8H4.4',
  ribs: 'M1.4 1V9 M1.4 2H6.6 M1.4 4.2H5.6 M1.4 6.4H6.6 M1.4 8.7H6.8',
  jaw: 'M6.8 1.2H1.2V8.8H6.6 M3.2 5.4L6.8 4',
  cup: 'M1.2 3V8.8H6.8V1.4 M2.4 6.3H5 M3.4 1.4V3.6 M4.8 3.2V4.4',
  gem: 'M4 1.4L7.2 5L4 8.6L0.8 5Z',
  scar: 'M1 8.8L6.9 1.4 M1.4 1.8V2.4 M6.6 8.2V8.8',
  fang: 'M4.6 1.4L1.2 5L4.6 8.6 M6.8 2V8',
  wedge: 'M1.2 1V8.8H7L1.6 3.4 M3 6.9H4.4',
  claw: 'M1.2 1.2V8.8H7 M6.8 3.6V6 M4.2 5.6V6.4',
} as const;
type Glyph = keyof typeof GLYPHS;

/** What is hidden never shows, so there is one text for each side. */
const WORDS: Record<'P' | 'S', Glyph[][]> = {
  P: [['gate', 'hook', 'ribs', 'jaw'], ['cup', 'gem', 'eye', 'scar']],
  S: [['tomb', 'gate', 'eye', 'scar'], ['gate', 'wedge', 'fang', 'gem'], ['eye', 'claw', 'ribs', 'jaw']],
};
const STEP = 9.1;
const SPACE = 5.4;

function draw(words: readonly (readonly Glyph[])[], label: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.classList.add('glyphs');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const ink = document.createElementNS(NS, 'g');
  ink.setAttribute('filter', 'url(#abyss-worn)');
  let x = 0;
  for (const word of words) {
    for (const glyph of word) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', GLYPHS[glyph]);
      path.setAttribute('transform', `translate(${x} 0)`);
      ink.append(path);
      x += STEP;
    }
    x += SPACE;
  }
  svg.setAttribute('viewBox', `-1 -1 ${(x - SPACE + 1.4).toFixed(1)} 12`);
  svg.append(ink);
  return svg;
}

export const hiddenGlyphs = (side: 'P' | 'S', label: string) => draw(WORDS[side], label);

/** One rune, for the Well of Souls itself. */
export const wellGlyph = () => draw([['eye']], 'Well of Souls');

export function shape(cls: string, d: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.classList.add(cls);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

/** The Reforging Bench has no item art: an anvil. */
export const anvil = () => shape('anvil', 'M2 7.5h5V6h15v2.2c-3.6.3-6 1.9-6.6 4.3l.4 2.5H18v3H7v-3h2.2l.4-2.5C5.4 12.3 2.5 10.6 2 7.5Z');

/** What the player sets by hand. */
export const pencil = () => shape('pencil', 'M4 16.5 15.2 5.3l3.5 3.5L7.5 20H4ZM16.6 3.9l1.3-1.3a1.4 1.4 0 0 1 2 0l1.5 1.5a1.4 1.4 0 0 1 0 2l-1.3 1.3Z');

/** The cheapest way: a trail from one point to the next. */
export const trail = () =>
  shape('trail', 'M5 21a3 3 0 1 1 2.8-4.1h6.7a2.3 2.3 0 0 0 0-4.6h-5a4.4 4.4 0 0 1 0-8.8h4.6V1.2L20 4.7l-5.9 3.5V5.9H9.5a2 2 0 0 0 0 4h5a4.7 4.7 0 0 1 0 9.4H7.8A3 3 0 0 1 5 21Z');

/** Ways compared: bars, best first. */
export const ranking = () => shape('ranking', 'M3 4h18v4H3ZM3 10h12v4H3ZM3 16h7v4H3Z');
