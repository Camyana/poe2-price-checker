/**
 * The Valuable bases page: what the white bases the player's loot filter
 * calls valuable sell for, dearest first. Prices come from
 * src/main/base-values.ts over `window.baseValues`, which sends the list
 * again after each base it prices; what is due when is
 * src/core/pricing/base-values.ts.
 *
 * Simple shows the ones worth a divine or more as picture cards; Advanced
 * the table with filters, lower item levels and counts (view-mode.ts).
 */
import { LOWER_FROM, SEARCH_GAP_MS, worthOf, type BaseKind, type BaseQuote } from '../../core/pricing/base-values';
import { formatAmount, priceIn, UNIT_SHORT } from '../../core/pricing/exchange-lookup';
import type { BaseRow, BaseValuesBridge, BaseValuesView } from '../../shared/base-values-ipc';
import { viewSwitch } from '../view-mode';

declare global {
  interface Window {
    baseValues: BaseValuesBridge;
  }
}

const api = window.baseValues;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const search = $<HTMLInputElement>('search');

type KindFilter = 'all' | BaseKind;
const KINDS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sockets', label: 'Extra socket' },
  { id: 'quality', label: 'High quality' },
  { id: 'plain', label: 'Plain' },
];
/** Divine; 0 also lists the bases with no price yet. */
const MINS = [1, 5, 10, 0];

const stored = {
  get: (key: string) => localStorage.getItem(`bv:${key}`),
  set: (key: string, value: string) => localStorage.setItem(`bv:${key}`, value),
};
const mode = viewSwitch('bases', $('view-switch'), () => draw());
const simple = () => mode.mode === 'simple';
let view: BaseValuesView | undefined;
let pickedKind: KindFilter = KINDS.find((k) => k.id === stored.get('kind'))?.id ?? 'all';
let pickedMin = MINS.find((m) => String(m) === stored.get('min')) ?? 1;

// ------------------------------------------------------------------ helpers

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const worth = (row: BaseRow): number => worthOf(row.levels[0]?.quote);
const tooFew = (row: BaseRow): boolean => worth(row) > 0 && row.levels[0]?.quote?.value === undefined;
const levelText = (level: number): string => (level ? `item level ${level}+` : 'any item level');

/** "Body Armours, 3 sockets". */
function whatText(row: BaseRow): string {
  const what = row.kind === 'sockets' ? `${row.min} sockets` : row.kind === 'quality' ? `${row.min}%+ quality` : 'plain';
  return row.itemClass ? `${row.itemClass}, ${what}` : what;
}

function ago(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** "about 2 h 20 min" for this many searches. */
function takes(searches: number): string {
  const minutes = Math.max(1, Math.round((searches * SEARCH_GAP_MS) / 60_000));
  if (minutes < 60) return `about ${minutes} min`;
  const rest = Math.round((minutes % 60) / 10) * 10;
  return rest && rest < 60 ? `about ${Math.floor(minutes / 60)} h ${rest} min` : `about ${Math.round(minutes / 60)} h`;
}

/** "23 div", "110 ex", or "from 47 div" when too few are listed to say more. */
function priceEl(quote: BaseQuote): HTMLElement {
  const box = el('span', 'price');
  const price = priceIn(worthOf(quote), 'auto', { primary: 'divine', rates: view?.rates ?? {} });
  if (!worthOf(quote) || !price) {
    box.classList.add('quiet');
    box.textContent = quote.listed ? 'no price' : 'none listed';
    return box;
  }
  if (quote.value === undefined) box.append('from ');
  box.append(el('b', '', formatAmount(price.amount)), ` ${UNIT_SHORT[price.currency as keyof typeof UNIT_SHORT] ?? price.currency}`);
  return box;
}

function priceCell(cls: string, level: number, quote: BaseQuote | undefined): HTMLElement {
  const cell = el('div', `num ${cls}`);
  cell.append(quote ? priceEl(quote) : el('span', 'quiet', 'not priced yet'));
  cell.append(el('span', 'note', levelText(level)));
  if (quote?.value !== undefined) cell.title = 'The middle of the 3 cheapest sellers’ asks';
  else if (quote?.low) cell.title = 'Fewer than 3 sellers, so this is only what the cheapest asks';
  return cell;
}

function lowerCell(row: BaseRow): HTMLElement {
  // Under that at its best item level, a lower one isn't priced (or its price is an old one).
  if (row.levels.length < 2 || worth(row) < LOWER_FROM) return el('div', 'num lower');
  const lower = row.levels.slice(1).filter((l) => l.quote);
  // The lowest level is what a drop is sure to reach.
  const last = lower[lower.length - 1];
  if (last) return priceCell('lower', last.level, last.quote);
  const cell = el('div', 'num lower');
  cell.append(el('span', 'quiet', 'not priced yet'));
  return cell;
}

/** Simple: the base's picture, its name as the filter shows it, what it needs and its price. */
function cardEl(row: BaseRow): HTMLElement {
  const top = row.levels[0]!;
  const card = el('button', 'row base-card');
  card.type = 'button';
  card.dataset.key = row.key;
  card.title = 'See these on the trade site, in your browser';
  card.addEventListener('click', () => void api.openTrade(row.key, top.level));
  const needs = el('div', 'needs');
  if (row.kind === 'sockets') {
    const pips = el('span', 'pips');
    const sockets = row.min ?? 0;
    pips.title = `${sockets} sockets`;
    for (let i = 0; i < sockets; i++) pips.append(el('i'));
    needs.append(pips);
  } else if (row.kind === 'quality') needs.append(el('span', '', `${row.min}%+ quality`));
  if (top.level) needs.append(el('span', '', `Item level ${top.level}+`));
  card.append(artEl(row), plateEl(row), needs, top.quote ? priceEl(top.quote) : el('span', 'quiet', 'not priced yet'));
  return card;
}

function artEl(row: BaseRow): HTMLElement {
  const art = el('div', 'art');
  // A card without its picture shows the page's helmet, faintly, rather than a hole.
  const stand = () => {
    if (!simple()) return;
    const img = el('img', 'art-none');
    img.src = '../dashboard/icons/baseValues.png';
    img.alt = '';
    art.append(img);
  };
  if (row.icon) {
    const img = el('img');
    img.src = row.icon;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      stand();
    });
    art.append(img);
  } else stand();
  return art;
}

/** The base's name in its colours in the loot filter. */
function plateEl(row: BaseRow): HTMLElement {
  const plate = el('span', 'plate', row.kind === 'plain' || simple() ? row.base : `Exceptional ${row.base}`);
  plate.title = row.kind === 'plain' ? row.base : `Exceptional ${row.base}`;
  plate.style.color = row.look?.text ?? 'var(--text)';
  plate.style.background = row.look?.background ?? 'rgba(0, 0, 0, 0.6)';
  plate.style.borderColor = row.look?.border ?? 'transparent';
  return plate;
}

function rowEl(row: BaseRow): HTMLElement {
  const node = el('div', 'row');
  node.dataset.key = row.key;
  const names = el('div', 'names');
  const what = el('span', 'what', whatText(row));
  if (row.unlisted) {
    const tag = el('span', 'unlisted', view?.filter ? 'Not on your filter’s list' : 'Not on NeverSink’s list');
    tag.title = 'The filter shows it like any other base with an extra socket, not as a valuable one';
    what.append(tag);
  }
  names.append(plateEl(row), what);

  const top = row.levels[0]!;
  const trade = el('button', 'btn small', 'Trade');
  trade.title = 'Opens these listings on the trade site, in your browser';
  trade.addEventListener('click', () => void api.openTrade(row.key, top.level));
  node.append(
    artEl(row),
    names,
    priceCell('top', top.level, top.quote),
    lowerCell(row),
    el('div', 'num meta', top.quote ? top.quote.listed.toLocaleString('en-US') : ''),
    el('div', 'num meta checked', top.quote ? ago(top.quote.at) : ''),
    trade,
  );
  return node;
}

// ------------------------------------------------------------------ drawing

function segment(box: HTMLElement, options: { label: string; count?: number; active: boolean; id: string; pick: () => void }[]): void {
  box.replaceChildren(
    ...options.map((o) => {
      const button = el('button', o.active ? 'active' : '', o.label);
      button.type = 'button';
      button.dataset.id = o.id;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', String(o.active));
      if (o.count !== undefined) button.append(el('span', 'count', String(o.count)));
      button.addEventListener('click', o.pick);
      return button;
    }),
  );
}

function draw(): void {
  if (!view) return;
  // Simple has no filters: everything from a divine up.
  const kind = simple() ? 'all' : pickedKind;
  const min = simple() ? 1 : pickedMin;
  const { rows, scan, rates } = view;

  const top: Node[] = [];
  if (view.league) top.push(el('span', 'league', view.league));
  if (rates.exalted) top.push(el('span', '', `1 div = ${formatAmount(rates.exalted)} ex`));
  $('rates').replaceChildren(...top);

  const breakUntil = view.breakUntil;
  $<HTMLButtonElement>('update').disabled = scan.running || breakUntil !== undefined;
  $('progress').hidden = !scan.running;
  drawProgress();
  const notice = view.warning ?? (breakUntil ? `The trade site asked for a break, so pricing carries on at ${clock(breakUntil)}.` : '');
  $('notice').hidden = !notice;
  $('notice').textContent = notice;

  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = rows.filter((r) => {
    const text = `${r.base} ${r.itemClass}`.toLowerCase();
    return (min === 0 || worth(r) >= min) && words.every((w) => text.includes(w));
  });
  segment($('kinds'), KINDS.map((k) => ({
    id: k.id,
    label: k.label,
    count: wanted.filter((r) => k.id === 'all' || r.kind === k.id).length,
    active: kind === k.id,
    pick: () => {
      pickedKind = k.id;
      stored.set('kind', k.id);
      draw();
    },
  })));
  segment($('mins'), MINS.map((m) => ({
    id: String(m),
    label: m ? `${m}+ div` : 'Any price',
    active: min === m,
    pick: () => {
      pickedMin = m;
      stored.set('min', String(m));
      draw();
    },
  })));

  const shown = wanted.filter((r) => kind === 'all' || r.kind === kind).sort((a, b) => worth(b) - worth(a) || a.base.localeCompare(b.base));
  // One or two hopeful asks aren't a price: those go under the bases that have one.
  const few = shown.filter(tooFew);
  const list = $('list');
  const scroll = list.scrollTop;
  const line = simple() ? cardEl : rowEl;
  const lines = shown.filter((r) => !tooFew(r)).map(line);
  if (few.length) lines.push(el('div', 'split', simple() ? 'Only one or two on sale' : 'Fewer than 3 sellers, so only the cheapest ask'), ...few.map(line));
  if (lines.length) list.replaceChildren(...lines);
  else list.replaceChildren(el('div', 'empty', emptyText(min)));
  list.scrollTop = scroll;

  $('source').textContent = view.filter
    ? `The bases your loot filter ${view.filter} marks as valuable, in its colours, and others that sell though it leaves them out. Normal and uncorrupted only.`
    : 'The bases NeverSink’s filter marks as valuable: the filter picked in the game has no list of its own. Normal and uncorrupted only.';
}

function emptyText(min: number): string {
  if (search.value.trim()) return 'No base here matches that.';
  if (view?.scan.running) return 'Nothing yet. Bases show up here as they are priced.';
  if (!min) return 'No bases.';
  const priced = view?.rows.filter((r) => r.levels[0]?.quote).length ?? 0;
  if (!priced) return 'No prices yet.';
  return `None of the ${priced} bases priced so far goes for ${min} div or more.`;
}

function drawProgress(): void {
  const scan = view?.scan;
  if (!scan?.running) return;
  const wait = Math.ceil(((scan.waitingUntil ?? 0) - Date.now()) / 1000);
  const left = scan.left ? `, ${scan.left} left (${takes(scan.left)})` : '';
  $('progress-text').textContent = !scan.current
    ? 'Starting...'
    : wait > 2
      ? `Waiting ${wait > 90 ? `${Math.ceil(wait / 60)} min` : `${wait} s`} for room on the trade site${left}`
      : `Pricing ${scan.current}${left}. You can leave this page; it carries on.`;
}

// ------------------------------------------------------------------ wiring

api.onView((next) => {
  view = next;
  draw();
});
const load = async (): Promise<void> => {
  view = await api.load();
  draw();
};
$('update').addEventListener('click', () => void api.update());
$('stop').addEventListener('click', () => void api.stop());
search.addEventListener('input', draw);
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    search.focus();
    search.select();
  } else if (e.key === 'Escape' && search.value) {
    search.value = '';
    draw();
  }
});
// Coming back to the page prices what has got old meanwhile.
window.addEventListener('focus', () => void load());
setInterval(drawProgress, 1_000);
void load();
