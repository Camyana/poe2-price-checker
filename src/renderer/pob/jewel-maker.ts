/**
 * The jewel maker, opened from the passive tree's Jewels tab: pick a jewel
 * (Ruby, Emerald, Sapphire, their Time-Lost kinds, or one of the unique
 * jewels), choose its modifiers and rolls or the unique's choices, see it as
 * Path of Building reads it, and keep it in the jewel stash to try in any
 * socket. All of it comes from the Path of Building on this PC (main's
 * jewelData and jewelCheck); the rules live in core/pob/jewel-maker.ts.
 */
import {
  AFFIX_LIMIT,
  affinityFor,
  affinityKind,
  baseColour,
  cannotAdd,
  clampRoll,
  corruptionsFor,
  craftableBases,
  craftText,
  FLAG_LINES,
  limitNote,
  magicName,
  modRanges,
  modsFor,
  plain,
  radiusNote,
  rareName,
  rolledLines,
  UNIQUE_NOTES,
  uniqueChoices,
  uniqueJewels,
  uniqueLines,
  uniqueText,
  type CraftPick,
  type JewelBase,
  type JewelData,
  type JewelMod,
  type ModPick,
  type Range,
  type UniqueChoice,
  type UniqueJewel,
  type UniquePick,
} from '../../core/pob/jewel-maker';
import type { JewelCheckResult, StashResult, TradeMarketBridge } from '../../shared/trade-market-ipc';
import { el, itemCard } from '../trade-market/doll';
import { button, POB_DOWNLOAD, toast } from '../trade-market/ui';
import { gemArt, jewelPicture } from './jewel-art';

export interface MakerOptions {
  api: TradeMarketBridge;
  /** A jewel was kept: the page shows the stash. */
  kept: (r: StashResult) => void;
}

interface Maker {
  opts: MakerOptions;
  root: HTMLElement;
  types: HTMLElement;
  edit: HTMLElement;
  preview: HTMLElement;
  tip: HTMLElement;
  data?: JewelData;
  uniques: UniqueJewel[];
  checkSeq: number;
  checkTimer?: ReturnType<typeof setTimeout>;
  check?: JewelCheckResult;
  onKey: (e: KeyboardEvent) => void;
}

/** What was being made, kept while the page is open so the maker opens where it was left. */
const made: {
  mode: 'craft' | 'unique';
  craft: CraftPick;
  unique?: string;
  pick: UniquePick;
  side: 'Prefix' | 'Suffix';
  search: string;
  tag?: string;
  optionSearch: Record<string, string>;
} = {
  mode: 'craft',
  craft: { base: 'Ruby', rarity: 'Rare', name: rareName(), mods: [] },
  pick: {},
  side: 'Prefix',
  search: '',
  optionSearch: {},
};

let maker: Maker | undefined;

export function jewelMakerOpen(): boolean {
  return !!maker;
}

export function closeJewelMaker(): void {
  if (!maker) return;
  clearTimeout(maker.checkTimer);
  document.removeEventListener('keydown', maker.onKey, true);
  maker.root.remove();
  maker = undefined;
}

/** Opens the maker (on a unique jewel when given its name). */
export function openJewelMaker(opts: MakerOptions, start?: { unique?: string }): void {
  closeJewelMaker();
  const root = el('div', 'jm-backdrop');
  root.addEventListener('mousedown', (e) => {
    if (e.target === root) closeJewelMaker();
  });
  const box = el('div', 'jm');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Make a jewel');
  const head = el('header', 'jm-head');
  const words = el('div', 'jm-head-words');
  words.append(el('h2', undefined, 'Make a jewel'), el('p', undefined, 'Pick a jewel, choose its modifiers (or a unique\u2019s choices), and keep it in your stash to try in any socket on the tree.'));
  head.append(words, button('\u00d7', 'jm-close', closeJewelMaker, 'Close (Esc)'));
  const body = el('div', 'jm-body');
  const types = el('aside', 'jm-types');
  const edit = el('section', 'jm-edit');
  const preview = el('aside', 'jm-preview');
  body.append(types, edit, preview);
  const tip = el('div', 'jm-tip');
  tip.hidden = true;
  box.append(head, body);
  root.append(box, tip);
  document.body.append(root);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      closeJewelMaker();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement | null)?.closest('input, textarea')) {
      // Not the tree's undo while the maker is open.
      e.stopPropagation();
    }
  };
  document.addEventListener('keydown', onKey, true);
  maker = { opts, root, types, edit, preview, tip, uniques: [], checkSeq: 0, onKey };
  editing = '';
  if (start?.unique) {
    made.mode = 'unique';
    made.unique = start.unique;
    made.pick = {};
  }
  edit.append(el('p', 'jm-loading', 'Reading the jewels from Path of Building\u2026'));
  void opts.api.jewelData().then((r) => {
    const m = maker;
    if (!m || m.root !== root) return;
    if (!r.ok) {
      edit.replaceChildren(missing(r.message));
      return;
    }
    m.data = r.data;
    m.uniques = uniqueJewels(r.data);
    if (!m.data.bases.some((b) => b.name === made.craft.base)) made.craft = { base: craftableBases(m.data)[0]?.name ?? 'Ruby', rarity: 'Rare', name: rareName(), mods: [] };
    if (made.unique && !m.uniques.some((u) => u.key === made.unique || u.name === made.unique)) made.unique = undefined;
    else if (made.unique) made.unique = (m.uniques.find((u) => u.key === made.unique) ?? m.uniques.find((u) => u.name === made.unique))!.key;
    if (made.mode === 'unique' && !made.unique) made.mode = 'craft';
    drawAll();
  });
}

function missing(message: string): HTMLElement {
  const box = el('div', 'jm-missing');
  if (message === 'missing') {
    box.append(
      jewelPicture('Diamond') ?? gemArt('all'),
      el('h3', undefined, 'The jewel maker needs Path of Building'),
      el('p', undefined, 'It reads every jewel, modifier and unique jewel from Path of Building (PoE2), and the app has no copy of it. Close this and open it again to try once more, or install Path of Building yourself.'),
      button('Get Path of Building \u2197', 'btn gold', () => maker?.opts.api.openExternal(POB_DOWNLOAD)),
    );
  } else box.append(el('h3', undefined, 'Path of Building couldn\u2019t give the jewels'), el('p', undefined, message));
  return box;
}

function drawAll(): void {
  drawTypes();
  drawEdit();
  schedulePreview(0);
}

// ---------------------------------------------------------------- the jewel to make

const BASE_NOTES: Record<string, string> = {
  str: 'Rolls Strength-side modifiers',
  dex: 'Rolls Dexterity-side modifiers',
  int: 'Rolls Intelligence-side modifiers',
};

function drawTypes(): void {
  const m = maker;
  if (!m?.data) return;
  const box = m.types;
  const scroll = box.scrollTop;
  box.replaceChildren();
  box.append(el('h3', undefined, 'Magic or rare'));
  const grid = el('div', 'jm-type-grid');
  for (const base of craftableBases(m.data)) {
    const on = made.mode === 'craft' && made.craft.base === base.name;
    const tile = button('', `jm-type${on ? ' on' : ''}`, () => pickBase(base));
    tile.dataset.base = base.name;
    tile.append(jewelPicture(base.name) ?? gemArt(baseColour(base), { round: base.radius }));
    tile.append(el('b', undefined, base.name.replace('Time-Lost ', 'Time-Lost\n')));
    tile.title = `${base.name}: ${BASE_NOTES[baseColour(base)] ?? ''}${base.radius ? '. Time-Lost: its modifiers work through the passives around its socket.' : ''}`;
    grid.append(tile);
  }
  box.append(grid);
  box.append(el('h3', undefined, 'Unique'));
  const list = el('div', 'jm-unique-list');
  for (const u of m.uniques) {
    const on = made.mode === 'unique' && made.unique === u.key;
    const row = button('', `jm-unique${on ? ' on' : ''}`, () => pickUnique(u));
    row.dataset.unique = u.key;
    const art = jewelPicture(u.base, { name: u.name, unique: true });
    if (art) row.append(art);
    const words = el('span', 'jm-unique-words');
    words.append(el('b', undefined, u.name), el('small', undefined, u.base));
    row.append(words);
    row.addEventListener('mousemove', (e) => showTip(e, uniqueTip(u)));
    row.addEventListener('mouseleave', hideTip);
    list.append(row);
  }
  box.append(list);
  box.scrollTop = scroll;
}

function pickBase(base: JewelBase): void {
  const m = maker;
  if (!m?.data) return;
  if (made.mode === 'craft' && made.craft.base === base.name) return;
  // Modifiers that roll on the new base too stay.
  const mods = made.craft.mods.filter((p) => {
    const mod = m.data!.mods.find((x) => x.id === p.id);
    return mod && mod.keys.some((k) => base.tags.includes(k));
  });
  made.mode = 'craft';
  made.craft = { ...made.craft, base: base.name, mods };
  if (made.craft.implicit && !corruptionsFor(m.data, base).some((c) => c.id === made.craft.implicit!.id)) delete made.craft.implicit;
  made.search = '';
  drawTypes();
  drawEdit();
  schedulePreview();
}

function pickUnique(u: UniqueJewel): void {
  if (made.mode === 'unique' && made.unique === u.key) return;
  made.mode = 'unique';
  made.unique = u.key;
  made.pick = {};
  drawTypes();
  drawEdit();
  schedulePreview();
}

function uniqueTip(u: UniqueJewel): HTMLElement {
  const tip = el('div');
  tip.append(el('b', 'jm-tip-title unique', u.name), el('div', 'jm-tip-sub', u.base));
  const note = UNIQUE_NOTES[u.name];
  if (note) tip.append(el('p', undefined, note.what));
  return tip;
}

// ---------------------------------------------------------------- editing

/** Which jewel the editor shows: a redraw of the same one keeps its scroll, another starts at the top. */
let editing = '';

function drawEdit(): void {
  const m = maker;
  if (!m?.data) return;
  const key = made.mode === 'unique' ? `u:${made.unique}` : `c:${made.craft.base}:${made.side}`;
  const same = key === editing;
  editing = key;
  const keep = same ? m.edit.querySelector<HTMLElement>('[data-scroll="mods"]')?.scrollTop ?? 0 : 0;
  const scroll = same || made.mode === 'craft' ? m.edit.scrollTop : 0;
  m.edit.replaceChildren(...(made.mode === 'unique' ? uniqueEditor() : craftEditor()));
  m.edit.scrollTop = scroll;
  const list = m.edit.querySelector<HTMLElement>('[data-scroll="mods"]');
  if (list) list.scrollTop = keep;
}

function craftEditor(): HTMLElement[] {
  const m = maker!;
  const data = m.data!;
  const pick = made.craft;
  const base = data.bases.find((b) => b.name === pick.base)!;
  const out: HTMLElement[] = [];

  const head = el('div', 'jm-edit-head');
  head.append(jewelPicture(base.name) ?? gemArt(baseColour(base), { round: base.radius }));
  const words = el('div');
  words.append(el('h3', `rarity-text-${pick.rarity.toLowerCase()}`, pick.rarity === 'Rare' ? pick.name || 'New Jewel' : magicName(data, pick)));
  words.append(el('div', 'jm-sub', `${pick.base} \u00b7 ${BASE_NOTES[baseColour(base)] ?? ''}`));
  if (base.radius) words.append(el('div', 'jm-sub', 'Time-Lost: works through the passives in a Small radius around its socket (a prefix can make it Medium).'));
  head.append(words);
  out.push(head);

  const row = el('div', 'jm-row');
  const rarity = el('div', 'jm-seg');
  for (const r of ['Magic', 'Rare'] as const) {
    rarity.append(button(r, `jm-seg-btn${pick.rarity === r ? ' on' : ''} ${r.toLowerCase()}`, () => setRarity(r), r === 'Magic' ? 'One prefix and one suffix' : 'Up to two prefixes and two suffixes'));
  }
  row.append(el('span', 'jm-label', 'Rarity'), rarity);
  if (pick.rarity === 'Rare') {
    const name = el('input', 'jm-name');
    name.value = pick.name ?? '';
    name.placeholder = 'Name';
    name.maxLength = 40;
    name.addEventListener('input', () => {
      pick.name = name.value;
      const h = m.edit.querySelector('.jm-edit-head h3');
      if (h) h.textContent = name.value || 'New Jewel';
      schedulePreview();
    });
    row.append(el('span', 'jm-label', 'Name'), name, button('New name', 'btn ghost small', () => {
      pick.name = rareName();
      drawEdit();
      schedulePreview();
    }));
  }
  out.push(row);

  // The jewel's modifier slots: prefixes and suffixes.
  const affixes = el('div', 'jm-affixes');
  const limit = AFFIX_LIMIT[pick.rarity];
  for (const type of ['Prefix', 'Suffix'] as const) {
    const col = el('div', `jm-affix-col${made.side === type ? ' on' : ''}`);
    const picked = pick.mods.filter((p) => data.mods.find((x) => x.id === p.id)?.type === type);
    col.append(el('h4', undefined, `${type === 'Prefix' ? 'Prefixes' : 'Suffixes'} ${picked.length}/${limit}`));
    for (const p of picked) col.append(modSlot(data.mods.find((x) => x.id === p.id)!, p));
    for (let i = picked.length; i < limit; i++) {
      const empty = button('', 'jm-slot empty', () => {
        made.side = type;
        drawEdit();
      });
      empty.append(el('span', undefined, `Empty ${type.toLowerCase()}: pick one below`));
      col.append(empty);
    }
    affixes.append(col);
  }
  out.push(affixes);

  out.push(corruption(base));
  out.push(modPicker(base));
  return out;
}

function setRarity(r: 'Magic' | 'Rare'): void {
  const m = maker!;
  const pick = made.craft;
  if (pick.rarity === r) return;
  pick.rarity = r;
  if (r === 'Rare' && !pick.name) pick.name = rareName();
  // A magic jewel keeps its first prefix and first suffix.
  const limit = AFFIX_LIMIT[r];
  const count = { Prefix: 0, Suffix: 0 };
  pick.mods = pick.mods.filter((p) => {
    const type = m.data!.mods.find((x) => x.id === p.id)?.type;
    if (!type) return false;
    return ++count[type] <= limit;
  });
  drawEdit();
  schedulePreview();
}

/** A picked modifier: its rolled line(s), a slider per range, and a remove button. */
function modSlot(mod: JewelMod, p: ModPick): HTMLElement {
  const slot = el('div', 'jm-slot');
  slot.dataset.mod = mod.id;
  const top = el('div', 'jm-slot-top');
  const text = el('div', 'jm-mod-text');
  const show = () => text.replaceChildren(...rolledLines(mod.lines, p.values).map((l) => el('div', undefined, l)));
  show();
  top.append(text, button('\u00d7', 'jm-x', () => {
    made.craft.mods = made.craft.mods.filter((x) => x !== p);
    drawEdit();
    schedulePreview();
  }, 'Take it off'));
  slot.append(top);
  const foot = el('div', 'jm-slot-foot');
  foot.append(el('small', undefined, mod.affix ? `\u201c${mod.affix}\u201d ${mod.type.toLowerCase()}` : mod.type));
  if (!mod.ok) foot.append(el('small', 'jm-warn', 'PoB doesn\u2019t count this one'));
  slot.append(foot);
  const ranges = modRanges(mod.lines);
  if (ranges.length) {
    p.values = ranges.map((r, i) => clampRoll(r, p.values?.[i]));
    slot.append(rollSliders(ranges, p.values, (values) => {
      p.values = values;
      show();
      schedulePreview();
    }));
  }
  return slot;
}

/** A slider and a number box per range; change sends the new rolls. */
export function rollSliders(ranges: Range[], values: number[], change: (values: number[]) => void, labels?: string[]): HTMLElement {
  const box = el('div', 'jm-rolls');
  const now = [...values];
  ranges.forEach((r, i) => {
    const row = el('label', 'jm-roll');
    row.append(el('span', 'jm-roll-label', labels?.[i] ?? (ranges.length > 1 ? `Roll ${i + 1}` : 'Roll')));
    const slider = el('input');
    slider.type = 'range';
    slider.min = String(r.min);
    slider.max = String(r.max);
    slider.step = String(r.step);
    slider.value = String(now[i]);
    const num = el('input', 'jm-roll-num');
    num.type = 'number';
    num.min = String(r.min);
    num.max = String(r.max);
    num.step = String(r.step);
    num.value = String(now[i]);
    const span = el('span', 'jm-roll-range', `${r.min}\u2013${r.max}`);
    slider.addEventListener('input', () => {
      now[i] = clampRoll(r, Number(slider.value));
      num.value = String(now[i]);
      change([...now]);
    });
    num.addEventListener('change', () => {
      now[i] = clampRoll(r, Number(num.value));
      num.value = String(now[i]);
      slider.value = String(now[i]);
      change([...now]);
    });
    row.append(slider, num, span);
    box.append(row);
  });
  return box;
}

/** Corrupted, and the implicit a corruption can add. */
function corruption(base: JewelBase): HTMLElement {
  const m = maker!;
  const pick = made.craft;
  const box = el('div', `jm-corrupt${pick.corrupted ? ' on' : ''}`);
  const label = el('label', 'jm-check');
  const tick = el('input');
  tick.type = 'checkbox';
  tick.checked = !!pick.corrupted;
  tick.addEventListener('change', () => {
    pick.corrupted = tick.checked;
    if (!tick.checked) delete pick.implicit;
    drawEdit();
    schedulePreview();
  });
  label.append(tick, el('span', undefined, 'Corrupted'));
  box.append(label, el('small', 'jm-sub', 'A Vaal Orb can add one of these as an implicit (it can\u2019t be changed after).'));
  if (pick.corrupted) {
    const chips = el('div', 'jm-chips');
    const none = button('No implicit', `jm-chip${!pick.implicit ? ' on' : ''}`, () => {
      delete pick.implicit;
      drawEdit();
      schedulePreview();
    });
    chips.append(none);
    for (const c of corruptionsFor(m.data!, base)) {
      chips.append(button(plain(c.lines[0] ?? '').replace(/^\+#/, '+#'), `jm-chip${pick.implicit?.id === c.id ? ' on' : ''}`, () => {
        pick.implicit = { id: c.id };
        drawEdit();
        schedulePreview();
      }, c.lines.join('\n')));
    }
    box.append(chips);
    const imp = pick.implicit && m.data!.corrupted.find((c) => c.id === pick.implicit!.id);
    if (imp && pick.implicit) {
      const ranges = modRanges(imp.lines);
      if (ranges.length) {
        const p = pick.implicit;
        p.values = ranges.map((r, i) => clampRoll(r, p.values?.[i]));
        const text = el('div', 'jm-mod-text implicit', rolledLines(imp.lines, p.values).join('\n'));
        box.append(text, rollSliders(ranges, p.values, (values) => {
          p.values = values;
          text.textContent = rolledLines(imp.lines, values).join('\n');
          schedulePreview();
        }));
      }
    }
  }
  return box;
}

/** The modifiers that roll on the base: prefixes or suffixes, a search box and kinds to narrow them. */
function modPicker(base: JewelBase): HTMLElement {
  const m = maker!;
  const data = m.data!;
  const box = el('div', 'jm-picker');
  const all = modsFor(data, base);
  const tabs = el('div', 'jm-picker-tabs');
  for (const type of ['Prefix', 'Suffix'] as const) {
    const n = all.filter((x) => x.type === type).length;
    tabs.append(button(`${type === 'Prefix' ? 'Prefixes' : 'Suffixes'} (${n})`, `jm-picker-tab${made.side === type ? ' on' : ''}`, () => {
      made.side = type;
      made.tag = undefined;
      drawEdit();
    }));
  }
  const search = el('input', 'jm-search');
  search.type = 'search';
  search.placeholder = 'Find a modifier';
  search.value = made.search;
  tabs.append(search);
  box.append(tabs);

  const side = all.filter((x) => x.type === made.side);
  const counts = new Map<string, number>();
  for (const mod of side) for (const t of new Set(mod.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const kinds = [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 12);
  if (kinds.length) {
    const chips = el('div', 'jm-chips kinds');
    chips.append(button('All', `jm-chip${!made.tag ? ' on' : ''}`, () => {
      made.tag = undefined;
      drawEdit();
    }));
    for (const [t, n] of kinds) {
      chips.append(button(`${affinityKind(t)} ${n}`, `jm-chip${made.tag === t ? ' on' : ''}`, () => {
        made.tag = made.tag === t ? undefined : t;
        drawEdit();
      }));
    }
    box.append(chips);
  }

  const list = el('div', 'jm-mod-list');
  list.dataset.scroll = 'mods';
  const fill = () => {
    list.replaceChildren();
    const words = made.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = side.filter((mod) => {
      if (made.tag && !mod.tags.includes(made.tag)) return false;
      const hay = `${mod.lines.join(' ')} ${mod.affix ?? ''} ${mod.tags.join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    for (const mod of shown) {
      const why = cannotAdd(data, made.craft, mod);
      const on = made.craft.mods.some((p) => p.id === mod.id);
      const row = button('', `jm-mod${on ? ' on' : ''}${why && !on ? ' off' : ''}`, () => {
        if (on) {
          made.craft.mods = made.craft.mods.filter((p) => p.id !== mod.id);
        } else if (why) {
          toast(why);
          return;
        } else made.craft.mods.push({ id: mod.id });
        drawEdit();
        schedulePreview();
      }, on ? 'On the jewel: click to take it off' : why);
      row.dataset.mod = mod.id;
      const text = el('span', 'jm-mod-lines');
      for (const line of mod.lines) text.append(el('span', undefined, line));
      row.append(text);
      const meta = el('span', 'jm-mod-meta');
      if (mod.affix) meta.append(el('small', undefined, mod.affix));
      if (!mod.ok) meta.append(el('small', 'jm-warn', 'PoB doesn\u2019t count it'));
      row.append(meta);
      list.append(row);
    }
    if (!shown.length) list.append(el('p', 'muted small', 'No modifier matches.'));
  };
  fill();
  search.addEventListener('input', () => {
    made.search = search.value;
    fill();
  });
  box.append(list);
  return box;
}

// ---------------------------------------------------------------- unique jewels

function currentUnique(): UniqueJewel | undefined {
  return maker?.uniques.find((u) => u.key === made.unique);
}

function uniqueEditor(): HTMLElement[] {
  const u = currentUnique();
  if (!u) return [el('p', 'muted', 'Pick a unique jewel.')];
  const note = UNIQUE_NOTES[u.name];
  const out: HTMLElement[] = [];
  const head = el('div', 'jm-edit-head');
  const art = jewelPicture(u.base, { name: u.name, unique: true });
  if (art) head.append(art);
  const words = el('div');
  words.append(el('h3', 'rarity-text-unique', u.name), el('div', 'jm-sub', u.base));
  if (u.flavour) words.append(el('p', 'jm-flavour', u.flavour));
  head.append(words);
  out.push(head);

  if (note) {
    const what = el('div', 'jm-what');
    what.append(el('h4', undefined, 'What it does'), el('p', undefined, note.what));
    out.push(what);
  }
  const facts = el('div', 'jm-facts');
  if (u.limit) facts.append(fact('Limited to', u.limit, limitNote(u.limit)));
  if (u.radius) facts.append(fact('Radius', u.radius, radiusNote(u.radius)));
  if (u.league) facts.append(fact('League', u.league, 'The league it came in with.'));
  if (u.source) facts.append(fact('Source', u.source, 'Where it drops.'));
  if (facts.childElementCount) out.push(facts);

  const choices = uniqueChoices(u, made.pick);
  choices.forEach((c, i) => out.push(choiceBox(u, c, i, choices.length)));

  const rolled = uniqueLines(u, made.pick).filter((l) => l.ranges.length);
  if (rolled.length) {
    const box = el('div', 'jm-unique-rolls');
    box.append(el('h4', undefined, 'Rolls'));
    for (const line of rolled) {
      const row = el('div', 'jm-slot');
      const text = el('div', 'jm-mod-text', line.rolled);
      row.append(text);
      const seed = /songworthy deeds|souls in tribute/i.test(line.text);
      if (seed) row.append(el('small', 'jm-sub', 'The number is the jewel\u2019s seed: type the one on your own jewel to see your exact passives.'));
      row.append(rollSliders(line.ranges, line.values, (values) => {
        made.pick.rolls = { ...made.pick.rolls, [line.index]: values };
        const lines = uniqueLines(u, made.pick);
        text.textContent = lines.find((l) => l.index === line.index)?.rolled ?? line.rolled;
        schedulePreview();
      }, seed ? ['Number'] : undefined));
      box.append(row);
    }
    out.push(box);
  }
  return out;
}

function fact(label: string, value: string, note: string): HTMLElement {
  const f = el('div', 'jm-fact');
  f.append(el('span', 'jm-label', label), el('b', undefined, value), el('small', undefined, note));
  return f;
}

/** One choice of a unique: its options as chips (or a list with a search box when there are many), explained on hover. */
function choiceBox(u: UniqueJewel, c: UniqueChoice, index: number, count: number): HTMLElement {
  const m = maker!;
  const note = UNIQUE_NOTES[u.name];
  const box = el('div', 'jm-choice');
  box.dataset.choice = c.id;
  const label =
    c.group !== undefined
      ? note?.groupLabels?.[c.group] ?? (count > 1 ? `Choice ${index + 1}` : 'Variant')
      : u.alts
        ? `${note?.choiceLabel ?? 'Pick'} ${index + 1}`
        : note?.choiceLabel ?? 'Variant';
  box.append(el('h4', undefined, label));
  if (note?.choice && index === 0) box.append(el('p', 'jm-sub', note.choice));
  // A pick with this option in place of the current one (for a unique with several picks from one list,
  // picking what another pick holds swaps the two).
  const withValue = (value: number): UniquePick => {
    if (c.group !== undefined) return { ...made.pick, groups: { ...made.pick.groups, [c.group]: value } };
    const now = uniqueChoices(u, made.pick).filter((x) => x.group === undefined).map((x) => x.value);
    const at = c.alt ?? 0;
    const other = now.indexOf(value);
    if (other >= 0 && other !== at) now[other] = now[at]!;
    now[at] = value;
    return { ...made.pick, variant: now[0], alts: now.slice(1) };
  };
  const set = (value: number) => {
    const next = withValue(value);
    made.pick.groups = next.groups;
    made.pick.variant = next.variant;
    made.pick.alts = next.alts;
    // Rolls belong to the lines of the old pick.
    made.pick.rolls = {};
    drawEdit();
    schedulePreview();
  };
  // What picking an option gives: the lines tied to this choice with it picked, and an Affinity's bonuses.
  const optionTip = (value: number) => {
    const pick = withValue(value);
    const tied = (index: number) => {
      const line = u.lines[index];
      return c.group !== undefined ? !!line?.groups?.includes(c.group) : !!line?.variants?.includes(value);
    };
    const tip = el('div');
    const label = c.options.find((o) => o.value === value)?.label ?? '';
    tip.append(el('b', 'jm-tip-title', label));
    const lines = uniqueLines(u, pick).filter((l) => tied(l.index));
    for (const l of lines) tip.append(el('div', 'jm-tip-line', l.text));
    if (!lines.length) tip.append(el('div', 'jm-tip-line muted', 'Nothing more.'));
    const affinity = affinityFor(m.data!, label);
    if (affinity) tip.append(affinityBox(affinity.name, affinity.info, true));
    return tip;
  };
  const many = c.options.length > 12;
  if (!many) {
    const chips = el('div', 'jm-chips');
    for (const o of c.options) {
      const chip = button(o.label, `jm-chip${o.value === c.value ? ' on' : ''}`, () => set(o.value));
      chip.addEventListener('mousemove', (e) => showTip(e, optionTip(o.value)));
      chip.addEventListener('mouseleave', hideTip);
      chips.append(chip);
    }
    box.append(chips);
  } else {
    const search = el('input', 'jm-search');
    search.type = 'search';
    search.placeholder = `Find (${c.options.length})`;
    search.value = made.optionSearch[c.id] ?? '';
    const list = el('div', 'jm-option-list');
    const fill = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren();
      for (const o of c.options.filter((x) => !q || x.label.toLowerCase().includes(q))) {
        const b = button(o.label, `jm-option${o.value === c.value ? ' on' : ''}`, () => set(o.value));
        b.addEventListener('mousemove', (e) => showTip(e, optionTip(o.value)));
        b.addEventListener('mouseleave', hideTip);
        list.append(b);
      }
    };
    fill();
    search.addEventListener('input', () => {
      made.optionSearch[c.id] = search.value;
      fill();
    });
    box.append(search, list);
    // The picked option in sight, scrolling only the list (scrollIntoView would move the whole editor too).
    requestAnimationFrame(() => {
      const on = list.querySelector<HTMLElement>('.on');
      if (on) list.scrollTop = Math.max(0, on.offsetTop - (list.clientHeight - on.offsetHeight) / 2);
    });
  }
  const picked = c.options.find((o) => o.value === c.value);
  const affinity = picked && affinityFor(m.data!, picked.label);
  if (affinity) box.append(affinityBox(affinity.name, affinity.info));
  return box;
}

/** What an Affinity grants, one bonus per equipped item with a modifier of its kind. */
function affinityBox(name: string, info: { tag: string; lines: { text: string; ok: boolean }[] }, compact = false): HTMLElement {
  const box = el('div', `jm-affinity${compact ? ' compact' : ''}`);
  if (!compact) box.append(el('b', undefined, name));
  box.append(el('small', 'jm-sub', `Each bonus needs one more equipped item with a ${affinityKind(info.tag)} modifier:`));
  const list = el('ol');
  info.lines.forEach((l, i) => {
    const li = el('li', l.ok ? undefined : 'not-counted');
    li.append(el('span', 'jm-aff-n', `${i + 1} item${i ? 's' : ''}`), el('span', undefined, l.text));
    if (!l.ok) li.title = 'Path of Building doesn\u2019t count this bonus';
    list.append(li);
  });
  box.append(list);
  return box;
}

// ---------------------------------------------------------------- preview

function currentText(): string | undefined {
  const m = maker;
  if (!m?.data) return undefined;
  if (made.mode === 'unique') {
    const u = currentUnique();
    return u ? uniqueText(u, made.pick) : undefined;
  }
  return craftText(m.data, made.craft);
}

/** Asks PoB how it reads the jewel a moment after the last change. */
function schedulePreview(delay = 140): void {
  const m = maker;
  if (!m) return;
  clearTimeout(m.checkTimer);
  m.checkTimer = setTimeout(() => {
    const text = currentText();
    const seq = ++m.checkSeq;
    if (!text) return;
    void m.opts.api.jewelCheck(text).then((r) => {
      if (maker !== m || seq !== m.checkSeq) return;
      m.check = r;
      drawPreview(text, r);
    });
  }, delay);
}

function drawPreview(text: string, r: JewelCheckResult): void {
  const m = maker!;
  const box = m.preview;
  box.replaceChildren();
  box.append(el('h3', undefined, 'Your jewel'));
  if (!r.ok) {
    box.append(el('p', 'jm-warn', r.message));
    return;
  }
  const art = el('div', 'jm-preview-art');
  const u = made.mode === 'unique' ? currentUnique() : undefined;
  const gem = u ? jewelPicture(u.base, { name: u.name, unique: true }) : jewelPicture(made.craft.base);
  if (gem) art.append(gem);
  box.append(art, itemCard(r.card));

  const reading = el('div', 'jm-reading');
  reading.append(el('h4', undefined, 'What Path of Building makes of it'));
  if (r.check) {
    const lines = r.check.lines.filter((l) => !FLAG_LINES.has(l.text));
    const bad = lines.filter((l) => !l.ok);
    reading.append(el('p', `jm-sub${bad.length ? ' warn' : ' good'}`, !lines.length ? 'No modifiers yet.' : bad.length ? `${lines.length - bad.length} of ${lines.length} lines count in PoB\u2019s numbers.` : 'PoB counts every line in its numbers.'));
    const list = el('ul');
    for (const l of lines) {
      const li = el('li', l.ok ? 'ok' : 'bad');
      li.append(el('span', 'jm-mark', l.ok ? '\u2713' : '!'), el('span', undefined, l.text));
      li.title = l.ok ? 'PoB counts this' : 'PoB doesn\u2019t understand this line, so it changes none of its numbers';
      list.append(li);
    }
    reading.append(list);
    const facts: string[] = [];
    if (r.check.radius) facts.push(`Radius: ${r.check.radius === 'Variable' ? 'a ring' : r.check.radius}`);
    if (r.check.limit) facts.push(`Limited to ${r.check.limit}`);
    if (facts.length) reading.append(el('p', 'jm-sub', facts.join(' \u00b7 ')));
  } else {
    reading.append(el('p', 'jm-sub', r.message ?? 'Path of Building isn\u2019t on this PC, so the lines can\u2019t be checked.'));
  }
  box.append(reading);

  const empty = made.mode === 'craft' && !made.craft.mods.length && !made.craft.implicit;
  const keep = button('Keep in your stash', 'btn gold', () => void keepIt(text), empty ? 'Add a modifier first' : 'Keep it, then click a socket on the tree to try it');
  keep.disabled = empty;
  keep.classList.add('jm-keep');
  box.append(keep);
  box.append(el('small', 'jm-sub', 'Kept jewels go under Your stash: click a taken socket on the tree to put one in.'));
}

async function keepIt(text: string): Promise<void> {
  const m = maker;
  if (!m) return;
  const r = await m.opts.api.stashJewel({ source: 'made', text });
  if (!r.ok) {
    toast(r.message);
    return;
  }
  const opts = m.opts;
  closeJewelMaker();
  opts.kept(r);
  // A fresh name for the next rare.
  if (made.mode === 'craft') made.craft.name = rareName();
}

// ---------------------------------------------------------------- tooltips

function showTip(e: MouseEvent, content: HTMLElement): void {
  const m = maker;
  if (!m) return;
  m.tip.replaceChildren(content);
  m.tip.hidden = false;
  const w = m.tip.offsetWidth;
  const h = m.tip.offsetHeight;
  const x = e.clientX + 16 + w > innerWidth ? e.clientX - w - 12 : e.clientX + 16;
  const y = Math.max(8, Math.min(innerHeight - h - 8, e.clientY + 12));
  m.tip.style.left = `${Math.max(8, x)}px`;
  m.tip.style.top = `${y}px`;
}

function hideTip(): void {
  if (maker) maker.tip.hidden = true;
}
