import {
  DEFAULT_FONT_SIZE,
  NAMED_COLOR_HEX,
  rgbaToCss,
  type FilterStyle,
  type Visibility,
} from '../../core/filter';

/** Small DOM builder: h('div', { class: 'x' }, 'text', child). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean | undefined | ((e: Event) => void)> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.replace(/^on/, ''), value);
    else if (key === 'class') el.className = String(value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const SHAPES: Record<string, string> = {
  Circle: '<circle cx="10" cy="10" r="7"/>',
  Diamond: '<polygon points="10,2 18,10 10,18 2,10"/>',
  Hexagon: '<polygon points="5.5,3 14.5,3 19,10 14.5,17 5.5,17 1,10"/>',
  Square: '<rect x="3.5" y="3.5" width="13" height="13"/>',
  Star: '<polygon points="10,1.5 12.4,7.2 18.5,7.6 13.8,11.5 15.3,17.6 10,14.3 4.7,17.6 6.2,11.5 1.5,7.6 7.6,7.2"/>',
  Triangle: '<polygon points="10,2 18.5,17 1.5,17"/>',
  Cross: '<path d="M7.5 2h5v5.5H18v5h-5.5V18h-5v-5.5H2v-5h5.5z"/>',
  Moon: '<path d="M13 2.5a7.5 7.5 0 1 0 4.5 12.8A6 6 0 0 1 13 2.5z"/>',
  Raindrop: '<path d="M10 1.5C10 1.5 3.5 9 3.5 12.5a6.5 6.5 0 0 0 13 0C16.5 9 10 1.5 10 1.5z"/>',
  Kite: '<polygon points="10,1 17,8 10,19 3,8"/>',
  Pentagon: '<polygon points="10,1.8 18.5,8 15.3,18 4.7,18 1.5,8"/>',
  UpsideDownHouse: '<polygon points="3,3 17,3 17,11 10,18 3,11"/>',
};

/** A minimap icon drawn like the in-game marker. Size 0 is the largest. */
export function minimapIcon(color: string, shape: string, size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const px = [22, 17, 13][size] ?? 17;
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('width', String(px));
  svg.setAttribute('height', String(px));
  svg.setAttribute('class', 'minimap-icon');
  svg.innerHTML = SHAPES[shape] ?? SHAPES.Circle!;
  svg.setAttribute('fill', NAMED_COLOR_HEX[color] ?? '#fff');
  svg.setAttribute('stroke', 'rgba(0,0,0,0.7)');
  svg.setAttribute('stroke-width', '1');
  const title = document.createElementNS(SVG_NS, 'title');
  title.textContent = `Minimap: ${color} ${shape}, size ${size}`;
  svg.prepend(title);
  return svg;
}

/** Default label colour by item kind, roughly what the game uses with no filter. */
const DEFAULT_TEXT = 'rgb(170, 158, 130)';

/**
 * An item label as it would sit on the ground: font size, colours and
 * border from the style. `scale` maps filter font sizes to pixels.
 */
export function itemLabel(style: FilterStyle, text: string, visibility: Visibility | 'Off' = 'Show', scale = 0.5): HTMLElement {
  const size = style.fontSize ?? DEFAULT_FONT_SIZE;
  const el = h('span', { class: 'item-label', title: `Font size ${size}` }, text);
  el.style.fontSize = `${Math.max(9, size * scale)}px`;
  el.style.color = rgbaToCss(style.textColor, DEFAULT_TEXT);
  el.style.background = rgbaToCss(style.backgroundColor, 'rgba(0, 0, 0, 0.72)');
  el.style.borderColor = rgbaToCss(style.borderColor, 'transparent');
  if (visibility === 'Hide') el.classList.add('hidden-item');
  if (visibility === 'Minimal') el.classList.add('minimal-item');
  if (visibility === 'Off') el.classList.add('off-item');
  return el;
}

/** What playAlert last did, for tests. */
export let lastPlayed: { id: string; source: 'game' | 'chime' | 'clip' } | undefined;

/** A light beam swatch for PlayEffect. */
export function beam(style: FilterStyle, tall = false): HTMLElement | null {
  const e = style.effect;
  if (!e || e === 'none') return null;
  const el = h('span', { class: `beam${e.temp ? ' temp' : ''}${tall ? ' tall' : ''}`, title: `Beam: ${e.color}${e.temp ? ' (temporary)' : ''}` });
  el.style.setProperty('--beam', NAMED_COLOR_HEX[e.color] ?? '#fff');
  return el;
}

/** The little badges row of a tier: beam, minimap icon and sound. */
export function styleBadges(style: FilterStyle): HTMLElement {
  const row = h('span', { class: 'badges' });
  const b = beam(style);
  if (b) row.append(b);
  const m = style.minimapIcon;
  if (m && m !== 'none') row.append(minimapIcon(m.color, m.shape, m.size));
  const s = style.alertSound;
  if (s && s !== 'none') row.append(h('span', { class: 'sound-badge', title: `Alert sound ${s.id}, volume ${s.volume ?? 'default'}` }, `♪${s.id}`));
  const c = style.customSound;
  if (c && c !== 'none') row.append(h('span', { class: 'sound-badge', title: `Custom sound ${c.file}` }, '♪…'));
  return row;
}

let audio: AudioContext | null = null;
const gameSounds = new Map<string, AudioBuffer>();

/** Decodes the game's alert sounds (.ogg bytes keyed "1"…"16") for playAlert. Returns how many loaded. */
export async function loadGameSounds(sounds: Record<string, Uint8Array>): Promise<number> {
  audio ??= new AudioContext();
  const ctx = audio;
  gameSounds.clear();
  await Promise.all(
    Object.entries(sounds).map(async ([id, bytes]) => {
      try {
        const copy = bytes.slice().buffer;
        gameSounds.set(id, await ctx.decodeAudioData(copy));
      } catch {
        // Leave this one to the stand-in chime.
      }
    }),
  );
  return gameSounds.size;
}

export function hasGameSounds(): boolean {
  return gameSounds.size > 0;
}

/**
 * Plays alert sound 1–16 at a filter volume (0–300). Uses the game's own
 * sound when it has been loaded, otherwise a synthesized stand-in chime.
 */
export function playAlert(id: string, volume = 100): void {
  const n = Number(id);
  if (!Number.isFinite(n)) return;
  audio ??= new AudioContext();
  const ctx = audio;
  const buffer = gameSounds.get(String(n));
  if (buffer) {
    const source = ctx.createBufferSource();
    const amp = ctx.createGain();
    source.buffer = buffer;
    amp.gain.value = Math.min(300, Math.max(0, volume)) / 300;
    source.connect(amp).connect(ctx.destination);
    source.start();
    lastPlayed = { id: String(n), source: 'game' };
    return;
  }
  lastPlayed = { id: String(n), source: 'chime' };
  const base = 330 * Math.pow(2, ((n - 1) % 8) / 6);
  const notes = n > 8 ? [base, base * 1.5, base * 2] : [base, base * 1.25];
  const gain = Math.min(1, volume / 300) * 0.35;
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const t = ctx.currentTime + i * 0.11;
    osc.type = n % 2 ? 'triangle' : 'sine';
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.4);
  });
}

const clips = new Map<string, AudioBuffer>();
/** The clip playing now: a new clip stops it, so previews never talk over each other. */
let currentClip: AudioBufferSourceNode | undefined;

/** Stops the clip that is playing, if any. */
export function stopClip(): void {
  try {
    currentClip?.stop();
  } catch {
    // already finished
  }
  currentClip = undefined;
}

/**
 * Plays a spoken-name clip at a filter volume (0-300), stopping any clip
 * still playing. `load` fetches the file the first time; it is decoded once.
 */
export async function playClip(file: string, load: () => Promise<Uint8Array>, volume = 300): Promise<boolean> {
  audio ??= new AudioContext();
  const ctx = audio;
  let buffer = clips.get(file);
  if (!buffer) {
    try {
      const bytes = await load();
      buffer = await ctx.decodeAudioData(bytes.slice().buffer);
      clips.set(file, buffer);
    } catch {
      return false;
    }
  }
  const source = ctx.createBufferSource();
  const amp = ctx.createGain();
  source.buffer = buffer;
  amp.gain.value = Math.min(300, Math.max(0, volume)) / 300;
  source.connect(amp).connect(ctx.destination);
  stopClip();
  currentClip = source;
  source.onended = () => {
    if (currentClip === source) currentClip = undefined;
  };
  source.start();
  lastPlayed = { id: file, source: 'clip' };
  return true;
}

/** Forgets decoded clips, e.g. after the files in the folder changed. */
export function clearClips(): void {
  clips.clear();
}
