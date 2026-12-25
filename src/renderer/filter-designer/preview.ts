import {
  DEFAULT_FONT_SIZE,
  hexToRgba,
  NAMED_COLOR_HEX,
  RARITY_COLORS,
  rarityBorders,
  readStyle,
  rgbaToCss,
  type FilterBlock,
  type FilterStyle,
  type ItemRarity,
  type Visibility,
} from '../../core/filter';
import { icon } from './icons';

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

/**
 * A rule's label with its rarity border, when it is ticked for one: the
 * colour of the drop's `rarity`, or a stretch of each colour the rule can
 * give. `style` stands in for the rule's own when other rules add to it.
 */
export function ruleLabel(
  block: FilterBlock,
  text: string,
  visibility: Visibility | 'Off' = 'Show',
  scale = 0.5,
  { style = readStyle(block), rarity }: { style?: FilterStyle; rarity?: ItemRarity } = {},
): HTMLElement {
  const el = itemLabel(style, text, visibility, scale);
  const all = rarityBorders(block);
  const colors = (all.length && rarity ? [hexToRgba(RARITY_COLORS[rarity])] : all).map((c) => rgbaToCss(c, ''));
  if (colors.length) el.style.borderColor = colors[0]!;
  if (colors.length > 1) {
    const stops = colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`);
    el.style.borderImage = `linear-gradient(90deg, ${stops.join(', ')}) 1`;
  }
  return el;
}

/** The "Rarity border" checkbox. `change` also gets the box, which `place` finds again after a redraw. */
export function rarityCheck(on: boolean, change: (on: boolean, box: HTMLInputElement) => void, place = 'border'): HTMLElement {
  const input = h('input', { type: 'checkbox', class: 'rarity-border', 'data-place': place, checked: on });
  input.addEventListener('change', () => change(input.checked, input));
  return h('label', { class: 'rarity-check', title: 'Border in the colour of the item\'s rarity: white for normal, blue for magic, yellow for rare' }, input, 'Rarity border');
}

/** What playAlert last did, for tests. */
export let lastPlayed: { id: string; source: 'game' | 'chime' | 'clip' } | undefined;
/** The filter volume (0 to 300) the last clip played at, for tests. */
export let lastClipVolume: number | undefined;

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
  const c = style.customSound;
  // A rule's sound file plays over its alert, which then only stands in when the file is missing.
  if (c && c !== 'none') row.append(h('span', { class: 'sound-badge', title: `Plays ${c.file}, volume ${c.volume ?? 'default'}` }, '♪…'));
  else if (s && s !== 'none') row.append(h('span', { class: 'sound-badge', title: `Alert sound ${s.id}, volume ${s.volume ?? 'default'}` }, `♪${s.id}`));
  return row;
}

let audio: AudioContext | null = null;
const gameSounds = new Map<string, AudioBuffer>();

// ---------------------------------------------------------------------------
// Preview volume: every preview the designer plays (alert sounds, spoken
// names, voice packs) goes through one gain node, so one slider sets them all,
// including a preview that is already playing. Previews only; never the filter.

const VOLUME_KEY = 'fd.previewVolume';
const DEFAULT_VOLUME = 0.8;

function storedVolume(): number {
  const raw = localStorage.getItem(VOLUME_KEY);
  const v = raw === null ? NaN : Number(raw);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME;
}

let volume = storedVolume();
let master: GainNode | null = null;

/** The designer's audio context, with the preview-volume gain every preview plays through. */
function audioOut(): { ctx: AudioContext; out: AudioNode } {
  audio ??= new AudioContext();
  if (!master) {
    master = audio.createGain();
    master.gain.value = volume;
    master.connect(audio.destination);
  }
  return { ctx: audio, out: master };
}

/** Preview volume, 0 to 1. */
export function previewVolume(): number {
  return volume;
}

/** The gain previews are playing at right now (undefined before the first preview), for tests. */
export function previewGain(): number | undefined {
  return master?.gain.value;
}

/** Sets the preview volume (0 to 1), remembers it, and moves every slider showing it. */
export function setPreviewVolume(value: number): void {
  volume = Math.min(1, Math.max(0, Number.isFinite(value) ? value : DEFAULT_VOLUME));
  localStorage.setItem(VOLUME_KEY, String(volume));
  if (master && audio) master.gain.setValueAtTime(volume, audio.currentTime);
  const pct = String(Math.round(volume * 100));
  for (const wrap of document.querySelectorAll<HTMLElement>('.preview-volume')) {
    const input = wrap.querySelector<HTMLInputElement>('input');
    if (input && input.value !== pct) input.value = pct;
    paintVolume(wrap);
  }
}

function paintVolume(wrap: HTMLElement): void {
  const pct = Math.round(volume * 100);
  wrap.querySelector('.pv-value')!.textContent = `${pct}%`;
  wrap.querySelector('.pv-icon')!.replaceChildren(icon(pct ? 'sound' : 'mute', 16));
  wrap.style.setProperty('--pv', `${pct}%`);
  wrap.title = `Preview volume ${pct}%: sounds played here, not in the game`;
}

/** A speaker and a 0-100% slider for the preview volume; every copy stays in step. */
export function previewVolumeControl(id: string, label = false): HTMLElement {
  const input = h('input', {
    type: 'range',
    id,
    min: '0',
    max: '100',
    step: '1',
    value: String(Math.round(volume * 100)),
    'aria-label': 'Preview volume',
  });
  input.addEventListener('input', () => setPreviewVolume(Number(input.value) / 100));
  const wrap = h(
    'label',
    { class: `preview-volume${label ? ' with-label' : ''}` },
    h('span', { class: 'pv-icon' }),
    label ? h('span', { class: 'pv-label' }, 'Preview volume') : null,
    input,
    h('span', { class: 'pv-value' }),
  );
  paintVolume(wrap);
  return wrap;
}

/**
 * "Voice volume": how loud spoken names play in game, the number on their
 * CustomAlertSound lines (0 to 300, shown as 0 to 300%: the game plays a
 * custom sound at 100% when a line gives none). Unlike the preview volume it
 * is saved into the filter. `set` gets every move (`done` false) and the
 * final value when the slider is let go (`done` true).
 */
export function voiceVolumeControl(id: string, value: number, set: (volume: number, done: boolean) => void, hint?: string): HTMLElement {
  const input = h('input', {
    type: 'range',
    id,
    min: '0',
    max: '300',
    step: '10',
    value: String(value),
    'aria-label': 'Voice volume in game',
  });
  const shown = h('span', { class: 'vv-value' });
  const paint = () => {
    const v = Number(input.value);
    shown.textContent = `${v}%`;
    wrap.style.setProperty('--vv', `${(v / 300) * 100}%`);
  };
  input.addEventListener('input', () => {
    paint();
    set(Number(input.value), false);
  });
  input.addEventListener('change', () => set(Number(input.value), true));
  const wrap = h(
    'label',
    {
      class: 'voice-volume',
      title:
        hint ??
        'In-game volume of spoken names and reaction clips, saved into the filter (100% is the game\'s normal, 300% its loudest). The preview volume only changes what you hear here.',
    },
    h('span', { class: 'vv-icon' }, icon('voice', 16)),
    h('span', { class: 'vv-label' }, 'Voice volume', h('span', { class: 'vv-where' }, 'in game')),
    input,
    shown,
  );
  paint();
  return wrap;
}

/** Decodes the game's alert sounds (.ogg bytes keyed "1"…"16") for playAlert. Returns how many loaded. */
export async function loadGameSounds(sounds: Record<string, Uint8Array>): Promise<number> {
  const { ctx } = audioOut();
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
  const { ctx, out } = audioOut();
  const buffer = gameSounds.get(String(n));
  if (buffer) {
    const source = ctx.createBufferSource();
    const amp = ctx.createGain();
    source.buffer = buffer;
    amp.gain.value = Math.min(300, Math.max(0, volume)) / 300;
    source.connect(amp).connect(out);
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
    osc.connect(amp).connect(out);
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
  const { ctx, out } = audioOut();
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
  source.connect(amp).connect(out);
  stopClip();
  currentClip = source;
  source.onended = () => {
    if (currentClip === source) currentClip = undefined;
  };
  source.start();
  lastPlayed = { id: file, source: 'clip' };
  lastClipVolume = volume;
  return true;
}

/** Whether these bytes are a sound that plays, whatever the file is called. */
export async function isPlayable(bytes: Uint8Array): Promise<boolean> {
  try {
    return (await audioOut().ctx.decodeAudioData(bytes.slice().buffer)).duration > 0;
  } catch {
    return false;
  }
}

/** Forgets decoded clips, e.g. after the files in the folder changed. */
export function clearClips(): void {
  clips.clear();
}
