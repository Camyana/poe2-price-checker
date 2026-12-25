/**
 * A route (plan.ts) put in order for a person to read: what's used on a base
 * from start to finish, how often it comes to that, and on which items.
 */
import { flagsOf, FRACTURED, kindOf, type PlanModel } from './plan-model';
import type { PlannedMove, PlannedState, Route } from './plan';
import type { CraftRarity } from './types';

export interface RouteStep {
  /** The same currency and omens; undefined for starting over. */
  move?: PlannedMove;
  /** How often one base comes to this, on average. */
  uses: number;
  /** The chance that it brings a wanted stat the item doesn't have yet. */
  hit: number;
  /** The items it's for, most common first. */
  on: PlannedState[];
}

/** Less often than this per base isn't worth a line, unless every finished item takes it. */
const RARE = 0.01;

export function routeSteps({ states, chance }: Pick<Route, 'states' | 'chance'>): RouteStep[] {
  const groups = new Map<string, RouteStep & { after: number }>();
  for (const state of states.values()) {
    if (!state.visits || state.done) continue;
    const { move, visits } = state;
    const key = move ? [move.id, ...move.omens].join('+') : '';
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { ...(move ? { move } : {}), uses: 0, hit: 0, on: [], after: 0 }));
    group.uses += visits;
    group.hit += visits * (state.hit ?? 0);
    group.after += visits * state.after;
    group.on.push(state);
  }
  const steps = [...groups.values()].filter((g) => g.uses >= Math.min(RARE, chance * 0.99));
  for (const g of steps) {
    g.hit /= g.uses;
    g.after /= g.uses;
    g.on.sort((a, b) => b.visits - a.visits);
  }
  // Starting over comes last, whenever it happens.
  return steps.sort((a, b) => Number(!a.move) - Number(!b.move) || a.after - b.after).map(({ after: _, ...step }) => step);
}

export interface Situation {
  rarity: CraftRarity;
  /** The wanted stats it has, by their place in the list. */
  has: number[];
  /** Wanted stats kept off by a lower tier or a modifier like them. */
  blocked: number[];
  /** Other prefixes and suffixes. */
  others: { P: number; S: number };
  /** The runes in its sockets that the route needs. */
  runes: string[];
  /** Something fractured fills a place a wanted stat needs. */
  stuck: boolean;
}

/** What an item of a route looks like, for the player. */
export function situation(model: PlanModel, { rarity, codes, runes, chance, move, done }: PlannedState): Situation {
  const out: Situation = { rarity, runes: model.runes.filter((_, i) => runes & (1 << i)), has: [], blocked: [], others: { P: 0, S: 0 }, stuck: !move && !done && !chance && codes.some((c) => flagsOf(c) & FRACTURED) };
  for (const code of codes) {
    const { side, hit, blocks } = model.kinds[kindOf(code)]!;
    if (hit >= 0) out.has.push(hit);
    else {
      out.others[side]++;
      out.blocked.push(...blocks);
    }
  }
  out.has.sort((a, b) => a - b);
  return out;
}
