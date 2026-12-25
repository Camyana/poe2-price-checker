/**
 * What the price overlay (overlay.ts) and its listings panel (listings/listings.ts)
 * both draw: prices with currency art, and the item a listing sells as the
 * game's tooltip shows it. Styled by the .price and .item-card rules in styles.css.
 */
import type { ListedItem, ListedModKind, Versus } from '../core/pricing/listed-item';
import type { Listing, Price } from '../core/pricing/types';

/** Short labels for the most common currencies; anything else shows its id. */
const CURRENCY_LABELS: Record<string, string> = {
  exalted: 'ex',
  divine: 'div',
  chaos: 'c',
  alch: 'alch',
};

/** Names for hover text. */
export const CURRENCY_NAMES: Record<string, string> = {
  exalted: 'Exalted Orb',
  divine: 'Divine Orb',
  chaos: 'Chaos Orb',
  alch: 'Orb of Alchemy',
};

export function currency(id: string): string {
  return CURRENCY_LABELS[id] ?? id;
}

export function formatAmount(n: number): string {
  if (n >= 100) return Math.round(n).toString();
  if (n >= 1) return (Math.round(n * 100) / 100).toString();
  return (Math.round(n * 10000) / 10000).toString();
}

export function timeAgo(iso?: string): string {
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
export function ageDays(iso?: string): number {
  return iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : 0;
}

/** Tiny DOM helper: el('div', { class: 'x' }, child, 'text') */
export function el<K extends keyof HTMLElementTagNameMap>(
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
export function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/* ---------- Prices with currency art ---------- */

/** Currency art for the listings on screen (from the trade site), by currency id. */
let currencyArt: Record<string, string> = {};

export function setCurrencyArt(art: Record<string, string> | undefined): void {
  currencyArt = art ?? {};
}

/**
 * "4 ex", drawn as "4 [orb]" once the orb's art loads. The short name stays
 * in the text (hidden), so it still reads and copies as "4 ex".
 */
export function priceEl(p: Price, cls = 'price'): HTMLElement {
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

/* ---------- A listing's price, seller and age ---------- */

/** The price, with what the seller really asks (when converted) or what it's worth (in another currency) under it. */
export function listingPrice(l: Listing): HTMLElement {
  return el(
    'span',
    { class: 'listing-price' },
    priceEl(l),
    l.asked ? el('small', { class: 'asked' }, `asks ${formatAmount(l.asked.amount)} ${currency(l.asked.currency)}`) : null,
    l.worth
      ? el('small', { class: 'asked', title: 'Estimated worth at Currency Exchange rates' }, `~${formatAmount(l.worth.amount)} ${currency(l.worth.currency)}`)
      : null,
  );
}

/** The seller, with a dot for how they can be bought from: instant buyout, online or offline. */
export function listingSeller(l: Listing): HTMLElement {
  // An instant buyout doesn't need the seller online, so "Offline" would mislead.
  const presence = l.instantBuyout
    ? el('span', { class: 'presence instant', title: 'Instant buyout: buy it from their merchant tab, no trade needed' })
    : l.online === undefined
      ? el('span', { class: 'presence unknown' })
      : el('span', { class: `presence${l.online ? ' online' : ''}`, title: l.online ? 'Online' : 'Offline' });
  return el(
    'span',
    { class: 'seller' },
    presence,
    el('span', { class: 'seller-name' }, l.account ?? 'Unknown seller'),
    l.own ? el('span', { class: 'you-tag', title: 'Your own listing: not counted in the estimate' }, 'You') : null,
  );
}

export function listingAge(l: Listing): HTMLElement {
  return el('span', { class: 'age', title: l.indexed ? new Date(l.indexed).toLocaleString() : '' }, l.indexed ? `${timeAgo(l.indexed)} ago` : '');
}

/* ---------- The item on sale ---------- */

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

/**
 * The listed item as the game's tooltip shows it, with the lines the search
 * matched picked out. `inPanel`: as a card of the listings panel, which has
 * room for the item's art and explains the highlight once, above the cards.
 */
export function renderItemCard(item: ListedItem, inPanel = false): HTMLElement {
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
    inPanel && item.icon ? itemArt(item.icon) : null,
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
            const side = /^[PS]/.exec(m.tiers[0]!)?.[0].toLowerCase();
            const top = m.tiers.some((t) => /^[PS]1$/.test(t)) ? ' top' : '';
            line.append(el('span', { class: `ic-tier${side ? ` t-${side}` : ''}${top}`, title: tip }, m.tiers.join(' ')));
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
    anyMatched && !inPanel ? el('div', { class: 'ic-foot' }, el('span', { class: 'ic-key' }), 'Matched your search filters') : null,
  );
}

/** The item's art, left out if it doesn't load. */
function itemArt(src: string): HTMLElement {
  const img = el('img', { src, alt: '', draggable: 'false' });
  const box = el('div', { class: 'ic-art' }, img);
  img.addEventListener('error', () => box.remove());
  return box;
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
