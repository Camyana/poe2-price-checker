import type {
  ExchangeDraft,
  HistoryRange,
  Listing,
  MarketQuote,
  Price,
  PriceHistory,
  PriceResult,
  PropertyFilterDraft,
  QueryDraft,
  SearchDraft,
  StatFilterDraft,
  StatGroupDraft,
  Toggle,
} from '../core/pricing/types';
import { reliabilityLevel, type ValueEstimate } from '../core/pricing/estimate';
import { clampStatCount, defaultStatCount, matchUnits } from '../core/pricing/stat-count';
import { minPercentFor, propertyMin, statBounds } from '../core/pricing/bounds';
import { ownRarity } from '../core/pricing/rarity';
import { isWaystoneDraft } from '../core/pricing/waystone';
import type { ListedItem, ListedModKind, Versus } from '../core/pricing/listed-item';
import type { AffixCounts } from '../core/pricing/mod-value';
import { anyCopyLabel, linesThatMatter, weighableLines, weighKey, weighLineKey, type StatWeight, type WeighReport } from '../core/pricing/stat-weights';
import type { Range } from '../core/trade/types';
import type { ItemSummary, OverlayBridge, OverlayState, StaleResult } from '../shared/ipc';

declare global {
  interface Window {
    overlay: OverlayBridge;
  }
}

/*
 * The price check overlay, laid out like an in-game item tooltip: the item's
 * own lines with their prefix/suffix tiers in a gutter, each line a filter
 * you click to search on (highlighted when on), a Quick Price / Broad
 * switch, an estimated value from the listings found, then the listings.
 */

const api = window.overlay;
const content = document.getElementById('content')!;
const bannerEl = document.getElementById('banner')!;
const nameEl = document.getElementById('item-name')!;
const metaEl = document.getElementById('item-meta')!;
const leagueEl = document.getElementById('league')!;
const panelEl = document.getElementById('panel')!;

/** Keyboard actions for the current result, set by renderResult. */
let actions: { search?: () => void; open?: () => void } = {};

/** Short labels for the most common currencies; anything else shows its id. */
const CURRENCY_LABELS: Record<string, string> = {
  exalted: 'ex',
  divine: 'div',
  chaos: 'c',
  alch: 'alch',
};

/** Names for hover text. */
const CURRENCY_NAMES: Record<string, string> = {
  exalted: 'Exalted Orb',
  divine: 'Divine Orb',
  chaos: 'Chaos Orb',
  alch: 'Orb of Alchemy',
};

function currency(id: string): string {
  return CURRENCY_LABELS[id] ?? id;
}

function formatAmount(n: number): string {
  if (n >= 100) return Math.round(n).toString();
  if (n >= 1) return (Math.round(n * 100) / 100).toString();
  return (Math.round(n * 10000) / 10000).toString();
}

function timeAgo(iso?: string): string {
  if (!iso) return '';
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days}d`;
  return `${Math.round(days / 30)}mo`;
}

/** Days since a listing went up, for fading old ones. */
function ageDays(iso?: string): number {
  return iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : 0;
}

/** Tiny DOM helper: el('div', { class: 'x' }, child, 'text') */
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

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/* ---------- Prices with currency art ---------- */

/** Currency art for the result on screen (from the trade site), by currency id. */
let currencyArt: Record<string, string> = {};

/**
 * "4 ex", drawn as "4 [orb]" once the orb's art loads. The short name stays
 * in the text (hidden), so it still reads and copies as "4 ex".
 */
function priceEl(p: Price, cls = 'price'): HTMLElement {
  const node = el(
    'span',
    { class: cls, title: `${formatAmount(p.amount)} ${CURRENCY_NAMES[p.currency] ?? p.currency}` },
    el('span', { class: 'amount' }, formatAmount(p.amount)),
    el('span', { class: 'cur' }, ` ${currency(p.currency)}`),
  );
  const src = currencyArt[p.currency];
  if (src) {
    const img = el('img', { class: 'cur-icon', src, alt: '' });
    img.addEventListener('load', () => node.classList.add('has-icon'));
    img.addEventListener('error', () => img.remove());
    node.append(img);
  }
  return node;
}

/** "4–7 ex" when both ends share a currency, else each with its own. */
function rangeEl(low: Price, high: Price): HTMLElement {
  if (low.currency !== high.currency) return el('span', { class: 'price-range' }, priceEl(low), ' – ', priceEl(high));
  if (low.amount === high.amount) return el('span', { class: 'price-range' }, priceEl(low));
  return el('span', { class: 'price-range' }, `${formatAmount(low.amount)}–`, priceEl(high));
}

/* ---------- Header: title bar and item banner ---------- */

function renderHeader(item?: ItemSummary, league?: string): void {
  leagueEl.textContent = league ?? '';
  const rarity = item?.rarity ?? 'Normal';
  bannerEl.className = `banner rarity-${rarity}`;
  nameEl.className = `item-name rarity-${rarity}`;
  nameEl.textContent = item ? (item.name ?? (item.exceptional ? `Exceptional ${item.baseType}` : item.baseType)) : 'Price check';
  // The base type sits under a named item's name, as in the game.
  metaEl.textContent = item?.name ? item.baseType : '';
  metaEl.hidden = !item?.name;
}

/* ---------- States ---------- */

function renderLoading(message = 'Checking prices...'): void {
  actions = {};
  content.replaceChildren(el('div', { class: 'loading' }, el('div', { class: 'spinner' }), message));
}

/** Counts down the Try again button while the rate limit says to wait. */
let retryTimer: number | undefined;
/** The edited filters of the last search sent from the overlay, for the error card's Back. */
let searchedDraft: QueryDraft | undefined;

function stopRetryTimer(): void {
  if (retryTimer !== undefined) window.clearInterval(retryTimer);
  retryTimer = undefined;
}

/**
 * A failed check: what happened and whose problem it is. When it's the
 * trade site's (or the rate limit, or the connection), Try again (Enter)
 * runs it again, after the wait the site asked for. When it's the app's,
 * there's no Try again: the same request would fail the same way. After a
 * search from the overlay, Back returns to its filters.
 */
function renderError(state: Extract<OverlayState, { status: 'error' }>): void {
  // A unique's last check, under the card: drawn first, as drawing it sets (then clears) the keys.
  const stale = state.stale ? staleSection(state.stale, state.item, false) : [];
  actions = {};
  const error = state.error;
  if (!error) {
    content.replaceChildren(el('div', { class: 'card error' }, state.message), ...stale);
    return;
  }
  const buttons: HTMLElement[] = [];
  if (error.retry) {
    const retry = el('button', { class: 'button search retry', type: 'button' }, 'Try again', el('kbd', {}, 'Enter'));
    const label = retry.firstChild as Text;
    const run = () => {
      if (retry.disabled) return;
      retry.disabled = true;
      if (state.afterSearch) searchAsked = true;
      api.retry();
    };
    retry.addEventListener('click', run);
    actions.search = run;
    if (error.waitSec) {
      const readyAt = Date.now() + error.waitSec * 1000;
      const tick = () => {
        const left = Math.ceil((readyAt - Date.now()) / 1000);
        retry.disabled = left > 0;
        label.textContent = left > 0 ? `Try again in ${left}s` : 'Try again';
        if (left <= 0) stopRetryTimer();
      };
      tick();
      retryTimer = window.setInterval(tick, 250);
    }
    buttons.push(retry);
  }
  const result = shownResult;
  const draft = searchedDraft;
  if (state.afterSearch && result && draft) {
    const back = el('button', { class: 'button search back', type: 'button' }, 'Back to the filters');
    back.addEventListener('click', () => {
      render({ status: 'result', item: shownItem, result: { ...result, draft } });
      requestAnimationFrame(fitWindow);
    });
    buttons.push(back);
  }
  content.replaceChildren(
    el(
      'div',
      { class: `card check-error side-${error.side}` },
      el('div', { class: 'check-error-title' }, error.title),
      el('div', { class: 'check-error-text' }, error.message),
      buttons.length ? el('div', { class: 'check-error-actions' }, ...buttons) : null,
      error.detail ? el('div', { class: 'check-error-detail', title: state.message }, error.detail) : null,
    ),
    ...stale,
  );
}

/* ---------- A unique's last check, greyed out ---------- */

/** "just now", "5m ago", "2h ago". */
function agoText(iso: string): string {
  return Date.now() - new Date(iso).getTime() < 60_000 ? 'just now' : `${timeAgo(iso)} ago`;
}

/**
 * Checking a unique checked before: its last check, drawn as a result but
 * greyed out and dead to the mouse and keys, for an idea of the price while
 * the trade site answers (or after it failed). It heads with a line saying
 * when, and whether it was this item or another copy (whose lines show that
 * copy's rolls). Empty when the result can't be drawn (saved by an app that
 * drew results differently, say): then there is only the spinner.
 */
function staleSection(stale: StaleResult, item: ItemSummary | undefined, checking: boolean): HTMLElement[] {
  if (stale.result.draft.kind !== 'search') return [];
  let nodes: Node[];
  try {
    nodes = resultNodes(stale.result, item);
  } catch (err) {
    console.warn('Could not draw the last check', err);
    nodes = [];
  }
  // Nothing on it answers: Enter and Ctrl+O wait for the new result. Its Search button is left out.
  actions = {};
  const cards = nodes.filter((n): n is HTMLElement => n instanceof HTMLElement && !n.matches('.button.search'));
  if (!cards.length) return [];
  for (const card of cards) {
    card.classList.add('stale');
    card.inert = true;
  }
  const when = new Date(stale.at).toLocaleString();
  const title =
    stale.of === 'item'
      ? `Your last check of this item (${when}), greyed out until the trade site answers.`
      : `Your last check of this unique (${when}). It was another copy, so its lines show that copy's rolls.`;
  const age = el('span', { class: 'stale-age' }, `Last check${stale.of === 'copy' ? ' (another copy)' : ''} · ${agoText(stale.at)}`);
  const note = checking
    ? el('div', { class: 'stale-note checking', title }, el('div', { class: 'spinner' }), el('span', {}, 'Checking prices...'), age)
    : el('div', { class: 'stale-note', title }, age);
  return [note, ...cards];
}

/** The spinner over a unique's last check (or alone when there is none to draw). */
function renderChecking(stale: StaleResult, item?: ItemSummary): void {
  const section = staleSection(stale, item, true);
  if (section.length) content.replaceChildren(...section);
  else renderLoading();
}

/* ---------- Hero: cheapest, median, spread ---------- */

/**
 * Bars for each listing price, cheapest first: trade listings by their worth
 * in exalted, bulk offers in the summary currency.
 */
function spreadChart(listings: Listing[], currencyId: string): SVGElement | null {
  const byWorth = listings.some((l) => l.exalted !== undefined);
  const bars = listings
    .filter((l) => (byWorth ? l.exalted !== undefined : l.currency === currencyId))
    .map((l) => ({ value: byWorth ? l.exalted! : l.amount, label: `${formatAmount(l.amount)} ${currency(l.currency)}` }))
    .sort((a, b) => a.value - b.value);
  const prices = bars.map((b) => b.value);
  if (prices.length < 2) return null;
  const width = 160;
  const height = 48;
  const gap = 3;
  const barWidth = (width - gap * (prices.length - 1)) / prices.length;
  const max = prices[prices.length - 1]!;
  const chart = svg('svg', { class: 'spread', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none' });
  chart.append(svg('line', { x1: 0, x2: width, y1: height - 0.5, y2: height - 0.5 }));
  prices.forEach((price, i) => {
    const h = Math.max(3, (price / max) * (height - 4));
    const bar = svg('rect', { x: i * (barWidth + gap), y: height - 1 - h, width: barWidth, height: h, rx: 1.5 });
    if (i === 0) bar.setAttribute('class', 'cheapest');
    const title = svg('title', {});
    title.textContent = bars[i]!.label;
    bar.append(title);
    chart.append(bar);
  });
  return chart;
}

/** The in-game Currency Exchange price (Alva's market), above the player listings. */
function renderMarket(m: MarketQuote | null, result?: PriceResult): HTMLElement {
  const label = el('div', { class: 'hero-label' }, 'Currency Exchange');
  if (!m) return el('div', { class: 'card market empty' }, label, el('div', { class: 'market-meta' }, 'No trades for this yet this league.'));
  const change =
    m.change !== undefined && Math.abs(m.change) >= 1
      ? el('div', { class: `market-change ${m.change > 0 ? 'up' : 'down'}` }, `${m.change > 0 ? '▲' : '▼'} ${Math.round(Math.abs(m.change))}% 7d`)
      : null;
  return el(
    'div',
    { class: 'card market' },
    el(
      'div',
      {},
      label,
      el('div', { class: 'market-price' }, priceEl(m)),
      m.alt ? el('div', { class: 'hero-alt' }, `≈ ${formatAmount(m.alt.amount)} ${currency(m.alt.currency)}`) : null,
      m.forOne
        ? el(
            'div',
            {
              class: 'for-one',
              title: `About ${formatAmount(m.forOne.count)} of these trade for 1 ${CURRENCY_NAMES[m.forOne.currency] ?? m.forOne.currency} at this price`,
            },
            `${formatAmount(m.forOne.count)} for 1 ${currency(m.forOne.currency)}`,
          )
        : null,
    ),
    el(
      'div',
      { class: 'market-meta' },
      change,
      m.volume ? el('div', {}, `${formatAmount(m.volume.amount)} ${currency(m.volume.currency)} traded`) : null,
      result?.rate && result.history !== undefined
        ? el('div', {}, `1 ${currency(result.rate.per)} = ${formatAmount(result.rate.amount)} ${currency(result.rate.currency)}`)
        : null,
      el('div', { class: 'market-source' }, `via ${m.source}, hourly`),
    ),
  );
}

/* ---------- Currency Exchange price history ---------- */

const CHART = { height: 150, left: 6, right: 54, top: 10, bottom: 22, volume: 26 };

/**
 * The chart is drawn at the card's width in CSS pixels, with a fixed height:
 * if its height followed its width, a scrollbar appearing would shorten it,
 * and the window could settle with a scrollbar it doesn't need.
 */
function chartWidth(): number {
  // The content's padding (14 a side), the card's (12) and its border (1).
  return Math.max(280, Math.round(content.clientWidth - 2 * (14 + 12 + 1)));
}
const RANGE_LABELS: Record<HistoryRange, string> = { '7d': '7 days', '24h': '24 hours' };

/**
 * The price chart shown instead of player listings for items on the Currency
 * Exchange: 7 days (one point a day) by default, 24 hours (one an hour) on
 * request. Hovering shows each point's price and volume.
 */
function renderHistory(draft: ExchangeDraft, first: PriceHistory | null, currencyId: string): HTMLElement {
  const loaded = new Map<HistoryRange, PriceHistory | null>([['7d', first]]);
  const body = el('div', { class: 'history-body' });
  const buttons = (['7d', '24h'] as HistoryRange[]).map((range) => {
    const b = el('button', { class: 'range', type: 'button', 'data-range': range }, RANGE_LABELS[range]);
    b.addEventListener('click', () => void show(range));
    return b;
  });
  let showing: HistoryRange = '7d';

  async function show(range: HistoryRange): Promise<void> {
    showing = range;
    for (const b of buttons) b.classList.toggle('active', b.dataset.range === range);
    if (!loaded.has(range)) {
      body.replaceChildren(el('div', { class: 'history-empty' }, 'Loading prices...'));
      const history = await api.history(draft, range, currencyId).catch(() => null);
      loaded.set(range, history);
      if (showing !== range) return;
    }
    body.replaceChildren(historyChart(loaded.get(range) ?? null, range));
  }
  void show('7d');

  return el(
    'div',
    { class: 'card history' },
    el('div', { class: 'history-head' }, el('div', { class: 'hero-label' }, 'Price history'), el('div', { class: 'range-toggle' }, ...buttons)),
    body,
  );
}

function historyChart(history: PriceHistory | null, range: HistoryRange): HTMLElement {
  const priced = history?.points.filter((p) => p.price !== null) ?? [];
  if (!history || priced.length === 0) {
    return el('div', { class: 'history-empty' }, range === '24h' ? 'No trades in the last 24 hours.' : 'No price history yet.');
  }
  const { height, left, right, top, bottom, volume } = CHART;
  const width = chartWidth();
  const points = history.points;
  const unit = currency(history.currency);
  const prices = priced.map((p) => p.price!);
  const dataLo = Math.min(...prices);
  const dataHi = Math.max(...prices);
  const pad = dataHi === dataLo ? Math.max(dataHi * 0.05, 1e-4) : (dataHi - dataLo) * 0.12;
  const lo = Math.max(0, dataLo - pad);
  const hi = dataHi + pad;
  const plotBottom = height - bottom;
  const x = (i: number) => left + (points.length === 1 ? (width - left - right) / 2 : (i / (points.length - 1)) * (width - left - right));
  const y = (price: number) => top + (1 - (price - lo) / (hi - lo)) * (plotBottom - top);
  const maxVolume = Math.max(...points.map((p) => p.volume), 0);

  const chart = svg('svg', { class: 'history-chart', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none' });
  // Grid: top and bottom of the price range, labelled on the right.
  for (const value of dataHi === dataLo ? [dataHi] : [dataHi, dataLo]) {
    chart.append(svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(value), y2: y(value) }));
    const label = svg('text', { class: 'axis', x: width - right + 6, y: y(value) + 4 });
    label.textContent = `${formatAmount(value)} ${unit}`;
    chart.append(label);
  }
  // Volume bars along the bottom.
  if (maxVolume > 0) {
    const barWidth = Math.min(12, Math.max(2, ((width - left - right) / Math.max(points.length, 1)) * 0.6));
    points.forEach((p, i) => {
      if (!p.volume) return;
      const h = Math.max(1, (p.volume / maxVolume) * volume);
      // Kept inside the plot, so the first and last bars don't run into the labels.
      const bx = Math.min(Math.max(x(i) - barWidth / 2, left), width - right - barWidth);
      chart.append(svg('rect', { class: 'volume', x: bx, y: plotBottom - h, width: barWidth, height: h, rx: 1 }));
    });
  }
  // The price line, broken where nothing traded, with the area under it.
  const runs: { i: number; price: number }[][] = [];
  let run: { i: number; price: number }[] = [];
  points.forEach((p, i) => {
    if (p.price === null) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push({ i, price: p.price });
  });
  if (run.length) runs.push(run);
  for (const r of runs) {
    const line = r.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
    if (r.length > 1) {
      chart.append(svg('path', { class: 'area', d: `${line} L${x(r[r.length - 1]!.i).toFixed(1)},${plotBottom} L${x(r[0]!.i).toFixed(1)},${plotBottom} Z` }));
      chart.append(svg('path', { class: 'price-line', d: line }));
    } else chart.append(svg('circle', { class: 'price-dot', cx: x(r[0]!.i), cy: y(r[0]!.price), r: 3 }));
  }
  // Time labels: first and last, plus the middle for hours.
  const labelAt = (i: number, anchor: string) => {
    const t = svg('text', { class: 'axis', x: x(i), y: height - 6, 'text-anchor': anchor });
    t.textContent = timeLabel(points[i]!.at, range);
    chart.append(t);
  };
  labelAt(0, points.length === 1 ? 'middle' : 'start');
  if (points.length > 2 && range === '24h') labelAt(Math.floor((points.length - 1) / 2), 'middle');
  if (points.length > 1) labelAt(points.length - 1, 'end');

  // Hover: a guide and a readout for the nearest point; the latest by default.
  const guide = svg('line', { class: 'guide', x1: 0, x2: 0, y1: top, y2: plotBottom });
  const marker = svg('circle', { class: 'marker', r: 3.5, cx: -10, cy: -10 });
  chart.append(guide, marker);
  const readout = el('div', { class: 'history-readout' });
  const select = (i: number) => {
    const p = points[i]!;
    guide.setAttribute('x1', String(x(i)));
    guide.setAttribute('x2', String(x(i)));
    if (p.price !== null) {
      marker.setAttribute('cx', String(x(i)));
      marker.setAttribute('cy', String(y(p.price)));
    } else marker.setAttribute('cx', '-10');
    const price = p.price === null ? 'no trades' : `${formatAmount(p.price)} ${unit}`;
    const traded = p.volume ? ` · ${formatAmount(p.volume)} ${currency(history.volumeCurrency)} traded` : '';
    readout.replaceChildren(el('span', { class: 'when' }, timeLabel(p.at, range, true)), ` ${price}${traded}`);
  };
  const latest = points.length - 1 - [...points].reverse().findIndex((p) => p.price !== null);
  chart.addEventListener('mousemove', (e) => {
    const box = chart.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * width;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - vx) < Math.abs(x(best) - vx)) best = i;
    select(best);
  });
  chart.addEventListener('mouseleave', () => select(latest));
  select(latest);

  const note =
    range === '7d' && points.length < 7
      ? `Only ${points.length} day${points.length === 1 ? '' : 's'} of trading so far this league.`
      : '';
  return el(
    'div',
    {},
    chart,
    readout,
    el('div', { class: 'history-foot' }, note, el('span', { class: 'market-source' }, `via ${history.source}`)),
  );
}

function timeLabel(iso: string, range: HistoryRange, long = false): string {
  const d = new Date(iso);
  if (range === '7d') return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const hour = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return long ? `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${hour}` : hour;
}


/** Cheapest and median for bulk items priced off player listings. */
function renderHero(result: PriceResult): HTMLElement {
  const s = result.summary;
  // Trade listings show each number in its own currency (ex, div or alch).
  const price = (which: 'min' | 'median', cls: string) => {
    if (!s) return el('div', { class: cls }, '–');
    const p = s.shown?.[which] ?? { amount: s[which], currency: s.currency };
    return el('div', { class: cls }, priceEl(p));
  };
  // The same price in the other currency (divine <-> exalted), for bulk items.
  const alt = (n?: number) => (s?.alt && n !== undefined ? el('div', { class: 'hero-alt' }, `≈ ${formatAmount(n)} ${currency(s.alt.currency)}`) : null);
  return el(
    'div',
    // Smaller under a Currency Exchange price, which is the main one then.
    { class: result.market === undefined ? 'card hero' : 'card hero compact' },
    el(
      'div',
      {},
      el('div', { class: 'hero-label' }, result.market === undefined ? 'Cheapest' : 'Cheapest listing'),
      price('min', 'hero-price'),
      alt(s?.alt?.min),
    ),
    el(
      'div',
      { class: 'hero-secondary' },
      el('div', { class: 'hero-label' }, 'Median'),
      price('median', 'hero-median'),
      alt(s?.alt?.median),
      el('div', { class: 'hero-listed' }, `${result.total} listed`),
    ),
    (s && spreadChart(result.listings, s.currency)) || el('div', {}),
  );
}

/* ---------- Number fields ---------- */

function field(label: string, value: number | undefined, onChange: (v?: number) => void): HTMLElement {
  const input = el('input', { type: 'number', step: 'any', placeholder: label.toLowerCase(), 'aria-label': label });
  if (value !== undefined) input.value = String(value);
  input.addEventListener('input', () => {
    const v = input.value.trim() === '' ? undefined : Number(input.value);
    onChange(v !== undefined && Number.isFinite(v) ? v : undefined);
  });
  return el('label', { class: 'field', title: label }, input);
}


/* ---------- Item tooltip: each line is a filter ---------- */

interface LineOptions {
  /** What the line says. */
  text: (Node | string)[];
  /** Colour of the text: mod (magic blue), prop (grey label, white value), total, flag... */
  tone: string;
  on?: boolean;
  /** Clicking the line switches its filter on or off. Absent: a plain line. */
  onToggle?: (on: boolean) => void;
  /** The tier (P1, S3...) or roll (90%) in the left gutter. */
  gutter?: { text: string; cls: string; title?: string };
  /** Min and max, in the column beside the card; greyed out and disabled while the filter is off. minOnly: no Max. */
  range?: { min?: number; max?: number; minOnly?: boolean; set: (r: Range) => void };
  /** Hover text for the line. */
  title?: string;
  /** Small tags after the text (crafted, q20...). */
  tags?: (HTMLElement | null)[];
}

/**
 * One tooltip line. Selectable lines are highlighted while their filter is
 * on, like the game's own search highlight, and their Min and Max can be
 * edited only then. Each switch sends a bubbling "change" so the match count
 * can follow.
 */
/** Each switchable line's own way to show it on or off, for lines switched together (see affixBlock). */
const showLine = new WeakMap<HTMLElement, (on: boolean) => void>();

function ttLine(o: LineOptions): HTMLElement {
  const row = el('div', { class: `tt-line tone-${o.tone}` });
  const gutter = el('span', { class: `tt-gutter ${o.gutter?.cls ?? ''}` }, o.gutter?.text ?? '');
  if (o.gutter?.title) gutter.title = o.gutter.title;
  const text = el('div', { class: 'tt-text' }, el('span', { class: 'tt-chip' }, ...o.text, ...(o.tags ?? [])));
  if (o.title) text.title = o.title;
  const right = el('div', { class: 'tt-range' });
  if (o.range) {
    const current: Range = { min: o.range.min, max: o.range.max };
    const set = o.range.set;
    right.append(
      field('Min', o.range.min, (v) => set({ ...current, min: (current.min = v) })),
      o.range.minOnly ? el('span') : field('Max', o.range.max, (v) => set({ ...current, max: (current.max = v) })),
    );
  }
  row.append(gutter, text, right);
  if (o.onToggle) {
    const onToggle = o.onToggle;
    row.classList.add('selectable');
    row.setAttribute('role', 'checkbox');
    const show = (on: boolean) => {
      row.classList.toggle('on', on);
      row.setAttribute('aria-checked', String(on));
      for (const input of right.querySelectorAll('input')) input.disabled = !on;
    };
    show(!!o.on);
    showLine.set(row, show);
    row.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('.tt-range')) return;
      const on = !row.classList.contains('on');
      show(on);
      onToggle(on);
      row.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  return row;
}

/** "Item Level: 79" with the label in the tooltip's grey and the value in white. */
function kv(label: string, value: string, valueClass = ''): HTMLElement[] {
  return [el('span', { class: 'tt-label' }, `${label}: `), el('span', { class: `tt-value ${valueClass}` }, value)];
}

function tag(text: string, title?: string): HTMLElement {
  return el('span', title ? { class: 'tt-tag', title } : { class: 'tt-tag' }, text);
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Gutter colour strength: bright for a valuable top tier, normal for other good rolls, dim otherwise. */
function tierClass(stat: StatFilterDraft): string {
  if (stat.verdict !== 'valuable') return 'tier-low';
  return stat.tier === 1 ? 'tier-top' : 'tier-good';
}

/** P1 / S3 for prefixes and suffixes, T2 for other tiered mods, 90% for a unique's roll. */
function statGutter(stat: StatFilterDraft): LineOptions['gutter'] {
  if (stat.roll) {
    const { percent, range } = stat.roll;
    return { text: `${percent}%`, cls: 'g-roll', title: `Rolls ${range}: yours is ${percent}% of the way up` };
  }
  if (stat.tier === undefined) return undefined;
  const letter = stat.affix === 'prefix' ? 'P' : stat.affix === 'suffix' ? 'S' : 'T';
  const of = stat.tierCount ? ` of ${stat.tierCount}` : '';
  const what = stat.affix ? `${capitalise(stat.affix)} tier` : 'Tier';
  return { text: `${letter}${stat.tier}`, cls: `g-${letter.toLowerCase()} ${tierClass(stat)}`, title: `${what} ${stat.tier}${of} on this base (1 is best)` };
}

/**
 * A mod line as it reads on the item. Pseudo totals add the item's own total.
 * A line of a multi-line affix leaves its tier and its switch to the affix
 * (see affixBlock): `affixToggle` switches every line of it.
 */
function statLine(stat: StatFilterDraft, affixToggle?: (on: boolean) => void): HTMLElement {
  const pseudo = stat.source === 'pseudo';
  const text: (Node | string)[] = pseudo && stat.itemValue !== undefined ? kv(stat.label, formatAmount(stat.itemValue)) : [stat.label];
  // Fractured and desecrated mods are searched like any other prefix or
  // suffix (matchMod in search-provider.ts), so they look like one too.
  const source = stat.source === 'fractured' || stat.source === 'desecrated' ? 'explicit' : stat.source;
  // Implicits and runes have their own section; other sources (crafted,
  // sanctified...) sit among the prefixes and suffixes, so say so.
  const tags: (HTMLElement | null)[] = ['explicit', 'pseudo', 'implicit', 'rune', 'enchant'].includes(source) ? [] : [tag(source)];
  if (stat.raised) {
    const { percent, rolled } = stat.raised;
    tags.push(tag(`${percent}% increased`, `Rolled "${rolled}". The item's quality raises it by ${percent}%, and listings show it raised.`));
  }
  // A weighable line gets a badge for what its value does to the price, once weighed.
  tags.push(weightSlot({ kind: 'stat', id: stat.id, label: stat.label }));
  return ttLine({
    text,
    tone: pseudo ? 'total' : source,
    on: stat.enabled,
    onToggle: affixToggle ?? ((on) => (stat.enabled = on)),
    gutter: affixToggle ? undefined : statGutter(stat),
    title: stat.why,
    tags,
    range: {
      min: stat.min,
      max: stat.max,
      set: (r) => {
        stat.min = r.min;
        stat.max = r.max;
      },
    },
  });
}

/**
 * The mod lines, each mod with two or more lines drawn as one affix: a
 * hybrid ("Conqueror's": physical damage and accuracy) or a desecrated mod
 * with two stats takes one prefix or suffix slot and has one tier. Its lines
 * are still a filter each (the trade site has no filter for a whole mod),
 * but they switch on and off together, so the affix is searched whole.
 */
function modLines(stats: StatFilterDraft[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let i = 0; i < stats.length; ) {
    const group = stats[i]!.affixGroup;
    let end = i + 1;
    while (group !== undefined && end < stats.length && stats[end]!.affixGroup === group) end++;
    const run = stats.slice(i, end);
    out.push(run.length > 1 ? affixBlock(run) : statLine(run[0]!));
    i = end;
  }
  return out;
}

/**
 * One affix's lines under one tier, with a bracket joining them in the
 * gutter. Clicking any of its lines, or its tier, switches all of them;
 * each line keeps its own Min and Max.
 */
function affixBlock(stats: StatFilterDraft[]): HTMLElement {
  const first = stats[0]!;
  const side = first.affix ?? 'mod';
  // Created before the switch can be used, so the closure sees every line.
  const rows: HTMLElement[] = [];
  const toggle = (on: boolean) => {
    stats.forEach((stat, i) => {
      stat.enabled = on;
      const row = rows[i];
      if (row) showLine.get(row)?.(on);
    });
  };
  rows.push(...stats.map((s) => statLine(s, toggle)));
  const block = el('div', { class: `tt-affix a-${side}` }, ...rows);
  // The lines can be judged apart (the accuracy half of a hybrid is filler):
  // the tier shows as strong as its best line.
  const gutter = statGutter(stats.find((s) => s.verdict === 'valuable') ?? first);
  const name = first.affixName ? `"${first.affixName}"` : 'This mod';
  const note = `${name} is one ${side} with ${stats.length} lines, switched on and off together.`;
  const label = el('span', { class: `tt-gutter tt-affix-tier ${gutter?.cls ?? ''}` }, gutter?.text ?? '');
  label.title = gutter?.title ? `${gutter.title}. ${note}` : note;
  label.addEventListener('click', () => rows[0]?.click());
  block.prepend(label);
  return block;
}

/** "P 3/3  S 3/3": the item's prefixes and suffixes, a mod with two lines counted once. */
function affixCountsEl(c: AffixCounts): HTMLElement {
  const of = (n: number) => (c.max === undefined ? String(n) : `${n}/${c.max}`);
  const max = c.max === undefined ? '' : ` of ${c.max} each`;
  const title =
    `${c.prefixes} prefix${c.prefixes === 1 ? '' : 'es'} and ${c.suffixes} suffix${c.suffixes === 1 ? '' : 'es'}${max}. ` +
    'A mod with two lines (a hybrid, or a desecrated mod) is one affix.';
  return el(
    'span',
    { class: 'tt-affix-count', title },
    el('span', { class: 'a-prefix' }, `P ${of(c.prefixes)}`),
    el('span', { class: 'a-suffix' }, `S ${of(c.suffixes)}`),
  );
}

/** An "any of these" group as one line; Min is how many of its stats a listing needs. */
function groupLine(group: StatGroupDraft): HTMLElement {
  return ttLine({
    text: group.itemValue !== undefined ? kv(group.label, formatAmount(group.itemValue)) : [group.label],
    tone: 'total',
    on: group.enabled,
    onToggle: (on) => (group.enabled = on),
    title: group.why,
    range: { min: group.count, minOnly: true, set: (r) => (group.count = Math.max(1, Math.floor(r.min ?? 1))) },
  });
}

/** Units the game prints after a property's value. */
const PROPERTY_UNITS: Record<string, string> = {
  crit: '%',
  block: '%',
  map_iir: '%',
  map_packsize: '%',
  map_rare_monsters: '%',
  map_magic_monsters: '%',
  map_bonus: '%',
};

/** "+26%" as a waystone shows its pack size; "1.65" or "12%" for the rest. */
function propertyValue(prop: PropertyFilterDraft): string {
  const unit = PROPERTY_UNITS[prop.id] ?? '';
  const value = `${formatAmount(prop.itemValue)}${unit}`;
  return prop.group === 'map' && unit && prop.itemValue > 0 ? `+${value}` : value;
}

/** Armour, evasion, energy shield, DPS, a waystone's pack size...: the item's own total. */
function propertyLine(prop: PropertyFilterDraft): HTMLElement {
  const tags: (HTMLElement | null)[] = prop.atQuality !== undefined ? [tag(`q${prop.atQuality}`, `Your value at ${prop.atQuality}% quality, as the trade site compares it`)] : [];
  tags.push(weightSlot({ kind: 'property', id: prop.id, label: prop.label }));
  return ttLine({
    // A waystone's totals read blue, as the game shows them (raised by its mods).
    text: kv(prop.label, propertyValue(prop), prop.group === 'map' ? 'v-aug' : ''),
    tone: 'prop',
    on: prop.enabled,
    onToggle: (on) => (prop.enabled = on),
    tags,
    range: {
      min: prop.min,
      max: prop.max,
      set: (r) => {
        prop.min = r.min;
        prop.max = r.max;
      },
    },
  });
}

/**
 * Item Rarity, as the game shows it. On a normal, magic or rare item it is
 * also a filter: on searches only items of its rarity, off any rarity but
 * unique. Normal and magic items start with it on, rares with it off
 * (startingRarity). A unique's line is plain: its name (or base) pins it.
 */
function rarityLine(draft: SearchDraft, item?: ItemSummary): HTMLElement | null {
  const shown = item?.rarity ?? draft.itemRarity;
  if (!shown || ['Unknown', 'Currency', 'Gem'].includes(shown)) return null;
  // A waystone has an Item Rarity line of its own (+27%), so its rarity is just "Rarity".
  const text = kv(isWaystoneDraft(draft) ? 'Rarity' : 'Item Rarity', shown, `rarity-${shown}`);
  const own = ownRarity(draft);
  if (!own) return ttLine({ text, tone: 'prop' });
  return ttLine({
    text,
    tone: 'prop',
    on: draft.rarity === own,
    onToggle: (on) => (draft.rarity = on ? own : 'nonunique'),
    title: `On: only ${shown.toLowerCase()} items. Off: any rarity but unique.`,
  });
}

/**
 * Base Type, on normal, magic and rare gear: on searches the item's own base,
 * as always; off searches every base of its kind (the trade site's category),
 * for when another base with the same stats sells as well. The value says
 * which: "Wyrmscale Coat" or "Any Body Armour".
 */
function baseTypeLine(draft: SearchDraft): HTMLElement | null {
  const base = draft.base;
  const type = draft.type;
  if (!base || !type) return null;
  const value = (on: boolean) => (on ? type : `Any ${base.categoryLabel}`);
  const text = kv('Base Type', value(base.enabled));
  const shown = text[1]!;
  return ttLine({
    text,
    tone: 'prop',
    on: base.enabled,
    onToggle: (on) => {
      base.enabled = on;
      shown.textContent = value(on);
    },
    title: `On: only ${type}. Off: any ${base.categoryLabel.toLowerCase()} base, so the same stats on another base count too.`,
  });
}

/** Item level, gem level, waystone tier, quality: a line that is also a filter. */
function miscLine(label: string, t: Toggle<Range> | undefined, yours?: number, suffix = '', title?: string): HTMLElement | null {
  if (!t) return null;
  const value = yours ?? t.value.min;
  return ttLine({
    text: kv(label, value === undefined ? '–' : `${formatAmount(value)}${suffix}`),
    tone: 'prop',
    on: t.enabled,
    onToggle: (on) => (t.enabled = on),
    title,
    range: { min: t.value.min, max: t.value.max, set: (r) => (t.value = r) },
  });
}

/**
 * Corrupted, mirrored or sanctified, or none of them, as one line with one
 * switch for every filter it stands for (see addLockedStates in
 * search-provider.ts). Null when the search has none of them.
 */
function lockedStateLine(misc: SearchDraft['misc']): HTMLElement | null {
  const { corrupted, twiceCorrupted, mirrored, sanctified } = misc;
  const toggles = [corrupted, twiceCorrupted, mirrored, sanctified].filter((t): t is Toggle<boolean> => t !== undefined);
  if (!toggles.length) return null;
  const onToggle = (on: boolean) => toggles.forEach((t) => (t.enabled = on));
  const line = (text: string, locked: boolean, title?: string) =>
    ttLine({ text: [text], tone: locked ? 'corrupted' : 'flag', on: toggles.every((t) => t.enabled), onToggle, title });
  if (sanctified?.value) return line('Sanctified', true, 'Only sanctified copies, which can no longer be changed.');
  if (mirrored?.value) return line('Mirrored', true, 'Only mirrored copies, which can no longer be changed.');
  if (corrupted?.value) {
    if (twiceCorrupted?.value) return line('Twice Corrupted', true, 'Only copies corrupted twice.');
    return line('Corrupted', true, twiceCorrupted ? 'Only corrupted copies, leaving out those corrupted twice.' : undefined);
  }
  if (mirrored || sanctified) {
    return line('Not corrupted, mirrored or sanctified', false, 'Leaves out copies that can no longer be changed, as yours still can.');
  }
  return line('Not corrupted', false);
}

/**
 * Mod sections, top to bottom. Each stat goes in the first that takes it;
 * the explicit section catches what isn't a known prefix or suffix (unique
 * mods, granted skills); pseudo totals come last.
 */
const STAT_SECTIONS: { key: string; takes: (s: StatFilterDraft) => boolean }[] = [
  { key: 'inherent', takes: (s) => s.source === 'implicit' || s.source === 'enchant' || s.source === 'rune' },
  { key: 'prefix', takes: (s) => s.affix === 'prefix' },
  { key: 'suffix', takes: (s) => s.affix === 'suffix' },
  { key: 'other', takes: (s) => s.source !== 'pseudo' },
  { key: 'total', takes: () => true },
];

/** Property filters that read as weapon damage; the rest are defences. */
const WEAPON_PROPERTIES = new Set(['dps', 'pdps', 'edps', 'aps', 'crit']);

/**
 * Whether the pseudo totals that are off are shown. Each new item starts with
 * them folded; a search from the overlay keeps what the player chose.
 */
let showHiddenTotals = false;
/** The overlay asked for a search (or its retry), so the loading state that follows is the same item, not a new one. */
let searchAsked = false;

/**
 * The item as the game's tooltip shows it, each line a filter: click a line
 * to search on it. Pseudo totals that are off fold away under "Show N more
 * totals", as they repeat the mod lines above them, and read fainter when shown.
 */
function renderTooltip(draft: SearchDraft, item?: ItemSummary): HTMLElement {
  const misc = draft.misc;
  weighing.draft = draft;
  weighing.lines = new Set(weighableLines(draft).map(weighLineKey));
  weighing.slots = new Map();
  weighing.row = undefined;
  const sections: HTMLElement[][] = [];
  const add = (lines: (HTMLElement | null)[]) => {
    const kept = lines.filter((l): l is HTMLElement => l !== null);
    if (kept.length) sections.push(kept);
  };

  // Rarity, item level and the like.
  const rarity = rarityLine(draft, item);
  const ilvl =
    miscLine('Item Level', misc.itemLevel, item?.itemLevel) ??
    (item?.itemLevel !== undefined ? ttLine({ text: kv('Item Level', String(item.itemLevel)), tone: 'prop' }) : null);
  const quality =
    miscLine('Quality', misc.quality, item?.quality, '%') ??
    (item?.quality ? ttLine({ text: kv('Quality', `+${item.quality}%`, 'v-aug'), tone: 'prop' }) : null);
  // A waystone's tier sets its monster level (tier 15 is level 79).
  const tier = item?.waystoneTier ?? misc.waystoneTier?.value.min;
  const tierTitle =
    tier !== undefined && isWaystoneDraft(draft)
      ? `Monster level ${64 + tier}. Searches tier ${tier} only: clear Max to take in higher tiers too.`
      : undefined;
  add([
    rarity,
    baseTypeLine(draft),
    ilvl,
    miscLine('Gem Level', misc.gemLevel),
    miscLine('Waystone Tier', misc.waystoneTier, item?.waystoneTier, '', tierTitle),
    miscLine(
      'Modifiers',
      misc.modifiers,
      misc.modifiers?.itemValue,
      '',
      'How many mods it has, a mod with two lines counted once. Off: any number.',
    ),
    quality,
    miscLine(
      'Sockets',
      misc.sockets,
      undefined,
      '',
      'Rune sockets, filled or empty. Searches this many and up. Off: any number.',
    ),
    miscLine('Gem Sockets', misc.gemSockets, undefined, '', 'Support sockets. Off: any number.'),
    miscLine(
      'Unidentified Tier',
      misc.unidentifiedTier,
      undefined,
      '',
      'The higher the tier, the fewer low mod tiers it can roll. Searches this tier and up.',
    ),
    miscLine(
      'Area Level',
      misc.areaLevel,
      misc.areaLevel?.value.max,
      '',
      'Sets how many ascendancy points the trial awards. Searches the levels that award as many, up to yours.',
    ),
    item?.stack ? ttLine({ text: kv('Stack Size', String(item.stack)), tone: 'prop' }) : null,
  ]);

  // An unidentified unique: which of the uniques on its base it is, by art.
  const picker = uniquePicker(draft);
  if (picker) sections.push([picker]);

  // Weapon damage, then defences: the item's own totals before its mod lines.
  const properties = draft.properties ?? [];
  add(properties.filter((p) => WEAPON_PROPERTIES.has(p.id)).map(propertyLine));
  add(properties.filter((p) => !WEAPON_PROPERTIES.has(p.id)).map(propertyLine));

  const grouped = new Map(STAT_SECTIONS.map((s) => [s.key, [] as StatFilterDraft[]]));
  for (const stat of draft.stats) grouped.get(STAT_SECTIONS.find((s) => s.takes(stat))!.key)!.push(stat);
  add(grouped.get('inherent')!.map((s) => statLine(s)));
  add([
    ...modLines([...grouped.get('prefix')!, ...grouped.get('suffix')!, ...grouped.get('other')!]),
    // Lines the trade site has no filter for: shown, never searched.
    ...(draft.unsearchable ?? []).map((text) =>
      ttLine({ text: [text], tone: 'unsearchable', title: "The trade site has no filter for this line, so the search can't use it." }),
    ),
  ]);

  // Pseudo totals and "any element" groups: the ones that are on stay in view.
  const totals = [...(draft.groups ?? []).map(groupLine), ...grouped.get('total')!.map((s) => statLine(s))];
  if (totals.length) {
    const box = el('div', { class: `tt-totals${showHiddenTotals ? ' open' : ''}` }, ...totals);
    const lines: HTMLElement[] = [box];
    // Folded away: off, and not just switched off (a total switched off while
    // they're folded stays in view, "kept", so it can be switched back on).
    const hidden = () => totals.filter((t) => !t.classList.contains('on') && !t.classList.contains('kept')).length;
    const more = hidden() ? el('button', { class: 'tt-more', type: 'button' }) : null;
    const sync = () => {
      box.classList.toggle('open', showHiddenTotals);
      if (!more) return;
      const n = hidden();
      more.classList.toggle('open', showHiddenTotals);
      more.hidden = !showHiddenTotals && n === 0;
      more.replaceChildren(el('span', { class: 'chev' }), showHiddenTotals ? 'Hide unused totals' : `Show ${n} more total${n === 1 ? '' : 's'}`);
    };
    box.addEventListener('change', (e) => {
      const row = e.target;
      if (!(row instanceof HTMLElement) || !row.classList.contains('tt-line')) return;
      if (!showHiddenTotals && !row.classList.contains('on')) row.classList.add('kept');
      sync();
    });
    if (more) {
      more.addEventListener('click', () => {
        showHiddenTotals = !showHiddenTotals;
        if (!showHiddenTotals) for (const t of totals) t.classList.remove('kept');
        sync();
      });
      lines.push(more);
    }
    sync();
    sections.push(lines);
  }

  add([lockedStateLine(misc)]);

  const body = el('div', { class: 'tt-body' });
  // "Tiering" heads the gutter when any line has a tier or roll; the
  // prefix and suffix counts sit across from it.
  const tiered = sections.some((s) => s.some((l) => l.querySelector('.tt-gutter')?.textContent));
  const counts = draft.affixCounts;
  if (tiered || counts) {
    body.append(el('div', { class: 'tt-colhead' }, el('span', {}, tiered ? 'Tiering' : ''), counts ? affixCountsEl(counts) : null));
  }
  sections.forEach((lines, i) => body.append(...(i ? [el('div', { class: 'tt-sep' })] : []), ...lines));
  if (!sections.length) body.append(el('div', { class: 'notice' }, 'No filters for this item type.'));

  const profiles = profileRow(draft);
  const weigh = weighRow(draft);
  // "sided": Min and Max sit in a column beside the card, so the lines stay centred on it.
  const card = el('div', { class: 'card tooltip sided' }, body, profiles, weigh);
  paintWeights();
  return card;
}

/* ---------- Weighing a unique's rolls ---------- */

/**
 * The Weigh stats button and what it found (see core/pricing/stat-weights.ts):
 * any copy's price, then each rolled line alone at the item's roll or
 * better. Badges on the lines say how many times any copy's price their
 * copies ask; "Search with these" switches on just the lines that raise it.
 * Reports land after every search (onWeights) and are painted in place.
 */
const weighing: {
  /** The draft the tooltip shows (the overlay's working copy). */
  draft?: SearchDraft;
  /** Lines that can be weighed, by lineKey. */
  lines: Set<string>;
  /** Each weighable line's badge, by lineKey. */
  slots: Map<string, HTMLElement>;
  /** The row under the tooltip with the button and the result. */
  row?: HTMLElement;
  /** The last report, for whichever item it names. */
  report?: WeighReport;
} = { lines: new Set(), slots: new Map() };

/** The badge after a weighable line (an empty, hidden one until it is weighed), or null for other lines. */
function weightSlot(line: { kind: 'stat' | 'property'; id: string; label: string }): HTMLElement | null {
  const key = weighLineKey(line);
  if (!weighing.lines.has(key)) return null;
  const slot = el('span', { class: 'tt-weight' });
  weighing.slots.set(key, slot);
  return slot;
}

/** The report for the item shown, if there is one. */
function shownWeights(): WeighReport | undefined {
  const { draft, report } = weighing;
  return draft && report && report.key === weighKey(draft) ? report : undefined;
}

function scaleIcon(): SVGElement {
  const icon = svg('svg', { viewBox: '0 0 16 16', width: 14, height: 14, class: 'scale-icon' });
  icon.append(
    svg('path', { d: 'M8 2v11M4.5 13.5h7M3 4.5h10', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3, 'stroke-linecap': 'round' }),
    svg('path', { d: 'M3 4.5 1 9h4zM13 4.5 11 9h4z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.1, 'stroke-linejoin': 'round' }),
  );
  return icon;
}

function weighRow(draft: SearchDraft): HTMLElement | null {
  if (!weighing.lines.size) return null;
  weighing.row = el('div', { class: 'weigh-row' });
  return weighing.row;
}

/** "45 ex". */
const priceText = (p: { amount: number; currency: string }) => `${formatAmount(p.amount)} ${currency(p.currency)}`;

/** "×2.4", "×14". */
const liftText = (lift: number) => `×${lift >= 10 ? Math.round(lift) : (Math.round(lift * 10) / 10).toFixed(1)}`;

/** What a line's search found, in words, for its badge's hover text. */
function weightTitle(w: StatWeight, base: WeighReport['base']): string {
  const filter = w.min !== undefined ? `min ${formatAmount(w.min)}` : w.max !== undefined ? `max ${formatAmount(w.max)}` : '';
  const any = weighing.draft ? anyCopyLabel(weighing.draft) : 'Any copy';
  const copies = `${any} with this at yours or better${filter ? ` (${filter})` : ''}`;
  if (w.verdict === 'unlisted') return `${copies}: none listed. Yours may be a roll few have, so the trade site can't price it.`;
  const asks = w.price ? `, ${w.thin ? 'cheapest' : 'expected'} ${priceText(w.price)}` : '';
  const plain = base ? ` ${any}: ${base.count} listed${base.price ? `, ${priceText(base.price)}` : ''}.` : '';
  const thin = w.thin ? ' Fewer than 3 listed, so this is the cheapest ask alone.' : '';
  if (w.lift === undefined) return `${copies}: ${w.count ?? 0} listed${asks}.${plain}${thin}`;
  const says =
    w.verdict === 'drives' ? 'This line drives the price.' : w.verdict === 'some' ? 'This line adds a little.' : 'This line barely moves the price.';
  return `${copies}: ${w.count} listed${asks}.${plain} ${liftText(w.lift)} that price. ${says}${thin}`;
}

/** Draws the badges and the weigh row from the last report (or the button alone when there is none). */
function paintWeights(): void {
  const report = shownWeights();
  for (const [key, slot] of weighing.slots) {
    const w = report?.stats.find((s) => weighLineKey(s) === key);
    const same = report?.same.some((s) => weighLineKey(s) === key);
    slot.className = 'tt-weight';
    slot.textContent = '';
    slot.removeAttribute('title');
    if (same) {
      slot.classList.add('w-none', 'on');
      slot.textContent = '×1';
      slot.title = 'Every copy listed has this same roll, so it doesn\'t change the price.';
    } else if (w?.state === 'running') {
      slot.classList.add('w-running', 'on');
      slot.textContent = '…';
      slot.title = 'Searching copies with this roll or better';
    } else if (w?.state === 'failed') {
      slot.classList.add('w-failed', 'on');
      slot.textContent = '?';
      slot.title = 'Not weighed: the trade site stopped answering.';
    } else if (w?.state === 'done') {
      slot.classList.add(`w-${w.verdict ?? 'none'}`, 'on');
      if (w.thin) slot.classList.add('w-thin');
      slot.textContent = w.verdict === 'unlisted' ? 'none listed' : w.lift !== undefined ? liftText(w.lift) : '–';
      slot.title = weightTitle(w, report?.base);
    }
  }
  paintWeighRow(report);
}

function paintWeighRow(report: WeighReport | undefined): void {
  const row = weighing.row;
  const draft = weighing.draft;
  if (!row || !draft) return;
  const lines = weighing.lines.size;
  const begin = () => {
    // Shown at once; main's first report follows.
    weighing.report = {
      key: weighKey(draft),
      baseState: 'running',
      stats: weighableLines(draft).map((l) => ({ kind: l.kind, id: l.id, label: l.label, state: 'waiting' })),
      same: [],
      done: false,
    };
    api.weigh(draft);
    paintWeights();
  };
  const label = anyCopyLabel(draft);
  const anyCopy = (r: WeighReport) =>
    r.base
      ? el('span', { class: 'weigh-base', title: `${label} of this ${draft.rarity === 'unique' ? 'unique' : 'base'}, no stat filters: the expected sale price` },
          `${label}: `, r.base.price ? priceEl(r.base.price, 'price') : '?', el('span', { class: 'weigh-count' }, ` · ${r.base.count} listed`))
      : null;

  if (!report) {
    const title = `Prices ${label.toLowerCase()} with no stat filters, then each of your ${lines} line${lines === 1 ? '' : 's'} alone at your value or better: one trade search each.`;
    const b = el('button', { type: 'button', class: 'button weigh', title }, scaleIcon(), 'Weigh stats');
    b.addEventListener('click', begin);
    row.replaceChildren(b, el('span', { class: 'weigh-note' }, 'Which of your stats raise the price?'));
    return;
  }
  if (!report.done) {
    const total = report.stats.length + report.same.length;
    const finished = report.stats.filter((s) => s.state === 'done').length + report.same.length;
    const step = report.baseState === 'running' ? `Pricing ${label.toLowerCase()}…` : `Weighing ${Math.min(finished + 1, total)} of ${total}…`;
    row.replaceChildren(el('button', { type: 'button', class: 'button weigh', disabled: '' }, scaleIcon(), step), anyCopy(report) ?? '');
    return;
  }
  const again = el('button', { type: 'button', class: 'icon-button weigh-again', title: 'Weigh again', 'aria-label': 'Weigh again' }, refreshIcon());
  again.addEventListener('click', begin);
  if (report.error && !report.base) {
    row.replaceChildren(el('span', { class: 'weigh-note warn' }, report.error), again);
    return;
  }
  const matter = linesThatMatter(report);
  const use = el(
    'button',
    {
      type: 'button',
      class: 'button weigh use',
      title: matter.length
        ? 'Searches with just the lines that raise the price switched on (×1.15 and up)'
        : `None of your stats raise the price much: searches ${label.toLowerCase()}`,
    },
    matter.length ? `Search with ${matter.length === 1 ? 'the 1' : `the ${matter.length}`} that matter` : `Search ${label.toLowerCase()}`,
  );
  use.addEventListener('click', () => {
    const keep = new Set(matter.map(weighLineKey));
    for (const s of draft.stats) s.enabled = keep.has(weighLineKey(s));
    for (const g of draft.groups ?? []) g.enabled = false;
    for (const p of draft.properties ?? []) p.enabled = keep.has(weighLineKey({ kind: 'property', id: p.id, label: p.label }));
    draft.statCountTyped = false;
    draft.statCount = defaultStatCount(draft.stats, draft.allowMissing ?? 0, draft.groups);
    actions.search?.();
  });
  const note = report.error ? el('span', { class: 'weigh-note warn' }, report.error) : null;
  row.replaceChildren(anyCopy(report) ?? el('span'), note ?? el('span'), use, again);
}

/* ---------- Unidentified unique: which one is it? ---------- */

/** Unique art that arrived after its result was drawn, by unique name (see onUniqueArt). */
const uniqueArt: Record<string, string> = {};

/** A picker tile's art, or the unique's initials until (or unless) its art arrives. */
function uniqueTileArt(name: string, icon?: string): HTMLElement {
  if (!icon) return uniqueInitials(name);
  const img = el('img', { src: icon, alt: '', draggable: 'false' });
  img.addEventListener('error', () => img.replaceWith(uniqueInitials(name)));
  return img;
}

function uniqueInitials(name: string): HTMLElement {
  const initials = name
    .split(/\s+/)
    .filter((w) => /^[A-Z]/.test(w))
    .map((w) => w[0])
    .join('')
    .slice(0, 3);
  return el('span', { class: 'unique-initials' }, initials || name.slice(0, 2));
}

/**
 * An unidentified unique wears its own art in the game, so the uniques its
 * base could be are shown by their art: click the one that matches to price
 * just that one. Hovering a tile names it in the line under the tiles. Any
 * searches every unique on the base, as before there was a choice.
 */
function uniquePicker(draft: SearchDraft): HTMLElement | null {
  const uniques = draft.uniques;
  if (!uniques?.length) return null;
  const caption = el('div', { class: 'unique-caption' });
  const showPicked = () => {
    caption.classList.toggle('named', !!draft.name);
    caption.textContent = draft.name ?? `Any of ${uniques.length} uniques. Pick the art that matches yours.`;
  };
  const showHovered = (text: string, named: boolean) => {
    caption.classList.toggle('named', named);
    caption.textContent = text;
  };
  const tiles = el('div', { class: 'unique-tiles', role: 'radiogroup', 'aria-label': 'Which unique is it?' });
  const pick = (name: string | undefined) => {
    if (draft.name === name) return;
    draft.name = name;
    for (const t of tiles.querySelectorAll<HTMLElement>('.unique-tile')) {
      const on = t.dataset.unique === (name ?? '');
      t.classList.toggle('on', on);
      t.setAttribute('aria-checked', String(on));
    }
    showPicked();
    actions.search?.();
  };
  const tile = (name: string | undefined, body: Node, hover: string) => {
    const on = draft.name === name;
    const b = el('button', { type: 'button', class: `unique-tile${on ? ' on' : ''}`, role: 'radio', 'aria-checked': String(on), 'aria-label': hover, 'data-unique': name ?? '' }, body);
    b.addEventListener('click', () => pick(name));
    b.addEventListener('mouseenter', () => showHovered(hover, !!name));
    b.addEventListener('mouseleave', showPicked);
    return b;
  };
  if (uniques.length > 1) {
    tiles.append(tile(undefined, el('span', { class: 'unique-any' }, 'Any'), `Any of them: every unique ${draft.type ?? 'on this base'}`));
  }
  for (const u of uniques) tiles.append(tile(u.name, uniqueTileArt(u.name, u.icon ?? uniqueArt[u.name]), u.name));
  showPicked();
  return el('div', { class: 'unique-picker' }, tiles, caption);
}

/** Re-draws the result with an edited draft, keeping every other edit and the scroll position. */
function rerender(draft: SearchDraft): void {
  if (!shownResult) return;
  const scrolled = [document.scrollingElement, content, content.parentElement].map((e) => [e, e?.scrollTop ?? 0] as const);
  renderResult({ ...shownResult, draft }, shownItem);
  for (const [e, top] of scrolled) if (e) e.scrollTop = top;
}

/**
 * Quick Price (mins at the item's exact values) or Broad (each min N% under
 * them, so slightly weaker items count). Moves every mod and property min,
 * and is remembered for later checks (pricing.exactMins).
 */
function profileRow(draft: SearchDraft): HTMLElement | null {
  const margin = 100 - (draft.minPercent ?? 100);
  const hasValues = draft.stats.some((s) => s.itemValue !== undefined) || (draft.properties ?? []).some((p) => p.itemValue !== undefined);
  if (margin <= 0 || !hasValues) return null;
  const choose = (exact: boolean) => {
    if (!!draft.exactMins === exact) return;
    draft.exactMins = exact;
    const percent = minPercentFor(draft);
    for (const s of draft.stats) if (s.itemValue !== undefined) Object.assign(s, { min: undefined, max: undefined }, statBounds(s.itemValue, percent));
    for (const p of draft.properties ?? []) p.min = propertyMin(p.itemValue, percent, p.group === 'map');
    api.setExactMins(exact);
    rerender(draft);
  };
  const option = (label: string, exact: boolean, title: string) => {
    const input = el('input', { type: 'radio', name: 'profile' });
    input.checked = !!draft.exactMins === exact;
    input.addEventListener('change', () => {
      if (input.checked) choose(exact);
    });
    return el('label', { class: 'profile', title }, input, el('span', { class: 'diamond' }), label);
  };
  return el(
    'div',
    { class: 'profiles', role: 'radiogroup' },
    option('Quick Price', true, "Mins at your item's exact values. Remembered for later checks."),
    option(`Broad (−${margin}%)`, false, `Each min starts ${margin}% under your item's value, so slightly weaker items count. Remembered for later checks.`),
  );
}

/* ---------- Estimated value ---------- */

/**
 * The cheapest other listing and the expected sale price (the middle of the
 * 3 cheapest, none with fewer listed: see estimate.ts), with the range, the
 * reliability score and, when the player has one listed, their own ask.
 * The player's own listings (marked `own`) are left out of all but "Yours".
 */
function renderEstimate(result: PriceResult): HTMLElement {
  const e: ValueEstimate | null | undefined = result.estimate;
  const card = el('div', { class: 'card estimate' }, el('div', { class: 'est-head' }, 'Estimated Value'));
  if (!e) {
    card.append(el('div', { class: 'est-empty' }, result.total ? 'No priced listings to estimate from.' : 'Nothing listed to estimate from.'));
    return card;
  }
  const figure = (label: string, title: string, value: Node, cls: string) =>
    el('div', { class: `est-fig ${cls}`, title }, el('span', { class: 'est-label' }, label), value);
  const expected = e.expected
    ? priceEl(e.expected, 'price est-big')
    : el('span', { class: 'est-big est-none' }, '?', el('small', {}, 'too few listed'));
  const level = reliabilityLevel(e.score);
  const yours = result.listings.find((l) => l.own);
  card.append(
    el(
      'div',
      { class: 'est-pair' },
      figure('Cheapest', 'The cheapest other listing: the price to beat to sell first', priceEl(e.low, 'price est-big'), 'cheapest'),
      figure(
        'Expected sale',
        e.expected ? 'What it should sell for: the middle of the 3 cheapest, so one bargain doesn\'t set it' : 'Fewer than 3 others are listed: too few to say what it sells for',
        expected,
        'expected',
      ),
    ),
    el(
      'div',
      { class: 'est-sub' },
      el('span', {}, 'Range: ', rangeEl(e.low, e.high)),
      el(
        'span',
        { class: 'est-rel', title: `${e.why} Reliability ${e.score} out of 100.` },
        'Reliability: ',
        el('b', { class: `rel-${level.toLowerCase().replace(' ', '-')}` }, level),
        el('span', { class: 'est-score' }, String(e.score)),
      ),
      yours ? el('span', { class: 'est-yours', title: 'Your own listing: not counted in the estimate' }, 'Yours: ', priceEl(yours, 'price')) : null,
    ),
  );
  return card;
}

/* ---------- Results: count, options and listings ---------- */

/** Trade site price options; anything else shows its id. */
const PRICE_OPTIONS: Record<string, string> = {
  exalted_divine: 'Exalted or Divine',
  exalted: 'Exalted only',
  divine: 'Divine only',
};

/**
 * Only listings priced in exalted or divine, or every currency (as its exalted
 * worth). Picking the other one searches again straight away: it sits with the
 * results, so a click that only changed the next search looked broken (a
 * Redblade Banner, 2026-12-14: "Any currency" picked, still 0 listed).
 */
function currencyControl(t: Toggle<string> | undefined, searchAgain?: () => void): HTMLElement | null {
  if (!t) return null;
  const wrap = el('div', {
    class: 'segmented',
    title: 'Skip listings priced in other currencies (alchemy, chance...), or count every currency as its exalted worth.',
  });
  for (const [on, label] of [
    [true, PRICE_OPTIONS[t.value] ?? `Priced in ${t.value}`],
    [false, 'Any currency'],
  ] as const) {
    const b = el('button', { type: 'button', class: `seg${t.enabled === on ? ' active' : ''}` }, label);
    b.addEventListener('click', () => {
      if (t.enabled === on) return;
      t.enabled = on;
      for (const x of wrap.children) x.classList.toggle('active', x === b);
      searchAgain?.();
    });
    wrap.append(b);
  }
  return wrap;
}

function eyeIcon(): SVGElement {
  const icon = svg('svg', { viewBox: '0 0 16 16', width: 14, height: 14, class: 'eye-icon' });
  icon.append(
    svg('path', { d: 'M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3 }),
    svg('circle', { cx: 8, cy: 8, r: 2, fill: 'currentColor' }),
  );
  return icon;
}

function refreshIcon(): SVGElement {
  const icon = svg('svg', { viewBox: '0 0 16 16', width: 14, height: 14 });
  icon.append(
    svg('path', { d: 'M13 8a5 5 0 1 1-1.5-3.6', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round' }),
    svg('path', { d: 'M12 1.8v3h-3', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  );
  return icon;
}

/**
 * "5/42  Results from pathofexile.com/trade  ⟳", the search's options (price
 * currency, how many filters to match), then the listings as a table.
 */
function renderResults(result: PriceResult, draft: SearchDraft | ExchangeDraft, filtersEl?: HTMLElement): HTMLElement {
  const source = (() => {
    if (!result.tradeUrl || !actions.open) return el('span', { class: 'results-source' }, 'Results from the trade site');
    let host = 'pathofexile.com';
    try {
      host = new URL(result.tradeUrl).host.replace(/^www\./, '');
    } catch {
      // keep the default
    }
    const open = actions.open;
    const b = el('button', { type: 'button', class: 'results-source link', title: 'Open this search on the trade site (Ctrl+O)' }, 'Results from ', el('span', { class: 'host' }, `${host}/trade`));
    b.addEventListener('click', open);
    return b;
  })();
  const others = result.listings.filter((l) => !l.own).length;
  const head = el(
    'div',
    { class: 'results-head' },
    el('span', { class: 'results-count', title: others < result.listings.length ? 'Shown of listed, not counting yours' : 'Shown of listed' }, `${others}/${result.total}`),
    source,
  );
  if (actions.search) {
    const again = actions.search;
    const b = el('button', { type: 'button', class: 'icon-button refresh', title: 'Search again (Enter)', 'aria-label': 'Search again' }, refreshIcon());
    b.addEventListener('click', again);
    head.append(b);
  } else head.append(el('span'));

  const section = el('div', { class: 'listings-section' }, head);
  if (draft.kind === 'search' && filtersEl) {
    const options = el('div', { class: 'results-options' }, currencyControl(draft.misc.priceCurrency, actions.search), matchControl(draft, filtersEl));
    section.append(options);
  }
  if (result.listings.length) {
    section.append(
      el(
        'div',
        { class: 'listing-head' },
        el('span'),
        el('span', {}, 'Price'),
        el('span', {}, draft.kind === 'search' ? 'iLvl' : 'Stock'),
        el('span', {}, 'Account'),
        el('span', {}, 'Listed'),
      ),
    );
  }
  section.append(renderListings(result.listings, draft.kind));
  return section;
}

function renderListings(listings: Listing[], kind: 'search' | 'exchange'): HTMLElement {
  if (listings.length === 0) return el('div', { class: 'notice' }, 'No priced listings.');
  const list = el('div', { class: 'listings' });
  // The cheapest other seller's: the player's own listing doesn't count.
  const cheapest = listings.findIndex((l) => !l.own);
  listings.forEach((l, i) => {
    // An instant buyout doesn't need the seller online, so "Offline" would mislead.
    const presence = l.instantBuyout
      ? el('span', { class: 'presence instant', title: 'Instant buyout: buy it from their merchant tab, no trade needed' })
      : l.online === undefined
        ? el('span', { class: 'presence unknown' })
        : el('span', { class: `presence${l.online ? ' online' : ''}`, title: l.online ? 'Online' : 'Offline' });
    // Old listings fade, as they're less likely to still be for sale at that price.
    const days = ageDays(l.indexed);
    const stale = days > 7 ? ' stale-2' : days > 1 ? ' stale-1' : '';
    const third = kind === 'search' ? (l.item?.itemLevel !== undefined ? String(l.item.itemLevel) : '') : l.stock ? String(l.stock) : '';
    const row = el(
      'div',
      { class: `listing${i === cheapest ? ' cheapest' : ''}${l.item ? ' has-item' : ''}${l.own ? ' own' : ''}${stale}` },
      el('span', { class: 'eye' }, l.item ? eyeIcon() : ''),
      el(
        'span',
        { class: 'listing-price' },
        priceEl(l),
        l.asked ? el('small', { class: 'asked' }, `asks ${formatAmount(l.asked.amount)} ${currency(l.asked.currency)}`) : null,
        l.worth
          ? el('small', { class: 'asked', title: 'Estimated worth at Currency Exchange rates' }, `~${formatAmount(l.worth.amount)} ${currency(l.worth.currency)}`)
          : null,
      ),
      el('span', { class: 'col-num' }, third),
      el(
        'span',
        { class: 'seller' },
        presence,
        el('span', { class: 'seller-name' }, l.account ?? 'Unknown seller'),
        l.own ? el('span', { class: 'you-tag', title: 'Your own listing: not counted in the estimate' }, 'You') : null,
      ),
      el('span', { class: 'age', title: l.indexed ? new Date(l.indexed).toLocaleString() : '' }, l.indexed ? `${timeAgo(l.indexed)} ago` : ''),
    );
    const item = l.item;
    if (item) {
      // mousemove rather than mouseenter, so the card comes back after a scroll hid it.
      row.addEventListener('mousemove', () => {
        if (itemCardRow !== row) scheduleItemCard(row, item);
      });
      row.addEventListener('mouseleave', hideItemCard);
    }
    list.append(row);
  });
  return list;
}

/**
 * "Match [n] of M": how many enabled stat filters a listing needs. Empty
 * means all of them. An "any of these" group counts as its own Min. Both
 * follow the switches: until the player types a number, n is the default for
 * the filters now on (all of them, or all but pricing.allowMissingFilters from
 * 4 up); a typed n never exceeds M.
 */
function matchControl(draft: SearchDraft, filtersEl: HTMLElement): HTMLElement {
  const total = el('span');
  const input = el('input', { type: 'number', min: '1', step: '1', placeholder: 'all', 'aria-label': 'Filters to match' });
  const refresh = () => {
    const enabled = matchUnits(draft.stats, draft.groups);
    draft.statCount = draft.statCountTyped
      ? clampStatCount(draft.statCount, draft.stats, draft.groups)
      : defaultStatCount(draft.stats, draft.allowMissing ?? 0, draft.groups);
    if (document.activeElement !== input) input.value = draft.statCount === undefined ? '' : String(draft.statCount);
    total.textContent = ` of ${enabled}`;
    input.max = String(Math.max(1, enabled));
  };
  input.addEventListener('input', () => {
    const v = Number(input.value);
    draft.statCountTyped = input.value.trim() !== '';
    draft.statCount = !draft.statCountTyped || !Number.isFinite(v) ? undefined : clampStatCount(v, draft.stats, draft.groups);
  });
  // Show the clamped value once the player is done typing.
  input.addEventListener('blur', refresh);
  filtersEl.addEventListener('change', refresh);
  refresh();
  return el('label', { class: 'hint match' }, 'Match ', el('span', { class: 'field match-field' }, input), total);
}


/* ---------- Listed item card (hovering a listing) ---------- */

let itemCard: HTMLElement | null = null;
/** The row the card is shown (or about to be shown) for. */
let itemCardRow: HTMLElement | null = null;
let itemCardTimer = 0;

/** A short pause, so sweeping the pointer down the list doesn't flash every card. */
function scheduleItemCard(row: HTMLElement, item: ListedItem): void {
  window.clearTimeout(itemCardTimer);
  itemCardRow = row;
  itemCardTimer = window.setTimeout(() => showItemCard(row, item), itemCard ? 0 : 90);
}

function hideItemCard(): void {
  window.clearTimeout(itemCardTimer);
  itemCard?.remove();
  itemCard = null;
  itemCardRow = null;
}

// The card is placed against its row, so it can't follow a scroll of the list or the content.
document.addEventListener('scroll', hideItemCard, { capture: true, passive: true });

/**
 * Shows the card inside the overlay window, above the hovered row (the
 * listings sit at the bottom), or below it when there's more room there.
 */
function showItemCard(row: HTMLElement, item: ListedItem): void {
  if (!row.isConnected) return;
  itemCard?.remove();
  const card = renderItemCard(item);
  const panel = panelEl.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  const gap = 6;
  const edge = 8;
  card.style.left = `${panel.left + 10}px`;
  // Over the panel only, not the Min and Max column beside it.
  card.style.width = `${panel.width - sideWidth() - 20}px`;
  document.body.append(card);
  const natural = card.offsetHeight;
  const above = box.top - panel.top - gap - edge;
  const below = panel.bottom - box.bottom - gap - edge;
  if (natural <= above || above >= below) {
    const height = Math.min(natural, above);
    card.style.top = `${box.top - gap - height}px`;
    card.style.maxHeight = `${above}px`;
  } else {
    card.style.top = `${box.bottom + gap}px`;
    card.style.maxHeight = `${below}px`;
  }
  if (natural > Math.max(above, below)) card.classList.add('clipped');
  card.classList.add('shown');
  itemCard = card;
}

const VALUE_CLASS: Record<string, string> = {
  augmented: 'v-aug',
  unmet: 'v-unmet',
  fire: 'v-fire',
  cold: 'v-cold',
  lightning: 'v-lightning',
  chaos: 'v-chaos',
};

/** Sections of mod lines, in the game's order, each set off by a separator. */
const CARD_MOD_GROUPS: ListedModKind[][] = [['enchant'], ['rune'], ['implicit', 'skill'], ['fractured', 'explicit', 'desecrated', 'crafted', 'sanctified']];

/** The listed item as the game's tooltip shows it, with the lines the search matched picked out. */
function renderItemCard(item: ListedItem): HTMLElement {
  const blocks: HTMLElement[] = [];
  const block = (cls: string, ...lines: (HTMLElement | null)[]) => {
    const kept = lines.filter((l): l is HTMLElement => l !== null);
    if (kept.length) blocks.push(el('div', { class: `ic-block ${cls}` }, ...kept));
  };

  // Item class, quality, damage, defences...
  block(
    'ic-props',
    ...item.properties.map((p) => {
      const values = p.values.map((v, i) => [i ? ', ' : '', el('span', { class: `ic-value ${VALUE_CLASS[v.tone ?? ''] ?? ''}` }, v.text)]).flat();
      const line = !values.length
        ? el('div', { class: 'ic-line ic-class' }, p.label)
        : p.valueFirst
          ? el('div', { class: 'ic-line' }, ...values, ` ${p.label}`)
          : el('div', { class: 'ic-line' }, `${p.label}: `, ...values);
      if (p.matched) line.classList.add('matched');
      const arrow = versusArrow(p.vs);
      if (arrow) line.append(arrow);
      return line;
    }),
    item.dps ? dpsLine(item.dps) : null,
  );

  block(
    'ic-reqs',
    item.itemLevel !== undefined
      ? el('div', { class: `ic-line${item.itemLevelMatched ? ' matched' : ''}` }, 'Item Level: ', el('span', { class: 'ic-value' }, String(item.itemLevel)))
      : null,
    item.requirements ? el('div', { class: 'ic-line ic-requires' }, 'Requires: ', el('span', { class: 'ic-value' }, item.requirements)) : null,
    item.sockets ? socketsLine(item.sockets) : null,
  );

  for (const kinds of CARD_MOD_GROUPS) {
    block(
      'ic-mods',
      ...item.mods
        .filter((m) => kinds.includes(m.kind))
        .map((m) => {
          const line = el('div', { class: `ic-line ic-mod k-${m.kind}${m.matched ? ' matched' : ''}` }, m.text);
          if (m.tiers?.length) {
            const tip = m.affixes?.length ? `${m.affixes.join(' + ')} (${m.tiers.join(', ')})` : m.tiers.join(', ');
            line.append(el('span', { class: `ic-tier${m.tiers.some((t) => /^[PS]1$/.test(t)) ? ' top' : ''}`, title: tip }, m.tiers.join(' ')));
          }
          if (m.kind === 'fractured' || m.kind === 'desecrated' || m.kind === 'crafted') line.title = m.kind;
          const arrow = versusArrow(m.vs);
          if (arrow) line.append(arrow);
          return line;
        }),
    );
  }

  block(
    'ic-flags',
    ...item.flags.map((f) => el('div', { class: `ic-line ic-flag${f.danger ? ' danger' : ''}${f.matched ? ' matched' : ''}` }, f.text)),
  );

  const anyMatched =
    item.mods.some((m) => m.matched) ||
    item.properties.some((p) => p.matched) ||
    item.itemLevelMatched ||
    !!item.sockets?.matched ||
    !!item.dps?.matched?.length ||
    item.flags.some((f) => f.matched);

  const body = el('div', { class: 'ic-body' });
  blocks.forEach((b, i) => body.append(...(i ? [el('div', { class: 'ic-sep' }), b] : [b])));
  return el(
    'div',
    { class: 'item-card', 'data-rarity': item.rarity, role: 'tooltip' },
    el(
      'div',
      { class: `ic-head rarity-${item.rarity}` },
      item.name ? el('div', { class: 'ic-name' }, item.name) : null,
      el('div', { class: item.name ? 'ic-base' : 'ic-name' }, item.baseType),
    ),
    body,
    anyMatched ? el('div', { class: 'ic-foot' }, el('span', { class: 'ic-key' }), 'Matched your search filters') : null,
  );
}

/**
 * ▲ better or ▼ worse than the same stat on the item you're checking (green
 * and red); nothing when equal or when your item doesn't have it. Hover for
 * your value.
 */
function versusArrow(vs: Versus | undefined): HTMLElement | null {
  if (!vs || vs.dir === 'same') return null;
  const up = vs.dir === 'up';
  return el('span', { class: `ic-vs ${vs.dir}`, title: `${up ? 'Higher' : 'Lower'} than yours: ${vs.yours}` }, up ? '▲' : '▼');
}

function dpsLine(dps: NonNullable<ListedItem['dps']>): HTMLElement {
  const part = (label: string, value: number | undefined, id: 'dps' | 'pdps' | 'edps') =>
    value === undefined
      ? null
      : el(
          'span',
          { class: `ic-dps${dps.matched?.includes(id) ? ' matched' : ''}` },
          `${label} `,
          el('span', { class: 'ic-value' }, value.toFixed(1)),
          versusArrow(dps.vs?.[id]),
        );
  return el(
    'div',
    { class: 'ic-line ic-dps-line' },
    part('DPS', dps.total, 'dps'),
    part('Physical', dps.physical, 'pdps'),
    part('Elemental', dps.elemental, 'edps'),
  );
}

/** Rune sockets as the game draws them, filled or empty, and what's in them. */
function socketsLine(sockets: NonNullable<ListedItem['sockets']>): HTMLElement {
  const glyphs = el('span', { class: 'ic-sockets' });
  for (let i = 0; i < sockets.count; i++) {
    glyphs.append(el('span', { class: `ic-socket${i < sockets.filled.length ? ' filled' : ''}`, title: sockets.filled[i] ?? 'Empty socket' }));
  }
  const counts = new Map<string, number>();
  for (const name of sockets.filled) counts.set(name, (counts.get(name) ?? 0) + 1);
  const names = [...counts].map(([name, n]) => (n > 1 ? `${n}× ${name}` : name));
  const empty = sockets.count - sockets.filled.length;
  if (empty > 0) names.push(`${empty} empty`);
  return el('div', { class: `ic-line${sockets.matched ? ' matched' : ''}` }, glyphs, el('span', { class: 'ic-socketed' }, names.join(', ')));
}


/* ---------- Result ---------- */

/** The result and item on screen, so a switch can redraw them with the edited draft. */
let shownResult: PriceResult | undefined;
let shownItem: ItemSummary | undefined;

/** A small tooltip for exchange items: their stack size, as the game shows it. */
function stackCard(item?: ItemSummary): HTMLElement | null {
  if (!item?.stack) return null;
  return el('div', { class: 'card tooltip' }, el('div', { class: 'tt-body' }, ttLine({ text: kv('Stack Size', String(item.stack)), tone: 'prop' })));
}

function renderResult(result: PriceResult, item?: ItemSummary): void {
  shownResult = result;
  shownItem = item;
  content.replaceChildren(...resultNodes(result, item));
}

/** A result's cards, top to bottom. Sets the keys (Enter, Ctrl+O) to its search and trade link. */
function resultNodes(result: PriceResult, item?: ItemSummary): Node[] {
  currencyArt = result.currencyIcons ?? {};
  // Work on a copy so edits are only sent when the user searches again.
  const draft = structuredClone(result.draft);
  actions = {};
  if (result.tradeUrl) {
    const url = result.tradeUrl;
    actions.open = () => api.openExternal(url);
  }
  const warnings = result.warnings.map((w) => el('div', { class: 'warning' }, w));

  // On the Currency Exchange: its price and history replace the trade site lookup.
  if (draft.kind === 'exchange' && result.market && result.history !== undefined) {
    actions.open = undefined;
    return [stackCard(item), renderMarket(result.market, result), renderHistory(draft, result.history, result.market.currency), ...warnings].filter(
      (n): n is HTMLElement => n !== null,
    );
  }
  // Only traded on the Currency Exchange, which has no price (or couldn't be
  // reached): there are no trade site listings to fall back on.
  if (draft.kind === 'exchange' && draft.marketGroup) {
    actions.open = undefined;
    const nodes: Node[] = result.market === null ? [renderMarket(null)] : [];
    return [...nodes, ...warnings];
  }

  const nodes: Node[] = [];
  if (draft.kind === 'search') {
    const tooltip = renderTooltip(draft, item);
    actions.search = () => {
      searchedDraft = draft;
      searchAsked = true;
      api.rerun(draft);
    };
    const search = el('button', { class: 'button search', type: 'button' }, 'Search', el('kbd', {}, 'Enter'));
    search.addEventListener('click', actions.search);
    nodes.push(tooltip, renderEstimate(result), ...warnings, search, renderResults(result, draft, tooltip));
  } else {
    // Bulk items priced off player listings on the trade site.
    const stack = stackCard(item);
    if (stack) nodes.push(stack);
    if (result.market !== undefined) nodes.push(renderMarket(result.market));
    nodes.push(renderHero(result), ...warnings);
    const rate = result.rate ? ` 1 ${currency(result.rate.per)} ≈ ${formatAmount(result.rate.amount)} ${currency(result.rate.currency)}.` : '';
    nodes.push(el('div', { class: 'notice' }, `Player listings on the trade site for ${draft.haveName}, price per item.${rate}`));
    nodes.push(renderResults(result, draft));
  }
  return nodes;
}

/**
 * Whether the item's lines get the Min and Max column beside them, outside
 * the panel (the window widens for it). Trade searches have it; bulk items
 * don't. Before the result is in, magic, rare and unique items are known to be searched.
 */
function hasSideColumn(state: OverlayState): boolean {
  if (state.status === 'result') return state.result.draft.kind === 'search';
  if (state.status === 'idle') return false;
  // A unique's last check, greyed out under the spinner or the error card.
  if (state.stale) return state.stale.result.draft.kind === 'search';
  // An error card has no item lines to put a column beside.
  if (state.status === 'error') return false;
  return ['Magic', 'Rare', 'Unique'].includes(state.item?.rarity ?? '');
}

function render(state: OverlayState): void {
  hideItemCard();
  stopRetryTimer();
  // A new check, a search or closing the overlay stops weighing: keep what it found.
  const report = weighing.report;
  if (report && !report.done && (state.status === 'idle' || state.status === 'loading')) {
    for (const w of report.stats) if (w.state === 'running') w.state = 'waiting';
    report.done = true;
    report.error = 'Stopped before it finished.';
  }
  // A new item starts with its unused pseudo totals folded; a search from the overlay keeps them as they were.
  if (state.status === 'idle' || state.status === 'loading') {
    if (!searchAsked) showHiddenTotals = false;
    searchAsked = false;
  }
  const result = state.status === 'result' ? state.result : undefined;
  panelEl.classList.toggle('with-side', hasSideColumn(state));
  // The column may have gone, or main stopped passing clicks when it closed; the next mouse move decides again.
  setPassThrough(false);
  renderHeader(state.item, result?.league);
  if (state.status === 'idle') {
    actions = {};
    content.replaceChildren();
  } else if (state.status === 'loading') {
    if (state.stale) renderChecking(state.stale, state.item);
    else renderLoading(state.message);
  } else if (state.status === 'error') renderError(state);
  else renderResult(state.result, state.item);
}

/* ---------- Window size ---------- */

let reportedHeight = 0;
let reportedSide = 0;

/** CSS pixels the Min and Max column adds beside the panel (its gap included), or 0 without one. */
function sideWidth(): number {
  if (!panelEl.classList.contains('with-side')) return 0;
  const style = getComputedStyle(panelEl);
  return (parseFloat(style.getPropertyValue('--side')) || 0) + (parseFloat(style.getPropertyValue('--side-gap')) || 0);
}

/**
 * Tells main how tall the window must be to show everything without
 * scrolling: the panel's height plus whatever is hidden in the scrolling
 * content and listings. Main caps it at the screen's work area.
 */
function fitWindow(): void {
  const listings = content.querySelector<HTMLElement>('.listings-section .listings');
  let needed = panelEl.offsetHeight + (content.scrollHeight - content.clientHeight);
  if (listings) needed += listings.scrollHeight - listings.clientHeight;
  // A pixel spare: content heights are fractional (the price chart scales with
  // the width), and a window a fraction short shows a needless scrollbar.
  needed = Math.ceil(needed) + 1;
  const side = Math.round(sideWidth());
  if (needed > 1 && (needed !== reportedHeight || side !== reportedSide)) {
    reportedHeight = needed;
    reportedSide = side;
    api.resize(needed, side);
  }
}

/*
 * Beside the panel, above and below the Min and Max column, the window is
 * see-through: clicks there go to the game. Main keeps sending mouse moves
 * while they do, so the overlay takes clicks back when the cursor returns.
 */
let passingThrough = false;

function overSeeThrough(x: number, y: number): boolean {
  const side = sideWidth();
  if (!side) return false;
  const panel = panelEl.getBoundingClientRect();
  if (x < panel.right - side) return false;
  const column = content.querySelector('.tooltip.sided')?.getBoundingClientRect();
  const inColumn = !!column && y >= column.top && y <= column.bottom;
  return !inColumn;
}

function setPassThrough(on: boolean): void {
  if (on === passingThrough) return;
  passingThrough = on;
  api.passThrough(on);
}

window.addEventListener('mousemove', (e) => setPassThrough(overSeeThrough(e.clientX, e.clientY)), { passive: true });

// The panel grows and shrinks with its content, and also changes size when
// main resizes the window, so this catches both.
new ResizeObserver(fitWindow).observe(panelEl);

api.onState((state) => {
  render(state);
  // A new result can need more room while the panel is already capped, which
  // the observer would not see; measure once it has laid out.
  requestAnimationFrame(fitWindow);
});
document.getElementById('close')!.addEventListener('click', () => api.close());
window.addEventListener('blur', hideItemCard);

// The overlay can't take focus by itself, so the game keeps the keyboard
// (Ctrl+click in the game still works with the overlay up). A number field
// asks for the keyboard when it's pressed; main hands it back to the game
// once the cursor leaves the overlay.
const NOT_TYPED_IN = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);
let fieldAwaitingKeys: HTMLElement | null = null;

/** The field a press lands on, directly or through its label, if it takes typing. */
function typingField(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const label = target.closest('label');
  const control = target.closest('input, textarea, select') ?? (label instanceof HTMLLabelElement ? label.control : null);
  if (!(control instanceof HTMLElement)) return null;
  if (control instanceof HTMLInputElement && (NOT_TYPED_IN.has(control.type) || control.disabled)) return null;
  return control;
}

window.addEventListener(
  'mousedown',
  (e) => {
    const field = typingField(e.target);
    if (!field) return;
    // Main ignores this while the overlay already has the keyboard.
    fieldAwaitingKeys = field;
    api.wantKeyboard();
  },
  true,
);
window.addEventListener('focus', () => {
  fieldAwaitingKeys?.focus();
  fieldAwaitingKeys = null;
});
// Art for the unique picker, looked up after the result was shown.
api.onUniqueArt((art) => {
  Object.assign(uniqueArt, art);
  const shown = shownResult?.draft.kind === 'search' ? shownResult.draft.uniques : undefined;
  for (const [name, icon] of Object.entries(art)) {
    for (const u of shown ?? []) if (u.name === name) u.icon = icon;
    for (const tile of content.querySelectorAll<HTMLElement>('.unique-tile')) {
      if (tile.dataset.unique === name && !tile.querySelector('img')) tile.replaceChildren(uniqueTileArt(name, icon));
    }
  }
});

// Weighing a unique's rolls: a report after every search.
api.onWeights((report) => {
  weighing.report = report;
  paintWeights();
});

api.onOpenTrade(() => {
  if (!actions.open) return false;
  actions.open();
  return true;
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.close();
  else if (e.key === 'Enter' && actions.search) {
    e.preventDefault();
    actions.search();
  } else if (e.key.toLowerCase() === 'o' && e.ctrlKey && actions.open) {
    e.preventDefault();
    actions.open();
  }
});
