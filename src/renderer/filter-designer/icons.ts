/**
 * Line icons for the designer's simple mode (24×24, drawn with the current
 * text colour). Our own shapes, no icon font.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  home: 'M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5',
  loot: 'M4 20V14M9 20V10M14 20V6M19 20V3',
  sword: 'M14.5 3H21v6.5L10 20.5 3.5 14zM7 13l4 4M4 20l2.5-2.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v10M9.5 9.5c0-1 1.1-1.8 2.5-1.8s2.5.8 2.5 1.8-1.1 1.6-2.5 2-2.5 1-2.5 2 1.1 1.8 2.5 1.8 2.5-.8 2.5-1.8',
  sound: 'M4 9.5h3.5L12 5v14l-4.5-4.5H4zM15.5 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  mute: 'M4 9.5h3.5L12 5v14l-4.5-4.5H4zM16 9.5l5 5M21 9.5l-5 5',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  folder: 'M3 6.5h6l2 2h10V19H3z',
  download: 'M12 4v11M7 10.5l5 5 5-5M4 20h16',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  play: 'M8 5.5v13l11-6.5z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-1.8 1l-.3 2h-4l-.3-2a7 7 0 0 1-1.8-1l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-2.1L3 10.3l2-3.4 1.9.7a7 7 0 0 1 1.8-1l.3-2h4l.3 2a7 7 0 0 1 1.8 1l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 2.1z',
  wand: 'M5 19L15.5 8.5M13 6l1-3 1 3 3 1-3 1-1 3-1-3-3-1zM19 13l.6 1.4L21 15l-1.4.6L19 17l-.6-1.4L17 15l1.4-.6z',
  arrowLeft: 'M19 12H5M11 6l-6 6 6 6',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M4 4l16 16M10 6c.6-.1 1.3-.2 2-.2 6 0 9.5 6.4 9.5 6.4a17 17 0 0 1-3 3.6M6.5 7.6C3.9 9.4 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  share: 'M17.5 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6.5 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17.5 21.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9.1 10.5l5.8-3.4M9.1 13.5l5.8 3.4',
  paste: 'M9 4H5.5v17h13V4H15M9 2.5h6V6H9zM12 10v7M9 14l3 3 3-3',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  close: 'M6 6l12 12M18 6L6 18',
  tiers: 'M12 3l8.5 4.5L12 12 3.5 7.5zM3.5 12L12 16.5 20.5 12M3.5 16.5L12 21l8.5-4.5',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  saveAs: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  chevronDown: 'M6 9l6 6 6-6',
  pencil: 'M4 20h4.5L19.5 9a2.1 2.1 0 0 0-3-3L5.5 17zM14.5 8l3 3',
  trash: 'M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l.8 13.5h9.4l.8-13.5M10 10.5v6M14 10.5v6',
  target: 'M12 19.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22',
  dice: 'M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4zM4 7.4l8 4.6 8-4.6M12 12v9.2M12 7.2h.01M7.8 13.6h.01M7.8 16.2h.01M16.2 14.9h.01',
  palette: 'M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2s-.5-.7-.5-1.2c0-.9.8-1.7 1.7-1.7H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2zM7.5 12.5h.01M9 8h.01M14 7.5h.01M17.5 11h.01',
  voice: 'M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7',
  game: 'M7 9v4M5 11h4M15.5 10h.01M18 12.5h.01M3 15.5C3 10 5 7.5 8 7.5h8c3 0 5 2.5 5 8 0 2.4-1.4 3.5-2.7 2.6L15.5 16h-7l-2.8 2.1C4.4 19 3 17.9 3 15.5z',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', name === 'play' ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ico', `ico-${name}`);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
