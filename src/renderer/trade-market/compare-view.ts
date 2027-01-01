/**
 * The Trade market's Compare view: what you wear now and the new item,
 * side by side with an arrow between, as a swap reads. Beside them the
 * build's equipment screen with the slot it goes in lit up (click another
 * lit slot when the guess is wrong), and what the swap does to the
 * build's totals: life, resistances against their cap, attributes against
 * what the gear needs, spirit.
 */
import type { BuildChange, StatChange } from '../../core/pob/compare';
import type { BuildState, BuildView, CompareView, GemView, ItemCard, SheetPart, SheetRow, SheetSkill, SheetState, SkillOption } from '../../shared/trade-market-ipc';
import { doll, el, glyph, itemCard, slotName } from './doll';
import { isSimple } from './mode';
import { missingText, workingText } from './pob-status';
import { verdictCard } from './verdict-view';

export interface CompareHandlers {
  onSlot(slot: string): void;
  onClose(): void;
  /** Search the trade site for items like the new one. */
  onFindLike?(): void;
  /** The skills to show sheet DPS for changed. */
  onPickSkills?(ids: string[]): void;
  /** Look for Path of Building again. */
  onRetryPob?(): void;
  /** Open Path of Building (PoE2)'s download page. */
  onGetPob?(): void;
  /** Pin the item, or take its pin off (pinned). */
  onPin?(pinned: boolean): void;
}

/** What Compare needs to know about Path of Building and the build's skills. */
export type PobInfo = Pick<BuildState, 'engine' | 'skills' | 'picked' | 'edits' | 'damage'>;

type Tab = 'offence' | 'defence' | 'other';
const TABS: { id: Tab; label: string }[] = [
  { id: 'offence', label: 'Offensive' },
  { id: 'defence', label: 'Defensive' },
  { id: 'other', label: 'Other' },
];
/** The tab on show, kept between compares. */
let tab: Tab = 'offence';
/** The three tabs are open under the answer: always in Advanced, on a click in Simple (kept between compares). */
let numbersOpen = false;
/** For a skill with parts, the part on show (skill id to part id), kept between compares. */
const partTabs = new Map<string, string>();

const fmt = (n: number) => (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-GB') : String(Math.round(n * 100) / 100));
const signed = (n: number, unit = '') => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${fmt(Math.abs(n))}${unit}`;

/** Draws the Compare view into `root`. */
export function renderCompare(root: HTMLElement, view: CompareView, build: BuildView, handlers: CompareHandlers, pob: PobInfo): void {
  root.replaceChildren();
  const shell = el('div', 'cmp-shell');

  const head = el('header', 'cmp-head');
  const titles = el('div', 'cmp-titles');
  const changed = pob.edits && (pob.edits.gems.length || Object.keys(pob.edits.items).length);
  titles.append(el('div', 'cmp-kicker', changed ? 'Is it better? Your changes count' : 'Is it better?'));
  titles.append(el('h2', `cmp-title rarity-text-${view.item.rarity.toLowerCase()}`, view.item.name ?? view.item.base));
  titles.append(el('div', 'cmp-origin', `${view.origin}${view.item.name ? ` · ${view.item.base}` : ''}`));
  const close = el('button', 'icon-btn cmp-close');
  close.title = 'Close (Esc)';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>';
  close.addEventListener('click', handlers.onClose);
  head.append(titles);
  if (handlers.onPin) {
    const pinned = !!view.pinId;
    const pin = el('button', `btn small ${pinned ? 'pinned-on' : 'ghost'} cmp-pin`, pinned ? '★ Pinned' : '☆ Pin');
    pin.type = 'button';
    pin.title = pinned ? 'Pinned (beside History). Click to take the pin off.' : 'Pin it to come back to it (beside History)';
    pin.setAttribute('aria-pressed', String(pinned));
    pin.addEventListener('click', () => handlers.onPin!(pinned));
    head.append(pin);
  }
  head.append(close);
  shell.append(head);

  const grid = el('div', 'cmp-grid');

  // Where it goes: the equipment screen, the guessed slot lit, the others it fits as choices.
  const where = el('div', 'cmp-where');
  where.dataset.scroll = 'where';
  const slotLabel = view.slot ? slotName(view.slot, undefined, build) : undefined;
  const goes = el('div', 'cmp-goes');
  if (slotLabel) {
    goes.append('Goes in ');
    goes.append(el('b', undefined, slotLabel));
  } else goes.append(view.slots.length ? 'Pick the slot it goes in' : "This item doesn't go in a gear slot");
  where.append(goes);
  where.append(
    doll({ view: build, choices: view.slots, ...(view.slot ? { target: view.slot } : {}), targetLabel: view.replaces ? 'Replaces' : 'Empty', incoming: view.item, compact: true, onSlot: handlers.onSlot }),
  );
  if (view.slots.length > 1) {
    where.append(el('div', 'cmp-hint', 'Wrong slot? Pick another.'));
    const chips = el('div', 'slot-chips');
    for (const slot of view.slots) {
      const filled = build.slots.find((s) => s.slot === slot);
      const chip = el('button', `slot-chip${slot === view.slot ? ' on' : ''}`);
      chip.type = 'button';
      chip.dataset.slot = slot;
      chip.append(el('span', 'chip-slot', slotName(slot, filled, build)));
      chip.append(el('span', 'chip-item', filled ? (filled.item.name ?? filled.item.base) : 'empty'));
      chip.addEventListener('click', () => handlers.onSlot(slot));
      chips.append(chip);
    }
    where.append(chips);
  }
  grid.append(where);

  // The two items, side by side: worn now, then the new one.
  const cards = el('div', 'cmp-cards');
  cards.dataset.scroll = 'cards';
  const now = el('div', 'cmp-card-col');
  now.append(el('div', 'cmp-tag', view.replaces ? 'You wear' : 'Nothing worn'));
  now.append(view.replaces ? itemCard(view.replaces, { art: true }) : emptyCard(slotLabel));
  const arrow = el('div', 'cmp-arrow');
  arrow.innerHTML = '<svg viewBox="0 0 48 24" aria-hidden="true"><path d="M2 12h40" /><path d="m34 4 8 8-8 8" /></svg>';
  const next = el('div', 'cmp-card-col incoming');
  next.append(el('div', 'cmp-tag gold', 'New'));
  next.append(itemCard(view.item, { art: true }));
  if (handlers.onFindLike) {
    const like = el('button', 'btn ghost small find-like', 'Find items like this');
    like.addEventListener('click', handlers.onFindLike);
    next.append(like);
  }
  cards.append(now, arrow, next);
  grid.append(cards);

  grid.append(effectPanel(view, pob, handlers));

  shell.append(grid);
  root.append(shell);
}

// ---------------------------------------------------------------- what changes: three tabs

const DEFENCE_KEYS = new Set(['life', 'energy_shield', 'mana', 'armour', 'evasion', 'fire_res', 'cold_res', 'lightning_res', 'chaos_res']);
/** The number that sums a skill up, best first: PoB shows the combined ones only when they differ from hit DPS. */
const HEADLINE = ['CombinedDPS', 'WithImpaleDPS', 'WithPoisonDPS', 'WithIgniteDPS', 'WithBleedDPS', 'WithDotDPS', 'TotalDotDPS', 'TotalDPS', 'AverageDamage', 'AverageHit'];

/** Changed as PoB prints it: 0.001 to 0.003 isn't a change when both show as 0.0. */
function changed(r: SheetRow): boolean {
  return sheetValue(r, r.before) !== sheetValue(r, r.after);
}

function better(r: SheetRow): boolean {
  return r.lowerIsBetter ? r.after < r.before : r.after > r.before;
}

/** What the three tabs read from a compare: the passive tree's edits have PoB's numbers only. */
type EffectSource = Pick<CompareView, 'sheet' | 'effect' | 'diff' | 'slot'>;

/**
 * The Offensive / Defensive / Other tabs on their own, for numbers that
 * aren't an item's: the Path of Building page's passive tree edits.
 */
export function sheetPanel(sheet: SheetState | undefined, pob: PobInfo, handlers: CompareHandlers): HTMLElement {
  return effectPanel({ ...(sheet ? { sheet } : {}), slot: 'passives' }, pob, handlers);
}

/** The Offensive / Defensive / Other panel beside the items. */
function effectPanel(view: EffectSource, pob: PobInfo, handlers: CompareHandlers): HTMLElement {
  const panel = el('div', 'cmp-effect');
  panel.dataset.scroll = 'effect';
  const sheet = view.sheet?.state === 'done' ? view.sheet.sheet : undefined;
  const estimate = (view.effect ?? []).filter((c) => c.after !== c.before || c.warning);
  const counts: Record<Tab, number> = {
    offence: sheet ? sheet.offence.filter((s) => s.parts.some((p) => p.rows.some(changed))).length : 0,
    defence: sheet ? sheet.defence.filter(changed).length : estimate.filter((c) => DEFENCE_KEYS.has(c.key)).length,
    other: (sheet ? sheet.other.filter(changed).length : estimate.filter((c) => !DEFENCE_KEYS.has(c.key)).length) + (view.diff?.lines ?? []).filter((c) => c.after !== c.before).length,
  };
  const bar = el('div', 'cmp-tabs');
  bar.setAttribute('role', 'tablist');
  const body = el('div', 'cmp-tab-body');
  const draw = () => {
    for (const b of bar.querySelectorAll<HTMLButtonElement>('.cmp-tab')) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    }
    body.replaceChildren(tab === 'offence' ? offenceTab(view, pob, handlers) : tab === 'defence' ? defenceTab(view, pob, handlers, estimate) : otherTab(view, pob, estimate));
  };
  for (const t of TABS) {
    const b = el('button', 'cmp-tab');
    b.type = 'button';
    b.dataset.tab = t.id;
    b.setAttribute('role', 'tab');
    b.append(el('span', undefined, t.label));
    if (counts[t.id]) b.append(el('span', 'cmp-tab-count', String(counts[t.id])));
    b.addEventListener('click', () => {
      tab = t.id;
      draw();
    });
    bar.append(b);
  }
  const waiting = view.sheet?.state === 'working' && pob.engine.state !== 'missing' && pob.engine.state !== 'failed';
  const source = { ...(sheet ? { sheet } : {}), ...(view.effect ? { estimate: view.effect } : {}), ...(pob.damage ? { damage: pob.damage } : {}), headline };
  if (sheet || view.effect || waiting) panel.append(verdictCard(source, waiting && !sheet));
  const numbers = el('div', 'cmp-numbers');
  numbers.append(bar, body);
  if (isSimple()) {
    // Without PoB the answer is a guess: say what's missing under it.
    const notice = sheet || waiting ? undefined : pobNotice(view.sheet, pob, handlers, 'Damage numbers');
    if (notice) panel.append(notice);
    const more = el('button', 'cmp-more');
    more.type = 'button';
    const paint = () => {
      more.textContent = numbersOpen ? 'Hide the numbers' : 'All the numbers';
      more.setAttribute('aria-expanded', String(numbersOpen));
      numbers.hidden = !numbersOpen;
    };
    more.addEventListener('click', () => {
      numbersOpen = !numbersOpen;
      paint();
    });
    paint();
    panel.append(more);
  }
  panel.append(numbers);
  draw();
  return panel;
}

/** Path of Building's state, when its numbers aren't there (yet). */
function pobNotice(sheet: SheetState | undefined, pob: PobInfo, handlers: CompareHandlers, what: string): HTMLElement | undefined {
  const engine = pob.engine;
  if (sheet?.state === 'done') return undefined;
  const box = el('div', 'pob-notice');
  if (engine.state === 'missing' || (sheet?.state === 'unavailable' && sheet.message === 'missing')) {
    box.classList.add('missing');
    box.append(el('b', undefined, 'Needs Path of Building'));
    box.append(el('p', undefined, missingText(engine, `${what} come from`)));
    const row = el('div', 'pob-notice-actions');
    if (handlers.onRetryPob) row.append(actionButton('Try again', handlers.onRetryPob, 'gold'));
    if (handlers.onGetPob) row.append(actionButton('Get Path of Building', handlers.onGetPob, 'ghost'));
    box.append(row);
    return box;
  }
  if (sheet?.state === 'failed' || engine.state === 'failed') {
    box.classList.add('failed');
    box.append(el('b', undefined, "Path of Building didn't answer"));
    box.append(el('p', undefined, sheet?.state === 'failed' ? sheet.message : (engine.message ?? 'It stopped.')));
    if (handlers.onRetryPob) box.append(actionButton('Try again', handlers.onRetryPob, 'gold'));
    return box;
  }
  if (sheet?.state === 'unavailable') {
    box.append(el('p', undefined, sheet.message));
    return box;
  }
  box.classList.add('working');
  const spin = el('span', 'pob-spin');
  box.append(spin, el('span', undefined, workingText(engine, engine.state === 'starting' && !pob.skills ? 'Starting Path of Building and reading your build...' : 'Path of Building is working it out...')));
  return box;
}

function actionButton(text: string, onClick: () => void, extra = ''): HTMLButtonElement {
  const b = el('button', `btn small ${extra}`.trim(), text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function offenceTab(view: EffectSource, pob: PobInfo, handlers: CompareHandlers): HTMLElement {
  const box = el('div', 'tab-offence');
  const sheet = view.sheet?.state === 'done' ? view.sheet.sheet : undefined;
  const notice = pobNotice(view.sheet, pob, handlers, 'Skill DPS and every other sheet number');
  if (pob.skills?.length) box.append(skillPicker(pob.skills, pob.picked, handlers));
  if (notice) box.append(notice);
  if (sheet) {
    if (!sheet.offence.length) box.append(el('p', 'muted', 'Pick a skill to see its damage.'));
    for (const s of sheet.offence) box.append(skillCard(s, pob.skills));
  } else if (view.sheet?.state === 'working') {
    for (const id of pob.picked) {
      const option = pob.skills?.find((o) => o.id === id);
      const ghost = el('div', 'skill-card ghost');
      ghost.append(panelHead(option, option?.name ?? 'Skill'));
      if (option?.parts && option.parts.length > 1) {
        const strip = el('div', 'part-tabs');
        for (const p of option.parts) strip.append(el('span', `part-tab${p.selected ? ' on' : ''}`, p.name));
        ghost.append(strip);
      }
      ghost.append(el('div', 'skill-dps shimmer', ' '));
      box.append(ghost);
    }
  }
  // Without PoB, the item's own weapon numbers are still worth a look.
  if (!sheet) {
    const weapon = (view.diff?.properties ?? []).filter((c) => c.key.startsWith('property:') && /dps|damage|attacks|crit/i.test(c.label) && c.after !== c.before);
    if (weapon.length) {
      box.append(el('h3', undefined, 'On the weapon'));
      const chips = el('div', 'delta-chips');
      for (const c of weapon) chips.append(deltaChip(c));
      box.append(chips);
    }
  }
  return box;
}

/** What the skill list's search box holds, kept between redraws. */
let skillFilter = '';

/**
 * The build's skills as a short list that scrolls, each row its gem, its
 * name and a tick: the ticked ones get a DPS card. A search box narrows a
 * long list.
 */
function skillPicker(skills: SkillOption[], picked: string[], handlers: CompareHandlers): HTMLElement {
  const box = el('div', 'skill-picker');
  const head = el('div', 'skill-picker-head');
  const label = el('div', 'skill-picker-label', 'Skills');
  label.append(el('span', 'skill-picker-count', `${picked.length} of ${skills.length} shown`));
  head.append(label);
  const list = el('div', 'skill-chips');
  list.dataset.scroll = 'skills';
  list.setAttribute('role', 'list');
  const empty = el('p', 'skill-none muted small', 'No skill by that name.');
  const narrow = () => {
    const q = skillFilter.trim().toLowerCase();
    let shown = 0;
    for (const row of list.querySelectorAll<HTMLElement>('.skill-chip')) {
      const hit = !q || (row.dataset.find ?? '').includes(q);
      row.hidden = !hit;
      if (hit) shown++;
    }
    empty.hidden = shown > 0;
  };
  if (skills.length > 8) {
    const find = document.createElement('input');
    find.type = 'search';
    find.className = 'skill-find';
    find.placeholder = 'Find a skill';
    find.setAttribute('aria-label', 'Find a skill');
    find.value = skillFilter;
    find.addEventListener('input', () => {
      skillFilter = find.value;
      narrow();
    });
    head.append(find);
  }
  box.append(head);
  for (const o of skills) {
    const on = picked.includes(o.id);
    const chip = el('button', `skill-chip${on ? ' on' : ''}${o.main ? ' main' : ''}`);
    chip.type = 'button';
    chip.dataset.skill = o.id;
    chip.setAttribute('role', 'listitem');
    chip.setAttribute('aria-pressed', String(on));
    const parts = o.parts && o.parts.length > 1 ? o.parts.map((p) => p.name).join(' · ') : '';
    const only = setsNote(o);
    chip.title = [o.name, o.via && `via ${o.via}`, parts && `(${parts})`, only && `(${only})`, o.main && '(your main skill in Path of Building)'].filter(Boolean).join(' ');
    chip.dataset.find = [o.name, o.via, parts].filter(Boolean).join(' ').toLowerCase();
    chip.append(gemIcon(activeGem(o), 'mid'));
    const text = el('span', 'chip-text');
    text.append(el('span', 'chip-name', o.name));
    const small = o.via ? `via ${o.via}` : parts;
    if (small) text.append(el('small', undefined, small));
    chip.append(text, el('span', 'chip-tick'));
    chip.addEventListener('click', () => {
      const next = on ? picked.filter((id) => id !== o.id) : [...picked, o.id];
      handlers.onPickSkills?.(next);
    });
    list.append(chip);
  }
  list.append(empty);
  narrow();
  box.append(list);
  return box;
}

/** "Weapon set 2 only", for a skill that comes with a weapon. */
function setsNote(o: SkillOption): string {
  if (!o.weaponSets?.length) return '';
  return `weapon set ${o.weaponSets.join(' or ')} only`;
}

/** The skill's own gem: the active one of its group, or a stand-in named after the skill. */
export function activeGem(o: SkillOption | undefined): GemView | undefined {
  return o?.gems?.find((g) => g.active) ?? (o ? { name: o.name, support: false, active: true } : undefined);
}

/** A gem in its round socket: the game's art when there is some, else a gem in its attribute's colour. */
export function gemIcon(g: GemView | undefined, size: 'big' | 'mid' | 'small'): HTMLElement {
  const box = el('span', `gem-icon ${size} ${g?.colour ?? 'plain'}${g?.support ? ' support' : ''}`);
  if (g) box.title = g.level && !g.support ? `${g.name} (level ${g.level})` : g.name;
  const glyph = () => {
    box.classList.add('glyph');
    box.append(el('span', 'gem-shine'));
  };
  if (g?.icon) {
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.src = g.icon;
    img.addEventListener('error', () => {
      img.remove();
      glyph();
    });
    box.append(img);
  } else glyph();
  return box;
}

/**
 * The top of a skill card, as the game's skill panel draws it: the gem, its
 * name and level, its supports in their sockets; and the weapon set it was
 * worked out with, when the build uses both.
 */
export function panelHead(option: SkillOption | undefined, label: string, weaponSet?: number): HTMLElement {
  const head = el('div', 'skill-panel');
  const bar = el('div', 'sp-bar');
  const title = el('div', 'skill-name', label);
  if (option?.via) title.append(el('small', 'sp-via', `via ${option.via}`));
  bar.append(title);
  if (weaponSet) {
    const set = el('span', 'sp-set', `Weapon set ${weaponSet}`);
    set.title = `Worked out with weapon set ${weaponSet} in hand`;
    bar.append(set);
  }
  if (option?.level) {
    const level = el('span', 'sp-level', 'Level: ');
    level.append(el('b', undefined, String(option.level)));
    bar.append(level);
  }
  head.append(bar);
  const band = el('div', 'sp-band');
  band.append(gemIcon(activeGem(option), 'big'));
  const sockets = el('div', 'sp-sockets');
  for (const g of option?.gems ?? []) if (!g.active) sockets.append(gemIcon(g, 'small'));
  band.append(sockets);
  head.append(band);
  return head;
}

/** A part's headline number: its DPS, or its average hit for a skill that doesn't do DPS. */
function headline(p: SheetPart): SheetRow | undefined {
  return HEADLINE.map((stat) => p.rows.find((r) => r.stat === stat && (r.before || r.after))).find((r) => r);
}

/**
 * One skill, under its skill panel. A skill with parts (Gas Arrow's arrow,
 * gas cloud and explosion) gets a tab per part, as the game's skill panel
 * has them, each tab with its number; the part on show is kept per skill.
 */
function skillCard(s: SheetSkill, options: SkillOption[] | undefined): HTMLElement {
  const card = el('div', 'skill-card');
  card.dataset.skill = s.id;
  const option = options?.find((o) => o.id === s.id);
  card.append(panelHead(option, option?.name ?? s.name, s.weaponSet));
  const used = s.weaponSet ? `weapon set ${s.weaponSet}` : 'your other weapon set';
  const note = s.otherSet ? el('p', 'set-note', `${option?.name ?? s.name} is used with ${used}, so the new weapon (in the other set) doesn't change it.`) : undefined;
  if (s.was || s.fresh) {
    card.append(el('p', 'set-note', s.was ? `Swapped from ${s.was}: the first number is ${s.was}'s.` : "New in your build, so there's nothing before it."));
  }
  const body = el('div', 'skill-part');
  if (s.parts.length > 1) {
    const chosen = option?.parts?.find((p) => p.selected)?.id;
    const current = () => s.parts.find((p) => p.id === partTabs.get(s.id)) ?? s.parts.find((p) => p.id === chosen) ?? s.parts[0]!;
    const strip = el('div', 'part-tabs');
    strip.setAttribute('role', 'tablist');
    const draw = () => {
      const on = current();
      for (const b of strip.querySelectorAll<HTMLButtonElement>('.part-tab')) {
        const sel = b.dataset.part === on.id;
        b.classList.toggle('on', sel);
        b.setAttribute('aria-selected', String(sel));
      }
      body.dataset.part = on.id;
      body.replaceChildren(...partBody(on));
    };
    for (const p of s.parts) {
      const b = el('button', 'part-tab');
      b.type = 'button';
      b.dataset.part = p.id;
      b.setAttribute('role', 'tab');
      b.append(el('span', 'part-name', p.name ?? 'Part'));
      const head = headline(p);
      if (p.error) b.append(el('small', 'part-value down', 'failed'));
      else if (head) {
        const move = changed(head) ? (better(head) ? 'up' : 'down') : 'same';
        b.append(el('small', `part-value ${move}`, sheetValue(head, head.after)));
        b.title = `${p.name ?? 'Part'}: ${head.label} ${sheetValue(head, head.before)} → ${sheetValue(head, head.after)}`;
      }
      b.addEventListener('click', () => {
        partTabs.set(s.id, p.id);
        draw();
      });
      strip.append(b);
    }
    card.append(strip);
    if (note) card.append(note);
    card.append(body);
    draw();
  } else {
    const only = s.parts[0];
    if (only) body.dataset.part = only.id;
    body.append(...(only ? partBody(only) : [el('p', 'muted small', 'Path of Building had no numbers for this skill.')]));
    if (note) card.append(note);
    card.append(body);
  }
  return card;
}

/** A part's numbers: its headline DPS big, before and after, then whatever else changed. */
function partBody(p: SheetPart): HTMLElement[] {
  if (p.error) return [el('p', 'effect-warning', p.error)];
  const out: HTMLElement[] = [];
  const head = headline(p);
  if (head) {
    const d = head.after - head.before;
    const good = better(head);
    const big = el('div', 'skill-dps');
    big.append(el('span', 'skill-dps-label', head.label));
    const nums = el('div', 'skill-dps-values');
    nums.append(el('span', 'before', sheetValue(head, head.before)), el('span', 'to', '→'), el('b', undefined, sheetValue(head, head.after)));
    big.append(nums);
    const change = el('span', `delta big ${changed(head) ? (good ? 'up' : 'down') : 'same'}`, changed(head) ? sheetDelta(head) : 'no change');
    big.append(change);
    // Two bars on one scale: now and with the new item.
    const max = Math.max(head.before, head.after, 1);
    const bars = el('div', 'dps-bars');
    const was = el('span', 'dps-bar was');
    was.style.width = `${(head.before / max) * 100}%`;
    const now = el('span', `dps-bar now ${d >= 0 ? 'up' : 'down'}`);
    now.style.width = `${(head.after / max) * 100}%`;
    bars.append(was, now);
    big.append(bars);
    out.push(big);
  }
  // The rest that changed, less any that only repeat the headline (hit DPS when nothing adds to it).
  const same = (r: SheetRow) => head && sheetValue(r, r.before) === sheetValue(head, head.before) && sheetValue(r, r.after) === sheetValue(head, head.after);
  const rest = p.rows.filter((r) => r !== head && changed(r) && !(HEADLINE.includes(r.stat) && same(r)));
  if (rest.length) out.push(sheetList(rest));
  else if (!head || !changed(head)) out.push(el('p', 'muted small', 'No change to this skill.'));
  return out;
}

function defenceTab(view: EffectSource, pob: PobInfo, handlers: CompareHandlers, estimate: BuildChange[]): HTMLElement {
  const box = el('div', 'tab-defence');
  const sheet = view.sheet?.state === 'done' ? view.sheet.sheet : undefined;
  if (sheet) {
    const moved = sheet.defence.filter(changed);
    const still = sheet.defence.filter((r) => !changed(r));
    if (moved.length) box.append(sheetList(moved, true));
    else box.append(el('p', 'muted', 'No change to life, defences or resistances.'));
    if (still.length) box.append(unchanged(still));
    return box;
  }
  const notice = pobNotice(view.sheet, pob, handlers, 'Exact defences');
  if (notice) box.append(notice);
  const rows = estimate.filter((c) => DEFENCE_KEYS.has(c.key));
  if (rows.length) {
    box.append(el('h3', undefined, 'Estimate'));
    const list = el('div', 'effect-list');
    for (const c of rows) list.append(effectRow(c));
    box.append(list);
  } else if (view.slot && view.effect) box.append(el('p', 'muted', 'No change to life, defences or resistances.'));
  if (view.effect) box.append(el('p', 'cmp-note', "A guess from your build's totals."));
  return box;
}

function otherTab(view: EffectSource, pob: PobInfo, estimate: BuildChange[]): HTMLElement {
  const box = el('div', 'tab-other');
  const sheet = view.sheet?.state === 'done' ? view.sheet.sheet : undefined;
  if (sheet) {
    const moved = sheet.other.filter(changed);
    if (moved.length) box.append(sheetList(moved, true));
  } else {
    const rows = estimate.filter((c) => !DEFENCE_KEYS.has(c.key));
    if (rows.length) {
      const list = el('div', 'effect-list');
      for (const c of rows) list.append(effectRow(c));
      box.append(list);
    }
  }
  const totals = [...(view.diff?.properties ?? []), ...(view.diff?.totals ?? [])].filter((c) => c.after !== c.before);
  if (totals.length) {
    box.append(el('h3', undefined, 'On the item'));
    const chips = el('div', 'delta-chips');
    for (const c of totals) chips.append(deltaChip(c));
    box.append(chips);
  }
  const lines = (view.diff?.lines ?? []).filter((c) => c.after !== c.before);
  if (lines.length) {
    box.append(el('h3', undefined, 'Effects and other lines'));
    const table = el('table', 'line-table');
    const headRow = el('tr');
    headRow.append(el('th', undefined, 'Line'), el('th', 'num', 'Now'), el('th', 'num', 'New'), el('th', 'num', 'Change'));
    table.append(headRow);
    for (const c of lines) {
      const tr = el('tr');
      const d = c.after - c.before;
      const good = c.lowerIsBetter ? d < 0 : d > 0;
      tr.append(el('td', undefined, c.label), el('td', 'num', fmt(c.before)), el('td', 'num', fmt(c.after)), el('td', `num ${good ? 'up' : 'down'}`, signed(d)));
      table.append(tr);
    }
    box.append(table);
  }
  if (!box.childElementCount) box.append(el('p', 'muted', pob.engine.state === 'missing' ? 'Nothing else changes that the app can tell.' : 'Nothing else changes.'));
  return box;
}

/** Rows of PoB's sheet: label, before → after, the change; resistances with a bar to their cap. */
function sheetList(rows: SheetRow[], bars = false): HTMLElement {
  const list = el('div', 'effect-list');
  for (const r of rows) {
    const row = el('div', 'effect-row sheet-row');
    row.dataset.stat = r.stat;
    row.append(el('span', 'effect-label', r.label));
    const values = el('span', 'effect-values');
    values.append(el('span', 'before', sheetValue(r, r.before)), el('span', 'to', '→'), el('b', undefined, sheetValue(r, r.after)));
    row.append(values);
    row.append(el('span', `delta ${changed(r) ? (better(r) ? 'up' : 'down') : 'same'}`, changed(r) ? sheetDelta(r, false) : '±0'));
    const element = /^(Fire|Cold|Lightning|Chaos)Resist$/.exec(r.stat)?.[1];
    if (bars && element) row.append(resBar(element.toLowerCase(), r));
    list.append(row);
  }
  return list;
}

function resBar(element: string, r: SheetRow): HTMLElement {
  const capAt = (v: number, over?: number) => ((over ?? 0) > 0 ? v : Math.max(75, v));
  const cap = Math.max(capAt(r.before, r.overCapBefore), capAt(r.after, r.overCapAfter));
  const scale = (v: number) => `${Math.max(0, Math.min(100, (v / 90) * 100))}%`;
  const bar = el('span', 'res-bar');
  const fill = el('span', `res-fill ${element}`);
  fill.style.width = scale(r.after);
  const was = el('span', 'res-was');
  was.style.left = scale(r.before);
  const capLine = el('span', 'res-cap');
  capLine.style.left = scale(cap);
  bar.append(fill, was, capLine);
  if (r.after < cap && element !== 'chaos') bar.title = `${Math.round(cap - r.after)}% under the cap`;
  return bar;
}

function unchanged(rows: SheetRow[]): HTMLElement {
  const details = el('details', 'every-line');
  details.append(el('summary', undefined, `Unchanged (${rows.length})`));
  const table = el('table', 'line-table');
  for (const r of rows) {
    const tr = el('tr');
    tr.append(el('td', undefined, r.label), el('td', 'num', sheetValue(r, r.after)));
    table.append(tr);
  }
  details.append(table);
  return details;
}

/** A sheet value the way PoB prints it: its format's decimals and unit, thousands separated. */
export function sheetValue(r: SheetRow, v: number, sign = false): string {
  const m = /^(\+)?(?:\.(\d+))?([df])(.*)$/.exec(r.fmt) ?? [];
  const decimals = m[2] ? Number(m[2]) : 0;
  const unit = (m[4] ?? '').replace('%%', '%');
  const value = v * (r.scale || 1) + (r.offset || 0);
  const text = Math.abs(value).toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const plus = sign || m[1] ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : '';
  return `${plus}${text}${unit}`;
}

/** The change, signed, with PoB's percentage when it shows one. */
export function sheetDelta(r: SheetRow, withPercent = true): string {
  const d = { ...r, offset: 0 };
  let text = sheetValue(d, r.after - r.before, true);
  if (withPercent && r.percent && r.before) text += ` (${sheetValue({ ...r, fmt: '.1f%%', scale: 1, offset: 0 }, ((r.after - r.before) / Math.abs(r.before)) * 100, true)})`;
  return text;
}

function emptyCard(slotLabel?: string): HTMLElement {
  const box = el('div', 'item-card empty-card');
  const art = el('div', 'ic-art');
  art.append(glyph('jewel'));
  box.append(art);
  box.append(el('div', 'ic-head', slotLabel ? `${slotLabel} is empty` : 'Nothing there'));
  return box;
}

function deltaChip(c: StatChange): HTMLElement {
  const d = c.after - c.before;
  const good = c.lowerIsBetter ? d < 0 : d > 0;
  const chip = el('span', `delta ${good ? 'up' : 'down'}`);
  chip.title = `${c.label}: ${fmt(c.before)} now, ${fmt(c.after)} with the new item`;
  const unit = /resistance|speed|chance/i.test(c.label) ? '%' : '';
  chip.append(el('b', undefined, signed(d, unit)), ` ${c.label}`);
  return chip;
}

/** One build total: before, after, the change, and a bar against its cap for resistances. */
function effectRow(c: BuildChange): HTMLElement {
  const row = el('div', `effect-row${c.warning ? ' warn' : ''}`);
  const d = c.after - c.before;
  const unit = c.unit ?? '';
  row.append(el('span', 'effect-label', c.label));
  const values = el('span', 'effect-values');
  if (c.key === 'movement_speed') values.append(el('b', undefined, `${signed(d, '%')}`));
  else values.append(el('span', 'before', `${fmt(c.before)}${unit}`), el('span', 'to', '→'), el('b', undefined, `${fmt(c.after)}${unit}`));
  row.append(values);
  row.append(el('span', `delta ${d >= 0 ? 'up' : 'down'}`, signed(d, unit)));
  if (c.unit === '%' && c.key.endsWith('_res')) {
    // A bar to 90%: the cap line at 75 (or the build's own), before and after.
    const bar = el('span', 'res-bar');
    const scale = (v: number) => `${Math.max(0, Math.min(100, (v / 90) * 100))}%`;
    const fill = el('span', `res-fill ${c.key.replace('_res', '')}`);
    fill.style.width = scale(c.after);
    const was = el('span', 'res-was');
    was.style.left = scale(c.before);
    const cap = el('span', 'res-cap');
    cap.style.left = scale(Math.max(75, c.key === 'chaos_res' ? 75 : c.before >= 75 ? c.before : 75));
    bar.append(fill, was, cap);
    row.append(bar);
  }
  if (c.warning) row.append(el('span', 'effect-warning', c.warning));
  return row;
}

/** The short label for a compare in the page's header ("Compare: Topaz Ring → Ring 1"). */
export function compareLabel(item: ItemCard, slot?: string, build?: BuildView): string {
  return `${item.name ?? item.base}${slot ? ` → ${slotName(slot, undefined, build)}` : ''}`;
}
