/**
 * What the simulator's two screens share: the market's prices, the pictures
 * of the currencies, and how an item and its modifiers look.
 */
import {
  affixLines,
  affixTier,
  BASE,
  BY_HAND,
  currencyArt,
  emptySockets,
  shownLines,
  socketsOf,
  type Affix,
  type CraftItem,
  type CraftSession,
  type ItemPool,
  type Step,
} from '../../core/crafting';
import { formatAmount } from '../../core/pricing/exchange-lookup';
import type { CraftingPrices } from '../../shared/crafting-ipc';
import { button, el, type Child } from './dom';
import { anvil, hiddenGlyphs, pencil, trail, wellGlyph } from './glyphs';

// ---------------------------------------------------------------- prices

let prices: CraftingPrices | undefined;
/** In Exalted Orbs, by name. */
let known: Record<string, number> = {};

export function setPrices(next: CraftingPrices): void {
  prices = next;
  known = {};
  for (const [name, { exalted }] of Object.entries(next.items)) if (exalted !== undefined) known[name] = exalted;
}

export const havePrices = () => prices !== undefined;
export const knownPrices = () => known;
export const priceOf = (name: string): number | undefined => known[name];

/** In Divine Orbs once `like` is worth one: the price itself, or one it's told next to. */
export function priceText(exalted: number, like = exalted): string {
  const divine = prices?.divine;
  return divine && like >= divine ? `${formatAmount(exalted / divine)} div` : `${formatAmount(exalted)} ex`;
}

// ---------------------------------------------------------------- pictures

/** The address each currency's art was last shown from, so drawing it again doesn't blink. */
const shownArt = new Map<string, string>();

const drawn: Record<string, () => Node> = {
  'Well of Souls': wellGlyph,
  'Reforging Bench': anvil,
  [BY_HAND]: pencil,
  [BASE]: trail,
};

/** A currency's art. Its initials only when none of the places that have it answers. */
export function icon(name: string): HTMLElement {
  if (Object.hasOwn(drawn, name)) return el('span', 'icon', drawn[name]!());
  const frame = el('span', 'icon');
  const places = [...new Set([shownArt.get(name), currencyArt(name), prices?.items[name]?.icon])].filter((src) => src !== undefined);
  const img = el('img');
  img.alt = '';
  img.draggable = false;
  img.decoding = 'sync';
  const next = () => {
    const src = places.shift();
    if (src) img.src = src;
    else img.replaceWith(el('span', 'initials', initials(name)));
  };
  img.addEventListener('load', () => shownArt.set(name, img.src));
  img.addEventListener('error', next);
  frame.append(img);
  next();
  return frame;
}

function initials(name: string): string {
  return name
    .replace(/^(Omen of|Orb of|Essence of|Greater|Perfect|Lesser)\s+/g, '')
    .split(/\s+/)
    .filter((w) => /^[A-Z]/.test(w))
    .map((w) => w[0])
    .slice(0, 2)
    .join('');
}

/** Currencies with how many of each, and what they cost when pointed at. */
export function spentChips(spent: readonly { name: string; count: string; cost?: number | undefined }[]): HTMLElement {
  return el(
    'div',
    'spent',
    ...spent.map(({ name, count, cost }) => {
      const chip = el('span', 'spent-item', icon(name), el('span', 'spent-count', `×${count}`));
      chip.title = cost === undefined ? name : `${name}: ${priceText(cost)}`;
      return chip;
    }),
  );
}

// ---------------------------------------------------------------- modifiers

export const affixText = (affix: Affix) => affixLines(affix).map((l) => l.text).join(' / ');

/** The look and the tag of a modifier that isn't an ordinary one, as the game sets them apart. */
export function affixStyle(affix: Affix): { tone: string; tag?: string } {
  switch (affix.pending?.kind) {
    case 'desecrated':
      return { tone: 'tone-desecrated hidden-mod' };
    case 'forgemark':
      return { tone: 'tone-forgemark' };
    case 'bloodmark':
      return { tone: 'tone-bloodforged tone-bloodmark' };
  }
  if (affix.bloodforged) return { tone: 'tone-bloodforged', tag: 'Bloodforged' };
  if (affix.fractured) return { tone: 'tone-fractured', tag: 'Fractured' };
  if (affix.desecrated) return { tone: 'tone-desecrated', tag: 'Desecrated' };
  if (affix.crafted) return { tone: 'tone-crafted', tag: 'Crafted' };
  return { tone: '' };
}

/** A modifier's text; the runes of one that is still hidden. */
export const affixBody = (affix: Affix, text = affixText(affix)): Node =>
  affix.pending?.kind === 'desecrated' ? hiddenGlyphs(affix.side, text) : document.createTextNode(text);

export function lineRow(gutter: string, cls: string, text: string | Node, range?: string, ...end: Child[]): HTMLElement {
  return el(
    'div',
    `tt-line ${cls}`,
    el('span', 'tt-gutter', gutter),
    el('span', 'tt-text', text),
    el('span', 'line-end', range ? el('span', 'range', range) : null, ...end),
  );
}

/** Every line of a modifier, its tier and what makes it special; `end` goes behind the first. */
export function affixRows(pool: ItemPool, affix: Affix, ...end: Child[]): HTMLElement[] {
  const { tag } = affixStyle(affix);
  return affixLines(affix).map((line, i) =>
    i
      ? lineRow('', '', line.text, line.range)
      : lineRow(
          `${affix.side}${affixTier(pool, affix) ?? ''}`,
          '',
          affixBody(affix, line.text),
          line.range,
          affix.pending?.lord && el('span', 'tt-tag', affix.pending.lord),
          tag && el('span', 'tt-tag', tag),
          ...end,
        ),
  );
}

export function weightText(weight: number, guess: boolean): HTMLElement {
  const cell = el('span', `weight${guess ? ' guess' : ''}`, `${guess ? '~' : ''}${weight.toLocaleString('en-US')}`);
  if (guess) cell.title = 'Nobody has published this weight, so it’s a stand-in taken from similar modifiers.';
  return cell;
}

// ---------------------------------------------------------------- the item

/** Its name plate. */
export function banner(rarity: CraftItem['rarity'], base: string, name?: string): HTMLElement {
  return el(
    'div',
    `banner rarity-${rarity}`,
    el('span', 'banner-cap left'),
    el('div', 'banner-text', name && rarity === 'Rare' ? el('div', 'item-name', name) : null, el('div', 'item-base', base)),
    el('span', 'banner-cap right'),
  );
}

/** Enchantments, runes and implicits: what crafting leaves alone. */
export function fixedRows(item: CraftItem): HTMLElement[] {
  const lines = (list: CraftItem['implicits'], cls: string) =>
    list.flatMap((s) => shownLines([s.line], s.values).map((l) => lineRow('', s.rune ? 'tone-runic' : cls, l.text, l.range)));
  const rows = [...lines(item.enchants, 'tone-enchant'), ...lines(item.implicits, 'tone-implicit')];
  return rows.length ? [...rows, el('div', 'tt-sep')] : [];
}

/** What a path starts from. */
export const baseName = (base: Pick<CraftItem, 'rarity'>) => (base.rarity === 'Normal' ? 'White base' : 'Blue base');

/** The item's sockets, with the runes in them. */
export function socketRow(item: CraftItem): HTMLElement | null {
  const sockets = socketsOf(item);
  if (!sockets) return null;
  const runes = item.enchants.filter((e) => e.rune !== undefined).slice(0, sockets);
  const row = el(
    'div',
    'sockets',
    ...runes.map(({ rune, line }) => {
      const socket = el('span', 'socket filled', rune ? icon(rune) : null);
      socket.title = rune ? `${rune}: ${line}` : line;
      return socket;
    }),
    ...Array.from({ length: emptySockets(item) }, () => {
      const socket = el('span', 'socket');
      socket.title = 'An empty socket';
      return socket;
    }),
  );
  row.setAttribute('aria-label', `${sockets} ${sockets === 1 ? 'socket' : 'sockets'}, ${emptySockets(item)} empty`);
  return row;
}

export const itemFlags = (item: CraftItem): HTMLElement | null => {
  const flags = [item.corrupted && 'Corrupted', item.sanctified && 'Sanctified', item.mirrored && 'Mirrored'].filter(Boolean);
  return flags.length ? el('div', 'item-flags tone-corrupted', flags.join(' · ')) : null;
};

// ---------------------------------------------------------------- the history

const CHANGE_SIGN = { add: '●', remove: '✕', reveal: '●', lock: '◆' } as const;

/** What a step changed, in lines. */
export function changeLines({ label, changes: { list, rerolled, rarity }, note }: Step): Child[] {
  return [
    rarity && el('span', `step-change rarity-${rarity}`, `Now ${rarity}`),
    ...list.map((c) =>
      el(
        'span',
        `step-change is-${c.kind} ${affixStyle(c.affix).tone}`,
        el('span', 'step-sign', CHANGE_SIGN[c.kind]),
        el('span', 'step-text', c.kind === 'lock' && 'Fractured: ', affixBody(c.affix)),
      ),
    ),
    rerolled && el('span', 'step-change', label === BY_HAND ? 'Values changed' : 'New values rolled'),
    note && el('span', 'step-change', note),
  ];
}

/** What a step used up, in Exalted Orbs; undefined when one of it has no price. */
export function stepCost(spent: readonly string[]): number | undefined {
  const costs = spent.map(priceOf);
  return costs.every((c) => c !== undefined) ? costs.reduce((sum, c) => sum + c, 0) : undefined;
}

/** The steps of a craft; clicking one goes to the item as it was after it. */
export function stepList(session: CraftSession, start: string, goTo: (count: number) => void): HTMLElement {
  const { steps, stepCount: now } = session;
  const row = (index: number, name: string, art: Node | null, cost: string, ...lines: Child[]) => {
    const b = button(
      `step${index > now ? ' undone' : ''}`,
      () => goTo(index),
      art,
      el('span', 'step-body', el('span', 'step-head', el('span', 'step-name', name), cost && el('span', 'step-cost', cost)), ...lines),
    );
    b.setAttribute('aria-current', String(index === now));
    b.title = index === now ? 'The item as it is now' : index > now ? 'Go forward to here again' : 'Go back to here';
    return b;
  };
  return el(
    'div',
    'steps',
    row(0, start, null, '', el('span', 'step-change', `${session.start.rarity} ${session.start.base}`)),
    ...steps.map((step, i) => {
      const cost = step.spent.length ? stepCost(step.spent) : undefined;
      const omens = step.spent.slice(1).map((name) => el('span', 'step-omen', icon(name), name));
      return row(i + 1, step.label, icon(step.label), cost === undefined ? '' : priceText(cost), ...omens, ...changeLines(step));
    }),
  );
}
