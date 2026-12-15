import { toTemplate } from '../trade/stat-index';

/**
 * Which mod lines are local: they change the item's own numbers rather than
 * the character's, and the trade site lists them as separate "(Local)" stats.
 * Searching one as the global stat finds nothing (Cam's Clockwork Trap,
 * 2026-12-14: "+126 to Accuracy Rating" searched as global accuracy).
 *
 * The site has "(Local)" stats for accuracy, attack speed, flat and % armour
 * and evasion, flat energy shield, and block. On a weapon its accuracy, attack
 * speed and block are local; on armour its defences and block are, while
 * accuracy and attack speed there (helmets, gloves) are global.
 */
const WEAPONS = /(Maces|Quarterstaves|Bows|Crossbows|Spears|Flails|Claws|Daggers|Swords|Axes|Wands|Staves|Sceptres|Talismans|Trap Tools)$/i;
// The game names some classes by kind: "Item Class: Tower Shields" (Cam's
// Redblade Banner, 2026-12-14), so a class only has to end in one of these.
const ARMOUR = /(^|\s)(Helmets|Body Armours|Gloves|Boots|Shields|Bucklers|Foci)$/i;

const WEAPON_LOCAL = /^\+?# to accuracy rating$|^#% (increased|reduced) (attack speed|block chance)$/;
const ARMOUR_LOCAL = /^\+?# to (armour|evasion rating|maximum energy shield)$|^#% (increased|reduced) (armour|evasion rating|block chance)$/;

export function isLocalLine(itemClass: string, text: string): boolean {
  const template = toTemplate(text);
  if (WEAPONS.test(itemClass)) return WEAPON_LOCAL.test(template);
  if (ARMOUR.test(itemClass)) return ARMOUR_LOCAL.test(template);
  return false;
}
