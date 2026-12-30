/**
 * The Currency tab of the loot filter designer: every item sold on the
 * Currency Exchange by category, the tier the open filter gives it, its
 * value in exalted orbs, and auto-tiering by that value. Pricing comes from
 * the main process (poe.ninja through the price checker); every edit goes
 * through the designer's own undo history.
 */
import {
  applyAutoTier,
  baseTypes,
  categoryKey,
  categoryLabel,
  currencyStatus,
  DEFAULT_TIER_PRICES,
  EXCHANGE_CATEGORIES,
  exaltedPer,
  exchangeCategoryLabel,
  isEmptiedTier,
  isHiddenTier,
  isPriceUnit,
  moveToTier,
  readTierPrices,
  PARENT_TIERS,
  planAutoTier,
  PRICE_UNITS,
  readStyle,
  tierLabel,
  tierThresholds,
  unreachableTiers,
  valueLists,
  type CurrencyStatus,
  type FilterBlock,
  type FilterDocument,
  type ParentTier,
  type PriceUnit,
  type TierMove,
  type TierPlace,
  type TierPrice,
  type TierPicks,
  type TierPrices,
  type ValueList,
} from '../../core/filter';
import type { MarketData, MarketItem } from '../../shared/filter-designer-ipc';
import { autoUpdateRow, type AutoUpdateHost } from './auto-update-view';
import { h, itemLabel } from './preview';

/** What the tab needs from the designer. */
export interface CurrencyHost {
  doc(): FilterDocument | null;
  /** Goes up on every edit, so derived data can be cached. */
  version(): number;
  /** Runs an edit as one undo step and redraws. */
  edit(change: (doc: FilterDocument) => void): void;
  status(message: string, warn?: boolean): void;
  /** The trade site's art for an item, if the designer has it. */
  icon(name: string): HTMLImageElement | null;
  /** Shows the item in the inspector, staying on this tab. */
  select(name: string): void;
  selected(): string | undefined;
  /** Redraws the middle column. */
  rerender(): void;
  /** The open filter's automatic price updates. */
  autoUpdate: AutoUpdateHost;
}

const PRICES_KEY = 'fd.cx.tierPrices';
/** Before tiers had a currency: plain exalted amounts for S to D. */
const OLD_THRESHOLDS_KEY = 'fd.cx.thresholds';

function loadTierPrices(): TierPrices {
  const out: TierPrices = { ...DEFAULT_TIER_PRICES };
  try {
    const saved = JSON.parse(localStorage.getItem(PRICES_KEY) ?? 'null') as Record<string, unknown> | null;
    if (saved) return readTierPrices(saved);
    const old = JSON.parse(localStorage.getItem(OLD_THRESHOLDS_KEY) ?? '{}') as Record<string, unknown>;
    for (const k of PARENT_TIERS) {
      const v = old[k];
      if (k !== 'e' && typeof v === 'number' && v >= 0) out[k] = { amount: v, unit: 'exalted' };
    }
  } catch {
    // Unreadable: the defaults.
  }
  return out;
}

function saveTierPrices(): void {
  localStorage.setItem(PRICES_KEY, JSON.stringify(view.prices));
  localStorage.removeItem(OLD_THRESHOLDS_KEY);
  picksChanged();
}

/** A remembered list of names. */
function loadNames(key: string): Set<string> {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

const KEEP_KEY = 'fd.cx.keep';
const KEEP_UNIQUES_KEY = 'fd.cx.keepUniques';

const view = {
  data: undefined as MarketData | undefined,
  loading: false,
  /** "all" or an exchange category (poe.ninja type). Remembered. */
  category: localStorage.getItem('fd.cx.category') || 'all',
  query: '',
  /** Each tier's minimum price, in the currency picked for it. Remembered. */
  prices: loadTierPrices(),
  /** Items auto-tiering leaves alone. Remembered. */
  keep: loadNames(KEEP_KEY),
  /** Unique bases re-tiering leaves alone. Remembered. */
  keepUniques: loadNames(KEEP_UNIQUES_KEY),
};

let picksChanged = (): void => undefined;

/** Calls back whenever a tier price or a lock changes: the automatic updates go by them too. */
export function onTierPicksChanged(changed: () => void): void {
  picksChanged = changed;
}

/** Everything the player set for tiering by price. */
export function tierPicks(): TierPicks {
  return { prices: view.prices, keep: [...view.keep], keepUniques: [...view.keepUniques] };
}

/** Locks an item in its tier, or lets re-tiering by price move it again (the caller redraws). */
export function keepItem(name: string, keep: boolean): void {
  if (keep) view.keep.add(name);
  else view.keep.delete(name);
  localStorage.setItem(KEEP_KEY, JSON.stringify([...view.keep]));
  picksChanged();
}

/** Unique bases locked in their tier. */
export function keptUniques(): ReadonlySet<string> {
  return view.keepUniques;
}

/** The same for a unique base. */
export function keepUnique(base: string, keep: boolean): void {
  if (keep) view.keepUniques.add(base);
  else view.keepUniques.delete(base);
  localStorage.setItem(KEEP_UNIQUES_KEY, JSON.stringify([...view.keepUniques]));
  picksChanged();
}

/** Each tier's minimum price. The simple mode's Prices page edits the same ones. */
export function tierPrices(): TierPrices {
  return view.prices;
}

/** Sets one tier's minimum price and remembers it (the caller redraws). */
export function setTierPrice(tier: ParentTier, price: TierPrice): void {
  view.prices = { ...view.prices, [tier]: price };
  saveTierPrices();
}

/** Back to the default tier prices (the caller redraws). */
export function resetTierPrices(): void {
  view.prices = { ...DEFAULT_TIER_PRICES };
  localStorage.removeItem(PRICES_KEY);
  localStorage.removeItem(OLD_THRESHOLDS_KEY);
  picksChanged();
}

/** Number of Currency Exchange items, once prices have loaded (for the sidebar). */
export function marketCount(): number | undefined {
  return view.data?.items.length || undefined;
}

/** Loads prices (once, or again with `refresh`) and redraws when they arrive. */
export function loadMarket(host: CurrencyHost, refresh = false): void {
  if (view.loading) return;
  view.loading = true;
  host.rerender();
  window.filterDesigner
    .market(refresh)
    .then((data) => {
      view.data = data;
      if (data.warning) host.status(data.warning, true);
    })
    .catch((err: Error) => {
      view.data = { items: view.data?.items ?? [], source: view.data?.source ?? 'poe.ninja', warning: `Couldn't load prices: ${err.message}` };
    })
    .finally(() => {
      view.loading = false;
      host.rerender();
    });
}

// ---------------------------------------------------------------------------
// Derived data, cached per filter version

interface Derived {
  doc: FilterDocument;
  version: number;
  data: MarketData;
  lists: Map<string, ValueList>;
  status: Map<string, CurrencyStatus>;
}
let derived: Derived | undefined;

function derive(host: CurrencyHost, doc: FilterDocument, data: MarketData): Derived {
  const version = host.version();
  if (derived && derived.doc === doc && derived.version === version && derived.data === data) return derived;
  const lists = valueLists(doc);
  const status = new Map<string, CurrencyStatus>();
  for (const item of data.items) if (!status.has(item.name)) status.set(item.name, currencyStatus(doc, item.name, item.type, lists));
  return (derived = { doc, version, data, lists, status });
}

interface Plan {
  moves: TierMove[];
  byName: Map<string, TierMove>;
  /** False when today's prices lack a rate a tier's currency needs: nothing is planned. */
  priced: boolean;
}
let planned: (Plan & { derived: Derived; key: string }) | undefined;

function plan(d: Derived): Plan {
  const key = JSON.stringify([view.prices, [...view.keep]]);
  if (planned && planned.derived === d && planned.key === key) return planned;
  const thresholds = tierThresholds(view.prices, d.data);
  const moves = thresholds ? planAutoTier(d.doc, d.data.items, thresholds, view.keep) : [];
  planned = { derived: d, key, moves, byName: new Map(moves.map((m) => [m.name, m])), priced: !!thresholds };
  return planned;
}

/**
 * For the simple mode's Prices page: the prices (loading them the first
 * time) and what auto-tiering every item with the saved thresholds would move.
 */
export function priceSummary(host: CurrencyHost): { loading: boolean; data?: MarketData; moves: TierMove[] } {
  if (!view.data && !view.loading) loadMarket(host);
  const doc = host.doc();
  if (!view.data?.items.length || !doc) return { loading: view.loading, data: view.data, moves: [] };
  return { loading: view.loading, data: view.data, moves: plan(derive(host, doc, view.data)).moves };
}

/** Exalted orbs to a divine orb in today's prices (loading them the first time); undefined until they arrive. */
export function exaltedPerDivine(host: CurrencyHost): number | undefined {
  if (!view.data && !view.loading) loadMarket(host);
  return view.data?.exaltedPerDivine;
}

/** Currency Exchange prices (loading them the first time); undefined until they arrive. */
export function marketData(host: CurrencyHost): MarketData | undefined {
  if (!view.data && !view.loading) loadMarket(host);
  return view.data;
}

/** Items listed with the current category and filter text, most valuable first. */
function shownItems(data: MarketData): MarketItem[] {
  const q = view.query.trim().toLowerCase();
  return data.items
    .filter((i) => (view.category === 'all' || i.type === view.category) && (!q || i.name.toLowerCase().includes(q)))
    .sort((a, b) => b.exalted - a.exalted);
}

// ---------------------------------------------------------------------------
// Formatting

export function formatExalted(value: number): string {
  if (value >= 100) return Math.round(value).toLocaleString('en');
  if (value >= 10) return value.toFixed(0);
  if (value >= 1) return value.toFixed(1).replace(/\.0$/, '');
  if (value >= 0.1) return value.toFixed(2).replace(/0$/, '');
  return Number(value.toPrecision(2)).toString();
}

export function divinesText(value: number, perDivine?: number): string | undefined {
  if (!perDivine || value < perDivine * 0.5) return undefined;
  const div = value / perDivine;
  return `${div >= 10 ? Math.round(div).toLocaleString('en') : div.toFixed(1).replace(/\.0$/, '')} div`;
}

export function pricesAge(at?: number): string {
  if (!at) return '';
  const min = Math.round((Date.now() - at) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
}

const LETTER = (t: ParentTier) => t.toUpperCase();
const PLACE = (t: TierPlace) => (t === 'hide' ? 'Hide' : t.toUpperCase());
/** Higher is lower down: S 0 … E 5, then the Hide rule. */
const rank = (t: TierPlace) => (t === 'hide' ? PARENT_TIERS.length : PARENT_TIERS.indexOf(t));
const unitShort = (unit: PriceUnit) => PRICE_UNITS.find((u) => u.unit === unit)!.short;

function amountText(amount: number): string {
  return Number(amount.toPrecision(4)).toString();
}

// ---------------------------------------------------------------------------
// Rendering

export function renderCurrencyView(main: HTMLElement, host: CurrencyHost): void {
  const doc = host.doc();
  const data = view.data;
  if (!data && !view.loading) loadMarket(host);

  const refresh = h('button', { class: 'btn ghost', id: 'cx-refresh', title: 'Load prices again', onclick: () => loadMarket(host, true) }, view.loading ? 'Loading…' : 'Refresh');
  (refresh as HTMLButtonElement).disabled = view.loading;
  const facts = data?.items.length
    ? [
        `${data.items.length} items`,
        data.league,
        data.exaltedPerDivine ? `1 div = ${Math.round(data.exaltedPerDivine)} ex` : '',
        `${data.source} · ${pricesAge(data.pricedAt)}`,
      ].filter(Boolean).join(' · ')
    : '';
  main.append(h('div', { class: 'tiers-head' }, h('h1', {}, 'Currency'), h('span', { class: 'muted', id: 'cx-facts' }, facts), h('span', { class: 'cx-spacer' }), refresh));

  if (!data) {
    main.append(h('div', { class: 'empty' }, 'Loading Currency Exchange prices…'));
    return;
  }
  if (!data.items.length) {
    main.append(h('div', { class: 'cx-banner warn', id: 'cx-warning' }, data.warning ?? 'No prices yet.'));
    return;
  }
  if (data.warning) main.append(h('div', { class: 'cx-banner warn', id: 'cx-warning' }, data.warning));
  if (!doc) return;

  const d = derive(host, doc, data);
  const items = shownItems(data);
  const planNow = plan(d);
  const { byName } = planNow;
  const scoped = items.map((i) => byName.get(i.name)).filter((m): m is TierMove => !!m);

  main.append(categoryBar(data, host), autoPanel(d, scoped, planNow.priced, host));
  const off = offTiersNote(d, new Set(items.map((i) => d.status.get(i.name)?.list)), host);
  if (off) main.append(off);

  const table = h('div', { class: 'cx-table', id: 'cx-table' });
  main.append(table);
  if (!items.length) {
    table.append(h('div', { class: 'empty small' }, 'No item matches.'));
    return;
  }
  const groups = view.category === 'all' ? EXCHANGE_CATEGORIES.map((c) => c.type) : [view.category];
  // Types poe.ninja adds later still get listed, after the known ones.
  for (const t of new Set(items.map((i) => i.type))) if (!groups.includes(t)) groups.push(t);
  for (const type of groups) {
    const rows = items.filter((i) => i.type === type);
    if (!rows.length) continue;
    if (view.category === 'all') table.append(h('h3', { class: 'list-head cx-group' }, `${exchangeCategoryLabel(type)} · ${rows.length}`));
    for (const item of rows) table.append(itemRow(item, d, byName.get(item.name), host));
  }
}

function categoryBar(data: MarketData, host: CurrencyHost): HTMLElement {
  const counts = new Map<string, number>();
  for (const i of data.items) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
  const types = [...EXCHANGE_CATEGORIES.map((c) => c.type).filter((t) => counts.has(t)), ...[...counts.keys()].filter((t) => !EXCHANGE_CATEGORIES.some((c) => c.type === t))];
  const pick = (type: string) => {
    view.category = type;
    localStorage.setItem('fd.cx.category', type);
    host.rerender();
  };
  const chip = (type: string, label: string, count: number) =>
    h('button', { class: `cx-cat${view.category === type ? ' active' : ''}`, 'data-type': type, onclick: () => pick(type) }, label, h('span', { class: 'category-count' }, String(count)));
  const search = h('input', { type: 'search', id: 'cx-search', placeholder: 'Filter', value: view.query, autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
  search.addEventListener('input', () => {
    view.query = search.value;
    host.rerender();
    const again = document.getElementById('cx-search') as HTMLInputElement | null;
    again?.focus();
    again?.setSelectionRange(again.value.length, again.value.length);
  });
  return h(
    'div',
    { class: 'cx-cats', id: 'cx-cats' },
    chip('all', 'All', data.items.length),
    ...types.map((t) => chip(t, exchangeCategoryLabel(t), counts.get(t)!)),
    search,
  );
}

/** The art for a currency, from the designer or from the prices. */
function unitIcon(unit: PriceUnit, host: CurrencyHost): HTMLElement | null {
  const name = PRICE_UNITS.find((u) => u.unit === unit)!.item;
  const own = host.icon(name);
  if (own) {
    own.classList.add('cx-unit-icon');
    return own;
  }
  const src = view.data?.items.find((i) => i.name === name)?.icon;
  return src ? h('img', { class: 'item-icon cx-unit-icon', src, alt: '' }) : null;
}

/** Each tier's minimum price (an amount and a currency), what auto-tiering would change in the listed items, and the button that does it. */
function autoPanel(d: Derived, scoped: TierMove[], priced: boolean, host: CurrencyHost): HTMLElement {
  const panel = h('section', { class: 'overrides cx-auto', id: 'cx-auto' });
  const hidden = scoped.filter((m) => m.to === 'hide').length;
  const added = scoped.filter((m) => !m.from && m.to !== 'hide').length;
  const up = scoped.filter((m) => m.from && rank(m.to) < rank(m.from)).length;
  const down = scoped.length - up - added - hidden;
  panel.append(
    h(
      'div',
      { class: 'overrides-head' },
      h('h2', {}, 'Auto-tier by value'),
      h('span', { class: 'muted', title: 'Items only move between S to E inside their own tier list, or into its Hide rule. Tiers stay on or off as they are.' }, 'Price each tier needs, in the currency you pick'),
    ),
  );
  const thresholds = tierThresholds(view.prices, d.data);
  const unreachable = thresholds ? unreachableTiers(thresholds) : new Set<ParentTier>();
  const row = h('div', { class: 'cx-thresholds' });
  const setPrice = (k: ParentTier, amount: number, unit: PriceUnit) => {
    setTierPrice(k, { amount, unit });
    host.rerender();
  };
  for (const k of PARENT_TIERS) {
    const price = view.prices[k];
    const input = h('input', { type: 'number', min: '0', step: 'any', id: `cx-min-${k}`, value: amountText(price.amount) }) as HTMLInputElement;
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (!(v >= 0) || input.value.trim() === '') {
        input.value = amountText(view.prices[k].amount);
        return;
      }
      setPrice(k, v, view.prices[k].unit);
    });
    const unit = h('select', { class: 'cx-unit', id: `cx-unit-${k}`, title: 'Currency' }) as HTMLSelectElement;
    for (const u of PRICE_UNITS) unit.append(h('option', { value: u.unit, selected: u.unit === price.unit }, u.short));
    unit.addEventListener('change', () => {
      if (isPriceUnit(unit.value)) setPrice(k, view.prices[k].amount, unit.value);
    });
    const per = exaltedPer(price.unit, d.data);
    const inEx = price.unit !== 'exalted' && per !== undefined && price.amount > 0 ? `≈ ${formatExalted(price.amount * per)} ex` : '';
    const what = k === 'e'
      ? 'E tier: everything cheaper than D, down to this price. Cheaper still goes to the tier list\'s Hide rule. 0: no minimum.'
      : `${LETTER(k)} tier: worth at least this much`;
    const bad = unreachable.has(k);
    row.append(
      h(
        'label',
        {
          class: `cx-min tier-${k}${bad ? ' bad' : ''}`,
          title: bad ? `${what}. With these prices nothing lands in ${LETTER(k)}: a tier above it needs no more${k === 'e' ? '' : ', or E\'s minimum is as high'}.` : what,
        },
        h('span', { class: 'tier-letter' }, LETTER(k)),
        '≥',
        input,
        unitIcon(price.unit, host),
        unit,
        h('span', { class: 'cx-in-ex' }, inEx),
      ),
    );
  }
  const reset = h(
    'button',
    { class: 'btn ghost', id: 'cx-reset', title: `Back to ${PARENT_TIERS.map((k) => `${LETTER(k)} ${amountText(DEFAULT_TIER_PRICES[k].amount)} ${unitShort(DEFAULT_TIER_PRICES[k].unit)}`).join(', ')}` },
    'Reset',
  );
  reset.addEventListener('click', () => {
    resetTierPrices();
    host.rerender();
  });
  panel.append(row);
  if (view.prices.e.amount > 0) {
    panel.append(
      h(
        'div',
        { class: 'muted cx-floor', id: 'cx-floor' },
        `Items worth less than ${amountText(view.prices.e.amount)} ${unitShort(view.prices.e.unit)} go to their list's Hide rule (where it has one), and come back when their price rises.`,
      ),
    );
  }

  const apply = h('button', { class: 'btn primary', id: 'cx-apply' }, scoped.length ? `Apply ${scoped.length} change${scoped.length === 1 ? '' : 's'}` : 'Nothing to change') as HTMLButtonElement;
  apply.disabled = !scoped.length;
  apply.addEventListener('click', () => {
    let result = { moved: 0, added: 0, hidden: 0 };
    host.edit((doc) => (result = applyAutoTier(doc, scoped)));
    const parts = [
      result.moved && `moved ${result.moved} item${result.moved === 1 ? '' : 's'}`,
      result.added && `added ${result.added} new to the filter`,
    ].filter(Boolean);
    const hid = result.hidden ? ` (${result.hidden} of them hidden)` : '';
    host.status(`Auto-tier ${parts.join(' and ')}${hid}. Undo with Ctrl+Z; Save to keep it.`);
  });
  const summary = !priced
    ? 'Today\'s prices have no chaos or divine rate, so tiers priced in them can\'t be worked out.'
    : scoped.length
      ? [up && `${up} up`, down && `${down} down`, added && `${added} new`, hidden && `${hidden} to hide`].filter(Boolean).join(', ')
      : 'Every listed item is in its tier.';
  panel.append(
    h(
      'div',
      { class: 'cx-apply-row' },
      h('span', { class: `muted${priced ? '' : ' warn'}`, id: 'cx-summary', title: view.category === 'all' && !view.query ? 'Every item' : 'Only the items listed below' }, summary),
      view.keep.size ? h('span', { class: 'muted', title: [...view.keep].join(', ') }, `· ${view.keep.size} kept`) : null,
      h('span', { class: 'cx-spacer' }),
      reset,
      apply,
    ),
    autoUpdateRow(host.autoUpdate),
  );
  return panel;
}

/**
 * Tiers that are off between or above tiers that are on, yet name items:
 * those items show only through a catch-all rule, if at all. Only lists of
 * the items listed are mentioned.
 */
function offTiersNote(d: Derived, shownLists: Set<string | undefined>, host: CurrencyHost): HTMLElement | null {
  const off: [ValueList, ParentTier, FilterBlock][] = [];
  for (const list of d.lists.values()) {
    if (!shownLists.has(list.key)) continue;
    for (const [letter, block] of list.tiers) {
      if (!block.enabled && !list.usable.has(letter) && baseTypes(block).length) off.push([list, letter, block]);
    }
  }
  if (!off.length) return null;
  return h(
    'div',
    { class: 'cx-banner', id: 'cx-off' },
    ...off.map(([list, letter, block]) => {
      const n = baseTypes(block).length;
      const button = h('button', { class: 'btn ghost', 'data-list': list.key, 'data-tier': letter }, 'Switch on');
      button.addEventListener('click', () => {
        host.edit(() => (block.enabled = true));
        host.status(`${categoryLabel(list.key)} ${LETTER(letter)} is on again.`);
      });
      return h(
        'div',
        { class: 'cx-off-row' },
        h('span', {}, `${categoryLabel(list.key)} ${LETTER(letter)} is switched off: its ${n} item${n === 1 ? ' doesn\'t' : 's don\'t'} show by their tier, and auto-tier puts items worth ${LETTER(letter)} in the next tier down.`),
        button,
      );
    }),
  );
}

function itemRow(item: MarketItem, d: Derived, move: TierMove | undefined, host: CurrencyHost): HTMLElement {
  const st = d.status.get(item.name)!;
  const shown = st.shownBy;
  const look = shown ? itemLabel(readStyle(shown), item.name, shown.enabled ? shown.visibility : 'Off', 0.34) : itemLabel({}, item.name, 'Show', 0.34);
  if (!shown) look.classList.add('cx-unlisted');
  look.title = st.override
    ? `Your override from the Items page decides how it looks${st.override.visibility === 'Hide' ? ' (hidden)' : ''}, whatever its tier`
    : shown ? `Shown by ${categoryLabel(categoryKey(shown))} · ${tierLabel(shown)}${shown.visibility === 'Hide' ? ' (hidden)' : ''}` : 'No rule names it: a general rule decides how it shows';
  const art = host.icon(item.name) ?? (item.icon ? (h('img', { class: 'item-icon', src: item.icon, alt: '', loading: 'lazy' }) as HTMLImageElement) : h('span', { class: 'item-icon placeholder' }, item.name[0] ?? '?'));
  const div = divinesText(item.exalted, view.data?.exaltedPerDivine);
  const kept = view.keep.has(item.name);
  const keep = h('button', { class: `cx-keep${kept ? ' on' : ''}`, title: kept ? 'Kept where it is: auto-tier leaves it alone. Click to let it move.' : 'Keep it where it is when auto-tiering' }, kept ? '🔒' : '🔓');
  keep.addEventListener('click', (e) => {
    e.stopPropagation();
    keepItem(item.name, !kept);
    host.rerender();
  });
  return h(
    'div',
    { class: `cx-row${host.selected() === item.name ? ' active' : ''}`, 'data-item': item.name },
    art,
    h('button', { class: 'cx-name', onclick: () => host.select(item.name) }, look, st.override ? h('span', { class: 'cx-override-mark', title: 'Your override from the Items page' }, 'yours') : null),
    h('span', { class: 'cx-value', title: `${item.exalted.toPrecision(4)} ex each${item.change !== undefined ? ` · ${item.change > 0 ? '+' : ''}${Math.round(item.change)}% this week` : ''}` }, `${formatExalted(item.exalted)} ex`, div ? h('span', { class: 'cx-div' }, div) : null),
    tierControl(item, st, d, host),
    move ? planBadge(move) : h('span', {}),
    keep,
  );
}

function planBadge(move: TierMove): HTMLElement {
  const up = !move.from || rank(move.to) < rank(move.from);
  const to = move.to === 'hide' ? 'its Hide rule (cheaper than E\'s minimum)' : PLACE(move.to);
  return h(
    'span',
    { class: `cx-to tier-${move.to}`, title: move.from ? `Auto-tier moves it from ${PLACE(move.from)} to ${to}` : `Auto-tier adds it to ${to}` },
    h('span', { class: 'cx-arrow' }, move.to === 'hide' ? '▼' : move.from ? (up ? '▲' : '▼') : '+'),
    move.to === 'hide' ? h('span', { class: 'tier-letter cx-hide-mark' }, '✕') : h('span', { class: 'tier-letter' }, LETTER(move.to)),
  );
}

/** The item's tier in its list, as a picker that moves it. */
function tierControl(item: MarketItem, st: CurrencyStatus, d: Derived, host: CurrencyHost): HTMLElement {
  if (st.fixed === 'other') {
    const where = st.shownBy ? categoryLabel(categoryKey(st.shownBy)) : exchangeCategoryLabel(item.type);
    return h('span', { class: 'cx-fixed', title: `Tiered by ${where} (gem level, stack size…), not by value` }, item.type === 'UncutGems' ? 'by level' : where);
  }
  const list = st.list ? d.lists.get(st.list) : undefined;
  if (!list) return h('span', { class: 'cx-fixed', title: 'This filter has no tier list for these' }, '—');
  const select = h('select', { class: `cx-tier${st.tier ? ` tier-${st.tier}` : st.hidden ? ' tier-hide' : ''}`, title: categoryLabel(list.key) }) as HTMLSelectElement;
  if (!st.tier && !st.hidden) {
    // Not in the list yet, but shown by its own rule (the logbook's class rule): name that rule.
    const label = st.rule ? tierLabel(st.rule) : st.shownBy ? tierLabel(st.shownBy) : 'Not in filter';
    select.append(h('option', { value: '', selected: true }, label));
  }
  for (const letter of PARENT_TIERS) {
    const block = list.tiers.get(letter);
    if (!block) continue;
    const note = block.enabled ? '' : isHiddenTier(list, letter) ? ' (hidden)' : isEmptiedTier(list, letter) ? ' (empty)' : ' (off)';
    select.append(h('option', { value: letter, selected: st.tier === letter }, `${LETTER(letter)}${note}`));
  }
  const hide = list.hideFallback;
  if (hide) select.append(h('option', { value: 'hide', selected: !!st.hidden, title: `Hidden by the list's Hide rule (${tierLabel(hide)})` }, 'Hide'));
  select.addEventListener('change', () => {
    // The next automatic update would undo a pick by hand, so it locks the item.
    const locked = host.autoUpdate.on() ? ' Locked, so price updates leave it there.' : '';
    if (select.value === 'hide' && hide) {
      if (locked) keepItem(item.name, true);
      host.edit((doc) => moveToTier(doc, item.name, hide));
      host.status(`${item.name} is hidden now (${categoryLabel(list.key)} · ${tierLabel(hide)}).${locked}`);
      return;
    }
    const letter = select.value as ParentTier;
    const target = list.tiers.get(letter);
    if (!target) return;
    if (locked) keepItem(item.name, true);
    const hiddenTier = isHiddenTier(list, letter);
    const off = !target.enabled && !hiddenTier && !isEmptiedTier(list, letter);
    host.edit((doc) => moveToTier(doc, item.name, target));
    host.status(
      off
        ? `Moved ${item.name} to ${categoryLabel(list.key)} ${LETTER(letter)}, which is switched off, so it won't show by its tier.`
        : `Moved ${item.name} to ${categoryLabel(list.key)} ${LETTER(letter)}${hiddenTier ? ' (hidden at this strictness)' : ''}.${locked}`,
      off,
    );
  });
  const wrap = h('span', { class: 'cx-tier-cell' }, select);
  const rule = st.rule;
  if (rule && st.tier && !rule.enabled && !isHiddenTier(list, st.tier)) {
    wrap.append(h('span', { class: 'cx-warn', title: `${categoryLabel(list.key)} ${LETTER(st.tier)} is switched off, so this item isn't shown by its tier` }, '⚠'));
  }
  return wrap;
}
