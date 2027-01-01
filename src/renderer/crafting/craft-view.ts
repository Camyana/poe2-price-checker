/**
 * The Craft screen: trying currencies on a copy of the hovered item. The
 * currencies on the left, the item with what it can roll in the middle, and
 * what was done to it on the right. Click a currency and it's used; point at
 * one and the list shows the chance of every mod it could add. The "+" beside
 * a mod in that list puts it on by hand, and the bars compare every way to get
 * it (compare-view.ts).
 * The rules, the odds and the history are in src/core/crafting; crafting.ts
 * has the frame around this and the other screen.
 */
import {
  ADDS_SOCKET,
  affixLimits,
  affixLines,
  affixTier,
  blankItem,
  boneActions,
  bundledCraftPools,
  cantSet,
  changeAffix,
  compareWays,
  CraftSession,
  ESSENCE_TIERS,
  essenceActions,
  essenceText,
  familyRows,
  forgeActions,
  hiddenOn,
  magicOnly,
  modText,
  nextOrb,
  nextTiers,
  odds,
  OMEN_ROWS,
  omen,
  ORBS,
  percent,
  removeAffix,
  runeActions,
  RUNES,
  setMod,
  socketsOf,
  specialMods,
  targetFrom,
  toggleOmen,
  WELL,
  wellChoices,
  type ActionTab,
  type Affix,
  type AffixFlags,
  type CraftAction,
  type CraftItem,
  type CraftMod,
  type EssenceAction,
  type EssenceTier,
  type FamilyRow,
  type OmenId,
  type OrbTier,
  type Scenario,
  type Side,
  type SpecialKind,
  type Step,
} from '../../core/crafting';
import { comparison } from './compare-view';
import { button, el, pressed, type Child } from './dom';
import { anvil, hiddenGlyphs, pencil, ranking, wellGlyph } from './glyphs';
import { affixEditor, baseEditor } from './hand-view';
import {
  affixRows,
  affixStyle,
  affixText,
  banner,
  fixedRows,
  havePrices,
  icon,
  itemFlags,
  lineRow,
  priceOf,
  priceText,
  socketRow,
  spentChips,
  stepList,
  weightText,
} from './shared';

const byId = (id: string) => document.getElementById(id)!;
const menu = byId('menu');
const rail = byId('rail');
const panel = byId('panel');
const historyPanel = byId('history');
const currencies = byId('currencies');
const info = byId('info');
const itemCard = byId('item');
const rolls = byId('rolls');
const footer = byId('footer');

// ---------------------------------------------------------------- state

const pools = bundledCraftPools();

/** The item as it was hovered; the session may have started from its blank base instead. */
let original: CraftItem | undefined;
let session: CraftSession | undefined;

let tab: ActionTab = 'orbs';
/** Greater or Perfect when the orb last pointed at was one: the list's default chances are for that kind. */
let orbTier: OrbTier = 0;
let essenceTier: EssenceTier = 'Greater';
let omens: ReadonlySet<OmenId> = new Set();
/** The currency last pointed at: the info line and the list's chances are about it. */
let focused: CraftAction | undefined;
/** A mark waiting for the player to click the modifier it goes on. */
let marking: CraftAction | undefined;
/** What the Well of Souls offers, while the player picks. */
let choices: Affix[] | undefined;
let rerolled = false;
type ListId = Side | 'corrupted';
let list: ListId = 'P';
/** The place on the item that the next modifier set by hand goes to: one it has, or a free one on a side. */
let place: Affix | Side | undefined;
/** Rarity and item level are being changed. */
let editingBase = false;
const openFamilies = new Set<string>();
/** The list on show, to start another at its top. */
let shownList: ListId = list;
/** The modifier whose every way is compared, in place of the list; the worst tier that will do. */
let comparing: CraftMod | undefined;
/** Where the list was before that. */
let listScroll = 0;
/** The step just taken: what it added lights up, and the info line tells what it removed. */
let latest: Step | undefined;
const HISTORY_KEY = 'crafting.history';
let historyOpen = localStorage.getItem(HISTORY_KEY) !== 'closed';
/** Asks the frame to size the window to what's on the screen. */
let fit: () => void = () => {};

const item = () => session!.item;
const pool = () => pools.of(item());

/** The currencies of the open tab. */
function tabActions(): CraftAction[] {
  switch (tab) {
    case 'orbs':
      return ORBS;
    case 'essences':
      return essenceActions(pool()).filter((e) => e.essence === essenceTier);
    case 'abyss':
      return boneActions(item().itemClass);
    case 'forge':
      return forgeActions(pool(), item().itemClass);
    case 'runes':
      return runeActions(pool(), item());
  }
}

// ---------------------------------------------------------------- steps

function step(run: () => string | null | void): void {
  if (run()) return render();
  latest = session!.last;
  marking = place = undefined;
  render();
}

function use(action: CraftAction, target?: Affix): void {
  if (action.target && !target) {
    if (action.check(session!.context(omens))) return;
    marking = marking?.id === action.id ? undefined : action;
    return render();
  }
  step(() => session!.use(action, omens, target));
}

/** Another go: at the hovered item, or at its base with nothing on it. */
function restart(from: CraftItem): void {
  session = new CraftSession(pools, from);
  latest = marking = choices = place = undefined;
  render();
}

/** Back or forth to the item as it was after that many steps. */
function goTo(count: number): void {
  session!.goTo(count);
  latest = marking = choices = place = undefined;
  render();
}

function openWell(): void {
  tab = 'abyss';
  marking = place = undefined;
  // Leaving and coming back shows the same three.
  if (!choices) {
    choices = wellChoices(session!.context(omens), Math.random);
    rerolled = false;
  }
  render();
}

/** Draws the Well's offers again, once. */
function reroll(): void {
  choices = wellChoices(session!.context(omens), Math.random);
  rerolled = true;
  render();
}

function pickChoice(choice: Affix): void {
  const spent = rerolled ? [omen('boneReroll').id] : [];
  choices = undefined;
  step(() => session!.reveal(choice, spent));
}

// ---------------------------------------------------------------- setting it by hand

const placed = () => (typeof place === 'object' ? place : undefined);

/** Takes the item as the player set it, and keeps `next` picked. */
function byHand(changed: CraftItem, next?: Affix, note?: string): void {
  session!.edit(changed, note);
  latest = session!.last;
  // What the Well offered may be about a modifier that's gone.
  if (!hidden()) choices = undefined;
  marking = undefined;
  place = next;
  render();
}

function setByHand(mod: CraftMod, flags?: AffixFlags): void {
  const { item: changed, affix } = setMod(item(), mod, flags, placed());
  // A place that had a modifier stays picked, to try another; a free one is filled now.
  byHand(changed, placed() && affix);
}

function pickPlace(next: Affix | Side): void {
  place = place === next ? undefined : next;
  // What goes there is picked from the list.
  if (place) comparing = undefined;
  if (place) list = typeof next === 'string' ? next : next.side;
  render();
}

const hidden = () => hiddenOn(item());

// ---------------------------------------------------------------- currencies

/** Each kind's name on the rail, the currency that stands for it, and its heading. */
const TABS: [ActionTab, string, string, string][] = [
  ['orbs', 'Orbs', 'Chaos Orb', 'Currency'],
  ['essences', 'Essences', 'Greater Essence of the Body', 'Essences'],
  ['abyss', 'Abyss', 'Preserved Jawbone', 'Desecration'],
  ['forge', 'Forgemarks', 'Bloodvial of Komaki', 'Forgemarks & Bloodvials'],
  ['runes', 'Runes', "Serle's Triumph", 'Runes & sockets'],
];
const ORB_TIERS = ['Normal', 'Greater', 'Perfect'] as const;

function choiceRow<T>(options: readonly T[], current: T, label: (option: T) => string, pick: (option: T) => void): HTMLElement {
  return el(
    'div',
    'segments',
    ...options.map((o) =>
      pressed(
        button('segment', () => (pick(o), (focused = undefined), render()), label(o)),
        o === current,
      ),
    ),
  );
}

/** Points the info line and the list at a currency; it stays until another is pointed at. */
function focus(action: CraftAction): void {
  if (focused?.id === action.id) return;
  focused = action;
  if (action.tier !== undefined) orbTier = action.tier;
  renderInfo();
  if (!comparing) renderRolls();
  fit();
}

function actionButton(action: CraftAction, cls: string, ...children: Child[]): HTMLButtonElement {
  const reason = action.check(session!.context(omens));
  const b = button(`${cls}${reason ? ' unusable' : ''}`, () => use(action), ...children);
  b.dataset.action = action.id;
  // Not `disabled`: pointing at it still says why it can't be used.
  b.setAttribute('aria-disabled', String(!!reason));
  if (action.target) pressed(b, marking?.id === action.id);
  b.addEventListener('mouseenter', () => focus(action));
  b.addEventListener('focus', () => focus(action));
  return b;
}

const orbButton = (action: CraftAction) => actionButton(action, 'orb', icon(action.id), el('span', 'orb-label', action.label));

/** The orbs with Greater and Perfect kinds as a table, a row for each kind, then the rest. */
function orbTable(): HTMLElement {
  const rows = ORB_TIERS.map((name, tier) => ({ name, orbs: ORBS.filter((o) => o.tier === tier) }));
  return el(
    'div',
    'orb-table',
    el('span', 'orb-kind'),
    ...rows[0]!.orbs.map((o) => el('span', 'orb-label', o.label)),
    ...rows.flatMap(({ name, orbs }) => [
      el('span', 'orb-kind', name),
      ...orbs.map((o) => {
        const b = actionButton(o, 'orb', icon(o.id));
        b.setAttribute('aria-label', o.id);
        return b;
      }),
    ]),
    el('span', 'orb-kind'),
    ...ORBS.filter((o) => o.tier === undefined).map(orbButton),
  );
}

function essenceRow(essence: EssenceAction): HTMLElement {
  return actionButton(
    essence,
    'essence',
    icon(essence.id),
    el('span', 'essence-text', el('span', 'essence-name', essence.label), el('span', 'essence-mod', essenceText(essence))),
  );
}

function omenRows(): HTMLElement | null {
  const usable = new Set(tabActions().flatMap((a) => a.omens ?? []));
  if (tab === 'abyss') usable.add('boneReroll');
  // Perfect Essences and Alloys are the only ones their omens change.
  const rows = OMEN_ROWS[tab].map(([name, ids]) => [name, ids.filter((id) => usable.has(id))] as const).filter(([, ids]) => ids.length);
  if (!rows.length) return null;
  return el(
    'div',
    'omens',
    el('div', 'omens-title', 'Omens'),
    ...rows.map(([name, ids]) =>
      el(
        'div',
        'omen-group',
        el('span', 'omen-for', name),
        ...ids.map((id) => {
          const o = omen(id);
          const cost = priceOf(o.id);
          const b = pressed(
            button('omen', () => ((omens = toggleOmen(omens, id)), render()), icon(o.id), o.label),
            omens.has(id),
          );
          b.title = `${o.id}${cost === undefined ? '' : ` (${priceText(cost)})`}\n${o.info}\nStays on until you turn it off; every use is counted.`;
          return b;
        }),
      ),
    ),
  );
}

function wellView(): HTMLElement {
  const echoes = omens.has('boneReroll') && !rerolled;
  return el(
    'div',
    'well',
    el('div', 'well-title', 'Well of Souls'),
    el('div', 'well-hint', 'Choose one modifier to keep'),
    ...choices!.map((c) =>
      button(
        'well-choice',
        () => pickChoice(c),
        el('span', 'well-veil', hiddenGlyphs(c.side, '')),
        ...affixLines(c).map((l) => el('span', 'well-line', l.text, l.range ? el('span', 'range', l.range) : null)),
        c.mod?.lord ? el('span', 'tt-tag', c.mod.lord) : null,
      ),
    ),
    !choices!.length && el('div', 'empty', 'Nothing can roll on this item.'),
    echoes &&
      button('link', reroll, 'Reroll (Omen of Abyssal Echoes)'),
  );
}

function tabBody(): HTMLElement {
  const actions = tabActions();
  switch (tab) {
    case 'orbs':
      return orbTable();
    case 'essences':
      return actions.length
        ? el('div', 'essences', ...(actions as EssenceAction[]).map(essenceRow))
        : el('div', 'empty', `No ${essenceTier === 'Special' ? 'alloy or corrupted essence' : `${essenceTier} essence`} works on this item.`);
    case 'abyss':
      if (choices && hidden()) return wellView();
      if (!actions.length) return el('div', 'empty', 'Bones don’t work on this item.');
      return el('div', 'orbs few', ...actions.map(orbButton), hidden() && button('panel-button', openWell, wellGlyph(), 'Reveal at the Well of Souls'));
    case 'forge':
      if (!actions.length) return el('div', 'empty', 'Forgemarks don’t work on this item.');
      return el(
        'div',
        'orbs few',
        ...actions.map((a) => (a.free ? actionButton(a, 'panel-button', anvil(), 'Reforge at the bench') : orbButton(a))),
      );
    case 'runes':
      return runesView(actions);
  }
}

/** The item's sockets and what can go in them. */
function runesView(actions: CraftAction[]): HTMLElement {
  const [orb, ...runes] = actions;
  if (!orb) return el('div', 'empty', 'This kind of item has no sockets for runes.');
  const sockets = socketsOf(item());
  return el(
    'div',
    'runes',
    el('div', 'socket-line', socketRow(item()) ?? el('span', 'empty-note', 'No sockets yet'), actionButton(orb, 'chip-button add-socket', icon(ADDS_SOCKET), sockets ? 'Add another' : 'Add a socket')),
    el('div', 'essences', ...runes.map((r) => actionButton(r, 'essence', icon(r.id), el('span', 'essence-text', el('span', 'essence-name', r.id), el('span', 'essence-mod', runeEffect(r)))))),
    el('div', 'pane-note', 'Only the runes that change what can roll.'),
  );
}

function runeEffect(rune: CraftAction): string {
  const mods = pool().runes.get(rune.id);
  return mods ? `Can roll ${mods.length} ${rune.label} modifiers` : rune.label === '+1 suffix' ? 'Room for a fourth suffix' : 'Room for a second crafted modifier';
}

function openTab(id: ActionTab): void {
  if (tab !== id) currencies.scrollTop = 0;
  tab = id;
  focused = marking = undefined;
  render();
}

function renderCurrencies(): void {
  const scroll = currencies.querySelector('.essences')?.scrollTop ?? 0;
  const tierPicker =
    tab === 'essences' ? choiceRow(ESSENCE_TIERS, essenceTier, (t) => (t === 'Special' ? 'Alloys' : t), (t) => (essenceTier = t)) : null;
  menu.dataset.tab = tab;
  rail.replaceChildren(
    ...TABS.map(([id, name, art]) => {
      const b = button('rail-tab', () => openTab(id), icon(art), el('span', 'rail-name', name));
      b.setAttribute('aria-current', String(id === tab));
      return b;
    }),
  );
  currencies.replaceChildren(
    el(
      'div',
      'pane',
      ...[el('div', 'pane-title', TABS.find(([id]) => id === tab)![3]), tierPicker, tabBody(), omenRows()].filter((n) => n !== null),
    ),
  );
  const essences = currencies.querySelector('.essences');
  if (essences) essences.scrollTop = scroll;
}

// ---------------------------------------------------------------- the line about a currency

function renderInfo(): void {
  const action = marking ?? focused;
  if (!action) {
    info.replaceChildren(
      changeLine() ?? el('div', 'info-text', 'Click a currency to use it on the copy. Point at one for its odds.'),
    );
    return;
  }
  const reason = action.check(session!.context(omens));
  const cost = priceOf(action.id);
  info.replaceChildren(
    el(
      'div',
      'info-head',
      icon(action.id),
      el('span', 'info-name', action.id),
      cost !== undefined && el('span', 'info-price', priceText(cost)),
    ),
    marking
      ? el('div', 'info-text marking', `Click the ${/Bloodvial/.test(action.id) ? 'suffix' : 'modifier'} on the item to replace.`)
      : el('div', `info-text${reason ? ' warn' : ''}`, reason ?? action.info),
    ...[changeLine()].filter((n) => n !== null),
  );
}

/** What the last step took off, which the item itself can't show. */
function changeLine(): HTMLElement | null {
  if (!latest) return null;
  const removed = latest.changes.list.filter((c) => c.kind === 'remove').map((c) => affixText(c.affix));
  const parts = [latest.note, removed.length ? `Removed: ${removed.join(', ')}` : ''].filter(Boolean);
  return parts.length ? el('div', 'info-change', parts.join(' ')) : null;
}

// ---------------------------------------------------------------- the item

function affixRow(affix: Affix): HTMLElement {
  const { tone } = affixStyle(affix);
  const toReveal = affix.pending?.kind === 'desecrated';
  const rows = affixRows(pool(), affix, toReveal && el('span', 'reveal-hint', 'Reveal'));
  const fresh = latest?.changes.list.some((c) => c.affix === affix) || latest?.changes.rerolled ? ' fresh' : '';
  const canMark = marking?.target?.(affix);
  const cls = `affix side-${affix.side} ${tone}${fresh}`;
  if (marking && !canMark) return el('div', `${cls} dimmed`, ...rows);
  const click = canMark ? () => use(marking!, affix) : toReveal ? openWell : () => pickPlace(affix);
  const b = button(`${cls} clickable${canMark ? ' markable' : ''}`, click, ...rows);
  b.title = canMark ? `Put the ${marking!.id} here` : toReveal ? 'Reveal it at the Well of Souls' : 'Change it by hand';
  if (canMark) return b;
  const remove = button('remove', () => byHand(removeAffix(item(), affix)), '✕');
  remove.title = 'Take it off by hand';
  remove.setAttribute('aria-label', `Take off ${affixText(affix)}`);
  if (place !== affix) return el('div', 'affix-row', b, remove);
  b.setAttribute('aria-pressed', 'true');
  return el('div', 'affix-row picked', b, remove, editorFor(affix, b));
}

/** The controls under the picked modifier. */
function editorFor(affix: Affix, row: HTMLElement): HTMLElement {
  const tier = affixTier(pool(), affix);
  const { better, worse } = nextTiers(pool(), affix);
  const toTier = (mod: CraftMod | undefined) => (mod && !cantSet(item(), mod, {}, affix) ? () => setByHand(mod) : undefined);
  const change = (to: Parameters<typeof changeAffix>[2], note?: string) => {
    const { item: changed, affix: next } = changeAffix(item(), affix, to);
    byHand(changed, next, note);
  };
  return affixEditor(affix, {
    ...(tier ? { tier: `T${tier}` } : {}),
    better: toTier(better),
    worse: toTier(worse),
    preview: (values) => {
      const texts = row.querySelectorAll('.tt-text');
      affixLines({ ...affix, values }).forEach((l, i) => (texts[i]!.textContent = l.text));
    },
    change: (values) => change({ values }),
    ...(affix.pending
      ? {}
      : { fracture: () => change({ fractured: !affix.fractured }, affix.fractured ? `No longer fractured: ${affixText(affix)}` : undefined) }),
  });
}

/** Every place a modifier can go, empty ones too, so the panel keeps its size while crafting. */
function sideRows(side: Side): HTMLElement[] {
  const now = affixLimits(item())[side];
  const most = Math.max(now, affixLimits(item(), magicOnly(item()) ? 'Magic' : 'Rare')[side]);
  const taken = item().affixes.filter((a) => a.side === side);
  const name = side === 'P' ? 'prefix' : 'suffix';
  const rows = taken.map(affixRow);
  for (let i = taken.length; i < most; i++) {
    const row = lineRow(side, '', i < now ? `Open ${name}` : '·');
    const cls = `affix side-${side} slot${i < now ? ' open' : ''}`;
    if (marking) {
      rows.push(el('div', cls, row));
      continue;
    }
    const b = pressed(button(`${cls} clickable`, () => pickPlace(side), row), place === side && i === taken.length);
    b.title = `Pick a ${name} from the list to put here`;
    rows.push(b);
  }
  return rows;
}

/** The item level; click it to change that or the rarity. */
function levelLine(): HTMLElement {
  const it = item();
  const toggle = () => ((editingBase = !editingBase), renderItem());
  if (editingBase) {
    return baseEditor(it, {
      rarity: (rarity) => byHand({ ...item(), rarity }, placed()),
      level: (itemLevel) => byHand({ ...item(), itemLevel }, placed(), `Item level ${itemLevel}`),
      done: toggle,
    });
  }
  const b = button('item-level', toggle, `Item level ${it.itemLevel}`, pencil());
  b.title = 'Change the item level or the rarity';
  return b;
}

function renderItem(): void {
  const it = item();
  itemCard.replaceChildren(
    banner(it.rarity, it.base, it.name),
    el(
      'div',
      'tooltip',
      levelLine(),
      socketRow(it),
      ...fixedRows(it),
      ...sideRows('P'),
      el('div', 'tt-sep'),
      ...sideRows('S'),
      itemFlags(it),
    ),
  );
}

// ---------------------------------------------------------------- what can roll

/** The currency the chances are for: the one pointed at if it adds random mods, else the orb that would come next. */
function rollingAction(): CraftAction | undefined {
  const ctx = session!.context(omens);
  // An essence says what it adds; the rest of the list is about chance.
  if (focused?.scenarios && focused.tab !== 'essences' && !focused.check(ctx) && focused.scenarios(ctx).some((s) => s.add || s.draws || hiddenOn(s.item))) return focused;
  const next = nextOrb(item(), orbTier);
  return next && !next.check(ctx) ? next : undefined;
}

const LISTS: [ListId, string][] = [
  ['P', 'Prefixes'],
  ['S', 'Suffixes'],
  ['corrupted', 'Corruption'],
];

/** The kinds of modifier no orb adds: heading, where they come from, and their colour. */
const SPECIALS: Record<SpecialKind, [string, string, string]> = {
  desecrated: ['Desecrated', 'only from the Well of Souls', 'tone-desecrated'],
  essence: ['Essences', 'only from these essences and alloys', 'tone-crafted'],
  rune: ['Runes', 'only with this rune in a socket', 'tone-runic'],
  bloodforged: ['Bloodforged', 'only from Bloodvials', 'tone-bloodforged'],
};

/** Puts a modifier on by hand. A tick when it's on the item already. */
function setButton(mod: CraftMod, flags?: AffixFlags): HTMLElement {
  if (item().affixes.some((a) => a.mod === mod)) return el('span', 'set on', '✓');
  const reason = cantSet(item(), mod, flags, placed());
  const b = button('set', () => !reason && setByHand(mod, flags), '+');
  b.setAttribute('aria-disabled', String(!!reason));
  b.setAttribute('aria-label', `Set by hand: ${modText(mod)}`);
  b.title = reason ?? 'Put it on by hand';
  return b;
}

/** Compares every way to get a modifier. */
function compareButton(mod: CraftMod): HTMLElement {
  const b = button('odds', () => compare(mod), ranking());
  b.title = 'Best odds: compare every way to get it';
  b.setAttribute('aria-label', `Best odds: ${modText(mod)}`);
  return b;
}

function compare(mod: CraftMod | undefined): void {
  if (mod && !comparing) listScroll = rolls.querySelector('.roll-list')?.scrollTop ?? 0;
  comparing = mod;
  place = undefined;
  render();
}

function familyView(row: FamilyRow, rolling: boolean): HTMLElement {
  const expanded = openFamilies.has(row.key);
  const picked = row.tiers.find((t) => item().affixes.some((a) => a.mod === t.mod));
  const reachable = row.weight > 0;
  const chance = !rolling ? '' : row.taken && !row.chance ? 'on item' : row.chance ? percent(row.chance) : '–';
  const head = button(
    `family${expanded ? ' expanded' : ''}${row.chance || (!rolling && !row.taken && reachable) ? '' : ' off'}`,
    () => {
      if (!openFamilies.delete(row.key)) openFamilies.add(row.key);
      renderRolls();
      fit();
    },
    el('span', 'caret', '▸'),
    el('span', 'family-text', row.text, runeTag(row.tiers[0]!.mod)),
    reachable ? weightText(row.weight, row.guess) : el('span', 'weight', `ilvl ${row.tiers[row.tiers.length - 1]!.mod.level}`),
    el('span', 'chance', chance),
  );
  head.setAttribute('aria-expanded', String(expanded));
  const best = picked ?? row.tiers.find((t) => !t.tooHigh) ?? row.tiers[row.tiers.length - 1]!;
  const line = el('div', 'family-row', head, compareButton((row.tiers.find((t) => !t.tooHigh) ?? best).mod), setButton(best.mod));
  if (!expanded) return line;
  return el(
    'div',
    'family-open',
    line,
    ...row.tiers.map((t) =>
      el(
        'div',
        `tier${t.tooHigh || (rolling && !t.chance) ? ' off' : ''}`,
        el('span', 'tier-name', `T${t.tier}`),
        el('span', 'family-text', t.text, el('span', 'tier-level', `ilvl ${t.mod.level}`)),
        weightText(t.weight, t.guess),
        el('span', 'chance', rolling && t.chance ? percent(t.chance) : ''),
        compareButton(t.mod),
        setButton(t.mod),
      ),
    ),
  );
}

const runeTag = (mod: CraftMod) => (mod.rune ? el('span', 'tt-tag rune-tag', RUNES.find((r) => r.id === mod.rune)!.label) : null);

function specialRow(mod: CraftMod, tone: string, from?: string, flags?: AffixFlags, chance?: number): HTMLElement {
  const tooHigh = mod.level > item().itemLevel;
  return el(
    'div',
    `special ${tone}${tooHigh ? ' off' : ''}`,
    el('span', 'family-text', modText(mod), tooHigh && el('span', 'tier-level', `ilvl ${mod.level}`)),
    from && el('span', 'tt-tag', from),
    !!chance && el('span', 'chance', percent(chance)),
    mod.side !== '-' && compareButton(mod),
    mod.side !== '-' && setButton(mod, flags),
  );
}

const specials = (side: Side) => specialMods(pool(), side);

/** What orbs don't add to a side, under the stats they do. */
function specialRows(side: Side, chances: ReadonlyMap<CraftMod, number>): HTMLElement[] {
  return specials(side).flatMap(({ kind, mods }) => {
    const [title, note, tone] = SPECIALS[kind];
    const head = el('div', `special-head ${tone}`, title, el('span', 'special-note', note));
    head.dataset.kind = kind;
    return [head, ...mods.map((m) => specialRow(m.mod, tone, m.from, m.flags, chances.get(m.mod)))];
  });
}

/** Under the tabs: ways to the special kinds further down, and what the "+" buttons will do. */
function listBar(side: Side, scrollTo: (kind: SpecialKind) => void): HTMLElement {
  const picked = placed();
  const name = side === 'P' ? 'prefix' : 'suffix';
  return el(
    'div',
    'list-bar',
    ...specials(side).map(({ kind, mods }) => {
      const [title, note, tone] = SPECIALS[kind];
      const b = button(`jump ${tone}`, () => scrollTo(kind), title, el('span', 'jump-count', String(mods.length)));
      b.title = `${title}: ${note}`;
      return b;
    }),
    picked?.side === side
      ? el('span', 'list-hint picking', `+ replaces the picked ${name}`)
      : place === side
        ? el('span', 'list-hint picking', `+ fills the open ${name}`)
        : el('span', 'list-hint', ranking(), ' best odds · + by hand'),
  );
}

/** Classes like jewels and swords have no published weights at all. */
const allGuesses = () => pool().mods.every((m) => m.guess);

const weightNote = () =>
  allGuesses()
    ? 'Nobody has published weights for these, so the odds are rough.'
    : 'Weights are the community’s estimates. ~ is a guess.';

/** What a chance in the list is the chance of. */
function chanceLabel(action: CraftAction, scenarios: Scenario[]): string {
  if (scenarios.some((s) => hiddenOn(s.item))) return `offered by ${action.id}`;
  const count = Math.max(...scenarios.map((s) => s.add?.count ?? 1));
  return `chance with ${action.id}${count > 2 ? ` (any of ${count})` : count > 1 ? ' (either one)' : ''}`;
}

function renderComparison(mod: CraftMod): void {
  const scroll = rolls.querySelector('.ways')?.scrollTop ?? 0;
  const [now, of] = [item(), pool()];
  rolls.replaceChildren(
    ...comparison({
      pool: of,
      mod,
      tier: affixTier(of, { side: 'P', mod, values: [] }),
      result: compareWays(pools, now, targetFrom(of, mod)),
      note: weightNote(),
      pick: compare,
      close: () => compare(undefined),
      redraw: () => (renderRolls(), fit()),
    }),
  );
  rolls.querySelector('.ways')!.scrollTop = scroll;
}

function renderRolls(): void {
  if (comparing) return renderComparison(comparing);
  const from = rolls.querySelector('.roll-list:not(.ways)');
  const scroll = shownList === list ? (from?.scrollTop ?? listScroll) : 0;
  shownList = list;
  const action = rollingAction();
  const ctx = session!.context(omens);
  const scenarios = action?.scenarios!(ctx) ?? [];
  const chances = odds(pool(), scenarios);
  const side = list === 'corrupted' ? undefined : list;
  const body = side
    ? [...familyRows(pool(), item(), side, chances).map((r) => familyView(r, !!action)), ...specialRows(side, chances)]
    : pool().corrupted.map((m) => specialRow(m, 'tone-corrupted'));
  const rows = el('div', 'roll-list', ...(body.length ? body : [el('div', 'empty', 'Nothing here for this item.')]));
  const jump = (kind: SpecialKind) => {
    const head = rows.querySelector<HTMLElement>(`[data-kind="${kind}"]`)!;
    rows.scrollTo({ top: head.offsetTop - rows.offsetTop, behavior: 'smooth' });
  };
  rolls.replaceChildren(
    el(
      'div',
      'roll-head',
      ...LISTS.map(([id, name]) => {
        const b = button('craft-tab small', () => ((list = id), (place = undefined), render()), name);
        b.setAttribute('aria-selected', String(id === list));
        return b;
      }),
      side && el('span', 'roll-for', action ? `Weight · ${chanceLabel(action, scenarios)}` : 'Weight'),
    ),
    side ? listBar(side, jump) : el('div', 'list-bar', el('span', 'list-hint', 'Enchantments a Vaal Orb can add')),
    rows,
    el(
      'div',
      'roll-note',
      weightNote(),
    ),
  );
  rows.scrollTop = scroll;
}

// ---------------------------------------------------------------- the history

function toggleHistory(): void {
  historyOpen = !historyOpen;
  localStorage.setItem(HISTORY_KEY, historyOpen ? 'open' : 'closed');
  renderHistory();
  fit();
}

function renderHistory(): void {
  const { steps, stepCount, start } = session!;
  historyPanel.classList.toggle('closed', !historyOpen);
  const toggle = button(
    'history-toggle',
    toggleHistory,
    el('span', 'history-arrow', historyOpen ? '›' : '‹'),
    el('span', 'history-name', 'History'),
    steps.length > 0 && el('span', 'history-count', String(stepCount)),
  );
  toggle.setAttribute('aria-expanded', String(historyOpen));
  toggle.title = historyOpen ? 'Hide the history' : 'Show what was done to the item';
  if (!historyOpen) return historyPanel.replaceChildren(toggle);
  const rows = stepList(session!, start === original ? 'Your item' : 'Blank base', goTo);
  historyPanel.replaceChildren(toggle, rows, el('div', 'history-hint', steps.length ? 'Click a step to go back to it.' : 'Every currency you use is listed here.'));
  rows.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- footer

function renderFooter(): void {
  const spent = session!.spent();
  const costs = spent.map((s) => priceOf(s.name));
  const total = spent.reduce((sum, s, i) => sum + s.count * (costs[i] ?? 0), 0);
  const unknown = costs.some((c) => c === undefined);
  footer.replaceChildren(
    spent.length
      ? spentChips(spent.map(({ name, count }, i) => ({ name, count: String(count), cost: costs[i] && costs[i] * count })))
      : el('span', 'hint', 'Nothing used yet.'),
    havePrices() && spent.length > 0 ? el('span', 'total', `${unknown ? 'at least ' : ''}${priceText(total)}`) : '',
  );
}

/** The buttons in the title bar while this screen is open. */
export function craftTools(): HTMLElement[] {
  if (!session) return [];
  const tool = (label: string, title: string, enabled: boolean, run: () => void) => {
    const b = button('tool', run, label);
    b.title = title;
    b.disabled = !enabled;
    return b;
  };
  return [
    tool('Undo', 'Take back the last step', session.stepCount > 0, () => goTo(session!.stepCount - 1)),
    tool('Redo', 'Take the step you undid again', session.stepCount < session.steps.length, () => goTo(session!.stepCount + 1)),
    tool('My item', 'Start over from the item you hovered', session.stepCount > 0 || session.start !== original, () => restart(original!)),
    tool('Blank', 'Start from the same base with nothing on it', item().rarity !== 'Normal' || session.stepCount > 0, () => restart(blankItem(original!))),
  ];
}

// ---------------------------------------------------------------- the screen

let onRender: () => void = () => {};

/** Draws the same craft in the simple view (simple-craft.ts), in place of this file's own panels. */
let simple: (() => void) | undefined;

/** Hands the screen to the simple view, or takes it back. The craft goes on; omens don't, as the simple view doesn't show them. */
export function showSimple(draw: (() => void) | undefined): void {
  if (!!simple !== !!draw) {
    omens = new Set();
    focused = marking = place = comparing = undefined;
    editingBase = false;
  }
  simple = draw;
}

/** The craft, for the simple view: what it shows, and what it can do. */
export const craft = {
  get session(): CraftSession {
    return session!;
  },
  /** The item as it was hovered. */
  get original(): CraftItem {
    return original!;
  },
  get item(): CraftItem {
    return item();
  },
  get latest(): Step | undefined {
    return latest;
  },
  /** What the Well of Souls offers, while it's open. */
  get choices(): readonly Affix[] | undefined {
    return choices;
  },
  /** Whether the Well's offers can still be drawn again. */
  get canReroll(): boolean {
    return omens.has('boneReroll') && !rerolled;
  },
  context: (with_: ReadonlySet<OmenId> = new Set()) => session!.context(with_),
  ways: (mod: CraftMod) => compareWays(pools, item(), targetFrom(pool(), mod)),
  /** Uses a currency with these omens; a Forgemark or Bloodvial is reforged right after. */
  use(id: string, with_: readonly OmenId[] = [], mark?: Affix): void {
    if (id === WELL) return openWell();
    const all = [...ORBS, ...essenceActions(pool()), ...boneActions(item().itemClass), ...forgeActions(pool(), item().itemClass)];
    const action = all.find((a) => a.id === id);
    if (!action) return;
    omens = new Set(with_);
    choices = undefined;
    const reason = session!.use(action, omens, mark);
    const bench = mark && !reason && all.find((a) => a.free);
    if (bench) session!.use(bench, omens);
    // Only the omen for the Well is used later.
    omens = new Set(with_.filter((o) => o === 'boneReroll'));
    if (!reason) latest = session!.last;
    render();
  },
  openWell,
  closeWell(): void {
    choices = undefined;
    render();
  },
  pick(choice: Affix): void {
    pickChoice(choice);
    omens = new Set();
  },
  reroll,
  goTo,
  restart,
  blank: () => restart(blankItem(original!)),
  render: () => render(),
};

/** What the frame does whenever this screen was drawn, and to size the window. */
export function connectCraft(on: { render(): void; fit(): void }): void {
  onRender = on.render;
  fit = on.fit;
}

function render(): void {
  if (simple) {
    simple();
    onRender();
    return fit();
  }
  // Which currencies there are depends on the item, so find the focused one again.
  focused = focused && tabActions().find((a) => a.id === focused!.id);
  panel.classList.toggle('editing', typeof place === 'object');
  renderCurrencies();
  renderInfo();
  renderItem();
  renderRolls();
  renderFooter();
  renderHistory();
  onRender();
  fit();
}

export { render as renderCraft };

/** Starts on another item, as it was hovered. */
export function craftOn(next: CraftItem): void {
  original = next;
  session = new CraftSession(pools, next);
  latest = marking = choices = focused = place = comparing = undefined;
  editingBase = false;
}

/** The item as it is on this screen. */
export const craftedItem = (): CraftItem | undefined => session?.item;

/** A column's height with its flexible part at `wanted` instead of the height it was given. */
const naturalHeight = (column: HTMLElement, flexible: HTMLElement, wanted: number) =>
  column.scrollHeight + 2 - flexible.offsetHeight + wanted;

/** How tall the screen wants to be: as the item or the currencies need. The history scrolls. */
export function craftHeight(): number {
  const rollList = rolls.querySelector<HTMLElement>('.roll-list');
  const pane = currencies.querySelector<HTMLElement>('.pane');
  if (!rollList || !pane) return panel.offsetHeight;
  return Math.max(naturalHeight(panel, rollList, parseFloat(getComputedStyle(rollList).flexBasis)), naturalHeight(menu, currencies, pane.offsetHeight));
}
