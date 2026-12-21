/**
 * Jewel pictures: the game's art (hotlinked, see core/pob/jewel-art.ts), and
 * jewels drawn as cut gems for when the art can't load (offline): Ruby red,
 * Emerald green, Sapphire blue, Diamond pale; Time-Lost jewels are round cuts
 * with a radius halo; Timeless jewels a bronze hexagon.
 */
import { jewelArt } from '../../core/pob/jewel-art';
import type { JewelColour } from '../../core/pob/jewel-maker';

const NS = 'http://www.w3.org/2000/svg';

const COLOURS: Record<JewelColour, [string, string, string]> = {
  str: ['#ff6a6a', '#c8202c', '#4a070d'],
  dex: ['#7dffb0', '#22a65a', '#073b1c'],
  int: ['#8fb8ff', '#2f63d8', '#0a1a55'],
  all: ['#ffffff', '#b9d4e6', '#4f6f86'],
  timeless: ['#ffd98a', '#b9822e', '#3d260a'],
};

/** A jewel base's colour from its name. */
export function colourOfBase(base: string): JewelColour | undefined {
  if (/Timeless/i.test(base)) return 'timeless';
  if (/Ruby/i.test(base)) return 'str';
  if (/Emerald/i.test(base)) return 'dex';
  if (/Sapphire/i.test(base)) return 'int';
  if (/Diamond/i.test(base)) return 'all';
  return undefined;
}

let uid = 0;

function node<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** A cut gem, 64 units square. */
export function gemArt(colour: JewelColour, opts: { round?: boolean; unique?: boolean } = {}): SVGSVGElement {
  const id = `gem${++uid}`;
  const [light, mid, dark] = COLOURS[colour];
  const svg = node('svg', { viewBox: '0 0 64 64', class: `gem-art gem-${colour}${opts.round ? ' round' : ''}${opts.unique ? ' unique' : ''}`, 'aria-hidden': 'true' });
  const defs = node('defs', {});
  const grad = node('linearGradient', { id: `${id}g`, x1: 0.15, y1: 0.05, x2: 0.85, y2: 0.95 });
  grad.append(node('stop', { offset: '0', 'stop-color': light }), node('stop', { offset: '0.45', 'stop-color': mid }), node('stop', { offset: '1', 'stop-color': dark }));
  const shine = node('radialGradient', { id: `${id}s`, cx: 0.35, cy: 0.3, r: 0.5 });
  shine.append(node('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '0.75' }), node('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }));
  defs.append(grad, shine);
  svg.append(defs);
  const facet = { fill: 'none', stroke: 'rgba(255,255,255,0.35)', 'stroke-width': 0.8 };
  if (colour === 'timeless') {
    const hex = '32,4 56,18 56,46 32,60 8,46 8,18';
    const inner = '32,16 45,24 45,40 32,48 19,40 19,24';
    svg.append(node('polygon', { points: hex, fill: `url(#${id}g)`, stroke: '#2a1a06', 'stroke-width': 1.5 }));
    svg.append(node('polygon', { points: inner, fill: dark, stroke: light, 'stroke-width': 1, opacity: 0.9 }));
    svg.append(node('circle', { cx: 32, cy: 32, r: 5.5, fill: light, opacity: 0.85 }));
    for (const [x1, y1, x2, y2] of [[32, 4, 32, 16], [56, 18, 45, 24], [56, 46, 45, 40], [32, 60, 32, 48], [8, 46, 19, 40], [8, 18, 19, 24]]) {
      svg.append(node('line', { x1: x1!, y1: y1!, x2: x2!, y2: y2!, ...facet }));
    }
  } else if (opts.round) {
    svg.append(node('circle', { cx: 32, cy: 32, r: 29, fill: 'none', stroke: mid, 'stroke-width': 1.2, 'stroke-dasharray': '2 3', opacity: 0.8 }));
    svg.append(node('circle', { cx: 32, cy: 32, r: 22, fill: `url(#${id}g)`, stroke: dark, 'stroke-width': 1.5 }));
    svg.append(node('circle', { cx: 32, cy: 32, r: 11, ...facet }));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      svg.append(node('line', { x1: 32 + 11 * Math.cos(a), y1: 32 + 11 * Math.sin(a), x2: 32 + 22 * Math.cos(a + 0.39), y2: 32 + 22 * Math.sin(a + 0.39), ...facet }));
    }
  } else {
    const outer = '21,6 43,6 58,21 58,43 43,58 21,58 6,43 6,21';
    const table = '25,18 39,18 46,25 46,39 39,46 25,46 18,39 18,25';
    svg.append(node('polygon', { points: outer, fill: `url(#${id}g)`, stroke: dark, 'stroke-width': 1.5 }));
    svg.append(node('polygon', { points: table, ...facet }));
    for (const [x1, y1, x2, y2] of [[21, 6, 25, 18], [43, 6, 39, 18], [58, 21, 46, 25], [58, 43, 46, 39], [43, 58, 39, 46], [21, 58, 25, 46], [6, 43, 18, 39], [6, 21, 18, 25]]) {
      svg.append(node('line', { x1: x1!, y1: y1!, x2: x2!, y2: y2!, ...facet }));
    }
  }
  svg.append(node('ellipse', { cx: 25, cy: 22, rx: 12, ry: 8, fill: `url(#${id}s)` }));
  return svg;
}

/** The gem for a jewel base by name (Time-Lost ones round), or undefined for something else. */
export function gemForBase(base: string, unique = false): SVGSVGElement | undefined {
  const colour = colourOfBase(base);
  return colour ? gemArt(colour, { round: /Time-Lost/i.test(base), unique }) : undefined;
}

/**
 * A jewel's picture: the game's art for it (a unique's own, else its base's),
 * falling back to the drawn gem if the picture can't load.
 */
export function jewelPicture(base: string, opts: { name?: string; unique?: boolean } = {}): Element | undefined {
  const url = jewelArt(base, opts.name, opts.unique ? 'Unique' : 'Rare');
  const gem = () => gemForBase(base, opts.unique);
  if (!url) return gem();
  const img = document.createElement('img');
  img.className = `gem-art gem-img${opts.unique ? ' unique' : ''}`;
  img.src = url;
  img.alt = '';
  img.draggable = false;
  img.addEventListener('error', () => {
    const g = gem();
    if (g) img.replaceWith(g);
    else img.remove();
  });
  return img;
}
