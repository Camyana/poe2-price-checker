import type { Listing } from '../../core/pricing/types';
import type { ListingsBridge, ListingsState } from '../../shared/listings-ipc';
import { ageDays, el, listingAge, listingPrice, listingSeller, renderItemCard, setCurrencyArt, svg } from '../listing-view';

declare global {
  interface Window {
    listings: ListingsBridge;
  }
}

/*
 * The listings panel beside the price overlay: every item the overlay's
 * search found, each as the game's tooltip with its price and seller under
 * it. The first ones come with the check; scrolling near the end fetches the
 * next ten (src/main/listings-panel.ts).
 */

type Result = Extract<ListingsState, { status: 'result' }>;

const api = window.listings;
const panelEl = document.getElementById('panel')!;
const leagueEl = document.getElementById('league')!;
const headEl = document.getElementById('head')!;
const listEl = document.getElementById('list')!;

/** How far above the end of the list the next listings are asked for, so they are there by the time it is reached. */
const LOAD_AHEAD = 1200;

/** The search on show; its listings and counts grow as more are fetched. */
let shown: Result | undefined;
/** The last thing in the list: what's still to come, that there's no more, or what went wrong. */
const endEl = el('div', { class: 'lp-end' });
let loading = false;

/* ---------- One listing ---------- */

function toolButton(title: string, path: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const icon = svg('svg', { viewBox: '0 0 16 16', width: 14, height: 14 });
  icon.append(svg('path', { d: path, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  const b = el('button', { type: 'button', class: 'lp-tool', title, 'aria-label': title });
  b.append(icon);
  b.addEventListener('click', () => onClick(b));
  return b;
}

const COPY_ICON = 'M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z';
const OPEN_ICON = 'M9 2.5h4.5V7M13.2 2.8L7.5 8.5M11.5 9.5v4h-9v-9h4';

function card(l: Listing, key: number, index: number): HTMLElement {
  const tools = el('div', { class: 'lp-tools' });
  if (l.item) {
    tools.append(
      toolButton('Copy the item, for Path of Building', COPY_ICON, (b) => {
        void api.copy(key, index).then((ok) => {
          if (!ok) return;
          b.classList.add('done');
          window.setTimeout(() => b.classList.remove('done'), 1200);
        });
      }),
    );
  }
  if (l.account) tools.append(toolButton("Open this seller's listing on the trade site, to buy it", OPEN_ICON, () => api.openSeller(key, index)));
  // Old listings fade, as in the overlay's table.
  const days = ageDays(l.indexed);
  return el(
    'article',
    { class: `lp-card${l.own ? ' own' : ''}${days > 7 ? ' stale-2' : days > 1 ? ' stale-1' : ''}` },
    l.item ? renderItemCard(l.item, true) : null,
    tools,
    el(
      'footer',
      { class: 'lp-foot' },
      listingSeller(l),
      listingAge(l),
      l.fee ? el('span', { class: 'lp-fee', title: `Instant buyout also costs ${l.fee.toLocaleString()} gold` }, `${goldText(l.fee)} gold`) : null,
      listingPrice(l),
    ),
  );
}

/** "850", "1.5K", "69K", "1.2M". */
function goldText(n: number): string {
  if (n < 1000) return String(n);
  if (n < 9950) return `${Math.round(n / 100) / 10}K`;
  if (n < 999_500) return `${Math.round(n / 1000)}K`;
  return `${Math.round(n / 100_000) / 10}M`;
}

/* ---------- Head: how many, and where from ---------- */

function renderHead(r: Result): void {
  const others = r.listings.filter((l) => !l.own).length;
  const link = el(
    'button',
    { type: 'button', class: 'results-source link', title: 'Open this search on the trade site' },
    'Results from ',
    el('span', { class: 'host' }, 'pathofexile.com/trade'),
  );
  link.addEventListener('click', () => api.openSearch(r.key));
  headEl.replaceChildren(
    el('span', { class: 'results-count', title: 'Shown of listed, cheapest first' }, `${others}/${r.total}`),
    link,
    el('span', { class: 'lp-key', title: 'Lines highlighted like this matched a filter in the price check' }, el('span', { class: 'ic-key' }), 'Matched'),
  );
}

/* ---------- More, as the list is scrolled ---------- */

function renderEnd(r: Result): void {
  if (r.fetched < r.available) {
    endEl.replaceChildren(el('div', { class: 'spinner' }), 'Loading more...');
    return;
  }
  const cut = r.total > r.available;
  endEl.replaceChildren(cut ? `The trade site only gives the cheapest ${r.available} of ${r.total}.` : "That's all of them.");
}

async function loadMore(): Promise<void> {
  const r = shown;
  if (!r || loading || r.fetched >= r.available) return;
  loading = true;
  renderEnd(r);
  const answer = await api.more(r.key).catch(() => null);
  loading = false;
  // Another search came meanwhile: its own list is on show.
  if (shown !== r || !answer) return void watchEnd();
  if ('error' in answer) return showFailure(answer.error.summary);
  r.currencyIcons = { ...r.currencyIcons, ...answer.currencyIcons };
  setCurrencyArt(r.currencyIcons);
  const first = r.listings.length;
  r.listings.push(...answer.listings);
  r.fetched = answer.fetched;
  endEl.before(...answer.listings.map((l, i) => card(l, r.key, first + i)));
  renderHead(r);
  renderEnd(r);
  watchEnd();
}

/** The next listings didn't come: what the trade site said, and a button to ask again. */
function showFailure(message: string): void {
  const again = el('button', { type: 'button', class: 'button weigh' }, 'Try again');
  again.addEventListener('click', () => void loadMore());
  endEl.replaceChildren(el('span', { class: 'warning' }, message), again);
}

const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void loadMore(), {
  root: listEl,
  rootMargin: `0px 0px ${LOAD_AHEAD}px 0px`,
});

/** Watches for the end of the list coming near. Again after each load: the end may still be near then. */
function watchEnd(): void {
  observer.disconnect();
  if (shown && shown.fetched < shown.available) observer.observe(endEl);
}

/* ---------- State ---------- */

function render(state: ListingsState): void {
  shown = state.status === 'result' ? state : undefined;
  leagueEl.textContent = shown?.league ?? '';
  headEl.hidden = !shown;
  if (shown) {
    const r = shown;
    setCurrencyArt(r.currencyIcons);
    renderHead(r);
    renderEnd(r);
    listEl.replaceChildren(...r.listings.map((l, i) => card(l, r.key, i)), endEl);
  } else if (state.status === 'error') {
    listEl.replaceChildren(el('div', { class: 'lp-end' }, state.message));
  } else {
    listEl.replaceChildren(el('div', { class: 'loading' }, el('div', { class: 'spinner' }), 'Checking prices...'));
  }
  listEl.scrollTop = 0;
  watchEnd();
}

/** Tells main how tall the panel would be with nothing scrolled away; main caps it at the screen. */
let reported = 0;
function fitWindow(): void {
  const needed = Math.ceil(panelEl.offsetHeight + listEl.scrollHeight - listEl.clientHeight) + 1;
  if (needed === reported) return;
  reported = needed;
  api.resize(needed);
}
new ResizeObserver(fitWindow).observe(panelEl);

api.onState((state) => {
  render(state);
  requestAnimationFrame(fitWindow);
});
document.getElementById('close')!.addEventListener('click', () => api.close());
