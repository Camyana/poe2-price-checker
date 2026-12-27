/**
 * The Appearance window: theme, item text font, text size, panel opacity
 * and the price check's size for every overlay, with a preview drawn by the
 * overlays' own style sheets (../styles.css, tiers.css, reveal.css) on a
 * sample item. Each change goes to main at once, which restyles the open
 * overlays and saves it (src/main/appearance.ts).
 */
import {
  appearanceVars,
  OPACITY,
  OVERLAY_FONTS,
  OVERLAY_SCALE,
  OVERLAY_THEMES,
  TEXT_SCALE,
  themeById,
  type OverlayTheme,
} from '../../core/appearance';
import type { AppearanceBridge, AppearanceState } from '../../shared/appearance-ipc';

declare global {
  interface Window {
    appearance: AppearanceBridge;
  }
}

const api = window.appearance;
const themesEl = document.getElementById('themes')!;
const fontsEl = document.getElementById('fonts')!;
const slidersEl = document.getElementById('sliders')!;
const previewEl = document.getElementById('preview')!;
const savedEl = document.getElementById('saved')!;
const resetEl = document.getElementById('reset') as HTMLButtonElement;

let state: AppearanceState | null = null;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) if (child !== null && child !== undefined) node.append(child);
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(tag: string, attrs: Record<string, string | number>, ...children: SVGElement[]): SVGElement {
  const node = document.createElementNS(SVG_NS, tag) as SVGElement;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  node.append(...children);
  return node;
}

/** Sets CSS variables through CSSOM (the page's CSP blocks style attributes), clearing the ones set last time. */
const setVars = new WeakMap<HTMLElement, string[]>();
function applyVars(node: HTMLElement, vars: Record<string, string>): void {
  for (const name of setVars.get(node) ?? []) node.style.removeProperty(`--${name}`);
  for (const [name, value] of Object.entries(vars)) node.style.setProperty(`--${name}`, value);
  setVars.set(node, Object.keys(vars));
}

/** A theme's picture (renderer/themes/) for the preview and the picker. */
const themeArtUrl = (file: string) => new URL(`../themes/${file}`, location.href).href;

const percent = (n: number) => `${Math.round(n * 100)}%`;

// ---------------------------------------------------------------- Saving

/** One change from a control: part of the appearance, or the price check's size. */
interface Change {
  appearance?: Partial<AppearanceState['appearance']>;
  overlayScale?: number;
}

let savedTimer: ReturnType<typeof setTimeout> | undefined;
function update(change: Change): void {
  if (!state) return;
  state = { appearance: { ...state.appearance, ...change.appearance }, overlayScale: change.overlayScale ?? state.overlayScale };
  paint();
  void api.set(state).then(() => {
    savedEl.textContent = 'Saved';
    savedEl.classList.add('show');
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => savedEl.classList.remove('show'), 1400);
  });
}

// ---------------------------------------------------------------- Controls

/** A theme's own colours on a small sample, for the picker. */
function themeCard(theme: OverlayTheme): HTMLElement {
  const sample = el(
    'span',
    { class: 'swatch' },
    el('span', { class: 'swatch-bar' }, el('span', { class: 'swatch-dot' }), el('span', { class: 'swatch-league' }, 'Standard')),
    el('span', { class: 'swatch-name' }, 'Doom Coil'),
    el('span', { class: 'swatch-mod' }, '+92 to Life'),
    el('span', { class: 'swatch-price' }, '4.5 div'),
  );
  applyVars(sample, appearanceVars({ theme: theme.id, opacity: 1 }, themeArtUrl));
  const card = el(
    'button',
    { type: 'button', class: 'theme', role: 'radio', 'data-theme': theme.id, title: theme.blurb },
    sample,
    el('span', { class: 'theme-name' }, theme.name),
    el('span', { class: 'theme-blurb' }, theme.blurb),
  );
  card.addEventListener('click', () => update({ appearance: { theme: theme.id } }));
  return card;
}

function fontCard(font: (typeof OVERLAY_FONTS)[number]): HTMLElement {
  const sample = el('span', { class: 'font-sample' }, 'Gold Ring', el('small', {}, '+41% to Fire Resistance'));
  sample.style.setProperty('--sample-font', font.serifText);
  const card = el(
    'button',
    { type: 'button', class: 'font', role: 'radio', 'data-font': font.id, title: font.blurb },
    sample,
    el('span', { class: 'font-name' }, font.name),
    el('span', { class: 'font-blurb' }, font.blurb),
  );
  card.addEventListener('click', () => update({ appearance: { font: font.id } }));
  return card;
}

interface SliderSpec {
  id: string;
  label: string;
  hint: string;
  limits: { min: number; max: number; step: number };
  read: (s: AppearanceState) => number;
  write: (value: number) => Change;
}

const SLIDERS: SliderSpec[] = [
  {
    id: 'text-size',
    label: 'Text size',
    hint: 'Every overlay\'s text. The panels keep their width.',
    limits: TEXT_SCALE,
    read: (s) => s.appearance.textScale,
    write: (value) => ({ appearance: { textScale: value } }),
  },
  {
    id: 'price-size',
    label: 'Price check size',
    hint: 'Zooms the whole price check overlay, width included.',
    limits: OVERLAY_SCALE,
    read: (s) => s.overlayScale,
    write: (value) => ({ overlayScale: value }),
  },
  {
    id: 'opacity',
    label: 'Panel opacity',
    hint: 'Lower lets the game show through the panels. Screen check tags stay solid.',
    limits: OPACITY,
    read: (s) => s.appearance.opacity,
    write: (value) => ({ appearance: { opacity: value } }),
  },
];

const sliderInputs = new Map<string, { input: HTMLInputElement; value: HTMLElement; spec: SliderSpec }>();

function slider(spec: SliderSpec): HTMLElement {
  const input = el('input', {
    type: 'range',
    id: spec.id,
    min: String(spec.limits.min),
    max: String(spec.limits.max),
    step: String(spec.limits.step),
    'aria-describedby': `${spec.id}-hint`,
  });
  const value = el('output', { class: 'slider-value', for: spec.id });
  const step = (dir: number) => {
    if (!state) return;
    const next = Math.min(spec.limits.max, Math.max(spec.limits.min, spec.read(state) + dir * spec.limits.step));
    update(spec.write(Number(next.toFixed(2))));
  };
  const less = el('button', { type: 'button', class: 'nudge', 'aria-label': `Less ${spec.label.toLowerCase()}` }, '−');
  const more = el('button', { type: 'button', class: 'nudge', 'aria-label': `More ${spec.label.toLowerCase()}` }, '+');
  less.addEventListener('click', () => step(-1));
  more.addEventListener('click', () => step(1));
  input.addEventListener('input', () => update(spec.write(Number(input.value))));
  sliderInputs.set(spec.id, { input, value, spec });
  return el(
    'div',
    { class: 'slider' },
    el('div', { class: 'slider-head' }, el('label', { for: spec.id }, spec.label), value),
    el('div', { class: 'slider-row' }, less, input, more),
    el('p', { class: 'hint', id: `${spec.id}-hint` }, spec.hint),
  );
}

// ---------------------------------------------------------------- Preview (sample item)

function closeIcon(): SVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true' },
    svg('path', { d: 'M3.5 3.5l9 9M12.5 3.5l-9 9', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round' }),
  );
}

function appMark(): SVGElement {
  return svg(
    'svg',
    { class: 'app-mark', viewBox: '0 0 16 16', width: 15, height: 15, 'aria-hidden': 'true' },
    svg(
      'g',
      { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      svg('path', { d: 'M8 2.2v11.3M5 13.6h6M2.6 4.4h10.8' }),
      svg('path', { d: 'M3 4.4L1.2 9h3.6zM13 4.4L11.2 9h3.6z' }),
    ),
    svg('path', { d: 'M1.2 9h3.6a1.8 1.4 0 0 1-3.6 0zM11.2 9h3.6a1.8 1.4 0 0 1-3.6 0z', fill: 'currentColor' }),
    svg('circle', { cx: 8, cy: 2.2, r: 1, fill: 'currentColor' }),
  );
}

function eyeIcon(): SVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 16 16', width: 14, height: 14, class: 'eye-icon' },
    svg('path', { d: 'M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }),
    svg('circle', { cx: 8, cy: 8, r: 2, fill: 'currentColor' }),
  );
}

function price(amount: string, cur: string, cls = 'price'): HTMLElement {
  return el('span', { class: cls }, el('span', { class: 'amount' }, amount), el('span', { class: 'cur' }, ` ${cur}`));
}

function field(value?: number, disabled = false): HTMLElement {
  const input = el('input', { type: 'number', tabindex: '-1', 'aria-hidden': 'true' });
  if (value !== undefined) input.value = String(value);
  input.disabled = disabled;
  input.readOnly = true;
  return el('label', { class: 'field' }, input);
}

function line(tone: string, text: (Node | string)[], gutter?: [string, string], on?: boolean, min?: number): HTMLElement {
  const selectable = on !== undefined;
  const row = el('div', { class: `tt-line tone-${tone}${selectable ? ' selectable' : ''}${on ? ' on' : ''}` });
  row.append(
    el('span', { class: `tt-gutter ${gutter?.[1] ?? ''}` }, gutter?.[0] ?? ''),
    el('div', { class: 'tt-text' }, el('span', { class: 'tt-chip' }, ...text)),
    selectable ? el('div', { class: 'tt-range' }, field(min, !on), field(undefined, !on)) : el('div', { class: 'tt-range' }),
  );
  return row;
}

function priceCheckSample(): HTMLElement {
  const kv = (label: string, value: string) => [el('span', { class: 'tt-label' }, `${label}: `), el('span', { class: 'tt-value' }, value)];
  const tooltip = el(
    'div',
    { class: 'card tooltip' },
    el(
      'div',
      { class: 'tt-body' },
      line('prop', kv('Item Level', '82')),
      el('div', { class: 'tt-sep' }),
      line('mod', ['+92 to maximum Life'], ['P1', 'g-p tier-top'], true, 87),
      line('mod', ['+24% increased Rarity of Items found'], ['P3', 'g-p'], true, 22),
      line('mod', ['+41% to Fire Resistance'], ['S2', 'g-s'], true, 39),
      line('mod', ['+11% to Cold Resistance'], ['S6', 'g-s tier-low'], false),
    ),
  );
  const estimate = el(
    'div',
    { class: 'card estimate' },
    el('div', { class: 'est-head' }, 'Estimated Value'),
    el(
      'div',
      { class: 'est-pair' },
      el('div', { class: 'est-fig cheapest' }, el('span', { class: 'est-label' }, 'Cheapest'), price('3.8', 'div', 'price est-big')),
      el('div', { class: 'est-fig expected' }, el('span', { class: 'est-label' }, 'Expected sale'), price('4.5', 'div', 'price est-big')),
    ),
    el(
      'div',
      { class: 'est-sub' },
      el('span', {}, 'Range: ', el('span', { class: 'price-range' }, '3.8–', price('6', 'div'))),
      el('span', { class: 'est-rel' }, 'Reliability: ', el('b', { class: 'rel-high' }, 'High'), el('span', { class: 'est-score' }, '78')),
    ),
  );
  const listing = (amount: string, cur: string, ilvl: string, seller: string, age: string, extra = '') =>
    el(
      'div',
      { class: `listing has-item${extra}` },
      el('span', { class: 'eye' }, eyeIcon()),
      el('span', { class: 'listing-price' }, price(amount, cur)),
      el('span', { class: 'col-num' }, ilvl),
      el('span', { class: 'seller' }, el('span', { class: 'presence instant' }), el('span', { class: 'seller-name' }, seller)),
      el('span', { class: 'age' }, age),
    );
  const results = el(
    'div',
    { class: 'listings-section' },
    el(
      'div',
      { class: 'results-head' },
      el('span', { class: 'results-count' }, '5/42'),
      el('span', { class: 'results-source' }, 'Results from ', el('span', { class: 'host' }, 'pathofexile.com/trade')),
      el('span'),
    ),
    el('div', { class: 'listing-head' }, el('span'), el('span', {}, 'Price'), el('span', {}, 'iLvl'), el('span', {}, 'Account'), el('span', {}, 'Listed')),
    el(
      'div',
      { class: 'listings' },
      listing('3.8', 'div', '81', 'Wanderer#4821', '2 hours ago', ' cheapest'),
      listing('4.5', 'div', '82', 'RingSmith#0193', '5 hours ago'),
      listing('6', 'div', '79', 'Kalguur#7702', '3 days ago', ' stale-1'),
    ),
  );
  return el(
    'main',
    { class: 'panel sample-price', 'aria-label': 'Price check preview' },
    el(
      'header',
      { class: 'titlebar' },
      appMark(),
      el('span', { class: 'app-title' }, 'Price Check'),
      el('span', { class: 'league' }, 'Standard'),
      el('span', { class: 'icon-button' }, closeIcon()),
    ),
    el(
      'section',
      { class: 'banner rarity-Rare' },
      el('span', { class: 'banner-cap left' }),
      el('div', { class: 'banner-text' }, el('div', { class: 'item-name rarity-Rare' }, 'Doom Coil'), el('div', { class: 'item-base' }, 'Gold Ring')),
      el('span', { class: 'banner-cap right' }),
    ),
    el('section', { class: 'content' }, tooltip, estimate, results),
  );
}

function tierSample(): HTMLElement {
  const mod = (tier: string, of: string, cls: string, side: string, affix: string, text: string, roll: number, range: string) => {
    const fill = el('i');
    fill.style.width = `${roll}%`;
    return el(
      'div',
      { class: 'mod' },
      el(
        'div',
        { class: 'mod-top' },
        el('div', { class: `tier-badge ${cls}` }, el('b', {}, tier), el('small', {}, of)),
        el(
          'div',
          { class: 'mod-body' },
          el('div', { class: 'mod-head' }, el('span', { class: 'pill subtle side' }, side), el('span', { class: 'affix' }, affix), el('span', { class: 'mod-level' }, 'lvl 80')),
          el('div', { class: 'mod-lines' }, el('div', {}, text)),
          el('div', { class: 'roll' }, el('div', { class: 'roll-bar' }, fill), el('span', { class: 'roll-text' }, `${roll}%  ·  ${range}`)),
        ),
      ),
    );
  };
  return el(
    'main',
    { class: 'panel sample-tiers', 'aria-label': 'Mod tiers preview' },
    el('header', { class: 'titlebar' }, el('span', { class: 'app-title' }, 'Mod tiers'), el('span', { class: 'league' }, 'Doom Coil')),
    el(
      'section',
      { class: 'content' },
      el(
        'div',
        { class: 'card mods' },
        mod('T1', '/10', 'tier-1', 'P', 'Prime', '+92 to maximum Life', 70, '85–99'),
        mod('T2', '/8', 'tier-high', 'S', 'of the Furnace', '+41% to Fire Resistance', 55, '36–45'),
      ),
    ),
  );
}

function tagSample(): HTMLElement {
  const rows: [string, string, string, boolean][] = [
    ['Rune of Aldur ×3', '12 ex', '4 ex each', true],
    ['Verisium Pile ×20', '7 ex', '0.35 ex each', false],
  ];
  const list = el('div', { class: 'sample-list' });
  for (const [name, total, each, best] of rows) {
    list.append(
      el(
        'div',
        { class: 'sample-row' },
        el('span', { class: 'sample-row-name' }, name),
        el(
          'div',
          { class: `reveal-badge reward ${best ? 'is-best' : ''}` },
          el('div', { class: `price ${best ? 'best' : ''}` }, total),
          el('div', { class: 'info' }, best ? `${each} · Best value` : each),
        ),
      ),
    );
  }
  return el('div', { class: 'sample-tags', 'aria-label': 'Screen check tags preview' }, list);
}

const priceSample = priceCheckSample();

function buildPreview(): void {
  previewEl.replaceChildren(
    el('div', { class: 'preview-col' }, el('div', { class: 'preview-label' }, 'Price check'), el('div', { class: 'zoom-box' }, priceSample)),
    el(
      'div',
      { class: 'preview-col side' },
      el('div', { class: 'preview-label' }, 'Mod tiers'),
      tierSample(),
      el('div', { class: 'preview-label' }, 'Screen check tags'),
      tagSample(),
    ),
  );
}

// ---------------------------------------------------------------- Painting

function paint(): void {
  if (!state) return;
  const { appearance, overlayScale } = state;
  applyVars(previewEl, appearanceVars(appearance, themeArtUrl));
  // CSS zoom, as the overlay's own zoom factor: the panel grows, width included.
  priceSample.style.setProperty('zoom', String(overlayScale));
  for (const card of themesEl.querySelectorAll<HTMLElement>('.theme')) {
    card.setAttribute('aria-checked', String(card.dataset.theme === themeById(appearance.theme).id));
  }
  for (const card of fontsEl.querySelectorAll<HTMLElement>('.font')) {
    card.setAttribute('aria-checked', String(card.dataset.font === appearance.font));
  }
  for (const { input, value, spec } of sliderInputs.values()) {
    const v = spec.read(state);
    if (document.activeElement !== input || input.value !== String(v)) input.value = String(v);
    value.textContent = percent(v);
  }
}

themesEl.append(...OVERLAY_THEMES.map(themeCard));
fontsEl.append(...OVERLAY_FONTS.map(fontCard));
slidersEl.append(...SLIDERS.map(slider));
buildPreview();

resetEl.addEventListener('click', () => {
  void api.reset().then((next) => {
    state = next;
    paint();
    savedEl.textContent = 'Defaults restored';
    savedEl.classList.add('show');
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => savedEl.classList.remove('show'), 1400);
  });
});

void api.get().then((s) => {
  state = s;
  paint();
  document.body.classList.add('ready');
});
