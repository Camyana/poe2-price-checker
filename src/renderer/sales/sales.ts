/**
 * The My sales window: the Items table (the player's listings by stash tab,
 * against the cheapest other listing and the expected sale price), the
 * Changes log, and the drawer with one item's details or the price check
 * settings. The data comes from
 * src/main/sales-tracker.ts over `window.sales`; this file draws, sorts and
 * filters it.
 */
import type { ListedItem } from '../../core/pricing/listed-item';
import type { Price } from '../../core/pricing/types';
import type { SaleEvent, SaleEventKind } from '../../core/sales/ledger';
import { RECHECK_CHOICES, SCAN_CHOICES, type SalesSettings } from '../../core/sales/schedule';
import type { SaleDetail, SaleItemView, SalesBridge, SalesView } from '../../shared/sales-ipc';
import { viewSwitch } from '../view-mode';

declare global {
  interface Window {
    sales: SalesBridge;
  }
}

const api = window.sales;
const $ = (id: string) => document.getElementById(id)!;

type View = 'items' | 'changes';
/** The table's columns that sort. */
type ColKey = 'item' | 'tab' | 'price' | 'cheapest' | 'expected' | 'gap' | 'similar' | 'added';
/**
 * What your prices are compared with: the cheapest other listing (the price
 * to beat, the default) or the expected sale price.
 */
type Basis = 'cheapest' | 'expected';

/** Simple shows each item as a card with a verdict in words; Advanced the table that sorts (view-mode.ts). */
const mode = viewSwitch('sales', document.getElementById('view-switch')!, () => render());
const simple = () => mode.mode === 'simple';

let data: SalesView | undefined;
let view: View = (localStorage.getItem('sales:view') as View) || 'items';
/** Sort column and direction (1 up, -1 down), remembered. */
let sortBy: { key: ColKey; dir: 1 | -1 } = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('sales:sortBy') ?? '');
    if (saved && typeof saved.key === 'string' && (saved.dir === 1 || saved.dir === -1)) return saved;
  } catch {
    // first run
  }
  return { key: 'price', dir: -1 };
})();
let basis: Basis = localStorage.getItem('sales:basis') === 'expected' ? 'expected' : 'cheapest';
/** Selected stash tab, '' for all, or GONE. */
let place = '';
let query = '';
let kindFilter: SaleEventKind | '' = '';
let openId: string | null = null;
/** The drawer shows the settings instead of an item. */
let settingsOpen = false;
let editingAccount = false;
const details = new Map<string, SaleDetail>();
const GONE = '\u0000gone';

// ------------------------------------------------------------------ helpers

type Child = Node | string | null | undefined | false;

/** Builds an element: h('div.card.wide', { title: 'x' }, child, ...). */
function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | `${K}.${string}`,
  attrs: Record<string, string | ((e: MouseEvent) => void)> | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.') as [K, ...string[]];
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (typeof v === 'function') node.addEventListener(k as 'click', v as EventListener);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

/** Line icons, drawn in a 24 box with the current colour. */
const ICONS: Record<string, string> = {
  scan: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  all: 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9',
  tag: 'M3 12V3h9l9 9-9 9zM7.5 7.5h.01',
  scale: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z',
  floor: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  check: 'M5 12.5 10 17 19 7',
  stash: 'M3 5h18v14H3zM3 10h18M9 10v9M15 10v9',
  merchant: 'M4 9h16l-1.5 11h-13zM8 9V7a4 4 0 0 1 8 0v2',
  gone: 'M6 6l12 12M18 6 6 18',
  back: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  swap: 'M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4',
  moved: 'M4 12h14M13 6l6 6-6 6',
  clock: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  stop: 'M7 7h10v10H7z',
  link: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  close: 'M6 6l12 12M18 6 6 18',
  start: 'M5 12h14M12 5v14',
  hourglass: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9',
  warn: 'M12 3 2 20h20zM12 10v4M12 17h.01',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};

function icon(name: string, cls = ''): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `ic ${cls}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name] ?? '');
  svg.append(path);
  return svg;
}

function number(n: number): string {
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

const SHORT: Record<string, string> = { exalted: 'ex', divine: 'div', chaos: 'c', alch: 'alch', vaal: 'vaal', regal: 'regal', annul: 'annul', aug: 'aug', transmute: 'trans', mirror: 'mirror' };

/** "1.5 [divine]" with the currency's art, or its short name. */
function money(p: Price | undefined, cls = ''): HTMLElement {
  if (!p) return h(`span.money.none${cls ? `.${cls}` : ''}`, null, '—');
  const art = data?.currencyIcons[p.currency];
  const out = h(`span.money${cls ? `.${cls}` : ''}`, { title: `${number(p.amount)} ${p.currency}` }, h('span.amt', null, number(p.amount)));
  if (art) out.append(h('img.cur', { src: art, alt: SHORT[p.currency] ?? p.currency }));
  else out.append(h('span.unit', null, SHORT[p.currency] ?? p.currency));
  return out;
}

/** A value in exalted as the app shows prices: divine from 1 div up. */
function fromExalted(ex: number | undefined): Price | undefined {
  if (ex === undefined) return undefined;
  const perDiv = data?.exaltedPerDivine;
  if (perDiv && ex >= perDiv) return { amount: ex / perDiv, currency: 'divine' };
  return { amount: ex, currency: 'exalted' };
}

function ago(ms: number | undefined): string {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function rarityClass(r: string): string {
  return `r-${r.toLowerCase().replace(/[^a-z]/g, '')}`;
}

function art(src: string | undefined, name: string, size: 'sm' | 'md' | 'lg' = 'md'): HTMLElement {
  const frame = h(`span.art.${size}`);
  if (src) frame.append(h('img', { src, alt: '', loading: 'lazy', draggable: 'false' }));
  else frame.append(h('span.art-fallback', null, name.slice(0, 1)));
  return frame;
}

let toastTimer: number | undefined;
function toast(text: string): void {
  const t = $('toast');
  t.textContent = text;
  t.className = 'toast show';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = 'toast'), 3500);
}

// ------------------------------------------------------------------ verdicts

const BASIS: Record<Basis, { icon: string; label: string; tip: string }> = {
  cheapest: { icon: 'floor', label: 'Cheapest', tip: 'The cheapest other listing: the price to beat to sell first' },
  expected: { icon: 'scale', label: 'Expected', tip: "What it should sell for: the middle of the 3 cheapest, so one bargain doesn't set it" },
};

/** The cheapest other listing, in exalted. */
const cheapestEx = (item: SaleItemView) => item.valuation?.lowExalted;
/** The expected sale price, in exalted. */
const expectedEx = (item: SaleItemView) => item.valuation?.exalted;
/** What your price is compared with, in exalted. */
const basisEx = (item: SaleItemView, b: Basis = basis) => (b === 'cheapest' ? cheapestEx(item) : expectedEx(item));

type Verdict = 'over' | 'under' | 'fair';

interface Gap {
  verdict: Verdict;
  /** Asking against the basis: +0.38 = asking 38% more. */
  ratio: number;
}

/** How the asking price compares with the basis; none when too few others are listed to judge. */
function gap(item: SaleItemView): Gap | undefined {
  const ask = item.priceExalted;
  const worth = basisEx(item);
  if (ask === undefined || !worth || item.few) return undefined;
  const ratio = ask / worth - 1;
  const verdict: Verdict = ratio > 0.25 ? 'over' : ratio < -0.2 ? 'under' : 'fair';
  return { verdict, ratio };
}

const VERDICT_TIP: Record<Basis, Record<Verdict, string>> = {
  cheapest: {
    over: 'Others ask less for similar items: it may not sell until theirs do',
    under: "You're the cheapest by a margin: you could ask more",
    fair: 'About the cheapest price for similar items',
  },
  expected: {
    over: 'Asking more than it should sell for',
    under: 'Asking less than it should sell for: you could ask more',
    fair: 'About what it should sell for',
  },
};

function gapPill(item: SaleItemView): HTMLElement | null {
  const g = gap(item);
  if (!g) return null;
  const weak = item.valuation?.reliability === 'low';
  const pct = Math.round(Math.abs(g.ratio) * 100);
  const body: Child[] =
    g.verdict === 'fair' ? [icon('check')] : [icon(g.verdict === 'over' ? 'up' : 'down'), `${pct > 999 ? '999+' : pct}%`];
  return h(`span.pill.${g.verdict}${weak ? '.weak' : ''}`, { title: VERDICT_TIP[basis][g.verdict] + (weak ? ' (prices far apart: a rough guess)' : '') }, ...body);
}

/** "Only 1 other listing" */
function fewText(item: SaleItemView): string {
  const n = item.valuation?.matches ?? 0;
  return `Only ${n} other listing${n === 1 ? '' : 's'}: too few to judge the price by`;
}

/** Why a slot has no price: checking, queued, failed, nothing similar listed, or never checked. */
function slotState(item: SaleItemView): HTMLElement | null {
  const v = item.valuation;
  if (item.queue === 'checking') return h('span.state', { title: 'Checking now' }, h('span.spin'));
  if (item.queue === 'now') return h('span.state.q', { title: 'Queued for a price check' }, icon('hourglass'));
  if (item.queue === 'night') return h('span.state.night', { title: `Waiting for a price check${fromTime()}` }, icon(waitIcon()));
  if (v?.error) return h('span.state.err', { title: v.error }, icon('warn'));
  if (!v) return h('span.state.none', { title: isSkipped(item.location.tab) ? "This tab isn't price checked" : 'Not price checked yet' }, '—');
  return null;
}

/** Whether a tab is left out of price checks. */
const isSkipped = (tab: string) => !!data?.settings.skipTabs.includes(tab);

/** " (from 01:00)" while automatic checks wait for their hours. */
const fromTime = () => (data?.queue.nightAt ? ` (from ${clock(data.queue.nightAt)})` : '');

/** A moon for hours that start in the evening or at night, else a clock. */
function waitIcon(): string {
  const hour = Number(data?.settings.nightStart.slice(0, 2));
  return data?.settings.overnight && (hour >= 18 || hour < 6) ? 'moon' : 'clock';
}

function checkedTip(item: SaleItemView): string {
  const v = item.valuation!;
  return `${v.matches} other listing${v.matches === 1 ? '' : 's'} · checked ${ago(v.at)} ago`;
}

/** The cheapest other listing, or why there isn't one. */
function cheapestSlot(item: SaleItemView): HTMLElement {
  const v = item.valuation;
  if (v?.low && item.queue !== 'checking') {
    const el = money(v.low, item.few ? 'weak' : '');
    el.title = `${v.bulk ? 'Currency Exchange price' : 'Cheapest other listing'}: ${number(v.low.amount)} ${v.low.currency} · ${item.few ? fewText(item) : checkedTip(item)}`;
    return el;
  }
  return slotState(item) ?? h('span.state.none', { title: 'No other listings match this item' }, '∅');
}

/** The expected sale price, or why there isn't one. */
function expectedSlot(item: SaleItemView): HTMLElement {
  const v = item.valuation;
  if (v?.value && item.queue !== 'checking') {
    const el = money(v.value, v.reliability === 'low' ? 'weak' : '');
    el.title = `${v.bulk ? 'Currency Exchange price' : 'Expected sale price'}: ${number(v.value.amount)} ${v.value.currency}${v.low && v.high && !v.bulk ? ` (listed ${number(v.low.amount)} ${SHORT[v.low.currency] ?? v.low.currency} to ${number(v.high.amount)} ${SHORT[v.high.currency] ?? v.high.currency})` : ''} · ${checkedTip(item)}`;
    return el;
  }
  const state = slotState(item);
  if (state) return state;
  if (item.few && v?.low) return h('span.state.few', { title: fewText(item) }, '?');
  return h('span.state.none', { title: 'No other listings match this item' }, '∅');
}

/**
 * A bar with the listed range (cheapest other listing to the 80th
 * percentile), the expected sale price as a tick and the asking price as a
 * dot. The big one in the drawer also marks each other listing's ask.
 */
function rangeBar(item: SaleItemView, big = false): HTMLElement | null {
  const v = item.valuation;
  const ask = item.priceExalted;
  const lo = v?.lowExalted;
  if (!lo || ask === undefined || v?.bulk) return null;
  const hi = v!.highExalted ?? lo;
  const exp = v!.exalted;
  const asks = big ? (v!.asks ?? []) : [];
  const all = [lo, hi, ask, ...(exp ? [exp] : []), ...asks];
  const min = Math.min(...all) * 0.85;
  const max = Math.max(...all) * 1.15;
  // Log scale: prices span orders of magnitude.
  const at = (x: number) => (100 * (Math.log(x) - Math.log(min))) / (Math.log(max) - Math.log(min) || 1);
  const g = gap(item);
  const bar = h(`div.range${big ? '.big' : ''}${item.few ? '.few' : ''}`);
  bar.append(h('span.band', { style: `left:${at(lo)}%;width:${Math.max(1.5, at(hi) - at(lo))}%` }));
  for (const a of asks) bar.append(h('span.ask', { style: `left:${at(a)}%`, title: `${number(a)} ex` }));
  if (exp) bar.append(h('span.tick', { style: `left:${at(exp)}%`, title: 'Expected sale price' }));
  bar.append(h(`span.dot.${g?.verdict ?? 'fair'}`, { style: `left:${at(ask)}%`, title: 'Your price' }));
  return bar;
}

// ------------------------------------------------------------------ top bar

function renderTop(): void {
  const who = $('who');
  who.replaceChildren();
  if (data?.account) {
    who.append(icon('user'), h('span', null, data.account));
    if (data.league) who.append(h('span.league', null, data.league));
    who.hidden = false;
  } else who.hidden = true;

  const views = $('views');
  views.replaceChildren();
  views.hidden = !data?.account || editingAccount;
  const seen = Number(localStorage.getItem('sales:seen') ?? 0);
  const fresh = (data?.log ?? []).filter((e) => e.at > seen && e.kind !== 'start').length;
  for (const [id, label, ic] of [
    ['items', 'Items', 'grid'],
    ['changes', 'Changes', 'list'],
  ] as const) {
    const b = h(`button.view${view === id ? '.on' : ''}`, { title: label, click: () => setView(id) }, icon(ic), h('span', null, label));
    if (id === 'changes' && fresh && view !== 'changes') b.append(h('span.badge', null, String(fresh)));
    views.append(b);
  }

  const actions = $('actions');
  actions.replaceChildren();
  $('view-switch').hidden = !data?.account || editingAccount;
  if (!data?.account) return;
  const scan = data.scan;
  const scanTip = scan.running
    ? `Looking at your listings${scan.total ? ` (${scan.done ?? 0} of ${scan.total})` : ''}`
    : `Look for changes now${scan.at ? ` · last look ${ago(scan.at)} ago` : ''}${scan.error ? ` · last try failed: ${scan.error}` : ''}`;
  actions.append(
    h(
      `button.act${scan.running ? '.busy' : ''}${scan.error ? '.bad' : ''}`,
      { title: scanTip, click: () => void api.scan() },
      scan.running ? h('span.spin') : icon('scan'),
      h('span', null, 'Refresh'),
    ),
  );
  const listed = data.items.filter((i) => i.goneAt === undefined && !isSkipped(i.location.tab));
  const unpriced = listed.filter((i) => !i.valuation || i.valuation.error).length;
  const where = data.settings.skipTabs.length ? ' in the tabs you picked' : '';
  const b = h('button.act', { title: `Price check the ${unpriced} item${unpriced === 1 ? '' : 's'} not checked yet${where}, now`, click: () => void api.checkUnpriced().then(() => toast('Checking unpriced items')) }, icon('bolt'), h('span', null, simple() ? 'Check prices' : 'Check new'));
  if (unpriced) b.append(h('span.badge', null, String(unpriced)));
  else b.setAttribute('disabled', '');
  // Simple has one button: the items not checked yet, or all of them again.
  if (!simple() || unpriced) actions.append(b);
  if (!simple() || !unpriced) actions.append(
    h(
      'button.act',
      { title: `Price check all ${listed.length} items${where} again`, click: () => void api.checkAll().then(() => toast('Checking every item again')) },
      icon('all'),
      h('span', null, simple() ? 'Check prices' : 'Check all'),
    ),
  );
  actions.append(h(`button.act${settingsOpen ? '.on' : ''}`, { id: 'open-settings', title: 'Price check settings', click: toggleSettings }, icon('sliders'), h('span', null, 'Settings')));
}

function setView(next: View): void {
  view = next;
  localStorage.setItem('sales:view', view);
  if (view === 'changes') localStorage.setItem('sales:seen', String(Date.now()));
  render();
}

// ------------------------------------------------------------------ stats strip

function stat(ic: string, value: Child, label: string, tip: string, cls = ''): HTMLElement {
  return h(`div.stat${cls ? `.${cls}` : ''}`, { title: tip }, icon(ic), h('span.stat-v', null, value), h('span.stat-l', null, label));
}

function renderStats(): void {
  const box = $('stats');
  box.replaceChildren();
  if (!data?.account) return;
  const listed = data.items.filter((i) => i.goneAt === undefined);
  const asking = listed.reduce((n, i) => n + (i.priceExalted ?? 0), 0);
  const cheap = listed.filter((i) => cheapestEx(i) !== undefined);
  const expect = listed.filter((i) => expectedEx(i) !== undefined);
  const gaps = listed.map(gap);
  const over = gaps.filter((g) => g?.verdict === 'over').length;
  const under = gaps.filter((g) => g?.verdict === 'under').length;
  const fair = gaps.filter((g) => g?.verdict === 'fair').length;
  box.append(
    stat('box', String(listed.length), 'on sale', 'Items on sale'),
    stat('tag', money(fromExalted(asking)), 'you ask', 'Total asking price'),
    simple() ? '' : stat('floor', money(fromExalted(total(cheap, cheapestEx))), 'cheapest', `The cheapest other listings for ${cheap.length} of your items, added up`, basis === 'cheapest' ? 'basis' : 'alt'),
    simple() ? '' : stat('scale', money(fromExalted(total(expect, expectedEx))), 'expected', `The expected sale prices of ${expect.length} of your items, added up`, basis === 'expected' ? 'basis' : 'alt'),
    h('div.sep'),
    stat('up', String(over), 'too high', VERDICT_TIP[basis].over, 'over'),
    stat('check', String(fair), 'good price', VERDICT_TIP[basis].fair, 'fair'),
    stat('down', String(under), 'could ask more', VERDICT_TIP[basis].under, 'under'),
  );
  if (data.queue.tonight) {
    box.append(h('div.sep'), stat(waitIcon(), String(data.queue.tonight), 'to check', `Waiting for a price check${fromTime()}`, 'night'));
  }

  const banner = $('banner');
  const warn =
    data.warning ??
    (data.scan.retryAt && data.scan.retryAt > Date.now() ? data.scan.error : undefined) ??
    (data.scan.partial ? 'You have more listings than the trade site returns at once: some may be missing.' : '');
  banner.hidden = !warn;
  banner.replaceChildren(...(warn ? [icon('warn'), h('span', null, warn)] : []));
}

// ------------------------------------------------------------------ sidebar

interface Place {
  key: string;
  name: string;
  instant: boolean;
  items: SaleItemView[];
}

function places(): Place[] {
  const map = new Map<string, Place>();
  for (const item of data?.items ?? []) {
    if (item.goneAt !== undefined) continue;
    const key = item.location.tab;
    let p = map.get(key);
    if (!p) map.set(key, (p = { key, name: key, instant: false, items: [] }));
    p.items.push(item);
    if (item.location.instant) p.instant = true;
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

function placeIcon(instant: boolean): SVGSVGElement {
  return icon(instant ? 'merchant' : 'stash', instant ? 'merchant' : '');
}

function total(items: SaleItemView[], pick: (i: SaleItemView) => number | undefined): number {
  return items.reduce((n, i) => n + (pick(i) ?? 0), 0);
}

function renderSide(): void {
  const side = $('side');
  side.replaceChildren();
  if (!data?.account) {
    side.hidden = true;
    return;
  }
  side.hidden = view !== 'items';
  const all = places();
  const listed = all.reduce((n, p) => n + p.items.length, 0);
  const row = (key: string, ic: Node, name: string, count: number, tip: string, sum?: number) =>
    h(
      `button.place${place === key ? '.on' : ''}${isSkipped(key) ? '.skipped' : ''}`,
      { title: tip, click: () => ((place = key), render()) },
      ic,
      h('span.place-name', null, name),
      sum ? h('span.place-sum', null, money(fromExalted(sum))) : null,
      h('span.count', null, String(count)),
    );
  side.append(row('', icon('box'), 'All', listed, 'Everything on sale'));
  side.append(h('div.side-head', null, 'Tabs'));
  for (const p of all) {
    side.append(
      row(p.key, placeIcon(p.instant), p.name, p.items.length, `${p.instant ? 'Merchant tab (instant buyout)' : 'Stash tab'}: ${p.name}${isSkipped(p.key) ? ' (not price checked)' : ''}`, total(p.items, (i) => i.priceExalted)),
    );
  }
  const gone = (data.items ?? []).filter((i) => i.goneAt !== undefined).length;
  side.append(h('div.side-gap'));
  side.append(row(GONE, icon('gone', 'gone'), 'Gone', gone, 'Sold or taken down (kept 14 days)'));
}

// ------------------------------------------------------------------ items view (a table)

function matches(item: SaleItemView): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return `${item.name ?? ''} ${item.baseType} ${item.location.tab}`.toLowerCase().includes(q);
}

interface Column {
  key: ColKey | 'range';
  label: string;
  icon?: string;
  tip: string;
  cls: string;
  /** What it sorts by; none for a column that doesn't sort. */
  value?: (i: SaleItemView) => number | string | undefined;
  /** The first click's direction. */
  first?: 1 | -1;
  cell: (i: SaleItemView) => Child;
}

/** "Name", with the base type under a named item and the stack size. */
function itemCell(item: SaleItemView): HTMLElement {
  const name = item.name ?? item.baseType;
  return h(
    'div.t-item',
    null,
    art(item.icon, name, 'sm'),
    h(
      'div.t-name',
      null,
      h(`span.nm.${rarityClass(item.rarity)}`, { title: name }, name),
      item.name || (item.stack && item.stack > 1)
        ? h('span.base', null, [item.name ? item.baseType : '', item.stack && item.stack > 1 ? `× ${item.stack}` : ''].filter(Boolean).join('  '))
        : null,
    ),
  );
}

function addedCell(item: SaleItemView): HTMLElement {
  if (item.goneAt !== undefined) return h('span.t-gone', { title: `Gone ${new Date(item.goneAt).toLocaleString()}` }, icon('gone'), ago(item.goneAt));
  return h('span.dim', { title: `First seen ${new Date(item.firstSeen).toLocaleString()}` }, ago(item.firstSeen));
}

function columns(): Column[] {
  const alt = (b: Basis) => (basis === b ? 'basis' : 'alt');
  return [
    { key: 'item', label: 'Item', tip: 'Sort by name', cls: 'c-item', value: (i) => (i.name ?? i.baseType).toLowerCase(), first: 1, cell: itemCell },
    {
      key: 'tab',
      label: 'Tab',
      tip: 'Sort by stash tab',
      cls: 'c-tab',
      value: (i) => i.location.tab.toLowerCase(),
      first: 1,
      cell: (i) => h('span.t-tab', { title: i.location.instant ? 'Merchant tab (instant buyout)' : 'Stash tab' }, placeIcon(i.location.instant), h('span', null, i.location.tab)),
    },
    { key: 'price', label: 'Price', icon: 'tag', tip: 'Your price', cls: 'c-num', value: (i) => i.priceExalted, cell: (i) => money(i.priceShown ?? i.price) },
    { key: 'cheapest', label: 'Cheapest', icon: 'floor', tip: BASIS.cheapest.tip, cls: `c-num ${alt('cheapest')}`, value: cheapestEx, cell: (i) => worthCell(i, 'cheapest') },
    { key: 'expected', label: 'Expected', icon: 'scale', tip: BASIS.expected.tip, cls: `c-num ${alt('expected')}`, value: expectedEx, cell: (i) => worthCell(i, 'expected') },
    {
      key: 'gap',
      label: 'Gap',
      icon: 'swap',
      tip: `Your price against the ${basis === 'cheapest' ? 'cheapest other listing' : 'expected sale price'}: highest first, then lowest`,
      cls: 'c-gap',
      value: (i) => gap(i)?.ratio,
      cell: gapPill,
    },
    { key: 'range', label: 'Range', tip: 'Other listings, cheapest to dearest: your price is the dot, the expected sale price the tick', cls: 'c-range', cell: (i) => rangeBar(i) },
    { key: 'similar', label: 'Similar', icon: 'list', tip: 'How many others are listed like it', cls: 'c-num c-small', value: (i) => (i.valuation && !i.valuation.error ? i.valuation.matches : undefined), cell: similarCell },
    { key: 'added', label: 'Added', icon: 'clock', tip: 'When it was first seen on sale', cls: 'c-num c-small', value: (i) => i.goneAt ?? i.firstSeen, cell: addedCell },
  ];
}

/** Cheapest or expected; one state (queued, checking...) across both until there's a price. */
function worthCell(item: SaleItemView, which: Basis): Child {
  const v = item.valuation;
  const priced = !!(v?.low || v?.value) && item.queue !== 'checking';
  if (!priced) return which === 'cheapest' ? (slotState(item) ?? h('span.state.none', { title: 'No other listings match this item' }, '∅')) : null;
  return which === 'cheapest' ? cheapestSlot(item) : expectedSlot(item);
}

function similarCell(item: SaleItemView): Child {
  const v = item.valuation;
  if (!v || v.error || v.bulk) return null;
  const few = item.few && v.matches > 0;
  return h(`span${few ? '.t-few' : '.dim'}`, { title: few ? fewText(item) : `${v.matches} others listed like it` }, String(v.matches));
}

function sortedRows(items: SaleItemView[], cols: Column[]): SaleItemView[] {
  const col = cols.find((c) => c.key === sortBy.key) ?? cols[2]!;
  const get = col.value ?? (() => undefined);
  return [...items].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    // Rows without a value go last whichever way the column sorts.
    if (x === undefined || y === undefined) return x === undefined ? (y === undefined ? 0 : 1) : -1;
    const d = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y), undefined, { numeric: true }) : x - y;
    return d * sortBy.dir;
  });
}

function setSort(col: Column): void {
  if (!col.value) return;
  sortBy = sortBy.key === col.key ? { key: sortBy.key, dir: sortBy.dir === 1 ? -1 : 1 } : { key: col.key as ColKey, dir: col.first ?? -1 };
  localStorage.setItem('sales:sortBy', JSON.stringify(sortBy));
  renderMain();
}

function table(items: SaleItemView[]): HTMLElement {
  const cols = columns();
  const head = h('tr');
  for (const c of cols) {
    const on = sortBy.key === c.key;
    const th = h(
      `th.${c.cls.split(' ').join('.')}${c.value ? '.sortable' : ''}${on ? '.on' : ''}`,
      { title: c.tip, ...(c.value ? { click: () => setSort(c) } : {}) },
      c.icon ? icon(c.icon) : null,
      h('span', null, c.label),
      on ? icon(sortBy.dir === 1 ? 'up' : 'down', 'arrow') : null,
    );
    head.append(th);
  }
  const body = h('tbody');
  for (const item of sortedRows(items, cols)) {
    const tr = h(`tr.row${openId === item.id ? '.on' : ''}${item.goneAt !== undefined ? '.gone' : ''}`, { 'data-id': item.id, click: () => openDrawer(item.id) });
    for (const c of cols) tr.append(h(`td.${c.cls.split(' ').join('.')}`, null, c.cell(item)));
    body.append(tr);
  }
  return h('table.items', null, h('thead', null, head), body);
}

function toolbar(count: number): HTMLElement {
  const bar = h('div.toolbar');
  const input = h('input.find', { type: 'search', placeholder: 'Find', value: query, spellcheck: 'false' }) as HTMLInputElement;
  input.addEventListener('input', () => {
    query = input.value;
    renderMain();
    const again = document.querySelector<HTMLInputElement>('input.find');
    again?.focus();
    again?.setSelectionRange(query.length, query.length);
  });
  bar.append(h('label.findbox', null, icon('search', 'dim'), input));
  bar.append(h('span.t-count', { title: 'Items shown' }, String(count)));
  bar.append(h('span.spacer'));
  if (!simple()) bar.append(basisSwitch());
  return bar;
}

/** Which price the badges and totals compare yours with. */
function basisSwitch(): HTMLElement {
  const box = h('div.basis-switch', { title: 'Compare your prices with' });
  box.append(h('span.basis-vs', null, 'vs'));
  for (const b of ['cheapest', 'expected'] as const) {
    box.append(
      h(
        `button.basis-opt${basis === b ? '.on' : ''}`,
        {
          title: `Compare your prices with ${b === 'cheapest' ? 'the cheapest other listing (the price to beat)' : "the expected sale price (the middle of the 3 cheapest)"}`,
          click: () => {
            basis = b;
            localStorage.setItem('sales:basis', basis);
            render();
          },
        },
        icon(BASIS[b].icon),
        h('span', null, BASIS[b].label),
      ),
    );
  }
  return box;
}

/** A stash tab drawn small, with where each item sits. */
function miniGrid(items: SaleItemView[], highlight?: string, size = 3): HTMLElement | null {
  const placed = items.filter((i) => i.location.x !== undefined && i.location.y !== undefined);
  if (!placed.length) return null;
  const extent = Math.max(...placed.map((i) => Math.max(i.location.x! + (i.location.w ?? 1), i.location.y! + (i.location.h ?? 1))));
  const cells = extent <= 12 ? 12 : 24;
  const px = Math.max(2, Math.round((size * 12 * 4) / cells));
  const grid = h('div.mini-grid', { style: `width:${cells * px}px;height:${cells * px}px;--px:${px}px`, title: `${cells} × ${cells}` });
  for (const i of placed) {
    const cell = h(`span.mini-item${i.id === highlight ? '.hl' : ''}`, {
      style: `left:${i.location.x! * px}px;top:${i.location.y! * px}px;width:${(i.location.w ?? 1) * px - 1}px;height:${(i.location.h ?? 1) * px - 1}px`,
      title: i.name ?? i.baseType,
    });
    grid.append(cell);
  }
  return grid;
}

function renderItems(main: HTMLElement): void {
  const items =
    place === GONE
      ? (data?.items ?? []).filter((i) => i.goneAt !== undefined && matches(i))
      : (data?.items ?? []).filter((i) => i.goneAt === undefined && (!place || i.location.tab === place) && matches(i));
  main.append(toolbar(items.length));
  if (!items.length) {
    if (place === GONE) main.append(empty('Nothing sold or taken down yet'));
    else main.append(empty(data?.scan.running ? 'Looking at your listings…' : query ? 'No match' : 'Nothing on sale'));
    return;
  }
  main.append(simple() ? cards(items) : table(items));
}

function empty(text: string): HTMLElement {
  return h('div.empty', null, h('img', { src: '../art/empty.png', alt: '', draggable: 'false' }), h('span', null, text));
}

// ------------------------------------------------------------------ Simple: a card each

const VERDICT_WORD: Record<Verdict, string> = { over: 'Too high', fair: 'Good price', under: 'Could ask more' };
/** The ones worth a look first: asking too much, then too little. */
const VERDICT_ORDER: (Verdict | undefined)[] = ['over', 'under', 'fair', undefined];

function cards(items: SaleItemView[]): HTMLElement {
  const rank = (i: SaleItemView) => VERDICT_ORDER.indexOf(gap(i)?.verdict);
  const sorted = [...items].sort((a, b) => rank(a) - rank(b) || (b.priceExalted ?? 0) - (a.priceExalted ?? 0));
  return h('div.sale-cards', null, ...sorted.map(saleCard));
}

/** The item's picture, what you ask, what others ask, and what that means. */
function saleCard(item: SaleItemView): HTMLElement {
  const name = item.name ?? item.baseType;
  const g = gap(item);
  const verdict = item.goneAt !== undefined ? h('div.verdict', null, `Gone ${ago(item.goneAt)} ago`) : g ? h(`div.verdict.${g.verdict}`, { title: VERDICT_TIP[basis][g.verdict] }, VERDICT_WORD[g.verdict]) : h('div.verdict', null, item.few ? 'Too few to compare' : item.valuation && !item.valuation.error ? 'No others on sale' : 'Not checked yet');
  return h(
    `button.row.sale-card${openId === item.id ? '.on' : ''}${item.goneAt !== undefined ? '.gone' : ''}`,
    { type: 'button', 'data-id': item.id, click: () => openDrawer(item.id) },
    art(item.icon, name, 'lg'),
    h(`span.nm.${rarityClass(item.rarity)}`, { title: name }, name),
    h('div.sale-prices', null, h('div', null, h('span.dim', null, 'You ask'), money(item.priceShown ?? item.price)), h('div', null, h('span.dim', null, 'Others ask'), basis === 'cheapest' ? cheapestSlot(item) : expectedSlot(item))),
    verdict,
  );
}

// ------------------------------------------------------------------ changes view

const KIND: Record<SaleEventKind, { icon: string; label: string }> = {
  start: { icon: 'start', label: 'Started' },
  listed: { icon: 'start', label: 'Listed' },
  gone: { icon: 'gone', label: 'Gone' },
  back: { icon: 'back', label: 'Back' },
  repriced: { icon: 'swap', label: 'Repriced' },
  moved: { icon: 'moved', label: 'Moved' },
};

function dayLabel(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function eventDetail(e: SaleEvent): HTMLElement {
  const box = h('span.ev-detail');
  switch (e.kind) {
    case 'start':
      box.append(icon('box', 'dim'), h('span', null, String(e.count ?? 0)));
      break;
    case 'repriced': {
      box.append(money(e.from), icon('moved', 'dim'), money(e.to));
      break;
    }
    case 'moved':
      box.append(h('span.tabname', null, e.fromTab ?? '?'), icon('moved', 'dim'), h('span.tabname', null, e.toTab ?? '?'));
      break;
    case 'gone':
      box.append(money(e.from, 'struck'));
      if (e.fromTab) box.append(h('span.tabname.dim', null, e.fromTab));
      break;
    default:
      if (e.from) box.append(money(e.from, 'struck'), icon('moved', 'dim'));
      box.append(money(e.to));
      if (e.toTab) box.append(h('span.tabname.dim', null, e.toTab));
  }
  return box;
}

/** A price in exalted when it's in exalted or divine; other currencies only compare with themselves. */
function exValue(p: Price): number | undefined {
  if (p.currency === 'exalted') return p.amount;
  if (p.currency === 'divine' && data?.exaltedPerDivine) return p.amount * data.exaltedPerDivine;
  return undefined;
}

function repriceDir(e: SaleEvent): string {
  if (e.kind !== 'repriced' || !e.from || !e.to) return '';
  const [a, b] = e.from.currency === e.to.currency ? [e.from.amount, e.to.amount] : [exValue(e.from), exValue(e.to)];
  if (a === undefined || b === undefined || a === b) return '';
  return b > a ? '.up' : '.down';
}

function renderChanges(main: HTMLElement): void {
  const log = data?.log ?? [];
  const counts = new Map<SaleEventKind, number>();
  for (const e of log) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const chips = h('div.chips');
  const chip = (k: SaleEventKind | '', label: string, ic: string, n: number) =>
    h(`button.chip.k-${k || 'all'}${kindFilter === k ? '.on' : ''}`, { title: label, click: () => ((kindFilter = k), renderMain()) }, icon(ic), h('span', null, String(n)));
  chips.append(chip('', 'Everything', 'list', log.length));
  for (const k of ['listed', 'gone', 'back', 'repriced', 'moved'] as const) {
    if (counts.get(k)) chips.append(chip(k, KIND[k].label, KIND[k].icon, counts.get(k)!));
  }
  main.append(h('div.toolbar', null, chips));

  const shown = log.filter((e) => !kindFilter || e.kind === kindFilter);
  if (!shown.length) {
    main.append(empty('No changes yet'));
    return;
  }
  const list = h('div.timeline');
  let day = '';
  for (const e of shown) {
    const label = dayLabel(e.at);
    if (label !== day) {
      day = label;
      list.append(h('div.day', null, label));
    }
    const name = e.kind === 'start' ? 'Started tracking' : e.name ?? '?';
    const item = e.id ? data?.items.find((i) => i.id === e.id) : undefined;
    list.append(
      h(
        `div.ev.k-${e.kind}${item ? '.link' : ''}`,
        item ? { click: () => openDrawer(item.id), title: 'Show item' } : null,
        h(`span.ev-kind${repriceDir(e)}`, { title: KIND[e.kind].label }, icon(KIND[e.kind].icon)),
        e.kind === 'start' ? h('span.art.sm') : art(e.icon, name, 'sm'),
        h(`span.ev-name${e.rarity ? `.${rarityClass(e.rarity)}` : ''}`, null, name),
        eventDetail(e),
        h('span.ev-time', { title: new Date(e.at).toLocaleString() }, clock(e.at)),
      ),
    );
  }
  main.append(list);
}

// ------------------------------------------------------------------ drawer

function openDrawer(id: string): void {
  const wasOpen = !!openId || settingsOpen;
  openId = id;
  if (settingsOpen) {
    settingsOpen = false;
    renderTop();
  }
  renderDrawer();
  document.querySelectorAll('.row.on').forEach((c) => c.classList.remove('on'));
  const rowEl = document.querySelector(`.row[data-id="${CSS.escape(id)}"]`);
  rowEl?.classList.add('on');
  // The table narrows as the panel opens: keep the row in sight.
  if (rowEl) window.setTimeout(() => rowEl.scrollIntoView({ block: 'nearest', behavior: wasOpen ? 'smooth' : 'auto' }), wasOpen ? 0 : 230);
  if (!details.has(id)) {
    void api.detail(id).then((d) => {
      details.set(id, d);
      if (openId === id) renderDrawer();
    });
  }
}

function closeDrawer(): void {
  openId = null;
  settingsOpen = false;
  renderTop();
  renderDrawer();
  document.querySelectorAll('.row.on').forEach((c) => c.classList.remove('on'));
}

/** The cheapest other listing and the expected sale price over time, against your price. */
function sparkline(item: SaleItemView): HTMLElement | null {
  const series = (pick: (p: SaleItemView['history'][number]) => number | undefined) =>
    item.history.map((p) => ({ at: p.at, v: pick(p) })).filter((p): p is { at: number; v: number } => p.v !== undefined && p.v > 0);
  const lines = [
    { cls: 'low', name: 'Cheapest', points: series((p) => p.low) },
    { cls: 'exp', name: 'Expected', points: series((p) => p.exalted) },
  ].filter((l) => l.points.length >= 2);
  if (!lines.length) return null;
  const w = 340;
  const hgt = 64;
  const all = lines.flatMap((l) => l.points);
  const values = [...all.map((p) => p.v), ...(item.priceExalted ? [item.priceExalted] : [])];
  const lo = Math.min(...values) * 0.9;
  const hi = Math.max(...values) * 1.1;
  const t0 = Math.min(...all.map((p) => p.at));
  const t1 = Math.max(...all.map((p) => p.at));
  const x = (t: number) => 6 + ((w - 12) * (t - t0)) / (t1 - t0 || 1);
  const y = (v: number) => hgt - 6 - ((hgt - 12) * (v - lo)) / (hi - lo || 1);
  const ns = 'http://www.w3.org/2000/svg';
  const make = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const svg = make('svg', { viewBox: `0 0 ${w} ${hgt}`, class: 'spark' });
  if (item.priceExalted) svg.append(make('line', { x1: '0', x2: String(w), y1: String(y(item.priceExalted)), y2: String(y(item.priceExalted)), class: 'ask' }));
  for (const l of lines) {
    svg.append(make('polyline', { points: l.points.map((p) => `${x(p.at)},${y(p.v)}`).join(' '), class: `line ${l.cls}` }));
    for (const p of l.points) {
      const dot = make('circle', { cx: String(x(p.at)), cy: String(y(p.v)), r: '2.5', class: l.cls });
      const tip = make('title', {});
      const shown = fromExalted(p.v)!;
      tip.textContent = `${l.name}, ${new Date(p.at).toLocaleString()}: ${number(shown.amount)} ${SHORT[shown.currency] ?? shown.currency}`;
      dot.append(tip);
      svg.append(dot);
    }
  }
  const key = h('span.spark-key');
  for (const l of lines) key.append(h(`span.key.${l.cls}`, { title: l.name }, icon(l.cls === 'low' ? 'floor' : 'scale')));
  return h('div.block', null, h('div.block-head', null, icon('clock', 'dim'), h('span', null, 'Over time'), key), svg as unknown as Node);
}

function modsCard(item: ListedItem): HTMLElement {
  const box = h('div.mods');
  for (const p of item.properties) {
    if (!p.values.length) continue;
    box.append(h('div.prop', null, h('span.dim', null, `${p.label}: `), p.values.map((v) => v.text).join(', ')));
  }
  if (item.itemLevel) box.append(h('div.prop', null, h('span.dim', null, 'Item Level: '), String(item.itemLevel)));
  let lastKind = '';
  for (const m of item.mods) {
    if (lastKind && m.kind !== lastKind) box.append(h('div.mod-sep'));
    lastKind = m.kind;
    box.append(
      h(
        `div.mod.k-${m.kind}`,
        null,
        m.tiers?.length ? h('span.tier', { title: m.affixes?.join(', ') ?? '' }, m.tiers.join('/')) : null,
        h('span', null, m.text),
      ),
    );
  }
  for (const f of item.flags) box.append(h(`div.flag${f.danger ? '.danger' : ''}`, null, f.text));
  return box;
}

function renderDrawer(): void {
  const drawer = $('drawer');
  const settings = settingsOpen && !!data?.account && !editingAccount;
  const item = openId ? data?.items.find((i) => i.id === openId) : undefined;
  document.body.classList.toggle('drawer-open', settings || !!item);
  drawer.setAttribute('aria-hidden', settings || item ? 'false' : 'true');
  if (settings) {
    renderSettings(drawer);
    return;
  }
  if (!item) {
    drawer.replaceChildren();
    return;
  }
  const keep = drawer.scrollTop;
  const name = item.name ?? item.baseType;
  const v = item.valuation;
  const tabItems = (data?.items ?? []).filter((i) => i.goneAt === undefined && i.location.tab === item.location.tab);
  const loc = item.location;

  const head = h(
    'div.d-head',
    null,
    art(item.icon, name, 'lg'),
    h('div.d-title', null, h(`span.d-name.${rarityClass(item.rarity)}`, null, name), item.name ? h('span.base', null, item.baseType) : null),
    h('button.x', { title: 'Close (Esc)', click: closeDrawer }, icon('close')),
  );

  const where = h(
    'div.block.where',
    null,
    h(
      'div.where-text',
      null,
      h('div.where-tab', null, placeIcon(loc.instant), h('span', null, loc.tab)),
      loc.x !== undefined && loc.y !== undefined ? h('div.dim', null, `Column ${loc.x + 1}, row ${loc.y + 1}`) : null,
      h('div.dim', null, loc.instant ? `Instant buyout${loc.fee ? ` · ${loc.fee.toLocaleString()} gold fee` : ''}` : 'Trade in person'),
      item.indexed ? h('div.dim', null, `Listed ${new Date(item.indexed).toLocaleDateString()}`) : null,
      item.goneAt !== undefined ? h('div.gone-line', null, icon('gone'), `Gone ${new Date(item.goneAt).toLocaleString()}`) : null,
    ),
    miniGrid(item.goneAt !== undefined ? [item] : tabItems, item.id, 3.2),
  );

  const prices = h(
    'div.block.prices',
    null,
    h('div.big', null, h('span.big-label', null, icon('tag'), 'Price'), money(item.priceShown ?? item.price)),
    h(`div.big.${basis === 'cheapest' ? 'basis' : 'alt'}`, { title: BASIS.cheapest.tip }, h('span.big-label', null, icon('floor'), 'Cheapest'), cheapestSlot(item)),
    h(`div.big.${basis === 'expected' ? 'basis' : 'alt'}`, { title: BASIS.expected.tip }, h('span.big-label', null, icon('scale'), 'Expected'), expectedSlot(item)),
  );
  const bar = rangeBar(item, true);
  if (bar) {
    prices.append(
      h(
        'div.range-wrap',
        null,
        bar,
        v?.low && v.high ? h('div.range-ends', null, money(v.low, 'sm'), v.high.amount !== v.low.amount || v.high.currency !== v.low.currency ? money(v.high, 'sm') : null) : null,
      ),
    );
  }
  if (v && !v.error) {
    const dots = h('span.rel', { title: `${v.reliability ?? 'unknown'} reliability` });
    const level = v.reliability === 'high' ? 3 : v.reliability === 'medium' ? 2 : v.reliability === 'low' ? 1 : 0;
    for (let i = 1; i <= 3; i++) dots.append(h(`span.rel-dot${i <= level ? '.on' : ''}`));
    prices.append(
      h(
        'div.meta',
        null,
        dots,
        h('span', { title: 'Other listings matched the price check (yours left out)' }, icon('list', 'dim'), String(v.matches)),
        h('span', { title: new Date(v.at).toLocaleString() }, icon('clock', 'dim'), ago(v.at)),
        h('span.spacer'),
        gapPill(item),
      ),
    );
    if (item.few && v.low) prices.append(h('div.few-line', null, icon('warn', 'dim'), fewText(item)));
  }
  if (v?.error) prices.append(h('div.err-line', null, icon('warn'), v.error));

  const buttons = h('div.d-actions');
  if (item.goneAt === undefined) {
    buttons.append(
      h(
        'button.btn',
        {
          title: 'Price check this item now',
          click: () => void api.checkOne(item.id).then(() => toast('Queued first')),
        },
        icon('scan'),
        h('span', null, 'Check'),
      ),
    );
  }
  if (v?.tradeUrl) buttons.append(h('button.btn', { title: 'Open the similar items on the trade site', click: () => void api.openTrade(item.id) }, icon('link'), h('span', null, 'Trade')));

  const history = (data?.log ?? []).filter((e) => e.id === item.id);
  const timeline = history.length
    ? h(
        'div.block',
        null,
        h('div.block-head', null, icon('list', 'dim'), h('span', null, 'History')),
        ...history.map((e) =>
          h(
            `div.ev.small.k-${e.kind}`,
            null,
            h(`span.ev-kind${repriceDir(e)}`, { title: KIND[e.kind].label }, icon(KIND[e.kind].icon)),
            eventDetail(e),
            h('span.ev-time', { title: new Date(e.at).toLocaleString() }, `${dayLabel(e.at)} ${clock(e.at)}`),
          ),
        ),
      )
    : null;

  const detail = details.get(item.id);
  const mods = detail?.item ? h('div.block', null, modsCard(detail.item)) : h('div.block.dim', null, h('span.spin'));

  drawer.replaceChildren(head, prices, buttons, where, sparkline(item) ?? '', timeline ?? '', mods);
  drawer.scrollTop = keep;
}

// ------------------------------------------------------------------ settings (in the drawer)

function toggleSettings(): void {
  if (settingsOpen) return closeDrawer();
  closeDrawer();
  settingsOpen = true;
  renderTop();
  renderDrawer();
}

/** Applies a change here at once, and saves it. */
function changeSettings(change: Partial<SalesSettings>): void {
  if (!data) return;
  data.settings = { ...data.settings, ...change };
  render();
  void api.changeSettings(change);
}

/** "12 waiting, from 01:00": what automatic checks are doing. */
function autoStatus(): string {
  if (!data) return '';
  const { settings, queue } = data;
  if (!settings.autoCheck) return 'Off. The buttons at the top still check prices.';
  if (queue.held) return `Stopped${queue.nightAt ? ` until ${clock(queue.nightAt)}` : ''}.`;
  if (queue.running) return `Checking ${Math.min(queue.done + 1, queue.total)} of ${queue.total}.`;
  if (queue.tonight) return `${queue.tonight} waiting${queue.nightAt ? `, from ${clock(queue.nightAt)}` : ''}.`;
  return 'Nothing waiting.';
}

/** Every tab with something on sale, and any left out that is empty now. */
function tabChoices(): { name: string; instant: boolean; count: number }[] {
  const tabs = places().map((p) => ({ name: p.name, instant: p.instant, count: p.items.length }));
  for (const name of data?.settings.skipTabs ?? []) if (!tabs.some((t) => t.name === name)) tabs.push({ name, instant: false, count: 0 });
  return tabs;
}

function every(n: number, unit: string): string {
  return `Every ${n === 1 ? unit : `${n} ${unit}s`}`;
}

const scanLabel = (minutes: number) => (!minutes ? 'Only by hand' : minutes < 60 ? every(minutes, 'minute') : every(minutes / 60, 'hour'));
const recheckLabel = (hours: number) => (!hours ? 'Never' : hours < 24 ? every(hours, 'hour') : hours === 168 ? 'Every week' : every(hours / 24, 'day'));

/** A drop-down of numbers. A value from the settings file that isn't offered is listed too. */
function choice(key: string, value: number, choices: number[], label: (n: number) => string, pick: (n: number) => void): HTMLSelectElement {
  const select = h('select.pick', { 'data-k': key });
  for (const n of choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b)) select.append(h('option', { value: String(n) }, label(n)));
  select.value = String(value);
  select.addEventListener('change', () => pick(Number(select.value)));
  return select;
}

/** A time that saves once typing pauses: Chromium reports every digit as a change. */
function timeField(key: 'nightStart' | 'nightEnd', label: string): HTMLInputElement {
  const input = h('input.time', { type: 'time', 'data-k': key, 'aria-label': label, value: data!.settings[key] });
  let timer: number | undefined;
  const save = () => {
    window.clearTimeout(timer);
    if (input.value && input.value !== data?.settings[key]) changeSettings({ [key]: input.value });
  };
  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(save, 900);
  });
  input.addEventListener('blur', save);
  return input;
}

let settingsDrawn = '';

function renderSettings(drawer: HTMLElement): void {
  const s = data!.settings;
  const tabs = tabChoices();
  const active = document.activeElement;
  // Drawing again would close an open list or lose the digit being typed; it's done on leaving the field.
  const busy = drawer.contains(active) && !!active?.matches('select, input.time');
  const drawn = JSON.stringify([s, tabs]);
  const status = drawer.querySelector('.set-status');
  if (status && (busy || drawn === settingsDrawn)) {
    status.textContent = autoStatus();
    return;
  }
  settingsDrawn = drawn;

  const auto = h('input', { type: 'checkbox', role: 'switch', 'data-k': 'auto' });
  auto.checked = s.autoCheck;
  auto.addEventListener('change', () => changeSettings({ autoCheck: auto.checked }));

  const when = (hours: boolean, label: string, tip: string) =>
    h(`button.basis-opt${s.overnight === hours ? '.on' : ''}`, { title: tip, 'data-k': `when-${hours}`, 'aria-pressed': String(s.overnight === hours), click: () => changeSettings({ overnight: hours }) }, label);

  const list = h('div.tab-list');
  for (const t of tabs) {
    const box = h('input', { type: 'checkbox', 'data-k': `tab-${t.name}` });
    box.checked = !s.skipTabs.includes(t.name);
    box.addEventListener('change', () => {
      const rest = data!.settings.skipTabs.filter((n) => n !== t.name);
      changeSettings({ skipTabs: box.checked ? rest : [...rest, t.name] });
    });
    list.append(h('label.tab-check', null, box, placeIcon(t.instant), h('span.place-name', { title: t.name }, t.name), h('span.count', null, String(t.count))));
  }

  const keep = drawer.scrollTop;
  const focus = drawer.contains(active) ? active?.getAttribute('data-k') : null;
  drawer.replaceChildren(
    h('div.d-head.set-head', null, icon('sliders', 'gold'), h('span.d-name', null, 'Price checks'), h('span.spacer'), h('button.x', { title: 'Close (Esc)', click: closeDrawer }, icon('close'))),
    h('div.block.set', null, h('label.set-row', null, h('span', null, 'Check prices automatically'), h('span.switch', null, auto, h('span.slider'))), h('div.set-status', { role: 'status' }, autoStatus())),
    h(
      `div.block.set${s.autoCheck ? '' : '.off'}`,
      null,
      h(
        'div.set-row',
        null,
        h('span', null, 'When'),
        h('div.basis-switch', null, when(false, 'As found', 'Check a new item as soon as it is seen'), when(true, 'Set hours', 'Check new items between these times, while the app is running')),
      ),
      s.overnight ? h('div.set-row', null, h('span', null, 'Between'), h('div.times', null, timeField('nightStart', 'From'), h('span.dim', null, 'and'), timeField('nightEnd', 'Until'))) : null,
      h(
        'label.set-row',
        null,
        h('span', { title: 'How often an item that has a price is checked again' }, 'Check again'),
        choice('recheck', s.recheckHours, RECHECK_CHOICES, recheckLabel, (recheckHours) => changeSettings({ recheckHours })),
      ),
    ),
    h(
      'div.block.set',
      null,
      h(
        'div.set-row',
        null,
        h('span', { title: 'A new tab is checked until you untick it' }, 'Tabs to check'),
        h(
          'span.set-links',
          null,
          h('button.set-link', { 'data-k': 'all', click: () => changeSettings({ skipTabs: [] }) }, 'All'),
          h('button.set-link', { 'data-k': 'none', click: () => changeSettings({ skipTabs: tabs.map((t) => t.name) }) }, 'None'),
        ),
      ),
      tabs.length ? list : h('div.set-status', null, 'Nothing on sale yet.'),
    ),
    h(
      'div.block.set',
      null,
      h(
        'label.set-row',
        null,
        h('span', { title: 'How often the app looks at what you have on sale' }, 'Look for changes'),
        choice('scan', s.scanMinutes, SCAN_CHOICES, scanLabel, (scanMinutes) => changeSettings({ scanMinutes })),
      ),
    ),
  );
  drawer.scrollTop = keep;
  if (focus) drawer.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus();
}

// Leaving a list or a time field: draw what was held back while it had focus.
$('drawer').addEventListener('focusout', () => {
  if (settingsOpen) window.setTimeout(renderDrawer, 0);
});

// ------------------------------------------------------------------ setup (no account yet)

function renderSetup(main: HTMLElement): void {
  const input = h('input.acct', { type: 'text', placeholder: 'Name#1234', spellcheck: 'false', value: data?.account ?? '' }) as HTMLInputElement;
  const save = async () => {
    const value = input.value.trim();
    if (!value) return input.focus();
    editingAccount = false;
    data = await api.setAccount(value);
    render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void save();
    if (e.key === 'Escape' && data?.account) {
      editingAccount = false;
      render();
    }
  });
  main.append(
    h(
      'div.setup',
      null,
      h('img.setup-art', { src: '../dashboard/icons/sales.png', alt: '', draggable: 'false' }),
      h('div.setup-title', null, 'My Sales'),
      h('div.setup-line', null, 'What you have on sale, and if the price is right.'),
      h('div.setup-row', null, icon('user', 'dim'), input, h('button.btn.gold', { click: () => void save() }, 'Start')),
      h('div.setup-hint', null, 'Your account name on the trade site, with its number'),
    ),
  );
  setTimeout(() => input.focus(), 0);
}

// ------------------------------------------------------------------ queue dock

function renderDock(): void {
  const dock = $('dock');
  const q = data?.queue;
  if (!q || !q.running || !data?.account) {
    dock.className = 'dock';
    dock.replaceChildren();
    return;
  }
  const pct = q.total ? Math.round((100 * q.done) / q.total) : 0;
  const waiting = q.waitingUntil && q.waitingUntil > Date.now();
  dock.className = 'dock show';
  dock.replaceChildren(
    waiting ? icon('hourglass', 'gold') : h('span.spin'),
    h(
      'span.dock-text',
      { title: waiting ? `Leaving room in the trade site's rate limit for your own price checks. Next check in about ${Math.ceil((q.waitingUntil! - Date.now()) / 1000)}s.` : 'Price checking your items' },
      `${q.done} / ${q.total}`,
    ),
    h('span.dock-bar', null, h('span.dock-fill', { style: `width:${pct}%` })),
    h('button.dock-stop', { title: data.settings.autoCheck ? 'Stop (automatic checks wait 12 hours)' : 'Stop', click: () => void api.stop() }, icon('stop')),
  );
}

// ------------------------------------------------------------------ render

function renderMain(): void {
  const main = $('main');
  const scroll = main.scrollTop;
  main.replaceChildren();
  if (!data) {
    main.append(h('div.loading', null, h('span.spin')));
    return;
  }
  if (!data.account || editingAccount) {
    renderSetup(main);
    return;
  }
  if (view === 'changes') renderChanges(main);
  else renderItems(main);
  main.scrollTop = scroll;
}

function render(): void {
  document.body.classList.toggle('setup-mode', !data?.account || editingAccount);
  renderTop();
  renderStats();
  renderSide();
  renderMain();
  renderDrawer();
  renderDock();
}

$('who').addEventListener('click', () => {
  editingAccount = true;
  render();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (openId || settingsOpen)) closeDrawer();
  if (e.key === 'f' && e.ctrlKey) {
    e.preventDefault();
    document.querySelector<HTMLInputElement>('input.find')?.focus();
  }
});

api.onUpdate((next) => {
  // Keep focus in the find and account boxes while updates arrive.
  const typing = !!document.activeElement?.matches('input.find, input.acct');
  data = { ...next, currencyIcons: { ...data?.currencyIcons, ...next.currencyIcons } };
  if (view === 'changes') localStorage.setItem('sales:seen', String(Date.now()));
  if (typing) {
    renderTop();
    renderStats();
    renderSide();
    renderDrawer();
    renderDock();
  } else render();
});

// Relative times ("5m") and the dock's countdown move on by themselves.
setInterval(() => {
  renderTop();
  renderDock();
}, 30_000);

void api.load().then((v) => {
  data = v;
  render();
});
