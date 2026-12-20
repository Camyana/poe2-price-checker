import type { EquipmentNumber, EquipmentStats, ItemMod, ModSource, ParsedItem, Rarity, RollRange } from './types';

/**
 * Parses the text PoE2 puts on the clipboard when you press Ctrl+C (or
 * Ctrl+Alt+C for the advanced view) over an item.
 *
 * The text is a list of sections separated by "--------". The first section is
 * the header (class, rarity, name, base). Sections before "Item Level" hold
 * properties and requirements; sections after it hold modifiers.
 */

export class ItemParseError extends Error {
  override name = 'ItemParseError';
}

const SEPARATOR = /^-{4,}$/;
/**
 * The source a plain copy puts after a mod line. "(added rune)" is a rune
 * line too (Exiled Exchange 2 reads it as one, Dec 2026).
 */
const MOD_SUFFIX = /\s\((implicit|rune|added rune|enchant|fractured|desecrated|crafted)\)$/i;
/**
 * Zero-width characters the game leaves around inline icons (gem icons, Dec
 * 2026): invisible, but they stop a line matching.
 */
const ZERO_WIDTH = /[\u200b\u200c\u200d\u2060\ufeff]/g;
/**
 * The line the game puts under the rarity when the character can't use the
 * item; the name and base then follow in a section of their own.
 */
const CANNOT_USE = /^You cannot use this item\b/i;
/** "Unidentified", or "Unidentified (Tier 4)" on 1.0 drops. */
const UNIDENTIFIED = /^Unidentified(?:\s*\(Tier\s*(\d+)\))?$/i;
const ADVANCED_RANGE = /(\d)\((?:[-+]?[\d.]+)(?:-[-+]?[\d.]+)?\)/g;
/**
 * A note the advanced copy puts after a mod line (2026-12-15: "Strikes deal
 * Splash Damage — Unscalable Value" on a Prospero's Coin, "Defend with 200%
 * of Armour — Unscalable Value" on Goregirdle). It is not part of the stat.
 */
const ADVANCED_NOTE = /\s+[—–]\s*Unscalable Value$/i;
const KNOWN_RARITIES: Rarity[] = [
  'Normal',
  'Magic',
  'Rare',
  'Unique',
  'Currency',
  'Gem',
  'Divination Card',
  'Quest',
];
const EQUIPMENT_RARITIES: Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique'];

/** Property line names ("Armour: 120") and the EquipmentStats field each fills. */
const EQUIPMENT_PROPERTIES: [string, EquipmentNumber][] = [
  ['armour', 'armour'],
  ['evasion rating', 'evasion'],
  ['energy shield', 'energyShield'],
  ['runic ward', 'ward'],
  ['block chance', 'block'],
  ['spirit', 'spirit'],
  ['attacks per second', 'attacksPerSecond'],
  ['critical hit chance', 'critChance'],
];

/** "Elemental Damage: 19-28, 3-74" lists one range per element; the others list one. */
const ELEMENTAL_DAMAGE = new Set(['elemental damage', 'fire damage', 'cold damage', 'lightning damage']);

/** "48-72, 3-74" -> [[48, 72], [3, 74]] */
function damageRanges(value: string): [number, number][] {
  return [...value.replace(/(\d),(\d{3})/g, '$1$2').matchAll(/(\d+)\s*-\s*(\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

/** Reads the defence, block, spirit and weapon damage lines out of an item's properties. */
export function equipmentStats(properties: Record<string, string>): EquipmentStats | undefined {
  const out: EquipmentStats = {};
  for (const [rawName, value] of Object.entries(properties)) {
    const name = rawName.trim().toLowerCase();
    if (name === 'physical damage') {
      const range = damageRanges(value)[0];
      if (range) out.physical = range;
      continue;
    }
    if (ELEMENTAL_DAMAGE.has(name)) {
      const ranges = damageRanges(value);
      if (ranges.length) out.elemental = [...(out.elemental ?? []), ...ranges];
      continue;
    }
    const field = EQUIPMENT_PROPERTIES.find(([label]) => label === name)?.[1];
    const number = field ? extractNumbers(value)[0] : undefined;
    if (field && number !== undefined) out[field] = number;
  }
  return Object.keys(out).length ? out : undefined;
}

export function splitSections(text: string): string[][] {
  const sections: string[][] = [[]];
  for (const rawLine of text.replace(/\r\n?/g, '\n').replace(ZERO_WIDTH, '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (SEPARATOR.test(line)) {
      sections.push([]);
      continue;
    }
    sections[sections.length - 1]!.push(line);
  }
  return sections.filter((s) => s.length > 0);
}

/** Every number in a string, in order. Thousands separators are ignored. */
export function extractNumbers(text: string): number[] {
  const cleaned = text.replace(/(\d),(\d{3})/g, '$1$2');
  return [...cleaned.matchAll(/[-+]?\d+(?:\.\d+)?/g)].map((m) => parseFloat(m[0]));
}

/** Removes " (augmented)" style annotations from a property value. */
function stripAnnotations(value: string): string {
  return value.replace(/\s*\((augmented|unmet|implicit)\)/gi, '').trim();
}

function parseRarity(value: string): Rarity {
  return KNOWN_RARITIES.find((r) => r.toLowerCase() === value.trim().toLowerCase()) ?? 'Unknown';
}

/** Mod source named by an advanced-copy header like "{ Implicit Modifier }". */
export function sourceFromHeader(header: string): ModSource | undefined {
  const kind = headerKind(header);
  if (/implicit modifier/i.test(kind)) return 'implicit';
  if (/fractured/i.test(kind)) return 'fractured';
  if (/desecrated/i.test(kind)) return 'desecrated';
  if (/crafted/i.test(kind)) return 'crafted';
  if (/enchant/i.test(kind)) return 'enchant';
  if (/(prefix|suffix|unique) modifier/i.test(kind)) return 'explicit';
  return undefined;
}

/**
 * The words of a header that say what kind of mod it is: "Desecrated Prefix
 * Modifier" out of `{ Desecrated Prefix Modifier "Amanamu's" (Tier: 2) — Life }`.
 * The affix name and tag list after them can hold the same words: the jewel
 * cast speed suffix is "of Enchanting", +# to Level of all Spell Skills is
 * "of the Enchanter" and the quiver bow damage prefix is "Trenchant", and none
 * of them is an enchant.
 */
function headerKind(header: string): string {
  return (header.replace(/^\{\s*/, '').split(/["(—–}]/, 1)[0] ?? '').trim();
}

export function parseModLine(line: string): ItemMod {
  let text = line.replace(ADVANCED_NOTE, '');
  let source: ModSource = 'explicit';
  const suffix = MOD_SUFFIX.exec(text);
  if (suffix) {
    const kind = suffix[1]!.toLowerCase();
    source = (kind === 'added rune' ? 'rune' : kind) as ModSource;
    text = text.slice(0, suffix.index).replace(ADVANCED_NOTE, '');
  }
  if (/^Grants Skill:/i.test(text)) source = 'skill';
  const ranges = rollRanges(text);
  text = text.replace(ADVANCED_RANGE, '$1').trim();
  const mod: ItemMod = { text, source, values: extractNumbers(text) };
  if (ranges && ranges.length === mod.values.length) mod.ranges = ranges;
  return mod;
}

/** A number, and the advanced copy's "(min-max)" after it if there is one. */
const NUMBER_AND_RANGE = /[-+]?\d+(?:\.\d+)?(?:\(([-+]?\d+(?:\.\d+)?)(?:-([-+]?\d+(?:\.\d+)?))?\))?/g;

/** Each number's roll range, in order; undefined when the line shows none at all. */
function rollRanges(text: string): (RollRange | undefined)[] | undefined {
  const ranges: (RollRange | undefined)[] = [];
  let any = false;
  for (const m of text.replace(/(\d),(\d{3})/g, '$1$2').matchAll(NUMBER_AND_RANGE)) {
    if (m[1] === undefined) {
      ranges.push(undefined);
      continue;
    }
    const a = parseFloat(m[1]);
    const b = m[2] === undefined ? a : parseFloat(m[2]);
    ranges.push({ min: Math.min(a, b), max: Math.max(a, b) });
    any = true;
  }
  return any ? ranges : undefined;
}

function parseRequirementsLine(value: string, item: ParsedItem): void {
  const clean = stripAnnotations(value);
  const level = /Level:?\s*(\d+)/i.exec(clean);
  if (level) item.requirements.level = Number(level[1]);
  for (const [key, attr] of [
    ['str', 'Str'],
    ['dex', 'Dex'],
    ['int', 'Int'],
  ] as const) {
    const m = new RegExp(`(\\d+)\\s*${attr}|${attr}:?\\s*(\\d+)`, 'i').exec(clean);
    if (m) item.requirements[key] = Number(m[1] ?? m[2]);
  }
}

export function parseItem(text: string): ParsedItem {
  const sections = splitSections(text);
  const header = sections[0];
  if (!header) throw new ItemParseError('Clipboard is empty');
  // "You cannot use this item. Its stats will be ignored" under the rarity:
  // the name and base are in the next section, which joins the header.
  const cannotUse = header.findIndex((line) => CANNOT_USE.test(line));
  if (cannotUse >= 0) {
    header.splice(cannotUse, 1);
    const named = header.some((line) => !/^(Item Class|Rarity):/i.test(line));
    if (!named && sections[1]) header.push(...sections.splice(1, 1)[0]!);
  }

  const item: ParsedItem = {
    raw: text,
    itemClass: '',
    rarity: 'Unknown',
    baseType: '',
    requirements: {},
    properties: {},
    identified: true,
    corrupted: false,
    mirrored: false,
    mods: [],
  };

  const names: string[] = [];
  let sawRarity = false;
  for (const line of header) {
    const cls = /^Item Class:\s*(.+)$/i.exec(line);
    const rarity = /^Rarity:\s*(.+)$/i.exec(line);
    if (cls) item.itemClass = cls[1]!.trim();
    else if (rarity) {
      item.rarity = parseRarity(rarity[1]!);
      sawRarity = true;
    } else names.push(line);
  }
  if (!sawRarity || names.length === 0) {
    throw new ItemParseError('Clipboard text is not a Path of Exile item');
  }

  if ((item.rarity === 'Rare' || item.rarity === 'Unique') && names.length >= 2) {
    item.name = names[0];
    item.baseType = names[1]!;
  } else {
    item.baseType = names[names.length - 1]!;
  }
  // A normal item's name tells its quality: "Superior" up to the maximum,
  // "Exceptional" past it or with an extra augment socket (1.0). The trade
  // site only knows the plain base (2026-12-17: an "Exceptional Spiny
  // Talisman" search failed with "Unknown item base type").
  // An unidentified rare or unique shows only its base, named the same way
  // ("Superior Volatile Wand").
  const baseOnly = item.rarity === 'Normal' || ((item.rarity === 'Rare' || item.rarity === 'Unique') && names.length === 1);
  if (baseOnly) {
    const prefix = /^(Superior|Exceptional)\s+/.exec(item.baseType);
    if (prefix) {
      item.baseType = item.baseType.slice(prefix[0].length);
      if (prefix[1] === 'Exceptional') item.exceptional = true;
    }
  }

  const collectsMods = EQUIPMENT_RARITIES.includes(item.rarity);
  const isGem = item.rarity === 'Gem' || /gem/i.test(item.itemClass);
  let afterItemLevel = false;

  for (const section of sections.slice(1)) {
    let inRequirementsBlock = false;
    // Advanced copy (Ctrl+Alt+C) labels mods with a header line instead of a
    // suffix, e.g. "{ Implicit Modifier }" above an implicit.
    let headerSource: ModSource | undefined;
    // Lines under such a header are mods; flavour text never has one.
    let labelled = false;
    for (const line of section) {
      if (/^Corrupted$/i.test(line)) {
        item.corrupted = true;
        continue;
      }
      if (/^Twice Corrupted$/i.test(line)) {
        item.corrupted = true;
        item.twiceCorrupted = true;
        continue;
      }
      if (/^Unmodifiable$/i.test(line)) {
        item.unmodifiable = true;
        continue;
      }
      const unidentified = UNIDENTIFIED.exec(line);
      if (unidentified) {
        item.identified = false;
        if (unidentified[1]) item.unidentifiedTier = Number(unidentified[1]);
        continue;
      }
      if (/^Mirrored$/i.test(line)) {
        item.mirrored = true;
        continue;
      }
      if (/^Sanctified$/i.test(line)) {
        item.sanctified = true;
        continue;
      }
      // A flag under the mods (2026-12-15, a bow with a fractured suffix),
      // not a mod line: its fractured mod is marked on the mod itself.
      if (/^Fractured Item$/i.test(line)) continue;
      // Advanced-view headers ("{ Prefix Modifier ... }") and reminder text.
      if (line.startsWith('{')) {
        headerSource = sourceFromHeader(line) ?? headerSource;
        if (/\bmodifier\b/i.test(line)) labelled = true;
        continue;
      }
      if (line.startsWith('(')) continue;

      let m: RegExpExecArray | null;
      if ((m = /^Note:\s*(.+)$/i.exec(line))) {
        item.note = m[1]!.trim();
      } else if ((m = /^Item Level:\s*(\d+)/i.exec(line))) {
        item.itemLevel = Number(m[1]);
        afterItemLevel = true;
      } else if ((m = /^Quality[^:]*:\s*\+?(\d+)%/i.exec(line))) {
        item.quality = Number(m[1]);
      } else if ((m = /^Stack Size:\s*([\d,.\s]+)\/([\d,.\s]+)/i.exec(line))) {
        item.stackSize = {
          current: Number(m[1]!.replace(/[^\d]/g, '')),
          max: Number(m[2]!.replace(/[^\d]/g, '')),
        };
      } else if (/^Requirements:?$/i.test(line)) {
        inRequirementsBlock = true;
      } else if ((m = /^Requires:?\s+(.+)$/i.exec(line))) {
        parseRequirementsLine(m[1]!, item);
      } else if (inRequirementsBlock && /^(Level|Str|Dex|Int)\w*:/i.test(line)) {
        parseRequirementsLine(line, item);
      } else if ((m = /^Sockets:\s*(.+)$/i.exec(line))) {
        item.sockets = m[1]!.split(/[\s-]+/).filter(Boolean).length;
      } else if ((m = /^(?:Waystone|Map) Tier:\s*(\d+)/i.exec(line))) {
        item.waystoneTier = Number(m[1]);
      } else if (!afterItemLevel && (m = /^Area Level:\s*(\d+)/i.exec(line))) {
        item.areaLevel = Number(m[1]);
        item.properties['Area Level'] = m[1]!;
      } else if (isGem && (m = /^Level:\s*(\d+)/i.exec(line))) {
        item.gemLevel = Number(m[1]);
      } else if (collectsMods && afterItemLevel) {
        const mod = parseModLine(line);
        if (headerSource && !MOD_SUFFIX.test(line) && mod.source === 'explicit') mod.source = headerSource;
        if (labelled) mod.labelled = true;
        item.mods.push(mod);
      } else if ((m = /^([A-Z][\w' ]*?):\s+(.+)$/.exec(line))) {
        item.properties[m[1]!] = stripAnnotations(m[2]!);
      }
    }
  }

  const equipment = collectsMods ? equipmentStats(item.properties) : undefined;
  if (equipment) item.equipment = equipment;
  return item;
}
