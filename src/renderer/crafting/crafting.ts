/**
 * The crafting simulator (Ctrl+T over an item): the currencies on the left,
 * the item with what it can roll in the middle, and what was done to it on
 * the right. Click a currency and it's used on a copy of the hovered item;
 * point at one and the list shows the chance of every mod it could add. The
 * "+" beside a mod in that list puts it on by hand.
 * src/main/craft-overlay.ts sends the item's text and the prices over
 * `window.crafting`; the rules, the odds and the history are in
 * src/core/crafting.
 */
import {
  affixLimits,
  affixLines,
  affixTier,
  blankItem,
  boneActions,
  bundledCraftPools,
  BY_HAND,
  cantSet,
  changeAffix,
  CraftSession,
  currencyArt,
  ESSENCE_TIERS,
  essenceActions,
  familyRows,
  forgeActions,
  importItem,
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
  setMod,
  shownLines,
  specialMods,
  toggleOmen,
  wellChoices,
  type ActionTab,
  type Affix,
  type AffixFlags,
  type Change,
  type CraftAction,
  type CraftItem,
  type CraftMod,
  type EssenceAction,
  type EssenceTier,
  type FamilyRow,
  type OmenId,
  type OrbTier,
  type ShownLine,
  type Side,
  type SpecialKind,
  type Step,
} from '../../core/crafting';
import { OVERLAY_SCALE } from '../../core/appearance';
import { formatAmount } from '../../core/pricing/exchange-lookup';
import type { CraftingBridge, CraftingItemState, CraftingPrices } from '../../shared/crafting-ipc';
import { button, el, pressed, type Child } from './dom';
import { anvil, hiddenGlyphs, pencil, wellGlyph } from './glyphs';
import { affixEditor, baseEditor } from './hand-view';

declare global {
  interface Window {
    crafting: CraftingBridge;
  }
}

const api = window.crafting;
const byId = (id: string) => document.getElementById(id)!;
const sim = byId('sim');
const menu = byId('menu');
const rail = byId('rail');
const panel = byId('panel');
const messageLine = byId('message');
const historyPanel = byId('history');
const tools = byId('tools');
const currencies = byId('currencies');
const info = byId('info');
const itemCard = byId('item');
const rolls = byId('rolls');
const footer = byId('footer');

// ---------------------------------------------------------------- state

const pools = bundledCraftPools();

let hotkey = '';
let loadedText: string | undefined;
/** The item as it was hovered; the session may have started from its blank base instead. */
let original: CraftItem | undefined;
let session: CraftSession | undefined;
let message = '';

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
/** The step just taken: what it added lights up, and the info line tells what it removed. */
let latest: Step | undefined;
const HISTORY_KEY = 'crafting.history';
let historyOpen = localStorage.getItem(HISTORY_KEY) !== 'closed';
let prices: CraftingPrices | undefined;

const item = () => session!.item;
const pool = () => pools.pool(item().pool);

/** The currencies of the open tab. */
function tabActions(which: ActionTab = tab): CraftAction[] {
  switch (which) {
    case 'orbs':
      return ORBS;
    case 'essences':
      return essenceActions(pool()).filter((e) => e.essence === essenceTier);
    case 'abyss':
      return boneActions(item().itemClass);
    case 'forge':
      return forgeActions(pool(), item().itemClass);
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
  if (place) list = typeof next === 'string' ? next : next.side;
  render();
}

const hidden = () => item().affixes.some((a) => a.pending?.kind === 'desecrated');

// ---------------------------------------------------------------- prices

function priceText(exalted: number): string {
  const divine = prices?.divine;
  return divine && exalted >= divine ? `${formatAmount(exalted / divine)} div` : `${formatAmount(exalted)} ex`;
}

const priceOf = (name: string) => prices?.items[name]?.exalted;

/** The address each currency's art was last shown from, so drawing it again doesn't blink. */
const shownArt = new Map<string, string>();

/** A currency's art. Its initials only when none of the places that have it answers. */
function icon(name: string): HTMLElement {
  if (name === 'Well of Souls') return el('span', 'icon', wellGlyph());
  if (name === 'Reforging Bench') return el('span', 'icon', anvil());
  if (name === BY_HAND) return el('span', 'icon', pencil());
  const frame = el('span', 'icon');
  const known = shownArt.get(name);
  const places = [...new Set([known, currencyArt(name), prices?.items[name]?.icon])].filter((src) => src !== undefined);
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

// ---------------------------------------------------------------- currencies

/** Each kind's name on the rail, the currency that stands for it, and its heading. */
const TABS: [ActionTab, string, string, string][] = [
  ['orbs', 'Orbs', 'Chaos Orb', 'Currency'],
  ['essences', 'Essences', 'Greater Essence of the Body', 'Essences'],
  ['abyss', 'Abyss', 'Preserved Jawbone', 'Desecration'],
  ['forge', 'Forgemarks', 'Bloodvial of Komaki', 'Forgemarks & Bloodvials'],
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
  renderRolls();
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
    el('span', 'essence-text', el('span', 'essence-name', essence.label), el('span', 'essence-mod', modText(essence.mod))),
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
      button(
        'link',
        () => {
          choices = wellChoices(session!.context(omens), Math.random);
          rerolled = true;
          render();
        },
        'Reroll the choices (Omen of Abyssal Echoes)',
      ),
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
  }
}

function renderCurrencies(): void {
  const scroll = currencies.querySelector('.essences')?.scrollTop ?? 0;
  const tierPicker =
    tab === 'essences' ? choiceRow(ESSENCE_TIERS, essenceTier, (t) => (t === 'Special' ? 'Alloys' : t), (t) => (essenceTier = t)) : null;
  menu.dataset.tab = tab;
  rail.replaceChildren(
    ...TABS.map(([id, name, art]) => {
      const b = button('rail-tab', () => ((tab = id), (focused = marking = undefined), render()), icon(art), el('span', 'rail-name', name));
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
      changeLine() ?? el('div', 'info-text', 'Click a currency to use it on this copy of your item. Point at one to see what it does and the chance of every modifier. To set the item up by hand, press + beside a modifier in the list, or click a modifier on the item to change it.'),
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

const affixText = (affix: Affix) => affixLines(affix).map((l) => l.text).join(' / ');

/** What the last step took off, which the item itself can't show. */
function changeLine(): HTMLElement | null {
  if (!latest) return null;
  const removed = latest.changes.list.filter((c) => c.kind === 'remove').map((c) => affixText(c.affix));
  const parts = [latest.note, removed.length ? `Removed: ${removed.join(', ')}` : ''].filter(Boolean);
  return parts.length ? el('div', 'info-change', parts.join(' ')) : null;
}

// ---------------------------------------------------------------- the item

/** The look and the tag of a modifier that isn't an ordinary one, as the game sets them apart. */
function affixStyle(affix: Affix): { tone: string; tag?: string } {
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
const affixBody = (affix: Affix, text = affixText(affix)): Node =>
  affix.pending?.kind === 'desecrated' ? hiddenGlyphs(affix.side, text) : document.createTextNode(text);

function lineRow(gutter: string, cls: string, text: string | Node, range?: string, ...end: Child[]): HTMLElement {
  return el(
    'div',
    `tt-line ${cls}`,
    el('span', 'tt-gutter', gutter),
    el('span', 'tt-text', text),
    el('span', 'line-end', range ? el('span', 'range', range) : null, ...end),
  );
}

function affixRow(affix: Affix): HTMLElement {
  const { tone, tag } = affixStyle(affix);
  const { pending } = affix;
  const toReveal = pending?.kind === 'desecrated';
  const rows = affixLines(affix).map((line, i) =>
    i
      ? lineRow('', '', line.text, line.range)
      : lineRow(
          `${affix.side}${affixTier(pool(), affix) ?? ''}`,
          '',
          affixBody(affix, line.text),
          line.range,
          pending?.lord && el('span', 'tt-tag', pending.lord),
          tag && el('span', 'tt-tag', tag),
          toReveal && el('span', 'reveal-hint', 'Reveal'),
        ),
  );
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
  const banner = el(
    'div',
    `banner rarity-${it.rarity}`,
    el('span', 'banner-cap left'),
    el('div', 'banner-text', it.name && it.rarity === 'Rare' ? el('div', 'item-name', it.name) : null, el('div', 'item-base', it.base)),
    el('span', 'banner-cap right'),
  );
  const flags = [it.corrupted && 'Corrupted', it.sanctified && 'Sanctified', it.mirrored && 'Mirrored'].filter(Boolean) as string[];
  const fixed = (lines: CraftItem['implicits'], cls: string) =>
    lines.flatMap((s) => shownLines([s.line], s.values)).map((l) => lineRow('', cls, l.text, l.range));
  itemCard.replaceChildren(
    banner,
    el(
      'div',
      'tooltip',
      levelLine(),
      ...fixed(it.enchants, 'tone-enchant'),
      ...fixed(it.implicits, 'tone-implicit'),
      (it.enchants.length > 0 || it.implicits.length > 0) && el('div', 'tt-sep'),
      ...sideRows('P'),
      el('div', 'tt-sep'),
      ...sideRows('S'),
      flags.length > 0 && el('div', 'item-flags tone-corrupted', flags.join(' · ')),
    ),
  );
}

// ---------------------------------------------------------------- what can roll

/** The currency the chances are for: the one pointed at if it adds random mods, else the orb that would come next. */
function rollingAction(): CraftAction | undefined {
  const ctx = session!.context(omens);
  if (focused?.scenarios && !focused.check(ctx) && focused.scenarios(ctx).some((s) => s.add)) return focused;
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

function weightText(weight: number, guess: boolean): HTMLElement {
  const cell = el('span', `weight${guess ? ' guess' : ''}`, `${guess ? '~' : ''}${weight.toLocaleString('en-US')}`);
  if (guess) cell.title = 'Nobody has published this weight, so it’s a stand-in taken from similar modifiers.';
  return cell;
}

function familyView(row: FamilyRow, rolling: boolean): HTMLElement {
  const expanded = openFamilies.has(row.key);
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
    el('span', 'family-text', row.text),
    reachable ? weightText(row.weight, row.guess) : el('span', 'weight', `ilvl ${row.tiers[row.tiers.length - 1]!.mod.level}`),
    el('span', 'chance', chance),
  );
  head.setAttribute('aria-expanded', String(expanded));
  const on = row.tiers.find((t) => item().affixes.some((a) => a.mod === t.mod));
  const best = on ?? row.tiers.find((t) => !t.tooHigh) ?? row.tiers[row.tiers.length - 1]!;
  const line = el('div', 'family-row', head, setButton(best.mod));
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
        setButton(t.mod),
      ),
    ),
  );
}

function specialRow(mod: CraftMod, tone: string, from?: string, flags?: AffixFlags): HTMLElement {
  const tooHigh = mod.level > item().itemLevel;
  return el(
    'div',
    `special ${tone}${tooHigh ? ' off' : ''}`,
    el('span', 'family-text', modText(mod), tooHigh && el('span', 'tier-level', `ilvl ${mod.level}`)),
    from && el('span', 'tt-tag', from),
    mod.side !== '-' && setButton(mod, flags),
  );
}

/** What orbs don't add to a side, under the stats they do. */
function specialRows(side: Side): HTMLElement[] {
  return specialMods(pool(), side).flatMap(({ kind, mods }) => {
    const [title, note, tone] = SPECIALS[kind];
    const head = el('div', `special-head ${tone}`, title, el('span', 'special-note', note));
    head.dataset.kind = kind;
    return [head, ...mods.map((m) => specialRow(m.mod, tone, m.from, m.flags))];
  });
}

/** Under the tabs: ways to the special kinds further down, and what the "+" buttons will do. */
function listBar(side: Side, scrollTo: (kind: SpecialKind) => void): HTMLElement {
  const picked = placed();
  const name = side === 'P' ? 'prefix' : 'suffix';
  return el(
    'div',
    'list-bar',
    ...specialMods(pool(), side).map(({ kind, mods }) => {
      const [title, note, tone] = SPECIALS[kind];
      const b = button(`jump ${tone}`, () => scrollTo(kind), title, el('span', 'jump-count', String(mods.length)));
      b.title = `${title}: ${note}`;
      return b;
    }),
    picked?.side === side
      ? el('span', 'list-hint picking', `+ replaces the picked ${name}`)
      : place === side
        ? el('span', 'list-hint picking', `+ fills the open ${name}`)
        : el('span', 'list-hint', '+ sets it by hand'),
  );
}

/** Classes like jewels and swords have no published weights at all. */
const allGuesses = () => pool().mods.every((m) => m.guess);

function renderRolls(): void {
  const scroll = shownList === list ? (rolls.querySelector('.roll-list')?.scrollTop ?? 0) : 0;
  shownList = list;
  const action = rollingAction();
  const ctx = session!.context(omens);
  const chances = action ? odds(pool(), action.scenarios!(ctx)) : new Map<CraftMod, number>();
  const several = action?.scenarios!(ctx).some((s) => (s.add?.count ?? 0) > 1);
  const side = list === 'corrupted' ? undefined : list;
  const body = side
    ? [...familyRows(pool(), item(), side, chances).map((r) => familyView(r, !!action)), ...specialRows(side)]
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
      side && el('span', 'roll-for', action ? `Weight · chance with ${action.id}${several ? ' (first one)' : ''}` : 'Weight'),
    ),
    side ? listBar(side, jump) : el('div', 'list-bar', el('span', 'list-hint', 'Enchantments a Vaal Orb can add')),
    rows,
    el(
      'div',
      'roll-note',
      allGuesses()
        ? 'Nobody has published weights for this kind of item. These are stand-ins from other gear, so treat the chances as rough.'
        : 'Weights are the community’s estimates; the game keeps the real ones to itself. ~ marks a stand-in.',
    ),
  );
  rows.scrollTop = scroll;
}

// ---------------------------------------------------------------- the history

const CHANGE_SIGN: Record<Change['kind'], string> = { add: '●', remove: '✕', reveal: '●', lock: '◆' };

/** One currency's place in the history; clicking it brings the item back to how it was after it. */
function stepRow(index: number, name: string, art: Node | null, cost: string, ...lines: Child[]): HTMLElement {
  const now = session!.stepCount;
  const b = button(
    `step${index > now ? ' undone' : ''}`,
    () => goTo(index),
    art,
    el('span', 'step-body', el('span', 'step-head', el('span', 'step-name', name), cost && el('span', 'step-cost', cost)), ...lines),
  );
  b.setAttribute('aria-current', String(index === now));
  b.title = index === now ? 'The item as it is now' : index > now ? 'Go forward to here again' : 'Go back to here';
  return b;
}

function stepView(step: Step, i: number): HTMLElement {
  const [, ...used] = step.spent;
  const costs = step.spent.map(priceOf);
  const cost = costs.length && costs.every((c) => c !== undefined) ? priceText(costs.reduce((sum, c) => sum + c, 0)) : '';
  const { list: changes, rerolled, rarity } = step.changes;
  return stepRow(
    i + 1,
    step.label,
    icon(step.label),
    cost,
    ...used.map((name) => el('span', 'step-omen', icon(name), name)),
    rarity && el('span', `step-change rarity-${rarity}`, `Now ${rarity}`),
    ...changes.map((c) =>
      el(
        'span',
        `step-change is-${c.kind} ${affixStyle(c.affix).tone}`,
        el('span', 'step-sign', CHANGE_SIGN[c.kind]),
        el('span', 'step-text', c.kind === 'lock' && 'Fractured: ', affixBody(c.affix)),
      ),
    ),
    rerolled && el('span', 'step-change', step.label === BY_HAND ? 'Values changed' : 'New values rolled'),
    step.note && el('span', 'step-change', step.note),
  );
}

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
  const rows = el(
    'div',
    'steps',
    stepRow(0, start === original ? 'Your item' : 'Blank base', null, '', el('span', 'step-change', `${start.rarity} ${start.base}`)),
    ...steps.map(stepView),
  );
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
      ? el(
          'div',
          'spent',
          ...spent.map((s) => {
            const chip = el('span', 'spent-item', icon(s.name), el('span', 'spent-count', `×${s.count}`));
            const cost = priceOf(s.name);
            chip.title = cost === undefined ? s.name : `${s.name}: ${priceText(cost * s.count)}`;
            return chip;
          }),
        )
      : el('span', 'hint', 'Nothing used yet.'),
    prices && spent.length > 0 ? el('span', 'total', `${unknown ? 'at least ' : ''}${priceText(total)}`) : '',
  );
}

function renderTools(): void {
  const it = session && item();
  const tool = (label: string, title: string, enabled: boolean, run: () => void) => {
    const b = button('tool', run, label);
    b.title = title;
    b.disabled = !enabled;
    return b;
  };
  tools.replaceChildren(
    ...(it
      ? [
          tool('Undo', 'Take back the last step', session!.stepCount > 0, () => goTo(session!.stepCount - 1)),
          tool('Redo', 'Take the step you undid again', session!.stepCount < session!.steps.length, () => goTo(session!.stepCount + 1)),
          tool('My item', 'Start over from the item you hovered', session!.stepCount > 0 || session!.start !== original, () => restart(original!)),
          tool('Blank', 'Start from the same base with nothing on it', it.rarity !== 'Normal' || session!.stepCount > 0, () => restart(blankItem(original!))),
        ]
      : []),
  );
}

// ---------------------------------------------------------------- shell

function render(): void {
  renderTools();
  sim.classList.toggle('no-item', !session);
  panel.classList.toggle('editing', typeof place === 'object');
  messageLine.textContent = session ? '' : message;
  if (!session) {
    for (const part of [currencies, info, itemCard, rolls, footer, historyPanel]) part.replaceChildren();
    return fit();
  }
  // Which currencies there are depends on the item, so find the focused one again.
  focused = focused && tabActions().find((a) => a.id === focused!.id);
  renderCurrencies();
  renderInfo();
  renderItem();
  renderRolls();
  renderFooter();
  renderHistory();
  fit();
}

/** A column's height with its flexible part at `wanted` instead of the height it was given. */
const naturalHeight = (column: HTMLElement, flexible: HTMLElement, wanted: number) =>
  column.scrollHeight + 2 - flexible.offsetHeight + wanted;

/** Asks main to size the window to the content: as tall as the item or the currencies need. The history scrolls. */
function fit(): void {
  requestAnimationFrame(() => {
    const columns = [...sim.children].filter((c): c is HTMLElement => (c as HTMLElement).offsetWidth > 0);
    const gap = parseFloat(getComputedStyle(sim).columnGap) || 0;
    const width = columns.reduce((sum, c) => sum + c.offsetWidth, gap * (columns.length - 1));
    const rollList = rolls.querySelector<HTMLElement>('.roll-list');
    const pane = currencies.querySelector<HTMLElement>('.pane');
    const height =
      rollList && pane
        ? Math.max(
            naturalHeight(panel, rollList, parseFloat(getComputedStyle(rollList).flexBasis)),
            naturalHeight(menu, currencies, pane.offsetHeight),
          )
        : panel.offsetHeight;
    api.resize({ width, height });
  });
}

byId('close').addEventListener('click', () => api.close());

// ---------------------------------------------------------------- the size slider

const sizeSlider = byId('size') as HTMLInputElement;
const sizeValue = byId('size-value');
sizeSlider.min = String(OVERLAY_SCALE.min);
sizeSlider.max = String(OVERLAY_SCALE.max);
sizeSlider.step = String(OVERLAY_SCALE.step);

function showScale(scale: number): void {
  sizeSlider.value = String(scale);
  sizeValue.textContent = `${Math.round(scale * 100)}%`;
}

// The size follows once the slider is let go: resizing under the pointer would move the slider away from it.
sizeSlider.addEventListener('input', () => showScale(sizeSlider.valueAsNumber));
sizeSlider.addEventListener('change', () => api.setScale(sizeSlider.valueAsNumber));
sizeValue.addEventListener('click', () => {
  showScale(OVERLAY_SCALE.default);
  api.setScale(OVERLAY_SCALE.default);
});

// ---------------------------------------------------------------- loading an item

function load(state: CraftingItemState): void {
  hotkey = state.hotkey;
  showScale(state.scale);
  if (!state.text) {
    if (!session) message = `Hover an item in game and press ${hotkey} to craft on a copy of it.`;
    return render();
  }
  // The same item again: carry on where the player left off.
  if (state.text === loadedText && session) return render();
  loadedText = state.text;
  latest = marking = choices = focused = place = undefined;
  editingBase = false;
  try {
    original = importItem(pools, state.text);
    session = new CraftSession(pools, original);
  } catch (err) {
    original = session = undefined;
    message = err instanceof Error ? err.message : String(err);
  }
  render();
}

api.onItem(load);
api.onPrices((next) => {
  prices = next;
  if (session) render();
});
