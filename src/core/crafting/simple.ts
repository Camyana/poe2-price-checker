/**
 * What the simulator's simple view says instead of tiers, weights and
 * currency names: what an orb does in a few words, how good a modifier is,
 * and what a click would do to the item on the screen.
 */
import { essenceActions, FORGEMARKS, hiddenOn, ORBS, type CraftAction, type CraftContext } from './actions';
import { WELL } from './compare';
import { itemKind, modRanges, modText } from './item';
import { odds } from './odds';
import { ADDS_SOCKET, RUNES } from './runes';
import { statLook, type StatLook } from './stat-look';
import type { Affix, CraftMod, CraftRarity, ItemPool, Side } from './types';
import { affixTier, type FamilyRow } from './view';

// ---------- The orbs ----------

export type Effect = 'blue' | 'yellow' | 'add' | 'swap' | 'remove' | 'reroll' | 'lock' | 'corrupt';

/** By the orb's label: what it does in two or three words, and the kind of change. */
export const VERBS: Record<string, [string, Effect]> = {
  Transmute: ['Make it blue', 'blue'],
  Augment: ['Add a stat', 'add'],
  Alchemy: ['Make it yellow', 'yellow'],
  Regal: ['Make it yellow', 'yellow'],
  Exalt: ['Add a stat', 'add'],
  Chaos: ['Swap a stat', 'swap'],
  Annul: ['Remove a stat', 'remove'],
  Fracture: ['Lock a stat', 'lock'],
  Divine: ['New numbers', 'reroll'],
  Vaal: ['Corrupt it', 'corrupt'],
};

const BONE = /(bone|rib|cranium|vertebrae)$/i;

/** In two or three words, for any currency a path can use on this kind of item. */
export function verbOf(id: string, pool: ItemPool): string {
  const orb = ORBS.find((o) => o.id === id);
  if (orb) return VERBS[orb.label]![0];
  if (id === WELL) return 'Reveal it';
  if (id === ADDS_SOCKET) return 'Add a socket';
  if (RUNES.some((r) => r.id === id)) return 'Put it in a socket';
  if (BONE.test(id)) return 'Add a hidden stat';
  if (FORGEMARKS.some(([, ids]) => ids.includes(id))) return 'Reforge a stat';
  const essence = essenceActions(pool).find((e) => e.id === id);
  return essence ? `Add ${statLook(essence.mod).name}` : 'Use it';
}

/** The orbs under the item they're for: crafting goes from white to blue to yellow. */
export const ORB_ROWS: [CraftRarity | 'Any', string, string[]][] = [
  ['Normal', 'White item', ['Transmute', 'Alchemy']],
  ['Magic', 'Blue item', ['Augment', 'Regal']],
  ['Rare', 'Yellow item', ['Exalt', 'Chaos', 'Annul', 'Fracture']],
  ['Any', 'Any item', ['Divine', 'Vaal']],
];

/** What a click would do to the item. */
export interface Outlook {
  effect: Effect;
  /** How many modifiers it adds. */
  adds: number;
  /** The sides a new one can land on. */
  sides: Side[];
  /** The modifiers it may take off or lock, with the chance of each; for new numbers, those that change. */
  touches: Map<Affix, number>;
  /** The chance of each modifier it can add. */
  chances: Map<CraftMod, number>;
}

const SIDES = ['P', 'S'] as const;
const varies = (a: Affix) => !a.fractured && !!a.mod && modRanges(a.mod).some((r) => r.max > r.min);

export function outlook(action: CraftAction, ctx: CraftContext): Outlook {
  const effect = VERBS[action.label]?.[1] ?? 'add';
  const { item, pool } = ctx;
  const none: Outlook = { effect, adds: 0, sides: [], touches: new Map(), chances: new Map() };
  if (action.check(ctx)) return none;
  if (effect === 'reroll') return { ...none, touches: new Map(item.affixes.filter(varies).map((a) => [a, 1])) };
  if (effect === 'lock') {
    // Tried rather than told again here: whichever it can pick is as likely as the others.
    const can = item.affixes.filter((a) => !a.fractured && !a.desecrated && !a.pending);
    return { ...none, touches: new Map(can.map((a) => [a, 1 / can.length])) };
  }
  if (!action.scenarios) return none;
  const scenarios = action.scenarios(ctx);
  const touches = new Map<Affix, number>();
  for (const { chance, item: after } of scenarios) for (const a of item.affixes) if (!after.affixes.includes(a)) touches.set(a, (touches.get(a) ?? 0) + chance);
  const chances = odds(pool, scenarios);
  const lands = (side: Side) => [...chances].some(([mod, p]) => p > 0 && mod.side === side) || scenarios.some((s) => hiddenOn(s.item)?.side === side);
  return {
    effect,
    adds: Math.max(0, ...scenarios.map((s) => s.add?.count ?? s.draws?.length ?? (hiddenOn(s.item) ? 1 : 0))),
    sides: SIDES.filter(lands),
    touches,
    chances,
  };
}

// ---------- How good a modifier is ----------

export const MOST_PIPS = 5;

/** 1 to 5 by its tier, the best tier being 5; undefined for a modifier without tiers. */
export function pips(pool: ItemPool, affix: Affix): number | undefined {
  const tier = affixTier(pool, affix);
  if (tier === undefined) return undefined;
  const { length } = pool.families.find((f) => f.tiers.some((t) => t.mod === affix.mod))!.tiers;
  return tier === 1 ? MOST_PIPS : Math.max(1, Math.min(MOST_PIPS - 1, Math.round(MOST_PIPS * (1 - (tier - 1) / (length - 1)))));
}

export type Grade = 'any' | 'good' | 'best';
export const GRADES: [Grade, string][] = [
  ['any', 'Any'],
  ['good', 'Good'],
  ['best', 'Best'],
];

/** The worst tier that will do for each grade, of those the item's level allows. Grades that come to the same tier are left out. */
export function gradeMods({ tiers }: Pick<FamilyRow, 'tiers'>): Partial<Record<Grade, CraftMod>> {
  const can = tiers.filter((t) => !t.tooHigh).map((t) => t.mod);
  const last = can.length - 1;
  if (last < 0) return {};
  return {
    best: can[0]!,
    ...(last > 1 ? { good: can[Math.round(last / 3)]! } : {}),
    ...(last > 0 ? { any: can[last]! } : {}),
  };
}

/** The grade a tier is nearest to, from above: a T2 that isn't any grade's own tier is better than Good. */
export function gradeOf(row: Pick<FamilyRow, 'tiers'>, mod: CraftMod): Grade {
  const grades = gradeMods(row);
  const at = (m: CraftMod | undefined) => row.tiers.findIndex((t) => t.mod === m);
  const here = at(mod);
  if (here <= at(grades.best)) return 'best';
  if (grades.good && here <= at(grades.good)) return 'good';
  return grades.any ? 'any' : 'best';
}

/** The tier a stat is asked for at first: Good, or the best there is of a stat with few tiers. */
export const usualGrade = (row: Pick<FamilyRow, 'tiers'>): CraftMod | undefined => {
  const { good, best } = gradeMods(row);
  return good ?? best;
};

/** The least a tier gives: "30%+", "+80", "12 to 19". Empty for a modifier without a number. */
export function leastOf(mod: Pick<CraftMod, 'lines'>): string {
  const [line = ''] = mod.lines;
  const low = modText({ lines: [line] }).replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a: string, b: string) => String(Math.min(Number(a), Number(b))));
  const pair = /^Adds ([\d.]+) to ([\d.]+)/.exec(low);
  if (pair) return `${pair[1]} to ${pair[2]}+`;
  const one = /([+-]?)([\d.]+)(%?)/.exec(low);
  return one ? `${one[1] === '-' ? '-' : ''}${one[2]}${one[3]}+` : '';
}

// ---------- What to ask for ----------

const RESISTS = ['Fire Resistance', 'Cold Resistance', 'Lightning Resistance'];
const DEFENCES = ['% Armour and Energy Shield', '% Armour and Evasion', '% Evasion and Energy Shield', '% Armour', '% Evasion', '% Energy Shield'];
const LEVELS = ['Spell Levels', 'Melee Levels', 'Projectile Levels', 'Minion Levels'];

/** Stats that most characters are glad of on a kind of item, best known first: our own pick, to give a new player a start. */
const GOOD: Record<string, string[]> = {
  Boots: ['Movement Speed', 'Life', ...RESISTS, 'Chaos Resistance'],
  Gloves: ['Attack Speed', 'Life', 'Critical Damage Bonus', ...RESISTS],
  Helmet: ['Life', ...DEFENCES, ...RESISTS, 'Rarity of Items found'],
  'Body Armour': ['Life', ...DEFENCES, 'Spirit', ...RESISTS],
  Ring: ['Life', 'All Elemental Resistances', ...RESISTS, 'Rarity of Items found'],
  Amulet: ['Life', 'Spirit', ...LEVELS, 'All Elemental Resistances'],
  Belt: ['Life', ...RESISTS, 'Stun Threshold', 'Chaos Resistance'],
  Quiver: ['Projectile Levels', 'Attack Speed', 'Critical Hit Chance for Attacks', 'Critical Damage Bonus for Attack Damage', 'Damage with Bow Skills'],
  Focus: ['Spell Levels', 'Spell Damage', 'Cast Speed', ...DEFENCES, 'Life', 'Mana'],
};
const SHIELD = ['Life', ...DEFENCES, 'Block Chance', ...RESISTS];
const MARTIAL = ['% Physical Damage', 'Added Physical Damage', 'Attack Speed', 'Critical Hit Chance', 'Critical Damage Bonus', ...LEVELS.slice(1, 3)];
const CASTER = ['Spell Levels', 'Spell Damage', 'More Spell Damage', 'Cast Speed', 'Critical Hit Chance for Spells', 'Mana', 'Minion Levels', '% Spirit'];
const CASTERS = new Set(['Wand', 'Staff', 'Sceptre']);
const MOST_PICKS = 6;

/** The rows of a list to show first, in order. */
export function goodPicks<T>(itemClass: string, rows: readonly T[], lookOf: (row: T) => Pick<StatLook, 'name'>): T[] {
  const kind = itemKind(itemClass);
  const names = GOOD[itemClass] ?? (kind === 'weapon' ? (CASTERS.has(itemClass) ? CASTER : MARTIAL) : kind === 'armour' ? SHIELD : []);
  return names.flatMap((name) => rows.filter((r) => lookOf(r).name === name)).slice(0, MOST_PICKS);
}
