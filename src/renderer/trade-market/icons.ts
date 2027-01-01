/**
 * Small line drawings for the simple views: what a number, a button or a
 * step is about, so its words can be few. 24 x 24, drawn in the text's
 * colour.
 */
export type IconName =
  | 'sword' | 'shield' | 'fire' | 'cold' | 'lightning' | 'chaos' | 'str' | 'dex' | 'int' | 'spirit' | 'socket' | 'slot'
  | 'build' | 'gem' | 'tree' | 'swap' | 'up' | 'down' | 'equal' | 'check' | 'alert' | 'search' | 'pen' | 'undo' | 'plus' | 'cross'
  | 'refresh' | 'globe' | 'link' | 'folder' | 'people' | 'coins' | 'back' | 'paste' | 'rune' | 'list'
  | 'heart' | 'helm' | 'target' | 'speed';

const PATHS: Record<IconName, string[]> = {
  heart: ['M12 20C6.5 16 4 12.8 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 3.5-2.5 6.7-8 10.7z'],
  helm: ['M5 19v-7a7 7 0 0 1 14 0v7h-5v-6h-4v6z', 'M12 5V2.8'],
  target: ['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M12 2.5v5', 'M12 16.5v5', 'M2.5 12h5', 'M16.5 12h5'],
  speed: ['M4 7l5 5-5 5', 'M10 7l5 5-5 5', 'M16 7l5 5-5 5'],
  sword: ['M20 4 9.5 14.5', 'M20 4l-1.2 4.6-8 7.4-1.6-1.6 7-7.8z', 'M6 12.5l5.5 5.5', 'M8 16.5 4 20.5'],
  shield: ['M12 3 5 5.8v5.4c0 4.4 2.9 7.7 7 9.8 4.1-2.1 7-5.4 7-9.8V5.8z', 'M12 3v18'],
  fire: ['M12 3c.8 3.6 5.5 5.6 5.5 10.8A5.6 5.6 0 0 1 12 20.5a5.6 5.6 0 0 1-5.5-6.2c0-2.4 1.3-3.8 2.3-5.4.6 1.4 1.4 2 2.2 2.2C11.6 8.6 11 6 12 3z'],
  cold: ['M12 3v18', 'M4.2 7.5l15.6 9', 'M19.8 7.5l-15.6 9', 'M9.5 4.5 12 7l2.5-2.5', 'M9.5 19.5 12 17l2.5 2.5'],
  lightning: ['M13.5 2.5 6 13.5h5l-1.5 8L18 10h-5.2z'],
  chaos: ['M12 3.5a7 7 0 0 0-7 7c0 2.6 1.3 4.2 3 5.3v3.7h8v-3.7c1.7-1.1 3-2.7 3-5.3a7 7 0 0 0-7-7z', 'M9.3 10.2v1.6', 'M14.7 10.2v1.6', 'M10.7 19.3v-2', 'M13.3 19.3v-2'],
  str: ['M5 9v6', 'M8 6.5v11', 'M16 6.5v11', 'M19 9v6', 'M8 12h8'],
  dex: ['M4 20C4 10 10 4 20 4c0 10-6 16-16 16z', 'M4 20 14 10'],
  int: ['M12 3.5 19 8v8l-7 4.5L5 16V8z', 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z'],
  spirit: ['M12 3.5c3.8 3.8 5.8 6.8 5.8 10a5.8 5.8 0 0 1-11.6 0c0-3.2 2-6.2 5.8-10z', 'M12 17.5a3.3 3.3 0 0 1-3.3-3.3'],
  socket: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z'],
  slot: ['M5 5h4', 'M15 5h4v4', 'M19 15v4h-4', 'M9 19H5v-4', 'M5 9V5', 'M12 9v6', 'M9 12h6'],
  build: ['M12 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', 'M5 20.5c0-4 3-7 7-7s7 3 7 7z'],
  gem: ['M8 4.5h8l4 5-8 10.5L4 9.5z', 'M4 9.5h16', 'M9.5 9.5 12 20l2.5-10.5L12 4.5z'],
  tree: ['M12 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', 'M6 19.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z', 'M18 19.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z', 'M10.8 9.2 7 15.3', 'M13.2 9.2l3.8 6.1', 'M8.2 17.3h7.6'],
  swap: ['M4 8.5h14', 'm14.5 5 3.5 3.5-3.5 3.5', 'M20 15.5H6', 'M9.5 12 6 15.5 9.5 19'],
  up: ['M12 20V5', 'm6 11 6-6 6 6'],
  down: ['M12 4v15', 'm6 13 6 6 6-6'],
  equal: ['M5 9h14', 'M5 15h14'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  alert: ['M12 4 21 19.5H3z', 'M12 10v4.5', 'M12 16.8v.4'],
  search: ['M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'm15.5 15.5 5 5'],
  pen: ['M4.5 19.5 6 15 16 5l3 3L9 18z', 'm14 7 3 3'],
  undo: ['M9 5 4.5 9.5 9 14', 'M4.5 9.5H14a5 5 0 0 1 0 10h-3'],
  plus: ['M12 5v14', 'M5 12h14'],
  cross: ['m6 6 12 12', 'M18 6 6 18'],
  refresh: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M19.5 3.5v4.7h-4.7'],
  globe: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M3.5 12h17', 'M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5S14.4 18.2 12 20.5C9.6 18.2 8.4 15.4 8.4 12S9.6 5.8 12 3.5z'],
  link: ['M10 14.5 14.5 10', 'M11 7l2-2a4.2 4.2 0 0 1 6 6l-2 2', 'M13 17l-2 2a4.2 4.2 0 0 1-6-6l2-2'],
  folder: ['M3.5 18.5v-12h6l2 2.5h9v9.5z'],
  people: ['M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M3.5 19c0-3.3 2.2-5.5 5.5-5.5s5.5 2.2 5.5 5.5z', 'M15.5 5.3a3 3 0 0 1 0 5.5', 'M17 13.8c2.2.7 3.5 2.6 3.5 5.2h-3'],
  coins: ['M9 5.5c3 0 5.5 1 5.5 2.3S12 10 9 10 3.5 9 3.5 7.8 6 5.5 9 5.5z', 'M3.5 7.8v7.4C3.5 16.5 6 17.5 9 17.5', 'M15 11c3 0 5.5 1 5.5 2.3s-2.5 2.2-5.5 2.2-5.5-1-5.5-2.2S12 11 15 11z', 'M9.5 13.3v3.4c0 1.3 2.5 2.3 5.5 2.3s5.5-1 5.5-2.3v-3.4'],
  back: ['M19.5 12h-15', 'M10.5 5.5 4 12l6.5 6.5'],
  paste: ['M8.5 5H6v15.5h12V5h-2.5', 'M9 3.5h6v3.5H9z', 'M9 11.5h6', 'M9 15h6'],
  rune: ['M12 3.5 19 12l-7 8.5L5 12z', 'M12 8v8', 'M12 10.5l2.5-1.5', 'M12 13.5l-2.5-1.5'],
  list: ['M9 6.5h11', 'M9 12h11', 'M9 17.5h11', 'M4.5 6.5h.5', 'M4.5 12h.5', 'M4.5 17.5h.5'],
};

export function icon(name: IconName, cls = ''): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icon icon-${name}${cls ? ` ${cls}` : ''}`);
  for (const d of PATHS[name]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
