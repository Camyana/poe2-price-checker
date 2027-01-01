/**
 * The item editor's stats in Simple mode: what's on the item as a short list,
 * each stat Low, Okay, Good or Best instead of tiers and sliders, and new
 * ones picked by a picture of what they do. The full editor is
 * item-editor.ts, one press on Advanced away.
 */
import { modRolls, rolledLine, rolledMod, rollsAt, type MadeItem, type MadeLine, type MadeMod, type MakerBase, type MakerMod, type ModFamily } from '../../core/pob/item-maker';
import { rangesIn } from '../../core/pob/jewel-maker';
import { STAT_KINDS, statKind, strengthOf, strengthSteps, type StatKind, type Strength } from '../../core/pob/stat-kinds';
import { el } from '../trade-market/doll';
import { icon, type IconName } from '../trade-market/icons';
import { button, toast } from '../trade-market/ui';
import type { Editing } from './item-editor';

const KIND_ICONS: Record<StatKind, IconName> = { life: 'heart', res: 'shield', defence: 'helm', damage: 'sword', crit: 'target', speed: 'speed', skills: 'gem', attributes: 'str', mana: 'spirit', loot: 'coins', other: 'list' };

export function simpleStats(ctx: Editing, base: MakerBase): HTMLElement[] {
  const { item, maker } = ctx;
  const out: HTMLElement[] = [];
  if (item.rarity === 'Unique') {
    const lines = [...item.implicits, ...item.lines];
    if (lines.some((l) => rangesIn(l.text).length)) out.push(uniqueRolls(ctx));
    out.push(plainLines(ctx, lines));
    return out;
  }
  const list = el('div', 'se-stats');
  for (const l of item.implicits) if (l.text) list.append(lineRow(l, 'Always on it'));
  for (const x of maker.ordered(item)) list.append(statRow(ctx, base, x.made, x.mod, x.index));
  item.lines.forEach((l, i) => {
    if (l.own) list.append(lineRow(l, undefined, () => ctx.change({ ...ctx.item, lines: ctx.item.lines.filter((_, n) => n !== i) })));
  });
  for (const l of item.enchants) list.append(lineRow(l, 'Enchantment'));
  if (list.childElementCount) out.push(list);

  const full = maker.limits({ ...item, rarity: 'Rare' });
  const now = maker.limits(item);
  if (now.Prefix + now.Suffix < full.Prefix + full.Suffix) {
    const more = el('div', 'se-rare');
    more.append(
      el('span', undefined, 'Rare items hold more stats.'),
      button('Make it rare', 'btn gold small', () => ctx.change(maker.asRare(ctx.item))),
    );
    out.push(more);
  }
  if (now.Prefix + now.Suffix) out.push(adder(ctx, base, now.Prefix + now.Suffix - item.mods.length));
  return out;
}

/** A line that's just there: from the base, an enchantment, or typed by hand. */
function lineRow(l: MadeLine, note?: string, remove?: () => void): HTMLElement {
  const row = el('div', 'se-stat fixed');
  const kind = statKind([l.text]);
  row.append(icon(KIND_ICONS[kind], `k-${kind}`));
  const words = el('div', 'se-stat-words');
  words.append(el('b', undefined, rolledLine(l)));
  if (note) words.append(el('small', undefined, note));
  row.append(words);
  if (remove) row.append(button('\u00d7', 'jm-x', remove, 'Take it off'));
  return row;
}

function statRow(ctx: Editing, base: MakerBase, made: MadeMod, mod: MakerMod, index: number): HTMLElement {
  const row = el('div', `se-stat${made.state ? ` ${made.state}` : ''}`);
  row.dataset.mod = mod.id;
  const kind = statKind(mod.lines);
  row.append(icon(KIND_ICONS[kind], `k-${kind}`));
  const words = el('div', 'se-stat-words');
  words.append(...rolledMod(mod, made.values).map((l) => el('b', undefined, l)));
  row.append(words);
  const family = ctx.maker.familyOf(base, mod.id);
  if (family) row.append(strengthChips(ctx, family, made, index));
  row.append(button('\u00d7', 'jm-x', () => ctx.change({ ...ctx.item, mods: ctx.item.mods.filter((_, i) => i !== index) }), 'Take it off'));
  return row;
}

/** The tiers an item of this level can have, the best first. */
const tiersFor = (f: ModFamily, item: MadeItem) => {
  const open = f.tiers.filter((t) => t.level <= item.itemLevel);
  return open.length ? open : f.tiers.slice(-1);
};

/** How far up its range a stat rolled, 0 to 1. */
function partOf(mod: MakerMod, values: readonly number[]): number {
  const r = modRolls(mod)[0];
  return r && r.max > r.min && values[0] !== undefined ? (values[0] - r.min) / (r.max - r.min) : 0.5;
}

function strengthChips(ctx: Editing, family: ModFamily, made: MadeMod, index: number): HTMLElement {
  const box = el('div', 'se-strength');
  const tiers = tiersFor(family, ctx.item);
  if (tiers.length === 1 && !modRolls(tiers[0]!).length) return box;
  const steps = strengthSteps(tiers.length);
  const tier = tiers.findIndex((t) => t.id === made.id);
  const mod = ctx.maker.mod(made.id)!;
  // Better than an item of this level gets: the best it is.
  const on = strengthOf(steps, Math.max(0, tier), tier < 0 ? 1 : partOf(mod, made.values));
  for (const s of steps) {
    const to = tiers[s.tier]!;
    const values = rollsAt(to.lines, s.part);
    const b = button(s.label, `se-step s-${s.label.toLowerCase()}${s === on ? ' on' : ''}`, () => ctx.change({ ...ctx.item, mods: ctx.item.mods.map((m, i) => (i === index ? { ...m, id: to.id, values } : m)) }), rolledMod(to, values).join('\n'));
    b.setAttribute('aria-pressed', String(s === on));
    box.append(b);
  }
  return box;
}

/** "Add a stat": a tile per kind the item can have, then that kind's stats. */
function adder(ctx: Editing, base: MakerBase, left: number): HTMLElement {
  const { maker, ui, item } = ctx;
  const box = el('section', 'se-add');
  const head = el('div', 'se-add-head');
  head.append(el('h3', undefined, left > 0 ? 'Add a stat' : 'It\u2019s full'), el('span', undefined, left > 0 ? `${left} free place${left === 1 ? '' : 's'}` : 'Take a stat off to add another'));
  box.append(head);

  const families = maker.families(base).filter((f) => f.source === 'normal');
  const byKind = new Map<StatKind, ModFamily[]>();
  for (const f of families) {
    const k = statKind(f.lines);
    byKind.set(k, [...(byKind.get(k) ?? []), f]);
  }
  const tiles = el('div', 'se-kinds');
  for (const k of STAT_KINDS) {
    if (!byKind.has(k.id)) continue;
    const b = button('', `se-kind${ui.kind === k.id ? ' on' : ''}`, () => {
      ui.kind = ui.kind === k.id ? undefined : k.id;
      ctx.redraw();
    });
    b.dataset.kind = k.id;
    b.append(icon(KIND_ICONS[k.id], `k-${k.id}`), el('span', undefined, k.label));
    tiles.append(b);
  }
  box.append(tiles);

  const shown = ui.kind && byKind.get(ui.kind);
  if (!shown) return box;
  const list = el('div', 'se-list');
  const rows = shown.map((f) => {
    const tiers = tiersFor(f, item);
    const good: { tier: number; part: number } = strengthSteps(tiers.length).find((s) => s.label === 'Good') ?? { tier: 0, part: 0.5 };
    const mod = tiers[good.tier]!;
    const why = maker.cannotAdd(item, mod);
    return { f, mod, part: good.part, on: item.mods.some((m) => f.tiers.some((t) => t.id === m.id)), why };
  });
  // What fits first.
  for (const r of [...rows.filter((x) => x.on || !x.why), ...rows.filter((x) => !x.on && x.why)]) {
    const values = rollsAt(r.mod.lines, r.part);
    const b = button('', `se-pick${r.on ? ' on' : r.why ? ' off' : ''}`, () => {
      const ids = new Set(r.f.tiers.map((t) => t.id));
      if (r.on) ctx.change({ ...ctx.item, mods: ctx.item.mods.filter((m) => !ids.has(m.id)) });
      else if (r.why) toast(/room/.test(r.why) ? 'No place left for this kind of stat. Take another one off first.' : 'It has a stat like this already.');
      else ctx.change({ ...ctx.item, mods: [...ctx.item.mods, { id: r.mod.id, values }] });
    }, r.on ? 'On the item. Click to take it off.' : undefined);
    b.dataset.family = r.f.lines.join(' / ');
    const words = el('span', 'se-pick-words');
    words.append(...rolledMod(r.mod, values).map((l) => el('span', undefined, l)));
    b.append(words, r.on ? icon('check') : r.why ? el('small', undefined, 'No room') : icon('plus'));
    list.append(b);
  }
  box.append(list);
  return box;
}

const UNIQUE_STEPS: { label: Strength; part: number }[] = [
  { label: 'Low', part: 0 },
  { label: 'Okay', part: 0.5 },
  { label: 'Best', part: 1 },
];

/** A unique's rolls, all at once. */
function uniqueRolls(ctx: Editing): HTMLElement {
  const box = el('div', 'se-rolls');
  box.append(el('span', undefined, 'How good are its rolls?'));
  const steps = el('div', 'se-strength');
  const rolled = [...ctx.item.implicits, ...ctx.item.lines].flatMap((l) => rangesIn(l.text).map((r, i) => (r.max > r.min && l.values[i] !== undefined ? (l.values[i]! - r.min) / (r.max - r.min) : 0.5)));
  const now = rolled.reduce((sum, p) => sum + p, 0) / Math.max(1, rolled.length);
  for (const s of UNIQUE_STEPS) {
    const at = (l: MadeLine): MadeLine => (rangesIn(l.text).length ? { ...l, values: rollsAt([l.text], s.part) } : l);
    const on = Math.abs(now - s.part) <= 0.25;
    steps.append(button(s.label, `se-step s-${s.label.toLowerCase()}${on ? ' on' : ''}`, () => ctx.change({ ...ctx.item, implicits: ctx.item.implicits.map(at), lines: ctx.item.lines.map(at) })));
  }
  box.append(steps);
  return box;
}

function plainLines(ctx: Editing, lines: MadeLine[]): HTMLElement {
  const list = el('div', 'se-stats');
  for (const l of lines) if (l.text) list.append(lineRow(l));
  for (const l of ctx.item.enchants) list.append(lineRow(l, 'Enchantment'));
  return list;
}
