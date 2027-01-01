/**
 * "Best odds" on the Craft screen: every way to get one modifier onto the item
 * as it is now, side by side (core/crafting/compare.ts). It takes the place of
 * the list of what can roll until it's closed.
 */
import { middle, modText, nextTiers, omen, percent, type Affix, type Chance, type Comparison, type CraftMod, type CurrencyWays, type ItemPool, type Way } from '../../core/crafting';
import { button, el, pressed, type Child } from './dom';
import { affixText, icon, priceOf, priceText, stepCost } from './shared';

export type Rank = 'chance' | 'cost';
/** What it ranks by, and whether omens count: kept while the simulator is open. */
let rank: Rank = 'chance';
let withOmens = true;
/** The currencies whose other ways are on show. */
const open = new Set<string>();

export interface CompareView {
  pool: ItemPool;
  /** The worst tier that will do. */
  mod: CraftMod;
  /** 1 is the best; undefined for a modifier without tiers. */
  tier: number | undefined;
  result: Comparison;
  /** What the chances rest on. */
  note: string;
  pick(mod: CraftMod): void;
  close(): void;
  redraw(): void;
}

/** What a way costs for each time it works, were it done again and again. */
export function costPerHit(way: Way): number | undefined {
  const cost = stepCost(way.spent);
  return cost === undefined ? undefined : cost / middle(way.chance);
}

/** Each currency with its best way first, best currency first. */
export function ranked(currencies: readonly CurrencyWays[], by: Rank, omens: boolean): CurrencyWays[] {
  const score = (way: Way) => (by === 'chance' ? middle(way.chance) : 1 / (costPerHit(way) ?? Infinity));
  return currencies
    .map(({ id, ways }) => ({ id, ways: ways.filter((w) => omens || !w.omens.length).sort((a, b) => score(b) - score(a)) }))
    .filter(({ ways }) => ways.length)
    .sort((a, b) => score(b.ways[0]!) - score(a.ways[0]!) || middle(b.ways[0]!.chance) - middle(a.ways[0]!.chance));
}

function chanceText({ low, high }: Chance): string {
  const [from, to] = [percent(low), percent(high)];
  return from === to ? to : `${from.replace('%', '')}–${to}`;
}

export const oneIn = (chance: Chance) => {
  const n = 1 / middle(chance);
  return n < 1.05 ? 'every time' : `${chance.low < chance.high ? 'about ' : ''}1 in ${n < 10 ? Number(n.toFixed(1)) : Math.round(n).toLocaleString('en-US')}`;
};

/** What a way does to the rest of the item. */
function sideEffect({ mark, loses }: Way): string {
  if (mark) return `Put it on “${affixText(mark)}”`;
  if (!loses) return '';
  const { count, among } = loses;
  if (count === among.length) return `Takes off ${count > 1 ? 'everything on it' : `“${affixText(among[0]!)}”`}`;
  const kind = among.every((a: Affix) => a.side === among[0]!.side) ? (among[0]!.side === 'P' ? 'prefix' : 'suffix') : 'modifier';
  return `Takes off a random ${kind}`;
}

const omenChips = (way: Way): Child[] =>
  way.omens.map((id) => {
    const o = omen(id);
    const chip = el('span', 'way-omen', icon(o.id), o.label);
    chip.title = `${o.id}\n${o.info}`;
    return chip;
  });

function figures(way: Way): HTMLElement[] {
  const cost = stepCost(way.spent);
  const each = costPerHit(way);
  const price = el('span', 'way-cost', el('span', 'way-price', !way.spent.length ? 'free' : cost === undefined ? 'no price' : priceText(cost)), each ? el('span', 'way-small', `${priceText(each)} / hit`) : null);
  const unknown = way.spent.filter((name) => priceOf(name) === undefined);
  price.title = unknown.length ? `Nobody is selling ${unknown.join(' or ')} right now.` : 'What one try costs, and what you’d spend on average for each time it works. The items a miss spoils aren’t counted.';
  return [el('span', 'way-chance', el('span', 'way-percent', chanceText(way.chance)), el('span', 'way-small', oneIn(way.chance))), price];
}

function row({ id, ways }: CurrencyWays, most: number, redraw: () => void): HTMLElement {
  const [best, ...others] = ways;
  const expanded = others.length > 0 && open.has(id);
  const effect = sideEffect(best!);
  const bar = el('span', 'way-bar', el('span', 'way-bar-low'), el('span', 'way-bar-high'));
  const [low, high] = bar.children as unknown as [HTMLElement, HTMLElement];
  low.style.width = `${(best!.chance.low / most) * 100}%`;
  high.style.width = `${((best!.chance.high - best!.chance.low) / most) * 100}%`;
  const head = button(
    `way${expanded ? ' expanded' : ''}`,
    () => {
      if (!others.length) return;
      if (!open.delete(id)) open.add(id);
      redraw();
    },
    el('span', 'caret', others.length ? '▸' : ''),
    icon(id),
    el('span', 'way-name', el('span', 'way-id', id), best!.omens.length ? el('span', 'way-omens', ...omenChips(best!)) : null, effect && el('span', 'way-small', effect)),
    ...figures(best!),
    bar,
  );
  head.dataset.way = id;
  if (others.length) {
    head.setAttribute('aria-expanded', String(expanded));
    head.title = expanded ? 'Hide its other ways' : 'Show it with other omens, and without';
  }
  if (!expanded) return head;
  return el('div', 'way-open', head, ...others.map((way) => el('div', 'way-other', el('span', 'way-omens', ...(way.omens.length ? omenChips(way) : ['Without omens'])), ...figures(way))));
}

/** Why a bone's chance has two ends. */
export const WHY_RANGE = 'Nobody knows how often the Well offers its own modifiers over ordinary ones.';

const named = (id: string, way: Way) => `${id}${way.omens.length ? ` with ${way.omens.map((o) => omen(o).id).join(' and ')}` : ''}`;

/** The answer in a sentence, and how sure it is. */
function answer(rows: CurrencyWays[]): HTMLElement {
  const [best, ...rest] = rows;
  const way = best!.ways[0]!;
  const each = costPerHit(way);
  const byCost = rank === 'cost' && each !== undefined;
  const lines = [
    el('div', 'answer-best', byCost ? 'Cheapest: ' : 'Best chance: ', el('b', '', named(best!.id, way)), byCost ? `, ${each ? `about ${priceText(each)} for each hit, not counting items a miss spoils` : 'free'}.` : `, ${oneIn(way.chance)}.`),
  ];
  const unsure = rows.some(({ ways }) => ways[0]!.chance.low < ways[0]!.chance.high);
  if (unsure) {
    // Whether the order would be another if the Well were kinder, or less kind, than the middle.
    const at = (w: Way, end: 'low' | 'high') => (byCost ? (stepCost(w.spent) === undefined ? 0 : w.chance[end] / stepCost(w.spent)!) : w.chance[end]);
    const rival = rest.find(({ ways }) => at(ways[0]!, 'high') > at(way, 'low'));
    const sure = el('div', 'answer-sure', 'Bones are a range. ', !rival ? 'This one comes first either way.' : way.chance.low < way.chance.high ? `At its low end, ${rival.id} does better.` : `At its high end, ${rival.id} does better.`);
    sure.title = WHY_RANGE;
    lines.push(sure);
  }
  return el('div', 'answer', ...lines);
}

export function comparison({ pool, mod, tier, result, note, pick, close, redraw }: CompareView): HTMLElement[] {
  const { better, worse } = nextTiers(pool, { side: 'P', mod, values: [] });
  const stepper = (label: string, title: string, to?: CraftMod) => {
    const b = button('tier-step', () => to && pick(to), label);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.disabled = !to;
    return b;
  };
  const choose = (label: string, title: string, on: boolean, run: () => void) => {
    const b = pressed(button('chip-button', () => (run(), redraw()), label), on);
    b.title = title;
    return b;
  };
  const rows = ranked(result.currencies, rank, withOmens);
  const most = Math.max(...rows.map((r) => r.ways[0]!.chance.high));
  const back = button('compare-back', close, '‹ Back');
  back.title = 'Back to the list of modifiers';
  return [
    el(
      'div',
      'roll-head compare-head',
      back,
      el('span', 'compare-title', 'Best odds'),
      choose('Chance', 'The best chance first', rank === 'chance', () => (rank = 'chance')),
      choose('Cost', 'The least spent for each hit first', rank === 'cost', () => (rank = 'cost')),
      el('span', 'compare-gap'),
      choose('With omens', 'Count omens in', withOmens, () => (withOmens = !withOmens)),
    ),
    el(
      'div',
      'compare-target',
      tier !== undefined && el('span', 'tier-steps', stepper('−', 'One tier worse will do', worse), el('span', 'tier-now', `T${tier}`), stepper('+', 'One tier better', better)),
      el('span', 'family-text', modText(mod), tier !== undefined && tier > 1 && el('span', 'want-better', ' or better')),
    ),
    result.without ? el('div', 'compare-has', 'Your item has it. These are the odds without it.') : el('span'),
    rows.length ? answer(rows) : el('div', 'answer', el('div', 'answer-best', result.blocked ?? 'No currency can add it to this item as it is.')),
    el(
      'div',
      'roll-list ways',
      ...rows.map((r) => row(r, most, redraw)),
      result.unusable.length > 0 && el('div', 'ways-not', el('div', 'omens-title', 'Can’t give it now'), ...result.unusable.map(({ ids, reason }) => el('div', 'way-not', el('span', '', ids.join(', ')), el('span', 'way-small', reason)))),
    ),
    el('div', 'roll-note', note),
  ];
}
