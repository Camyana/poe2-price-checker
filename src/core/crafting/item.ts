import type { Affix, CraftItem, CraftMod, CraftRarity, Random, Side, StatLine } from './types';

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

export interface ModRange {
  min: number;
  max: number;
  decimals: number;
}

/** The ranges a mod rolls, over all its lines, in order. */
export function modRanges(mod: Pick<CraftMod, 'lines'>): ModRange[] {
  return mod.lines.flatMap((line) =>
    [...line.matchAll(RANGE)].map((m) => {
      const a = Number(m[1]);
      const b = Number(m[2]);
      return { min: Math.min(a, b), max: Math.max(a, b), decimals: m[2]!.split('.')[1]?.length ?? 0 };
    }),
  );
}

export function rollValues(mod: Pick<CraftMod, 'lines'>, random: Random): number[] {
  return modRanges(mod).map(({ min, max, decimals }) => {
    const step = 10 ** decimals;
    const steps = Math.round((max - min) * step);
    return Math.round(min * step + Math.floor(random() * (steps + 1))) / step;
  });
}

export function rollAffix(mod: CraftMod, random: Random, extra: Partial<Affix> = {}): Affix {
  return { side: mod.side === 'S' ? 'S' : 'P', mod, values: rollValues(mod, random), ...extra };
}

/** A line as the item shows it: its text, and where its rolls lie when they can vary. */
export interface ShownLine {
  text: string;
  /** "(5-8)", or "(1-3) (55-60)" for a line with two rolls. */
  range?: string;
}

/** Fills in each line's ranges with the rolled values. */
export function shownLines(lines: string[], values: number[]): ShownLine[] {
  let next = 0;
  return lines.map((line) => {
    const ranges: string[] = [];
    const text = line.replace(RANGE, (_, min: string, max: string) => {
      ranges.push(`(${Number(min)}-${Number(max)})`);
      return String(values[next++] ?? Number(min));
    });
    return ranges.length ? { text, range: ranges.join(' ') } : { text };
  });
}

export function affixLines(affix: Affix): ShownLine[] {
  if (affix.pending) {
    const { kind, lord } = affix.pending;
    const side = affix.side === 'P' ? 'prefix' : 'suffix';
    if (kind === 'desecrated') return [{ text: `Unrevealed desecrated ${side}${lord ? ` (${lord})` : ''}` }];
    return [{ text: `${kind === 'bloodmark' ? 'Bloodmark' : 'Forgemark'} (${side})` }];
  }
  if (!affix.mod) return (affix.text ?? []).map((text) => ({ text }));
  return shownLines(affix.mod.lines, affix.values);
}

/** A mod's lines for a list, with its ranges written the way the game does. */
export function modText(mod: Pick<CraftMod, 'lines'>): string {
  return mod.lines.join(' / ').replace(RANGE, (_, min: string, max: string) => `(${Number(min)}-${Number(max)})`);
}

// ---------- Limits ----------

const EXTRA_AFFIX = /([+-]\d+) (Prefix|Suffix) Modifiers? allowed/i;
const FLASKS = new Set(['LifeFlask', 'ManaFlask', 'UtilityFlask']);

/** How many prefixes and suffixes the item can hold at a rarity. */
export function affixLimits(item: CraftItem, rarity: CraftRarity = item.rarity): Record<Side, number> {
  const usual = rarity === 'Normal' ? 0 : rarity === 'Magic' ? 1 : item.itemClass === 'Jewel' ? 2 : 3;
  const limits = { P: usual, S: usual };
  if (rarity !== 'Rare') return limits;
  // "+1 Prefix Modifier allowed" and the like, on a few bases and mods.
  const lines = [...[...item.implicits, ...item.enchants].flatMap((s) => shownLines([s.line], s.values)), ...item.affixes.flatMap(affixLines)];
  for (const { text } of lines) {
    const m = EXTRA_AFFIX.exec(text);
    if (m) limits[m[2]!.toLowerCase() === 'prefix' ? 'P' : 'S'] += Number(m[1]);
  }
  return limits;
}

export function countSide(item: CraftItem, side: Side): number {
  return item.affixes.filter((a) => a.side === side).length;
}

export function openSides(item: CraftItem, rarity: CraftRarity = item.rarity): Side[] {
  const limits = affixLimits(item, rarity);
  return (['P', 'S'] as const).filter((side) => countSide(item, side) < limits[side]);
}

/** Flasks and charms stop at Magic. */
export function magicOnly(item: CraftItem): boolean {
  return FLASKS.has(item.itemClass);
}

/** The mod families already on the item, leaving out one of its mods if asked. */
export function takenGroups(item: CraftItem, without?: Affix): Set<string> {
  return new Set(item.affixes.flatMap((a) => (a === without ? [] : (a.mod?.groups ?? []))));
}

/** Prefixes first, as the game lists them; the order within a side stays. */
export function sortAffixes(affixes: Affix[]): Affix[] {
  return [...affixes.filter((a) => a.side === 'P'), ...affixes.filter((a) => a.side === 'S')];
}

/** The same base with nothing on it, ready to craft from the start. */
export function blankItem(item: CraftItem): CraftItem {
  return {
    rarity: 'Normal',
    base: item.base,
    itemClass: item.itemClass,
    pool: item.pool,
    itemLevel: item.itemLevel,
    implicits: item.implicits,
    enchants: [],
    ...(item.sockets ? { sockets: item.sockets } : {}),
    affixes: [],
  };
}

// ---------- Kinds of item ----------

export type ItemKind = 'weapon' | 'quiver' | 'armour' | 'ring' | 'amulet' | 'belt' | 'jewel' | 'flask';

const ARMOUR = new Set(['Body Armour', 'Boots', 'Gloves', 'Helmet', 'Buckler', 'CrestShield', 'TowerShield', 'Targe', 'Focus']);

export function itemKind(itemClass: string): ItemKind {
  if (FLASKS.has(itemClass)) return 'flask';
  if (ARMOUR.has(itemClass)) return 'armour';
  switch (itemClass) {
    case 'Quiver':
    case 'Ring':
    case 'Amulet':
    case 'Belt':
    case 'Jewel':
      return itemClass.toLowerCase() as ItemKind;
    default:
      return 'weapon';
  }
}
