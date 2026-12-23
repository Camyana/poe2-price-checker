import type { ParsedItem } from '../item/types';
import { bundledModDatabase } from '../mods/load';
import type { ModDatabase } from '../mods/mod-db';
import { checkTiers } from '../mods/tier-check';
import type { ModTierRow } from '../mods/types';

/**
 * Which of an item's mods are worth searching on.
 *
 * A rare's price comes from a few good rolls. Filtering on its filler too
 * (light radius, stun threshold, a low life roll) only narrows the search to
 * items that happen to share that filler, so the overlay starts those
 * filters switched off and the good ones switched on.
 *
 * Each mod gets a score: its mod level against the level of the best tier
 * this base can roll for that stat (the mod table the tier checker uses).
 * 1 is the top tier; a +82 life roll on a ring (mod level 38 of 54) scores
 * 0.70. A mod is pre-selected when its stat is worth something and the score
 * reaches that stat's bar. Comparing against the base keeps it fair across
 * slots: 120 life is the top tier on boots but a middling roll on a body
 * armour.
 */

/** How much a stat matters to an item's price. */
export type StatWorth = 'key' | 'normal' | 'minor';

/** The score a mod needs to start switched on. */
export const WORTH_BAR: Record<StatWorth, number> = {
  /** Life, resistances, skill levels, spirit, speed, weapon damage: from roughly the top third of tiers. */
  key: 0.7,
  /** Anything else the base can roll: only the top tier or two. */
  normal: 0.8,
  /** Filler: never pre-selected, whatever the tier. */
  minor: Number.POSITIVE_INFINITY,
};

/** Two mid rolls of a stat (each at least this score) make a total worth searching, e.g. three 30% resistances. */
export const MID_SCORE = 0.5;

interface WorthRule {
  /** Mod groups in the mod table (scripts/build-mod-data.mjs). */
  groups: RegExp;
  worth: StatWorth;
  /** Lower or raise the bar for this stat. */
  bar?: number;
}

/** First match wins. Groups that match nothing count as 'normal'. */
const WORTH_RULES: WorthRule[] = [
  // Every skill level counts except the lowest roll: +2 on an amulet, +3 on a wand.
  { groups: /SkillGemLevel/, worth: 'key', bar: 0.3 },
  // 25% movement speed and up still sells boots.
  { groups: /^MovementVelocity(SlowPotencyHybrid)?$/, worth: 'key', bar: 0.55 },
  // Stats that buff minions or allies are build-specific, not defences.
  { groups: /^(Minion|AlliesInPresence|Companion|Offering|Totem)/, worth: 'normal' },
  { groups: /^IncreasedLife$|^MaximumLifeIncreasePercent$/, worth: 'key' },
  { groups: /Resistances?$|Resist$/, worth: 'key' },
  { groups: /Spirit/, worth: 'key' },
  { groups: /^GlobalEnergyShieldPercent$|^EnergyShield$/, worth: 'key' },
  { groups: /^AllAttributes$/, worth: 'key' },
  { groups: /^Increased(Attack|Cast)Speed$/, worth: 'key' },
  // Weapon damage. Attack weapons mostly sit under the DPS filters instead.
  {
    groups:
      /^(Wand|Staff)MoreSpellDamage|^DamageGainedAs|^IncreasedWeaponElementalDamagePercent$|^LocalPhysicalDamage|^Local(Fire|Cold|Lightning)Damage$|^LocalIncreased(AttackSpeed|PhysicalDamagePercentAndAccuracyRating)$|^LocalCriticalStrikeChance$|^LocalCriticalStrikeMultiplier$/,
    worth: 'key',
  },
  { groups: /^(Spell|Attack|Trap)?CriticalStrike(Chance|Multiplier)$/, worth: 'key' },
  // Attributes: only the top tier or two (2026-12-14: +34 Intelligence,
  // tier 1 on a helmet, should start on).
  { groups: /^(Strength|Dexterity|Intelligence)(And(Strength|Dexterity|Intelligence))?$/, worth: 'normal' },
  // Filler: rarely moves a price, so never pre-selected.
  // Mana in any form (spell damage + mana hybrids are caught above).
  { groups: /Mana/, worth: 'minor' },
  { groups: /Accuracy|LightRadius|Stun|AilmentThreshold|AttributeRequirements|Knockback|Fishing|Remnant|Thorns|DodgeRoll/, worth: 'minor' },
  { groups: /Leech|OnKill|EnemyDeath|GainPerTarget|^LifeRegeneration(Rate)?$/, worth: 'minor' },
  { groups: /Flask|Charm|^ProjectileSpeed$|^AilmentDurationOnYou$|^Reduced(Bleed|Burn|Chill|Freeze|Poison|Shock)Duration$/, worth: 'minor' },
];

/**
 * What buyers look for on each slot (2026-12-14): these start on at any
 * tier, because an item without them isn't a match. Life and resistances on
 * all armour and jewellery, plus each slot's own: movement speed on boots,
 * spirit on body armour and amulets, skill levels where they roll, attack
 * speed on gloves, block on shields.
 */
interface SlotRule {
  classes: RegExp;
  /** "helmets", for the tooltip. */
  slot: string;
  chase: RegExp;
}

const LIFE_AND_RES = /^IncreasedLife$|^(?!Maximum).*Resistances?$/;
const SKILL_LEVELS = /SkillGemLevel$/;

const SLOT_RULES: SlotRule[] = [
  { classes: /^Helmets?$/i, slot: 'helmets', chase: or(LIFE_AND_RES, /^GlobalIncreaseMinionSpellSkillGemLevel$/) },
  { classes: /^Body Armours?$/i, slot: 'body armours', chase: or(LIFE_AND_RES, /^BaseSpirit$/) },
  { classes: /^Gloves$/i, slot: 'gloves', chase: or(LIFE_AND_RES, /^IncreasedAttackSpeed$/, SKILL_LEVELS) },
  { classes: /^Boots$/i, slot: 'boots', chase: or(LIFE_AND_RES, /^MovementVelocity/) },
  // "Tower Shields" as well as "Shields": the game names some classes by kind.
  // Targes are a shield class of their own (1.0).
  { classes: /(^|\s)(Shields?|Bucklers?|Targes?)$/i, slot: 'shields', chase: or(LIFE_AND_RES, /^LocalIncreasedBlockPercentage$/) },
  { classes: /^Foci$|^Focus$/i, slot: 'foci', chase: or(LIFE_AND_RES, SKILL_LEVELS) },
  { classes: /^Amulets?$/i, slot: 'amulets', chase: or(LIFE_AND_RES, /^BaseSpirit$/, SKILL_LEVELS) },
  { classes: /^Rings?$/i, slot: 'rings', chase: LIFE_AND_RES },
  { classes: /^Belts?$/i, slot: 'belts', chase: LIFE_AND_RES },
  { classes: /^Quivers?$/i, slot: 'quivers', chase: SKILL_LEVELS },
];

function or(...patterns: RegExp[]): RegExp {
  return new RegExp(patterns.map((p) => `(?:${p.source})`).join('|'));
}

/** The slot rule for an item class ("Helmets"), if it has one. */
export function slotRule(itemClass: string | undefined): SlotRule | undefined {
  return itemClass ? SLOT_RULES.find((r) => r.classes.test(itemClass)) : undefined;
}

export function statWorth(group: string, itemClass?: string): { worth: StatWorth; bar: number; chase?: string } {
  const slot = slotRule(itemClass);
  if (slot?.chase.test(group)) return { worth: 'key', bar: 0, chase: slot.slot };
  const rule = WORTH_RULES.find((r) => r.groups.test(group));
  const worth = rule?.worth ?? 'normal';
  return { worth, bar: rule?.bar ?? WORTH_BAR[worth] };
}

/**
 * The line of a hybrid affix judged as the stat it is: the life half of
 * "increased Energy Shield + maximum Life" is life, which matters on its own
 * even while a defence filter counts the other half.
 */
const HYBRID_LINES: [RegExp, string][] = [
  [/to maximum Life$/i, 'IncreasedLife'],
  [/to maximum Mana$/i, 'IncreasedMana'],
  [/to Accuracy Rating$/i, 'IncreasedAccuracy'],
  [/to Stun Threshold$/i, 'StunThreshold'],
];

export type AffixSide = 'prefix' | 'suffix';

export type ModVerdict = 'valuable' | 'low' | 'filler' | 'unknown';

/** What the value rules made of one of the item's mods. */
export interface ModValue {
  side?: AffixSide;
  /** 1 = best tier this base can roll. */
  tier?: number;
  tierCount?: number;
  /** Mod level against the best tier's level on this base: 1 is the top tier. */
  score?: number;
  worth?: StatWorth;
  /**
   * valuable: start the filter on. low: a stat worth something but rolled
   * low. filler: a stat that doesn't move prices. unknown: not in the mod
   * table, so it can't be judged.
   */
  verdict: ModVerdict;
  /** One line for the overlay tooltip. */
  why: string;
  /**
   * Lines of one affix share this number: a hybrid ("Conqueror's": physical
   * damage and accuracy) or a desecrated mod with two lines is one affix.
   */
  affix?: number;
  /** The affix's name ("of Amanamu"), from the advanced copy or the mod table. */
  affixName?: string;
  /** A hybrid's line judged as its own stat (life, mana...), not with the rest of the affix. */
  standalone?: boolean;
  /** The mod table's group ("FireDamage") and the mod's level, when known. */
  group?: string;
  modLevel?: number;
}

/** Mod sources that sit in a prefix or suffix slot. */
const AFFIX_SOURCES = new Set(['explicit', 'fractured', 'desecrated', 'crafted']);

/** The tier checker's rows, keyed to item.mods (a hybrid row covers several lines). */
function rowsByMod(item: ParsedItem, db: ModDatabase): (ModTierRow | undefined)[] | undefined {
  if (item.rarity !== 'Magic' && item.rarity !== 'Rare') return undefined;
  const byLine = new Map<string, ModTierRow[]>();
  try {
    for (const row of checkTiers(item.raw, db).rows) {
      for (const line of row.lines) {
        const list = byLine.get(line);
        if (list) list.push(row);
        else byLine.set(line, [row]);
      }
    }
  } catch {
    return undefined;
  }
  // The tier checker reads the lines as they rolled, before quality raises them.
  return item.mods.map((mod) => (AFFIX_SOURCES.has(mod.source) ? byLine.get(mod.raised?.rolled.text ?? mod.text)?.shift() : undefined));
}

function sideOf(row: ModTierRow | undefined): AffixSide | undefined {
  if (!row?.type) return undefined;
  return row.type === 'Prefix' ? 'prefix' : 'suffix';
}

function judge(row: ModTierRow | undefined, line: string, itemClass: string): ModValue {
  const side = sideOf(row);
  if (!row || row.status === 'unknown' || !row.group || row.tier === undefined) {
    return { side, verdict: 'unknown', why: 'Not in the mod table, so its tier is unknown' };
  }
  const top = row.ladder[0]?.level;
  const level = row.modLevel;
  const score = top && level !== undefined ? Math.min(1, Math.max(0, level / top)) : 1;
  const own = row.lines.length > 1 ? HYBRID_LINES.find(([test]) => test.test(line))?.[1] : undefined;
  const { worth, bar, chase } = statWorth(own ?? row.group, itemClass);
  const tierText = `Tier ${row.tier} of ${row.tierCount ?? row.tier}`;
  const base = {
    side,
    tier: row.tier,
    tierCount: row.tierCount,
    score: Math.round(score * 100) / 100,
    worth,
    group: row.group,
    modLevel: row.modLevel,
    ...(own ? { standalone: true } : {}),
  };
  if (worth === 'minor') return { ...base, verdict: 'filler', why: `${tierText}: a stat that rarely moves the price` };
  if (chase && score < WORTH_BAR.key) return { ...base, verdict: 'valuable', why: `${tierText}: a stat buyers look for on ${chase}` };
  if (score >= bar) return { ...base, verdict: 'valuable', why: `${tierText}: a high roll for this base` };
  return { ...base, verdict: 'low', why: `${tierText}: too low a roll to set the price` };
}

/**
 * Tablets aren't in the mod table, so their lines are judged by what they do.
 * Logbook quantity is what Expedition tablets sell on (2026-12-13);
 * experience and gold rarely set a tablet's price. Anything else stays
 * unknown, so it starts on.
 */
const TABLET_RULES: { test: RegExp; verdict: ModVerdict; why: string }[] = [
  { test: /Logbook/i, verdict: 'valuable', why: 'Logbook drops are what Expedition tablets sell on' },
  { test: /Experience gain|Gold found/i, verdict: 'filler', why: "Rarely sets a tablet's price" },
];

/**
 * Judges each of the item's mods, in item.mods order. Undefined for items
 * the mod table can't judge (anything but magic and rare equipment), and
 * undefined at implicits, runes and other lines that aren't affixes.
 */
export function modValues(item: ParsedItem, db: ModDatabase = bundledModDatabase()): (ModValue | undefined)[] | undefined {
  const rows = rowsByMod(item, db);
  if (!rows) return undefined;
  const rowIds = new Map<ModTierRow, number>();
  return item.mods.map((mod, i) => {
    if (!AFFIX_SOURCES.has(mod.source)) return undefined;
    const row = rows[i];
    const value = judge(row, mod.text, item.itemClass);
    if (value.verdict === 'unknown' && /tablet/i.test(item.itemClass)) {
      const rule = TABLET_RULES.find((r) => r.test.test(mod.text));
      if (rule) Object.assign(value, { verdict: rule.verdict, why: rule.why });
    }
    if (row) {
      if (!rowIds.has(row)) rowIds.set(row, rowIds.size);
      value.affix = rowIds.get(row);
      if (row.affix) value.affixName = row.affix;
    }
    return value;
  });
}

/** How many prefixes and suffixes an item has. A mod with two lines counts once. */
export interface AffixCounts {
  prefixes: number;
  suffixes: number;
  /** The most of each the item can have, when known: 3 on rare gear, 2 on rare jewels, 1 on magic items. */
  max?: number;
}

/** "Unrevealed Desecrated Suffix": a desecrated mod not yet revealed still takes its slot. */
const UNREVEALED = /^unrevealed\b(?:.*\b(prefix|suffix)\b)?/i;

/**
 * Counts the item's prefixes and suffixes the way the game does: one per
 * affix, however many lines it has (the tier checker's rows, which the
 * advanced copy's headers or the mod table group). Undefined for anything
 * but magic and rare items, and when a line's side can't be told (a plain
 * copy with a mod the table doesn't know).
 */
export function affixCounts(item: ParsedItem, db: ModDatabase = bundledModDatabase()): AffixCounts | undefined {
  if (!item.identified || (item.rarity !== 'Magic' && item.rarity !== 'Rare')) return undefined;
  let rows: ModTierRow[];
  try {
    rows = checkTiers(item.raw, db).rows;
  } catch {
    return undefined;
  }
  if (rows.some((r) => !r.type)) return undefined;
  let prefixes = rows.filter((r) => r.type === 'Prefix').length;
  let suffixes = rows.filter((r) => r.type === 'Suffix').length;
  for (const mod of item.mods) {
    const unrevealed = UNREVEALED.exec(mod.text);
    if (!unrevealed) continue;
    if (!unrevealed[1]) return undefined;
    if (/prefix/i.test(unrevealed[1])) prefixes++;
    else suffixes++;
  }
  if (prefixes + suffixes === 0) return undefined;
  const counts: AffixCounts = { prefixes, suffixes };
  const max = maxAffixes(item);
  if (max !== undefined) counts.max = max;
  return counts;
}

/** Same numbers as the tier checker's crafting card (tier-check.ts). */
function maxAffixes(item: ParsedItem): number | undefined {
  if (item.rarity === 'Magic') return 1;
  if (/jewel/i.test(item.itemClass)) return 2;
  // Waystones, tablets and the like follow their own rules.
  if (/flask|charm|waystone|tablet|relic|map/i.test(item.itemClass)) return undefined;
  return 3;
}

/**
 * Whether each of the item's mods is a prefix or a suffix, in item.mods
 * order. Ctrl+Alt+C text says so in its headers; plain Ctrl+C text is looked
 * up in the bundled mod table (the same matching the tier checker uses).
 * Undefined where it can't tell, and for uniques.
 */
export function affixSides(item: ParsedItem, db: ModDatabase = bundledModDatabase()): (AffixSide | undefined)[] {
  const rows = rowsByMod(item, db);
  return item.mods.map((_, i) => sideOf(rows?.[i]));
}
