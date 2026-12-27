/**
 * Style page of the designer's simple mode (and a step of the setup
 * wizard): whole-filter colour themes. NeverSink's own look comes first;
 * the others recolour every label the way FilterBlade's styles do, and
 * switching back gives NeverSink's colours again. See core/filter/themes.ts.
 *
 * Under them are the player's own (core/filter/custom-styles.ts): files in
 * the app's styles folder, made in style-editor.ts or by their AI
 * (style-ai.ts).
 */
import {
  detectTheme,
  FILTER_THEMES,
  looksOf,
  sameLooks,
  sameStyleName,
  themeLook,
  writeStyleFile,
  type CustomStyle,
  type FilterDocument,
  type FilterTheme,
  type ThemeSlot,
  type ThemeState,
} from '../../core/filter';
import { styleFileName } from '../../core/style-file';
import { icon } from './icons';
import { h } from './preview';
import { openStyleAi } from './style-ai';
import { inUse, lookLabel, samples, supported, useStyle, type Sample, type StyleHost } from './style-common';
import { draftFrom, editStyle, styleEditor } from './style-editor';

/** What each card shows: the top tiers people notice first. */
const CARD_SLOTS: ThemeSlot[] = ['jackpot', 'currencyA', 'currencyC', 'uniqueA', 'fragmentA'];

/** The bigger preview, row by row. */
const PREVIEW_ROWS: { label: string; slots: ThemeSlot[] }[] = [
  { label: 'Currency', slots: ['jackpot', 'currencyA', 'currencyB', 'currencyC', 'currencyD', 'currencyE'] },
  { label: 'Uniques', slots: ['uniqueA', 'uniqueB', 'uniqueC'] },
  { label: 'Fragments', slots: ['fragmentA', 'fragmentB', 'fragmentC', 'fragmentD'] },
  { label: 'Other', slots: ['xenoA', 'xenoC', 'exoticB', 'gem', 'jewelleryTiered', 'chanceA', 'mapHigh'] },
];

const label = (theme: FilterTheme, slot: ThemeSlot, known: Map<ThemeSlot, Sample>, scale: number) => lookLabel(themeLook(theme, slot), slot, known, scale);

/** One style as a card. `preview` (the big preview) follows the hovered card. */
function styleCard(host: StyleHost, theme: FilterTheme, state: ThemeState, known: Map<ThemeSlot, Sample>, preview?: (theme: FilterTheme) => void): HTMLElement {
  const active = inUse(theme, state);
  const changed = active && !sameLooks(theme, state.theme);
  const ground = h('div', { class: 's-style-ground' }, ...CARD_SLOTS.map((slot) => label(theme, slot, known, 0.3)));
  const card = h(
    'button',
    {
      class: `s-style-card${active ? ' active' : ''}${changed ? ' changed' : ''}`,
      'data-theme': theme.id,
      'aria-pressed': active ? 'true' : 'false',
      disabled: !supported(state),
      onclick: () => (!active || changed) && useStyle(host, theme),
    },
    ground,
    h(
      'span',
      { class: 's-style-foot' },
      h('span', { class: 's-style-swatches', 'aria-hidden': 'true' }, ...theme.swatches.map((c) => h('i', { style: `background:${c}` }))),
      h('span', { class: 's-style-name' }, theme.name),
      h('span', { class: 's-kicker' }, changed ? 'Changed since. Click to update your filter' : theme.blurb),
    ),
    active ? h('span', { class: 's-check' }, icon(changed ? 'refresh' : 'check', 14)) : null,
  );
  if (preview) {
    card.addEventListener('mouseenter', () => preview(theme));
    card.addEventListener('focus', () => preview(theme));
  }
  return card;
}

/** The style cards: the built-in ones, and for the setup wizard the player's own after them. */
export function styleGrid(host: StyleHost, doc: FilterDocument, preview?: (theme: FilterTheme) => void): HTMLElement {
  const state = detectTheme(doc);
  const known = samples(doc, state.theme);
  const mine = preview ? [] : host.styles.list().flatMap((s) => (s.theme ? [s.theme] : []));
  const grid = h('div', { class: 's-styles', id: 's-styles' }, ...[...FILTER_THEMES, ...mine].map((theme) => styleCard(host, theme, state, known, preview)));
  if (supported(state)) return grid;
  return h(
    'div',
    { class: 's-stack' },
    h('p', { class: 's-note', id: 's-style-unsupported' }, state.styled ? 'This filter uses its own colours, so styles can\'t recolour it. They work on NeverSink and FilterBlade filters.' : 'This filter sets no colours.'),
    grid,
  );
}

/** What is wrong with a style file, or may be. */
function troubles(style: CustomStyle): HTMLElement | null {
  const all = [...style.problems, ...style.notes];
  if (!all.length) return null;
  const more = all.length - 4;
  return h(
    'div',
    { class: `s-style-trouble${style.theme ? '' : ' bad'}`, 'data-file': style.file },
    h('b', {}, style.theme ? `${style.name}: ${style.problems.length ? 'parts left out' : 'worth a look'}` : `${style.file} can't be used`),
    h('ul', {}, ...all.slice(0, 4).map((p) => h('li', {}, p)), more > 0 ? h('li', {}, `and ${more} more (all in _check.json in the styles folder)`) : null),
  );
}

/** "Your styles": the player's files, and ways to get one. */
function ownStyles(host: StyleHost, doc: FilterDocument, state: ThemeState, preview: (theme: FilterTheme) => void): HTMLElement {
  const known = samples(doc, state.theme);
  const list = host.styles.list();
  const usable = list.filter((s) => s.theme);
  const grid = h('div', { class: 's-styles', id: 's-my-styles' });
  for (const style of usable) {
    grid.append(
      h(
        'div',
        { class: 's-style-own', 'data-file': style.file },
        styleCard(host, style.theme!, state, known, preview),
        h(
          'span',
          { class: 's-style-tools' },
          h('button', { class: 'btn ghost icon', 'data-do': 'edit', title: `Edit ${style.name}`, 'aria-label': `Edit ${style.name}`, onclick: () => editStyle(host, { ...draftFrom(style.source!), file: style.file }) }, icon('pencil', 16)),
          h('button', { class: 'btn ghost icon', 'data-do': 'delete', title: `Delete ${style.name}`, 'aria-label': `Delete ${style.name}`, onclick: () => void host.styles.remove(style) }, icon('trash', 16)),
        ),
      ),
    );
  }
  // A friend's filter brings its style along without the file.
  const carried = supported(state) && state.theme.custom && !usable.some((s) => sameStyleName(s.name, state.theme.name)) ? state.theme : undefined;
  if (carried) {
    const keep = async () => {
      const file = styleFileName(carried.name, list.map((s) => s.file));
      const text = writeStyleFile({ name: carried.name, basedOn: FILTER_THEMES[0]!.id, looks: looksOf(carried) });
      if (await host.styles.save(file, text)) host.status(`${carried.name} is in your styles now.`);
    };
    grid.append(
      h(
        'div',
        { class: 's-style-own' },
        styleCard(host, { ...carried, blurb: 'Came with this filter' }, state, known, preview),
        h('span', { class: 's-style-tools' }, h('button', { class: 'btn', id: 's-style-keep', title: 'Save it as a style of yours, for your other filters', onclick: () => void keep() }, 'Keep')),
      ),
    );
  }
  const now = supported(state) ? state.theme : FILTER_THEMES[0]!;
  return h(
    'section',
    { class: 's-card', id: 's-own-styles' },
    h(
      'div',
      { class: 's-card-head' },
      h('div', { class: 's-sub' }, 'Your styles'),
      h(
        'div',
        { class: 's-card-tools' },
        h(
          'button',
          {
            class: 'btn',
            id: 's-style-new',
            title: 'Start from the style you have now and pick your own colours',
            onclick: () => editStyle(host, { ...draftFrom({ name: '', basedOn: now.custom ? FILTER_THEMES[0]!.id : now.id, looks: looksOf(now) }) }),
          },
          icon('palette', 16),
          'New style',
        ),
        h('button', { class: 'btn', id: 's-style-ai', title: 'Instructions for Claude, ChatGPT or any other AI to make one for you', onclick: () => openStyleAi(host) }, icon('wand', 16), 'Make with AI'),
        h('button', { class: 'btn ghost', id: 's-style-folder', title: 'Each style is a file here: copy one to share it, or drop a friend\'s in', onclick: () => host.styles.openFolder() }, icon('folder', 16), 'Open folder'),
      ),
    ),
    grid.childElementCount ? grid : h('p', { class: 's-note', id: 's-no-styles' }, 'None yet. Pick your own colours, or tell your AI what you want.'),
    ...list.map(troubles),
  );
}

/** The Style page: cards, then a bigger preview of the hovered (else current) style. */
export function stylePage(host: StyleHost, doc: FilterDocument): HTMLElement {
  const state = detectTheme(doc);
  const known = samples(doc, state.theme);
  const editor = styleEditor(host, known);
  if (editor) return editor;
  const big = h('div', { class: 's-style-preview', id: 's-style-preview' });
  const title = h('div', { class: 's-sub' });
  const show = (theme: FilterTheme) => {
    title.textContent = theme.name;
    big.replaceChildren(
      ...PREVIEW_ROWS.map((row) =>
        h(
          'div',
          { class: 's-style-row' },
          h('span', { class: 's-style-row-label' }, row.label),
          h('div', { class: 's-style-row-labels' }, ...row.slots.map((slot) => label(theme, slot, known, 0.36))),
        ),
      ),
    );
  };
  show(state.theme);
  const grid = styleGrid(host, doc, show);
  const own = ownStyles(host, doc, state, show);
  for (const cards of [grid, own]) cards.addEventListener('mouseleave', () => show(state.theme));
  return h('div', { class: 's-stack s-style' }, grid, own, h('section', { class: 's-card', id: 's-style-big' }, title, big));
}
