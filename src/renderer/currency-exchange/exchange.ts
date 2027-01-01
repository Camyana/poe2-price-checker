/**
 * The currency exchange lookup window: search any Currency Exchange item,
 * see what it is worth in exalted, chaos or divine orbs, its 7 day and 24
 * hour price history, and convert an amount of one item into another.
 * Prices come from src/main/currency-exchange.ts over `window.currencyExchange`;
 * the search and price maths are src/core/pricing/exchange-lookup.ts.
 *
 * Simple shows picture tiles, the most traded first; Advanced the full table
 * with units, trends and volumes (view-mode.ts).
 */
import type { MarketRates } from '../../core/pricing/currency-market';
import {
  CATEGORIES,
  categoryLabel,
  convertItems,
  findItems,
  formatAmount,
  formatCompact,
  perUnit,
  priceIn,
  priceLine,
  sortItems,
  UNIT_NAMES,
  UNIT_SHORT,
  UNITS,
  unitFor,
  type LookupItem,
  type SortKey,
  type Unit,
} from '../../core/pricing/exchange-lookup';
import type { HistoryRange, PriceHistory } from '../../core/pricing/types';
import type { CurrencyExchangeBridge, ExchangeData } from '../../shared/currency-exchange-ipc';
import { viewSwitch } from '../view-mode';
import { priceChart, sparkline } from './chart';

declare global {
  interface Window {
    currencyExchange: CurrencyExchangeBridge;
  }
}

const api = window.currencyExchange;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const search = $<HTMLInputElement>('search');
const listEl = $('list');
const detailEl = $('detail');

/** Prices are this old before the window asks for fresh ones when it is focused. */
const STALE_MS = 15 * 60 * 1000;
const RANGE_LABELS: Record<HistoryRange, string> = { '7d': '7 days', '24h': '24 hours' };
const UNIT_LABELS: Record<Unit, string> = { auto: 'Auto', exalted: 'ex', chaos: 'chaos', divine: 'div' };

// ------------------------------------------------------------------ state

const stored = {
  get: (key: string) => localStorage.getItem(`cx:${key}`),
  set: (key: string, value: string) => localStorage.setItem(`cx:${key}`, value),
};

let data: ExchangeData | undefined;
let items: LookupItem[] = [];
let byId = new Map<string, LookupItem>();
let byName = new Map<string, LookupItem>();
let unit: Unit = UNITS.includes(stored.get('unit') as Unit) ? (stored.get('unit') as Unit) : 'auto';
/** Simple's first category: what players trade most. */
const POPULAR = 'popular';
const POPULAR_COUNT = 40;
const view = viewSwitch('exchange', $('view-switch'), () => {
  if (category === POPULAR || category === 'all') category = simple() ? POPULAR : 'all';
  renderAll();
});
const simple = () => view.mode === 'simple';
let category = stored.get('category') ?? 'all';
// Simple has Popular where Advanced has All items.
if (category === 'all' || category === POPULAR) category = simple() ? POPULAR : 'all';
let sort: { key: SortKey; desc: boolean } = { key: 'value', desc: true };
/** A header clicked while searching sorts the results; otherwise they keep the best match first. */
let searchSorted = false;
let selectedId = stored.get('selected') ?? 'divine';
let range: HistoryRange = stored.get('range') === '24h' ? '24h' : '7d';
const pinned = new Set<string>(parseList(stored.get('pinned')));
let visible: LookupItem[] = [];
/** A name another part of the app asked to show, kept until the prices arrive. */
let pendingSelect: string | undefined;
const conv: { amount: number; from?: string; to?: string } = { amount: 1 };
const histories = new Map<string, Promise<PriceHistory | null>>();

function parseList(text: string | null): string[] {
  try {
    const list: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function market(): MarketRates {
  return { primary: 'divine', rates: data?.rates ?? {} };
}

// ------------------------------------------------------------------ helpers

type Child = Node | string | null | undefined | false;

/** Builds an element: h('div.card.wide', { title: 'x' }, child, ...). */
function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | `${K}.${string}`,
  attrs: Record<string, string> | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.') as [K, ...string[]];
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  for (const c of children) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

function on<T extends HTMLElement>(node: T, event: string, handler: (e: Event) => void): T {
  node.addEventListener(event, handler);
  return node;
}

function icon(item: LookupItem | undefined, size: 'xs' | 'sm' | 'md' | 'lg' | 'xl', name = item?.name ?? '?'): HTMLElement {
  const frame = h(`span.icon.${size}`);
  const letter = () => h('span.icon-fallback', null, name.slice(0, 1));
  if (item?.icon) {
    const img = h('img', { src: item.icon, alt: '', loading: 'lazy', draggable: 'false' });
    // Art that won't load leaves the item's initial, not a broken picture.
    img.addEventListener('error', () => img.replaceWith(letter()));
    frame.append(img);
  } else frame.append(letter());
  return frame;
}

/** "14.4 [ex]": an amount with its currency's art and short name. */
function priceEl(amount: number, currency: string, cls = 'price'): HTMLElement {
  const short = UNIT_SHORT[currency as keyof typeof UNIT_SHORT] ?? byId.get(currency)?.name ?? currency;
  const art = byId.get(currency)?.icon;
  return h(
    `span.${cls}`,
    { title: `${amount.toLocaleString('en-US', { maximumSignificantDigits: 6 })} ${UNIT_NAMES[currency as keyof typeof UNIT_NAMES] ?? short}` },
    h('span.amount', null, formatAmount(amount)),
    art ? h('img.cur', { src: art, alt: '' }) : null,
    h('span.unit', null, short),
  );
}

/**
 * The unit an item's price shows in: the one picked (auto: divine from 1 div
 * up, else exalted), or another when the item is that unit itself, so the
 * Divine Orb reads "263 ex" rather than "1 div".
 */
function displayUnit(item: LookupItem): Exclude<Unit, 'auto'> {
  const shown = unitFor(item.value, unit);
  if (item.id !== shown) return shown;
  return shown === 'exalted' ? 'divine' : 'exalted';
}

function itemPrice(item: LookupItem, cls = 'price'): HTMLElement {
  const p = priceIn(item.value, displayUnit(item), market());
  return p ? priceEl(p.amount, p.currency, cls) : h(`span.${cls}.none`, null, '?');
}

function changeEl(pct: number | undefined): HTMLElement {
  if (pct === undefined || !Number.isFinite(pct)) return h('span.change.flat', null, '');
  const rounded = Math.round(pct);
  const kind = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
  return h(`span.change.${kind}`, { title: 'Price change over the last 7 days' }, `${rounded > 0 ? '+' : ''}${rounded}%`);
}

/** Traded value, in divine from 1 div up, else exalted. */
function volumeText(volumeInDivine: number | undefined): string {
  if (!volumeInDivine) return '';
  const p = priceIn(volumeInDivine, 'auto', market());
  return p ? `${formatCompact(p.amount)} ${UNIT_SHORT[p.currency]}` : '';
}

let toastTimer: number | undefined;
function toast(text: string, kind: 'info' | 'ok' | 'warn' = 'info'): void {
  const t = $('toast');
  t.textContent = text;
  t.className = `toast show ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = 'toast'), 4200);
}

// ------------------------------------------------------------------ loading

async function load(refresh = false): Promise<void> {
  const button = $<HTMLButtonElement>('refresh');
  button.disabled = true;
  button.textContent = 'Loading...';
  try {
    const next = await api.load(refresh);
    if (refresh) histories.clear();
    setData(next);
  } catch (err) {
    showNotice(`Couldn't load prices: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    button.disabled = false;
    button.textContent = 'Refresh';
  }
}

function setData(next: ExchangeData): void {
  data = next;
  items = next.items;
  byId = new Map(items.map((i) => [i.id, i]));
  byName = new Map(items.map((i) => [i.name.toLowerCase(), i]));
  const names = $('cx-names');
  names.replaceChildren(...[...items].sort((a, b) => a.name.localeCompare(b.name)).map((i) => h('option', { value: i.name })));
  showNotice(next.warning);
  if (category !== 'all' && category !== 'pinned' && category !== POPULAR && !items.some((i) => i.type === category)) category = 'all';
  if (pendingSelect) {
    const name = pendingSelect;
    pendingSelect = undefined;
    selectByName(name);
    return;
  }
  if (!byId.has(selectedId)) selectedId = items.find((i) => i.id === 'divine')?.id ?? items[0]?.id ?? '';
  renderAll();
}

function showNotice(text: string | undefined): void {
  const notice = $('notice');
  notice.hidden = !text;
  notice.textContent = text ?? '';
}

// ------------------------------------------------------------------ top bar

function renderRates(): void {
  const box = $('rates');
  box.replaceChildren();
  if (!data) return;
  if (data.league) box.append(h('span.league', { title: 'Trade league the prices are for' }, data.league));
  const rate = (from: string, to: string) => {
    const amount = priceIn(byId.get(from)?.value ?? (from === 'divine' ? 1 : NaN), to as Unit, market());
    if (!amount || !Number.isFinite(amount.amount)) return null;
    return h('span.rate', { 'data-rate': `${from}-${to}` }, priceEl(1, from, 'price.small'), h('span.eq', null, '='), priceEl(amount.amount, to, 'price.small'));
  };
  box.append(...[rate('divine', 'exalted'), rate('divine', 'chaos'), rate('chaos', 'exalted')].filter((r): r is HTMLElement => !!r));
  if (data.pricedAt) {
    const at = new Date(data.pricedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    box.append(h('span.updated', { title: `${data.source} updates its prices about hourly` }, `${data.source}, ${at}`));
  }
}

function renderUnits(): void {
  const box = $('units');
  box.replaceChildren(
    ...UNITS.map((u) => {
      const art = u === 'auto' ? undefined : byId.get(u)?.icon;
      const b = h(
        `button.unit-btn${u === unit ? '.active' : ''}`,
        { type: 'button', role: 'radio', 'aria-checked': String(u === unit), 'data-unit': u, title: u === 'auto' ? 'Divine orbs from 1 div up, exalted orbs below' : `Show prices in ${UNIT_NAMES[u]}s` },
        art ? h('img.cur', { src: art, alt: '' }) : null,
        UNIT_LABELS[u],
      );
      return on(b, 'click', () => {
        unit = u;
        stored.set('unit', u);
        renderAll();
      });
    }),
  );
}

// ------------------------------------------------------------------ categories and list

/** The category that holds every item: Popular searches them all too. */
function everything(): string {
  return simple() ? POPULAR : 'all';
}

function query(): string {
  return search.value.trim();
}

function computeVisible(): LookupItem[] {
  const q = query();
  const matches = q ? findItems(items, q) : items;
  let list = matches;
  if (category === POPULAR && !q) {
    visible = sortItems(matches, 'volume', true).slice(0, POPULAR_COUNT);
    renderCats(matches);
    return visible;
  }
  if (category === 'pinned') list = matches.filter((i) => pinned.has(i.id));
  else if (category !== 'all' && category !== POPULAR) list = matches.filter((i) => i.type === category);
  visible = q && !searchSorted ? list : sortItems(list, sort.key, sort.desc);
  renderCats(matches);
  return visible;
}

function renderCats(matches: LookupItem[]): void {
  const counts = new Map<string, number>();
  for (const i of matches) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
  const pinnedCount = matches.filter((i) => pinned.has(i.id)).length;
  // Each category's picture: its most traded item with art.
  const art = new Map<string, LookupItem>();
  for (const i of items) if (i.icon && (i.volume ?? 0) >= (art.get(i.type)?.volume ?? 0)) art.set(i.type, i);
  const divine = byId.get('divine');
  const entry = (id: string, label: string, count: number, face?: LookupItem) =>
    on(
      h(
        `button.cat${category === id ? '.active' : ''}${count ? '' : '.empty'}`,
        { type: 'button', 'data-cat': id },
        simple() ? (face ? icon(face, 'xs') : h('span.icon.xs', null, h('span.icon-fallback', null, id === 'pinned' ? '★' : '∗'))) : null,
        h('span.cat-name', null, label),
        h('span.cat-count', null, String(count)),
      ),
      'click',
      () => {
        category = id;
        stored.set('category', id);
        renderList(true);
      },
    );
  const known = new Set(CATEGORIES.map((c) => c.type));
  const extra = [...counts.keys()].filter((t) => !known.has(t)).map((type) => ({ type, label: categoryLabel(type) }));
  $('cats').replaceChildren(
    ...(simple()
      ? [entry(POPULAR, 'Popular', matches.length, divine), ...(pinned.size ? [entry('pinned', 'Pinned', pinnedCount)] : [])]
      : [entry('pinned', '★ Pinned', pinnedCount), entry('all', 'All items', matches.length)]),
    h('div.cat-rule'),
    ...[...CATEGORIES, ...extra].filter((c) => items.some((i) => i.type === c.type)).map((c) => entry(c.type, c.label, counts.get(c.type) ?? 0, art.get(c.type))),
  );
}

const COLUMNS: { key: SortKey; label: string; cls: string; title: string }[] = [
  { key: 'name', label: 'Item', cls: 'name-col', title: 'Sort by name' },
  { key: 'value', label: 'Price', cls: 'price-col', title: 'Sort by price' },
  { key: 'change', label: '7 days', cls: 'trend-col', title: 'Sort by price change over the last 7 days' },
  { key: 'volume', label: 'Traded', cls: 'vol-col', title: 'Sort by value traded recently on the exchange' },
];

function renderListHead(): void {
  const active = query() && !searchSorted ? undefined : sort.key;
  $('list-head').replaceChildren(
    h('span.pin-col'),
    ...COLUMNS.map((c) => {
      const b = h(
        `button.head.${c.cls}${active === c.key ? `.sorted.${sort.desc ? 'desc' : 'asc'}` : ''}`,
        { type: 'button', title: c.title, 'data-sort': c.key },
        c.label,
      );
      return on(b, 'click', () => {
        if (sort.key === c.key && (searchSorted || !query())) sort.desc = !sort.desc;
        else sort = { key: c.key, desc: c.key !== 'name' };
        if (query()) searchSorted = true;
        renderList();
      });
    }),
  );
}

/** Simple: an item as a picture, its name and its price. */
function tile(item: LookupItem): HTMLElement {
  const t = h(
    `div.row.tile${item.id === selectedId ? '.selected' : ''}`,
    { role: 'option', 'aria-selected': String(item.id === selectedId), 'data-id': item.id, 'data-item': item.name, title: item.name },
    icon(item, 'lg'),
    h('span.name', null, item.name),
    itemPrice(item),
  );
  return on(t, 'click', () => select(item.id));
}

function row(item: LookupItem): HTMLElement {
  const isPinned = pinned.has(item.id);
  const pin = on(
    h(`button.pin${isPinned ? '.on' : ''}`, { type: 'button', title: isPinned ? 'Unpin' : 'Pin to the top of Pinned', 'aria-label': isPinned ? 'Unpin' : 'Pin' }, '★'),
    'click',
    (e) => {
      e.stopPropagation();
      togglePin(item.id);
    },
  );
  const showCat = category === 'all' || category === 'pinned' || !!query();
  const r = h(
    `div.row${item.id === selectedId ? '.selected' : ''}`,
    { role: 'option', 'aria-selected': String(item.id === selectedId), 'data-id': item.id, 'data-item': item.name },
    h('span.pin-col', null, pin),
    h('span.name-col', null, icon(item, 'sm'), h('span.names', null, h('span.name', { title: item.name }, item.name), showCat ? h('span.cat-tag', null, categoryLabel(item.type)) : null)),
    h('span.price-col', null, itemPrice(item)),
    h('span.trend-col', null, sparkline(item.trend), changeEl(item.change)),
    h('span.vol-col', { title: 'Value traded recently on the exchange' }, volumeText(item.volume)),
  );
  return on(r, 'click', () => select(item.id));
}

function renderList(resetScroll = false): void {
  computeVisible();
  renderListHead();
  if (!data) {
    listEl.replaceChildren(h('div.list-empty', null, 'Loading prices...'));
    return;
  }
  if (!visible.length) {
    const q = query();
    const why = !items.length
      ? 'No prices yet.'
      : category === 'pinned' && !q
        ? 'Nothing pinned yet. Press ★ on any item to keep it here.'
        : q
          ? `Nothing here matches "${q}".`
          : 'Nothing in this category.';
    const empty = h('div.list-empty', null, why);
    if (q && category !== 'all' && category !== POPULAR && findItems(items, q).length) {
      empty.append(' ', on(h('button.link', { type: 'button' }, 'Search all items'), 'click', () => {
        category = everything();
        stored.set('category', category);
        renderList(true);
      }));
    }
    listEl.replaceChildren(empty);
    return;
  }
  listEl.replaceChildren(...visible.map(simple() ? tile : row));
  if (resetScroll) listEl.scrollTop = 0;
  listEl.querySelector('.row.selected')?.scrollIntoView({ block: 'nearest' });
}

function togglePin(id: string): void {
  if (pinned.has(id)) pinned.delete(id);
  else pinned.add(id);
  stored.set('pinned', JSON.stringify([...pinned]));
  renderList();
  if (id === selectedId) renderDetail();
}

// ------------------------------------------------------------------ selection

function select(id: string, scroll = false): void {
  if (!byId.has(id)) return;
  const changed = id !== selectedId;
  selectedId = id;
  stored.set('selected', id);
  for (const r of listEl.querySelectorAll<HTMLElement>('.row')) {
    const on = r.dataset.id === id;
    r.classList.toggle('selected', on);
    r.setAttribute('aria-selected', String(on));
    if (on && scroll) r.scrollIntoView({ block: 'nearest' });
  }
  if (changed || !detailEl.querySelector('.hero')) {
    conv.from = id;
    if (!conv.to || conv.to === id) conv.to = id === 'exalted' ? 'divine' : 'exalted';
    renderDetail();
  }
}

function selectByName(name: string): void {
  const item = byName.get(name.toLowerCase()) ?? findItems(items, name)[0];
  if (!item) {
    renderAll();
    toast(`${name} isn't on the Currency Exchange.`, 'warn');
    return;
  }
  search.value = '';
  searchSorted = false;
  // Simple's Popular only holds the most traded: the item's own category has it.
  if (simple()) category = item.type;
  else if (category !== 'all' && category !== item.type) category = 'all';
  selectedId = '';
  renderList();
  select(item.id, true);
  renderRates();
  renderUnits();
}

function move(step: number): void {
  if (!visible.length) return;
  const at = visible.findIndex((i) => i.id === selectedId);
  const next = visible[Math.max(0, Math.min(visible.length - 1, at < 0 ? 0 : at + step))]!;
  select(next.id, true);
}

// ------------------------------------------------------------------ detail

function history(item: LookupItem, r: HistoryRange, currency: string): Promise<PriceHistory | null> {
  const key = `${item.id}|${r}|${currency}`;
  let promise = histories.get(key);
  if (!promise) {
    promise = api.history(item.id, r, currency).catch(() => null);
    histories.set(key, promise);
  }
  return promise;
}

let chartTimer: number | undefined;
let chartObserver: ResizeObserver | undefined;

function renderChart(item: LookupItem, body: HTMLElement): void {
  const currency = displayUnit(item);
  const short = UNIT_SHORT[currency as keyof typeof UNIT_SHORT] ?? currency;
  body.replaceChildren(h('div.chart-empty', null, 'Loading prices...'));
  window.clearTimeout(chartTimer);
  chartObserver?.disconnect();
  // Waits a moment, so arrowing or typing through the list doesn't fetch every item's history.
  chartTimer = window.setTimeout(async () => {
    const wanted = range;
    const result = await history(item, wanted, currency);
    if (selectedId !== item.id || range !== wanted || !body.isConnected) return;
    let width = 0;
    const draw = () => {
      const w = Math.max(260, Math.floor(body.clientWidth));
      if (w === width) return;
      width = w;
      body.replaceChildren(priceChart(result, wanted, w, short, result?.volumeCurrency === 'exalted' ? 'ex' : 'div'));
    };
    draw();
    chartObserver = new ResizeObserver(() => requestAnimationFrame(draw));
    chartObserver.observe(body);
  }, 220);
}

function fact(label: string, value: Node | string, title?: string): HTMLElement {
  return h('div.fact', title ? { title } : null, h('span.fact-label', null, label), h('span.fact-value', null, value));
}

/** The orb a "1 ex buys" fact counts in: exalted for items under an exalt, divine under a divine. */
function buysUnit(item: LookupItem): 'exalted' | 'divine' | undefined {
  const m = market();
  const exalt = byId.get('exalted')?.value ?? (m.rates.exalted ? 1 / m.rates.exalted : undefined);
  const per = exalt !== undefined && item.value < exalt ? 'exalted' : item.value < 1 ? 'divine' : undefined;
  return per === item.id ? undefined : per;
}

/** "1 ex buys 4.3" for items under an exalt, "1 div buys 18.3" under a divine. */
function buysFact(item: LookupItem): HTMLElement | null {
  const m = market();
  const per = buysUnit(item);
  if (!per) return null;
  const n = perUnit(item.value, per, m);
  return n === undefined ? null : fact(`1 ${UNIT_SHORT[per]} buys`, h('span', null, formatAmount(n)), `How many ${item.name} one ${UNIT_NAMES[per]} buys`);
}

/** The ratio on its busiest market: "1 chaos : 9.77", or "2,100 div : 1" for dear items. */
function pairFact(item: LookupItem): HTMLElement | null {
  const pair = item.pair;
  // Against the same orb as "1 div buys", it would say the same thing twice.
  if (!pair || pair.currency === item.id || pair.currency === buysUnit(item)) return null;
  const cur = byId.get(pair.currency);
  const short = UNIT_SHORT[pair.currency as keyof typeof UNIT_SHORT] ?? cur?.name ?? pair.currency;
  const text = pair.rate >= 1 ? `1 ${short} : ${formatAmount(pair.rate)}` : `${formatAmount(1 / pair.rate)} ${short} : 1`;
  return fact('Exchange ratio', text, `Its busiest market on the exchange is against ${cur?.name ?? pair.currency}`);
}

function renderDetail(): void {
  const item = byId.get(selectedId);
  chartObserver?.disconnect();
  if (!item) {
    detailEl.replaceChildren(h('div.detail-empty', null, data ? 'Pick an item to see its price.' : 'Loading prices...'));
    return;
  }
  const m = market();
  const isPinned = pinned.has(item.id);
  const pin = on(
    h(`button.pin.big${isPinned ? '.on' : ''}`, { type: 'button', title: isPinned ? 'Unpin' : 'Pin', 'aria-label': isPinned ? 'Unpin' : 'Pin' }, '★'),
    'click',
    () => togglePin(item.id),
  );
  if (!conv.from || !byId.has(conv.from)) conv.from = item.id;
  if (!conv.to || !byId.has(conv.to)) conv.to = item.id === 'exalted' ? 'divine' : 'exalted';
  // The price in the other units: "= 0.055 div · 1 chaos".
  const shown = displayUnit(item);
  const others = (['exalted', 'chaos', 'divine'] as const)
    .filter((u) => u !== shown && u !== item.id)
    .map((u) => priceIn(item.value, u, m))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => priceEl(p.amount, p.currency, 'price.alt'));

  const hero = h(
    'div.card.hero',
    null,
    h(
      'div.hero-top',
      null,
      icon(item, 'xl'),
      h(
        'div.hero-text',
        null,
        h('div.hero-cat', null, categoryLabel(item.type)),
        h('h1.item-name', null, item.name),
        h('div.hero-price', null, itemPrice(item, 'price.big'), simple() ? changeEl(item.change) : null),
        others.length ? h('div.alt-prices', null, h('span.eq', null, '='), ...others.flatMap((p, i) => (i ? [h('span.dot', null, '·'), p] : [p]))) : null,
      ),
      pin,
    ),
    simple() ? null : h(
      'div.facts',
      null,
      item.change !== undefined ? fact('7 days', changeEl(item.change), 'Price change over the last 7 days') : null,
      item.volume ? fact('Traded', volumeText(item.volume), 'Value traded recently on the exchange') : null,
      buysFact(item),
      pairFact(item),
    ),
    h(
      'div.actions',
      null,
      on(h('button.btn.gold', { type: 'button', id: 'open-trade', title: 'Opens its bulk offers on the trade site, in your browser' }, 'Open on trade site'), 'click', () => void openTrade(item)),
      simple() ? null : on(h('button.btn', { type: 'button', id: 'copy-price', title: 'Copies "Name: price" to paste in chat' }, 'Copy price'), 'click', () => void copyPrice(item)),
    ),
  );

  const chartBody = h('div.chart-body');
  const rangeButtons = (['7d', '24h'] as HistoryRange[]).map((r) =>
    on(h(`button.range${r === range ? '.active' : ''}`, { type: 'button', 'data-range': r }, RANGE_LABELS[r]), 'click', () => {
      range = r;
      stored.set('range', r);
      for (const b of rangeButtons) b.classList.toggle('active', b.dataset.range === r);
      renderChart(item, chartBody);
    }),
  );
  const chartCard = h('div.card.chart-card', null, h('div.card-head', null, h('span.card-title', null, 'Price history'), h('div.range-toggle', null, ...rangeButtons)), chartBody);

  // Simple: converting before the history, as more players come for it.
  detailEl.replaceChildren(hero, ...(simple() ? [converter(), chartCard] : [chartCard, converter()]));
  renderChart(item, chartBody);
}

// ------------------------------------------------------------------ converter

function converter(): HTMLElement {
  const amount = h('input.conv-amount', { id: 'conv-amount', type: 'number', min: '0', step: 'any', value: String(conv.amount), 'aria-label': 'Amount' });
  const fromInput = h('input.conv-item', { id: 'conv-from', list: 'cx-names', value: byId.get(conv.from ?? '')?.name ?? '', spellcheck: 'false', 'aria-label': 'Convert from' });
  const toInput = h('input.conv-item', { id: 'conv-to', list: 'cx-names', value: byId.get(conv.to ?? '')?.name ?? '', spellcheck: 'false', 'aria-label': 'Convert to' });
  const fromIcon = h('span.conv-icon');
  const toIcon = h('span.conv-icon');
  const result = h('output.conv-result', { id: 'conv-result' });
  const note = h('div.conv-note');

  const update = () => {
    const from = byName.get(fromInput.value.trim().toLowerCase());
    const to = byName.get(toInput.value.trim().toLowerCase());
    const n = Number(amount.value);
    conv.amount = Number.isFinite(n) ? n : 0;
    if (from) conv.from = from.id;
    if (to) conv.to = to.id;
    fromIcon.replaceChildren(icon(from, 'sm', fromInput.value || '?'));
    toIcon.replaceChildren(icon(to, 'sm', toInput.value || '?'));
    fromInput.classList.toggle('bad', !from && !!fromInput.value.trim());
    toInput.classList.toggle('bad', !to && !!toInput.value.trim());
    const out = from && to ? convertItems(conv.amount, from, to) : undefined;
    result.textContent = out === undefined ? '-' : formatAmount(out);
    result.title = out === undefined ? '' : out.toLocaleString('en-US', { maximumSignificantDigits: 8 });
    note.textContent =
      !from || !to
        ? 'Pick both items from the list.'
        : out !== undefined && conv.amount > 0 && from.id !== to.id
          ? `1 ${from.name} = ${formatAmount(from.value / to.value)} ${to.name}. At today's average price; big trades move it.`
          : '';
  };
  for (const input of [amount, fromInput, toInput]) input.addEventListener('input', update);
  for (const input of [fromInput, toInput]) input.addEventListener('focus', () => input.select());
  const swap = on(h('button.swap', { type: 'button', title: 'Swap', 'aria-label': 'Swap' }, '⇅'), 'click', () => {
    [fromInput.value, toInput.value] = [toInput.value, fromInput.value];
    update();
  });
  update();
  return h(
    'div.card.converter',
    null,
    h('div.card-head', null, h('span.card-title', null, 'Convert')),
    h('div.conv-row', null, amount, fromIcon, fromInput),
    h('div.conv-mid', null, h('span.conv-eq', null, '='), swap),
    h('div.conv-row', null, result, toIcon, toInput),
    note,
  );
}

// ------------------------------------------------------------------ actions

async function openTrade(item: LookupItem): Promise<void> {
  const button = document.getElementById('open-trade') as HTMLButtonElement | null;
  if (button) button.disabled = true;
  try {
    const res = await api.openTrade(item.id);
    if (!res.ok) toast(res.message ?? 'Couldn\'t open the trade site.', 'warn');
    else if (res.message) toast(res.message, 'warn');
    else toast(`Opened ${res.total ?? 'the'} offer${res.total === 1 ? '' : 's'} for ${item.name} in your browser.`, 'ok');
  } catch (err) {
    toast(`Couldn't open the trade site: ${err instanceof Error ? err.message : String(err)}`, 'warn');
  } finally {
    if (button) button.disabled = false;
  }
}

async function copyPrice(item: LookupItem): Promise<void> {
  const text = priceLine(item, displayUnit(item), market());
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied "${text}"`, 'ok');
  } catch {
    toast('Couldn\'t copy to the clipboard.', 'warn');
  }
}

// ------------------------------------------------------------------ wiring

function renderAll(): void {
  renderRates();
  renderUnits();
  renderList();
  renderDetail();
}

function focusSearch(): void {
  search.focus();
  search.select();
}

let lastQuery = '';
search.addEventListener('input', () => {
  const q = query();
  // A new search looks through every category; a category clicked after that narrows it.
  if (q && !lastQuery) category = everything();
  if (!q) searchSorted = false;
  lastQuery = q;
  renderList(true);
  // The best match shows straight away, so typing a name is a lookup.
  if (q && visible[0]) select(visible[0].id);
});

const isField = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

document.addEventListener('keydown', (e) => {
  const key = e.key;
  if ((e.ctrlKey && key.toLowerCase() === 'f') || (key === '/' && !isField(e.target))) {
    e.preventDefault();
    focusSearch();
    return;
  }
  if (key === 'Escape') {
    e.preventDefault();
    if (search.value) {
      search.value = '';
      search.dispatchEvent(new Event('input'));
      focusSearch();
    } else if (isField(e.target) && e.target !== search) focusSearch();
    else api.minimize();
    return;
  }
  const inSearchOrList = e.target === search || !isField(e.target);
  if (inSearchOrList && (key === 'ArrowDown' || key === 'ArrowUp')) {
    e.preventDefault();
    // Tiles: a row of them at a time.
    const step = simple() ? getComputedStyle(listEl).gridTemplateColumns.split(' ').length : 1;
    move(key === 'ArrowDown' ? step : -step);
    return;
  }
  if (inSearchOrList && (key === 'PageDown' || key === 'PageUp')) {
    e.preventDefault();
    move(key === 'PageDown' ? 10 : -10);
    return;
  }
  if (e.target === search && key === 'Enter') {
    e.preventDefault();
    (document.getElementById('conv-amount') as HTMLInputElement | null)?.focus();
    return;
  }
  // Typing anywhere else starts a search.
  if (!isField(e.target) && key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) search.focus();
});

$('refresh').addEventListener('click', () => void load(true));

window.addEventListener('focus', () => {
  if (data?.pricedAt && Date.now() - data.pricedAt > STALE_MS) void load(false);
  if (!isField(document.activeElement)) focusSearch();
});

api.onSelect((name) => {
  if (data) selectByName(name);
  else pendingSelect = name;
});

renderAll();
focusSearch();
void load(false);
