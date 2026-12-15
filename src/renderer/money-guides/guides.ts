/**
 * The money making guides window: guides by tier in the sidebar, each
 * guide's page (steps, setups, tips, Atlas picks drawn by atlas-view.ts) with
 * its items' art and Currency Exchange prices, and search. Data, prices and
 * trade searches come from src/main/money-guides.ts over
 * `window.moneyGuides`; the guides themselves are src/core/farming/guides.ts.
 */
import type { Combine, FarmGuide, GuideItem, Score, TierInfo } from '../../core/farming/types';
import type { PricedItem } from '../../core/farming/market';
import type { MoneyGuidesBridge, MoneyGuidesData } from '../../shared/money-guides-ipc';
import { atlasPlanView } from './atlas-view';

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

const ROMAN = ['I', 'II', 'III', 'IV'];
const SCORE_WORDS = ['', 'Very low', 'Low', 'Medium', 'High', 'Very high'];

function item(name: string): PricedItem {
  return data?.items[name] ?? { name };
}

function icon(name: string, size: 'sm' | 'md' | 'lg' | 'xl' = 'md'): HTMLElement {
  const it = item(name);
  const frame = h(`span.icon.${size}`);
  if (it.icon) frame.append(h('img', { src: it.icon, alt: '', loading: 'lazy', draggable: 'false' }));
  else frame.append(h('span.icon-fallback', null, name.slice(0, 1)));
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
  const art = item(currency).icon;
  if (art) out.append(h('img.cur', { src: art, alt: '' }));
  out.append(h('span.unit', null, inDiv ? 'div' : 'ex'));
  return out;
}

function change(pct: number | undefined): HTMLElement | null {
  if (pct === undefined || !Number.isFinite(pct) || Math.abs(pct) < 1) return null;
  const up = pct > 0;
  return h(`span.change.${up ? 'up' : 'down'}`, { title: 'Price change over the last 7 days' }, `${up ? '▲' : '▼'} ${Math.round(Math.abs(pct))}%`);
}

function meter(label: string, kind: string, score: Score): HTMLElement {
  const pips = h('span.pips');
  for (let i = 1; i <= 5; i++) pips.append(h(`span.pip${i <= score ? '.on' : ''}`));
  return h(`div.meter.${kind}`, { title: `${label}: ${SCORE_WORDS[score]}` }, h('span.meter-label', null, label), pips, h('span.meter-word', null, SCORE_WORDS[score]!));
}

function miniMeters(g: FarmGuide): HTMLElement {
  const box = h('span.mini');
  for (const [kind, score, label] of [
    ['cost', g.ratings.cost, 'Cost'],
    ['difficulty', g.ratings.difficulty, 'Difficulty'],
    ['output', g.ratings.output, 'Output'],
  ] as const) {
    const pips = h(`span.mini-meter.${kind}`, { title: `${label}: ${SCORE_WORDS[score]}` });
    for (let i = 1; i <= 5; i++) pips.append(h(`span.pip${i <= score ? '.on' : ''}`));
    box.append(pips);
  }
  return box;
}

function tierOf(g: FarmGuide): TierInfo {
  return data!.tiers.find((t) => t.id === g.tier)!;
}

function crest(tier: TierInfo, size = ''): HTMLElement {
  return h(`span.crest.t${tier.id}${size ? `.${size}` : ''}`, { title: `Tier ${tier.id}: ${tier.name}` }, h('span', null, ROMAN[tier.id - 1]!));
}

let toastTimer: number | undefined;
function toast(text: string, kind: 'info' | 'ok' | 'warn' = 'info'): void {
  const t = $('toast');
  t.textContent = text;
  t.className = `toast show ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.className = 'toast'), 5000);
}

async function trade(run: () => Promise<{ ok: boolean; total?: number; message?: string }>, what: string): Promise<void> {
  toast(`Searching the trade site for ${what}...`);
  try {
    const res = await run();
    if (!res.ok) toast(res.message ?? 'The search failed.', 'warn');
    else if (res.message) toast(res.message, 'warn');
    else toast(`Opened in your browser: ${res.total ?? 0} ${res.total === 1 ? 'result' : 'results'} for ${what}.`, 'ok');
  } catch (err) {
    toast(`The search failed: ${err instanceof Error ? err.message : String(err)}`, 'warn');
  }
}

// ---------------------------------------------------------------- sidebar

function matches(g: FarmGuide, q: string): boolean {
  if (!q) return true;
  const hay = [g.title, g.mechanic, g.summary, ...g.sell.map((i) => i.name), ...(g.buy ?? []).map((i) => i.name)].join(' ').toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

function renderNav(): void {
  if (!data) return;
  const q = search.value.trim();
  nav.replaceChildren();
  nav.append(
    h(`button.nav-home${current ? '' : '.active'}`, { click: () => show(null) }, h('span.nav-home-mark'), 'Overview and tiers'),
  );
  for (const tier of data.tiers) {
    const guides = data.guides.filter((g) => g.tier === tier.id && matches(g, q));
    if (!guides.length) continue;
    const group = h(`section.nav-tier.t${tier.id}`);
    group.append(h('header.nav-tier-head', null, crest(tier), h('span.nav-tier-name', null, `Tier ${ROMAN[tier.id - 1]} · ${tier.name}`)));
    for (const g of guides) {
      group.append(
        h(
          `button.nav-guide${g.id === current ? '.active' : ''}`,
          { click: () => show(g.id), title: g.summary },
          icon(g.icon, 'sm'),
          h('span.nav-text', null, h('span.nav-title', null, g.title), h('span.nav-mech', null, g.mechanic)),
          miniMeters(g),
        ),
      );
    }
    nav.append(group);
  }
  if (q && !nav.querySelector('.nav-guide')) nav.append(h('p.nav-empty', null, `No guide mentions "${q}".`));
}

// --------------------------------------------------------------- overview

function renderOverview(): void {
  if (!data) return;
  const page = h('div.page.overview');
  page.append(
    h(
      'section.hero.overview-hero',
      null,
      h('div.hero-text', null,
        h('p.eyebrow', null, data.league ? `${data.league} · PoE2 1.0` : 'PoE2 1.0'),
        h('h1', null, 'Make currency, tier by tier'),
        h(
          'p.lede',
          null,
          `${data.guides.length} farming strategies sorted by what they cost, how hard they are and what they earn. ` +
            'Prices are live from the in-game Currency Exchange (via poe.ninja). Every item tile and search button opens the official trade site.',
        ),
      ),
    ),
  );
  if (data.warning) page.append(h('div.banner.warn', null, data.warning));

  const tiers = h('section.tier-grid');
  for (const tier of data.tiers) {
    const guides = data.guides.filter((g) => g.tier === tier.id);
    tiers.append(
      h(
        `article.tier-card.t${tier.id}`,
        null,
        h('header', null, crest(tier, 'big'), h('div', null, h('h2', null, tier.name), h('p.tier-blurb', null, tier.blurb))),
        h(
          'dl.tier-facts',
          null,
          h('dt', null, 'Cost'), h('dd', null, tier.cost),
          h('dt', null, 'Difficulty'), h('dd', null, tier.difficulty),
          h('dt', null, 'Output'), h('dd', null, tier.output),
        ),
        h('div.tier-guides', null, ...guides.map((g) => h('button.chip', { click: () => show(g.id), title: g.summary }, icon(g.icon, 'sm'), h('span', null, g.title)))),
      ),
    );
  }
  page.append(tiers);

  // The most valuable things the guides tell you to sell, right now.
  const seen = new Set<string>();
  const top: { name: string; guide: FarmGuide; value: number }[] = [];
  for (const g of data.guides) {
    for (const s of g.sell) {
      const v = item(s.name).value;
      if (v === undefined || seen.has(s.name) || ['Divine Orb', 'Exalted Orb', 'Chaos Orb'].includes(s.name)) continue;
      seen.add(s.name);
      top.push({ name: s.name, guide: g, value: v });
    }
  }
  top.sort((a, b) => b.value - a.value);
  if (top.length) {
    page.append(
      h('section.block', null,
        h('h3.block-title', null, 'Worth the most right now'),
        h('p.block-note', null, 'The priciest drops these guides farm, from the Currency Exchange. Click one for its guide.'),
        h('div.tiles', null, ...top.slice(0, 15).map((t) => tile({ name: t.name, note: t.guide.title }, () => show(t.guide.id), 'Open its guide'))),
      ),
    );
  }

  page.append(
    h('section.block.legend', null,
      h('h3.block-title', null, 'Reading the ratings'),
      h('div.legend-row', null,
        meter('Cost', 'cost', 3),
        h('p', null, 'What you spend per map or session: tablets, waystone crafting, keys.'),
      ),
      h('div.legend-row', null,
        meter('Difficulty', 'difficulty', 3),
        h('p', null, 'How strong your build must be, and how much game knowledge it takes.'),
      ),
      h('div.legend-row', null,
        meter('Output', 'output', 3),
        h('p', null, 'What it earns per hour when it goes right. Higher tiers swing more.'),
      ),
      h('p.block-note', null,
        `Guides checked ${data.checked}, three days into 1.0. Where no 1.0 guide exists yet, setups and Atlas picks come from 0.5.5 farming guides and say so. The Atlas trees are drawn from the 1.0 game files, and every pick is on them.`),
    ),
  );
  main.replaceChildren(page);
  main.scrollTop = 0;
}

// ------------------------------------------------------------------ guide

function tile(gi: GuideItem, onClick?: () => void, hint = 'Open offers on the trade site'): HTMLElement {
  const it = item(gi.name);
  const click = onClick ?? (() => void trade(() => api.openItem(gi.name), gi.name));
  const tradable = !!onClick || !!it.tradeId || !!it.gem;
  return h(
    `button.tile${tradable ? '' : '.static'}`,
    tradable ? { click, title: `${gi.name}: ${hint}` } : { title: gi.name, disabled: 'true' },
    icon(gi.name, 'md'),
    h('span.tile-body', null,
      h('span.tile-name', null, gi.name),
      gi.note ? h('span.tile-note', null, gi.note) : null,
      h('span.tile-price', null, price(it.value) ?? h('span.no-price', null, 'no exchange price'), change(it.change)),
    ),
  );
}

function byValue(items: GuideItem[]): GuideItem[] {
  return [...items].sort((a, b) => (item(b.name).value ?? -1) - (item(a.name).value ?? -1));
}

function combineRow(c: Combine): HTMLElement {
  const from = item(c.from).value;
  const to = item(c.to).value;
  const row = h('div.combine', null,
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
      h('span', null, 'Separately '), price(loose)!, h('span', null, ', combined '), price(to)!,
      h(`strong.${gain >= 0 ? 'gain' : 'loss'}`, null, gain >= 0 ? ` +${Math.round(pct)}% for combining` : ` ${Math.round(pct)}%: sell them loose`),
    );
  } else result.append(h('span.muted', null, 'No exchange price for one side right now.'));
  return h('div.combine-card', null, row, result, h('p.combine-how', null, c.how));
}

function section(title: string, ...children: Child[]): HTMLElement {
  return h('section.block', null, h('h3.block-title', null, title), ...children);
}

function renderGuide(g: FarmGuide): void {
  const tier = tierOf(g);
  const page = h(`div.page.guide.t${tier.id}`);

  page.append(
    h('section.hero', null,
      h('div.hero-art', null, icon(g.icon, 'xl')),
      h('div.hero-text', null,
        h('p.eyebrow', null, crest(tier), h('span', null, `Tier ${ROMAN[tier.id - 1]} · ${tier.name}`), h('span.dot', null, '·'), h('span', null, g.mechanic)),
        h('h1', null, g.title),
        h('p.lede', null, g.summary),
      ),
      h('div.hero-meters', null,
        meter('Cost', 'cost', g.ratings.cost),
        meter('Difficulty', 'difficulty', g.ratings.difficulty),
        meter('Output', 'output', g.ratings.output),
      ),
    ),
  );
  if (data?.warning) page.append(h('div.banner.warn', null, data.warning));

  page.append(
    h('section.glance', null,
      h('div.glance-card', null, h('h4', null, 'You need'), h('ul', null, ...g.needs.map((n) => h('li', null, n)))),
      h('div.glance-card', null, h('h4', null, 'It costs'), h('p', null, g.cost)),
      h('div.glance-card', null, h('h4', null, 'You get'), h('p', null, g.output)),
    ),
  );

  const steps = h('ol.steps');
  for (const s of g.steps) {
    const li = h('li.step', null, h('p.step-text', null, s.text));
    if (s.detail) li.append(h('p.step-detail', null, s.detail));
    if (s.action === 'open-filter-designer') {
      li.append(h('button.btn.small', { click: () => void api.openFilterDesigner() }, 'Open the Loot filter designer'));
    }
    steps.append(li);
  }
  page.append(section('Step by step', steps));

  if (g.setups?.length) {
    page.append(
      section('Setups',
        h('div.setups', null, ...g.setups.map((s) =>
          h('div.setup', null, h('h4', null, s.label), h('ul', null, ...s.lines.map((l) => h('li', null, l)))),
        )),
      ),
    );
  }

  if (g.atlas?.length) {
    for (const a of g.atlas) {
      page.append(section(a.tree, atlasPlanView(a)));
    }
  }

  page.append(
    section('What to sell',
      h('p.block-note', null, 'Sorted by today\'s Currency Exchange price. Click a tile to see the current offers on the trade site.'),
      h('div.tiles', null, ...byValue(g.sell).map((i) => tile(i))),
    ),
  );

  if (g.combines?.length) page.append(section('Combine for profit', h('div.combines', null, ...g.combines.map(combineRow))));

  if (g.buy?.length) {
    page.append(section('What you need', h('div.tiles', null, ...byValue(g.buy).map((i) => tile(i)))));
  }

  if (g.links.length) {
    page.append(
      section('Trade searches',
        h('p.block-note', null, 'Instant buyout listings, cheapest first. Opens in your browser.'),
        h('div.links', null, ...g.links.map((l, i) =>
          h('button.link', { click: () => void trade(() => api.openLink(g.id, i), l.label), title: 'Search the trade site' },
            l.icon ? icon(l.icon, 'sm') : h('span.link-glyph', null, '⌕'),
            h('span.link-body', null, h('span.link-label', null, l.label), l.note ? h('span.link-note', null, l.note) : null),
            h('span.link-go', null, 'Search ↗'),
          ),
        )),
      ),
    );
  }

  page.append(
    h('section.advice', null,
      h('div.advice-col.tips', null, h('h3.block-title', null, 'Tips'), h('ul', null, ...g.tips.map((t) => h('li', null, t)))),
      h('div.advice-col.pitfalls', null, h('h3.block-title', null, 'Watch out'), h('ul', null, ...g.pitfalls.map((t) => h('li', null, t)))),
    ),
  );

  if (g.changes?.length) page.append(h('section.callout', null, h('h4', null, 'New in 1.0'), h('ul', null, ...g.changes.map((c) => h('li', null, c)))));

  page.append(
    h('footer.sources', null,
      h('span', null, `Checked ${data?.checked ?? ''}. Sources: `),
      ...g.sources.flatMap((s, i) => [
        i ? ', ' : '',
        h('a', { href: '#', click: (e: MouseEvent) => { e.preventDefault(); void api.openSource(s.url); }, title: s.url }, s.label),
      ]),
    ),
  );

  main.replaceChildren(page);
  main.scrollTop = 0;
}

// ------------------------------------------------------------------ shell

function renderMarket(): void {
  const box = $('market');
  box.replaceChildren();
  if (!data) return;
  if (data.league) box.append(h('span.league', { title: 'Trade league' }, data.league));
  if (data.exaltedPerDivine) {
    box.append(h('span.rate', { title: 'Currency Exchange rate' }, icon('Divine Orb', 'sm'), ` = ${number(data.exaltedPerDivine)} `, icon('Exalted Orb', 'sm')));
  }
  if (data.chaosPerDivine) {
    box.append(h('span.rate', { title: 'Currency Exchange rate' }, icon('Divine Orb', 'sm'), ` = ${number(data.chaosPerDivine)} `, icon('Chaos Orb', 'sm')));
  }
  if (data.pricedAt) {
    const at = new Date(data.pricedAt);
    box.append(h('span.updated', { title: 'poe.ninja refreshes about hourly' }, `prices ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`));
  }
}

function show(id: string | null): void {
  current = id && data?.guides.some((g) => g.id === id) ? id : null;
  if (current) localStorage.setItem('money-guides:current', current);
  else localStorage.removeItem('money-guides:current');
  renderNav();
  const g = data?.guides.find((x) => x.id === current);
  if (g) renderGuide(g);
  else renderOverview();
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
