/**
 * The Appearance window: theme, item text font, text size, panel opacity
 * and the price check's size for every overlay, with a preview drawn by the
 * overlays' own style sheets (../styles.css, tiers.css, reveal.css) on a
 * sample item. Each change goes to main at once, which restyles the open
 * overlays and saves it (src/main/appearance.ts). The player's own themes are
 * files (core/custom-themes.ts): the editor writes one as it is changed, and a
 * file changed by anything else shows here at once.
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
import {
  MAIN_COLORS,
  PICTURE_STRENGTH,
  PICTURE_WIDTH,
  shadesFor,
  THEME_COLOR_GROUPS,
  themeColors,
  themeFromFile,
  themeNotes,
  type CustomTheme,
  type MainColor,
  type ThemeColor,
  type ThemeFile,
} from '../../core/custom-themes';
import { parseStyleColor } from '../../core/style-file';
import type { AppearanceBridge, AppearanceState, OwnThemes, ThemeAdded } from '../../shared/appearance-ipc';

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
const controlsEl = document.getElementById('controls')!;
const ownThemesEl = document.getElementById('own-themes')!;
const ownNoteEl = document.getElementById('own-note')!;
const editorEl = document.getElementById('editor')!;

let state: AppearanceState | null = null;
/** The player's own themes, as main read them from the folder. */
let own: OwnThemes = { themes: [], pictures: {} };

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
/** A word at the top that something was done. */
function say(text: string): void {
  savedEl.textContent = text;
  savedEl.classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => savedEl.classList.remove('show'), 1400);
}

function update(change: Change): void {
  if (!state) return;
  state = { appearance: { ...state.appearance, ...change.appearance }, overlayScale: change.overlayScale ?? state.overlayScale };
  paint();
  void api.set(state).then(() => say('Saved'));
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
  applyVars(sample, appearanceVars({ theme: theme.id, opacity: 1 }, themeArtUrl, [theme]));
  const card = el(
    'button',
    { type: 'button', class: 'theme', role: 'radio', 'data-theme': theme.id, title: theme.blurb },
    sample,
    el('span', { class: 'theme-name' }, theme.name),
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
    { class: 'slider', title: spec.hint },
    el('div', { class: 'slider-head' }, el('label', { for: spec.id }, spec.label), value),
    el('div', { class: 'slider-row' }, less, input, more),
    el('p', { class: 'hint', id: `${spec.id}-hint` }, spec.hint),
  );
}

// ---------------------------------------------------------------- Your themes

const ownTheme = (id: string): CustomTheme | undefined => own.themes.find((t) => t.id === id);

function button(label: string, title: string, click: () => void, cls = 'btn'): HTMLButtonElement {
  const node = el('button', { type: 'button', class: cls, ...(title && { title }) }, label);
  node.addEventListener('click', click);
  return node;
}

function noteLine(text: string, cls: string): HTMLElement {
  return el('li', { class: cls }, text);
}

/** What is wrong with a theme's file, then what to think about. */
function problemList(theme: CustomTheme): HTMLElement | null {
  if (!theme.problems.length && !theme.notes.length) return null;
  return el('ul', { class: 'theme-notes' }, ...theme.problems.map((p) => noteLine(p, 'problem')), ...theme.notes.map((n) => noteLine(n, 'note')));
}

function paintOwnThemes(): void {
  ownThemesEl.replaceChildren(
    ...own.themes.map((t) => {
      const count = t.problems.length;
      const problem = t.stale ? `${t.file}: ${t.problems[0]}` : `${count} mistake${count > 1 ? 's' : ''} in the file`;
      return el(
        'div',
        { class: 'theme-cell' },
        themeCard(t.theme),
        // Not one that can't be read: saving would put the last good version over what somebody is writing.
        t.stale ? null : button('Edit', `Edit ${t.theme.name}`, () => openEditor(t.id), 'btn small edit'),
        count ? el('p', { class: 'theme-problem', title: t.problems.join('\n') }, problem) : null,
      );
    }),
  );
  ownThemesEl.hidden = !own.themes.length;
  // A player with themes of their own finds them first.
  document.getElementById('own')!.classList.toggle('has-themes', own.themes.length > 0);
}

function added(result: ThemeAdded, edit: boolean): void {
  if ('error' in result) {
    ownNoteEl.textContent = result.error;
    return;
  }
  ownNoteEl.textContent = '';
  state = result.state;
  own = result.own;
  paintOwnThemes();
  paint();
  if (edit) openEditor(result.id);
  else say('Theme added');
}

function tookThemes(next: OwnThemes): void {
  own = next;
  if (editing) followFile();
  if (editing?.unsaved) showDraft();
  paintOwnThemes();
  paint();
}

// ---------------------------------------------------------------- Theme editor

/** The theme being changed. Every change is written to its file a moment later. */
interface Editing {
  id: string;
  draft: ThemeFile;
  /** As it was when the editor opened, for "Undo changes". */
  before: ThemeFile;
  /** Changes here that the file doesn't have yet. */
  unsaved: number;
}
let editing: Editing | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** Sets each control of the open editor from the draft. */
let editorPainters: (() => void)[] = [];

const MAIN_LABELS: Record<MainColor, string> = { panel: 'Panel', frameBright: 'Frames', accent: 'Accent', text: 'Text' };
const pictureUrl = (file: string): string | null => own.pictures[file] ?? null;
const draftTheme = (): OverlayTheme => themeFromFile(editing!.id, editing!.draft, pictureUrl);

function openEditor(id: string): void {
  const theme = ownTheme(id);
  if (!theme) return;
  if (state?.appearance.theme !== id) update({ appearance: { theme: id } });
  editing = { id, draft: structuredClone(theme.content), before: structuredClone(theme.content), unsaved: 0 };
  buildEditor();
  controlsEl.hidden = true;
  editorEl.hidden = false;
  editorEl.scrollTop = 0;
}

function closeEditor(): void {
  void flushDraft();
  editing = null;
  editorEl.hidden = true;
  controlsEl.hidden = false;
  paintOwnThemes();
  paint();
}

/** The file changed outside the editor (an agent, a text editor): show it, unless a change made here is still on its way. */
function followFile(): void {
  if (!editing) return;
  const theme = ownTheme(editing.id);
  if (!theme) closeEditor();
  else if (!editing.unsaved) {
    if (JSON.stringify(theme.content) !== JSON.stringify(editing.draft)) editing.draft = structuredClone(theme.content);
    paintEditor();
  }
}

/** Puts the draft in place of the file's version: here at once, while the overlays follow when main has the file. */
function showDraft(): void {
  const theme = editing && ownTheme(editing.id);
  if (theme) Object.assign(theme, { content: editing!.draft, theme: draftTheme(), notes: themeNotes(draftTheme()), problems: [], stale: false });
}

function edit(change: (draft: ThemeFile) => void): void {
  if (!editing) return;
  change(editing.draft);
  editing.unsaved++;
  showDraft();
  paintEditor();
  paint();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushDraft(), 150);
}

async function flushDraft(): Promise<void> {
  clearTimeout(saveTimer);
  const now = editing;
  if (!now?.unsaved) return;
  const sent = now.unsaved;
  try {
    await api.saveTheme(now.id, now.draft);
    say('Saved');
  } catch {
    say('Could not save the theme file');
  }
  now.unsaved -= sent;
}

function paintEditor(): void {
  for (const painter of editorPainters) painter();
}

/** A colour well and the colour as text, which also takes a pasted code. */
function colorField(label: string, title: string, read: () => string, write: (hex: string) => void): HTMLElement {
  const well = el('input', { type: 'color', 'aria-label': label });
  const code = el('input', { type: 'text', class: 'code', 'aria-label': `${label} code`, spellcheck: 'false', maxlength: '9' });
  // The well has no opacity: a see-through colour keeps its own.
  well.addEventListener('input', () => write(well.value + read().slice(7)));
  code.addEventListener('input', () => {
    const hex = parseStyleColor(code.value);
    code.classList.toggle('bad', !hex);
    if (hex && code.value.replace('#', '').length >= 6) write(hex);
  });
  code.addEventListener('blur', () => {
    code.value = read();
    code.classList.remove('bad');
  });
  editorPainters.push(() => {
    const hex = read();
    well.value = hex.slice(0, 7);
    if (document.activeElement !== code) code.value = hex;
  });
  return el('span', { class: 'color-field', ...(title && { title }) }, well, code);
}

function mainColor(key: MainColor): HTMLElement {
  return el(
    'div',
    { class: 'main-color', 'data-color': key },
    el('span', { class: 'main-label' }, MAIN_LABELS[key]),
    colorField(MAIN_LABELS[key], '', () => themeColors(draftTheme())[key]!.slice(0, 7), (hex) =>
      edit((draft) => {
        const solid = hex.slice(0, 7);
        Object.assign(draft.colors, { [key]: solid }, shadesFor(key, { ...themeColors(draftTheme()), [key]: solid }));
      }),
    ),
  );
}

function colorRow(entry: ThemeColor): HTMLElement {
  const reset = button('↺', `Back to the colour of the theme it is based on`, () => edit((draft) => void delete draft.colors[entry.key]), 'nudge');
  reset.setAttribute('aria-label', `Reset ${entry.label}`);
  editorPainters.push(() => (reset.style.visibility = editing?.draft.colors[entry.key] ? 'visible' : 'hidden'));
  return el(
    'div',
    { class: 'color-row', 'data-color': entry.key, title: entry.paints },
    el('span', { class: 'color-label' }, entry.label),
    colorField(entry.label, '', () => themeColors(draftTheme())[entry.key]!, (hex) =>
      edit((draft) => void (draft.colors[entry.key] = entry.key === 'panel' ? hex.slice(0, 7) : hex)),
    ),
    reset,
  );
}

function pictureSlider(id: string, label: string, limits: { min: number; max: number; step: number }, read: () => number, write: (n: number) => void, show: (n: number) => string): HTMLElement {
  const input = el('input', { type: 'range', id, min: String(limits.min), max: String(limits.max), step: String(limits.step) });
  const value = el('output', { class: 'slider-value', for: id });
  input.addEventListener('input', () => write(Number(input.value)));
  editorPainters.push(() => {
    input.value = String(read());
    value.textContent = show(read());
  });
  return el('div', { class: 'slider' }, el('div', { class: 'slider-head' }, el('label', { for: id }, label), value), el('div', { class: 'slider-row' }, input));
}

function pictureSection(): HTMLElement {
  const note = el('p', { class: 'hint' });
  const choose = button('Choose picture...', 'PNG, JPG or WebP. It is copied into the themes folder', () => {
    void api.choosePicture().then((picked) => {
      if (!picked) return;
      if ('error' in picked) {
        note.textContent = picked.error;
        return;
      }
      note.textContent = '';
      // A picture that hides the panel colour makes the text hard to read: start faint.
      edit((draft) => Object.assign(draft, { picture: picked.file, pictureStrength: draft.pictureStrength ?? 0.3 }));
    });
  });
  const remove = button('Remove', '', () =>
    edit((draft) => {
      // A theme based on one with a picture has to say it wants none.
      draft.picture = themeById(draft.basedOn ?? '').art ? null : undefined;
      delete draft.pictureStrength;
      delete draft.pictureWidth;
    }),
  );
  const sliders = el(
    'div',
    { class: 'sliders' },
    pictureSlider('picture-strength', 'Strength', PICTURE_STRENGTH, () => draftTheme().art?.strength ?? PICTURE_STRENGTH.default, (n) => edit((d) => void (d.pictureStrength = n)), percent),
    pictureSlider('picture-width', 'Width', { ...PICTURE_WIDTH, max: 1600 }, () => draftTheme().art?.width ?? PICTURE_WIDTH.default, (n) => edit((d) => void (d.pictureWidth = n)), (n) => `${n} px`),
  );
  editorPainters.push(() => {
    const art = draftTheme().art;
    remove.hidden = !art && !editing?.draft.picture;
    sliders.hidden = !art;
  });
  return el('section', { class: 'group' }, el('h2', {}, 'Picture'), el('div', { class: 'own-actions' }, choose, remove), note, sliders);
}

function buildEditor(): void {
  editorPainters = [];
  const name = el('input', { type: 'text', id: 'theme-name', class: 'text-input', maxlength: '60', spellcheck: 'false' });
  name.addEventListener('input', () => {
    if (name.value.trim()) edit((draft) => void (draft.name = name.value.trim()));
  });
  const base = el('select', { id: 'theme-base', class: 'text-input' }, ...OVERLAY_THEMES.map((t) => el('option', { value: t.id }, t.name)));
  base.addEventListener('change', () => edit((draft) => void (draft.basedOn = base.value)));
  const undo = button('Undo changes', 'Back to how it was when you opened it here', () =>
    edit((draft) => {
      for (const key of Object.keys(draft)) delete draft[key as keyof ThemeFile];
      Object.assign(draft, structuredClone(editing!.before));
    }),
  );
  const notes = el('div', { class: 'editor-notes' });
  editorPainters.push(() => {
    const draft = editing!.draft;
    if (document.activeElement !== name) name.value = draft.name;
    base.value = themeById(draft.basedOn ?? '').id;
    undo.disabled = JSON.stringify(draft) === JSON.stringify(editing!.before);
    const theme = ownTheme(editing!.id);
    notes.replaceChildren(...[theme && problemList(theme)].filter((n) => !!n));
  });
  const id = editing!.id;
  editorEl.replaceChildren(
    el('div', { class: 'editor-head' }, button('Done', '', closeEditor, 'btn primary'), undo),
    el('label', { class: 'editor-field' }, 'Name', name),
    notes,
    el('section', { class: 'group' }, el('h2', {}, 'Main colours'), el('div', { class: 'main-colors' }, ...MAIN_COLORS.map(mainColor)), el('p', { class: 'hint' }, 'Each one also sets the shades that go with it.')),
    el(
      'section',
      { class: 'group' },
      el('h2', {}, 'Every colour'),
      ...THEME_COLOR_GROUPS.map((g) => el('details', { class: 'color-group' }, el('summary', {}, g.name), el('div', { class: 'color-rows' }, ...g.colors.map(colorRow)))),
    ),
    pictureSection(),
    el(
      'section',
      { class: 'group' },
      el('h2', {}, 'This theme'),
      el('label', { class: 'editor-field' }, 'Based on', base),
      el(
        'div',
        { class: 'own-actions' },
        button('Copy theme', 'Copies its file, to send to a friend. They press Paste theme', () => void flushDraft().then(() => api.copyTheme(id)).then(() => say('Copied'))),
        button('Duplicate', 'A new theme that starts as this one', () => void flushDraft().then(() => api.createTheme(id)).then((r) => added(r, true))),
        button('Delete', 'Moves its file to the recycle bin', () => {
          clearTimeout(saveTimer);
          if (editing) editing.unsaved = 0;
          void api.deleteTheme(id).then(
            (next) => {
              state = next;
              if (editing) closeEditor();
              paint();
              say('Moved to the recycle bin');
            },
            () => say('Could not delete the file'),
          );
        }, 'btn danger'),
      ),
    ),
  );
  paintEditor();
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
          el('div', { class: 'mod-head' }, el('span', { class: 'pill subtle side' }, side), el('span', { class: 'affix' }, affix), el('span', { class: `tier-word ${cls}` }, tier === 'T1' ? 'Best' : 'Great')),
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
  const ownList = own.themes.map((t) => t.theme);
  applyVars(previewEl, appearanceVars(appearance, themeArtUrl, ownList));
  // CSS zoom, as the overlay's own zoom factor: the panel grows, width included.
  priceSample.style.setProperty('zoom', String(overlayScale));
  for (const card of controlsEl.querySelectorAll<HTMLElement>('.theme')) {
    card.setAttribute('aria-checked', String(card.dataset.theme === themeById(appearance.theme, ownList).id));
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
    if (editing) closeEditor();
    state = next;
    paint();
    say('Defaults restored');
  });
});

const onClick = (id: string, click: () => void): void => document.getElementById(id)!.addEventListener('click', click);
onClick('new-theme', () => {
  if (state) void api.createTheme(themeById(state.appearance.theme, own.themes.map((t) => t.theme)).id).then((r) => added(r, true));
});
onClick('paste-theme', () => void api.pasteTheme().then((r) => added(r, false)));
onClick('open-themes', () => void api.openThemes());
onClick('copy-instructions', () => void api.copyInstructions().then(() => say('Copied: paste it to your AI agent')));
window.addEventListener('beforeunload', () => void flushDraft());
api.onThemes(tookThemes);

void Promise.all([api.get(), api.themes()]).then(([s, themes]) => {
  own = themes;
  paintOwnThemes();
  state = s;
  paint();
  document.body.classList.add('ready');
});
