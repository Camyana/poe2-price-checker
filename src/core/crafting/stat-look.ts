/**
 * How the simulator's simple view shows a modifier: a picture, a short name
 * and the kind of stat it is. The pictures are the game's own passive skill
 * icons, which players know from the passive tree, hotlinked from poe2db's
 * copy of the game art like the currencies' (art.ts).
 */
import type { CraftMod } from './types';

export const STAT_ICON_ROOT = 'https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/';

export type StatGroup = 'life' | 'resist' | 'damage' | 'speed' | 'attribute' | 'other';
/** The groups in the order they're listed, with their headings. */
export const STAT_GROUPS: [StatGroup, string][] = [
  ['life', 'Stay alive'],
  ['resist', 'Resistances'],
  ['damage', 'Damage'],
  ['speed', 'Speed'],
  ['attribute', 'Attributes'],
  ['other', 'More'],
];

export interface StatLook {
  /** "Life", "% Armour + Stun Threshold". */
  name: string;
  /** The address of its picture. */
  icon: string;
  /** The picture of a hybrid's other half. */
  icon2?: string;
  group: StatGroup;
}

/** The first that fits a line gives its picture and its kind: whose stat it is comes before what it does. */
const LOOKS: [RegExp, string, StatGroup][] = [
  // Not the player's own.
  [/^minions? have .*(life|resistance|reduction)/, 'minionlife', 'other'],
  [/minion/, 'miniondamageBlue', 'other'],
  [/companion/, 'CompanionsNode1', 'other'],
  [/^allies .*speed/, 'minionattackspeed', 'other'],
  [/^allies |presence|^aura /, 'auraareaofeffect', 'other'],
  [/totem/, 'totemandbrandlife', 'other'],
  [/offering|corpse/, 'CorpseDamage', 'other'],
  [/\bshades?\b/, 'DexterityStealthNode', 'other'],
  [/puppet master/, 'PuppeteerNode', 'other'],
  [/cooldown (recovery|use)/, 'GreenAttackSmallPassive', 'speed'],
  [/to fire (an|#) additional|two additional projectiles/, 'ProjectileDmgNode', 'damage'],
  // Flasks and charms.
  [/charms?\b/, 'CharmNode1', 'other'],
  [/life flask|flask life|recover #? ?life|life recover(y|ed)? (from flasks|to)|life recovered/, 'flaskstr', 'other'],
  [/mana flask|flask mana|recover #? ?mana|mana recover(y|ed)? from flasks|mana recovered/, 'flaskint', 'other'],
  [/flask|charges? (per second|used|gained)|recovery (rate|applied|if)|amount recovered|instant recovery|per use|guard|^#% increased (duration|amount)$/, 'flaskdex', 'other'],
  // One kind of skill.
  [/\btraps?\b/, 'trapdamage', 'damage'],
  [/hazard/, 'trapsmax', 'damage'],
  [/grenade/, 'GrenadeNode', 'damage'],
  [/warcr|empower/, 'WarCryEffect', 'damage'],
  [/banner|glory/, 'BannerResourceAreaNode', 'other'],
  [/shapeshift/, 'DruidGenericShapeshiftNode', 'damage'],
  [/herald/, 'HeraldBuffEffectNode2', 'damage'],
  [/\bmark(ed|s)?\b/, 'MarkNode', 'other'],
  [/curse|hinder/, 'CurseEffectNode', 'other'],
  [/plant|nature/, 'PlantPassiveNode1', 'damage'],
  [/sand disk/, 'SandStanceNode', 'damage'],
  [/combo|tempest bell/, 'MeleeAoENode', 'damage'],
  [/infusion|remnant|archon/, 'InstillationsNode1', 'other'],
  [/fissure|aftershock/, 'MeleeAoENode', 'damage'],
  [/parr(y|ied)/, 'BucklerNode1', 'other'],
  [/\brage\b/, 'Rage', 'damage'],
  [/impale|buried blade/, 'DexterityImpaleNode1', 'damage'],
  // Staying alive.
  [/to all (maximum )?(elemental )?resistances|maximum elemental resistances|explicit resistance/, 'MinionElementalResistancesNode', 'resist'],
  [/to (maximum )?fire (and chaos )?resistance/, 'FireResistNode', 'resist'],
  [/to (maximum )?cold (and chaos )?resistance/, 'ColdResistNode', 'resist'],
  [/to (maximum )?lightning (and chaos )?resistance/, 'LightningResistNode', 'resist'],
  [/to (maximum )?chaos resistance/, 'ChaosDamage2', 'resist'],
  [/also applies to/, 'ArmourElementalDamageEnergyShieldRecharge', 'life'],
  [/armour, evasion and energy shield/, 'ArmourAndEnergyShieldNode', 'life'],
  [/armour and energy shield/, 'ArmourAndEnergyShieldNode', 'life'],
  [/armour and evasion/, 'ArmourAndEvasionNode', 'life'],
  [/evasion and energy shield/, 'EvasionandEnergyShieldNode', 'life'],
  [/break|broken armour/, 'ArmourBreak1BuffIcon', 'damage'],
  [/thorns/, 'ThornsNode1', 'damage'],
  [/block/, 'shieldblock', 'life'],
  [/runic ward/, 'energyshield', 'life'],
  [/spell damage per/, 'damagespells', 'damage'],
  [/stun threshold|heavy stun buildup empties/, 'MonkStunChakra', 'life'],
  [/ailment threshold|freeze threshold/, 'SpellSuppresionNode', 'life'],
  [/reduced (chill|freeze|shock|ignite|poison|duration of bleeding|duration of ailments|effect of)|corrupted blood cannot/, 'SpellSuppresionNode', 'life'],
  [/critical (damage bonus|hit chance) against you|hits (against you )?have #% reduced/, 'MonkStunChakra', 'life'],
  [/leech.*mana|mana leech/, 'ManaLeechThemedNode', 'other'],
  [/leech/, 'lifeleech', 'life'],
  [/life per enemy|life on kill|life when you/, 'HiredKiller2', 'life'],
  [/recouped/, 'LifeRecoupNode', 'life'],
  [/life regeneration/, 'lifepercentage', 'life'],
  [/mana (cost|per|regeneration|on|when|gained)|arcane surge/, 'manaregeneration', 'other'],
  [/life cost/, 'LifeandMana', 'other'],
  [/mana before life/, 'damage_blue', 'life'],
  [/maximum mana|darkness/, 'mana', 'other'],
  [/energy shield|^energy/, 'energyshield', 'life'],
  [/maximum life/, 'life1', 'life'],
  [/evasion|deflect/, 'evade', 'life'],
  [/to armour|increased armour|additional physical damage reduction|taken as/, 'dmgreduction', 'life'],
  // Damage by its kind.
  [/critical spell|critical hit chance for spells/, 'spellcritical', 'damage'],
  [/critical damage/, 'criticalstrikechance2', 'damage'],
  [/critical/, 'criticalstrikechance', 'damage'],
  [/pin buildup|immobilis/, 'IncreasedProjectileSpeedNode', 'damage'],
  [/stun|daze|knockback/, 'stunstr', 'damage'],
  [/bleed|corrupted blood/, 'Blood2', 'damage'],
  [/poison/, 'Poison', 'damage'],
  [/ignite|flammab/, 'firedamagestr', 'damage'],
  [/of shock|to shock|shock duration/, 'lightningint', 'damage'],
  [/freeze|chill/, 'avoidchilling', 'damage'],
  [/ailment|exposure|blind/, 'PhysicalDamageChaosNode', 'damage'],
  [/fire/, 'FireDamagenode', 'damage'],
  [/cold/, 'ColdDamagenode', 'damage'],
  [/lightning/, 'LightningDamagenode', 'damage'],
  [/chaos|wither|decay|wasting|damage over time/, 'ChaosDamagenode', 'damage'],
  [/elemental/, 'elementaldamage', 'damage'],
  // Speed.
  [/movement speed|dodge|slowing/, 'increasedrunspeeddex', 'speed'],
  [/cast speed|skill speed/, 'castspeed', 'speed'],
  [/attack speed|reload/, 'attackspeed', 'speed'],
  [/cooldown|projectile speed|reservation/, 'GreenAttackSmallPassive', 'speed'],
  [/skill effect duration/, 'ReducedSkillEffectDurationNode', 'other'],
  // One kind of weapon.
  [/crossbow|bolt/, 'CrossbowNode', 'damage'],
  [/\bbows?\b|quiver/, 'BowDamage', 'damage'],
  [/\bmaces?\b/, 'macedmg', 'damage'],
  [/\bswords?\b/, 'damagesword', 'damage'],
  [/\bspears?\b/, 'SpearsNode1', 'damage'],
  [/quarterstav/, 'DexterityDamagestaffNode2', 'damage'],
  [/\bdaggers?\b|ambush/, 'criticaldaggerint', 'damage'],
  [/accuracy/, 'accuracydex', 'damage'],
  [/projectile|chain|pierce|fork|fragment/, 'ProjectileDmgNode', 'damage'],
  [/physical/, 'PhysicalDamageNode', 'damage'],
  [/spell|invocat/, 'damagespells', 'damage'],
  [/melee|shield skills|strike|weapon range/, 'MeleeAoENode', 'damage'],
  [/area/, 'areaofeffect', 'damage'],
  [/spirit|meta skills|magnitude/, 'auraeffect', 'other'],
  [/charge/, 'chargeint', 'other'],
  [/damage/, 'damage', 'damage'],
  // Attributes last: "Strength" is in no other line.
  [/dexterity and|strength and|all attributes/, 'plusattribute', 'attribute'],
  [/strength/, 'plusstrength', 'attribute'],
  [/dexterity/, 'plusdexterity', 'attribute'],
  [/intelligence/, 'plusintelligence', 'attribute'],
  [/attribute/, 'plusattribute', 'attribute'],
  [/level of all|quality of all/, 'auraeffect', 'damage'],
];
/** Loot has no passive: the Divine Orb stands for it. */
const LOOT = 'https://cdn.poe2db.tw/image/Art/2DItems/Currency/CurrencyModValues.webp';
const PLAIN = ['auraareaofeffect', 'other'] as const;

const NUMBER = /\(?-?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?\))?/g;
/** A line with "#" for each number or range. */
const blanked = (line: string) => line.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, '#').replace(NUMBER, '#');

/** Stats that come as an amount and as a percentage: the percentage says so. */
const BOTH =
  /^(Life|Mana|Spirit|(Armour|Evasion|Energy Shield)(,? (and )?(Evasion|Energy Shield)){0,2}|Runic Ward|Accuracy|Stun Threshold|Strength|Dexterity|Intelligence|Physical Damage)( (from|with|while|if) .+)?$/;

/** Tried in turn on a line without its numbers; the last ones clean up what's left. */
const NAMES: [RegExp, string][] = [
  [/^Allocates a random Notable Passive Skill$/, 'Random Notable Passive'],
  [/^\+?# to Level of all Skills$/, 'All Skill Levels'],
  [/^\+?# to Level of all (.+?)(?: Skills)?$/, '$1 Levels'],
  [/^Adds # to # (.+?)( to Attacks)?$/i, 'Added $1'],
  [/^Allies in your Presence deal # to # added Attack (.+)$/, 'Allies: Added $1'],
  [/^Gain #% of Damage as Extra (.+)$/, 'Extra $1'],
  [/^(?:Leech|Leeches) #% of Physical (?:Attack )?Damage as (Life|Mana)$/, '$1 Leech'],
  [/^(?:Damage Penetrates|Hits with this Weapon Penetrate) #% (.+?) Resistances?$/, '$1 Penetration'],
  [/^Gain # (Life|Mana) per enemy killed$/i, '$1 per Kill'],
  [/^Recover #% of maximum (Life|Mana) on Kill$/i, '% $1 on Kill'],
  [/^(?:Gain|Grants) # Life per Enemy Hit.*$/, 'Life per Hit'],
  [/^#% of Damage taken Recouped as (Life|Mana)$/, '$1 Recouped'],
  [/^Add #% of maximum Energy Shield to your (.+)$/, 'Energy Shield as $1'],
  [/^Break #% increased Armour$/, 'Armour Break'],
  [/^Causes #% increased Stun Buildup$/, 'Weapon Stun Buildup'],
  [/^Removes #% of (?:Life|Mana) Recovered from (Life|Mana) when used$/, 'costs $1'],
  [/^\+?#% of (.+?)(?: also)? applie(?:s|d) (.+)$/, '$1 applies $2'],
  [/^#% of (.+)$/, '$1'],
  [/^# Life Regeneration per second$/, 'Life Regeneration'],
  [/^#% of Damage is taken from Mana before Life$/, 'Damage taken from Mana first'],
  [/^\+?#%? to (?:maximum|Maximum) (Fire|Cold|Lightning|Chaos) Resistance$/, 'Max $1 Resistance'],
  [/^\+?#% to all Maximum Elemental Resistances$/i, 'Max Elemental Resistances'],
  [/^\+?#% to all maximum Resistances$/i, 'Max Resistances'],
  [/^\+?#% to all Elemental Resistances$/, 'All Elemental Resistances'],
  [/^\+?#%? to (?:maximum |Maximum )?(.+)$/, '$1'],
  [/^#% increased (?:maximum |Global )?(.+)$/, '$1'],
  [/^#% reduced (.+)$/, 'Less $1'],
  [/^#% more (.+)$/, 'More $1'],
  [/^#% (?:Surpassing )?chance (.+)$/i, 'Chance $1'],
  [/^(.+?) in your Presence (?:have|deal) \+?#%(?: to)?(?: increased)? (.+)$/, '$1: $2'],
  [/^(.+?) (?:have|deal|gain) (?:a )?\+?#%? (?:to |increased |more |additional )?(?:maximum )?(.+)$/, '$1: $2'],
  [/^\+?#%? (.+)$/, '$1'],
];

function shortLine(line: string): string {
  const text = blanked(line);
  const [pattern, to] = NAMES.find(([p]) => p.test(text)) ?? [/^/, ''];
  const name = text
    .replace(pattern, to)
    .replace(/\s*\+?#%?\s*/g, ' ')
    .replace(/ Rating\b/g, '')
    .replace(/\b(damage|chance)\b/g, (w) => w[0]!.toUpperCase() + w.slice(1))
    .replace(/\s+/g, ' ')
    .trim();
  const percent = /^#% increased/.test(text) && BOTH.test(name);
  return `${percent ? '% ' : ''}${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`;
}

const known = new WeakMap<object, StatLook>();
const byText = new Map<string, StatLook>();

const iconOf = (line: string): readonly [string, StatGroup] => {
  const text = blanked(line).toLowerCase();
  if (/rarity of items|gold dropped/.test(text)) return [LOOT, 'other'];
  const found = LOOKS.find(([pattern]) => pattern.test(text));
  return found ? [found[1], found[2]] : PLAIN;
};
const address = (file: string) => (file === LOOT ? file : `${STAT_ICON_ROOT}${file}.webp`);

/** Lines the game breaks in two are one sentence: the second starts in the middle of it. */
const sentences = (lines: readonly string[]) =>
  lines.reduce<string[]>((out, line) => {
    if (out.length && /^(additional|Hit equal|hit equal)\b/.test(line)) out[out.length - 1] += ` ${line}`;
    else out.push(line);
    return out;
  }, []);

function lookAt(lines: readonly string[]): StatLook {
  const parts = sentences(lines);
  const [[file, group], other] = [iconOf(parts[0] ?? ''), parts[1] === undefined ? undefined : iconOf(parts[1])[0]];
  return { name: parts.map(shortLine).join(' + '), icon: address(file), ...(other && other !== file ? { icon2: address(other) } : {}), group };
}

/** How a modifier looks, whatever its tier. */
export function statLook(mod: Pick<CraftMod, 'lines'>): StatLook {
  let look = known.get(mod);
  if (!look) known.set(mod, (look = lookAt(mod.lines)));
  return look;
}

/** The same for a line of text off an item. */
export function lineLook(text: string): StatLook {
  let look = byText.get(text);
  if (!look) byText.set(text, (look = lookAt([text])));
  return look;
}
