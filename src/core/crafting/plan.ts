/**
 * Finds the cheapest way to craft a set of modifiers onto a base.
 *
 * Every item the base can turn into (plan-model.ts) and everything that can be
 * done to it (plan-moves.ts) make a map with chances on it. The cheapest route
 * says for every item which move costs least on average to the end, giving up
 * and starting on a new base being one of them. Giving up makes everything
 * depend on what a whole new try costs, so that figure is worked out along
 * with the route: guess it, find the best route for it, see what that route
 * really costs, and repeat until it stays the same.
 */
import { PlanModel, type PlanTarget, type StateKey } from './plan-model';
import { PlanMap, type Move, type PriceOf } from './plan-moves';
import type { CraftItem, CraftRarity, ItemPool } from './types';

export interface PlanInput {
  pool: ItemPool;
  /** What every try starts from: a white base, or a blue one with its modifiers. */
  base: CraftItem;
  targets: PlanTarget[];
  /** In Exalted Orbs. */
  price: PriceOf;
  basePrice: number;
}

/** What to do with an item: a move without where it can lead. */
export type PlannedMove = Omit<Move, 'to' | 'chance'>;

export interface PlannedState {
  rarity: CraftRarity;
  codes: number[];
  /** Which of PlanModel.runes are in it. */
  runes: number;
  /** The best move, or undefined to start over on a new base. */
  move?: PlannedMove;
  /** The chance that the move brings a wanted stat the item doesn't have yet. */
  hit?: number;
  done: boolean;
  /** What it costs from here on average, until an item is finished. */
  cost: number;
  /** The chance that this very item gets finished. */
  chance: number;
  /** How often one base comes by here on average. */
  visits: number;
  /** After how many moves it does, on average. */
  after: number;
}

/** A route on its own, as plain data: what the search hands to the page. */
export interface Route {
  /** Average cost in Exalted Orbs until the item is finished, bases included. */
  cost: number;
  /** Chance that one base makes it before it's better to give it up. */
  chance: number;
  /** What the finished item takes on average, by name; BASE for the bases. */
  uses: [string, number][];
  /** By PlanModel.keyOf(). */
  states: Map<StateKey, PlannedState>;
  /** The model's flags the states were told apart by. */
  flags: number;
  /** Set when the search got too big to go on: no single move dearer than this was looked at. */
  upTo?: number;
}

export interface Plan extends Route {
  model: PlanModel;
}

export const BASE = 'Base';

export interface PlanProgress {
  /** How many different items it has looked at. */
  states: number;
  /** What the best route found so far costs, and its chance per base. */
  cost?: number;
  chance?: number;
}

/** How fast the search moves on to dearer currencies. */
const FIRST_BUDGET = 20;
const BUDGET_STEP = 30;
const FAR = 1e9;
/** With a route in hand, a search this many items big stops there: going on takes minutes and all of the memory. */
const PLENTY = 100_000;
/** What starting over is taken to cost before there's a route that says so. */
const FIRST_GUESS = 1e4;
/** Rounds of picking better moves before working out what they really come to. */
const SWEEPS = 4;
/** By how much a move has to be better to replace another, as a share. */
const BETTER = 1e-9;
/** Rounds of following a route before looking whether it only goes round in circles. */
const LOOK = 16;

/** The cheapest route, or undefined when the wanted modifiers can't be reached. */
export function findPlan(input: PlanInput, onProgress?: (progress: PlanProgress) => void): Plan | undefined {
  const model = new PlanModel(input.pool, input.base, input.targets);
  const map = new PlanMap(model, input.price);
  // A single move dearer than a whole route can't be part of a cheaper one, so
  // the dear ones only come in once the cheap ones turn out to cost more.
  let budget = FIRST_BUDGET;
  let best: Solution | undefined;
  for (;;) {
    const so = best && { cost: best.cost, chance: 1 - best.lost[0]! };
    const same = map.grow(budget, (states) => onProgress?.({ states, ...so }));
    best = solve(map, input.basePrice, best, same);
    if (best ? best.cost <= budget : budget > FAR) break;
    if (best && map.size > PLENTY) return { ...describe(map, best), model, upTo: budget };
    budget = Math.min(budget * BUDGET_STEP, best?.cost ?? Infinity);
  }
  return best && { ...describe(map, best), model };
}

/** A route over the map: every state's move as a place in its list, or -1 to start over. */
interface Solution {
  pick: Int32Array;
  /** Cost from every point on, until an item is finished. */
  value: Float64Array;
  /** The chance from every point on that the item is given up. */
  lost: Float64Array;
  cost: number;
}

/**
 * The best route on a map. Picks the best move for every state by what the
 * points it leads to cost, works out what that route really costs from
 * everywhere, and picks again until nothing gets better. Goes on from the
 * route found `before` when the map only `grew`.
 */
function solve({ points }: PlanMap, basePrice: number, before?: Solution, grew = false): Solution | undefined {
  const n = points.length;
  if (!points.some((p) => p.kind === 'state' && p.done)) return undefined;
  const pick = new Int32Array(n).fill(-1);
  const value = new Float64Array(n);
  /** What starting over costs until an item is finished. */
  let again = 0;
  const guess = (cost: number) => {
    again = cost;
    pick.fill(-1);
    points.forEach((p, i) => (value[i] = p.kind === 'state' && p.done ? 0 : again));
  };
  if (before && grew) {
    guess(before.cost);
    value.set(before.value);
    pick.set(before.pick);
  } else guess(FIRST_GUESS);

  /** One round of picking every state's best move; whether any changed. */
  const improve = (): boolean => {
    let changed = false;
    for (let i = n - 1; i >= 0; i--) {
      const point = points[i]!;
      if (point.kind === 'roll') {
        const { to, chance } = point;
        let cost = 0;
        for (let k = 0; k < to.length; k++) cost += chance[k]! * value[to[k]!]!;
        value[i] = cost;
      } else if (point.kind === 'offer') {
        let cost = 0;
        for (const { among, chance } of point.sets) cost += chance * value[bestOf(point.to, among, value)]!;
        value[i] = cost;
      } else if (point.moves.length) {
        // The start can't be given up, so whatever it can do counts until it has a move.
        let best = i === 0 && pick[0]! < 0 ? Infinity : value[i]! * (1 - BETTER);
        let bestMove = -1;
        for (let m = 0; m < point.moves.length; m++) {
          const move = point.moves[m]!;
          let cost = move.cost;
          for (let k = 0; k < move.to.length && cost < best; k++) cost += move.chance[k]! * value[move.to[k]!]!;
          if (cost >= best) continue;
          best = cost;
          bestMove = m;
        }
        if (bestMove < 0) continue;
        if (pick[i] !== bestMove) changed = true;
        pick[i] = bestMove;
        value[i] = best;
      }
    }
    return changed;
  };

  for (;;) {
    let changed = false;
    for (let k = 0; k < SWEEPS && improve(); k++) changed = true;
    const { cost, lost } = worth(points, pick, value);
    // Starting over looked so cheap that nothing was worth finishing.
    if (lost[0]! > 1 - 1e-12) {
      if (again > FAR) return undefined;
      guess(again * 10);
      continue;
    }
    // What a whole new try costs until an item is finished, taking this route every time.
    const real = (basePrice + cost[0]!) / (1 - lost[0]!);
    const settled = !changed && Math.abs(again - real) <= real * BETTER;
    again = real;
    for (let i = 0; i < n; i++) {
      value[i] = cost[i]! + lost[i]! * again;
      if (value[i]! <= again || !i || points[i]!.kind !== 'state') continue;
      // Giving it up is cheaper.
      value[i] = again;
      pick[i] = -1;
    }
    if (settled) return { pick, value, lost, cost: again };
  }
}

/**
 * What a route brings from every point on, starting over left out: what's
 * spent on the item, and the chance that it's given up. Most of it follows
 * from the points further on. Those that lead back to each other, such as an
 * item that gets one Chaos Orb after another, are worked out together: going
 * round until nothing changes could take thousands of rounds.
 */
function worth(points: PlanMap['points'], pick: Int32Array, value: Float64Array): { cost: Float64Array; lost: Float64Array } {
  const n = points.length;
  const cost = new Float64Array(n);
  const lost = new Float64Array(n);
  const next = points.map((_, i) => leads(points, i, pick, value));
  const spend = (i: number) => {
    const point = points[i]!;
    return point.kind === 'state' ? (point.moves[pick[i]!]?.cost ?? 0) : 0;
  };
  /** Points that are worked out. */
  const known = new Uint8Array(n);
  const settle = (i: number) => {
    const { to, chance } = next[i]!;
    const point = points[i]!;
    cost[i] = spend(i);
    lost[i] = to.length || (point.kind === 'state' && point.done) ? 0 : 1;
    for (let k = 0; k < to.length; k++) {
      cost[i]! += chance[k]! * cost[to[k]!]!;
      lost[i]! += chance[k]! * lost[to[k]!]!;
    }
    known[i] = 1;
  };
  /** Rolls and offers among points that lead to each other, once the states are known. */
  const settleAll = (i: number) => {
    if (known[i]) return;
    for (const to of next[i]!.to) settleAll(to);
    settle(i);
  };

  const row = new Int32Array(n);
  const together = (loop: number[]) => {
    const states = loop.filter((i) => points[i]!.kind === 'state');
    const size = states.length;
    const wide = size + 2;
    states.forEach((i, k) => (row[i] = k));
    // Each state's equation; the last two columns are what's known of its cost and its chance to be given up.
    const table = states.map((i, k) => {
      const line = new Float64Array(wide);
      line[k] = 1;
      line[size] = spend(i);
      const add = (to: number, chance: number) => {
        if (known[to]) {
          line[size]! += chance * cost[to]!;
          line[size + 1]! += chance * lost[to]!;
        } else if (points[to]!.kind === 'state') line[row[to]!]! -= chance;
        else next[to]!.to.forEach((t, j) => add(t, chance * next[to]!.chance[j]!));
      };
      next[i]!.to.forEach((to, j) => add(to, next[i]!.chance[j]!));
      return line;
    });
    for (let k = 0; k < size; k++) {
      const line = table[k]!;
      const by = Math.max(line[k]!, 1e-15);
      for (let c = k; c < wide; c++) line[c]! /= by;
      for (let l = k + 1; l < size; l++) {
        const other = table[l]!;
        const times = other[k]!;
        if (times) for (let c = k; c < wide; c++) other[c]! -= times * line[c]!;
      }
    }
    for (let k = size - 1; k >= 0; k--) {
      const line = table[k]!;
      const i = states[k]!;
      cost[i] = line[size]!;
      lost[i] = line[size + 1]!;
      for (let c = k + 1; c < size; c++) {
        cost[i]! -= line[c]! * cost[states[c]!]!;
        lost[i]! -= line[c]! * lost[states[c]!]!;
      }
    }
    for (const i of states) known[i] = 1;
    loop.forEach(settleAll);
  };

  // Tarjan's way to find the points that lead back to each other, those furthest on first.
  const seen = new Int32Array(n);
  const low = new Int32Array(n);
  const edge = new Int32Array(n);
  const open: number[] = [];
  let count = 0;
  for (let root = 0; root < n; root++) {
    if (seen[root]) continue;
    const path: number[] = [];
    const enter = (i: number) => {
      seen[i] = low[i] = ++count;
      open.push(i);
      path.push(i);
    };
    enter(root);
    while (path.length) {
      const i = path[path.length - 1]!;
      const to = next[i]!.to[edge[i]!++];
      if (to !== undefined) {
        if (!seen[to]) enter(to);
        else if (!known[to]) low[i] = Math.min(low[i]!, seen[to]!);
        continue;
      }
      path.pop();
      const from = path[path.length - 1];
      if (from !== undefined) low[from] = Math.min(low[from]!, low[i]!);
      if (low[i] !== seen[i]) continue;
      const loop: number[] = [];
      do loop.push(open.pop()!);
      while (loop[loop.length - 1] !== i);
      if (loop.length > 1) together(loop);
      else settle(i);
    }
  }
  return { cost, lost };
}

/** The best of the options offered together. */
function bestOf(to: number[], among: number[], value: Float64Array): number {
  let best = to[among[0]!]!;
  for (const k of among) if (value[to[k]!]! < value[best]!) best = to[k]!;
  return best;
}

/** Where a point leads. */
interface Lead {
  to: number[];
  chance: number[];
}

/** Where a route leads from a point, with the choices at the Well of Souls made. */
function leads(points: PlanMap['points'], i: number, pick: Int32Array, value: Float64Array): Lead {
  const point = points[i]!;
  if (point.kind === 'roll') return point;
  if (point.kind === 'offer') return { to: point.sets.map((s) => bestOf(point.to, s.among, value)), chance: point.sets.map((s) => s.chance) };
  return point.moves[pick[i]!] ?? { to: [], chance: [] };
}

/** One try along a route: how often it comes by each point, and after how many moves on average. */
function follow(points: PlanMap['points'], next: Lead[]): { visits: Float64Array; after: Float64Array } {
  const n = points.length;
  // Only the points the route can get to, each after the ones that lead there as far as loops allow.
  const order: number[] = [];
  const seen = new Uint8Array(n);
  const stack: [number, number][] = [[0, 0]];
  seen[0] = 1;
  while (stack.length) {
    const top = stack[stack.length - 1]!;
    const to = next[top[0]]!.to[top[1]++];
    if (to === undefined) {
      order.push(top[0]);
      stack.pop();
    } else if (!seen[to]) {
      seen[to] = 1;
      stack.push([to, 0]);
    }
  }
  order.reverse();
  // Push the flow along, start to finish, until next to nothing is left on the way.
  const visits = new Float64Array(n);
  const flow = new Float64Array(n);
  /** Moves made so far, summed over the flow. */
  const made = new Float64Array(n);
  const after = new Float64Array(n);
  /** What the last round added to visits and after. */
  const came = new Float64Array(n);
  const later = new Float64Array(n);
  const start = new Float64Array(n);
  flow[0] = 1;
  let left = 1;
  for (let round = 1; left > 1e-10; round++) {
    const check = round % LOOK === 0;
    if (check) start.set(flow);
    for (const i of order) {
      const f = flow[i]!;
      const steps = made[i]! + (points[i]!.kind === 'state' ? f : 0);
      flow[i] = 0;
      came[i] = f;
      visits[i]! += f;
      if (check) later[i] = made[i]!;
      after[i]! += made[i]!;
      made[i] = 0;
      if (!f) continue;
      const { to, chance } = next[i]!;
      for (let k = 0; k < to.length; k++) {
        flow[to[k]!]! += f * chance[k]!;
        made[to[k]!]! += steps * chance[k]!;
      }
    }
    const before = left;
    left = 0;
    for (const i of order) left += flow[i]!;
    if (!check || !left) continue;
    // Once only the longest loop is left, every round is the one before it
    // times the same share, so the rest can be summed up at once.
    const share = left / before;
    let off = 0;
    for (const i of order) off += Math.abs(flow[i]! / left - start[i]! / before);
    if (off > 1e-9) continue;
    const rest = share / (1 - share);
    for (const i of order) {
      visits[i]! += came[i]! * rest;
      after[i]! += later[i]! * rest;
    }
    break;
  }
  for (const i of order) if (visits[i]) after[i]! /= visits[i]!;
  return { visits, after };
}

/** The route as plain data. */
function describe({ points, model }: PlanMap, { pick, value, lost, cost }: Solution): Route {
  const next = points.map((_, i) => leads(points, i, pick, value));
  const { visits, after } = follow(points, next);
  const chance = 1 - lost[0]!;
  const has = (codes: number[]) => model.hits(codes);
  /** The chance to have more wanted stats at the next state. */
  const gain = (i: number, had: number): number => {
    const point = points[i]!;
    if (point.kind === 'state') return has(point.codes) > had ? 1 : 0;
    const { to, chance: odds } = next[i]!;
    return to.reduce((sum, t, k) => sum + odds[k]! * gain(t, had), 0);
  };
  const states = new Map<StateKey, PlannedState>();
  const uses = new Map<string, number>([[BASE, 1 / chance]]);
  points.forEach((point, i) => {
    if (point.kind !== 'state') return;
    const { rarity, codes, runes, done } = point;
    const at: PlannedState = { rarity, codes, runes, done, cost: value[i]!, chance: 1 - lost[i]!, visits: visits[i]!, after: after[i]! };
    const move = point.moves[pick[i]!];
    if (move && !done) {
      const { to, chance: odds, ...rest } = move;
      at.move = rest;
      if (at.visits) {
        const had = has(codes);
        at.hit = to.reduce((sum, t, k) => sum + odds[k]! * gain(t, had), 0);
        for (const name of rest.spent) uses.set(name, (uses.get(name) ?? 0) + at.visits / chance);
      }
    }
    states.set(point.key, at);
  });
  return { cost, chance, uses: [...uses].sort((a, b) => b[1] - a[1]), states, flags: model.flags };
}
