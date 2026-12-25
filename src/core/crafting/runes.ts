/**
 * The runes that change what can be crafted on an item, and the sockets they
 * go in. Six let modifiers roll that the item can't have otherwise (those are
 * in craft-data.json, added by scripts/game-additions.mjs), one gives room for
 * a suffix more and one for a second crafted modifier.
 *
 * Texts and rules from the game's item table (1.0.1). Left out: the ones that
 * turn elemental modifiers into others (Aldur's), as they change what a
 * modifier says and not which can roll.
 */
import type { Affix, CraftItem, CraftMod, ItemPool, StatLine } from './types';

export interface CraftRune {
  /** Its name in game. */
  id: string;
  label: string;
  /** What it says on the item it's in. */
  line: string;
  /** Other runes can take its place in the socket, once it has done its work. */
  replaceable?: boolean;
}

export const EXTRA_SUFFIX = "Serle's Triumph";
export const EXTRA_CRAFTED = "Astrid's Creativity";
export const ADDS_SOCKET = "Artificer's Orb";

export const RUNES: CraftRune[] = [
  { id: "Vorana's Carnage", label: 'Berserking', line: 'Can roll Berserking modifiers' },
  { id: "Uhtred's Sidereus", label: 'Chronomancy', line: 'Can roll Chronomancy modifiers' },
  { id: "Katla's Gloom", label: 'Decay', line: 'Can roll Decay modifiers' },
  { id: "Kolr's Hunt", label: 'Marksman', line: 'Can roll Marksman modifiers' },
  { id: "Medved's Tending", label: 'Soul', line: 'Can roll Soul modifiers' },
  { id: "Thrud's Might", label: 'Destruction', line: 'Can roll Destruction modifiers' },
  { id: EXTRA_SUFFIX, label: '+1 suffix', line: '+1 Suffix Modifier allowed' },
  { id: EXTRA_CRAFTED, label: '+1 crafted', line: 'Can have 1 additional Crafted Modifier', replaceable: true },
];

const BY_NAME = new Map(RUNES.map((r) => [r.id, r]));

/** The rune a line on an item comes from. */
export const runeOfLine = (line: string): string | undefined => RUNES.find((r) => r.line === line)?.id;

/** The crafting runes in an item, in the order of RUNES. */
export function runesOn(item: Pick<CraftItem, 'enchants'>): string[] {
  const names = new Set(item.enchants.map((e) => e.rune));
  return RUNES.filter((r) => names.has(r.id)).map((r) => r.id);
}

// ---------- Sockets ----------

/**
 * How many sockets an Artificer's Orb can bring a kind of item to, by class
 * and by the few bases with a number of their own (the same as the price
 * check's core/pricing/sockets.ts, which goes by the game's plural names).
 */
const TWO = new Set(['Body Armour', 'Two Hand Axe', 'Two Hand Mace', 'Two Hand Sword', 'Bow', 'Crossbow', 'Warstaff', 'Staff', 'Talisman', 'TrapTool']);
const NONE = new Set(['Ring', 'Amulet', 'Belt', 'Quiver', 'Jewel', 'LifeFlask', 'ManaFlask', 'UtilityFlask']);
const OWN: Record<string, number> = { 'Grasping Ring': 1, 'Corona Amulet': 1, 'Stalking Belt': 1 };

export function usualSockets(item: Pick<CraftItem, 'base' | 'itemClass'>): number {
  return OWN[item.base] ?? (NONE.has(item.itemClass) ? 0 : TWO.has(item.itemClass) ? 2 : 1);
}

/** The sockets on the item now. The bases with a number of their own come with it. */
export const socketsOf = (item: CraftItem): number => item.sockets ?? OWN[item.base] ?? 0;

/** The most it can have: an Exceptional base or a corruption goes one past the usual. */
export const mostSockets = (item: CraftItem): number => Math.max(usualSockets(item), socketsOf(item));

const isRune = (line: StatLine): boolean => line.rune !== undefined;
/** Anything but the runes that stay for good can make way for another. */
const stays = (line: StatLine): boolean => {
  const rune = line.rune ? BY_NAME.get(line.rune) : undefined;
  return !!rune && !rune.replaceable;
};

/** Sockets with nothing in them. */
export const emptySockets = (item: CraftItem): number => Math.max(0, socketsOf(item) - item.enchants.filter(isRune).length);

/** What a rune would take the place of when no socket is empty. */
const makesWay = (item: CraftItem): StatLine | undefined =>
  emptySockets(item) ? undefined : item.enchants.find((e) => isRune(e) && !stays(e));

/** Whether a rune can go in as the item is: into an empty socket, or over one that can be replaced. */
export const roomForRune = (item: CraftItem): boolean => emptySockets(item) > 0 || !!makesWay(item);

/** How many runes that stay the item can still take, with the sockets it could get. */
export function runeRoom(item: CraftItem): number {
  return mostSockets(item) - item.enchants.filter(stays).length;
}

/** Puts a rune in. The one it takes the place of, if any, is returned too. */
export function socketRune(item: CraftItem, id: string): { item: CraftItem; gone?: StatLine } {
  const gone = makesWay(item);
  const line: StatLine = { line: BY_NAME.get(id)!.line, values: [], rune: id };
  return { item: { ...item, enchants: [...item.enchants.filter((e) => e !== gone), line] }, ...(gone ? { gone } : {}) };
}

// ---------- What they allow ----------

const EXTRA_CRAFT = /Can have (\d+) additional Crafted Modifier/i;

/** How many crafted modifiers (essences and alloys) an item can have. */
export function craftedLimit(item: Pick<CraftItem, 'enchants'>): number {
  return item.enchants.reduce((most, { line }) => most + Number(EXTRA_CRAFT.exec(line)?.[1] ?? 0), 1);
}

/** Why another crafted modifier can't go on, or null. */
export function noMoreCrafted(item: CraftItem, affixes: readonly Affix[] = item.affixes): string | null {
  const now = affixes.filter((a) => a.crafted).length;
  if (now < craftedLimit(item)) return null;
  return now > 1 ? 'It already has two crafted modifiers.' : 'It already has a crafted modifier.';
}

/** The runes that do something for a kind of item: the ones with modifiers for it, and the two for every kind with sockets. */
export function runesFor(pool: ItemPool, item: Pick<CraftItem, 'base' | 'itemClass'>): CraftRune[] {
  if (!usualSockets(item)) return [];
  return RUNES.filter((r) => pool.runes.has(r.id) || r.id === EXTRA_SUFFIX || (r.id === EXTRA_CRAFTED && pool.essences.size > 0));
}

/** Modifiers only essences and alloys give, never an orb or the Well of Souls. */
const craftedOnly = (pool: ItemPool, mod: CraftMod) =>
  !mod.rune && !pool.mods.some((m) => m.mod === mod) && !pool.desecrated.includes(mod);

/** The usual number of suffixes, which a rune can raise. */
const SUFFIXES = 3;

/** The runes an item needs before it can have these modifiers together. */
export function runesNeeded(pool: ItemPool, mods: readonly CraftMod[], suffixes = SUFFIXES): string[] {
  const needed = new Set(mods.map((m) => m.rune).filter((r) => r !== undefined));
  if (mods.filter((m) => m.side === 'S').length > suffixes) needed.add(EXTRA_SUFFIX);
  if (mods.filter((m) => craftedOnly(pool, m)).length > 1) needed.add(EXTRA_CRAFTED);
  return RUNES.filter((r) => needed.has(r.id)).map((r) => r.id);
}
