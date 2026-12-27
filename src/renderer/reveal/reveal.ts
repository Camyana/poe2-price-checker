/**
 * The screen check's click-through layer (Ctrl+Q, F7): tier badges beside
 * the Well of Souls reveal options, a price beside each row of a reward
 * list, what each Island Rumour leads to, and the "Checking..." pill while
 * it reads the screen.
 * src/main/reveal-overlay.ts takes the screenshot, runs the OCR and matching
 * and sends a RevealState over `window.reveal`; this file only places them.
 */
import type { RumourTier } from '../../core/expedition/rumours';
import type { RevealMatch } from '../../core/mods/reveal';
import { formatAmount } from '../../core/pricing/exchange-lookup';
import { tagPrice } from '../../core/pricing/reward-rows';
import type { RevealBridge, RevealState } from '../../shared/reveal-ipc';

declare global {
  interface Window {
    reveal: RevealBridge;
  }
}

const layer = document.getElementById('layer')!;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) if (child) node.append(child);
  return node;
}

function tierClass(tier: number | undefined, count: number | undefined): string {
  if (!tier) return 'tier-unknown';
  if (tier === 1) return 'tier-1';
  if (tier <= 3) return 'tier-high';
  if (count && tier <= Math.ceil(count / 2)) return 'tier-mid';
  return 'tier-low';
}

/** Positions go through CSSOM: the page's CSP blocks inline style attributes. */
function place(node: HTMLElement, x: number, y: number): HTMLElement {
  node.style.left = `${Math.round(x)}px`;
  node.style.top = `${Math.round(y)}px`;
  return node;
}

function badge(o: RevealMatch): HTMLElement {
  const label = o.tier ? (o.tierMax ? `T${o.tier}-${o.tierMax}` : `T${o.tier}`) : '?';
  const tier = el('div', `tier ${tierClass(o.tier, o.tierCount)}`, label, o.tierCount ? el('small', '', `/${o.tierCount}`) : null);
  const facts: (string | Node)[] = [];
  if (o.type) facts.push(o.type);
  if (o.modLevel !== undefined) facts.push(`lvl ${o.modLevel}`);
  if (o.rollPercent !== undefined) facts.push(`roll ${o.rollPercent}%`);
  const top = el('div', '', ...(o.lord ? [el('span', `pill lord-${o.lord.toLowerCase()}`, o.lord), ' '] : []), el('b', '', facts.join(' · ')));
  let note: HTMLElement | null = null;
  if (o.status === 'unknown') note = el('div', 'warn', 'Not recognised');
  else if (o.status === 'out-of-range') note = el('div', 'warn', 'Value outside every tier (misread?)');
  else if (o.tierMax) note = el('div', '', 'Roll fits two tiers');
  else if (o.status === 'fuzzy') note = el('div', '', 'Text partly misread, best match');
  return el('div', 'reveal-badge', tier, el('div', 'info', top, note));
}

const CURRENCY_LABELS: Record<string, string> = { exalted: 'ex', divine: 'div', chaos: 'c' };

type RewardState = Extract<RevealState, { status: 'rewards' }>;

/**
 * A price: "4 ex", drawn as "4 [orb]" once the orb's art loads. Art that is
 * loaded already shows at once, so the tags don't blink as gem prices come in.
 */
function priceEl(value: number, state: RewardState, cls: string): HTMLElement {
  const { amount, currency } = tagPrice(value, state.currency, state.perDivine);
  const node = el('span', cls, formatAmount(amount), el('span', 'cur', ` ${CURRENCY_LABELS[currency] ?? currency}`));
  const src = state.currencyIcons[currency];
  if (src) {
    const img = el('img', 'cur-icon');
    img.alt = '';
    img.addEventListener('load', () => node.classList.add('has-icon'));
    img.addEventListener('error', () => img.remove());
    img.src = src;
    if (img.complete && img.naturalWidth) node.classList.add('has-icon');
    node.append(img);
  }
  return node;
}

/** The big price and the small facts after it, for one row of a reward list. */
function rewardTag(row: RewardState['rows'][number], state: RewardState, best: boolean): { main: HTMLElement; info: (string | Node)[] } {
  const info: (string | Node)[] = [];
  if (row.pending) {
    return { main: el('div', 'price pending', el('div', 'spinner')), info: ['Checking trade…'] };
  }
  if (row.pile) {
    // Only one is priced: the list doesn't say how many are in the pile.
    const main = row.each !== undefined ? priceEl(row.each, state, 'price') : el('span', 'price', '?');
    if (row.each !== undefined) main.append(el('small', '', ' each'));
    return { main, info: [row.each !== undefined ? 'Pile size not shown' : 'No exchange price'] };
  }
  const priced = row.total !== undefined;
  const main = priced ? priceEl(row.total!, state, `price ${best ? 'best' : ''}`) : el('span', 'price', '?');
  if (row.gem) {
    const level = row.gem.level ? `lvl ${row.gem.level}` : row.gem.support ? '' : 'any level';
    if (level) info.push(level);
    if (row.note) info.push(row.note);
    else if (row.listed !== undefined) info.push(`${row.listed} on trade`);
  } else {
    if (priced && row.count > 1) info.push(el('span', '', priceEl(row.each!, state, 'each'), ' each'));
    if (!priced) info.push(row.id ? 'No exchange price' : 'No price found');
  }
  if (best) info.push('Best value');
  return { main, info };
}

function renderRewards(state: RewardState): void {
  // One column at the list's edge, worked out in core (rewardColumnX).
  const right = state.columnX ?? Math.max(...state.rows.map((r) => r.box.x + r.box.width));
  state.rows.forEach((row, i) => {
    const best = i === state.best;
    const { main, info } = rewardTag(row, state, best);
    const facts = el('span', '', ...info.flatMap((fact, n) => (n ? [' · ', fact] : [fact])));
    layer.append(
      place(el('div', `reveal-badge reward ${best ? 'is-best' : ''}`, main, info.length ? el('div', 'info', facts) : null), right + 18, row.box.y + row.box.height / 2),
    );
  });
  const top = Math.min(...state.rows.map((r) => r.box.y));
  // Above the price column, so it doesn't cover a row of the list.
  const from = state.rows.some((r) => r.gem)
    ? ['Prices from ', el('b', '', state.source), ' and the ', el('b', '', 'trade site')]
    : ['Currency Exchange prices from ', el('b', '', state.source)];
  const caption = el('div', 'reveal-caption reward-caption', ...from, `  ·  ${state.hotkey} hides`);
  layer.append(place(caption, right + 18, top - 22));
  if (state.warning) {
    const bottom = Math.max(...state.rows.map((r) => r.box.y + r.box.height));
    layer.append(place(el('div', 'reveal-caption reward-caption warn', state.warning), right + 18, bottom + 40));
  }
}

type RumourState = Extract<RevealState, { status: 'rumours' }>;

/** Tier colours, as the reveal badges use them: S gold, A green, then fading. */
const RUMOUR_TIER: Record<RumourTier, string> = { S: 'tier-1', A: 'tier-high', B: 'tier-mid', C: 'tier-low', D: 'tier-unknown' };

/** One rumour's tag: its tier, what it's for and where, and a line on what you find there. */
function rumourTag(row: RumourState['rows'][number]): HTMLElement {
  const r = row.rumour;
  if (r) {
    const detail = row.guessed ? `${r.detail} (guessed: the rumour was hard to read)` : r.detail;
    return el(
      'div',
      'reveal-badge rumour',
      el('div', `tier ${RUMOUR_TIER[r.tier]}`, r.tier),
      el('div', 'info', el('div', '', el('b', '', r.reward), el('span', 'where', ` · ${r.island}`)), el('div', '', detail)),
    );
  }
  const head = row.maybe ? `${row.maybe.map((m) => m.reward).join(' or ')}?` : 'Not recognised';
  const detail = row.maybe ? `Hard to read: ${row.maybe.map((m) => m.island).join(' or ')}` : `Read as "${row.text}"`;
  return el('div', 'reveal-badge rumour', el('div', 'tier tier-unknown', '?'), el('div', 'info', el('b', '', head), el('div', 'warn', detail)));
}

/**
 * A tag beside each rumour, right of the panel, or left of it when the
 * panel sits too near the right edge of the screen for the tags to fit.
 */
function renderRumours(state: RumourState): void {
  const height = Math.max(...state.rows.map((r) => r.box.height));
  // Clear of the panel's frame, which reaches past its widest text.
  const gap = Math.round(height * 1.2) + 10;
  const tags = state.rows.map((row) => {
    const tag = place(rumourTag(row), state.right + gap, row.box.y + row.box.height / 2);
    layer.append(tag);
    return tag;
  });
  const first = state.rows[0]!;
  const caption = el('div', 'reveal-caption rumour-caption', el('b', '', 'Island Rumours'), `  ·  tiers from conquestcapped.com  ·  ${state.hotkey} hides`);
  layer.append(place(caption, state.right + gap, first.box.y + first.box.height / 2 - 26));
  const widest = Math.max(...tags.map((t) => t.offsetWidth), caption.offsetWidth);
  if (state.right + gap + widest > window.innerWidth - 8) {
    for (const node of [...tags, caption]) {
      node.classList.add('flip');
      node.style.left = `${Math.round(state.left - gap)}px`;
    }
  }
}

window.reveal.onState((state: RevealState) => {
  layer.replaceChildren();
  if (state.status === 'busy') {
    const pill = el('div', 'reveal-busy', el('div', 'spinner'), el('b', '', 'Checking…'), el('span', '', `${state.hotkey} cancels`));
    layer.append(place(pill, state.at.x, state.at.y));
    return;
  }
  if (state.status === 'message') {
    layer.append(place(el('div', 'reveal-message', state.message), state.at.x, state.at.y));
    return;
  }
  if (state.status === 'rewards') {
    renderRewards(state);
    return;
  }
  if (state.status === 'rumours') {
    renderRumours(state);
    return;
  }
  const right = Math.max(...state.options.map((o) => o.box.x + o.box.width));
  for (const o of state.options) {
    layer.append(place(badge(o), right + 18, o.box.y + o.box.height / 2));
  }
  const first = state.options[0];
  if (first) {
    const centre = state.options.reduce((s, o) => s + o.box.x + o.box.width / 2, 0) / state.options.length;
    const caption = el(
      'div',
      'reveal-caption',
      'Tiers for ',
      el('b', '', state.baseLabel),
      state.baseGuessed ? ' (guessed from the options)' : '',
      `  ·  ${state.hotkey} hides`,
    );
    layer.append(place(caption, centre, Math.min(...state.options.map((o) => o.box.y)) - 14));
  }
});
