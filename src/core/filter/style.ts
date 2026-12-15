import { findLine, setLine, type FilterBlock } from './document';

/** An RGBA colour as written in the filter (alpha 0-255, default 255). */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface AlertSound {
  id: string;
  volume?: number;
  positional?: boolean;
}

export interface CustomSound {
  file: string;
  volume?: number;
  optional?: boolean;
}

export interface Effect {
  color: string;
  temp: boolean;
}

export interface MinimapIcon {
  size: number;
  color: string;
  shape: string;
}

/**
 * The look and sound a block gives an item. A missing key means the block
 * does not set it; "none" means the block explicitly turns it off.
 */
export interface FilterStyle {
  fontSize?: number;
  textColor?: Rgba;
  borderColor?: Rgba;
  backgroundColor?: Rgba;
  alertSound?: AlertSound | 'none';
  customSound?: CustomSound | 'none';
  effect?: Effect | 'none';
  minimapIcon?: MinimapIcon | 'none';
  dropSound?: 'enabled' | 'disabled';
}

export function readStyle(block: FilterBlock): FilterStyle {
  const style: FilterStyle = {};
  for (const line of block.lines) {
    const v = line.values;
    switch (line.keyword) {
      case 'SetFontSize':
        if (v[0] !== undefined) style.fontSize = Number(v[0]);
        break;
      case 'SetTextColor':
        style.textColor = parseColor(v);
        break;
      case 'SetBorderColor':
        style.borderColor = parseColor(v);
        break;
      case 'SetBackgroundColor':
        style.backgroundColor = parseColor(v);
        break;
      case 'PlayAlertSound':
      case 'PlayAlertSoundPositional':
        if (!v[0] || v[0] === 'None') style.alertSound = 'none';
        else
          style.alertSound = {
            id: v[0],
            volume: v[1] !== undefined ? Number(v[1]) : undefined,
            positional: line.keyword === 'PlayAlertSoundPositional',
          };
        break;
      case 'CustomAlertSound':
      case 'CustomAlertSoundOptional':
        if (!v[0] || v[0] === 'None') style.customSound = 'none';
        else
          style.customSound = {
            file: v[0],
            volume: v[1] !== undefined ? Number(v[1]) : undefined,
            optional: line.keyword === 'CustomAlertSoundOptional',
          };
        break;
      case 'PlayEffect':
        style.effect = !v[0] || v[0] === 'None' ? 'none' : { color: v[0], temp: v[1] === 'Temp' };
        break;
      case 'MinimapIcon':
        style.minimapIcon =
          !v[0] || Number(v[0]) < 0
            ? 'none'
            : { size: Number(v[0]), color: v[1] ?? 'White', shape: v[2] ?? 'Circle' };
        break;
      case 'DisableDropSound':
        style.dropSound = 'disabled';
        break;
      case 'EnableDropSound':
        style.dropSound = 'enabled';
        break;
    }
  }
  return style;
}

function parseColor(values: string[]): Rgba | undefined {
  const [r, g, b, a] = values.map(Number);
  if ([r, g, b].some((n) => n === undefined || Number.isNaN(n))) return undefined;
  return { r: r!, g: g!, b: b!, a: a === undefined || Number.isNaN(a) ? 255 : a };
}

const colorArgs = (c: Rgba) => [c.r, c.g, c.b, c.a].map((n) => String(Math.round(clamp(n, 0, 255))));

/**
 * Writes a style onto a block. Only keys present in `patch` are touched; set
 * a key to undefined to remove that line so the block stops setting it.
 */
export function applyStyle(block: FilterBlock, patch: Partial<Record<keyof FilterStyle, unknown>>): void {
  const has = (k: keyof FilterStyle) => Object.prototype.hasOwnProperty.call(patch, k);
  const p = patch as FilterStyle;
  if (has('fontSize')) {
    setLine(block, 'SetFontSize', p.fontSize === undefined ? null : [String(Math.round(clamp(p.fontSize, 1, 45)))]);
  }
  if (has('textColor')) setLine(block, 'SetTextColor', p.textColor ? colorArgs(p.textColor) : null);
  if (has('borderColor')) setLine(block, 'SetBorderColor', p.borderColor ? colorArgs(p.borderColor) : null);
  if (has('backgroundColor')) {
    setLine(block, 'SetBackgroundColor', p.backgroundColor ? colorArgs(p.backgroundColor) : null);
  }
  if (has('alertSound')) {
    setLine(block, 'PlayAlertSound', null);
    setLine(block, 'PlayAlertSoundPositional', null);
    const s = p.alertSound;
    if (s === 'none') setLine(block, 'PlayAlertSound', ['None']);
    else if (s) {
      const args = [s.id, ...(s.volume !== undefined ? [String(Math.round(clamp(s.volume, 0, 300)))] : [])];
      setLine(block, s.positional ? 'PlayAlertSoundPositional' : 'PlayAlertSound', args);
    }
  }
  if (has('customSound')) {
    setLine(block, 'CustomAlertSound', null);
    setLine(block, 'CustomAlertSoundOptional', null);
    const s = p.customSound;
    if (s === 'none') setLine(block, 'CustomAlertSound', ['None']);
    else if (s) {
      const args = [s.file, ...(s.volume !== undefined ? [String(Math.round(clamp(s.volume, 0, 300)))] : [])];
      setLine(block, s.optional ? 'CustomAlertSoundOptional' : 'CustomAlertSound', args);
      const line = findLine(block, s.optional ? 'CustomAlertSoundOptional' : 'CustomAlertSound');
      if (line) line.quoted = args.map((_, i) => i === 0);
    }
  }
  if (has('effect')) {
    const e = p.effect;
    setLine(block, 'PlayEffect', e === 'none' ? ['None'] : e ? [e.color, ...(e.temp ? ['Temp'] : [])] : null);
  }
  if (has('minimapIcon')) {
    const m = p.minimapIcon;
    setLine(block, 'MinimapIcon', m === 'none' ? ['-1'] : m ? [String(m.size), m.color, m.shape] : null);
  }
  if (has('dropSound')) {
    setLine(block, 'DisableDropSound', null);
    setLine(block, 'EnableDropSound', null);
    if (p.dropSound === 'disabled') setLine(block, 'DisableDropSound', []);
    if (p.dropSound === 'enabled') setLine(block, 'EnableDropSound', []);
  }
}

/**
 * The style an item ends up with when several blocks apply (a block with
 * Continue lets later blocks add to it; the later block wins per property).
 */
export function mergeStyles(styles: FilterStyle[]): FilterStyle {
  return Object.assign({}, ...styles);
}

export function rgbaToCss(c: Rgba | undefined, fallback: string): string {
  return c ? `rgba(${c.r}, ${c.g}, ${c.b}, ${(c.a / 255).toFixed(3)})` : fallback;
}

export function hexToRgba(hex: string, a = 255): Rgba {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a };
}

export function rgbaToHex(c: Rgba): string {
  return '#' + [c.r, c.g, c.b].map((n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0')).join('');
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}
