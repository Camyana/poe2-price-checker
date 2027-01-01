/**
 * The item creator's editor: one item's rarity, stats with their tiers and
 * rolls, runes, quality, corruption and anointment. item-maker.ts holds the
 * item and asks Path of Building about it; what fits on an item is decided
 * in core/pob/item-maker.ts.
 */
import { runeArt } from '../../core/pob/item-art';
import { namedSockets } from '../../core/pob/item-sockets';
import {
  gearName,
  kindOf,
  MAX_CORRUPTIONS,
  modRolls,
  rolledLine,
  rolledMod,
  rollsAt,
  type ItemCheck,
  type ItemMaker,
  type MadeItem,
  type MadeLine,
  type MadeMod,
  type MadeRarity,
  type MakerBase,
  type MakerMod,
  type MakerRune,
  type ModFamily,
  type ModState,
} from '../../core/pob/item-maker';
import { affinityKind, clampRoll, rangesIn, type UniqueChoice } from '../../core/pob/jewel-maker';
import { el, socketsOver } from '../trade-market/doll';
import { button, toast } from '../trade-market/ui';
import type { StatKind } from '../../core/pob/stat-kinds';
import { isSimple } from '../trade-market/mode';
import { simpleStats } from './item-editor-simple';
import { rollSliders } from './jewel-maker';
import { itemPicture } from './item-picture';

export type EditorTab = 'stats' | 'runes' | 'quality' | 'anoint';

/** Where the editor was left: which part is open, what's typed in its search boxes. */
export interface EditorUi {
  tab: EditorTab;
  side: 'Prefix' | 'Suffix';
  search: string;
  /** The kind of stat ("life", "fire") or source ("desecrated") the list is narrowed to. */
  tag?: string;
  source?: ModFamily['source'];
  /** The kind of stat being added in Simple mode. */
  kind?: StatKind;
  /** The socket being filled. */
  socket: number;
  runeSearch: string;
  anointSearch: string;
  choiceSearch: Record<string, string>;
  /** Where new stats start in their range: 0 lowest, 1 highest. */
  part: number;
}

export const freshUi = (): EditorUi => ({ tab: 'stats', side: 'Prefix', search: '', socket: 0, runeSearch: '', anointSearch: '', choiceSearch: {}, part: 0.5 });

/** What the editor needs from the page around it. */
export interface Editing {
  maker: ItemMaker;
  item: MadeItem;
  /** Path of Building's last reading of the item. */
  check?: ItemCheck;
  ui: EditorUi;
  /** Whether PoB understands a stat's line; undefined while it hasn't said. */
  known(line: string): boolean | undefined;
  /** Another version of the item: redraws the editor. */
  change(item: MadeItem): void;
  /** Only its rolls moved (`what`: which slider), so the editor stays as it is. */
  roll(item: MadeItem, what: string): void;
  redraw(): void;
  /** Goes to the list of bases to pick another one. */
  pickBase(): void;
  tip(e: MouseEvent, content: HTMLElement): void;
  hideTip(): void;
}

const isAnoint = (l: MadeLine) => /^Allocates /.test(l.text);

export function editor(ctx: Editing): HTMLElement[] {
  const { item, maker, ui } = ctx;
  const base = maker.base(item.base)!;
  const tabs = editorTabs(ctx, base);
  if (!tabs.some((t) => t.id === ui.tab)) ui.tab = 'stats';
  const bar = el('div', 'im-tabs');
  bar.setAttribute('role', 'tablist');
  for (const t of tabs) {
    const b = button('', `im-tab${ui.tab === t.id ? ' on' : ''}`, () => {
      ui.tab = t.id;
      ctx.redraw();
    });
    b.dataset.part = t.id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(ui.tab === t.id));
    b.append(el('span', undefined, t.label));
    if (t.count) b.append(el('span', 'im-tab-count', t.count));
    bar.append(b);
  }
  const part = ui.tab === 'runes' ? runesPart(ctx, base) : ui.tab === 'quality' ? qualityPart(ctx, base) : ui.tab === 'anoint' ? anointPart(ctx) : statsPart(ctx, base);
  return [head(ctx, base), bar, ...part];
}

function editorTabs(ctx: Editing, base: MakerBase): { id: EditorTab; label: string; count?: string }[] {
  const { item, maker } = ctx;
  const simple = isSimple();
  const out: { id: EditorTab; label: string; count?: string }[] = [{ id: 'stats', label: 'Stats', ...(item.mods.length ? { count: String(item.mods.length) } : {}) }];
  const sockets = maker.maxSockets(item);
  if (sockets) out.push({ id: 'runes', label: 'Runes', count: `${item.sockets.filter(Boolean).length}/${item.sockets.length}` });
  if (simple) {
    // Quality and corruption are Advanced's.
  } else if (canCorrupt(base)) out.push({ id: 'quality', label: 'Quality and corruption', ...(item.corrupted ? { count: 'Corrupted' } : item.quality ? { count: `${item.quality}%` } : {}) });
  else if (base.quality) out.push({ id: 'quality', label: 'Quality', ...(item.quality ? { count: `${item.quality}%` } : {}) });
  if (maker.canAnoint(item)) out.push({ id: 'anoint', label: 'Anoint', ...(item.enchants.some(isAnoint) ? { count: '1' } : {}) });
  return out;
}

const canCorrupt = (base: MakerBase) => base.type !== 'Flask' && base.type !== 'Charm';

// ---------------------------------------------------------------- the item itself

function head(ctx: Editing, base: MakerBase): HTMLElement {
  const { item, maker } = ctx;
  const box = el('div', 'im-head');
  const art = el('div', 'im-head-art');
  art.append(itemPicture(base.name, kindOf(base)?.itemClass, item.rarity === 'Unique' ? item.name : undefined), ...socketsOver(namedSockets(item.sockets.length, item.sockets.map((r) => r || undefined)), 3));
  box.append(art);
  const words = el('div', 'im-head-words');

  const simple = isSimple();
  const title = el('div', 'im-row');
  if (item.rarity === 'Rare' && !simple) {
    const name = el('input', 'im-name');
    name.value = item.name;
    name.placeholder = 'Name';
    name.maxLength = 40;
    name.setAttribute('aria-label', 'Name');
    name.addEventListener('input', () => ctx.roll({ ...ctx.item, name: name.value }, 'name'));
    title.append(name, button('New name', 'btn ghost small', () => ctx.change({ ...ctx.item, name: gearName(base.type) })));
  } else {
    title.append(el('h3', `rarity-text-${item.rarity.toLowerCase()}`, item.rarity === 'Unique' || (item.rarity === 'Rare' && item.name) ? item.name : item.rarity === 'Magic' ? maker.magicName(item) : base.name));
  }
  words.append(title);

  const about = el('div', 'im-row');
  about.append(el('span', 'im-base', base.name));
  if (item.rarity !== 'Unique') about.append(button('Change base', 'btn ghost small', () => ctx.pickBase(), 'Pick another base: the stats that can roll there stay'));
  words.append(about);
  if (simple) {
    box.append(words);
    return box;
  }

  const row = el('div', 'im-row');
  if (item.rarity === 'Unique') {
    row.append(el('span', 'im-badge unique', 'Unique'));
  } else {
    const seg = el('div', 'jm-seg');
    const kinds: MadeRarity[] = base.type === 'Flask' || base.type === 'Charm' ? ['Normal', 'Magic'] : ['Normal', 'Magic', 'Rare'];
    const says: Record<string, string> = { Normal: 'No stats of its own', Magic: 'One prefix and one suffix', Rare: 'Up to three prefixes and three suffixes' };
    for (const r of kinds) seg.append(button(r, `jm-seg-btn ${r.toLowerCase()}${item.rarity === r ? ' on' : ''}`, () => setRarity(ctx, base, r), says[r]));
    row.append(seg);
  }
  const level = el('label', 'im-level');
  const input = el('input', 'jm-roll-num');
  input.type = 'number';
  input.min = '1';
  input.max = '100';
  input.value = String(item.itemLevel);
  input.addEventListener('change', () => {
    const n = Math.round(Number(input.value));
    ctx.change({ ...ctx.item, itemLevel: Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : ctx.item.itemLevel });
  });
  level.title = 'The better tiers of a stat need a higher item level';
  level.append(el('span', 'jm-label', 'Item level'), input);
  row.append(level);
  words.append(row);
  box.append(words);
  return box;
}

function setRarity(ctx: Editing, base: MakerBase, rarity: MadeRarity): void {
  const { item, maker } = ctx;
  if (item.rarity === rarity) return;
  const next: MadeItem = { ...item, rarity };
  if (rarity === 'Rare' && !next.name) next.name = gearName(base.type);
  // As many of its stats as fit stay, the first ones first.
  const limit = maker.limits(next);
  const on = { Prefix: 0, Suffix: 0 };
  next.mods = item.mods.filter((m) => {
    const type = maker.mod(m.id)?.type;
    return (type === 'Prefix' || type === 'Suffix') && ++on[type] <= limit[type];
  });
  ctx.change(next);
}

// ---------------------------------------------------------------- stats

function statsPart(ctx: Editing, base: MakerBase): HTMLElement[] {
  const { item, maker } = ctx;
  const out: HTMLElement[] = [];
  const simple = isSimple();
  if (!simple && hasRolls(ctx)) out.push(rollPresets(ctx));
  maker
    .choicesOf(item)
    .filter((c) => c.options.length > 1)
    .forEach((c, i, all) => out.push(choiceBox(ctx, c, i, all.length)));
  if (simple) return [...out, ...simpleStats(ctx, base)];
  const implicits = item.implicits.filter((l) => l.text);
  if (implicits.length) out.push(linesBox(ctx, 'implicits', item.rarity === 'Unique' ? 'From its base' : 'Comes with the base'));
  if (item.rarity === 'Unique') {
    if (item.lines.some((l) => !l.own)) out.push(linesBox(ctx, 'lines', 'Its stats'));
  } else if (item.rarity !== 'Normal') {
    out.push(affixes(ctx, base), modPicker(ctx, base));
  } else {
    out.push(el('p', 'jm-sub', 'A normal item has no stats of its own. Make it magic or rare above to add some.'));
  }
  out.push(ownLines(ctx));
  return out;
}

function hasRolls(ctx: Editing): boolean {
  const { item, maker } = ctx;
  return item.mods.some((m) => modRolls(maker.mod(m.id) ?? { lines: [] }).length) || [...item.implicits, ...item.lines, ...item.enchants].some((l) => rangesIn(l.text).length);
}

/** Every roll to its lowest, middle or highest at once. */
function rollPresets(ctx: Editing): HTMLElement {
  const box = el('div', 'im-presets');
  box.append(el('span', 'jm-label', 'All rolls'));
  const choices: [string, number, string][] = [
    ['Lowest', 0, 'The worst this item could be'],
    ['Average', 0.5, 'The middle of every roll'],
    ['Highest', 1, 'The best this item could be'],
  ];
  for (const [label, part, says] of choices) {
    box.append(
      button(label, 'jm-chip', () => {
        const at = (l: MadeLine): MadeLine => (rangesIn(l.text).length ? { ...l, values: rollsAt([l.text], part) } : l);
        ctx.ui.part = part;
        const { item, maker } = ctx;
        ctx.change({
          ...item,
          mods: item.mods.map((m) => ({ ...m, values: rollsAt(maker.mod(m.id)?.lines ?? [], part) })),
          implicits: item.implicits.map(at),
          enchants: item.enchants.map(at),
          lines: item.lines.map(at),
        });
      }, says),
    );
  }
  return box;
}

/** The item's prefixes and suffixes, and the empty places left. */
function affixes(ctx: Editing, base: MakerBase): HTMLElement {
  const { item, maker, ui } = ctx;
  const box = el('div', 'jm-affixes');
  const limits = maker.limits(item);
  const all = maker.ordered(item);
  for (const type of ['Prefix', 'Suffix'] as const) {
    const col = el('div', `jm-affix-col${ui.side === type ? ' on' : ''}`);
    col.dataset.side = type;
    const picked = all.filter((x) => x.mod.type === type);
    col.append(el('h4', undefined, `${type === 'Prefix' ? 'Prefixes' : 'Suffixes'} ${picked.length}/${limits[type]}`));
    if (picked.length > limits[type]) col.append(el('small', 'jm-warn', `Only ${limits[type]} fit on this item.`));
    for (const p of picked) col.append(modSlot(ctx, base, p.made, p.mod, p.index));
    for (let i = picked.length; i < limits[type]; i++) {
      const empty = button('', 'jm-slot empty', () => {
        ui.side = type;
        ctx.redraw();
      });
      empty.append(el('span', undefined, `Empty ${type.toLowerCase()}: pick one below`));
      col.append(empty);
    }
    box.append(col);
  }
  return box;
}

/** A stat on the item: what it says, its tiers, a slider per roll. */
function modSlot(ctx: Editing, base: MakerBase, made: MadeMod, mod: MakerMod, index: number): HTMLElement {
  const { maker } = ctx;
  const slot = el('div', `jm-slot${made.state ? ` ${made.state}` : ''}`);
  slot.dataset.mod = mod.id;
  const family = maker.familyOf(base, mod.id);
  const set = (next: MadeMod | undefined) => ctx.change({ ...ctx.item, mods: ctx.item.mods.flatMap((m, i) => (i === index ? (next ? [next] : []) : [m])) });

  const top = el('div', 'jm-slot-top');
  const text = el('div', 'jm-mod-text');
  const show = (values: number[]) => text.replaceChildren(...rolledMod(mod, values).map((l) => el('div', undefined, l)));
  show(made.values);
  top.append(text, stateBox(ctx, made, mod, family, set), button('\u00d7', 'jm-x', () => set(undefined), 'Take it off'));
  slot.append(top);

  const foot = el('div', 'jm-slot-foot');
  if (mod.affix) foot.append(el('small', undefined, `\u201c${mod.affix}\u201d ${mod.type.toLowerCase()}`));
  if (family?.from) foot.append(el('small', `im-from ${family.source}`, family.from));
  if (!family) foot.append(el('small', undefined, 'Doesn\u2019t roll on this base'));
  if (mod.level > ctx.item.itemLevel) foot.append(el('small', 'jm-warn', `Needs item level ${mod.level}`));
  slot.append(foot);

  if (family && family.tiers.length > 1) {
    const tiers = el('div', 'im-tiers');
    family.tiers.forEach((t, i) => {
      const high = t.level > ctx.item.itemLevel;
      const b = button(`T${i + 1}`, `im-tier${t.id === mod.id ? ' on' : ''}${high ? ' off' : ''}`, () => {
        if (high) {
          toast(`Tier ${i + 1} needs item level ${t.level}: this item is ${ctx.item.itemLevel}.`);
          return;
        }
        set({ ...made, ...(ctx.item.mods[index] ?? {}), id: t.id, values: moveRolls(mod, ctx.item.mods[index]?.values ?? made.values, t) });
      });
      b.addEventListener('mousemove', (e) => ctx.tip(e, tierTip(t, i, family.tiers.length, ctx.item.itemLevel)));
      b.addEventListener('mouseleave', () => ctx.hideTip());
      tiers.append(b);
    });
    slot.append(tiers);
  }

  const ranges = modRolls(mod);
  if (ranges.length) {
    slot.append(
      rollSliders(ranges, ranges.map((r, i) => clampRoll(r, made.values[i])), (values) => {
        show(values);
        ctx.roll({ ...ctx.item, mods: ctx.item.mods.map((m, i) => (i === index ? { ...m, values } : m)) }, `mod:${index}`);
      }),
    );
  }
  return slot;
}

/** The same place in the new tier's ranges as in the old one's. */
function moveRolls(from: MakerMod, values: number[], to: MakerMod): number[] {
  const old = modRolls(from);
  return modRolls(to).map((r, i) => {
    const o = old[i];
    const part = o && o.max > o.min && values[i] !== undefined ? (values[i]! - o.min) / (o.max - o.min) : 0.5;
    return clampRoll(r, r.min + (r.max - r.min) * part);
  });
}

function tierTip(mod: MakerMod, i: number, of: number, itemLevel: number): HTMLElement {
  const tip = el('div');
  tip.append(el('b', 'jm-tip-title', `Tier ${i + 1} of ${of}`));
  if (mod.affix) tip.append(el('div', 'jm-tip-sub', `\u201c${mod.affix}\u201d`));
  for (const l of mod.lines) tip.append(el('div', 'jm-tip-line', l));
  tip.append(el('div', mod.level > itemLevel ? 'jm-warn' : 'jm-tip-sub', `Item level ${mod.level} or higher`));
  return tip;
}

const STATES: { id: ModState | ''; label: string }[] = [
  { id: '', label: 'Normal' },
  { id: 'fractured', label: 'Fractured' },
  { id: 'desecrated', label: 'Desecrated' },
  { id: 'crafted', label: 'Crafted' },
];

/** Whether the stat is fractured, desecrated or crafted (a desecrated one always is). */
function stateBox(ctx: Editing, made: MadeMod, mod: MakerMod, family: ModFamily | undefined, set: (m: MadeMod) => void): HTMLElement {
  const fixed = ctx.maker.ownState(mod, family);
  if (fixed === 'desecrated') return el('span', 'im-badge desecrated', 'Desecrated');
  const pick = el('select', 'im-state');
  pick.setAttribute('aria-label', 'Kind of modifier');
  pick.title = 'Marks the stat as fractured, desecrated or crafted';
  for (const s of STATES) {
    const o = el('option', undefined, s.label);
    o.value = s.id;
    o.selected = (made.state ?? '') === s.id;
    pick.append(o);
  }
  pick.addEventListener('change', () => {
    const { state: _old, ...rest } = made;
    set(pick.value ? { ...rest, state: pick.value as ModState } : rest);
  });
  return pick;
}

const SOURCES: { id: ModFamily['source']; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'influence', label: 'Unlocked by a rune' },
  { id: 'desecrated', label: 'Desecrated' },
  { id: 'essence', label: 'Essence' },
  { id: 'alloy', label: 'Alloy' },
  { id: 'bloodmarked', label: 'Bloodmarked' },
];

/** Every stat the base can have: prefixes or suffixes, a search box, and kinds to narrow them. */
function modPicker(ctx: Editing, base: MakerBase): HTMLElement {
  const { maker, ui } = ctx;
  const box = el('div', 'jm-picker');
  const all = maker.families(base);
  const bar = el('div', 'jm-picker-tabs');
  for (const type of ['Prefix', 'Suffix'] as const) {
    const n = all.filter((f) => f.type === type).length;
    bar.append(
      button(`${type === 'Prefix' ? 'Prefixes' : 'Suffixes'} (${n})`, `jm-picker-tab${ui.side === type ? ' on' : ''}`, () => {
        ui.side = type;
        ui.tag = undefined;
        ui.source = undefined;
        ctx.redraw();
      }),
    );
  }
  const search = el('input', 'jm-search');
  search.type = 'search';
  search.placeholder = 'Find a stat (life, fire resistance...)';
  search.value = ui.search;
  search.dataset.focus = 'mods';
  bar.append(search);
  box.append(bar);

  const side = all.filter((f) => f.type === ui.side);
  const sources = SOURCES.filter((s) => side.some((f) => f.source === s.id));
  const counts = new Map<string, number>();
  // "unveiled_mod" and "kurgal_mod" say where a stat comes from, which the row under this one is for.
  for (const f of side) for (const t of new Set(f.tiers[0]!.tags)) if (!t.endsWith('_mod')) counts.set(t, (counts.get(t) ?? 0) + 1);
  const kinds = [...counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 12);
  if (kinds.length) {
    const chips = el('div', 'jm-chips kinds');
    chips.append(button('All', `jm-chip${!ui.tag ? ' on' : ''}`, () => {
      ui.tag = undefined;
      ctx.redraw();
    }));
    for (const [t, n] of kinds) {
      chips.append(button(`${affinityKind(t)} ${n}`, `jm-chip${ui.tag === t ? ' on' : ''}`, () => {
        ui.tag = ui.tag === t ? undefined : t;
        ctx.redraw();
      }));
    }
    box.append(chips);
  }
  if (sources.length > 1) {
    const chips = el('div', 'jm-chips kinds');
    chips.append(el('span', 'jm-label', 'From'));
    chips.append(button('Anywhere', `jm-chip${!ui.source ? ' on' : ''}`, () => {
      ui.source = undefined;
      ctx.redraw();
    }));
    for (const s of sources) {
      const chip = button(s.label, `jm-chip${ui.source === s.id ? ' on' : ''}`, () => {
        ui.source = ui.source === s.id ? undefined : s.id;
        ctx.redraw();
      });
      chip.dataset.source = s.id;
      chips.append(chip);
    }
    box.append(chips);
  }

  const list = el('div', 'jm-mod-list im-mod-list');
  list.dataset.scroll = 'mods';
  const fill = () => {
    list.replaceChildren();
    const words = ui.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = side.filter((f) => {
      if (ui.tag && !f.tiers[0]!.tags.includes(ui.tag)) return false;
      if (ui.source && f.source !== ui.source) return false;
      const hay = `${f.lines.join(' ')} ${f.from ?? ''} ${f.tiers.map((t) => t.affix ?? '').join(' ')} ${f.tiers[0]!.tags.map(affinityKind).join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    for (const f of shown) list.append(familyRow(ctx, f));
    if (!shown.length) list.append(el('p', 'muted small', 'No stat matches.'));
  };
  fill();
  search.addEventListener('input', () => {
    ui.search = search.value;
    fill();
  });
  box.append(list);
  return box;
}

function familyRow(ctx: Editing, f: ModFamily): HTMLElement {
  const { maker, item, ui } = ctx;
  const ids = new Set(f.tiers.map((t) => t.id));
  const on = item.mods.some((m) => ids.has(m.id));
  // The best tier the item level allows.
  const mod = f.tiers.find((t) => t.level <= item.itemLevel);
  const best = mod ?? f.tiers.at(-1)!;
  const why = !mod ? `Needs item level ${best.level}` : maker.cannotAdd(item, mod);
  const row = button('', `jm-mod${on ? ' on' : ''}${why && !on ? ' off' : ''}`, () => {
    if (on) {
      ctx.change({ ...ctx.item, mods: ctx.item.mods.filter((m) => !ids.has(m.id)) });
      return;
    }
    if (why || !mod) {
      toast(why ?? '');
      return;
    }
    const made: MadeMod = { id: mod.id, values: rollsAt(mod.lines, ui.part) };
    const state = maker.ownState(mod, f);
    if (state) made.state = state;
    ctx.change({ ...ctx.item, mods: [...ctx.item.mods, made] });
  }, on ? 'On the item: click to take it off' : why);
  row.dataset.family = f.lines.join(' / ');
  const text = el('span', 'jm-mod-lines');
  for (const line of best.lines) text.append(el('span', undefined, line));
  row.append(text);
  const meta = el('span', 'jm-mod-meta');
  if (f.from) meta.append(el('small', `im-from ${f.source}`, f.from));
  meta.append(el('small', undefined, f.tiers.length > 1 ? `${f.tiers.length} tiers` : 'One tier'));
  if (best.lines.some((l) => ctx.known(l) === false)) meta.append(el('small', 'jm-warn', 'PoB doesn\u2019t count it'));
  row.append(meta);
  return row;
}

/** Lines that come with the item (a base's, a unique's), each with sliders for what rolls. */
function linesBox(ctx: Editing, key: 'implicits' | 'lines', title: string): HTMLElement {
  const box = el('div', 'im-lines');
  box.append(el('h4', undefined, title));
  const unique = ctx.item.rarity === 'Unique' && key === 'lines';
  ctx.item[key].forEach((line, index) => {
    if (key === 'lines' && line.own) return;
    box.append(lineRow(ctx, key, line, index, unique ? 'unique' : 'implicit'));
  });
  return box;
}

function lineRow(ctx: Editing, key: 'implicits' | 'lines' | 'enchants', line: MadeLine, index: number, cls: string, onRemove?: () => void): HTMLElement {
  const row = el('div', `im-line ${cls}`);
  const top = el('div', 'jm-slot-top');
  const text = el('div', `jm-mod-text ${cls}`, rolledLine(line));
  top.append(text);
  if (onRemove) top.append(button('\u00d7', 'jm-x', onRemove, 'Take it off'));
  row.append(top);
  const ranges = rangesIn(line.text);
  if (ranges.length) {
    row.append(
      rollSliders(ranges, ranges.map((r, i) => clampRoll(r, line.values[i])), (values) => {
        text.textContent = rolledLine({ ...line, values });
        ctx.roll({ ...ctx.item, [key]: ctx.item[key].map((l, i) => (i === index ? { ...l, values } : l)) }, `${key}:${index}`);
      }),
    );
  }
  return row;
}

/** Lines typed by hand, for anything the lists don't have. */
function ownLines(ctx: Editing): HTMLElement {
  const box = el('div', 'im-lines own');
  box.append(el('h4', undefined, 'Your own lines'));
  const own = ctx.item.lines.flatMap((l, index) => (l.own ? [{ l, index }] : []));
  if (!own.length) box.append(el('p', 'jm-sub', 'Something the lists don\u2019t have? Type it the way the game writes it, such as \u201c+30 to maximum Life\u201d.'));
  const setText = (index: number, text: string) =>
    ctx.change({ ...ctx.item, lines: ctx.item.lines.flatMap((l, i) => (i !== index ? [l] : text.trim() ? [{ ...l, text: text.trim(), values: [] }] : [])) });
  for (const { l, index } of own) {
    const row = el('div', 'im-own');
    const input = el('input', 'im-own-text');
    input.value = rolledLine(l);
    input.maxLength = 300;
    input.setAttribute('aria-label', 'Your own line');
    input.addEventListener('change', () => setText(index, input.value));
    row.append(input, button('\u00d7', 'jm-x', () => setText(index, ''), 'Take it off'));
    const read = ctx.check?.lines.find((c) => c.text === rolledLine(l));
    if (read && !read.ok) row.append(el('small', 'jm-warn', 'PoB doesn\u2019t understand this line, so it changes none of its numbers.'));
    box.append(row);
  }
  const row = el('div', 'im-own');
  const input = el('input', 'im-own-text');
  input.placeholder = '+30 to maximum Life';
  input.maxLength = 300;
  input.dataset.focus = 'own';
  input.setAttribute('aria-label', 'Add your own line');
  const add = () => {
    const text = input.value.trim();
    if (!text) return;
    ctx.change({ ...ctx.item, lines: [...ctx.item.lines, { text, values: [], own: true }] });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') add();
  });
  row.append(input, button('Add line', 'btn ghost small', add));
  box.append(row);
  return box;
}

/** One of a unique's choices (Morior Invictus's bonuses, a two-version unique): chips, or a list with a search box when there are many. */
function choiceBox(ctx: Editing, c: UniqueChoice, index: number, count: number): HTMLElement {
  const { maker, item, ui } = ctx;
  const box = el('div', 'jm-choice');
  box.dataset.choice = c.id;
  box.append(el('h4', undefined, count > 1 ? `Choice ${index + 1}` : 'Version'));
  const set = (value: number) => ctx.change(maker.choose(ctx.item, c, value));
  // What the option puts on the item that it doesn't have now.
  const optionTip = (o: { value: number; label: string }) => {
    const tip = el('div');
    tip.append(el('b', 'jm-tip-title', o.label));
    const now = new Set([...item.implicits, ...item.lines].map((l) => l.text));
    const next = maker.choose(item, c, o.value);
    const lines = [...next.implicits, ...next.lines].filter((l) => !now.has(l.text));
    for (const l of lines) tip.append(el('div', 'jm-tip-line', l.text));
    if (!lines.length) tip.append(el('div', 'jm-tip-sub', o.value === c.value ? 'What it has now' : 'Nothing new'));
    return tip;
  };
  const option = (o: { value: number; label: string }, cls: string) => {
    const b = button(o.label, `${cls}${o.value === c.value ? ' on' : ''}`, () => set(o.value));
    b.addEventListener('mousemove', (e) => ctx.tip(e, optionTip(o)));
    b.addEventListener('mouseleave', () => ctx.hideTip());
    return b;
  };
  if (c.options.length <= 12) {
    const chips = el('div', 'jm-chips');
    for (const o of c.options) chips.append(option(o, 'jm-chip'));
    box.append(chips);
    return box;
  }
  const search = el('input', 'jm-search');
  search.type = 'search';
  search.placeholder = `Find (${c.options.length})`;
  search.value = ui.choiceSearch[c.id] ?? '';
  const list = el('div', 'jm-option-list');
  list.dataset.scroll = `choice:${c.id}`;
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren(...c.options.filter((o) => !q || o.label.toLowerCase().includes(q)).map((o) => option(o, 'jm-option')));
  };
  fill();
  search.addEventListener('input', () => {
    ui.choiceSearch[c.id] = search.value;
    fill();
  });
  box.append(search, list);
  return box;
}

// ---------------------------------------------------------------- runes

const RUNE_KINDS: { type: string; label: string }[] = [
  { type: 'Rune', label: 'Runes' },
  { type: 'SoulCore', label: 'Soul cores' },
  { type: 'Idol', label: 'Idols' },
  { type: 'AbyssalEye', label: 'Abyssal eyes' },
  { type: 'CongealedMist', label: 'Congealed mist' },
];

function runesPart(ctx: Editing, base: MakerBase): HTMLElement[] {
  const { item, maker, ui } = ctx;
  const max = maker.maxSockets(item);
  const n = item.sockets.length;
  if (ui.socket >= n) ui.socket = Math.max(0, n - 1);
  const setSockets = (sockets: string[]) => ctx.change({ ...ctx.item, sockets });

  const row = el('div', 'im-sockets');
  item.sockets.forEach((name, i) => {
    const b = button('', `im-socket${i === ui.socket ? ' on' : ''}${name ? ' filled' : ''}`, () => {
      ui.socket = i;
      ctx.redraw();
    }, name ? undefined : `Socket ${i + 1}: empty`);
    b.dataset.socket = String(i);
    b.append(name ? runePicture(name) : el('span', 'im-socket-plus', '+'));
    if (name) {
      const rune = maker.rune(name);
      b.addEventListener('mousemove', (e) => ctx.tip(e, runeTip(ctx, base, name, rune)));
      b.addEventListener('mouseleave', () => ctx.hideTip());
    }
    row.append(b);
  });
  const count = el('div', 'im-socket-count');
  const less = button('\u2212', 'btn ghost small', () => setSockets(ctx.item.sockets.slice(0, -1)), 'One socket fewer');
  less.disabled = n === 0;
  const more = button('+', 'btn ghost small', () => setSockets([...ctx.item.sockets, '']), 'One socket more');
  more.disabled = n >= max;
  count.append(less, el('span', undefined, `${n} socket${n === 1 ? '' : 's'}`), more, ...(isSimple() ? [] : [el('small', 'jm-sub', socketNote(maker.normalSockets(base), max, item.rarity))]));
  row.append(count);
  const out: HTMLElement[] = [row];
  if (!n) {
    out.push(el('p', 'jm-sub', 'Add a socket to put a rune in.'));
    return out;
  }

  const now = item.sockets[ui.socket] ?? '';
  const box = el('div', 'jm-picker');
  const bar = el('div', 'jm-picker-tabs');
  bar.append(el('span', 'im-picker-title', isSimple() ? now || 'Pick a rune' : `Socket ${ui.socket + 1}: ${now || 'empty'}`));
  if (now) bar.append(button('Empty it', 'btn ghost small', () => setSockets(ctx.item.sockets.map((r, i) => (i === ui.socket ? '' : r)))));
  const search = el('input', 'jm-search');
  search.type = 'search';
  search.placeholder = 'Find a rune (iron, resistance...)';
  search.value = ui.runeSearch;
  search.dataset.focus = 'runes';
  bar.append(search);
  box.append(bar);

  const all = maker.runesFor(item, ctx.check?.runes);
  const list = el('div', 'im-rune-list');
  list.dataset.scroll = 'runes';
  const pick = (rune: MakerRune) => {
    const others = ctx.item.sockets.filter((_, i) => i !== ui.socket);
    if (rune.limit && others.filter((r) => r === rune.name).length >= rune.limit) {
      toast(`Only ${rune.limit} ${rune.name} can be on you at a time.`);
      return;
    }
    const sockets = ctx.item.sockets.map((r, i) => (i === ui.socket ? rune.name : r));
    // On to the next empty socket, so three runes are three clicks.
    const next = sockets.findIndex((r) => !r);
    if (next >= 0) ui.socket = next;
    setSockets(sockets);
  };
  const fill = () => {
    const words = ui.runeSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    list.replaceChildren();
    if (isSimple() && !words.length) {
      // The best of each; a search finds the rest.
      const grid = el('div', 'im-rune-grid');
      for (const r of maker.bestRunes(item, all)) grid.append(runeRow(ctx, base, r, now === r.name, () => pick(r)));
      list.append(grid);
      return;
    }
    for (const kind of RUNE_KINDS) {
      const shown = all.filter((r) => {
        if (r.type !== kind.type) return false;
        const hay = `${r.name} ${maker.runeLines(base, r.name).join(' ')}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      if (!shown.length) continue;
      list.append(el('h4', undefined, kind.label));
      const grid = el('div', 'im-rune-grid');
      for (const r of shown.sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))) grid.append(runeRow(ctx, base, r, now === r.name, () => pick(r)));
      list.append(grid);
    }
    if (!list.childElementCount) list.append(el('p', 'muted small', 'Nothing that fits here matches.'));
  };
  fill();
  search.addEventListener('input', () => {
    ui.runeSearch = search.value;
    fill();
  });
  box.append(list);
  out.push(box);
  return out;
}

function socketNote(normal: number, max: number, rarity: MadeRarity): string {
  if (rarity === 'Unique' || normal >= max) return `Up to ${max}`;
  return `${normal} is normal. An exceptional base has one more, and corrupting it can add another.`;
}

function runePicture(name: string): HTMLElement {
  const url = runeArt(name);
  const none = () => el('span', 'im-rune-none', name.slice(0, 1));
  if (!url) return none();
  const img = el('img', 'im-rune-art');
  img.src = url;
  img.alt = '';
  img.loading = 'lazy';
  img.draggable = false;
  img.addEventListener('error', () => img.replaceWith(none()));
  return img;
}

function runeRow(ctx: Editing, base: MakerBase, rune: MakerRune, on: boolean, pick: () => void): HTMLElement {
  const b = button('', `im-rune${on ? ' on' : ''}`, pick);
  b.dataset.rune = rune.name;
  b.append(runePicture(rune.name));
  const words = el('span', 'im-rune-words');
  words.append(el('b', undefined, rune.name));
  for (const l of ctx.maker.runeLines(base, rune.name)) words.append(el('span', undefined, l));
  const bonded = isSimple() ? [] : ctx.maker.runeBonded(base, rune.name);
  if (bonded.length) words.append(el('small', undefined, `Bonded: ${bonded.join(', ')}`));
  if (rune.limit) words.append(el('small', undefined, `Limited to ${rune.limit}`));
  b.append(words);
  if (bonded.length) b.title = 'The Bonded part only works for characters that can use it';
  return b;
}

function runeTip(ctx: Editing, base: MakerBase, name: string, rune: MakerRune | undefined): HTMLElement {
  const tip = el('div');
  tip.append(el('b', 'jm-tip-title', name));
  if (rune?.level) tip.append(el('div', 'jm-tip-sub', `Needs level ${rune.level}`));
  for (const l of ctx.maker.runeLines(base, name)) tip.append(el('div', 'jm-tip-line', l));
  for (const l of ctx.maker.runeBonded(base, name)) tip.append(el('div', 'jm-tip-sub', `Bonded: ${l}`));
  return tip;
}

// ---------------------------------------------------------------- quality and corruption

function qualityPart(ctx: Editing, base: MakerBase): HTMLElement[] {
  const { item, maker } = ctx;
  const out: HTMLElement[] = [];
  const catalysts = maker.takesCatalyst(item);
  if (base.quality || catalysts) {
    const box = el('div', 'im-lines');
    box.append(el('h4', undefined, catalysts ? 'Catalyst' : 'Quality'));
    if (catalysts) {
      box.append(el('p', 'jm-sub', 'A catalyst raises the item\u2019s stats of one kind by its quality.'));
      const chips = el('div', 'jm-chips');
      chips.append(button('None', `jm-chip${!item.catalyst ? ' on' : ''}`, () => {
        const { catalyst: _old, ...rest } = ctx.item;
        ctx.change({ ...rest, quality: 0 });
      }));
      for (const c of maker.data.catalysts) {
        const on = item.catalyst === c.name;
        chips.append(button(c.label, `jm-chip${on ? ' on' : ''}`, () => ctx.change({ ...ctx.item, catalyst: c.name, quality: ctx.item.catalyst ? ctx.item.quality : 20 }), `${c.name} Catalyst`));
      }
      box.append(chips);
    }
    if (!catalysts || item.catalyst) {
      box.append(
        rollSliders([{ min: 0, max: catalysts ? 50 : Math.max(30, base.quality ?? 0), step: 1 }], [item.quality], ([quality]) => ctx.roll({ ...ctx.item, quality: quality ?? 0 }, 'quality'), ['Quality']),
        el('small', 'jm-sub', catalysts ? 'Catalysts go up to 20%. A Breach ring can hold more.' : `Normally up to ${base.quality}%. An exceptional or corrupted one can have more.`),
      );
    }
    out.push(box);
  }
  if (canCorrupt(base)) out.push(corruption(ctx, base));
  return out;
}

function corruption(ctx: Editing, base: MakerBase): HTMLElement {
  const { item, maker } = ctx;
  const box = el('div', `jm-corrupt${item.corrupted ? ' on' : ''}`);
  const label = el('label', 'jm-check');
  const tick = el('input');
  tick.type = 'checkbox';
  tick.checked = !!item.corrupted;
  const all = maker.corruptions(base);
  const corrupt = new Set(all.flatMap((m) => m.lines));
  tick.addEventListener('change', () => {
    const { corrupted: _c, twiceCorrupted: _t, ...rest } = ctx.item;
    ctx.change(tick.checked ? { ...rest, corrupted: true } : { ...rest, enchants: rest.enchants.filter((l) => !corrupt.has(l.text)) });
  });
  label.append(tick, el('span', undefined, 'Corrupted'));
  box.append(label, el('small', 'jm-sub', 'A Vaal Orb can add one of these. Nothing more can be crafted on the item after it.'));
  if (!item.corrupted) return box;
  const on = (m: MakerMod) => item.enchants.some((l) => l.text === m.lines[0]);
  const picked = all.filter(on);
  item.enchants.forEach((line, index) => {
    if (isAnoint(line)) return;
    box.append(lineRow(ctx, 'enchants', line, index, 'enchant', () => ctx.change({ ...ctx.item, enchants: ctx.item.enchants.filter((_, i) => i !== index) })));
  });
  const list = el('div', 'jm-mod-list');
  list.dataset.scroll = 'corrupt';
  for (const m of all) {
    const full = !on(m) && picked.length >= MAX_CORRUPTIONS;
    const row = button('', `jm-mod${on(m) ? ' on' : ''}${full ? ' off' : ''}`, () => {
      const without = ctx.item.enchants.filter((l) => !m.lines.includes(l.text));
      if (on(m)) ctx.change({ ...ctx.item, enchants: without });
      else if (full) toast('A corrupted item has two of these at most.');
      else {
        const { twiceCorrupted: _t, ...rest } = ctx.item;
        ctx.change({ ...rest, enchants: [...without, ...maker.corruptionLines(m).map((l) => ({ ...l, values: rollsAt([l.text], ctx.ui.part) }))], ...(picked.length ? { twiceCorrupted: true } : {}) });
      }
    });
    row.dataset.corrupt = m.id;
    const text = el('span', 'jm-mod-lines');
    for (const l of m.lines) text.append(el('span', undefined, l));
    row.append(text);
    list.append(row);
  }
  box.append(list);
  return box;
}

// ---------------------------------------------------------------- anointing

function anointPart(ctx: Editing): HTMLElement[] {
  const { item, maker, ui } = ctx;
  const box = el('div', 'jm-picker');
  const now = item.enchants.find(isAnoint);
  const nowName = now?.text.replace(/^Allocates /, '');
  const bar = el('div', 'jm-picker-tabs');
  bar.append(el('span', 'im-picker-title', nowName ? `Allocates ${nowName}` : 'Pick a notable passive'));
  const without = () => ctx.item.enchants.filter((l) => !isAnoint(l));
  if (now) bar.append(button('Take it off', 'btn ghost small', () => ctx.change({ ...ctx.item, enchants: without() })));
  const search = el('input', 'jm-search');
  search.type = 'search';
  search.placeholder = 'Find a notable (name or what it does)';
  search.value = ui.anointSearch;
  search.dataset.focus = 'anoint';
  bar.append(search);
  box.append(bar);
  const list = el('div', 'jm-mod-list im-anoints');
  list.dataset.scroll = 'anoint';
  const fill = () => {
    const words = ui.anointSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = maker.data.anoints.filter((a) => {
      const hay = `${a.name} ${a.lines.join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    list.replaceChildren();
    for (const a of shown.slice(0, 120)) {
      const row = button('', `im-rune${nowName === a.name ? ' on' : ''}`, () => ctx.change({ ...ctx.item, enchants: [...without(), { text: `Allocates ${a.name}`, values: [] }] }));
      row.dataset.anoint = a.name;
      const wordsBox = el('span', 'im-rune-words');
      wordsBox.append(el('b', undefined, a.name));
      for (const l of a.lines) wordsBox.append(el('span', undefined, l));
      row.append(wordsBox);
      list.append(row);
    }
    if (shown.length > 120) list.append(el('p', 'muted small', `And ${shown.length - 120} more: type to narrow them down.`));
    if (!shown.length) list.append(el('p', 'muted small', 'No notable matches.'));
  };
  fill();
  search.addEventListener('input', () => {
    ui.anointSearch = search.value;
    fill();
  });
  box.append(list);
  return [el('p', 'jm-sub', 'An anointment gives you a notable passive without walking to it on the tree.'), box];
}
