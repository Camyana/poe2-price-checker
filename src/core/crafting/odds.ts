/**
 * The chance that a currency puts a modifier on an item: worked out exactly
 * from what a click does (the scenarios of actions.ts), however many
 * modifiers it adds or offers one after another.
 */
import { hiddenOn, WELL_CHOICES, wellOffers, type WellOffers } from './actions';
import { affixLimits, countSide } from './item';
import { candidates, type Scenario } from './roll';
import type { CraftItem, CraftMod, ItemPool, PoolMod, Side } from './types';

/** A list a modifier is picked from by weight, and how often it's this list. */
interface Table {
  share: number;
  mods: readonly PoolMod[];
}
/** One modifier being picked. */
type Draw = readonly Table[];

const from = (mods: readonly PoolMod[]): Draw => [{ share: 1, mods }];

// ---------- Picking several, one after another ----------

/**
 * Each modifier's chance to be among the ones picked. Every pick rules out
 * the modifiers that share a group with it, and with `room` those of a side
 * that's full; nothing else about the later ones changes.
 */
export function drawOdds(draws: readonly Draw[], room: Record<Side, number> = { P: Infinity, S: Infinity }): Map<CraftMod, number> {
  // Modifiers of the same groups and side stand in each other's way alike, so they count as one.
  const kinds: { side: Side; groups: string[] }[] = [];
  const byKey = new Map<string, number>();
  const kindOf = ({ mod }: PoolMod): number => {
    const key = `${mod.side}|${[...mod.groups].sort().join('+')}`;
    let kind = byKey.get(key);
    if (kind === undefined) byKey.set(key, (kind = kinds.push({ side: mod.side as Side, groups: mod.groups }) - 1));
    return kind;
  };
  const steps = draws.map((draw) =>
    draw.map(({ share, mods }) => {
      const entries = mods.map((entry) => ({ entry, kind: kindOf(entry) }));
      const weight: number[] = [];
      for (const { entry, kind } of entries) weight[kind] = (weight[kind] ?? 0) + entry.weight;
      return { share, entries, weight };
    }),
  );
  const clashes = kinds.map((a) => kinds.map((b) => a.groups.some((g) => b.groups.includes(g))));

  const out = new Map<CraftMod, number>();
  /** What can have been picked so far. The order it came in makes no difference. */
  let picked = new Map<string, { kinds: number[]; chance: number }>([['', { kinds: [], chance: 1 }]]);
  steps.forEach((tables, step) => {
    const next: typeof picked = new Map();
    const reach = (list: number[], chance: number) => {
      const key = list.join();
      const known = next.get(key);
      if (known) known.chance += chance;
      else next.set(key, { kinds: list, chance });
    };
    const got = tables.map(() => kinds.map(() => 0));
    for (const { kinds: before, chance } of picked.values()) {
      const full = (side: Side) => before.filter((k) => kinds[k]!.side === side).length >= room[side];
      const shut = { P: full('P'), S: full('S') };
      const free = kinds.map(({ side }, k) => !shut[side] && !before.some((b) => clashes[b]![k]));
      const totals = tables.map(({ weight }) => weight.reduce((sum, w, k) => sum + (free[k] ? w : 0), 0));
      const shares = tables.reduce((sum, { share }, t) => sum + (totals[t] ? share : 0), 0);
      if (!shares) {
        reach(before, chance);
        continue;
      }
      tables.forEach(({ share, weight }, t) => {
        if (!totals[t]) return;
        weight.forEach((w, k) => {
          if (!free[k]) return;
          const p = (chance * share * w) / shares / totals[t]!;
          got[t]![k]! += p;
          if (step < steps.length - 1) reach([...before, k].sort((a, b) => a - b), p);
        });
      });
    }
    tables.forEach(({ entries, weight }, t) => {
      for (const { entry, kind } of entries) {
        const p = (got[t]![kind]! * entry.weight) / weight[kind]!;
        if (p) out.set(entry.mod, (out.get(entry.mod) ?? 0) + p);
      }
    });
    picked = next;
  });
  return out;
}

// ---------- The Well of Souls ----------

/**
 * How often the Well offers a modifier only it has, next to ordinary ones,
 * isn't known, and it decides how good a bone is. So its odds are worked out
 * three ways and given as a range:
 * - as the simulator draws them, by weight, with 1,000 for each (actions.ts);
 * - the first is always one of the Well's own, and so is each other one in
 *   one of six cases (epoe.io's simulator, read Dec 30 2026);
 * - the same with one in two (put down to Craft of Exile's tests by
 *   isayi9999.github.io/sift-public, read Dec 30 2026).
 */
const OWN_SHARES: (number | 'by weight')[] = ['by weight', 1 / 6, 1 / 2];

function wellDraws({ ordinary, desecrated, lord }: WellOffers, own: number | 'by weight'): Draw[] {
  const any: Draw =
    own === 'by weight'
      ? from([...ordinary, ...desecrated])
      : [
          { share: 1 - own, mods: ordinary },
          { share: own, mods: desecrated },
        ];
  const lords = desecrated.filter((o) => o.mod.lord === lord);
  const first = lord && lords.length ? from(lords) : own === 'by weight' || !desecrated.length ? any : from(desecrated);
  return [first, ...Array.from({ length: WELL_CHOICES - 1 }, () => any)];
}

// ---------- A currency ----------

/** Between two figures, the same one twice when it's known. */
export interface Chance {
  low: number;
  high: number;
}

export const middle = ({ low, high }: Chance): number => (low + high) / 2;

/** What a scenario can add, for each way to read what isn't known. */
function readings(pool: ItemPool, { item, add, draws }: Scenario): Map<CraftMod, number>[] {
  if (draws) return [drawOdds(draws.map(from))];
  if (add) return [drawOdds(Array<Draw>(add.count).fill(from(candidates(pool, item, add))), roomOn(item))];
  if (!hiddenOn(item)) return [];
  const offers = wellOffers(pool, item);
  return (offers.desecrated.length ? OWN_SHARES : OWN_SHARES.slice(0, 1)).map((own) => drawOdds(wellDraws(offers, own)));
}

function roomOn(item: CraftItem): Record<Side, number> {
  const limits = affixLimits(item);
  return { P: limits.P - countSide(item, 'P'), S: limits.S - countSide(item, 'S') };
}

/** Adds the scenarios up for each reading; one without a doubt counts the same in all. */
function eachReading(pool: ItemPool, scenarios: Scenario[], count: (reading: number, chance: number, found: Map<CraftMod, number>) => void): void {
  for (const scenario of scenarios) {
    const found = readings(pool, scenario);
    if (found.length) OWN_SHARES.forEach((_, i) => count(i, scenario.chance, found[i] ?? found[0]!));
  }
}

/** Each modifier's chance to be on the item afterwards, or on offer at the Well: the middle where only a range is known. */
export function odds(pool: ItemPool, scenarios: Scenario[]): Map<CraftMod, number> {
  const totals = new Map<CraftMod, number[]>();
  eachReading(pool, scenarios, (reading, chance, found) => {
    for (const [mod, p] of found) {
      let list = totals.get(mod);
      if (!list) totals.set(mod, (list = OWN_SHARES.map(() => 0)));
      list[reading]! += chance * p;
    }
  });
  return new Map([...totals].map(([mod, list]) => [mod, middle(range(list))]));
}

/**
 * The chance of any of these modifiers, all of one group so that only one of
 * them can come up. `tries` is 2 when what's offered can be rerolled once.
 */
export function chanceOf(pool: ItemPool, scenarios: Scenario[], wanted: ReadonlySet<CraftMod>, tries = 1): Chance {
  const totals = OWN_SHARES.map(() => 0);
  eachReading(pool, scenarios, (reading, chance, found) => {
    let once = 0;
    for (const mod of wanted) once += found.get(mod) ?? 0;
    totals[reading]! += chance * (1 - (1 - once) ** tries);
  });
  return range(totals);
}

const range = (list: number[]): Chance => ({ low: Math.min(...list), high: Math.max(...list) });
