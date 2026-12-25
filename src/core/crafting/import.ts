import { parseItem, splitSections } from '../item/parser';
import type { ItemMod, ParsedItem } from '../item/types';
import { lineRanges, modTemplate } from '../mods/mod-db';
import { modBlocks, type ModBlock } from '../mods/tier-check';
import { essenceMods, type CraftPools } from './pools';
import { runeOfLine } from './runes';
import type { Affix, CraftItem, CraftMod, CraftRarity, ItemPool, Side, StatLine } from './types';

export class CraftImportError extends Error {
  override name = 'CraftImportError';
}

/**
 * Turns a copied item into one the simulator can craft on. Meant for the
 * advanced copy (Ctrl+Alt+C), whose headers say which mod every line belongs
 * to; a plain copy works too, with its lines matched up as well as they can be.
 */
export function importItem(pools: CraftPools, text: string): CraftItem {
  const item = parseItem(text);
  if (item.rarity === 'Unique') throw new CraftImportError('Unique items can’t be crafted. Hover a Normal, Magic or Rare one.');
  if (item.rarity !== 'Normal' && item.rarity !== 'Magic' && item.rarity !== 'Rare') {
    throw new CraftImportError('Hover a piece of gear, a jewel, a flask or a charm.');
  }
  if (!item.identified) throw new CraftImportError('Identify the item first: its modifiers are still hidden.');
  const base = findBase(pools, item);
  if (!base) throw new CraftImportError(`The simulator has no modifiers for ${item.itemClass || 'this kind of item'}.`);

  // A plain copy doesn't say which line belongs to which rune, or how many share one: one each, at most.
  const enchants = item.mods
    .filter((m) => m.source === 'enchant' || m.source === 'rune')
    .map((m) => ({ ...statLine(m), ...(m.source === 'rune' ? { rune: runeOfLine(m.text) ?? '' } : {}) }));
  const pool = pools.of({ pool: base.pool, enchants });
  return {
    rarity: item.rarity as CraftRarity,
    ...(item.name ? { name: item.name } : {}),
    base: base.name,
    itemClass: base.itemClass,
    pool: base.pool,
    // Jewels and gear always carry one; 82 is the most a drop gets from a T15 map.
    itemLevel: item.itemLevel ?? 82,
    implicits: item.mods.filter((m) => m.source === 'implicit').map(statLine),
    enchants,
    ...(item.sockets ? { sockets: item.sockets } : {}),
    affixes: item.rarity === 'Normal' ? [] : readAffixes(pools, pool, text, item),
    ...(item.corrupted ? { corrupted: true } : {}),
    ...(item.sanctified ? { sanctified: true } : {}),
    ...(item.mirrored ? { mirrored: true } : {}),
  };
}

/**
 * "24% to Cold Resistance" with a 20-30 roll -> "(20-30)% to Cold Resistance"
 * and [24]. The roll itself, not what quality raises it to: the simulator's
 * other mods are rolls too.
 */
function statLine({ raised, ...shown }: ItemMod): StatLine {
  const mod = raised?.rolled ?? shown;
  if (!mod.ranges) return { line: mod.text, values: [] };
  const values: number[] = [];
  let i = 0;
  const line = mod.text.replace(/(\d),(\d{3})/g, '$1$2').replace(/-?\d+(?:\.\d+)?/g, (n) => {
    const range = mod.ranges![i++];
    if (!range || range.min === range.max) return n;
    values.push(Number(n));
    return `(${range.min}-${range.max})`;
  });
  return { line, values };
}

// ---------- The base ----------

const DEFENCES: [keyof NonNullable<ParsedItem['equipment']>, string][] = [
  ['armour', 'str'],
  ['evasion', 'dex'],
  ['energyShield', 'int'],
];

/** The item's base, or for one newer than the table, its class and defences. */
function findBase(pools: CraftPools, item: ParsedItem): { name: string; itemClass: string; pool: string } | undefined {
  const known = pools.findBase(item.baseType);
  // Only a magic item's name hides its base: any other's is exact, however new.
  if (known) return item.rarity === 'Magic' ? known : { ...known, name: item.baseType };
  const name = item.itemClass.replace(/ /g, '_');
  const kinds = DEFENCES.filter(([field]) => item.equipment?.[field]).map(([, attribute]) => attribute);
  const pool = [name, `${name}_${kinds.join('_')}`, item.itemClass === 'Trap Tools' ? 'Traps' : ''].find((p) => pools.has(p));
  return pool ? { name: item.baseType, itemClass: pools.classOf(pool), pool } : undefined;
}

// ---------- The mods ----------

function readAffixes(pools: CraftPools, pool: ItemPool, text: string, item: ParsedItem): Affix[] {
  const { blocks, advanced } = modBlocks(text, item);
  // Ordinary mods first: they win when an essence gives the same one.
  const own = modTable(pool, () => [...pool.mods.map((m) => m.mod), ...pool.desecrated, ...pool.bloodforged, ...essenceMods(pool).map(([, m]) => m)]);
  // An older item can carry a mod its kind no longer rolls.
  const any = modTable(pools, () => pools.data.mods.filter((m) => m.side !== '-'));
  const found: Affix[] = [];
  for (const block of advanced ? blocks : joinLines(own, blocks)) {
    found.push(readAffix(own, block) ?? readAffix(any, block) ?? unknownAffix(block, found));
  }
  return [...sideOf(found, 'P'), ...sideOf(found, 'S'), ...hiddenAffixes(text, found)];
}

const sideOf = (affixes: Affix[], side: Side) => affixes.filter((a) => a.side === side);

/** Every mod these items can have, by its wording. */
type ModTable = Map<string, CraftMod[]>;

const tables = new WeakMap<object, ModTable>();

function modTable(owner: object, mods: () => Iterable<CraftMod>): ModTable {
  const known = tables.get(owner);
  if (known) return known;
  const table: ModTable = new Map();
  for (const mod of new Set(mods())) {
    const key = mod.lines.map(modTemplate).join('\n');
    table.set(key, [...(table.get(key) ?? []), mod]);
  }
  tables.set(owner, table);
  return table;
}

const lookUp = (table: ModTable, block: ModBlock) => table.get(block.lines.map(modTemplate).join('\n')) ?? [];

/** How far a block's numbers lie outside the mod's ranges: 0 when they all fit. */
function distance(mod: CraftMod, block: ModBlock): number {
  let off = 0;
  mod.lines.forEach((line, i) => {
    lineRanges(line).forEach(([min, max], j) => {
      const value = block.values[i]?.[j] ?? 0;
      off += Math.max(0, min - value, value - max) / Math.max(1, Math.abs(max));
    });
  });
  return off;
}

const flags = (block: ModBlock): Partial<Affix> =>
  block.source === 'crafted' || block.source === 'fractured' || block.source === 'desecrated' ? { [block.source]: true } : {};

const headerSide = (block: ModBlock): Side | undefined => block.type && (block.type === 'Prefix' ? 'P' : 'S');

function readAffix(table: ModTable, block: ModBlock): Affix | undefined {
  const side = headerSide(block);
  const named = (m: CraftMod) => (m.affix === block.affix ? 0 : 1);
  // The one the game's header names, whatever its numbers (a patch can move the
  // ranges, and older items keep their rolls); without a name, the tier whose
  // ranges hold the numbers, the higher where two do.
  const mod = lookUp(table, block)
    .filter((m) => !side || m.side === side)
    .sort((a, b) => named(a) - named(b) || distance(a, block) - distance(b, block) || b.level - a.level)[0];
  if (!mod) return undefined;
  return {
    side: mod.side === 'S' ? 'S' : 'P',
    mod,
    values: rolledValues(mod, block),
    ...flags(block),
    ...(mod.lord ? { desecrated: true } : {}),
  };
}

/** A mod the table lacks keeps its text and its place; a plain copy doesn't say which side that is. */
function unknownAffix(block: ModBlock, found: Affix[]): Affix {
  const prefixes = sideOf(found, 'P').length;
  return { side: headerSide(block) ?? (prefixes < 3 ? 'P' : 'S'), text: block.lines, values: [], ...flags(block) };
}

/** The block's numbers that belong to a range; the mod's fixed numbers are left out. */
function rolledValues(mod: CraftMod, block: ModBlock): number[] {
  return mod.lines.flatMap((line, i) =>
    [...line.matchAll(/\((-?[\d.]+)--?[\d.]+\)|-?\d+(?:\.\d+)?/g)].flatMap((m, j) =>
      m[1] === undefined ? [] : [block.values[i]?.[j] ?? Number(m[1])],
    ),
  );
}

/** A plain copy puts a hybrid mod on two lines: join them when they only make sense together. */
function joinLines(table: ModTable, blocks: ModBlock[]): ModBlock[] {
  const fits = (block: ModBlock) => lookUp(table, block).some((m) => distance(m, block) === 0);
  const out: ModBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i]!;
    const b = blocks[i + 1];
    if (b && a.source === b.source) {
      const pair: ModBlock = { ...a, lines: [...a.lines, ...b.lines], values: [...a.values, ...b.values] };
      if (fits(pair) && (!fits(a) || !fits(b))) {
        out.push(pair);
        i++;
        continue;
      }
    }
    out.push(a);
  }
  return out;
}

/** "Unrevealed Desecrated Suffix": a mod still waiting for the Well of Souls. */
function hiddenAffixes(text: string, found: Affix[]): Affix[] {
  const lines = splitSections(text)
    .flat()
    .filter((l) => /\bunrevealed\b/i.test(l) && !/^[({]/.test(l));
  return lines.map((line) => {
    const side: Side = /suffix/i.test(line) || (!/prefix/i.test(line) && sideOf(found, 'P').length >= 3) ? 'S' : 'P';
    return { side, values: [], desecrated: true, pending: { kind: 'desecrated', minLevel: 0 } };
  });
}
