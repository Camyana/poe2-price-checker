/**
 * Looks for the cheapest way to craft something off the page's own thread: it
 * can take a minute with many wanted stats. It tells how far it is and the
 * best route so far, then the route, then how much the cost swings, found by
 * playing the route in the simulator. The page ends the worker to stop it.
 */
import { bundledCraftPools, findPlan, playRoute, RoutePlayer, targetFrom, type CraftItem, type Played, type PlanProgress, type Route } from '../../core/crafting';

export interface PlanJob {
  /** What every try starts from. */
  base: CraftItem;
  /** The lowest tier wanted of each stat, as places in the mod table. */
  wanted: number[];
  /** By name, in Exalted Orbs. */
  prices: Record<string, number>;
  basePrice: number;
}

export type PlanAnswer =
  | { kind: 'progress'; progress: PlanProgress }
  /** No route when nothing for sale gets there. */
  | { kind: 'route'; route?: Route }
  | { kind: 'played'; played: Played };

const EVERY_MS = 150;
/** How long the route is played for, and the most tries. */
const PLAY = { ms: 2500, tries: 100_000 };

const answer = (a: PlanAnswer) => postMessage(a);

onmessage = (e: MessageEvent<PlanJob>) => {
  const { base: sent, wanted, prices, basePrice } = e.data;
  const pools = bundledCraftPools();
  // The modifiers came over as copies; everything goes by the ones in the table.
  const base = { ...sent, affixes: sent.affixes.map((a) => (a.mod ? { ...a, mod: pools.data.mods.find((m) => m.id === a.mod!.id) ?? a.mod } : a)) };
  const pool = pools.pool(base.pool);
  let told = 0;
  const plan = findPlan(
    { pool, base, targets: wanted.map((i) => targetFrom(pool, pools.data.mods[i]!)), price: (name) => prices[name], basePrice },
    (progress) => {
      if (Date.now() - told < EVERY_MS) return;
      told = Date.now();
      answer({ kind: 'progress', progress });
    },
  );
  if (!plan) return answer({ kind: 'route' });
  const { model, ...route } = plan;
  answer({ kind: 'route', route });
  answer({ kind: 'played', played: playRoute(new RoutePlayer(model, route), basePrice, Math.random, PLAY) });
};
