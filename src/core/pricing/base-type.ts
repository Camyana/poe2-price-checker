import type { ParsedItem } from '../item/types';
import type { BaseTypeToggle } from './types';

/**
 * The base type as a filter. A check searches the item's own base, but the
 * same stats on another base of the same kind can sell for a lot less or a
 * lot more (2026-12-20: a rare Wyrmscale Coat with 2,170 evasion and 86%
 * resistances, Wyrmscale Coats asked 2-4 div, Slipstrike Vests with the
 * same stats 1-2 div), so the player can switch the base off and search
 * every base of the kind: the trade site's item category.
 *
 * Exiled Exchange 2 offers the same choice (its "searchRelaxed" category
 * search); its category ids are the trade site's own, as used here.
 */

/** Item Class, as the game copies it, to the trade site's category id and name. */
const CATEGORIES: [RegExp, string, string][] = [
  [/^Body Armours?$/i, 'armour.chest', 'Body Armour'],
  [/^Helmets?$/i, 'armour.helmet', 'Helmet'],
  [/^Gloves$/i, 'armour.gloves', 'Gloves'],
  [/^Boots$/i, 'armour.boots', 'Boots'],
  [/^Quivers?$/i, 'armour.quiver', 'Quiver'],
  [/^Tower Shields?$/i, 'armour.towershield', 'Tower Shield'],
  [/^Targes?$/i, 'armour.targe', 'Targe'],
  [/^Crest Shields?$/i, 'armour.crestshield', 'Crest Shield'],
  [/^Bucklers?$/i, 'armour.buckler', 'Buckler'],
  // A plain "Shields" class doesn't say which kind: any shield.
  [/^Shields?$/i, 'armour.shield', 'Shield'],
  [/^(Foci|Focus)$/i, 'armour.focus', 'Focus'],
  [/^Amulets?$/i, 'accessory.amulet', 'Amulet'],
  [/^Rings?$/i, 'accessory.ring', 'Ring'],
  [/^Belts?$/i, 'accessory.belt', 'Belt'],
  [/^Claws?$/i, 'weapon.claw', 'Claw'],
  [/^Daggers?$/i, 'weapon.dagger', 'Dagger'],
  [/^One Hand(ed)? Swords?$/i, 'weapon.onesword', 'One-Handed Sword'],
  [/^One Hand(ed)? Axes?$/i, 'weapon.oneaxe', 'One-Handed Axe'],
  [/^One Hand(ed)? Maces?$/i, 'weapon.onemace', 'One-Handed Mace'],
  [/^Spears?$/i, 'weapon.spear', 'Spear'],
  [/^Flails?$/i, 'weapon.flail', 'Flail'],
  [/^Two Hand(ed)? Swords?$/i, 'weapon.twosword', 'Two-Handed Sword'],
  [/^Two Hand(ed)? Axes?$/i, 'weapon.twoaxe', 'Two-Handed Axe'],
  [/^Two Hand(ed)? Maces?$/i, 'weapon.twomace', 'Two-Handed Mace'],
  [/^(Quarterstaves|Quarterstaff|Warstaves)$/i, 'weapon.warstaff', 'Quarterstaff'],
  [/^Talismans?$/i, 'weapon.talisman', 'Talisman'],
  [/^Bows?$/i, 'weapon.bow', 'Bow'],
  [/^Crossbows?$/i, 'weapon.crossbow', 'Crossbow'],
  [/^Wands?$/i, 'weapon.wand', 'Wand'],
  [/^Sceptres?$/i, 'weapon.sceptre', 'Sceptre'],
  [/^(Staves|Staff)$/i, 'weapon.staff', 'Staff'],
  // The game's list says "Traps"; a copied item has also shown "Trap Tools".
  [/^(Traps?|Trap Tools?)$/i, 'weapon.trap', 'Trap'],
  [/^Fishing Rods?$/i, 'weapon.rod', 'Fishing Rod'],
  [/^Jewels?$/i, 'jewel', 'Jewel'],
  [/^Life Flasks?$/i, 'flask.life', 'Life Flask'],
  [/^Mana Flasks?$/i, 'flask.mana', 'Mana Flask'],
  [/^Charms?$/i, 'flask.charm', 'Charm'],
];

/** The trade site's category for an Item Class ("Body Armours": armour.chest, "Body Armour"). */
export function itemCategory(itemClass: string): { id: string; label: string } | undefined {
  const cls = itemClass.trim();
  const found = CATEGORIES.find(([pattern]) => pattern.test(cls));
  return found ? { id: found[1], label: found[2] } : undefined;
}

/**
 * The Base Type line for normal, magic and rare gear whose kind the trade
 * site has a category for. Starts on: the item's own base, as before.
 * A unique is pinned by its name, so it gets none.
 */
export function baseTypeFilter(item: Pick<ParsedItem, 'rarity' | 'itemClass'>): BaseTypeToggle | undefined {
  if (!['Normal', 'Magic', 'Rare'].includes(item.rarity)) return undefined;
  const category = itemCategory(item.itemClass);
  if (!category) return undefined;
  return { enabled: true, category: category.id, categoryLabel: category.label };
}
