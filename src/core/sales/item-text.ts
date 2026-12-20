/**
 * Turns an item from the trade site's /fetch result back into the text the
 * game puts on the clipboard, so the sale tracker can price the player's own
 * listings with the same parser and price checker as a Ctrl+E check.
 *
 * Unique mod lines carry their roll range the way the advanced copy
 * (Ctrl+Alt+C) prints it ("+174(100-200) to maximum Energy Shield"), so a
 * unique is searched on the mods that roll, not its fixed lines. Explicit
 * mods get the advanced copy's affix header with the tier the trade site
 * gives ("P8" -> Tier: 8).
 */
import { stripMarkup } from '../pricing/listed-item';
import type { BaseEntry } from '../mods/types';

type Raw = Record<string, unknown>;

const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const RARITIES: Record<number, string> = { 0: 'Normal', 1: 'Magic', 2: 'Rare', 3: 'Unique', 4: 'Gem', 5: 'Currency', 6: 'Divination Card', 9: 'Unique' };

/** The game's item class for each kind of base in the mod table (mod-data.json `type`). */
const CLASS_BY_TYPE: Record<string, string> = {
  Amulet: 'Amulets',
  Belt: 'Belts',
  'Body Armour': 'Body Armours',
  Boots: 'Boots',
  Bow: 'Bows',
  Claw: 'Claws',
  Crossbow: 'Crossbows',
  Dagger: 'Daggers',
  Flail: 'Flails',
  Focus: 'Foci',
  Gloves: 'Gloves',
  Helmet: 'Helmets',
  Jewel: 'Jewels',
  'One Hand Axe': 'One Hand Axes',
  'One Hand Mace': 'One Hand Maces',
  'One Hand Sword': 'One Hand Swords',
  Quiver: 'Quivers',
  Ring: 'Rings',
  Sceptre: 'Sceptres',
  Shield: 'Shields',
  Spear: 'Spears',
  Staff: 'Staves',
  Talisman: 'Talismans',
  TrapTool: 'Trap Tools',
  'Two Hand Axe': 'Two Hand Axes',
  'Two Hand Mace': 'Two Hand Maces',
  'Two Hand Sword': 'Two Hand Swords',
  Wand: 'Wands',
};

/** Classes told apart by the base's name when the mod table doesn't know the base. */
const CLASS_BY_NAME: [RegExp, string][] = [
  [/^Waystone\b/i, 'Waystones'],
  [/Tablet$/i, 'Tablet'],
  [/Life Flask$/i, 'Life Flasks'],
  [/Mana Flask$/i, 'Mana Flasks'],
  [/Charm$/i, 'Charms'],
  [/Relic$/i, 'Relics'],
  [/Jewel$/i, 'Jewels'],
  [/Buckler$/i, 'Bucklers'],
  [/Quarterstaff$/i, 'Quarterstaves'],
  [/Ring$/i, 'Rings'],
  [/Amulet$/i, 'Amulets'],
  [/Belt$/i, 'Belts'],
];

/**
 * The item class the game would print for a fetched item. `bases` is the mod
 * table's base list; without it (or for a base it lacks) the class comes from
 * the name. Empty when it can't be told.
 */
export function itemClassFor(raw: Raw, bases?: Record<string, BaseEntry>): string {
  const frame = num(raw.frameType);
  const baseType = stripMarkup(str(raw.baseType) ?? str(raw.typeLine) ?? '');
  if (frame === 4) return raw.support === true ? 'Support Gems' : 'Skill Gems';
  if (frame === 5) return 'Stackable Currency';
  if (frame === 6) return 'Divination Cards';
  const base = bases?.[baseType];
  if (base) {
    if (base.type === 'Staff' && base.sub === 'Warstaff') return 'Quarterstaves';
    if (base.type === 'Shield' && /Buckler$/i.test(baseType)) return 'Bucklers';
    const cls = CLASS_BY_TYPE[base.type];
    if (cls) return cls;
  }
  return CLASS_BY_NAME.find(([re]) => re.test(baseType))?.[1] ?? '';
}

/** "P8" -> { side: 'Prefix', tier: 8 }. */
function affixTier(tier: string | undefined): { side: string; tier: number } | undefined {
  const m = tier ? /^([PS])(\d+)$/.exec(tier) : null;
  return m ? { side: m[1] === 'P' ? 'Prefix' : 'Suffix', tier: Number(m[2]) } : undefined;
}

/** Numbers in a line, with their positions, for inserting roll ranges. */
const NUMBER = /[-+]?\d+(?:\.\d+)?/g;

/**
 * "+174 to maximum Energy Shield" with magnitudes [{min: 100, max: 200}] ->
 * "+174(100-200) to maximum Energy Shield". Only when every number has a
 * magnitude it sits inside; anything else (hybrids, per-minute values the
 * game shows per second) keeps the line as it is.
 */
export function withRanges(line: string, magnitudes: unknown[]): string {
  const ranges = magnitudes
    .filter(isRaw)
    .map((m) => ({ min: Number(m.min), max: Number(m.max) }))
    .filter((r) => Number.isFinite(r.min) && Number.isFinite(r.max));
  const numbers = [...line.matchAll(NUMBER)];
  if (!ranges.length || ranges.length !== numbers.length) return line;
  const inside = numbers.every((m, i) => {
    const value = Math.abs(parseFloat(m[0]));
    const lo = Math.min(Math.abs(ranges[i]!.min), Math.abs(ranges[i]!.max));
    const hi = Math.max(Math.abs(ranges[i]!.min), Math.abs(ranges[i]!.max));
    return value >= lo && value <= hi;
  });
  if (!inside) return line;
  let i = 0;
  return line.replace(NUMBER, (n) => {
    const r = ranges[i++]!;
    const lo = Math.min(Math.abs(r.min), Math.abs(r.max));
    const hi = Math.max(Math.abs(r.min), Math.abs(r.max));
    return lo === hi ? `${n}(${lo})` : `${n}(${lo}-${hi})`;
  });
}

/** Mod lists on a fetched item, in the order the game prints them, with the copy's suffix. */
const MOD_LISTS: [string, string][] = [
  ['enchantMods', ' (enchant)'],
  ['runeMods', ' (rune)'],
  ['implicitMods', ' (implicit)'],
  ['fracturedMods', ' (fractured)'],
  ['explicitMods', ''],
  ['desecratedMods', ' (desecrated)'],
  ['craftedMods', ' (crafted)'],
  ['sanctifiedMods', ''],
];

const DOMAIN_SUFFIX: Record<string, string> = {
  fractured: ' (fractured)',
  desecrated: ' (desecrated)',
  crafted: ' (crafted)',
};

/** One property or requirement as the copy prints it: "Physical Damage: 68-101". */
function propertyLine(raw: unknown): { label: string; values: string[]; mode?: number } | undefined {
  if (!isRaw(raw)) return undefined;
  const label = stripMarkup(str(raw.name) ?? '');
  const values = list(raw.values)
    .map((v) => (Array.isArray(v) ? stripMarkup(String(v[0] ?? '')) : ''))
    .filter((v) => v !== '');
  return { label, values, mode: num(raw.displayMode) };
}

/**
 * The clipboard text for a fetched item, or undefined when it doesn't
 * describe one. `bases` (the mod table's bases) names the item class.
 */
export function itemTextFromListing(raw: unknown, bases?: Record<string, BaseEntry>): string | undefined {
  if (!isRaw(raw)) return undefined;
  const baseType = stripMarkup(str(raw.baseType) ?? str(raw.typeLine) ?? '');
  if (!baseType) return undefined;
  const rarity = str(raw.rarity) ?? RARITIES[num(raw.frameType) ?? 0] ?? 'Normal';
  const sections: string[][] = [];

  const header: string[] = [];
  const cls = itemClassFor(raw, bases);
  if (cls) header.push(`Item Class: ${cls}`);
  header.push(`Rarity: ${rarity}`);
  const name = str(raw.name) ? stripMarkup(raw.name as string) : '';
  const typeLine = stripMarkup(str(raw.typeLine) ?? baseType);
  if (rarity === 'Rare' || rarity === 'Unique') {
    if (name) header.push(name);
    header.push(baseType);
  } else header.push(rarity === 'Magic' ? typeLine : baseType);
  sections.push(header);

  // Properties: "Quality: +20%", "Armour: 120", "Stack Size: 3/10". A line
  // with no values is the class name the game shows on weapons ("Staff").
  const props: string[] = [];
  for (const p of list(raw.properties).map(propertyLine)) {
    if (!p || !p.label) continue;
    if (p.mode === 3) {
      const text = p.label.replace(/\{(\d+)\}/g, (_, i: string) => p.values[Number(i)] ?? '');
      if (text) props.push(text);
    } else if (p.values.length) props.push(`${p.label}: ${p.values.join(', ')}`);
  }
  const stack = num(raw.stackSize);
  if (stack !== undefined && !props.some((p) => /^Stack Size:/i.test(p))) {
    props.push(`Stack Size: ${stack}/${num(raw.maxStackSize) ?? stack}`);
  }
  if (props.length) sections.push(props);

  // "Requires: Level 36, 46 Int"
  const reqs = list(raw.requirements)
    .map(propertyLine)
    .filter((p): p is NonNullable<typeof p> => !!p && p.values.length > 0)
    .map((p) => (p.mode === 1 ? `${p.values[0]} ${p.label}` : `${p.label} ${p.values[0]}`));
  if (reqs.length) sections.push([`Requires: ${reqs.join(', ')}`]);

  const runeSockets = list(raw.sockets).filter((s) => !isRaw(s) || s.type !== 'gem');
  if (runeSockets.length) sections.push([`Sockets: ${runeSockets.map(() => 'S').join(' ')}`]);

  const ilvl = num(raw.ilvl);
  if (ilvl) sections.push([`Item Level: ${ilvl}`]);

  // Granted skills sit with the implicits, as in game.
  const skills = list(raw.grantedSkills)
    .filter(isRaw)
    .map((s) => {
      const value = list(s.values)
        .map((v) => (Array.isArray(v) ? str(v[0]) : undefined))
        .filter((v): v is string => !!v)
        .map(stripMarkup)
        .join(', ');
      return value ? `${stripMarkup(str(s.name) ?? 'Grants Skill')}: ${value}` : undefined;
    })
    .filter((s): s is string => !!s);

  const unique = rarity === 'Unique';
  for (const [key, suffix] of MOD_LISTS) {
    const lines: string[] = [];
    if (key === 'implicitMods') lines.push(...skills);
    for (const entry of list(raw[key])) {
      if (typeof entry === 'string') {
        for (const line of stripMarkup(entry).split('\n')) if (line.trim()) lines.push(line.trim() + suffix);
        continue;
      }
      if (!isRaw(entry)) continue;
      const text = str(entry.description) ?? str(entry.text);
      if (!text) continue;
      const domain = str(entry.domain);
      const lineSuffix = (domain && DOMAIN_SUFFIX[domain]) ?? suffix;
      const mods = list(entry.mods).filter(isRaw);
      const parts = stripMarkup(text)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      // The advanced copy's header for a single explicit affix: tier and name.
      const tier = mods.length === 1 ? affixTier(str(mods[0]!.tier)) : undefined;
      if (tier && lineSuffix !== ' (fractured)' && (key === 'explicitMods' || key === 'desecratedMods')) {
        const affix = str(mods[0]!.name);
        lines.push(`{ ${tier.side} Modifier${affix ? ` "${affix}"` : ''} (Tier: ${tier.tier}) }`);
      }
      for (const part of parts) {
        const ranged = unique && mods.length === 1 && parts.length === 1 ? withRanges(part, list(mods[0]!.magnitudes)) : part;
        lines.push(ranged + lineSuffix);
      }
    }
    if (lines.length) sections.push(lines);
  }
  // Unrevealed desecrated mods: the site gives only their side (`veiledMods`,
  // 2026-12-19: 'Prefix Modifier ""' on an unrevealed Heart of the Well).
  const veiled = list(raw.veiledMods)
    .filter(isRaw)
    .map((m) => {
      const side = /\b(prefix|suffix)\b/i.exec(str(m.description) ?? '')?.[1]?.toLowerCase();
      return side ? `Unrevealed Desecrated ${side === 'prefix' ? 'Prefix' : 'Suffix'}` : 'Unrevealed Desecrated Modifier';
    });
  if (veiled.length) sections.push(veiled);

  const flags: string[] = [];
  if (raw.identified === false) flags.push('Unidentified');
  if (raw.sanctified === true) flags.push('Sanctified');
  if (raw.mirrored === true) flags.push('Mirrored');
  if (raw.corrupted === true) flags.push('Corrupted');
  if (flags.length) sections.push(flags);

  const note = str(raw.note);
  if (note) sections.push([`Note: ${note}`]);

  return sections.map((s) => s.join('\n')).join('\n--------\n') + '\n';
}
