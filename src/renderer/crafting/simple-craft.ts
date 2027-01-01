/**
 * "Try it" in the simple view: the orbs with what each does in a word or two,
 * the item, and what a click could bring. Pointing at an orb shows on the item
 * itself what would happen; clicking a stat in the list shows the best ways
 * to get it. It works on the same craft as the Craft screen (craft-view.ts).
 */
import {
  affixLimits,
  affixLines,
  familyRows,
  GRADES,
  gradeMods,
  gradeOf,
  hiddenOn,
  middle,
  modText,
  nextOrb,
  omen,
  ORB_ROWS,
  ORBS,
  outlook,
  percent,
  pips,
  statLook,
  VERBS,
  type Affix,
  type CraftAction,
  type CraftItem,
  type CraftMod,
  type CurrencyWays,
  type FamilyRow,
  type ItemPool,
  type OrbTier,
  type Outlook,
  type Side,
} from '../../core/crafting';
import { costPerHit, ranked, WHY_RANGE, type Rank } from './compare-view';
import { craft } from './craft-view';
import { button, el, pressed, type Child } from './dom';
import { hiddenGlyphs } from './glyphs';
import { affixLook, bars, beforeAfter, checkIcon, crossIcon, diceIcon, gauge, itemPicture, lockIcon, pictured, plusIcon, statIcon, swapIcon, undoIcon } from './pictures';
import { affixBody, affixStyle, banner, fixedRows, havePrices, icon, itemFlags, priceOf, priceText, socketRow } from './shared';

// ---------------------------------------------------------------- state

/** The orb pointed at last; until one is, the one that would come next. */
let pointed: string | undefined;
/** The pointer is still on it, so the item shows what it would do. */
let hovering = false;
let strength: OrbTier = 0;
const STRENGTHS = ['Normal', 'Greater', 'Perfect'] as const;
/** The stat whose best ways are on show, in place of the list. */
let wanted: CraftMod | undefined;
let rank: Rank = 'chance';
let allWays = false;
const FEW_WAYS = 5;

/** Another item, or another view: nothing is pointed at. */
export function resetSimpleCraft(): void {
  pointed = wanted = undefined;
  allWays = hovering = false;
}

const orbsPanel = el('aside', 'panel glass s-orbs');
const itemPanel = el('main', 'panel glass s-item');
const listPanel = el('aside', 'panel glass s-list');

const orbNamed = (label: string) => ORBS.find((o) => o.label === label && (o.tier ?? strength) === strength)!;
const isNew = (affix: Affix) => craft.latest?.changes.list.some((c) => c.affix === affix) || craft.latest?.changes.rerolled;

/** The orb the pictures are about: the one pointed at, or the next one when that can't be used now. */
function shownOrb(): CraftAction | undefined {
  const ctx = craft.context();
  const orb = ORBS.find((o) => o.id === pointed);
  if (orb && !orb.check(ctx)) return orb;
  const next = nextOrb(craft.item, strength);
  return next && !next.check(ctx) ? next : undefined;
}

// ---------------------------------------------------------------- the orbs

function point(action: CraftAction): void {
  const same = pointed === action.id;
  if (same && hovering) return;
  hovering = true;
  pointed = action.id;
  drawItem();
  drawAbout();
  if (same) return;
  if (!wanted && !craft.choices) drawList();
}

function leave(): void {
  hovering = false;
  drawItem();
  drawAbout();
}

const RARITY_WORDS = { Normal: 'white', Magic: 'blue', Rare: 'yellow' } as const;

/** Why an orb can't be used, for someone who doesn't know the words yet. */
function plainly(reason: string): string {
  const only = /^Only works on (.+) items/.exec(reason);
  if (only) return `Only for ${only[1]!.replace(/Normal|Magic|Rare/g, (r) => RARITY_WORDS[r as keyof typeof RARITY_WORDS])} items`;
  if (/^No open|already has a prefix and/.test(reason)) return 'No empty spot left';
  if (/^Needs four/.test(reason)) return 'Needs four stats';
  if (/^No modifier it could remove|^Nothing on it/.test(reason)) return 'Nothing to change';
  return reason.replace(/modifier/g, 'stat').replace(/\.$/, '');
}

function orbTile(label: string): HTMLElement {
  const orb = orbNamed(label);
  const reason = orb.check(craft.context());
  const cost = priceOf(orb.id);
  const next = nextOrb(craft.item, strength);
  const b = button(
    `s-orb${reason ? ' unusable' : ''}${!reason && next?.id === orb.id && label !== 'Chaos' ? ' next' : ''}`,
    () => !reason && craft.use(orb.id),
    el('span', 's-orb-art', icon(orb.id), cost !== undefined && el('span', 's-price', priceText(cost))),
    el('span', 's-orb-text', el('span', 's-verb', VERBS[label]![0]), el('span', 's-orb-name', orb.id.replace(/^(Greater|Perfect) /, ''))),
  );
  b.dataset.action = orb.id;
  b.setAttribute('aria-disabled', String(!!reason));
  b.addEventListener('mouseenter', () => point(orb));
  b.addEventListener('mouseleave', leave);
  return b;
}

function drawOrbs(): void {
  const { rarity } = craft.item;
  orbsPanel.replaceChildren(
    el(
      'div',
      's-strength',
      ...STRENGTHS.map((name, tier) => {
        const b = pressed(pictured('s-seg', () => ((strength = tier as OrbTier), (pointed = undefined), craft.render()), bars(tier + 1), name), strength === tier);
        b.title = tier ? `${name} orbs: better stats, dearer` : 'Normal orbs';
        return b;
      }),
    ),
    ...ORB_ROWS.map(([kind, name, labels]) =>
      el('section', `s-orb-row for-${kind}${kind === rarity || kind === 'Any' ? ' now' : ''}`, el('div', 's-row-name', name), el('div', 's-tiles', ...labels.map(orbTile))),
    ),
    el('div', 's-about'),
  );
  drawAbout();
}

/** The orb pointed at, drawn: an item before and after it. */
function drawAbout(): void {
  const about = orbsPanel.querySelector('.s-about');
  const orb = (hovering && ORBS.find((o) => o.id === pointed)) || shownOrb();
  if (!about) return;
  if (!orb) return about.replaceChildren();
  const reason = orb.check(craft.context());
  const [verb, effect] = VERBS[orb.label]!;
  const level = /at least level (\d+)/.exec(orb.info)?.[1];
  about.classList.toggle('cannot', !!reason);
  about.replaceChildren(
    beforeAfter(effect, orb.label === 'Alchemy' ? 4 : 1, craft.item.rarity === 'Magic'),
    el('div', 's-about-text', el('b', '', orb.id), reason ? el('span', 'warn', plainly(reason)) : el('span', '', effect === 'corrupt' ? 'A gamble. No going back' : orb.label === 'Alchemy' ? '4 random stats' : verb), !reason && level && el('span', 's-dim', `No stats under level ${level}`)),
  );
}

// ---------------------------------------------------------------- the item

const chip = (tone: string, picture: Node, chance?: number) => el('span', `s-chip ${tone}`, picture, chance !== undefined && chance < 0.995 && percent(chance));

/** What would happen to a modifier, drawn at the end of its line. */
function fate(affix: Affix, now: Outlook | undefined): { cls: string; mark?: HTMLElement } {
  const chance = now?.touches.get(affix);
  if (!now || chance === undefined) return { cls: '' };
  switch (now.effect) {
    case 'reroll':
      return { cls: ' would-roll', mark: chip('roll', diceIcon()) };
    case 'lock':
      return { cls: ' would-lock', mark: chip('lock', lockIcon(), chance) };
    case 'swap':
      return { cls: ' would-go', mark: chip('go', swapIcon(), chance) };
    default:
      return { cls: ' would-go', mark: chip('go', crossIcon(), chance) };
  }
}

export interface RowParts {
  cls?: string;
  end?: Child;
  onClick?: () => void;
}

/** A modifier on the item: its picture, its text, and how good it is. */
export function affixLine(pool: ItemPool, affix: Affix, { cls = '', end, onClick }: RowParts = {}): HTMLElement {
  const look = affixLook(affix);
  const { tone, tag } = affixStyle(affix);
  const good = pips(pool, affix);
  const texts = affixLines(affix);
  const children = [
    look ? statIcon(look) : el('span', 'stat-icon hidden-stat', hiddenGlyphs(affix.side, '')),
    el('span', 's-text', ...texts.map((l) => el('span', '', affixBody(affix, l.text)))),
    affix.fractured ? el('span', 's-lock', lockIcon()) : tag && !/ would-/.test(cls) && el('span', 'tt-tag', tag),
    end ?? (good !== undefined && gauge(good, `${good} of 5: ${good === 5 ? 'the best there is' : good > 2 ? 'decent' : 'low'}`)),
  ];
  const all = `s-affix side-${affix.side} ${tone}${cls}`;
  return onClick ? button(`${all} clickable`, onClick, ...children) : el('div', all, ...children);
}

export const emptyLine = (side: Side, cls = '', ...more: Child[]) => el('div', `s-affix s-empty side-${side}${cls}`, el('span', 'stat-icon', plusIcon()), ...more);

const SIDE_NAMES: [Side, string][] = [
  ['P', 'Prefixes'],
  ['S', 'Suffixes'],
];

/** The item with its picture and its places, filled and empty. `row` draws a filled one, `slot` an empty one that can be used now. */
export function itemCard(item: CraftItem, row: (affix: Affix) => HTMLElement, slot: (side: Side, index: number) => HTMLElement): HTMLElement {
  const now = affixLimits(item);
  const side = ([s, name]: [Side, string]) => {
    const on = item.affixes.filter((a) => a.side === s);
    const room = Math.max(now[s], on.length);
    return [
      el('div', `s-side side-${s}`, name, el('span', '', `${on.length}/${room}`)),
      ...on.map(row),
      ...Array.from({ length: room - on.length }, (_, i) => slot(s, i)),
    ];
  };
  return el(
    'div',
    `s-card rarity-${item.rarity}`,
    el('div', 's-head', itemPicture(item), banner(item.rarity, item.base, item.name)),
    el('div', 'tooltip s-body', socketRow(item), ...fixedRows(item), ...(item.affixes.length || item.rarity !== 'Normal' ? SIDE_NAMES.flatMap(side) : [el('div', 's-note', 'Nothing on it yet')]), itemFlags(item)),
  );
}

function drawItem(): void {
  const { item, session } = craft;
  const orb = shownOrb();
  const ctx = craft.context();
  const now = hovering && orb && pointed === orb.id ? outlook(orb, ctx) : undefined;
  const reveal = (a: Affix) => a === hiddenOn(item);
  const card = itemCard(
    item,
    (a) => {
      const { cls, mark } = fate(a, now);
      const fresh = isNew(a) ? ' fresh' : '';
      return affixLine(ctx.pool, a, { cls: `${cls}${fresh}`, ...(reveal(a) ? { end: el('span', 's-reveal', 'Reveal'), onClick: () => craft.openWell() } : mark ? { end: mark } : {}) });
    },
    (side, i) => (now?.sides.includes(side) && i < now.adds ? emptyLine(side, ' would-add', el('span', 's-text', 'New stat')) : emptyLine(side, '', el('span', 's-text', 'Empty'))),
  );
  if (now?.effect === 'corrupt') card.classList.add('would-corrupt');
  const tool = (run: () => void, picture: Node, label: string, title: string, enabled: boolean) => {
    const b = pictured('s-tool', run, picture, label);
    b.title = title;
    b.disabled = !enabled;
    return b;
  };
  itemPanel.replaceChildren(
    el('div', 's-scroll', card),
    happened(),
    el(
      'div',
      's-tools',
      tool(() => craft.goTo(session.stepCount - 1), undoIcon(), 'Undo', 'Take back the last orb', session.stepCount > 0),
      tool(() => craft.restart(craft.original), itemPicture(craft.original), 'My item', 'Start again from your item', session.stepCount > 0 || session.start !== craft.original),
      tool(craft.blank, itemPicture({ base: item.base, rarity: 'Normal' }), 'Start fresh', 'The same item in white, with nothing on it', item.rarity !== 'Normal' || session.stepCount > 0),
      spending(),
    ),
  );
}

/** What the last orb did: what went, and what came. */
function happened(): HTMLElement {
  const step = craft.latest;
  const box = el('div', 's-happened');
  if (!step) {
    box.append(el('span', 's-dim', 'A practice copy. Your real item is safe.'));
    return box;
  }
  const { list, rerolled } = step.changes;
  const part = (cls: string, sign: string, affix: Affix) => {
    const look = affixLook(affix);
    const p = el('span', `s-part ${cls}`, el('b', '', sign), look && statIcon(look), el('span', '', look?.name ?? 'Hidden stat'));
    p.title = affixLines(affix).map((l) => l.text).join('\n');
    return p;
  };
  box.append(
    icon(step.label),
    el(
      'span',
      's-parts',
      ...list.filter((c) => c.kind === 'remove').map((c) => part('went', '−', c.affix)),
      ...list.filter((c) => c.kind !== 'remove').map((c) => part(c.kind === 'lock' ? 'locked' : 'came', c.kind === 'lock' ? '' : '+', c.affix)),
      rerolled && el('span', 's-part came', diceIcon(), 'New numbers'),
      !list.length && !rerolled && el('span', 's-part', step.note ?? 'Nothing changed'),
    ),
  );
  return box;
}

function spending(): HTMLElement | null {
  const spent = craft.session.spent();
  if (!spent.length) return null;
  const costs = spent.map((s) => priceOf(s.name));
  const total = spent.reduce((sum, s, i) => sum + s.count * (costs[i] ?? 0), 0);
  const known = costs.every((c) => c !== undefined);
  const all = el('span', 's-spent', el('span', 's-dim', 'Spent'), havePrices() ? `${known ? '' : 'over '}${priceText(total)}` : `×${spent.reduce((sum, s) => sum + s.count, 0)}`);
  all.title = spent.map(({ name, count }) => `${count}× ${name}`).join('\n');
  return all;
}

// ---------------------------------------------------------------- what a click could bring

/** "8%", or "1 in 240" for something rare. */
export const luck = (chance: number) => (chance >= 0.995 ? 'Always' : chance >= 0.01 ? percent(chance) : `1 in ${Math.round(1 / chance).toLocaleString('en-US')}`);

const title = (picture: Child, text: string, ...end: Child[]) => el('div', 's-title', picture, el('span', 's-title-text', text), ...end);

function bar(share: number, tone = ''): HTMLElement {
  const fill = el('i');
  fill.style.width = `${Math.max(1.5, share * 100)}%`;
  return el('span', `s-bar ${tone}`, fill);
}

function drawList(): void {
  const scroller = listPanel.querySelector('.s-rows');
  const [scroll, from] = [scroller?.scrollTop ?? 0, listPanel.dataset.view];
  const { corrupted, mirrored, sanctified } = craft.item;
  const view = craft.choices && hiddenOn(craft.item) ? 'well' : wanted && !corrupted && !mirrored && !sanctified ? 'ways' : 'list';
  listPanel.dataset.view = view;
  listPanel.replaceChildren(el('div', 's-column', ...(view === 'well' ? well() : view === 'ways' ? ways(wanted!) : possible())));
  const rows = listPanel.querySelector('.s-rows');
  if (rows && from === view) rows.scrollTop = scroll;
}

function possible(): Child[] {
  const orb = shownOrb();
  if (!orb) return stuck();
  const ctx = craft.context();
  const now = outlook(orb, ctx);
  const head = (text: string) => title(icon(orb.id), text);
  switch (now.effect) {
    case 'corrupt':
      return [
        head('One of these'),
        el(
          'div',
          's-rows s-fates',
          ...(
            [
              [checkIcon(), 'Nothing changes'],
              [plusIcon(), 'A bonus stat on top'],
              [diceIcon(), 'New numbers'],
              [swapIcon(), 'Up to half its stats swapped'],
            ] as const
          ).map(([picture, text]) => el('div', 's-fate', picture, text)),
          el('div', 's-note', 'After that it can never be changed. The real odds aren’t known.'),
        ),
      ];
    case 'reroll':
      return [head('New numbers'), el('div', 's-rows', ...[...now.touches.keys()].map(range))];
    case 'remove':
    case 'lock':
      return [
        head(now.effect === 'lock' ? 'Locks one of these' : 'Removes one of these'),
        el(
          'div',
          's-rows',
          ...[...now.touches].map(([a, p]) => {
            const look = affixLook(a);
            return el('div', 's-row', look && statIcon(look), el('span', 's-name', look?.name ?? 'Hidden stat'), el('span', 's-luck', luck(p)), bar(p, now.effect === 'lock' ? 'lock' : 'go'));
          }),
        ),
      ];
    default: {
      const rows = (['P', 'S'] as const)
        .flatMap((side) => familyRows(ctx.pool, ctx.item, side, now.chances))
        .filter((r) => r.chance > 0)
        .sort((a, b) => b.chance - a.chance);
      const most = rows[0]?.chance ?? 1;
      return [
        head(now.adds > 1 ? `Adds ${now.adds} of these` : now.effect === 'swap' ? 'Swaps in one of these' : 'Adds one of these'),
        el('div', 's-rows', ...rows.map((r) => possibleRow(r, most))),
        el('div', 's-foot', rows.every((r) => r.guess) && el('div', 'warn', 'Rough guess: nobody knows the real odds here'), 'Click a stat for the best way to get it'),
      ];
    }
  }
}

function possibleRow(row: FamilyRow, most: number): HTMLElement {
  const top = row.tiers.find((t) => !t.tooHigh) ?? row.tiers[0]!;
  const look = statLook(top.mod);
  const b = button('s-row clickable', () => want(top.mod), statIcon(look), el('span', 's-name', look.name), el('span', 's-luck', luck(row.chance)), bar(row.chance / most));
  b.title = `${row.text}\nHow do I get this?`;
  return b;
}

/** Where a modifier's number is between its lowest and highest. */
function range(affix: Affix): HTMLElement {
  const look = affixLook(affix)!;
  const line = affixLines(affix).find((l) => l.range)!;
  const [low, high] = /\((-?[\d.]+)-(-?[\d.]+)\)/.exec(line.range!)!.slice(1).map(Number) as [number, number];
  const value = affix.values.find((_, i) => i === 0) ?? low;
  const at = el('i');
  at.style.left = `${high === low ? 100 : Math.max(0, Math.min(1, (value - low) / (high - low))) * 100}%`;
  return el('div', 's-row s-range', statIcon(look), el('span', 's-name', look.name), el('span', 's-luck', String(value)), el('span', 's-between', el('span', '', String(low)), el('span', 's-track', at), el('span', '', String(high))));
}

/** Nothing can be done with the item as it is. */
function stuck(): Child[] {
  const { item } = craft;
  const why = item.corrupted ? 'It’s corrupted' : item.mirrored ? 'It’s mirrored' : item.sanctified ? 'It’s sanctified' : hiddenOn(item) ? 'It has a hidden stat' : 'Nothing left to add';
  const go = hiddenOn(item) ? pictured('s-big', craft.openWell, hiddenGlyphs('P', ''), 'Reveal it') : pictured('s-big', craft.blank, itemPicture({ base: item.base, rarity: 'Normal' }), 'Try a white one');
  return [title(undefined, why), el('div', 's-stuck', go)];
}

function well(): Child[] {
  const back = button('s-back', craft.closeWell, '‹');
  back.title = 'Back';
  return [
    title(back, 'Keep one'),
    el(
      'div',
      's-rows',
      ...craft.choices!.map((c) => {
        const look = affixLook(c)!;
        const b = button('s-offer', () => craft.pick(c), statIcon(look), el('span', 's-text', ...affixLines(c).map((l) => el('span', '', l.text))), gauge(pips(craft.context().pool, c) ?? 5, 'How good it is'));
        return b;
      }),
      craft.canReroll && pictured('s-tool', craft.reroll, diceIcon(), 'Offer three others'),
    ),
  ];
}

// ---------------------------------------------------------------- the best ways to a stat

function want(mod: CraftMod | undefined): void {
  wanted = mod;
  allWays = false;
  drawList();
}

function familyOf(mod: CraftMod): FamilyRow | undefined {
  const { pool, item } = craft.context();
  return familyRows(pool, item, mod.side as Side, new Map()).find((r) => r.tiers.some((t) => t.mod === mod));
}

function ways(mod: CraftMod): Child[] {
  const look = statLook(mod);
  const back = button('s-back', () => want(undefined), '‹');
  back.title = 'Back';
  back.setAttribute('aria-label', 'Back');
  const family = familyOf(mod);
  const grades = family && gradeMods(family);
  const grade = family && gradeOf(family, mod);
  const result = craft.ways(mod);
  const rows = ranked(result.currencies, rank, true);
  const most = Math.max(...rows.map((r) => middle(r.ways[0]!.chance)));
  const pick = (by: Rank, label: string) => pressed(button('s-seg', () => ((rank = by), drawList()), label), rank === by);
  const text = el('div', 's-want-text', modText(mod));
  return [
    title(back, look.name, statIcon(look)),
    family && family.tiers.length > 1
      ? el('div', 's-grades', ...GRADES.flatMap(([id, name], i) => (grades![id] ? [pressed(pictured('s-seg', () => want(grades![id]), bars(i + 1), name), grade === id)] : [])))
      : null,
    text,
    rows.length > 1 ? el('div', 's-order', pick('chance', 'Luckiest first'), pick('cost', 'Cheapest first')) : null,
    result.without ? el('div', 's-note', 'Already on your item.') : null,
    el(
      'div',
      's-rows',
      ...(allWays ? rows : rows.slice(0, FEW_WAYS)).map((r) => wayCard(r, most)),
      !allWays && rows.length > FEW_WAYS && button('s-more', () => ((allWays = true), drawList()), `${rows.length - FEW_WAYS} more`),
      !rows.length && el('div', 's-note', plainly(result.blocked ?? result.unusable[0]?.reason ?? 'Nothing can add it right now.')),
    ),
    rows.length > 0 && el('div', 's-foot', '% = chance per try. Price = until you get it, on average'),
  ];
}

function wayCard({ id, ways: [way] }: CurrencyWays, most: number): HTMLElement {
  const { chance, omens, mark, loses, spent } = way!;
  const each = costPerHit(way!);
  const effect = mark ? `In place of ${affixLook(mark)?.name ?? 'a stat'}` : loses ? 'Takes a stat off first' : '';
  const helpers = omens.map((o) => {
    const h = el('span', 's-helper', icon(omen(o).id));
    h.title = `${omen(o).id}\n${omen(o).info}`;
    return h;
  });
  const go = button('s-go', () => craft.use(id, omens, mark), 'Try');
  go.title = `Use ${spent.length ? spent.join(' + ') : id} on the copy`;
  const card = el(
    'div',
    's-way',
    el('span', 's-way-art', icon(id), ...helpers),
    el('span', 's-way-text', el('b', '', id), omens.length > 0 && el('span', 's-dim', `with ${omens.map((o) => omen(o).id.replace(/^Omen of (the )?/, '')).join(' + ')}`), effect && el('span', 's-dim', effect)),
    el('span', 's-way-luck', el('b', '', `${chance.low < chance.high ? '~' : ''}${luck(middle(chance))}`), each !== undefined && el('span', 's-dim', each ? `~${priceText(each)}` : 'free')),
    go,
    bar(middle(chance) / most),
  );
  card.dataset.way = id;
  if (chance.low < chance.high) card.querySelector<HTMLElement>('.s-way-luck')!.title = `Between ${percent(chance.low)} and ${percent(chance.high)}. ${WHY_RANGE}`;
  return card;
}

// ---------------------------------------------------------------- the screen

export function drawSimpleCraft(root: HTMLElement): void {
  if (root.firstElementChild !== orbsPanel) root.replaceChildren(orbsPanel, itemPanel, listPanel);
  drawOrbs();
  drawItem();
  drawList();
}
