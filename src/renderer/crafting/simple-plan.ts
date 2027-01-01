/**
 * "Plan it" in the simple view: pick the stats you want from pictures, see
 * what the item costs to make, then be told one orb at a time what to use.
 * It works on the same plan as the Find a path screen (plan-view.ts), which
 * has the rest: every tier, runes, essence-only stats, the base's price.
 */
import {
  BASE,
  familyRows,
  goodPicks,
  gradeMods,
  gradeOf,
  GRADES,
  isBlueBase,
  leastOf,
  omen,
  percent,
  statLook,
  STAT_GROUPS,
  usualGrade,
  verbOf,
  type Affix,
  type CraftMod,
  type FamilyRow,
  type Side,
  type StatLook,
} from '../../core/crafting';
import { button, el, pressed, type Child } from './dom';
import type { Follow } from './follow-view';
import { hiddenGlyphs } from './glyphs';
import { affixLook, bars, checkIcon, crossIcon, itemPicture, keys, pictured, plusIcon, searchIcon, statIcon } from './pictures';
import type { Found, Page, PathScreen } from './plan-view';
import { affixText, icon, knownPrices, priceText } from './shared';
import { affixLine, emptyLine, itemCard } from './simple-craft';

export interface SimplePlanHost {
  hotkey: string;
  /** Brings up the full screen. */
  advanced(): void;
}

const goal = el('aside', 'panel glass s-goal');
const page = el('main', 'panel glass s-plan');

const STEPS: [Page, string][] = [
  ['stats', 'Pick stats'],
  ['path', 'See the cost'],
  ['follow', 'Craft it'],
];
const SIDE_NAMES: [Side, string][] = [
  ['P', 'Prefixes'],
  ['S', 'Suffixes'],
];

/** "+30% to Fire Resistance" is wanted: "Fire Resistance", at least "30%". */
interface StatRow {
  row: FamilyRow;
  look: StatLook;
  side: Side;
}

function statRows(screen: PathScreen): StatRow[] {
  const { base } = screen.plan!;
  return (['P', 'S'] as const).flatMap((side) =>
    familyRows(screen.everything, base, side, new Map()).map((row) => ({ row, side, look: statLook((row.tiers.find((t) => !t.tooHigh) ?? row.tiers[0]!).mod) })),
  );
}

const go = (screen: PathScreen, to: Page) => {
  screen.page = to;
  screen.render();
};

// ---------------------------------------------------------------- the item you want

function drawGoal(screen: PathScreen, rows: StatRow[]): void {
  const plan = screen.plan!;
  const { base, wanted, blue, found } = plan;
  /** Following it, this is only a list to tick off. */
  const has = screen.page === 'follow' && found ? hits(found.follow) : undefined;
  const side = ([s, name]: [Side, string]) => {
    const mine = wanted.filter((m) => m.side === s);
    const room = Math.max(screen.usual[s], mine.length);
    if (has && !mine.length) return [];
    return [
      el('div', `s-side side-${s}`, name, el('span', '', `${mine.length}/${room}`)),
      ...mine.map((m) => (has ? tickLine(m, has.has(wanted.indexOf(m))) : wantLine(screen, rows, m))),
      ...Array.from({ length: has ? 0 : room - mine.length }, () => button(`s-affix s-empty side-${s} clickable`, () => go(screen, 'stats'), el('span', 'stat-icon', plusIcon()), el('span', 's-text', 'Anything'))),
    ];
  };
  const needed = screen.runes();
  const start = (label: string, isBlue: boolean) => {
    const b = pressed(pictured(`s-seg s-start-${isBlue ? 'blue' : 'white'}`, () => screen.startFrom(isBlue), itemPicture({ base: base.base, rarity: isBlue ? 'Magic' : 'Normal' }), label), !!blue === isBlue);
    b.title = isBlue ? 'It already has a stat or two' : 'With nothing on it';
    return b;
  };
  const scroll = goal.querySelector('.s-scroll')?.scrollTop ?? 0;
  goal.replaceChildren(
    el(
      'div',
      's-scroll',
      el('div', 's-goal-head', itemPicture({ base: base.base, rarity: 'Rare' }), el('div', '', el('div', 's-goal-name', base.base), el('div', 's-dim', `Item level ${base.itemLevel}`))),
      ...SIDE_NAMES.flatMap(side),
      needed.length > 0 && el('div', 's-needs', ...needed.map((r) => el('span', '', icon(r), r))),
      !has && (blue || (screen.item && isBlueBase(screen.item))) && el('div', 's-start', el('span', 's-dim', 'Start from'), start('White', false), start('Blue', true)),
    ),
    mainButton(screen),
  );
  goal.querySelector('.s-scroll')!.scrollTop = scroll;
}

/** The wanted stats an item being followed has already, by their place in the list. */
const hits = ({ item, model }: Follow) => new Set(item.affixes.filter((a) => !a.pending).map((a) => model.kinds[model.kindOfMod(a.mod, a.side)]!.hit));

const wantText = (look: StatLook, mod: CraftMod) => el('span', 's-text', el('span', '', look.name), el('b', '', leastOf(mod)));

function tickLine(mod: CraftMod, has: boolean): HTMLElement {
  const look = statLook(mod);
  return el('div', `s-affix s-want side-${mod.side}${has ? ' has' : ''}`, statIcon(look), wantText(look, mod), el('span', `s-check${has ? '' : ' not-yet'}`, has && checkIcon()));
}

function wantLine(screen: PathScreen, rows: StatRow[], mod: CraftMod): HTMLElement {
  const look = statLook(mod);
  const row = rows.find((r) => r.row.tiers.some((t) => t.mod === mod))?.row;
  const grades = row && gradeMods(row);
  const grade = row && gradeOf(row, mod);
  const count = grades ? GRADES.filter(([id]) => grades[id]).length : 0;
  const remove = button('s-remove', () => screen.replace(mod, undefined), crossIcon());
  remove.title = 'Leave it out';
  remove.setAttribute('aria-label', `Leave out ${look.name}`);
  return el(
    'div',
    `s-affix s-want side-${mod.side}`,
    statIcon(look),
    wantText(look, mod),
    count > 1 &&
      el(
        'span',
        's-grade',
        ...GRADES.flatMap(([id, name], i) => {
          const to = grades![id];
          if (!to) return [];
          const b = pressed(button('', () => id !== grade && screen.replace(mod, to), bars(i + 1)), id === grade);
          b.title = `${name}: ${leastOf(to)}`;
          b.setAttribute('aria-label', `${name} ${look.name}`);
          return [b];
        }),
      ),
    remove,
  );
}

function mainButton(screen: PathScreen): HTMLElement {
  const { wanted, blue, found } = screen.plan!;
  if (screen.progress) return pictured('s-big stop', () => (screen.stop(screen.plan!), go(screen, 'stats')), crossIcon(), 'Stop');
  const why = !wanted.length ? 'Pick a stat first' : blue && !blue.on.length ? 'Pick a stat the blue one has' : !Object.keys(knownPrices()).length ? 'Waiting for prices' : '';
  if (found && !why) {
    const again = pictured('s-tool', () => screen.search(), searchIcon(), 'Check again');
    again.title = 'At the market’s prices now';
    // The page beside it has the cost in large.
    if (screen.page === 'path') return el('div', 's-found', again);
    return el('div', 's-found', el('div', '', el('span', 's-dim', 'Costs about'), el('b', '', priceText(found.route.cost))), again);
  }
  const b = pictured(`s-big find${why ? ' unusable' : ''}`, () => !why && screen.search(), searchIcon(), why || 'Find the cheapest way');
  b.setAttribute('aria-disabled', String(!!why));
  return b;
}

// ---------------------------------------------------------------- 1: pick stats

function statTile(screen: PathScreen, { row, look, side }: StatRow): HTMLElement {
  const picked = row.tiers.find((t) => screen.wants(t.mod));
  const mod = picked?.mod ?? usualGrade(row)!;
  const reason = picked ? null : screen.cantWant(mod);
  const full = reason?.startsWith('An item has room');
  const b = pressed(
    button(`s-stat side-${side}${reason ? ' unusable' : ''}`, () => !reason && screen.toggle(mod), statIcon(look), el('span', 's-name', look.name), picked && el('span', 's-check', checkIcon())),
    !!picked,
  );
  b.setAttribute('aria-disabled', String(!!reason));
  b.title = [row.text, full ? `All ${side === 'P' ? 'prefixes' : 'suffixes'} are taken` : reason].filter(Boolean).join('\n');
  return b;
}

const lower = (kind: string) => (/^(Boots|Gloves)$/.test(kind) ? kind.toLowerCase() : `a ${kind.toLowerCase()}`);

function statsPage(screen: PathScreen, rows: StatRow[], host: SimplePlanHost): HTMLElement {
  const { base, wanted } = screen.plan!;
  const can = rows.filter((r) => r.row.weight && !r.row.tiers[0]!.mod.rune);
  const picks = goodPicks(base.itemClass, can, (r) => r.look);
  const group = (cls: string, name: string, list: StatRow[]) => list.length > 0 && el('section', `s-group ${cls}`, el('div', 's-group-name', name), el('div', 's-stats', ...list.map((r) => statTile(screen, r))));
  const mine = screen.item && screen.onItem().length > 0;
  const more = button('link', () => host.advanced(), 'Runes, essences and every tier are in Advanced');
  const scroll = el(
    'div',
    's-scroll',
    group('picks', `Good on ${/a [aeiou]/.test(lower(base.itemClass)) ? lower(base.itemClass).replace('a ', 'an ') : lower(base.itemClass)}`, picks),
    ...STAT_GROUPS.map(([id, name]) => group(`for-${id}`, name, can.filter((r) => r.look.group === id && !picks.includes(r)))),
    more,
  );
  return el(
    'div',
    's-page',
    (mine || wanted.length > 0) &&
      el('div', 's-quick', mine && pictured('s-tool', () => screen.takeItem(), itemPicture(screen.item!), 'Copy my item’s stats'), wanted.length > 0 && pictured('s-tool', () => screen.want([]), crossIcon(), 'Clear')),
    scroll,
  );
}

// ---------------------------------------------------------------- 2: the cost

function soFar({ progress }: PathScreen): HTMLElement {
  const cost = progress?.cost;
  return el('div', 's-so-far', el('div', 's-hero', cost === undefined ? 'Looking…' : priceText(cost)), el('div', 's-dim', cost === undefined ? 'Trying every orb' : 'Trying to beat it'));
}

/** The search got further: only its figures change, so that Stop stays under the pointer. */
export const planProgress = (screen: PathScreen) => page.querySelector('.s-so-far')?.replaceWith(soFar(screen));

function costPage(screen: PathScreen): HTMLElement {
  const { found, note } = screen.plan!;
  if (screen.progress) return el('div', 's-page s-middle', el('div', 's-searching', searchIcon()), soFar(screen), el('div', 'plan-bar'));
  if (!found) return el('div', 's-page s-middle', el('div', 's-sorry', crossIcon()), el('div', 's-note', note || 'Pick the stats you want first'), pictured('s-tool', () => go(screen, 'stats'), plusIcon(), 'Pick stats'));
  if (!document.hidden) found.seen = true;
  const { low, half, most } = screen.spreadOf(found);
  const stop = (cls: string, name: string, cost: number, title: string) => {
    const s = el('div', `s-stop ${cls}`, el('span', 's-dim', name), el('b', '', priceText(cost, found.route.cost)));
    s.title = title;
    return s;
  };
  const { all, guessed } = screen.standIns();
  const { route } = found;
  return el(
    'div',
    's-page',
    el(
      'div',
      's-scroll',
      el(
        'div',
        's-cost',
        el('div', 's-hero', el('span', 's-dim', 'About'), priceText(route.cost)),
        el('div', 's-luckline', stop('low', 'Lucky', low, '1 in 10 cost less than this'), stop('half', 'Usual', half, 'Half cost less than this'), stop('most', 'Unlucky', most, '1 in 10 cost more than this')),
      ),
      (all || guessed.length > 0) && el('div', 's-rough', 'A rough guess: nobody knows how rare ', all ? 'these stats are' : guessed.map((m) => statLook(m).name).join(', ') + (guessed.length > 1 ? ' are' : ' is')),
      el('div', 's-group-name', 'What you’ll do'),
      el('div', 's-film', ...found.steps.map(({ move }) => film(move ? icon(move.id) : el('span', 'icon', crossIcon()), move ? verbOf(move.id, found.model.poolOf(found.model.base)) : 'Bad luck? Start over', move ? [move.id, ...move.omens.map((o) => omen(o).id)] : [], move?.omens.map((o) => icon(omen(o).id)) ?? []))),
      el('div', 's-group-name', 'What to buy, on average'),
      el(
        'div',
        's-shop',
        ...screen.bill(found).map(({ name, uses, cost }) => {
          const art = name === BASE ? itemPicture(found.model.base) : icon(name);
          const item = el('div', 's-buy', art, el('b', '', uses < 0.75 ? 'Maybe' : `×${Math.round(uses).toLocaleString('en-US')}`), el('span', 's-name', name === BASE ? found.model.base.base : name));
          item.title = cost ? `${name === BASE ? found.model.base.base : name}: ${priceText(cost)}` : name;
          return item;
        }),
      ),
    ),
    pictured('s-big', () => go(screen, 'follow'), checkIcon(), 'Start crafting'),
  );
}

function film(art: Node, verb: string, names: string[], omens: Node[]): HTMLElement {
  const f = el('div', 's-frame', el('span', 's-frame-art', art, ...omens.map((o) => el('span', 's-helper', o))), el('span', 's-name', verb));
  if (names.length) f.title = names.join('\nwith ');
  return f;
}

// ---------------------------------------------------------------- 3: craft it

function followPage(screen: PathScreen, host: SimplePlanHost): HTMLElement {
  const { follow } = screen.plan!.found!;
  const { item, model } = follow;
  const pool = model.poolOf(item);
  const done = hits(follow);
  const card = itemCard(
    { ...item },
    (a) => {
      const good = !a.pending && model.kinds[model.kindOfMod(a.mod, a.side)]!.hit >= 0;
      return affixLine(pool, a, good ? { cls: ' good', end: el('span', 's-check', checkIcon()) } : {});
    },
    (side) => emptyLine(side, '', el('span', 's-text', 'Empty')),
  );
  const spent = follow.before + follow.spent();
  return el(
    'div',
    's-page s-follow',
    el(
      'div',
      's-follow-item',
      el('div', 's-scroll', card),
      el(
        'div',
        's-tally',
        follow.own ? 'Your item' : `Practice ${follow.bases > 1 ? `#${follow.bases.toLocaleString('en-US')}` : 'item'}`,
        el('span', 's-check-count', checkIcon(), `${[...done].filter((h) => h >= 0).length}/${model.targets.length}`),
        spent > 0 && el('b', '', priceText(spent)),
      ),
    ),
    el('div', 's-now', ...now(screen, follow, host)),
  );
}

function now(screen: PathScreen, follow: Follow, { hotkey }: SimplePlanHost): Child[] {
  const { item, model, player, choices } = follow;
  const fresh = (label = 'New item', cls = 's-big') => pictured(cls, follow.act(() => follow.newBase()), itemPicture(follow.model.base), label);
  const skip = () => {
    const b = button('link', follow.act(() => follow.runUntilFinished()), 'Skip to a finished one');
    b.title = 'Crafts one after another until one has every stat';
    return b;
  };
  const told = !follow.finished() && follow.told && el('div', 's-dim', follow.told);
  const say = (cls: string, art: Node, title: string, text: string, ...more: Child[]): Child[] => [el('div', `s-say ${cls}`, el('span', 's-say-art', art), el('div', 's-say-title', title), text && el('div', 's-dim', text), told, ...more)];
  if (follow.finished()) return say('won', checkIcon(), 'Done!', `It has every stat you want${follow.bases > 1 ? `. It took ${follow.bases.toLocaleString('en-US')} items` : ''}`, fresh('Make another'));
  if (item.corrupted || item.mirrored || item.sanctified) return say('stop', crossIcon(), 'This one can’t change', 'Take another one', fresh());
  if (choices) {
    const best = choices.length ? player.choose(item, choices) : undefined;
    return [
      el('div', 's-say-title', 'Keep one'),
      ...choices.map((c) => offer(c, c === best, follow.act(() => follow.pick(c)))),
    ];
  }
  if (item.affixes.some((a) => a.pending?.kind === 'desecrated')) {
    return say('', hiddenGlyphs('P', ''), 'Reveal it', 'Take it to the Well of Souls', takeFirst(follow), pictured('s-tool', follow.act(() => follow.openWell()), hiddenGlyphs('P', ''), 'Practise it here'), real(hotkey));
  }
  if (item.affixes.some((a) => a.pending)) return say('', icon('Reforging Bench'), 'Reforge it', 'At the Reforging Bench', real(hotkey));
  const at = player.at(item);
  if (!at) return say('stop', crossIcon(), 'Not part of this plan', 'Start with a new one', fresh());
  if (!at.move) return say('stop', crossIcon(), 'Let this one go', 'A new one is cheaper than fixing it', fresh(), !follow.own && skip());
  const { move } = at;
  const socket = player.needsSocket(item, move) && !move.spent.includes("Artificer's Orb");
  const marked = player.marked(item, move);
  return [
    el(
      'div',
      's-say',
      el('span', 's-say-art', icon(move.id)),
      el('div', 's-say-title', socket ? 'Add a socket, then use it' : verbOf(move.id, model.poolOf(item))),
      el('div', 's-say-name', move.id),
      move.omens.length > 0 && el('div', 's-with', el('span', 's-dim', 'Turn on first'), ...move.omens.map((o) => el('span', 's-omen', icon(omen(o).id), omen(o).id))),
      ...marked.map((a) => el('div', 's-with', el('span', 's-dim', 'On'), affixLook(a) && statIcon(affixLook(a)!), affixText(a))),
      !!move.marks && el('div', 's-dim', 'Then reforge it at the bench'),
      told,
      pictured('s-big', follow.act(() => follow.move(move)), icon(move.id), follow.own ? 'Practise it here' : 'Use it'),
      chanceLine(at.chance),
      real(hotkey),
      !follow.own && skip(),
      follow.own && fresh('Practise on a new one', 's-tool'),
    ),
  ];
}

function chanceLine(chance: number): HTMLElement {
  const fill = el('i');
  fill.style.width = `${Math.max(1.5, chance * 100)}%`;
  const line = el('div', 's-odds', el('span', 's-dim', 'This one works out'), el('b', '', chance < 0.01 ? `1 in ${Math.round(1 / chance).toLocaleString('en-US')}` : percent(chance)), el('span', 's-bar', fill));
  line.title = 'The chance that this item ends up with every stat you want';
  return line;
}

/** How to go on with an item in the game: this follows along. */
const real = (hotkey: string) => el('div', 's-real', el('span', '', 'In game: use it, then press'), keys(hotkey), el('span', '', 'over your item'));

function offer(affix: Affix, best: boolean, run: () => void): HTMLElement {
  const look = affixLook(affix);
  return button(`s-offer${best ? ' best' : ''}`, run, look && statIcon(look), el('span', 's-text', affixText(affix)), best && el('span', 's-check', checkIcon()));
}

/** Which of the Well's three offers to take in the game, best first. */
function takeFirst(follow: Follow): HTMLElement {
  const seen = new Set<string>();
  const rows = follow.player.offers(follow.item).flatMap(({ hit, blocks }) => {
    const of = hit >= 0 ? follow.wantedMod(hit) : undefined;
    const text = of ? `${statLook(of).name} ${leastOf(of)}` : blocks.length ? `${statLook(follow.wantedMod(blocks[0]!)).name}, any` : 'Anything else';
    if (seen.has(text)) return [];
    seen.add(text);
    return [el('li', of ? 'good' : '', of && statIcon(statLook(of)), text)];
  });
  return el('ol', 's-first', ...rows);
}

// ---------------------------------------------------------------- the screen

function steps(screen: PathScreen): HTMLElement {
  const { found, note } = screen.plan!;
  const can: Record<Page, boolean> = { stats: true, path: !!found || !!screen.progress || !!note, follow: !!found };
  const at = STEPS.findIndex(([id]) => id === screen.page);
  return el(
    'nav',
    's-steps',
    ...STEPS.map(([id, name], i) => {
      const b = button(`s-step${i < at ? ' past' : ''}`, () => go(screen, id), el('span', 's-step-number', i < at ? checkIcon() : String(i + 1)), name);
      b.setAttribute('aria-current', id === screen.page ? 'step' : 'false');
      b.disabled = !can[id];
      return b;
    }),
  );
}

export function drawSimplePlan(root: HTMLElement, screen: PathScreen, host: SimplePlanHost): void {
  if (root.firstElementChild !== goal) root.replaceChildren(goal, page);
  const rows = statRows(screen);
  const [scroll, from] = [page.querySelector('.s-scroll')?.scrollTop ?? 0, page.dataset.page];
  page.dataset.page = screen.page;
  drawGoal(screen, rows);
  page.replaceChildren(steps(screen), screen.page === 'follow' && screen.plan!.found ? followPage(screen, host) : screen.page === 'stats' ? statsPage(screen, rows, host) : costPage(screen));
  const scroller = page.querySelector('.s-scroll');
  if (scroller && from === screen.page) scroller.scrollTop = scroll;
}
