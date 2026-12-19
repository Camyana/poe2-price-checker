import { toTemplate } from '../trade/stat-index';

/**
 * Which mod lines are local: they change the item's own numbers rather than
 * the character's, and the trade site lists them as separate "(Local)" stats.
 * Searching one as the global stat finds nothing (a Clockwork Trap,
 * 2026-12-14: "+126 to Accuracy Rating" searched as global accuracy).
 *
 * The site has "(Local)" stats for accuracy, attack speed, flat and % armour
 * and evasion, flat energy shield, and block. On a weapon its accuracy, attack
 * speed and block are local; on armour its defences and block are, while
 * accuracy and attack speed there (helmets, gloves) are global.
 *
 * "#% increased Critical Hit Chance" on an attack weapon is local too: it
 * raises the weapon's own crit (Nebuloch, 2026-12-18: 40% turns the hammer's
 * 5% into 7%). The site keeps it as a separate stat with the same words (see
 * LOCAL_TWINS in trade/stat-index.ts). Wands, staves and sceptres have no
 * attack crit of their own, so theirs stays global.
 */
// The game's item class list (RePoE PoE2 item_classes, 2026-12-19) names
// trap tools "Traps"; a copy has also shown "Trap Tools", so both count.
const WEAPONS = /(Maces|Quarterstaves|Bows|Crossbows|Spears|Flails|Claws|Daggers|Swords|Axes|Wands|Staves|Sceptres|Talismans|Trap Tools|Traps)$/i;
// The game names some classes by kind: "Item Class: Tower Shields" (a
// Redblade Banner, 2026-12-14), so a class only has to end in one of these.
// Targes are shields of their own class (1.0, with Tower and Crest Shields
// and Bucklers): without them a targe's armour searched as the global stat.
const ARMOUR = /(^|\s)(Helmets|Body Armours|Gloves|Boots|Shields|Bucklers|Targes|Foci)$/i;

const SPELL_WEAPONS = /(^|\s)(Wands|Staves|Sceptres)$/i;

const WEAPON_LOCAL = /^\+?# to accuracy rating$|^#% (increased|reduced) (attack speed|block chance)$/;
const ATTACK_WEAPON_LOCAL = /^#% (increased|reduced) critical hit chance$/;
const ARMOUR_LOCAL = /^\+?# to (armour|evasion rating|maximum energy shield)$|^#% (increased|reduced) (armour|evasion rating|block chance)$/;

export function isLocalLine(itemClass: string, text: string): boolean {
  const template = toTemplate(text);
  if (WEAPONS.test(itemClass)) {
    return WEAPON_LOCAL.test(template) || (!SPELL_WEAPONS.test(itemClass) && ATTACK_WEAPON_LOCAL.test(template));
  }
  if (ARMOUR.test(itemClass)) return ARMOUR_LOCAL.test(template);
  return false;
}
