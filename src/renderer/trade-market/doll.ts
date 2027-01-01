/**
 * The Trade market's pictures of a build: the equipment screen laid out
 * like the game's inventory (weapons either side, helmet, body, gloves,
 * boots, belt, rings and amulet, then flasks and charms, jewels and the
 * weapon swap), and items drawn as the game's tooltips. Slots show the
 * item's art when the build came with it (poe.ninja does; a PoB file
 * doesn't), else an outline of what goes there.
 */
import type { ItemSocket } from '../../core/pob/item-sockets';
import type { BuildSlotView, BuildView, ItemCard } from '../../shared/trade-market-ipc';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

// ---------------------------------------------------------------- outlines

type Glyph = 'weapon' | 'bow' | 'quiver' | 'shield' | 'focus' | 'helmet' | 'body' | 'gloves' | 'boots' | 'belt' | 'ring' | 'amulet' | 'flask' | 'charm' | 'jewel';

/** Outline drawings (16x16 grid), for slots without art. */
const GLYPHS: Record<Glyph, string[]> = {
  weapon: ['M12.5 2.5 6 9l1 1 6.5-6.5z', 'M4.5 9.5l2 2', 'M5.5 10.5 3 13'],
  bow: ['M4 2.5c5 1.5 7.5 5 7.5 11', 'M4 2.5 11.5 13.5', 'M3 7.5 8.5 4'],
  quiver: ['M5.5 5h5l-1 9h-3z', 'M6.5 5 5 2', 'M8 5V1.5', 'M9.5 5 11 2'],
  shield: ['M8 2 3 4v4c0 3 2.2 5 5 6 2.8-1 5-3 5-6V4z'],
  focus: ['M8 2a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M6 10l-1 4h6l-1-4'],
  helmet: ['M3 10a5 5 0 0 1 10 0v3H9.5v-2.5h-3V13H3z', 'M8 5V3'],
  body: ['M5.5 2.5 3 4l1 3 1.5-.5V14h5V6.5L12 7l1-3-2.5-1.5L8 4z'],
  gloves: ['M5 14V8.5L4 6l1-.5 1 1.5V3h1v4h.5V2.5h1V7h.5V3h1v5l1-1.5 1 .5-1.5 3V14z'],
  boots: ['M6 2.5h3v7l4 2v2H4.5V11L6 9.5z'],
  belt: ['M2 7h12v3H2z', 'M7 6.5h2.5v4H7z'],
  ring: ['M8 4.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M6.5 4.5 8 2.5l1.5 2'],
  amulet: ['M4 2.5c0 4 2 6 4 6s4-2 4-6', 'M8 8.5l-2 2.5 2 2.5 2-2.5z'],
  flask: ['M6.5 2h3v3l2.5 4v4.5H4V9l2.5-4z', 'M4.5 10h7'],
  charm: ['M8 2.5 12 8l-4 5.5L4 8z', 'M8 5.5 10 8l-2 2.5L6 8z'],
  jewel: ['M8 2.5 12.5 5v6L8 13.5 3.5 11V5z', 'M8 2.5v11', 'M3.5 5 12.5 11', 'M12.5 5 3.5 11'],
};

const SHIELDS = new Set(['Shields', 'Tower Shields', 'Bucklers', 'Crest Shields', 'Targes']);

export function glyphFor(slot: string, itemClass?: string): Glyph {
  if (itemClass === 'Quivers') return 'quiver';
  if (itemClass === 'Bows' || itemClass === 'Crossbows') return 'bow';
  if (itemClass && SHIELDS.has(itemClass)) return 'shield';
  if (itemClass === 'Foci') return 'focus';
  if (slot.startsWith('Weapon')) return 'weapon';
  if (slot === 'Helmet') return 'helmet';
  if (slot === 'Body Armour') return 'body';
  if (slot === 'Gloves') return 'gloves';
  if (slot === 'Boots') return 'boots';
  if (slot === 'Belt') return 'belt';
  if (slot.startsWith('Ring')) return 'ring';
  if (slot === 'Amulet') return 'amulet';
  if (slot.startsWith('Flask')) return 'flask';
  if (slot.startsWith('Charm')) return 'charm';
  return 'jewel';
}

export function glyph(kind: Glyph): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('glyph');
  for (const d of GLYPHS[kind]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// ---------------------------------------------------------------- rune sockets

/** One socket with the rune in it, or empty. */
function socketPicture(s: ItemSocket): HTMLElement {
  const box = el('span', `rune-socket${s.rune === undefined ? ' empty' : ''}`);
  if (s.icon) {
    const img = el('img');
    img.src = s.icon;
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', () => img.replaceWith(el('span', 'rune-any')));
    box.append(img);
  } else if (s.rune !== undefined) box.append(el('span', 'rune-any'));
  return box;
}

/** An item's sockets laid over its picture in a column, as in game; two columns when they don't fit under each other. */
export function socketsOver(sockets: readonly ItemSocket[] | undefined, rows: number): HTMLElement[] {
  if (!sockets?.length) return [];
  const box = el('span', `rune-sockets${sockets.length > rows ? ' wide' : ''}`);
  box.append(...sockets.map(socketPicture));
  return [box];
}

/** What's in the sockets, by name: the same runes together. */
function socketLines(sockets: readonly ItemSocket[]): HTMLElement {
  const box = el('div', 'ic-runes');
  const groups = new Map<string | undefined, ItemSocket[]>();
  for (const s of sockets) groups.set(s.rune, [...(groups.get(s.rune) ?? []), s]);
  // The empty ones last.
  for (const [rune, same] of [...groups].sort((a, b) => Number(a[0] === undefined) - Number(b[0] === undefined))) {
    const line = el('div', `ic-rune${rune ? '' : ' plain'}`);
    const n = same.length;
    line.append(...same.map(socketPicture), el('span', undefined, rune || `${rune === undefined ? `${n > 1 ? n : ''} empty ` : `${n} `}socket${n > 1 ? 's' : ''}`.trim()));
    box.append(line);
  }
  return box;
}

// ---------------------------------------------------------------- item tooltips

export function rarityClass(rarity: string): string {
  return `rarity-${rarity.toLowerCase().replace(/[^a-z]+/g, '-')}`;
}

/** An item drawn like the game's tooltip: name band in its rarity's colour, properties, requirements, mods. */
export function itemCard(card: ItemCard, opts: { art?: boolean } = {}): HTMLElement {
  const box = el('div', `item-card ${rarityClass(card.rarity)}`);
  if (opts.art) {
    const art = el('div', 'ic-art');
    if (card.icon) {
      const img = el('img');
      img.src = card.icon;
      img.alt = '';
      img.loading = 'lazy';
      art.append(img);
    } else art.append(glyph(classGlyph(card.itemClass)));
    art.append(...socketsOver(card.sockets, 3));
    box.append(art);
  }
  const head = el('div', 'ic-head');
  if (card.name) head.append(el('div', 'ic-name', card.name));
  head.append(el('div', card.name ? 'ic-base' : 'ic-name', card.base));
  box.append(head);
  const body = el('div', 'ic-body');
  const section = (cls: string, lines: string[]) => {
    if (!lines.length) return;
    if (body.childElementCount) body.append(el('div', 'ic-sep'));
    const s = el('div', cls);
    for (const line of lines) s.append(el('div', 'ic-line', line));
    body.append(s);
  };
  section('ic-props', [...(card.itemClass ? [oneOf(card.itemClass)] : []), ...card.properties]);
  section('ic-req', [...(card.requirements ? [`Requires ${card.requirements}`] : []), ...(card.itemLevel !== undefined ? [`Item Level: ${card.itemLevel}`] : [])]);
  if (card.sockets?.length) {
    if (body.childElementCount) body.append(el('div', 'ic-sep'));
    body.append(socketLines(card.sockets));
  }
  const implicitSide = new Set(['implicit', 'rune', 'enchant', 'skill']);
  const implicit = card.mods.filter((m) => implicitSide.has(m.source));
  const explicit = card.mods.filter((m) => !implicitSide.has(m.source));
  for (const group of [implicit, explicit]) {
    if (!group.length) continue;
    if (body.childElementCount) body.append(el('div', 'ic-sep'));
    const s = el('div', 'ic-mods');
    for (const m of group) s.append(el('div', `ic-line mod-${m.source}`, m.text));
    body.append(s);
  }
  if (card.flags.length) {
    if (body.childElementCount) body.append(el('div', 'ic-sep'));
    const s = el('div', 'ic-flags');
    for (const f of card.flags) s.append(el('div', 'ic-line', f));
    body.append(s);
  }
  box.append(body);
  return box;
}

/** The game's name for a kind of item, for one of them: "Body Armours" -> "Body Armour". */
function oneOf(itemClass: string): string {
  if (itemClass === 'Boots' || itemClass === 'Gloves') return itemClass;
  if (itemClass === 'Foci') return 'Focus';
  return itemClass.replace(/([Ss])taves$/, '$1taff').replace(/s$/, '');
}

/** A glyph by item class alone (an item not in a slot yet). */
export function classGlyph(itemClass?: string): Glyph {
  if (!itemClass) return 'jewel';
  const byClass: Record<string, Glyph> = {
    Helmets: 'helmet',
    'Body Armours': 'body',
    Gloves: 'gloves',
    Boots: 'boots',
    Belts: 'belt',
    Rings: 'ring',
    Amulets: 'amulet',
    Charms: 'charm',
    'Life Flasks': 'flask',
    'Mana Flasks': 'flask',
    Quivers: 'quiver',
  };
  if (byClass[itemClass]) return byClass[itemClass]!;
  if (/Jewel/.test(itemClass)) return 'jewel';
  if (itemClass === 'Bows' || itemClass === 'Crossbows') return 'bow';
  if (SHIELDS.has(itemClass)) return 'shield';
  if (itemClass === 'Foci') return 'focus';
  return 'weapon';
}

// ---------------------------------------------------------------- the floating tooltip

const tooltip = () => document.getElementById('tooltip')!;

/** Shows an item's tooltip by the pointer (kept on screen). */
export function showTooltip(card: ItemCard, x: number, y: number, label?: string): void {
  const tip = tooltip();
  tip.replaceChildren();
  if (label) tip.append(el('div', 'tip-label', label));
  tip.append(itemCard(card));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  const left = x + 18 + width > innerWidth ? Math.max(8, x - 18 - width) : x + 18;
  const top = Math.min(Math.max(8, y - 20), Math.max(8, innerHeight - height - 8));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

export function hideTooltip(): void {
  tooltip().hidden = true;
}

// ---------------------------------------------------------------- the equipment screen

/** Grid places (column, row, width, height) on the 8 x 6 inventory, as in game. */
const PLACES: Record<string, [number, number, number, number]> = {
  main: [1, 1, 2, 4],
  off: [7, 1, 2, 4],
  Helmet: [4, 1, 2, 2],
  Amulet: [6, 2, 1, 1],
  'Ring 3': [3, 2, 1, 1],
  'Body Armour': [4, 3, 2, 3],
  'Ring 1': [3, 4, 1, 1],
  'Ring 2': [6, 4, 1, 1],
  Gloves: [1, 5, 2, 2],
  Belt: [4, 6, 2, 1],
  Boots: [7, 5, 2, 2],
};

export interface DollOptions {
  view: BuildView;
  /** Slots the item being compared can go in: drawn as choices. */
  choices?: string[];
  /** The slot picked (the one compared against, or opened). */
  target?: string;
  /** What the picked slot says: "Replaces". */
  targetLabel?: string;
  /** The item going in the picked slot, drawn faintly over it. */
  incoming?: ItemCard;
  /** Smaller squares (the Compare view). */
  compact?: boolean;
  onSlot?(slot: string): void;
  /** The slot whose card shows beside the screen, so it needs no tooltip. */
  quiet?: string;
}

/** The equipment screen of a build. */
export function doll(opts: DollOptions): HTMLElement {
  const { view } = opts;
  const bySlot = new Map(view.slots.map((s) => [s.slot, s]));
  const ws1 = view.weaponSet !== 2;
  const mainSlot = ws1 ? 'Weapon 1' : 'Weapon 1 Swap';
  const offSlot = ws1 ? 'Weapon 2' : 'Weapon 2 Swap';
  const swapMain = ws1 ? 'Weapon 1 Swap' : 'Weapon 1';
  const swapOff = ws1 ? 'Weapon 2 Swap' : 'Weapon 2';

  const root = el('div', `doll${opts.compact ? ' compact' : ''}${opts.choices ? ' choosing' : ''}`);
  const grid = el('div', 'doll-grid');
  const slotBox = (slot: string, place?: [number, number, number, number], extra = '') => {
    const filled = bySlot.get(slot);
    const isChoice = !!opts.choices?.includes(slot);
    const isTarget = opts.target === slot;
    const box = el('button', `slot${extra}${filled ? ` filled ${rarityClass(filled.item.rarity)}` : ' empty'}${isChoice ? ' choice' : ''}${isTarget ? ' target' : ''}`);
    box.type = 'button';
    box.dataset.slot = slot;
    if (place) {
      box.style.gridColumn = `${place[0]} / span ${place[2]}`;
      box.style.gridRow = `${place[1]} / span ${place[3]}`;
    }
    const label = slotName(slot, filled);
    box.setAttribute('aria-label', filled ? `${label}: ${filled.item.name ?? filled.item.base}` : `${label}: empty`);
    if (opts.choices && !isChoice) box.disabled = true;
    const art = el('span', 'slot-art');
    if (filled?.item.icon) {
      const img = el('img');
      img.src = filled.item.icon;
      img.alt = '';
      img.draggable = false;
      art.append(img);
    } else art.append(glyph(glyphFor(slot, filled?.item.itemClass)));
    box.append(art);
    // Compare's small squares only pick the slot.
    if (!opts.compact) box.append(...socketsOver(filled?.item.sockets, place ? place[3] + 1 : 3));
    if (filled && !filled.item.icon && !opts.compact) box.append(el('span', 'slot-name', filled.item.name ?? filled.item.base));
    if (isTarget && opts.incoming) {
      const ghost = el('span', 'slot-incoming');
      if (opts.incoming.icon) {
        const img = el('img');
        img.src = opts.incoming.icon;
        img.alt = '';
        ghost.append(img);
      }
      box.append(ghost);
    }
    if (isTarget && opts.targetLabel) box.append(el('span', 'slot-ribbon', opts.targetLabel));
    if (filled) {
      const show = (e: PointerEvent) => {
        if (opts.quiet !== slot) showTooltip(filled.item, e.clientX, e.clientY, label);
      };
      box.addEventListener('pointerenter', show);
      box.addEventListener('pointermove', show);
      box.addEventListener('pointerleave', hideTooltip);
    } else box.title = `${label}: empty`;
    if (opts.onSlot && !box.disabled) box.addEventListener('click', () => {
      hideTooltip();
      opts.onSlot!(slot);
    });
    return box;
  };

  grid.append(slotBox(mainSlot, PLACES.main, ' weapon'), slotBox(offSlot, PLACES.off, ' weapon'));
  for (const slot of ['Helmet', 'Amulet', 'Body Armour', 'Ring 1', 'Ring 2', 'Gloves', 'Belt', 'Boots']) grid.append(slotBox(slot, PLACES[slot]));
  if (bySlot.has('Ring 3') || opts.choices?.includes('Ring 3')) grid.append(slotBox('Ring 3', PLACES['Ring 3']));
  root.append(grid);

  // Belt row: life flask, three charms, mana flask (as the game lays them out).
  const belt = el('div', 'doll-row belt-row');
  belt.append(...['Flask 1', 'Charm 1', 'Charm 2', 'Charm 3', 'Flask 2'].map((s) => slotBox(s, undefined, s.startsWith('Flask') ? ' flask' : ' charm')));
  root.append(belt);

  const extras = el('div', 'doll-extras');
  const swap = el('div', 'doll-swap');
  // The game's equipment screen shows the set in use; the other one sits below.
  swap.append(el('div', 'doll-caption', `Weapon set ${ws1 ? 2 : 1}`));
  const swapRow = el('div', 'doll-row');
  swapRow.append(slotBox(swapMain, undefined, ' small'), slotBox(swapOff, undefined, ' small'));
  swap.append(swapRow);
  extras.append(swap);
  const jewels = view.slots.filter((s) => s.group === 'jewel');
  if (jewels.length) {
    const box = el('div', 'doll-jewels');
    box.append(el('div', 'doll-caption', `Jewels (${jewels.length})`));
    const row = el('div', 'doll-row jewel-row');
    row.append(...jewels.map((j) => slotBox(j.slot, undefined, ' jewel')));
    box.append(row);
    extras.append(box);
  }
  root.append(extras);
  return root;
}

/** A slot's name for people: "Main hand", "Ring 1", "Jewel 2". */
export function slotName(slot: string, filled?: BuildSlotView, view?: BuildView): string {
  if (filled) return filled.label;
  const shown = view?.slots.find((s) => s.slot === slot);
  if (shown) return shown.label;
  if (slot === 'Weapon 1') return 'Main hand';
  if (slot === 'Weapon 2') return 'Off hand';
  if (slot === 'Weapon 1 Swap') return 'Main hand (set 2)';
  if (slot === 'Weapon 2 Swap') return 'Off hand (set 2)';
  return slot;
}
