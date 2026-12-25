/**
 * Plays a route (plan.ts) through the simulator itself, currency by currency,
 * the way a player would: real modifiers, real rolls, the simulator's own
 * rules. It tells what the averages can't, how far the cost swings from one
 * go to the next, and it keeps the route finder honest: its figures have to
 * come out here too.
 */
import { boneActions, essenceActions, forgeActions, omen, ORBS, runeActions, takeWellChoice, useAction, wellChoices, type CraftAction, type OmenId } from './actions';
import type { PlannedMove, Route } from './plan';
import type { PlanModel } from './plan-model';
import { ADDS_SOCKET, emptySockets, roomForRune, socketsOf, usualSockets } from './runes';
import type { Affix, CraftItem, Random } from './types';

/** One currency used, or a choice made. */
export interface PlayedStep {
  /** The currency's name, as the history shows it. */
  label: string;
  item: CraftItem;
  spent: string[];
}

export interface PlayedTry {
  /** The base included. */
  cost: number;
  finished: boolean;
  steps: PlayedStep[];
}

const FORGE = 'Reforging Bench';
const WELL = 'Well of Souls';

export class RoutePlayer {
  private readonly actions: Map<string, CraftAction>;

  constructor(
    readonly model: PlanModel,
    private readonly route: Pick<Route, 'states' | 'flags'>,
  ) {
    // States were told apart by these when the route was made.
    model.flags = route.flags;
    const { pool, base } = model;
    const all = [...ORBS, ...essenceActions(pool), ...boneActions(base.itemClass), ...forgeActions(pool, base.itemClass), ...runeActions(pool, base)];
    this.actions = new Map(all.map((a) => [a.id, a]));
  }

  /** What the route says about an item; undefined for one it never thought of. */
  at(item: CraftItem) {
    return this.route.states.get(this.model.keyOf(item));
  }

  /** The modifiers a Forgemark move goes on. */
  marked(item: CraftItem, move: PlannedMove): Affix[] {
    const free = item.affixes.filter((a) => !a.pending);
    return (move.marks ?? []).map((mark) => free.splice(free.findIndex((a) => this.model.codeOf(a) === mark), 1)[0]!);
  }

  /** The best of what the Well of Souls offers. */
  choose(item: CraftItem, offered: Affix[]): Affix {
    const worth = (choice: Affix) => this.at(takeWellChoice(item, choice))?.cost ?? Infinity;
    return offered.reduce((best, next) => (worth(next) < worth(best) ? next : best));
  }

  /** Everything the Well may offer for an item's hidden modifier, best for the route first. */
  offers(item: CraftItem): Offer[] {
    const hidden = item.affixes.find((a) => a.pending?.kind === 'desecrated');
    if (!hidden) return [];
    const { model } = this;
    const out: Offer[] = [];
    for (const { side, hit, blocks, mods } of model.kinds) {
      const mod = mods[0]?.mod;
      if (!mod || side !== hidden.side) continue;
      const at = this.at(takeWellChoice(item, { side, mod, values: [], desecrated: true }));
      if (at) out.push({ hit, blocks, cost: at.cost });
    }
    return out.sort((a, b) => a.cost - b.cost);
  }

  /** Whether a rune's socket has to be made first. */
  needsSocket(item: CraftItem, move: PlannedMove): boolean {
    return this.model.runes.includes(move.id) && !emptySockets(item) && socketsOf(item) < usualSockets(item) && (move.spent.includes(ADDS_SOCKET) || !roomForRune(item));
  }

  /** Makes a move: one step for most, more for Forgemarks, bones and runes. */
  play(item: CraftItem, move: PlannedMove, random: Random): PlayedStep[] {
    const steps: PlayedStep[] = [];
    const use = (id: string, target?: Affix) => {
      const action = this.actions.get(id)!;
      const pool = this.model.poolOf(item);
      const omens = new Set<OmenId>(move.omens);
      const reason = action.check({ pool, item, omens });
      if (reason) throw new Error(`${id}: ${reason}`);
      item = useAction(action, { pool, item, omens }, random, target).item;
      steps.push({ label: id, item, spent: action.free ? [] : [id, ...move.omens.map((o) => omen(o).id)] });
    };
    if (move.marks) {
      for (const affix of this.marked(item, move)) use(move.id, affix);
      use(FORGE);
    } else {
      if (this.needsSocket(item, move)) use(ADDS_SOCKET);
      use(move.id);
    }
    if (item.affixes.some((a) => a.pending?.kind === 'desecrated')) {
      const offered = wellChoices({ pool: this.model.poolOf(item), item, omens: new Set(move.omens) }, random);
      steps.push({ label: WELL, item: takeWellChoice(item, this.choose(item, offered)), spent: [] });
    }
    return steps;
  }

  /** One base, until it's finished or given up. */
  try(basePrice: number, random: Random): PlayedTry {
    let item = this.model.base;
    let cost = basePrice;
    const steps: PlayedStep[] = [];
    for (;;) {
      if (this.model.done(this.model.codesOf(item))) return { cost, finished: true, steps };
      const move = this.at(item)?.move;
      if (!move) return { cost, finished: false, steps };
      const made = this.play(item, move, random);
      steps.push(...made);
      item = made[made.length - 1]!.item;
      cost += move.cost;
    }
  }
}

export interface Played {
  tries: number;
  finished: number;
  /** Average cost of a finished item. */
  cost: number;
  /** How far off `cost` may be, one standard error. */
  error: number;
  /** What half and nine in ten of the finished items stay under. */
  half: number;
  most: number;
  /** What finished items cost, a couple of thousand of them, cheapest first. Empty when too few were finished to tell. */
  costs: number[];
}

/** One thing the Well of Souls can offer, and what taking it comes to. */
export interface Offer {
  /** The wanted stat it is, or -1. */
  hit: number;
  /** Wanted stats it would keep off. */
  blocks: number[];
  /** From there on, on average. */
  cost: number;
}

/** Fewer finished items than this say too little about the spread. */
const ENOUGH = 100;
const SAMPLES = 2000;

/** Plays `tries` bases, or as many as fit in the time given, and puts them together into what finished items cost. */
export function playRoute(player: RoutePlayer, basePrice: number, random: Random, limit: { tries: number; ms?: number }): Played {
  const costs: number[] = [];
  const ends: number[] = [];
  const until = Date.now() + (limit.ms ?? Infinity);
  while (costs.length < limit.tries && (costs.length % 100 || Date.now() < until)) {
    const { cost, finished } = player.try(basePrice, random);
    costs.push(cost);
    if (finished) ends.push(costs.length - 1);
  }
  const total = costs.reduce((sum, c) => sum + c, 0);
  const finished = ends.length;
  const cost = finished ? total / finished : Infinity;
  const isEnd = new Set(ends);
  const spread = costs.reduce((sum, c, i) => sum + (c - (isEnd.has(i) ? cost : 0)) ** 2, 0);
  const error = finished ? Math.sqrt(spread) / finished : Infinity;
  if (finished < ENOUGH) return { tries: costs.length, finished, cost, error, half: NaN, most: NaN, costs: [] };
  // Finished items put together from the tries at random, over and over.
  const sums = Array.from({ length: SAMPLES }, () => {
    for (let sum = 0; ; ) {
      const i = Math.floor(random() * costs.length);
      sum += costs[i]!;
      if (isEnd.has(i)) return sum;
    }
  }).sort((a, b) => a - b);
  return { tries: costs.length, finished, cost, error, half: sums[SAMPLES / 2]!, most: sums[SAMPLES * 0.9]!, costs: sums };
}
