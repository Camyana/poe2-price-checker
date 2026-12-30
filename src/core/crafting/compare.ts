/**
 * Every way to get one modifier onto an item as it is now, with the chance of
 * each: "is it better to exalt this, or to desecrate it?" One currency at a
 * time; plan.ts is what puts several together.
 */
import { boneActions, essenceActions, forgeActions, hiddenOn, LORD_OMEN, omen, ORBS, toggleOmen, type CraftAction, type CraftContext, type OmenId } from './actions';
import { modText, openSides, takenGroups } from './item';
import { chanceOf, middle, type Chance } from './odds';
import type { PlanTarget } from './plan-model';
import type { CraftPools } from './pools';
import type { Scenario } from './roll';
import type { Affix, CraftItem, CraftMod, Side } from './types';

/** One way to use a currency. */
export interface Way {
  omens: OmenId[];
  /** Everything it uses up, by name. */
  spent: string[];
  chance: Chance;
  /** For a Forgemark or Bloodvial: the modifier to put it on. */
  mark?: Affix;
  /** What it takes off first: this many of these, at random. */
  loses?: { count: number; among: Affix[] };
}

/** A currency with the omens that help: the plain way first, then each that does better. */
export interface CurrencyWays {
  id: string;
  ways: Way[];
}

export interface Comparison {
  /** The item has the modifier already; the chances are for it without this one. */
  without?: Affix;
  /** Best chance first. */
  currencies: CurrencyWays[];
  /** The ones that can't give it now, by why not. */
  unusable: { ids: string[]; reason: string }[];
  /** Why nothing can. */
  blocked?: string;
}

export const WELL = 'Well of Souls';
/** An omen counts once it's worth more than this: Whittling, say, shifts most chances by next to nothing. */
const WORTH_IT = 1.02;

export function compareWays(pools: CraftPools, hovered: CraftItem, target: PlanTarget): Comparison {
  const wanted = new Set(target.mods);
  const without = hovered.affixes.find((a) => a.mod && wanted.has(a.mod));
  const item = without ? { ...hovered, affixes: hovered.affixes.filter((a) => a !== without) } : hovered;
  const found: Comparison = { ...(without ? { without } : {}), currencies: [], unusable: [] };
  const blocked = whyNothing(item, target.mods, pools);
  if (blocked) return { ...found, blocked };

  const pool = pools.of(item);
  const side = target.mods[0]!.side as Side;
  const lords = new Set(target.mods.flatMap((m) => (m.lord ? [LORD_OMEN[m.lord]] : [])));
  /** What stands in each kind of currency's way, told only when none of the kind works. */
  const problems = new Map<string, { id: string; reason: string }>();
  const working = new Set<string>();

  for (const action of actionsFor(item, pool, wanted)) {
    const kind = action.tab === 'orbs' ? action.label : action.tab;
    const ways: Way[] = [];
    let reason: string | null = null;
    for (const omens of omenSets(action, side, lords)) {
      const ctx: CraftContext = { pool, item, omens };
      const no = action.check(ctx);
      if (no) {
        reason ??= no;
        continue;
      }
      const way = bestWay(action, ctx, wanted);
      const plainer = ways.filter((w) => w.omens.every((o) => omens.has(o)));
      if (way.chance.high > 0 && plainer.every((w) => middle(way.chance) > middle(w.chance) * WORTH_IT)) ways.push(way);
    }
    if (ways.length) {
      working.add(kind);
      found.currencies.push({ id: action.id, ways });
    } else {
      problems.set(kind, { id: action.tab === 'forge' ? 'Forgemarks' : action.id.replace(/^(Greater|Perfect) (?!Essence)/, ''), reason: reason ?? whyNot(item, side, target.mods, !!action.target) });
    }
  }

  const best = ({ ways }: CurrencyWays) => Math.max(...ways.map((w) => middle(w.chance)));
  found.currencies.sort((a, b) => best(b) - best(a));
  for (const [kind, { id, reason }] of problems) {
    if (working.has(kind) || TOO_LATE[item.rarity]?.test(reason)) continue;
    const same = found.unusable.find((u) => u.reason === reason);
    if (same) same.ids.push(id);
    else found.unusable.push({ ids: [id], reason });
  }
  return found;
}

/** The currencies that add modifiers, those that can only give others left out. */
function actionsFor(item: CraftItem, pool: ReturnType<CraftPools['of']>, wanted: ReadonlySet<CraftMod>): CraftAction[] {
  const gives = (mods: readonly CraftMod[]) => mods.some((m) => wanted.has(m));
  const orbs = gives(pool.mods.map((m) => m.mod));
  const bloodforged = gives(pool.bloodforged);
  const well: CraftAction = {
    id: WELL,
    label: WELL,
    tab: 'abyss',
    info: '',
    free: true,
    check: () => null,
    scenarios: (ctx) => [{ chance: 1, item: ctx.item }],
  };
  return [
    ...(orbs ? ORBS.filter((o) => ADDS.has(o.label)) : []),
    ...essenceActions(pool).filter((e) => gives(e.mods)),
    // The best grade last, which is the one named when none works.
    ...(orbs || gives(pool.desecrated) ? (hiddenOn(item) ? [well] : boneActions(item.itemClass)) : []),
    ...forgeActions(pool, item.itemClass).filter((a) => (a.free ? item.affixes.some((m) => m.pending && m !== hiddenOn(item)) : a.id.startsWith('Bloodvial') ? bloodforged : orbs)),
  ];
}

/** The orbs for white and blue items are no news on a rare one. */
const TOO_LATE: Partial<Record<CraftItem['rarity'], RegExp>> = { Magic: /^Only works on Normal items/, Rare: /^Only works on (Normal|Magic)/ };

/** The orbs that add modifiers, by label. */
const ADDS = new Set(['Transmute', 'Augment', 'Regal', 'Alchemy', 'Exalt', 'Chaos']);

/** The omens a currency can be used with, fewest first, without those that only help other modifiers. */
function omenSets(action: CraftAction, side: Side, lords: ReadonlySet<OmenId>): ReadonlySet<OmenId>[] {
  const all: OmenId[] = [...(action.omens ?? []), ...(action.tab === 'abyss' ? (['boneReroll'] as const) : [])];
  const other = side === 'P' ? /Suffix$/ : /Prefix$/;
  const lordOmens = new Set<OmenId>(Object.values(LORD_OMEN));
  let sets: ReadonlySet<OmenId>[] = [new Set()];
  for (const id of all) {
    if (other.test(id) || (lordOmens.has(id) && !lords.has(id))) continue;
    sets = [...sets, ...sets.map((s) => toggleOmen(s, id)).filter((s) => s.size > 0)];
  }
  return sets.sort((a, b) => a.size - b.size);
}

function bestWay(action: CraftAction, ctx: CraftContext, wanted: ReadonlySet<CraftMod>): Way {
  const omens = [...ctx.omens];
  const tries = ctx.omens.has('boneReroll') ? 2 : 1;
  const spent = [...(action.free ? [] : [action.id]), ...omens.map((o) => omen(o).id)];
  const way = (scenarios: Scenario[]): Way => ({ omens, spent, chance: chanceOf(ctx.pool, scenarios, wanted, tries) });
  if (!action.target) {
    const scenarios = action.scenarios!(ctx);
    const gone = scenarios.map((s) => ctx.item.affixes.filter((a) => !s.item.affixes.includes(a)));
    const count = Math.max(...gone.map((g) => g.length));
    return { ...way(scenarios), ...(count ? { loses: { count, among: [...new Set(gone.flat())] } } : {}) };
  }
  // A mark goes where the player wants it: the place with the best chance.
  const bench = forgeActions(ctx.pool, ctx.item.itemClass).find((a) => a.free)!;
  const marks = ctx.item.affixes.filter(action.target).map((mark) => {
    const { item } = action.apply!(ctx, Math.random, mark);
    return { ...way(bench.scenarios!({ ...ctx, item })), mark };
  });
  return marks.reduce((a, b) => (b.chance.high > a.chance.high ? b : a));
}

// ---------- Why not ----------

function whyNothing(item: CraftItem, mods: readonly CraftMod[], pools: CraftPools): string | undefined {
  const locked = item.mirrored ? 'Mirrored' : item.sanctified ? 'Sanctified' : item.corrupted ? 'Corrupted' : undefined;
  if (locked) return `${locked} items can’t be changed.`;
  const level = Math.min(...mods.map((m) => m.level));
  if (level > item.itemLevel) return `It needs item level ${level}, and this one is ${item.itemLevel}. Click the item level to change it.`;
  const has = new Set(pools.of(item).mods.map((m) => m.mod));
  const rune = mods.every((m) => m.rune && !has.has(m)) ? mods[0]!.rune : undefined;
  return rune && `It needs ${rune} in a socket first.`;
}

/** Why a currency that works on the item still can't give the modifier. */
function whyNot(item: CraftItem, side: Side, mods: readonly CraftMod[], swaps: boolean): string {
  const taken = takenGroups(item);
  const same = mods[0]!.groups.some((g) => taken.has(g)) && item.affixes.find((a) => a.mod?.groups.some((g) => mods[0]!.groups.includes(g)));
  if (same) return `“${modText(same.mod!)}” is on it, and an item can’t have both.`;
  const name = side === 'P' ? 'prefix' : 'suffix';
  if (swaps) return `No ${name} it could take the place of.`;
  if (!openSides(item).includes(side)) return `No open ${name}.`;
  return 'It never adds this one.';
}
