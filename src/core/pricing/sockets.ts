import type { ParsedItem } from '../item/types';
import type { Range } from '../trade/types';
import type { Toggle } from './types';

/**
 * Rune (augment) sockets on gear. An Artificer's Orb adds them, up to how
 * many the kind of item takes; corruption can add one more. So the count
 * only sets the price when it can't be changed any more, or when it is past
 * what the kind normally takes (Exiled Exchange 2 decides the same way;
 * its counts per kind are used here, Dec 2026).
 */

const TWO_SOCKETS = new Set([
  'Body Armours',
  'Two Hand Axes',
  'Two Hand Maces',
  'Two Hand Swords',
  'Bows',
  'Crossbows',
  'Quarterstaves',
  'Staves',
  'Talismans',
  'Traps',
]);

const ONE_SOCKET = new Set([
  'Helmets',
  'Gloves',
  'Boots',
  'One Hand Axes',
  'One Hand Maces',
  'One Hand Swords',
  'Claws',
  'Daggers',
  'Spears',
  'Flails',
  'Sceptres',
  'Wands',
  'Foci',
  'Bucklers',
  'Shields',
]);

/** Uniques and bases that take their own number, whatever their kind. */
const OWN_COUNT: Record<string, number> = {
  "Atziri's Splendour": 6,
  "Runeseeker's Call": 5,
  Greymake: 4,
  'Morior Invictus': 4,
  'The Bringer of Rain': 4,
  "Serle's Grit": 3,
  'Darkness Enthroned': 2,
  "Mahuxotl's Machination": 2,
  'Grasping Ring': 1,
  'Corona Amulet': 1,
  'Stalking Belt': 1,
};

/** How many sockets this kind of item takes before corruption adds one. */
export function normalSockets(item: Pick<ParsedItem, 'itemClass' | 'baseType' | 'name' | 'rarity'>): number {
  const own = (item.rarity === 'Unique' && item.name ? OWN_COUNT[item.name] : undefined) ?? OWN_COUNT[item.baseType];
  if (own !== undefined) return own;
  if (TWO_SOCKETS.has(item.itemClass)) return 2;
  if (ONE_SOCKET.has(item.itemClass)) return 1;
  return 0;
}

/**
 * The search's "Sockets" line for gear with sockets: this many and up. On
 * when the item can't be changed any more (corrupted, mirrored, sanctified)
 * or has more than its kind takes; off otherwise, for the player to switch on.
 */
export function socketFilter(item: ParsedItem): Toggle<Range> | undefined {
  if (!item.sockets) return undefined;
  const locked = item.corrupted || item.mirrored || !!item.sanctified || !!item.unmodifiable;
  const extra = item.sockets > normalSockets(item);
  return { enabled: locked || extra, value: { min: item.sockets } };
}
