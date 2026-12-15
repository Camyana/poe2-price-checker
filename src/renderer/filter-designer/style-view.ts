/**
 * Style page of the designer's simple mode (and a step of the setup
 * wizard): whole-filter colour themes. NeverSink's own look comes first;
 * the others recolour every label the way FilterBlade's styles do, and
 * switching back gives NeverSink's colours again. See core/filter/themes.ts.
 */
import {
  applyTheme,
  baseTypes,
  blocks,
  detectTheme,
  FILTER_THEMES,
  readStyle,
  slotOf,
  themeStyle,
  type FilterBlock,
  type FilterDocument,
  type FilterStyle,
  type FilterTheme,
  type ThemeSlot,
  type ThemeState,
} from '../../core/filter';
import { icon } from './icons';
import { h, itemLabel } from './preview';

/** What the style page needs from the designer. */
export interface StyleHost {
  doc(): FilterDocument | null;
  edit(change: (doc: FilterDocument) => void, key?: string): void;
  status(message: string, warn?: boolean): void;
}

/** Below this share of NeverSink's own colours, a style would only recolour part of the filter. */
const MIN_MATCH = 0.6;

/** Stand-ins when the filter has no rule for a look, with NeverSink's font sizes. */
const FALLBACK: Partial<Record<ThemeSlot, { name: string; size: number }>> = {
  jackpot: { name: 'Mirror of Kalandra', size: 45 },
  currencyA: { name: 'Divine Orb', size: 45 },
  currencyB: { name: 'Orb of Annulment', size: 42 },
  currencyC: { name: 'Exalted Orb', size: 42 },
  currencyD: { name: 'Regal Orb', size: 40 },
  currencyE: { name: 'Orb of Augmentation', size: 40 },
  uniqueA: { name: 'Unique, top tier', size: 45 },
  uniqueB: { name: 'Unique', size: 42 },
  uniqueC: { name: 'Unique, low', size: 40 },
  fragmentA: { name: 'Breach Splinter', size: 45 },
  fragmentB: { name: 'Fragment', size: 42 },
  fragmentC: { name: 'Simulacrum Splinter', size: 42 },
  fragmentD: { name: 'Fragment, low', size: 40 },
  xenoA: { name: 'Bloodvial', size: 45 },
  xenoC: { name: 'Verisium', size: 42 },
  exoticB: { name: 'Exotic base', size: 42 },
  gem: { name: 'Uncut Skill Gem', size: 42 },
  jewelleryTiered: { name: 'Rare ring', size: 42 },
  chanceA: { name: 'Chancing base', size: 45 },
  mapHigh: { name: 'Waystone (Tier 15)', size: 32 },
};

/** What each card shows: the top tiers people notice first. */
const CARD_SLOTS: ThemeSlot[] = ['jackpot', 'currencyA', 'currencyC', 'uniqueA', 'fragmentA'];

/** The bigger preview, row by row. */
const PREVIEW_ROWS: { label: string; slots: ThemeSlot[] }[] = [
  { label: 'Currency', slots: ['jackpot', 'currencyA', 'currencyB', 'currencyC', 'currencyD', 'currencyE'] },
  { label: 'Uniques', slots: ['uniqueA', 'uniqueB', 'uniqueC'] },
  { label: 'Fragments', slots: ['fragmentA', 'fragmentB', 'fragmentC', 'fragmentD'] },
  { label: 'Other', slots: ['xenoA', 'xenoC', 'exoticB', 'gem', 'jewelleryTiered', 'chanceA', 'mapHigh'] },
];

interface Sample {
  name: string;
  size: number;
}

/** Where to look first for a slot's sample: currency looks on currency, unique looks on uniques… */
const SAMPLE_TYPES: [RegExp, string[]][] = [
  [/^(jackpot|currency)/, ['currency']],
  [/^unique/, ['uniques']],
  [/^(fragment|splinter)/, ['fragments->generic', 'maplike->special']],
  [/^xeno/, ['xenotiering']],
  [/^gem/, ['gems->uncut', 'gems->special']],
  [/^exotic/, ['exoticbases']],
  [/^map/, ['waystones']],
];

/** Names everyone knows, shown when a look's rules have them. */
const KNOWN = [
  'Mirror of Kalandra', 'Divine Orb', 'Orb of Annulment', 'Exalted Orb', 'Chaos Orb', 'Regal Orb', 'Vaal Orb',
  'Orb of Alchemy', 'Orb of Augmentation', 'Orb of Transmutation', "Gemcutter's Prism", "Artificer's Orb",
];

/** A real item from the filter for each look, so the preview shows the player's own drops. */
function samples(doc: FilterDocument, theme: FilterTheme): Map<ThemeSlot, Sample> {
  const bySlot = new Map<ThemeSlot, FilterBlock[]>();
  for (const block of blocks(doc)) {
    if (!block.enabled || block.visibility === 'Hide' || !baseTypes(block).length) continue;
    const slot = slotOf(block, theme);
    if (!slot) continue;
    const list = bySlot.get(slot) ?? [];
    list.push(block);
    bySlot.set(slot, list);
  }
  const used = new Set<string>();
  const found = new Map<ThemeSlot, Sample>();
  for (const [slot, list] of bySlot) {
    const types = SAMPLE_TYPES.find(([re]) => re.test(slot))?.[1] ?? [];
    const rank = (b: FilterBlock) => {
      const i = types.indexOf(b.type ?? '');
      return i === -1 ? types.length : i;
    };
    const ordered = [...list].sort((a, b) => rank(a) - rank(b));
    let pick: { block: FilterBlock; name: string } | undefined;
    for (const block of ordered) {
      const names = baseTypes(block);
      const known = KNOWN.find((k) => names.includes(k) && !used.has(k));
      if (known) {
        pick = { block, name: known };
        break;
      }
    }
    if (!pick) {
      for (const block of ordered) {
        const name = baseTypes(block).find((n) => !used.has(n));
        if (name) {
          pick = { block, name };
          break;
        }
      }
    }
    if (!pick) continue;
    used.add(pick.name);
    found.set(slot, { name: pick.name, size: readStyle(pick.block).fontSize ?? FALLBACK[slot]?.size ?? 40 });
  }
  return found;
}

function label(theme: FilterTheme, slot: ThemeSlot, known: Map<ThemeSlot, Sample>, scale: number): HTMLElement {
  const sample = known.get(slot) ?? FALLBACK[slot] ?? { name: slot, size: 40 };
  const style: FilterStyle = { ...themeStyle(theme, slot), fontSize: sample.size };
  const el = itemLabel(style, sample.name, 'Show', scale);
  el.dataset.slot = slot;
  return el;
}

/** Whether styles can recolour this filter (its colours are mostly a theme's). */
export function styleSupported(doc: FilterDocument): boolean {
  const state = detectTheme(doc);
  return state.styled > 0 && state.matched / state.styled >= MIN_MATCH;
}

/** The filter's current style name, for the Home tile. */
export function styleName(doc: FilterDocument): string {
  const state = detectTheme(doc);
  return state.styled && state.matched / state.styled >= MIN_MATCH ? state.theme.name : 'Custom';
}

function choose(host: StyleHost, theme: FilterTheme, state: ThemeState): void {
  if (theme.id === state.theme.id) return;
  let restyled = 0;
  host.edit((d) => {
    restyled = applyTheme(d, theme.id, state.theme.id).restyled;
  });
  host.status(`${theme.name} style: ${restyled} rules recoloured. Save to see it in game.`);
}

/** The style cards. `preview` (the big preview) follows the hovered card. */
export function styleGrid(host: StyleHost, doc: FilterDocument, preview?: (theme: FilterTheme) => void): HTMLElement {
  const state = detectTheme(doc);
  const ok = state.styled > 0 && state.matched / state.styled >= MIN_MATCH;
  const known = samples(doc, state.theme);
  const grid = h('div', { class: 's-styles', id: 's-styles' });
  for (const theme of FILTER_THEMES) {
    const active = ok && theme.id === state.theme.id;
    const ground = h('div', { class: 's-style-ground' }, ...CARD_SLOTS.map((slot) => label(theme, slot, known, 0.3)));
    const card = h(
      'button',
      {
        class: `s-style-card${active ? ' active' : ''}`,
        'data-theme': theme.id,
        'aria-pressed': active ? 'true' : 'false',
        disabled: !ok,
        onclick: () => choose(host, theme, state),
      },
      ground,
      h(
        'span',
        { class: 's-style-foot' },
        h('span', { class: 's-style-swatches', 'aria-hidden': 'true' }, ...theme.swatches.map((c) => h('i', { style: `background:${c}` }))),
        h('span', { class: 's-style-name' }, theme.name),
        h('span', { class: 's-kicker' }, theme.blurb),
      ),
      active ? h('span', { class: 's-check' }, icon('check', 14)) : null,
    );
    if (preview) {
      card.addEventListener('mouseenter', () => preview(theme));
      card.addEventListener('focus', () => preview(theme));
    }
    grid.append(card);
  }
  if (ok) return grid;
  return h(
    'div',
    { class: 's-stack' },
    h('p', { class: 's-note', id: 's-style-unsupported' }, state.styled ? 'This filter uses its own colours, so styles can\'t recolour it. They work on NeverSink and FilterBlade filters.' : 'This filter sets no colours.'),
    grid,
  );
}

/** The Style page: cards, then a bigger preview of the hovered (else current) style. */
export function stylePage(host: StyleHost, doc: FilterDocument): HTMLElement {
  const state = detectTheme(doc);
  const known = samples(doc, state.theme);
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
  grid.addEventListener('mouseleave', () => show(state.theme));
  return h('div', { class: 's-stack s-style' }, grid, h('section', { class: 's-card' }, title, big));
}
