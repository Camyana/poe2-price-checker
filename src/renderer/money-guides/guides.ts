/**
 * The money making guides page: a tier list of farms (S to C, plus market
 * extras) and, for each farm, a page laid out like the strategy sites do it:
 * variant tabs, a set-up card (waystone, tablets drawn as items, Atlas
 * master), the interactive Atlas trees (atlas-view.ts), short steps, loot
 * with live prices, trade searches and videos. Data, prices and trade
 * searches come from src/main/money-guides.ts over `window.moneyGuides`; the
 * guides themselves are src/core/farming/guides.ts.
 */
import { guideArt } from '../../core/farming/art';
import { resolveVariant } from '../../core/farming/guides';
import { tabletSearches } from '../../core/farming/tablet-search';
import type { PricedItem } from '../../core/farming/market';
import type {
  Combine,
  FarmGuide,
  GuideItem,
  GuideStep,
  GuideVideo,
  Rank,
  RankInfo,
  RatingKind,
  Ratings,
  Score,
  TabletPlan,
  Variant,
  WaystonePlan,
} from '../../core/farming/types';
import type { MoneyGuidesBridge, MoneyGuidesData, OpenResult, OpenWhere } from '../../shared/money-guides-ipc';
import { viewSwitch } from '../view-mode';
import { atlasPlanView } from './atlas-view';
import { masterCard } from './master-view';

declare global {
  interface Window {
    moneyGuides: MoneyGuidesBridge;
  }
}

const api = window.moneyGuides;
const $ = (id: string) => document.getElementById(id)!;
const main = $('main');
const nav = $('nav');
const search = $('search') as HTMLInputElement;

let data: MoneyGuidesData | undefined;
let current: string | null = localStorage.getItem('money-guides:current');
const variants: Record<string, string> = JSON.parse(localStorage.getItem('money-guides:variants') ?? '{}');
let openIn: OpenWhere = localStorage.getItem('money-guides:open-in') === 'app' ? 'app' : 'browser';
let situation: string | null = null;

/** Simple: farms as picture cards and short guides, steps first. Advanced: every table and search. */
const view = viewSwitch('guides', $('view-switch'), () => {
  if (!data) return;
  renderMarket();
  show(current);
});
const simple = () => view.mode === 'simple';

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

const RATINGS: { kind: RatingKind; label: string; words: string[] }[] = [
  { kind: 'profit', label: 'Profit', words: ['', 'Low', 'Fair', 'Good', 'Great', 'Excellent'] },
  { kind: 'investment', label: 'Investment', words: ['', 'None', 'Low', 'Medium', 'High', 'Very high'] },
  { kind: 'difficulty', label: 'Difficulty', words: ['', 'Easy', 'Moderate', 'Hard', 'Very hard', 'Extreme'] },
  { kind: 'attention', label: 'Management', words: ['', 'Low', 'Light', 'Medium', 'High', 'Very high'] },
];
const PROFIT_TYPE = { steady: 'Steady income', spiky: 'Big drops', mixed: 'Steady + big drops' } as const;
const SPEED = { slow: 'Slow', medium: 'Medium pace', fast: 'Fast' } as const;
const RISK = { low: 'Low risk', medium: 'Some risk', high: 'High risk' } as const;

function item(name: string): PricedItem {
  return data?.items[name] ?? { name };
}

function art(name: string): string | undefined {
  return item(name).icon ?? guideArt(name);
}

function icon(name: string, size: 'sm' | 'md' | 'lg' | 'xl' = 'md'): HTMLElement {
  const src = art(name);
  const frame = h(`span.icon.${size}`);
  const initial = () => h('span.icon-fallback', null, name.slice(0, 1));
  if (src) {
    const img = h('img', { src, alt: '', loading: 'lazy', draggable: 'false' });
    img.addEventListener('error', () => img.replaceWith(initial()));
    frame.append(img);
  } else frame.append(initial());
  return frame;
}

function number(n: number): string {
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

/** A price in divine shown as "4.2 div" from one divine up, else in exalts. */
function price(valueInDivine: number | undefined): HTMLElement | null {
  if (valueInDivine === undefined) return null;
  const perDiv = data?.exaltedPerDivine;
  const inDiv = valueInDivine >= 1 || !perDiv;
  const amount = inDiv ? valueInDivine : valueInDivine * perDiv!;
  const currency = inDiv ? 'Divine Orb' : 'Exalted Orb';
  const out = h('span.price', { title: `${number(amount)} ${inDiv ? 'Divine' : 'Exalted'} Orb${amount === 1 ? '' : 's'}` }, h('span.amount', null, number(amount)));
  const src = item(currency).icon;
  if (src) out.append(h('img.cur', { src, alt: '' }));
  out.append(h('span.unit', null, inDiv ? 'div' : 'ex'));
  return out;
}

function change(pct: number | undefined): HTMLElement | null {
  if (pct === undefined || !Number.isFinite(pct) || Math.abs(pct) < 1) return null;
  const up = pct > 0;
  return h(`span.change.${up ? 'up' : 'down'}`, { title: 'Price change over the last 7 days' }, `${up ? '▲' : '▼'} ${Math.round(Math.abs(pct))}%`);
}

function bar(kind: RatingKind, score: Score, withWords = true): HTMLElement {
  const r = RATINGS.find((x) => x.kind === kind)!;
  const segs = h('span.segs');
  for (let i = 1; i <= 5; i++) segs.append(h(`span.seg${i <= score ? '.on' : ''}`));
  return h(
    `div.rating.${kind}`,
    { title: `${r.label}: ${r.words[score]}` },
    h('span.rating-label', null, simple() && kind === 'investment' ? 'Cost' : r.label),
    segs,
    withWords ? h('span.rating-word', null, r.words[score]!) : null,
  );
}

function ratingBars(ratings: Ratings): HTMLElement {
  return h('div.ratings', null, ...RATINGS.filter((r) => !simple() || r.kind !== 'attention').map((r) => bar(r.kind, ratings[r.kind])));
}

function miniBars(ratings: Ratings, kinds: RatingKind[] = ['profit', 'investment', 'difficulty']): HTMLElement {
  const box = h('span.mini');
  for (const kind of kinds) {
    const r = RATINGS.find((x) => x.kind === kind)!;
    const pips = h(`span.mini-meter.${kind}`, { title: `${r.label}: ${r.words[ratings[kind]]}` });
    for (let i = 1; i <= 5; i++) pips.append(h(`span.pip${i <= ratings[kind] ? '.on' : ''}`));
    box.append(pips);
  }
  return box;
}

function rankInfo(rank: Rank): RankInfo {
  return data!.ranks.find((r) => r.id === rank)!;
}

function rankBadge(rank: Rank, size = ''): HTMLElement {
  return h(`span.rank.r-${rank}${size ? `.${size}` : ''}`, { title: rankInfo(rank).name }, rank === 'extra' ? '$' : rank);
}

let toastTimer: number | undefined;
function toast(text: string, kind: 'info' | 'ok' | 'warn' = 'info'): void {
  const t = $('toast');
  t.textContent = text;
  t.className = `toast show ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = 'toast'), 5000);
}

async function trade(run: () => Promise<OpenResult>, what: string): Promise<void> {
  toast(`Searching the trade site for ${what}...`);
  try {
    const res = await run();
    const place = openIn === 'app' && data?.market ? 'the Trade market page' : 'your browser';
    if (!res.ok) toast(res.message ?? 'The search failed.', 'warn');
    else if (res.message) toast(res.message, 'warn');
    else toast(`Opened in ${place}: ${res.total ?? 0} ${res.total === 1 ? 'result' : 'results'} for ${what}.`, 'ok');
  } catch (err) {
    toast(`The search failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
  }
}

function section(id: string, title: string, ...children: Child[]): HTMLElement {
  return h('section.block', { id: `s-${id}`, 'data-section': title }, h('h3.block-title', null, title), ...children);
}

// ---------------------------------------------------------------- sidebar

function matches(g: FarmGuide, q: string): boolean {
  if (!q) return true;
  const hay = [g.title, g.mechanic, g.summary, g.why, ...g.loot.map((i) => i.name), ...(g.buy ?? []).map((i) => i.name)].join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

function renderNav(): void {
  if (!data) return;
  const q = search.value.trim();
  nav.replaceChildren(
    h(`button.nav-home${current ? '' : '.active'}`, { click: () => show(null) }, h('span.nav-home-mark'), 'Farming tier list'),
  );
  for (const rank of data.ranks) {
    const guides = data.guides.filter((g) => g.rank === rank.id && matches(g, q));
    if (!guides.length) continue;
    const group = h(`section.nav-tier.r-${rank.id}`);
    group.append(h('header.nav-tier-head', null, rankBadge(rank.id), h('span.nav-tier-name', null, rank.name)));
    for (const g of guides) {
      group.append(
        h(
          `button.nav-guide${g.id === current ? '.active' : ''}`,
          { click: () => show(g.id), title: g.why },
          icon(g.icon, 'sm'),
          h('span.nav-text', null, h('span.nav-title', null, g.title), h('span.nav-mech', null, g.mechanic)),
          miniBars(g.ratings),
        ),
      );
    }
    nav.append(group);
  }
  if (q && !nav.querySelector('.nav-guide')) nav.append(h('p.nav-empty', null, `No guide mentions "${q}".`));
}

// ---------------------------------------------------------------- tier list

/** The most valuable thing a guide farms, by today's price. */
function topDrop(g: FarmGuide): GuideItem | undefined {
  const priced = g.loot.filter((i) => item(i.name).value !== undefined);
  return priced.find((i) => i.jackpot) ?? priced.sort((a, b) => item(b.name).value! - item(a.name).value!)[0];
}

function tierRow(g: FarmGuide): HTMLElement {
  const top = topDrop(g);
  const picked = situation ? data!.situations.find((s) => s.id === situation)?.picks.find((p) => p.guide === g.id) : undefined;
  const open = () => {
    if (picked?.variant) setVariant(g.id, picked.variant);
    show(g.id);
  };
  return h(
    `button.tier-row${situation ? (picked ? '.picked' : '.faded') : ''}`,
    { click: open, title: `Open the ${g.title} guide` },
    icon(g.icon, 'md'),
    h('span.tier-name', null, h('span.tier-title', null, g.title), h('span.tier-mech', null, g.mechanic)),
    h('span.tier-why', null, g.why),
    h('span.tier-bars', null, bar('profit', g.ratings.profit, false), bar('investment', g.ratings.investment, false), bar('difficulty', g.ratings.difficulty, false)),
    h(
      'span.tier-drop',
      null,
      top ? icon(top.name, 'sm') : null,
      top ? h('span.tier-drop-body', null, h('span.tier-drop-name', null, top.name), h('span.tier-drop-price', null, price(item(top.name).value), change(item(top.name).change))) : h('span.muted', null, 'no exchange price'),
    ),
    h('span.tier-go', null, '›'),
  );
}

/** Simple: one farm as a picture card. */
function farmCard(g: FarmGuide, variant?: string): HTMLElement {
  const top = topDrop(g);
  const open = () => {
    if (variant) setVariant(g.id, variant);
    show(g.id);
  };
  const extra = g.rank === 'extra';
  return h(
    `button.farm.r-${g.rank}`,
    { click: open, title: g.why },
    extra ? null : rankBadge(g.rank),
    icon(g.icon, 'xl'),
    h('span.farm-title', null, g.title),
    h('span.farm-why', null, g.why),
    extra ? null : h('span.farm-bars', null, bar('profit', g.ratings.profit), bar('difficulty', g.ratings.difficulty)),
    top && !extra ? h('span.farm-drop', { title: `Drops ${top.name}` }, icon(top.name, 'sm'), h('span.farm-drop-name', null, top.name), price(item(top.name).value)) : null,
  );
}

/** Simple: pick what you are, then a farm. */
function renderPicker(): void {
  if (!data) return;
  const chosen = data.situations.find((s) => s.id === situation);
  const page = h('div.page.picker');
  const chip = (id: string | null, label: string) => h(`button.sit${id === situation ? '.on' : ''}`, { click: () => ((situation = id), renderPicker()) }, label);
  page.append(
    h('header.picker-head', null, h('h1', null, 'Pick a farm'), h('p.lede', null, chosen ? chosen.text : 'S makes the most money, C the least.')),
    h('section.situations', null, chip(null, 'All farms'), ...data.situations.map((s) => chip(s.id, s.label))),
  );
  if (data.warning) page.append(h('div.banner.warn', null, data.warning));
  const guide = (id: string) => data!.guides.find((g) => g.id === id);
  if (chosen) {
    page.append(h('div.farms', null, ...chosen.picks.flatMap((p) => (guide(p.guide) ? [farmCard(guide(p.guide)!, p.variant)] : []))));
  } else {
    const ranked = data.ranks.filter((r) => r.id !== 'extra').flatMap((r) => data!.guides.filter((g) => g.rank === r.id));
    const extras = data.guides.filter((g) => g.rank === 'extra');
    page.append(h('div.farms', null, ...ranked.map((g) => farmCard(g))));
    if (extras.length) page.append(h('h2.picker-sub', { title: rankInfo('extra').blurb }, rankInfo('extra').name), h('div.farms', null, ...extras.map((g) => farmCard(g))));
  }
  main.replaceChildren(page);
  main.scrollTop = 0;
}

function renderOverview(): void {
  if (!data) return;
  if (simple()) return renderPicker();
  const page = h('div.page.overview');
  page.append(
    h(
      'section.hero.overview-hero',
      null,
      h(
        'div.hero-text',
        null,
        h('p.eyebrow', null, `PoE2 1.0${data.league ? ` · ${data.league}` : ''} · checked ${data.checked}`),
        h('h1', null, 'Farming tier list'),
        h('p.lede', null, 'Ranked by money for the time. Open a farm for its set-up, Atlas tree, loot and videos. Drop prices are live from the Currency Exchange.'),
      ),
    ),
  );
  if (data.warning) page.append(h('div.banner.warn', null, data.warning));

  // Best farm for your situation.
  const chosen = data.situations.find((s) => s.id === situation);
  page.append(
    h(
      'section.situations',
      null,
      h('span.situations-label', null, 'Best for you'),
      ...data.situations.map((s) =>
        h(`button.sit${s.id === situation ? '.on' : ''}`, { click: () => ((situation = s.id === situation ? null : s.id), renderOverview()) }, s.label),
      ),
      chosen ? h('span.situation-text', null, chosen.text) : h('span.situation-text.muted', null, 'Pick one to see the farms that suit it.'),
    ),
  );

  const table = h('section.tier-table');
  for (const rank of data.ranks.filter((r) => r.id !== 'extra')) {
    const guides = data.guides.filter((g) => g.rank === rank.id);
    if (!guides.length) continue;
    table.append(
      h(
        `div.tier-band.r-${rank.id}`,
        null,
        h('div.tier-letter', null, h('span', null, rank.id), h('small', null, rank.blurb)),
        h('div.tier-rows', null, ...guides.map(tierRow)),
      ),
    );
  }
  table.prepend(
    h('div.tier-head', null, h('span'), h('span', null, 'Farm'), h('span', null, 'Why'), h('span', null, 'Profit · Investment · Difficulty'), h('span', null, 'Top drop now'), h('span')),
  );
  page.append(table);

  const extras = data.guides.filter((g) => g.rank === 'extra');
  if (extras.length) {
    page.append(
      section(
        'extras',
        rankInfo('extra').name,
        h('p.block-note', null, rankInfo('extra').blurb),
        h('div.extras', null, ...extras.map((g) => h('button.extra', { click: () => show(g.id) }, icon(g.icon, 'md'), h('span.extra-body', null, h('span.extra-title', null, g.title), h('span.extra-why', null, g.why))))),
      ),
    );
  }

  // What the farms' drops sell for right now.
  const seen = new Set<string>();
  const drops: { name: string; guide: FarmGuide; value: number }[] = [];
  for (const g of data.guides.filter((x) => x.rank !== 'extra')) {
    for (const s of g.loot) {
      const v = item(s.name).value;
      if (v === undefined || seen.has(s.name)) continue;
      seen.add(s.name);
      drops.push({ name: s.name, guide: g, value: v });
    }
  }
  drops.sort((a, b) => b.value - a.value);
  if (drops.length) {
    page.append(
      section(
        'drops',
        'Drop prices right now',
        h('p.block-note', null, 'The priciest things these farms drop, from the Currency Exchange. Click a row for its offers; the farm opens its guide.'),
        h(
          'div.drop-table',
          null,
          ...drops.slice(0, 14).map((d) =>
            h(
              'div.drop-row',
              null,
              h('button.drop-item', { click: () => void trade(() => api.openItem(d.name, openIn), d.name), title: 'Offers on the trade site' }, icon(d.name, 'sm'), h('span', null, d.name)),
              h('span.drop-price', null, price(d.value), change(item(d.name).change)),
              h('button.drop-farm', { click: () => show(d.guide.id), title: 'Open its guide' }, rankBadge(d.guide.rank), h('span', null, d.guide.title)),
            ),
          ),
        ),
      ),
    );
  }

  page.append(
    h(
      'section.legend',
      null,
      ...RATINGS.map((r) => h('span.legend-item', null, bar(r.kind, 3, false), h('span', null, legendText(r.kind)))),
      h('p.legend-note', null, `Ranks follow ConquestCapped's 1.0 tier list; set-ups come from the 1.0 guides each page cites. Atlas trees are drawn from the ${'1.0'} game files.`),
    ),
  );
  main.replaceChildren(page);
  main.scrollTop = 0;
}

function legendText(kind: RatingKind): string {
  return {
    profit: 'what it earns per hour when it goes right',
    investment: 'what you spend per map: tablets, crafting, keys',
    difficulty: 'how strong the build and the player must be',
    attention: 'how much there is to keep track of',
  }[kind];
}

// ------------------------------------------------------------- guide parts

function tile(gi: GuideItem, big = false): HTMLElement {
  const it = item(gi.name);
  const tradable = !!it.tradeId || !!it.gem;
  const body = h(
    'span.tile-body',
    null,
    h('span.tile-name', null, gi.name),
    gi.note ? h('span.tile-note', null, gi.note) : null,
    h('span.tile-price', null, price(it.value) ?? h('span.no-price', null, 'no exchange price'), change(it.change)),
  );
  const out = h(
    `div.tile${tradable ? '' : '.static'}${big ? '.jackpot' : ''}`,
    { title: tradable ? `${gi.name}: open offers on the trade site` : gi.name },
    icon(gi.name, big ? 'lg' : 'md'),
    body,
    big ? h('span.jackpot-tag', null, 'The chase') : null,
  );
  if (tradable) out.addEventListener('click', () => void trade(() => api.openItem(gi.name, openIn), gi.name));
  if (it.value !== undefined && data?.market) {
    out.append(
      h('button.tile-chart', {
        title: 'Price history on the Currency exchange page',
        click: (e: MouseEvent) => {
          e.stopPropagation();
          void api.openChart(gi.name);
        },
      }, '📈'),
    );
  }
  return out;
}

function byValue(items: GuideItem[]): GuideItem[] {
  return [...items].sort((a, b) => Number(!!b.jackpot) - Number(!!a.jackpot) || (item(b.name).value ?? -1) - (item(a.name).value ?? -1));
}

function combineRow(c: Combine): HTMLElement {
  const from = item(c.from).value;
  const to = item(c.to).value;
  const row = h(
    'div.combine',
    null,
    h('span.combine-side', null, icon(c.from, 'sm'), h('span', null, `${c.count} × ${c.from}`)),
    h('span.combine-arrow', null, '→'),
    h('span.combine-side', null, icon(c.to, 'sm'), h('span', null, `1 × ${c.to}`)),
  );
  const result = h('div.combine-result');
  if (from !== undefined && to !== undefined) {
    const loose = from * c.count;
    const gain = to - loose;
    const pct = loose > 0 ? (gain / loose) * 100 : 0;
    result.append(
      h('span', null, 'Loose '),
      price(loose)!,
      h('span', null, ', combined '),
      price(to)!,
      h(`strong.${gain >= 0 ? 'gain' : 'loss'}`, null, gain >= 0 ? ` +${Math.round(pct)}% for combining` : ` ${Math.round(pct)}%: sell them loose`),
    );
  } else result.append(h('span.muted', null, 'No exchange price for one side right now.'));
  return h('div.combine-card', null, row, result, h('p.combine-how', null, c.how));
}

function copyButton(value: string): HTMLElement {
  return h('button.copy', {
    title: 'Copy, then paste it in the stash or map device search',
    click: () => {
      void api.copy(value).then(() => toast('Copied: paste it in the stash search (Ctrl+F in game).', 'ok'));
    },
  }, 'Copy');
}

function waystoneCard(w: WaystonePlan): HTMLElement {
  return h(
    'div.card.way-card',
    null,
    h('div.card-head', null, icon('Waystone (Tier 15)', 'md'), h('div', null, h('span.card-kicker', null, 'Waystone'), h('strong.card-title', null, w.tier), h('span.card-sub', null, w.craft))),
    ...(w.regex ?? []).map((r) => h('div.regex', null, h('span.regex-label', null, simple() ? `Find them in your stash: ${r.label}` : r.label), simple() ? null : h('code', null, r.value), copyButton(r.value))),
    w.biomes?.length ? h('div.chip-row', null, h('span.chip-label', null, 'Biomes'), ...w.biomes.map((b) => h('span.tag.biome', null, b))) : null,
    w.extras?.length ? h('div.chip-row', null, h('span.chip-label', null, 'Maps'), ...w.extras.map((b) => h('span.tag.extra', null, b))) : null,
  );
}

function tabletCard(g: FarmGuide, v: Variant, t: TabletPlan, index: number): HTMLElement {
  const name = t.unique ?? t.type;
  const card = h(
    `div.tablet${t.unique ? '.unique' : ''}`,
    null,
    h(
      'div.tablet-head',
      null,
      icon(name, 'md'),
      h('div.tablet-names', null, h('strong.tablet-name', null, name), t.unique ? h('span.tablet-base', null, t.type) : h('span.tablet-base', null, 'Precursor Tablet')),
      t.count && t.count > 1 ? h('span.tablet-count', { title: `${t.count} of these` }, `×${t.count}`) : null,
    ),
  );
  const mods = h('ul.tablet-mods');
  for (const m of t.must ?? []) mods.append(h('li.must', { title: 'Must have' }, m));
  for (const m of t.nice ?? []) mods.append(h('li.nice', { title: 'Nice to have' }, m));
  if (mods.childElementCount) card.append(mods);
  if (t.note) card.append(h('p.tablet-note', null, t.note));
  // The stash searches stay folded away until asked for: most visits only read the mods.
  const searches = simple() ? [] : tabletSearches(t);
  const shelf = h('div.tablet-searches');
  shelf.hidden = true;
  for (const r of searches) {
    shelf.append(h('div.regex.stack', { title: 'Stash search: finds the tablets with these mods' }, h('span.regex-label', null, r.label), h('code', null, r.value), copyButton(r.value)));
  }
  const buttons = h('div.tablet-buttons');
  if (searches.length) {
    const reveal = h('button.tablet-reveal', { 'aria-expanded': 'false', title: 'Show searches to paste in the stash or map device search' }, 'Stash search ▾');
    reveal.addEventListener('click', () => {
      shelf.hidden = !shelf.hidden;
      reveal.setAttribute('aria-expanded', String(!shelf.hidden));
      reveal.textContent = shelf.hidden ? 'Stash search ▾' : 'Stash search ▴';
    });
    buttons.append(reveal);
  }
  if (t.search) {
    buttons.append(h('button.tablet-find', { click: () => void trade(() => api.openSearch(g.id, `${v.id}-tablet-${index}`, openIn), name) }, 'Find on trade ↗'));
  }
  if (buttons.childElementCount) card.append(buttons);
  if (searches.length) card.append(shelf);
  return card;
}

function setupSection(g: FarmGuide, v: Variant): HTMLElement | null {
  const left: Child[] = [];
  if (v.waystone) left.push(waystoneCard(v.waystone));
  if (v.bring?.length) left.push(h('div.card.bring', null, h('span.card-kicker', null, 'Bring'), ...v.bring.map((b) => tile(b))));
  if (v.master && !simple()) left.push(masterCard(v.master));
  const tablets = (v.tablets ?? []).map((t, i) => tabletCard(g, v, t, i));
  if (!left.length && !tablets.length) return null;
  if (!tablets.length) return section('setup', 'Set-up', h('div.setup-row', null, ...left));
  return section(
    'setup',
    'Set-up',
    h(
      'div.setup-grid',
      null,
      h('div.setup-left', null, ...left),
      h('div.setup-tablets', null, h('div.legend-mods', null, h('span.must', null, 'Must have'), h('span.nice', null, 'Nice to have')), h('div.tablets', null, ...tablets)),
    ),
  );
}

function atlasSection(v: Variant): HTMLElement | null {
  const plans = v.atlas ?? [];
  if (!plans.length) return null;
  const holder = h('div.atlas-holder');
  const tabs = h('div.tabs.small');
  const pick = (i: number) => {
    tabs.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', j === i));
    holder.replaceChildren(atlasPlanView(plans[i]!));
  };
  plans.forEach((p, i) => tabs.append(h('button', { click: () => pick(i) }, p.tree)));
  if (simple()) {
    // Drawn when it is opened: the master card and trees are the hard part of a farm.
    const fold = h('details.fold', null, h('summary', null, 'Show what to pick on the Atlas'));
    fold.addEventListener('toggle', () => {
      if (!fold.open || holder.childElementCount) return;
      pick(0);
      if (v.master) fold.append(masterCard(v.master));
      if (plans.length > 1) fold.append(tabs);
      fold.append(holder);
    });
    return section('atlas', 'Atlas trees', fold);
  }
  pick(0);
  return section('atlas', 'Atlas trees', plans.length > 1 ? tabs : null, holder);
}

function stepsSection(steps: GuideStep[]): HTMLElement | null {
  if (!steps.length) return null;
  const list = h('ol.steps');
  for (const s of steps) {
    const li = h('li.step', null, h('p.step-text', null, s.text));
    if (s.detail && simple()) li.append(h('details.step-more', null, h('summary', null, 'More'), h('p.step-detail', null, s.detail)));
    else if (s.detail) li.append(h('p.step-detail', null, s.detail));
    if (s.action === 'open-filter-designer') li.append(h('button.btn.small', { click: () => void api.openFilterDesigner() }, 'Open the Loot filter designer'));
    const other = s.guide ? data?.guides.find((x) => x.id === s.guide) : undefined;
    if (other) li.append(h('button.btn.small', { click: () => show(other.id) }, `Open the ${other.title} guide ›`));
    list.append(li);
  }
  return section('steps', 'How to run it', list);
}

function lootSection(g: FarmGuide): HTMLElement {
  const sorted = byValue(g.loot);
  const [first, ...rest] = sorted;
  const jackpot = first?.jackpot ? first : undefined;
  const children: Child[] = [
    h('p.block-note', null, simple() ? 'What it sells for today.' : 'Today\'s Currency Exchange prices. Click a tile for its offers.'),
    jackpot ? h('div.jackpot-row', null, tile(jackpot, true)) : null,
    h('div.tiles', null, ...(jackpot ? rest : sorted).map((i) => tile(i))),
  ];
  if (g.combines?.length && !simple()) children.push(h('h4.sub-title', null, 'Combine before you sell'), h('div.combines', null, ...g.combines.map(combineRow)));
  if (g.buy?.length) children.push(h('h4.sub-title', null, 'What you buy'), h('div.tiles', null, ...byValue(g.buy).map((i) => tile(i))));
  if (g.links.length && !simple()) {
    children.push(
      h('h4.sub-title', null, 'Trade searches'),
      h(
        'div.links',
        null,
        ...g.links.map((l, i) =>
          h(
            'button.link',
            { click: () => void trade(() => api.openSearch(g.id, `link-${i}`, openIn), l.label), title: 'Search the trade site' },
            l.icon ? icon(l.icon, 'sm') : h('span.link-glyph', null, '⌕'),
            h('span.link-body', null, h('span.link-label', null, l.label), l.note ? h('span.link-note', null, l.note) : null),
            h('span.link-go', null, 'Search ↗'),
          ),
        ),
      ),
    );
  }
  return section('loot', 'Loot', ...children);
}

function videoCard(v: GuideVideo): HTMLElement {
  const when = new Date(`${v.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return h(
    'button.video',
    { click: () => void api.openVideo(v.id), title: `Watch on YouTube: ${v.title}` },
    h('span.video-thumb', null, h('img', { src: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, alt: '', loading: 'lazy' }), h('span.video-play'), h('span.video-len', null, `${v.minutes} min`)),
    h('span.video-title', null, v.title),
    h('span.video-meta', null, `${v.channel} · ${when}`),
  );
}

// ------------------------------------------------------------------ guide

function setVariant(guideId: string, variantId: string): void {
  variants[guideId] = variantId;
  localStorage.setItem('money-guides:variants', JSON.stringify(variants));
}

function renderGuide(g: FarmGuide, keepScroll = false): void {
  const v = resolveVariant(g, variants[g.id]);
  const rank = rankInfo(g.rank);
  const page = h(`div.page.guide.r-${g.rank}`);
  const scroll = main.scrollTop;

  if (simple()) page.append(h('button.back', { click: () => show(null) }, '‹ Farms'));
  page.append(
    h(
      'section.hero',
      null,
      h('div.hero-art', null, icon(g.icon, 'xl')),
      h(
        'div.hero-text',
        null,
        h('p.eyebrow', null, rankBadge(g.rank), h('span', null, rank.name), h('span.dot', null, '·'), h('span', null, g.mechanic)),
        h('h1', null, g.title),
        h('p.lede', null, g.summary),
        h(
          'div.facts',
          null,
          h('span.fact', { title: 'What the build needs' }, h('b', null, 'Build'), g.build),
          simple() ? null : h('span.fact', null, SPEED[g.speed]),
          h(`span.fact.risk-${g.risk}`, null, RISK[g.risk]),
          simple() ? null : h('span.fact', null, PROFIT_TYPE[g.profitType]),
        ),
      ),
      ratingBars(v.ratings),
    ),
  );
  if (data?.warning) page.append(h('div.banner.warn', null, data.warning));

  if (g.variants.length > 1) {
    page.append(
      h(
        'section.variants',
        null,
        h(
          'div.tabs',
          null,
          ...g.variants.map((x) =>
            h(`button${x.id === v.id ? '.on' : ''}`, { click: () => (setVariant(g.id, x.id), renderGuide(g, true)) }, x.label),
          ),
        ),
        v.blurb ? h('p.variant-blurb', null, v.blurb) : null,
      ),
    );
  }

  // Simple: what to do first, then what to bring, what it drops, and the Atlas folded away.
  const parts = simple()
    ? [stepsSection(v.steps), setupSection(g, v), lootSection(g), atlasSection(v)]
    : [setupSection(g, v), atlasSection(v), stepsSection(v.steps), lootSection(g)];
  if (g.videos?.length) parts.push(section('videos', 'Videos', h('div.videos', null, ...g.videos.map(videoCard))));
  if (g.tips.length || g.pitfalls.length) {
    parts.push(
      h(
        'section.advice',
        { id: 's-notes', 'data-section': 'Tips' },
        g.tips.length ? h('div.advice-col.tips', null, h('h3.block-title', null, 'Tips'), h('ul', null, ...g.tips.map((t) => h('li', null, t)))) : null,
        g.pitfalls.length ? h('div.advice-col.pitfalls', null, h('h3.block-title', null, 'Watch out'), h('ul', null, ...g.pitfalls.map((t) => h('li', null, t)))) : null,
      ),
    );
  }
  const shown = parts.filter((p): p is HTMLElement => !!p);

  // A bar of the page's sections, held at the top while you scroll.
  const jump = h('nav.jump');
  for (const p of shown) {
    jump.append(h('button', { click: () => p.scrollIntoView({ behavior: 'smooth', block: 'start' }), 'data-for': p.id }, p.dataset.section ?? ''));
  }
  page.append(jump, ...shown);

  page.append(
    h(
      'footer.sources',
      null,
      h('span', null, `Checked ${data?.checked ?? ''}. Sources: `),
      ...g.sources.flatMap((s, i) => [
        i ? ', ' : '',
        h('a', { href: '#', click: (e: MouseEvent) => (e.preventDefault(), void api.openSource(s.url)), title: s.url }, s.label),
      ]),
    ),
  );

  main.replaceChildren(page);
  main.scrollTop = keepScroll ? scroll : 0;
  watchSections(jump, shown);
}

let sectionWatch: IntersectionObserver | undefined;
function watchSections(jump: HTMLElement, sections: HTMLElement[]): void {
  sectionWatch?.disconnect();
  const visible = new Map<string, number>();
  sectionWatch = new IntersectionObserver(
    (entries) => {
      for (const e of entries) visible.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
      const top = sections.find((s) => (visible.get(s.id) ?? 0) > 0);
      jump.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.for === top?.id));
    },
    { root: main, threshold: [0, 0.01, 0.25], rootMargin: '-60px 0px -50% 0px' },
  );
  sections.forEach((s) => sectionWatch!.observe(s));
}

// ------------------------------------------------------------------ shell

function renderMarket(): void {
  const box = $('market');
  box.replaceChildren();
  if (!data) return;
  if (data.league) box.append(h('span.league', { title: 'Trade league' }, data.league));
  if (data.exaltedPerDivine) box.append(h('span.rate', { title: 'Currency Exchange rate' }, icon('Divine Orb', 'sm'), ` = ${number(data.exaltedPerDivine)} `, icon('Exalted Orb', 'sm')));
  if (data.chaosPerDivine) box.append(h('span.rate', { title: 'Currency Exchange rate' }, icon('Divine Orb', 'sm'), ` = ${number(data.chaosPerDivine)} `, icon('Chaos Orb', 'sm')));
  if (data.pricedAt) {
    const at = new Date(data.pricedAt);
    box.append(h('span.updated', { title: 'poe.ninja refreshes about hourly' }, `prices ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`));
  }
  const where = $('open-in');
  where.replaceChildren();
  if (data.market && !simple()) {
    where.append(
      h('span.open-in-label', null, 'Searches open in'),
      ...(['browser', 'app'] as const).map((w) =>
        h(`button${openIn === w ? '.on' : ''}`, {
          click: () => {
            openIn = w;
            localStorage.setItem('money-guides:open-in', w);
            renderMarket();
          },
          title: w === 'app' ? 'The app\'s Trade market page, signed in with the app' : 'Your web browser',
        }, w === 'app' ? 'Trade market' : 'Browser'),
      ),
    );
  }
}

function show(id: string | null): void {
  current = id && data?.guides.some((g) => g.id === id) ? id : null;
  if (current) localStorage.setItem('money-guides:current', current);
  else localStorage.removeItem('money-guides:current');
  renderNav();
  const g = data?.guides.find((x) => x.id === current);
  if (g) renderGuide(g);
  else {
    sectionWatch?.disconnect();
    renderOverview();
  }
}

async function load(refresh = false): Promise<void> {
  const btn = $('refresh') as HTMLButtonElement;
  btn.disabled = true;
  try {
    data = await api.load(refresh);
    renderMarket();
    show(current);
    if (refresh) toast(data.warning ?? 'Prices refreshed.', data.warning ? 'warn' : 'ok');
  } catch (err) {
    main.replaceChildren(h('div.banner.warn', null, `Couldn't load the guides: ${err instanceof Error ? err.message : String(err)}`));
  } finally {
    btn.disabled = false;
  }
}

$('home').addEventListener('click', () => show(null));
$('refresh').addEventListener('click', () => void load(true));
search.addEventListener('input', () => {
  renderNav();
  const first = nav.querySelector<HTMLButtonElement>('.nav-guide');
  if (search.value.trim() && first && !nav.querySelector('.nav-guide.active')) first.click();
});
search.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    search.value = '';
    renderNav();
  }
});
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    search.focus();
    search.select();
  }
});

void load();
