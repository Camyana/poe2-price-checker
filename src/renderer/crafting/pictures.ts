/**
 * The simple view's pictures: a stat's icon, the item itself, small drawings
 * of what an orb does to an item, and keys to press.
 */
import { lineLook, MOST_PIPS, statLook, type Affix, type CraftItem, type Effect, type StatLook } from '../../core/crafting';
import { itemArt } from '../../core/pob/item-art';
import { jewelArt } from '../../core/pob/jewel-art';
import { button, el, type Child } from './dom';
import { shape } from './glyphs';

/** An image that gives way to `instead` when it can't be had, such as offline. */
function image(src: string | undefined, instead: () => Node): Node {
  if (!src) return instead();
  const img = el('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'sync';
  img.addEventListener('error', () => img.replaceWith(instead()));
  img.src = src;
  return img;
}

/** A stat's picture; a hybrid has its other half in the corner. */
export function statIcon({ icon, icon2, name, group }: StatLook): HTMLElement {
  const letter = () => el('span', 'stat-letter', name.replace(/^\W+/, '')[0] ?? '');
  const main = el('span', `stat-icon group-${group}`, image(icon, letter));
  if (icon2) main.append(el('span', 'stat-icon-2', image(icon2, () => el('span'))));
  return main;
}

/** How a modifier on an item looks; one still hidden has no look yet. */
export function affixLook(affix: Affix): StatLook | undefined {
  if (affix.pending) return undefined;
  return affix.mod ? statLook(affix.mod) : affix.text?.[0] ? lineLook(affix.text[0]) : undefined;
}

/** The item as it looks in the inventory, in the colour of its rarity. */
export function itemPicture({ base, rarity }: Pick<CraftItem, 'base' | 'rarity'>): HTMLElement {
  return el('span', `item-picture is-${rarity}`, image(itemArt(base) ?? jewelArt(base), () => el('span')));
}

/** One to five bars for how good a modifier's tier is. */
export function gauge(count: number, title: string): HTMLElement {
  const g = el('span', `gauge${count === MOST_PIPS ? ' top' : count > 2 ? ' fine' : ''}`, ...Array.from({ length: MOST_PIPS }, (_, i) => el('i', i < count ? 'on' : '')));
  g.title = title;
  g.setAttribute('role', 'img');
  g.setAttribute('aria-label', title);
  return g;
}

/** Bars like a phone's signal: more for a better grade. */
export const bars = (count: number): HTMLElement => el('span', 'bars', ...[1, 2, 3].map((n) => el('i', n <= count ? 'on' : '')));

/** "Ctrl+T" as two keys. */
export const keys = (hotkey: string): HTMLElement => el('span', 'keys', ...hotkey.split('+').map((k) => el('kbd', '', k)));

export const undoIcon = () => shape('line-icon', 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11');
export const lockIcon = () => shape('line-icon', 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3');
export const crossIcon = () => shape('line-icon', 'M6 6l12 12M18 6L6 18');
export const swapIcon = () => shape('line-icon', 'M4 9h14l-4-4M20 15H6l4 4');
export const diceIcon = () => shape('line-icon', 'M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01');
export const checkIcon = () => shape('line-icon', 'M5 12.5l4.5 4.5L19 7.5');
export const plusIcon = () => shape('line-icon', 'M12 5v14M5 12h14');
export const searchIcon = () => shape('line-icon', 'M10.5 17a6.5 6.5 0 1 0 0-13a6.5 6.5 0 0 0 0 13zM15.5 15.5L20.5 20.5');

// ---------------------------------------------------------------- what an orb does

const NS = 'http://www.w3.org/2000/svg';
type Line = 'old' | 'new' | 'gone' | 'locked' | 'moved' | 'empty';
type Card = ['white' | 'blue' | 'yellow' | 'red', Line[]];

const BEFORE_AFTER: Record<Effect, (adds: number, blue: boolean) => [Card, Card]> = {
  blue: () => [['white', []], ['blue', ['new']]],
  yellow: (adds, blue) =>
    adds > 1 ? [[blue ? 'blue' : 'white', blue ? ['gone'] : []], ['yellow', ['new', 'new', 'new', 'new']]] : [['blue', ['old', 'old']], ['yellow', ['old', 'old', 'new']]],
  add: (_, blue) => (blue ? [['blue', ['old']], ['blue', ['old', 'new']]] : [['yellow', ['old', 'old', 'old']], ['yellow', ['old', 'old', 'old', 'new']]]),
  swap: () => [['yellow', ['old', 'gone', 'old', 'old']], ['yellow', ['old', 'new', 'old', 'old']]],
  remove: () => [['yellow', ['old', 'gone', 'old', 'old']], ['yellow', ['old', 'empty', 'old', 'old']]],
  reroll: () => [['yellow', ['old', 'old', 'old', 'old']], ['yellow', ['moved', 'moved', 'moved', 'moved']]],
  lock: () => [['yellow', ['old', 'old', 'old', 'old']], ['yellow', ['old', 'locked', 'old', 'old']]],
  corrupt: () => [['yellow', ['old', 'old', 'old', 'old']], ['red', []]],
};
const WIDTHS = [26, 20, 28, 17];
const MOVED = [18, 27, 22, 25];

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function drawCard(x: number, [tone, lines]: Card, unknown: boolean): SVGElement {
  const g = svg('g', { transform: `translate(${x} 0)`, class: `mini mini-${tone}` });
  g.append(svg('rect', { class: 'mini-card', x: 1, y: 1, width: 38, height: 46, rx: 3 }), svg('rect', { class: 'mini-head', x: 1, y: 1, width: 38, height: 9, rx: 3 }));
  lines.forEach((kind, i) => {
    const y = 16.5 + i * 7.6;
    const width = (kind === 'moved' ? MOVED : WIDTHS)[i]!;
    g.append(svg('path', { class: `mini-line is-${kind}`, d: `M6 ${y}h${width}` }));
    if (kind === 'gone') g.append(svg('path', { class: 'mini-cross', d: `M${width / 2 + 2} ${y - 3}l6 6m0 -6l-6 6` }));
  });
  if (unknown) {
    const text = svg('text', { class: 'mini-unknown', x: 20, y: 36, 'text-anchor': 'middle' });
    text.textContent = '?';
    g.append(text);
  }
  return g;
}

/** An item before and after, its lines drawn small: green for new, red for gone, gold for locked. */
export function beforeAfter(effect: Effect, adds: number, blue: boolean): SVGSVGElement {
  const [before, after] = BEFORE_AFTER[effect](adds, blue);
  const out = svg('svg', { viewBox: '0 0 116 48', class: 'before-after', 'aria-hidden': 'true' });
  out.append(drawCard(0, before, false), svg('path', { class: 'mini-arrow', d: 'M48 24h18m-6 -6l6 6l-6 6' }), drawCard(76, after, effect === 'corrupt'));
  return out;
}

/** A button of a picture and a word or two. */
export function pictured(cls: string, run: () => void, picture: Node, label: string, ...more: Child[]): HTMLButtonElement {
  return button(cls, run, picture, el('span', 'label', label), ...more);
}
