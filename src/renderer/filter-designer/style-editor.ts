/**
 * The style editor on the Style page: every look of a filter as the drop it
 * colours; click one and pick its colours. Saves the same kind of file as the
 * player's AI would write (core/filter/custom-styles.ts), and puts the style
 * on the open filter.
 */
import {
  contrast,
  FILTER_THEMES,
  LOOK_GROUPS,
  LOOK_INFO,
  LOOK_PARTS,
  lookNeeds,
  looksOf,
  MAX_STYLE_NAME,
  MIN_CONTRAST,
  readColor,
  detectTheme,
  readFilterStyle,
  sameStyleName,
  settleLook,
  styleNameProblem,
  writeColor,
  writeStyleFile,
  type LookPart,
  type Rgba,
  type StyleSource,
  type ThemeLook,
  type ThemeSlot,
} from '../../core/filter';
import { styleFileName } from '../../core/style-file';
import { icon } from './icons';
import { h } from './preview';
import { inUse, lookLabel, useStyle, type Sample, type StyleHost } from './style-common';

type Looks = Record<ThemeSlot, ThemeLook>;

/** A style being made or changed. */
export interface StyleDraft extends StyleSource {
  /** Its file; a new style gets one when it is first saved. */
  file?: string;
  /** The looks it was opened with, for "Reset". */
  start: Looks;
}

const ui = {
  draft: undefined as StyleDraft | undefined,
  slot: 'jackpot' as ThemeSlot,
  undo: [] as Looks[],
  /** What the last change was to, so dragging a colour is one undo step. */
  lastEdit: undefined as string | undefined,
  /** Kept while the editor is open: a redraw of the page would close the colour picker. */
  el: undefined as HTMLElement | undefined,
  repaint: undefined as (() => void) | undefined,
};

const PART_NAMES: Record<LookPart, string> = { text: 'Text', border: 'Border', background: 'Background' };

export function draftFrom(source: StyleSource): StyleDraft {
  return { ...source, start: source.looks };
}

export function editStyle(host: StyleHost, draft: StyleDraft): void {
  ui.draft = draft;
  ui.slot = 'jackpot';
  ui.undo = [];
  ui.lastEdit = undefined;
  ui.el = undefined;
  host.rerender();
  document.querySelector('.s-page')?.scrollTo({ top: 0 });
}

function close(host: StyleHost): void {
  ui.draft = undefined;
  ui.el = undefined;
  ui.repaint = undefined;
  host.rerender();
}

/** Ctrl+Z in the editor takes back a colour, not a change to the filter under it. True when it took the key. */
export function styleEditorUndo(): boolean {
  if (!ui.draft || !ui.el?.isConnected) return false;
  const last = ui.undo.pop();
  if (last) {
    ui.draft.looks = last;
    ui.lastEdit = undefined;
    ui.repaint?.();
  }
  return true;
}

function change(looks: Looks, key?: string): void {
  const draft = ui.draft!;
  if (!key || key !== ui.lastEdit) ui.undo.push(draft.looks);
  ui.lastEdit = key;
  draft.looks = looks;
}

function setPart(slot: ThemeSlot, part: LookPart, color: Rgba | undefined, key?: string): void {
  const draft = ui.draft!;
  const now = draft.looks[slot];
  const look = Object.fromEntries(LOOK_PARTS.flatMap((p) => (now[p] ? [[p, now[p]!.rgba]] : []))) as Partial<Record<LookPart, Rgba>>;
  if (color) look[part] = color;
  else delete look[part];
  change({ ...draft.looks, [slot]: settleLook(slot, look) }, key && `${slot}.${part}.${key}`);
}

/** One of a look's colours: picker, hex and opacity. `changed` repaints what shows it. */
function colorRow(part: LookPart, changed: () => void): HTMLElement {
  const { slot } = ui;
  const value = ui.draft!.looks[slot][part]?.rgba;
  const optional = !lookNeeds(slot, part);
  const shown = value ?? { r: 255, g: 255, b: 255, a: 255 };
  const color = h('input', { type: 'color', 'data-part': part, value: writeColor({ ...shown, a: 255 }), disabled: !value, 'aria-label': `${PART_NAMES[part]} colour` });
  const hex = h('input', { type: 'text', class: 's-ed-hex', 'data-part': part, value: value ? writeColor(value) : 'none', disabled: !value, spellcheck: 'false', maxlength: 9, 'aria-label': `${PART_NAMES[part]} colour code` });
  const alpha = h('input', { type: 'range', 'data-part': part, min: 0, max: 255, value: shown.a, disabled: !value, 'aria-label': `${PART_NAMES[part]} opacity` });
  const opacity = h('span', { class: 's-ed-opacity' });
  const paintOpacity = () => (opacity.textContent = `${Math.round((Number(alpha.value) / 255) * 100)}% solid`);
  paintOpacity();
  const pick = () => {
    const next = { ...readColor(color.value)!, a: Number(alpha.value) };
    setPart(slot, part, next, 'pick');
    paintOpacity();
    hex.value = writeColor(next);
    hex.classList.remove('bad');
    changed();
  };
  color.addEventListener('input', pick);
  alpha.addEventListener('input', pick);
  hex.addEventListener('input', () => {
    const next = readColor(hex.value);
    hex.classList.toggle('bad', !next);
    if (!next) return;
    setPart(slot, part, next, 'type');
    color.value = writeColor({ ...next, a: 255 });
    alpha.value = String(next.a);
    paintOpacity();
    changed();
  });
  const name = optional
    ? h('label', { class: 's-ed-optional', title: 'Off leaves it to the game, or to the look this one is laid over' }, h('input', { type: 'checkbox', 'data-part': part, checked: !!value, onchange: (e) => (setPart(slot, part, (e.target as HTMLInputElement).checked ? shown : undefined), ui.repaint?.()) }), PART_NAMES[part])
    : h('span', {}, PART_NAMES[part]);
  return h('div', { class: `s-ed-color${value ? '' : ' off'}` }, name, color, hex, alpha, opacity);
}

async function save(host: StyleHost, problem: HTMLElement): Promise<void> {
  const draft = ui.draft!;
  const name = draft.name.replace(/\s+/g, ' ').trim();
  const others = host.styles.list().filter((s) => s.file !== draft.file);
  const wrong = styleNameProblem(name) ?? (others.some((s) => sameStyleName(s.name, name)) ? `You already have a style called ${name}.` : undefined);
  problem.textContent = wrong ?? '';
  if (wrong) {
    ui.el?.querySelector<HTMLInputElement>('#s-ed-name')?.focus();
    return;
  }
  const { start: _start, file: known, ...source } = draft;
  const file = known ?? styleFileName(name, others.map((s) => s.file));
  // A style of yours the filter is in follows; one it isn't in only changes on its card.
  const doc = host.doc();
  const old = known && host.styles.list().find((s) => s.file === known)?.theme;
  const follow = !known || (!!old && !!doc && inUse(old, detectTheme(doc)));
  const text = writeStyleFile({ ...source, name });
  if (!(await host.styles.save(file, text))) return;
  close(host);
  const theme = readFilterStyle(file, text).theme;
  if (!(follow && theme && useStyle(host, theme))) host.status(`Saved the style ${name}.`);
}

/** The open editor, or undefined when no style is being made. */
export function styleEditor(host: StyleHost, known: Map<ThemeSlot, Sample>): HTMLElement | undefined {
  if (!ui.draft) return undefined;
  if (ui.el) return ui.el;
  const draft = ui.draft;

  const panel = h('aside', { class: 's-ed-panel', id: 's-ed-panel' });
  const looks = h('div', { class: 's-ed-looks' });
  const drops = new Map<ThemeSlot, HTMLElement>();
  const problem = h('span', { class: 's-ed-problem', id: 's-ed-problem', role: 'alert' });
  const undo = h('button', { class: 'btn ghost', id: 's-ed-undo', title: 'Undo the last colour (Ctrl+Z)', onclick: () => styleEditorUndo() }, icon('undo', 16), 'Undo');

  const paintDrop = (slot: ThemeSlot) => {
    const drop = drops.get(slot)!;
    drop.replaceChildren(lookLabel(draft.looks[slot], slot, known, 0.36));
    drop.classList.toggle('active', slot === ui.slot);
    drop.setAttribute('aria-pressed', String(slot === ui.slot));
  };
  const paintPanel = () => {
    const { slot } = ui;
    const ground = h('div', { class: 's-ed-ground' });
    const hint = h('p', { class: 's-ed-hint' });
    const paint = () => {
      const look = draft.looks[slot];
      ground.replaceChildren(lookLabel(look, slot, known, 0.55));
      const dim = look.text && look.text.rgba.a > 0 && contrast(look.text.rgba, look.background?.rgba ?? { r: 0, g: 0, b: 0, a: 240 }) < MIN_CONTRAST;
      hint.textContent = dim ? 'Hard to read: make the text or the background lighter or darker.' : '';
    };
    paint();
    const changed = () => {
      paint();
      paintDrop(slot);
      undo.disabled = false;
    };
    panel.replaceChildren(
      ground,
      h('div', { class: 's-ed-what' }, LOOK_INFO[slot].label),
      ...LOOK_PARTS.map((part) => colorRow(part, changed)),
      hint,
      h(
        'button',
        {
          class: 'btn ghost',
          id: 's-ed-reset',
          title: 'Back to the colours this drop had when you opened the style',
          onclick: () => {
            change({ ...draft.looks, [slot]: draft.start[slot] });
            repaint();
          },
        },
        icon('undo', 16),
        'Reset this one',
      ),
    );
  };
  const repaint = () => {
    for (const slot of drops.keys()) paintDrop(slot);
    paintPanel();
    undo.disabled = !ui.undo.length;
  };
  ui.repaint = repaint;

  for (const { name, slots } of LOOK_GROUPS) {
    const row = h('div', { class: 's-ed-drops' });
    for (const slot of slots) {
      const drop = h('button', {
        class: 's-ed-drop',
        'data-slot': slot,
        title: LOOK_INFO[slot].label,
        onclick: () => {
          const last = ui.slot;
          ui.slot = slot;
          ui.lastEdit = undefined;
          paintDrop(last);
          paintDrop(slot);
          paintPanel();
        },
      });
      drops.set(slot, drop);
      row.append(drop);
    }
    looks.append(h('section', {}, h('h3', {}, name), row));
  }

  const own = host.styles.list().flatMap((s) => (s.theme && s.file !== draft.file ? [s.theme] : []));
  const from = h('select', { id: 's-ed-from', title: 'Start again from another style\'s colours' }, h('option', { value: '' }, 'Start from…'));
  for (const theme of [...FILTER_THEMES, ...own]) from.append(h('option', { value: theme.id }, theme.name));
  from.addEventListener('change', () => {
    const theme = [...FILTER_THEMES, ...own].find((t) => t.id === from.value);
    from.value = '';
    if (!theme) return;
    change(looksOf(theme));
    if (!theme.custom) draft.basedOn = theme.id;
    repaint();
  });
  const name = h('input', {
    type: 'text',
    id: 's-ed-name',
    value: draft.name,
    maxlength: MAX_STYLE_NAME,
    placeholder: 'Name your style',
    spellcheck: 'false',
    'aria-label': 'Style name',
    oninput: (e) => {
      draft.name = (e.target as HTMLInputElement).value;
      problem.textContent = '';
    },
  });
  repaint();
  ui.el = h(
    'div',
    { class: 's-ed', id: 's-style-editor' },
    h(
      'div',
      { class: 's-ed-bar' },
      name,
      from,
      problem,
      undo,
      h('button', { class: 'btn ghost', id: 's-ed-cancel', onclick: () => close(host) }, 'Cancel'),
      h('button', { class: 'btn primary', id: 's-ed-save', onclick: () => void save(host, problem) }, 'Save style'),
    ),
    looks,
    panel,
  );
  return ui.el;
}
