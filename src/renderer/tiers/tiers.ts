/**
 * The mod tier panel (F6): each explicit mod's tier, roll range and how high
 * it rolled, the full tier ladder on demand, and the abyss crafting card.
 * src/main/tier-checker.ts sends a TiersState over `window.tiers`; the tier
 * maths is in src/core/mods/tier-check.ts.
 */
import type { AbyssReport, LordModOption, ModTierRow, TierReport } from '../../core/mods/types';
import type { TiersBridge, TiersState } from '../../shared/tiers-ipc';

declare global {
  interface Window {
    tiers: TiersBridge;
  }
}

const api = window.tiers;
const panel = document.getElementById('panel')!;
const titlebar = document.getElementById('titlebar')!;
const content = document.getElementById('content')!;
const nameEl = document.getElementById('item-name')!;
const metaEl = document.getElementById('item-meta')!;
const tagsEl = document.getElementById('item-tags')!;

/** Rows whose tier ladder is open, by row index; kept while the same item is shown. */
const openLadders = new Set<number>();
let lordsOpen = false;
/** The abyss crafting card's details: folded until asked for, then remembered. */
const ABYSS_KEY = 'tiers.abyssOpen';
let abyssOpen = localStorage.getItem(ABYSS_KEY) === '1';
let lastKey = '';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) if (child) node.append(child);
  return node;
}

function pill(text: string, cls = ''): HTMLElement {
  return el('span', { class: `pill ${cls}`.trim() }, text);
}

/** Tier colour: T1 gold, T2-3 green, the top half amber, the rest grey. */
function tierClass(tier: number | undefined, count: number | undefined): string {
  if (!tier) return 'tier-unknown';
  if (tier === 1) return 'tier-1';
  if (tier <= 3) return 'tier-high';
  if (count && tier <= Math.ceil(count / 2)) return 'tier-mid';
  return 'tier-low';
}

/** The tier in a word, for players who don't know that T1 is the best. */
function tierWord(tier: number | undefined, count: number | undefined): string {
  return { 'tier-unknown': '', 'tier-1': 'Best', 'tier-high': 'Great', 'tier-mid': 'Good', 'tier-low': 'Weak' }[tierClass(tier, count)] ?? '';
}

function rangeText(row: ModTierRow): string {
  return row.values
    .filter((v) => v.max > v.min)
    .map((v) => `${v.min}–${v.max}`)
    .join(', ');
}

function modRow(row: ModTierRow, index: number, itemLevel?: number): HTMLElement {
  const tier = row.gameTier ?? row.tier;
  const badge = el(
    'div',
    {
      class: `tier-badge ${tierClass(tier, row.tierCount)}`,
      title: `${tier ? `Tier ${tier}${row.tierCount ? ` of ${row.tierCount}` : ''}. Tier 1 is the best.\n` : ''}${row.gameTier ? 'Tier from the game (Ctrl+Alt+C)' : 'Tier worked out from the mod table'}`,
    },
    el('b', {}, tier ? `T${tier}` : '?'),
    row.tierCount ? el('small', {}, `/${row.tierCount}`) : null,
  );

  const side = row.type ? pill(row.type === 'Prefix' ? 'P' : 'S', 'subtle side') : null;
  if (side) side.title = `${row.type}: an item has up to 3 prefixes and 3 suffixes`;
  const word = tierWord(tier, row.tierCount);
  const source =
    row.lord ? pill(row.lord, `lord lord-${row.lord.toLowerCase()}`)
    : row.source === 'desecrated' ? pill('Desecrated', 'desecrated')
    : row.source === 'fractured' ? pill('Fractured', 'subtle')
    : null;

  const head = el(
    'div',
    { class: 'mod-head' },
    side,
    row.affix ? el('span', { class: 'affix' }, row.affix) : null,
    source,
    word ? el('span', { class: `tier-word ${tierClass(tier, row.tierCount)}`, title: row.modLevel !== undefined ? `Needs item level ${row.modLevel}` : '' }, word) : null,
  );

  const lines = el('div', { class: 'mod-lines' }, ...row.lines.map((l) => el('div', {}, l)));

  let roll: HTMLElement | null = null;
  if (row.status === 'matched' && row.rollPercent !== undefined && rangeText(row)) {
    // Set through CSSOM: the page's CSP blocks inline style attributes.
    const fill = el('i');
    fill.style.width = `${row.rollPercent}%`;
    const bar = el('div', { class: 'roll-bar' }, fill);
    roll = el('div', { class: 'roll' }, bar, el('span', { class: 'roll-text' }, `${row.rollPercent}%  ·  ${rangeText(row)}`));
  }

  const notes: (HTMLElement | null)[] = [];
  if (row.status === 'out-of-range') {
    // An advanced copy names the tier, so there it's the roll that is off.
    const why = row.gameTier
      ? 'Outside this tier\u2019s range: an older roll that a Divine Orb updates, or a sanctified one.'
      : 'Value is outside this tier: two mods may share the stat. Ctrl+Alt+C shows them apart.';
    notes.push(el('div', { class: 'mod-note warning' }, why));
  } else if (row.status === 'unknown') {
    notes.push(el('div', { class: 'mod-note' }, 'Not in the mod table (new in a patch, or not an affix).'));
  }
  if (tier && row.bestTierAtItemLevel && row.bestTierAtItemLevel < tier && !row.desecratedOnly) {
    notes.push(
      el('div', { class: 'mod-note' }, `Item level ${itemLevel ?? '?'} can roll up to T${row.bestTierAtItemLevel}`),
    );
  }

  const wrap = el('div', { class: `mod ${row.desecratedOnly || row.source === 'desecrated' ? 'is-desecrated' : ''}` });
  const body = el('div', { class: 'mod-body' }, head, lines, roll, ...notes);
  const top = el('div', { class: 'mod-top' }, badge, body);
  wrap.append(top);

  if (row.ladder.length > 1) {
    const open = openLadders.has(index);
    const toggle = el('button', { class: 'ladder-toggle', 'aria-expanded': String(open) }, open ? 'Hide tiers' : `All ${row.ladder.length} tiers`);
    body.append(toggle);
    const list = el('ol', { class: 'ladder' });
    list.hidden = !open;
    const current = (row.tier ?? 0) - 1;
    row.ladder.forEach((step, i) => {
      list.append(
        el(
          'li',
          {
            class: [
              i === current ? 'current' : '',
              step.aboveItemLevel ? 'locked' : '',
              step.belowAncientFloor ? 'below-floor' : '',
            ].join(' ').trim(),
            title: step.aboveItemLevel ? 'Needs a higher item level' : step.belowAncientFloor ? 'An Ancient bone never rolls this tier' : '',
          },
          el('span', { class: 'step-tier' }, `T${step.tier}`),
          el('span', { class: 'step-text' }, step.text),
          el('span', { class: 'step-level' }, `lvl ${step.level}`),
        ),
      );
    });
    toggle.addEventListener('click', () => {
      if (openLadders.has(index)) openLadders.delete(index);
      else openLadders.add(index);
      list.hidden = !list.hidden;
      toggle.textContent = list.hidden ? `All ${row.ladder.length} tiers` : 'Hide tiers';
      toggle.setAttribute('aria-expanded', String(!list.hidden));
      fit();
    });
    wrap.append(list);
  }
  return wrap;
}

function lordList(mods: LordModOption[]): HTMLElement {
  const groups = new Map<string, LordModOption[]>();
  for (const m of mods) groups.set(m.lord, [...(groups.get(m.lord) ?? []), m]);
  const wrap = el('div', { class: 'lords' });
  for (const [lord, list] of groups) {
    wrap.append(
      el(
        'div',
        { class: 'lord-group' },
        el('div', { class: `lord-name lord-${lord.toLowerCase()}` }, `${lord}  ·  Omen of the ${lord === 'Ulaman' ? 'Sovereign' : lord === 'Amanamu' ? 'Liege' : 'Blackblooded'}`),
        el(
          'ul',
          {},
          ...list.map((m) =>
            el(
              'li',
              { class: m.blocked ? 'blocked' : '', title: m.blocked ? 'The item already has a mod from this group' : '' },
              pill(m.type === 'Prefix' ? 'P' : 'S', 'subtle side'),
              el('span', {}, m.text),
            ),
          ),
        ),
      ),
    );
  }
  return wrap;
}

function abyssCard(a: AbyssReport, itemLevel?: number): HTMLElement {
  const card = el('div', { class: `card abyss${abyssOpen ? '' : ' folded'}` });
  const status = a.canDesecrate
    ? pill('Can desecrate', 'ok')
    : a.hasDesecrated
      ? pill('Already desecrated', 'desecrated')
      : pill('Not eligible', 'danger');
  const head = el(
    'button',
    { class: 'abyss-head', type: 'button', 'aria-expanded': String(abyssOpen), title: 'What bones can do for this item' },
    el('span', { class: 'abyss-title' }, 'Abyss crafting'),
    a.bone ? pill(`${a.bone}`, 'subtle') : null,
    status,
    el('span', { class: 'chevron', 'aria-hidden': 'true' }),
  );
  head.addEventListener('click', () => {
    abyssOpen = !abyssOpen;
    localStorage.setItem(ABYSS_KEY, abyssOpen ? '1' : '0');
    card.classList.toggle('folded', !abyssOpen);
    head.setAttribute('aria-expanded', String(abyssOpen));
    fit();
  });
  card.append(head);
  card.append(
    el(
      'div',
      { class: 'slots' },
      slot('Prefixes', a.prefixes, a.maxAffixes),
      slot('Suffixes', a.suffixes, a.maxAffixes),
      a.unrevealed ? el('span', { class: 'slot unrevealed' }, `${a.unrevealed} unrevealed`) : null,
    ),
  );
  if (a.notes.length) card.append(el('ul', { class: 'abyss-notes' }, ...a.notes.map((n) => el('li', {}, n))));
  if (a.bone) {
    card.append(
      el(
        'div',
        { class: 'bones' },
        el('div', {}, el('b', {}, 'Gnawed: '), `item level ≤ ${a.gnawedMaxItemLevel}${itemLevel && itemLevel > a.gnawedMaxItemLevel ? ' (not this item)' : ''}`),
        el('div', {}, el('b', {}, 'Preserved: '), 'any item level, normal tier odds'),
        el('div', {}, el('b', {}, 'Ancient: '), `mod level ${a.ancientMinModLevel}+ (struck-through tiers can't roll)`),
      ),
    );
  }
  if (a.lordMods.length) {
    const toggle = el('button', { class: 'ladder-toggle lords-toggle', 'aria-expanded': String(lordsOpen) }, lordsOpen ? 'Hide abyss lord mods' : `Abyss lord mods for this base (${a.lordMods.length})`);
    const list = lordList(a.lordMods);
    list.hidden = !lordsOpen;
    toggle.addEventListener('click', () => {
      lordsOpen = !lordsOpen;
      list.hidden = !lordsOpen;
      toggle.textContent = lordsOpen ? 'Hide abyss lord mods' : `Abyss lord mods for this base (${a.lordMods.length})`;
      toggle.setAttribute('aria-expanded', String(lordsOpen));
      fit();
    });
    card.append(toggle, list);
  }
  return card;
}

function slot(label: string, used: number, max: number): HTMLElement {
  const dots = el('span', { class: 'dots' });
  for (let i = 0; i < max; i++) dots.append(el('i', { class: i < used ? 'used' : '' }));
  return el('span', { class: 'slot' }, `${label} `, dots, ` ${used}/${max}`);
}

function renderReport(r: TierReport, hotkey: string): void {
  const key = `${r.name}|${r.baseType}|${r.rows.map((x) => x.lines.join()).join('|')}`;
  if (key !== lastKey) {
    openLadders.clear();
    lordsOpen = false;
    lastKey = key;
  }
  nameEl.textContent = r.name ?? r.baseType;
  nameEl.className = `item-name rarity-${r.rarity}`;
  metaEl.textContent = [r.name ? r.baseType : r.itemClass, r.itemLevel ? `Item level ${r.itemLevel}` : ''].filter(Boolean).join('  ·  ');
  // Only worth a word when tiers had to be guessed.
  tagsEl.replaceChildren(...(r.advanced ? [] : [pill('Plain copy', 'subtle')]));

  content.replaceChildren();
  const mods = el('div', { class: 'card mods' });
  if (!r.rows.length) {
    mods.append(el('div', { class: 'empty' }, r.rarity === 'Unique' ? 'Unique mods have no tiers.' : 'No explicit mods to check.'));
  }
  r.rows.forEach((row, i) => mods.append(modRow(row, i, r.itemLevel)));
  content.append(mods);

  const warnings: string[] = [];
  if (!r.advanced) warnings.push(`Tiers are a guess: the game gave no details (Ctrl+Alt+C). Point at the item and press ${hotkey} again.`);
  if (!r.baseKnown) warnings.push('New item type: tiers may be a little off.');
  if (warnings.length) content.append(...warnings.map((w) => el('p', { class: 'warning tier-warning' }, w)));

  if (r.abyss.bone || r.rarity === 'Rare') content.append(abyssCard(r.abyss, r.itemLevel));
  content.append(
    el('footer', { class: 'source', title: `Mod data: Path of Building (PoE2), ${r.dataDate}. A patch can move tiers before this table follows.` }, 'T1 is the best tier a mod can have.'),
  );
  fit();
}

function renderError(message: string): void {
  nameEl.textContent = 'Mod tiers';
  nameEl.className = 'item-name';
  metaEl.textContent = '';
  tagsEl.replaceChildren();
  content.replaceChildren(el('div', { class: 'error' }, message));
  fit();
}

/** Asks main to size the window to the content. */
function fit(): void {
  requestAnimationFrame(() => {
    const border = 2;
    api.resize(titlebar.offsetHeight + content.scrollHeight + border);
  });
}

document.getElementById('close')!.addEventListener('click', () => api.close());
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.close();
});

api.onState((state: TiersState) => {
  panel.dataset.status = state.status;
  if (state.status === 'result') renderReport(state.report, state.hotkey);
  else renderError(state.message);
});
