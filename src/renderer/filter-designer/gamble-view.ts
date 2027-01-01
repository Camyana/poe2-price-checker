import {
  breakEven,
  countedOdds,
  DEFAULT_GAMBLE_MIN,
  exaltedPer,
  gambleBases,
  gambleChange,
  gambleMinimum,
  gambleRule,
  gambles,
  gambleSettings,
  isPriceUnit,
  ownGambleBases,
  pickGamble,
  PRICE_UNITS,
  removeGambleRule,
  setGambles,
  updateGambles,
  baseTypes,
  type ChanceCount,
  type FilterDocument,
  type Gamble,
  type GamblePrize,
  type GambleSettings,
  type TierPrice,
} from '../../core/filter';
import type { MarketData, UniqueData } from '../../shared/filter-designer-ipc';
import { keepPlace } from './chase-view';
import { divinesText, formatExalted } from './currency-view';
import { icon } from './icons';
import { h, ruleLabel } from './preview';

/**
 * "Gamble": plain bases worth an Orb of Chance, the unique each is gambled
 * for, what that is worth and how often it has been seen to work; and the
 * price from which such bases show in the filter (core/filter/gambles.ts).
 * A page of its own in Simple mode and in the Advanced editor.
 */
export interface GambleHost {
  doc(): FilterDocument | null;
  /** Runs a change as one undo step and redraws. */
  edit(change: (doc: FilterDocument) => void): void;
  status(message: string, warn?: boolean): void;
  /** poe.ninja's unique prices; undefined until they first load. */
  uniques(): UniqueData | undefined;
  /** Currency Exchange prices; undefined until they first load. */
  market(): MarketData | undefined;
  rerender(): void;
}

const MIN_KEY = 'fd.gamble.min';
const ORB = 'Orb of Chance';
/** Rows before "Show all". */
const SHOWN = 15;

/** The price picked last, for a filter that doesn't show gambles yet. */
function savedMin(): TierPrice {
  try {
    const saved = JSON.parse(localStorage.getItem(MIN_KEY) ?? 'null') as Partial<TierPrice> | null;
    if (saved && typeof saved.amount === 'number' && saved.amount >= 0 && isPriceUnit(saved.unit)) return { amount: saved.amount, unit: saved.unit };
  } catch {
    // Unreadable: the default.
  }
  return { ...DEFAULT_GAMBLE_MIN };
}

const ui = { min: savedMin(), query: '', all: false };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "1 in 3,500": no more digits than a count of a few thousand orbs can back. */
function oneIn(n: number): string {
  if (n < 1.05) return 'every time';
  const digits = n >= 1000 ? 2 : 3;
  return `1 in ${Number(n.toPrecision(digits)).toLocaleString('en', { maximumFractionDigits: n < 10 ? 1 : 0 })}`;
}

const hitsText = (c: ChanceCount) => `${c.hits || 'no'} ${c.hits === 1 ? 'hit' : 'hits'} in ${c.orbs.toLocaleString('en')} orbs`;

function chanceText(c: ChanceCount): string {
  const { oneIn: n, atBest } = countedOdds(c);
  return atBest ? `Under ${oneIn(n)}` : oneIn(n);
}

/** A price in divines as the other pages write it: div from half of one, else ex. */
function worth(value: number, exPerDiv?: number): string {
  if (!exPerDiv) return `${Number(value.toPrecision(2))} div`;
  return divinesText(value * exPerDiv, exPerDiv) ?? `${formatExalted(value * exPerDiv)} ex`;
}

/** The page's cards, in order. */
export function gambleCards(host: GambleHost): HTMLElement[] {
  const doc = host.doc();
  if (!doc) return [];
  const uniques = host.uniques();
  const market = host.market();
  if (!uniques || !market) return [h('div', { class: 'gm' }, h('div', { class: 's-loading' }, icon('refresh', 22), 'Loading prices…'))];
  const list = gambles(uniques.prices);
  if (!list.length) return [h('div', { class: 'gm' }, h('p', { class: 'gm-note' }, "Couldn't get prices from poe.ninja. Try again in a few minutes."))];
  return [filterCard(host, doc, list, market), listCard(host, doc, list, market)];
}

// ---------------------------------------------------------------------------
// The filter: on or off, and from what price

function filterCard(host: GambleHost, doc: FilterDocument, list: Gamble[], market: MarketData): HTMLElement {
  const rule = gambleRule(doc);
  const settings: GambleSettings = rule ? gambleSettings(rule) : { min: ui.min, always: [], never: [] };
  const minimum = gambleMinimum(settings.min, market);

  const apply = (from: Element, next: GambleSettings, say: (n: number) => string) => {
    let done = false;
    let n = 0;
    keepPlace(from, () => host.edit((d) => {
      const made = setGambles(d, list, next, market);
      done = !!made;
      n = made ? baseTypes(made).length : 0;
    }));
    if (done) host.status(say(n));
    else host.status("Today's prices have no rate for that currency. Pick another.", true);
  };

  const on = h('input', { type: 'checkbox', id: 'gamble-on', checked: !!rule, 'aria-label': 'Show gamble bases in the filter', 'data-place': 'on' }) as HTMLInputElement;
  on.addEventListener('change', () => {
    if (!on.checked) {
      keepPlace(on, () => host.edit((d) => removeGambleRule(d)));
      host.status('Gamble bases are out of the filter again. Save to keep it.');
      return;
    }
    apply(on, settings, (n) => (n ? `${plural(n, 'gamble base')} will stand out. Save to see them in game.` : 'No base is worth that much right now, so nothing shows yet.'));
    if (!gambleRule(host.doc()!)) on.checked = false;
  });

  const setMin = (min: TierPrice, from: Element) => {
    ui.min = min;
    localStorage.setItem(MIN_KEY, JSON.stringify(min));
    if (rule) apply(from, { ...settings, min }, (n) => `Gamble bases now show from ${min.amount} ${PRICE_UNITS.find((u) => u.unit === min.unit)!.short}: ${plural(n, 'base')}.`);
    else keepPlace(from, () => host.rerender());
  };
  const amount = h('input', {
    type: 'number', min: '0', step: 'any', class: 's-tierprice-amount', id: 'gamble-min', 'data-place': 'min',
    'aria-label': 'Worth at least', value: String(settings.min.amount),
  }) as HTMLInputElement;
  amount.addEventListener('change', () => {
    const v = Number(amount.value);
    if (amount.value.trim() === '' || !(v >= 0)) amount.value = String(settings.min.amount);
    else setMin({ amount: v, unit: settings.min.unit }, amount);
  });
  const units = h('div', { class: 's-seg s-seg-sm', role: 'group', 'aria-label': 'Currency' });
  for (const u of PRICE_UNITS) {
    const active = u.unit === settings.min.unit;
    units.append(
      h('button', {
        class: `s-seg-btn${active ? ' active' : ''}`,
        'data-unit': u.unit,
        'data-place': `unit:${u.unit}`,
        'aria-pressed': active ? 'true' : 'false',
        onclick: (e) => {
          if (!active) setMin({ amount: settings.min.amount, unit: u.unit }, e.currentTarget as Element);
        },
      }, u.short),
    );
  }

  const now = rule ? baseTypes(rule) : [];
  const would = minimum === undefined ? 0 : gambleBases(list, settings, minimum).length;
  const picks = settings.always.length + settings.never.length;
  const state = minimum === undefined
    ? "Today's prices have no rate for this currency"
    : rule
      ? [`${plural(now.length, 'base')} in the filter`, picks ? `${plural(picks, 'pick')} of yours` : ''].filter(Boolean).join(' · ')
      : `${plural(would, 'base')} at this price`;

  const change = gambleChange(doc, list, market);
  const drift = change ? change.added.length + change.removed.length : 0;
  const update = drift
    ? h('button', {
        class: 'btn primary',
        id: 'gamble-update',
        title: [change!.added.length ? `In: ${change!.added.join(', ')}` : '', change!.removed.length ? `Out: ${change!.removed.join(', ')}` : ''].filter(Boolean).join('\n'),
        onclick: (e) => {
          keepPlace(e.currentTarget as Element, () => host.edit((d) => void updateGambles(d, host.uniques()?.prices ?? [], market)));
          host.status(`${plural(drift, 'gamble base')} changed by price. Save to keep it.`);
        },
      }, icon('wand', 16), `Update ${drift}`)
    : null;

  return h(
    'div',
    { class: 'gm gm-filter', id: 'gamble-filter' },
    h('label', { class: 'switch big' }, on, h('span', { class: 'slider' })),
    h(
      'div',
      { class: 'gm-filter-text' },
      h('label', { class: 'gm-title', for: 'gamble-on' }, 'Show gamble bases in the filter'),
      h('div', { class: 's-kicker', id: 'gamble-state' }, state),
    ),
    update,
    h('div', { class: 'gm-min' }, h('span', { class: 's-kicker' }, 'Worth at least'), amount, units),
  );
}

// ---------------------------------------------------------------------------
// The gambles, most valuable first

function listCard(host: GambleHost, doc: FilterDocument, list: Gamble[], market: MarketData): HTMLElement {
  const exPerDiv = market.exaltedPerDivine;
  const orbEx = market.items.find((i) => i.name === ORB)?.exalted;
  const divEx = exaltedPer('divine', market);
  const orb = orbEx && divEx ? orbEx / divEx : undefined;
  const rows = h('div', { class: 'gm-rows', id: 'gamble-list' });
  const more = h('button', { class: 'btn ghost s-link', id: 'gamble-all', 'data-place': 'all' });
  more.addEventListener('click', () => {
    ui.all = !ui.all;
    fill();
  });
  const fill = () => {
    const q = ui.query.trim().toLowerCase();
    const found = list
      .map((g, i) => [g, i + 1] as const)
      .filter(([g]) => !q || [g.base, g.target.name, ...g.others.map((o) => o.name), ...g.never.map((n) => n.name)].some((t) => t.toLowerCase().includes(q)));
    const shown = q || ui.all ? found : found.slice(0, SHOWN);
    rows.replaceChildren(...shown.map(([g, rank]) => row(host, doc, list, g, rank, market, orb, exPerDiv)));
    if (!found.length) rows.append(h('p', { class: 'gm-note' }, 'No gamble by that name.'));
    more.hidden = !!q || found.length <= SHOWN;
    more.textContent = ui.all ? 'Show fewer' : `Show all ${found.length}`;
  };
  const search = h('input', { type: 'search', class: 'gm-search', id: 'gamble-search', placeholder: 'Find a base or unique', autocomplete: 'off', spellcheck: 'false', value: ui.query }) as HTMLInputElement;
  search.addEventListener('input', () => {
    ui.query = search.value;
    fill();
  });
  fill();
  const orbText = orbEx ? `one Orb of Chance (${formatExalted(orbEx)} ex)` : 'one Orb of Chance';
  return h(
    'div',
    { class: 'gm', id: 'gamble-card' },
    h('div', { class: 'gm-head' }, h('div', { class: 's-sub' }, 'Most valuable gambles'), search),
    h(
      'div',
      { class: 'gm-row gm-cols', 'aria-hidden': 'true' },
      h('span', {}),
      h('span', {}),
      h('span', {}, 'Base and target'),
      h('span', {}, 'Worth'),
      h('span', {}, 'Chance per orb'),
      h('span', { class: 'gm-break' }, 'Pays if better than'),
      h('span', {}, 'Filter'),
    ),
    rows,
    more,
    h('p', { class: 'gm-note gm-note-short' }, "Use an Orb of Chance on the base: it becomes a unique, or it's gone. Chances are players' own counts."),
    h(
      'p',
      { class: 'gm-note gm-note-full' },
      `The orb makes a unique of the same base or destroys the item. GGG doesn't publish the odds: a chance here is players' own counts, and most uniques have none. "Pays if better than" is the odds that win back ${orbText} a try, on a base you picked up.`,
    ),
  );
}

const alsoText = (p: GamblePrize) => `${p.name}${p.count ? ` (${chanceText(p.count).toLowerCase()})` : ''}`;

function row(host: GambleHost, doc: FilterDocument, list: Gamble[], g: Gamble, rank: number, market: MarketData, orb?: number, exPerDiv?: number): HTMLElement {
  const { target } = g;
  const rule = gambleRule(doc);
  const inRule = !!rule && baseTypes(rule).includes(g.base);
  const own = ownGambleBases(doc).has(g.base);
  const notes = [
    g.others.length ? `Or ${g.others.map(alsoText).join(', ')}` : '',
    ...g.never.map((n) => (n.from === 'No longer drops' ? `Never ${n.name}: no longer drops` : `Never ${n.name}: only from ${n.from}`)),
  ].filter(Boolean);

  const settings = rule && gambleSettings(rule);
  const minimum = settings && gambleMinimum(settings.min, market);
  const pick = settings && minimum !== undefined
    ? h('button', {
        class: `s-chip gm-pick${inRule ? ' active' : ''}`,
        'data-gamble-pick': g.base,
        'data-place': `pick:${g.base}`,
        'aria-pressed': inRule ? 'true' : 'false',
        title: inRule
          ? `Take ${g.base} out of the gamble bases, whatever its price`
          : own
            ? `The filter's own chancing rule shows it. Click to make it one of your gamble bases too`
            : `Always show normal ${g.base}, whatever its price`,
        onclick: (e) => {
          keepPlace(e.currentTarget as Element, () => host.edit((d) => void setGambles(d, list, pickGamble(settings, g, minimum, !inRule), market)));
          host.status(inRule ? `${g.base} is out of your gamble bases${own ? ", but the filter's own chancing rule still shows it" : ''}.` : `${g.base} will stand out as a gamble.`);
        },
      }, icon(inRule || own ? 'check' : 'eyeOff', 14), inRule || own ? 'Shown' : 'Not shown')
    : h('span', { class: 's-kicker', title: own ? "The filter's own chancing rule shows this base" : 'Switch gamble bases on above to show it' }, own ? 'Shown by the filter' : '—');

  return h(
    'div',
    { class: `gm-row${inRule || own ? ' in-filter' : ''}`, 'data-gamble': g.base },
    h('span', { class: 'gm-rank' }, String(rank)),
    target.icon ? h('img', { class: 'item-icon', src: target.icon, alt: '', loading: 'lazy' }) : h('span', { class: 'item-icon placeholder' }, target.name[0] ?? '?'),
    h(
      'div',
      { class: 'gm-what' },
      h('div', { class: 'gm-turns' }, inRule ? ruleLabel(rule!, g.base, 'Show', 0.32) : h('span', { class: 'gm-base' }, g.base), icon('arrowRight', 14), h('span', { class: 's-unique-name' }, target.name)),
      notes.length ? h('div', { class: 's-kicker gm-also', title: notes.join('\n') }, notes.join(' · ')) : null,
    ),
    h('div', { class: 'gm-cell' }, h('strong', { class: 'gm-worth' }, worth(target.value, exPerDiv)), h('span', { class: `s-kicker${target.thin ? ' gm-thin' : ''}`, title: target.thin ? "Too few sellers to trust: the price limit doesn't count it" : '' }, target.thin ? `only ${target.listings} listed` : `${target.listings.toLocaleString('en')} listed`)),
    target.count
      ? h('div', { class: 'gm-cell', title: `Players' counts: ${target.count.when}. Collected by timesaver.gg.` }, h('strong', {}, chanceText(target.count)), h('span', { class: 's-kicker' }, hitsText(target.count)))
      : h('div', { class: 'gm-cell gm-unknown', title: 'No one has published a full count for this one' }, h('span', {}, 'Unknown'), h('span', { class: 's-kicker' }, 'no counts yet')),
    h('div', { class: 'gm-cell gm-break' }, h('span', {}, orb ? oneIn(breakEven(target.value, orb)) : '—')),
    pick,
  );
}
