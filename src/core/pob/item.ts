/**
 * Path of Building's item text, turned into the text the game copies
 * (Ctrl+C), so the app's item parser and price check search builder work on
 * a build's items as they do on an item hovered in game.
 *
 * PoB's format (Item.lua BuildRaw, PoE2 fork, checked 2026-12-21):
 *
 *   Rarity: RARE
 *   Viper Ward
 *   Runeforged Saintly Crown
 *   Armour: 240                      (defences after mods and quality)
 *   Unique ID: ...
 *   Item Level: 81
 *   Quality: 20
 *   Sockets: S
 *   Rune: Greater Iron Rune
 *   LevelReq: 70
 *   Implicits: 3                     (rune, enchant and implicit lines that follow)
 *   {enchant}{rune}18% increased Armour, Evasion and Energy Shield
 *   {enchant}{rune}Bonded: +20 to maximum Life
 *   26% increased Armour and Energy Shield
 *   {range:0.5}+(60-69) to maximum Life   (an unrolled range: PoB's roll is the {range})
 *   Corrupted
 */
import gearBases from '../filter/gear-bases.json';

export interface PobItemHeader {
  /** Normal, Magic, Rare, Unique (PoB writes them in capitals). */
  rarity: string;
  /** A rare's or unique's name. */
  name?: string;
  /** The base type; for a magic item, its whole name. */
  base: string;
}

/** The value PoB rolls an unrolled range at when the item doesn't say (main.defaultItemAffixQuality). */
const DEFAULT_RANGE = 0.5;

const KNOWN_RARITIES: Record<string, string> = {
  NORMAL: 'Normal',
  MAGIC: 'Magic',
  RARE: 'Rare',
  UNIQUE: 'Unique',
  RELIC: 'Unique',
};

/** Game item class by base type name, from the gear list Path of Building gives (gear-bases.json). */
const CLASS_BY_BASE = new Map<string, string>((gearBases as { bases: { n: string; c: string }[] }).bases.map((b) => [b.n, b.c]));
/** Longest base names first, so "Ultimate Life Flask" is found in a magic flask's name before "Life Flask". */
const BASES_BY_LENGTH = [...CLASS_BY_BASE.keys()].sort((a, b) => b.length - a.length);

/** The game's item class for a base type ("Topaz Ring" -> "Rings"), or for a magic item's whole name. */
export function baseClass(base: string): string | undefined {
  const exact = CLASS_BY_BASE.get(base);
  if (exact) return exact;
  // Flasks and charms aren't in the gear list.
  if (/\bLife Flask\b/i.test(base)) return 'Life Flasks';
  if (/\bMana Flask\b/i.test(base)) return 'Mana Flasks';
  if (/\bCharm\b/i.test(base)) return 'Charms';
  // Timeless jewels only come as uniques, so they aren't in the list either.
  if (/^Timeless Jewel$/i.test(base)) return 'Jewels';
  // A magic item's name has the base inside it.
  const inside = BASES_BY_LENGTH.find((b) => base.includes(b));
  return inside ? CLASS_BY_BASE.get(inside) : undefined;
}

/** The base type inside a magic item's name ("Seething Ultimate Mana Flask of the Bountiful" has none in the gear list). */
export function baseIn(name: string): string | undefined {
  if (CLASS_BY_BASE.has(name)) return name;
  return BASES_BY_LENGTH.find((b) => name.includes(b));
}

function lines(raw: string): string[] {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Text copied from Path of Building (capital rarity, "Implicits: N"), not from the game. */
export function isPobItemText(text: string): boolean {
  const all = lines(text);
  return /^Rarity:\s*[A-Z]+$/.test(all[0] ?? '') && all.some((l) => /^Implicits:\s*\d+$/.test(l)) && !all.some((l) => /^-{4,}$/.test(l));
}

/** Rarity, name and base of a PoB item. */
export function pobItemHeader(raw: string): PobItemHeader {
  const all = lines(raw);
  const rarityLine = /^Rarity:\s*(\w+)/i.exec(all[0] ?? '');
  const rarity = KNOWN_RARITIES[(rarityLine?.[1] ?? '').toUpperCase()] ?? titleCase(rarityLine?.[1] ?? 'Normal');
  const start = rarityLine ? 1 : 0;
  if ((rarity === 'Rare' || rarity === 'Unique') && all[start + 1] !== undefined && !isKeyLine(all[start + 1]!)) {
    return { rarity, name: all[start], base: all[start + 1]! };
  }
  return { rarity, base: all[start] ?? '' };
}

function titleCase(word: string): string {
  return word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word;
}

/** A "Key: value" line of PoB's item header. */
function isKeyLine(line: string): boolean {
  return /^(Item Level|Quality|Sockets|Rune|LevelReq|Implicits|Unique ID|Armour|Evasion|Energy Shield|Ward|Runic Ward|Spirit|League|Crafted|Prefix|Suffix|Variant|Selected Variant|Charm Slots|Base Type Id|Talisman Tier|Radius|Limited to|Requires Class|Catalyst|CatalystQuality|Has Alt Variant|Selected Alt Variant)\b.*:/.test(
    line,
  );
}

/** "+(60-69) to maximum Life" rolled at `range` (0-1), the way PoB rolls it: whole numbers unless the range has decimals. */
export function applyRange(line: string, range: number): string {
  return line.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_whole, a: string, b: string) => {
    const lo = Number(a);
    const hi = Number(b);
    const decimals = Math.max(decimalPlaces(a), decimalPlaces(b));
    const value = lo + (hi - lo) * Math.min(1, Math.max(0, range));
    const factor = 10 ** decimals;
    return String(Math.round(value * factor) / factor);
  });
}

function decimalPlaces(n: string): number {
  const dot = n.indexOf('.');
  return dot < 0 ? 0 : n.length - dot - 1;
}

interface ModLine {
  text: string;
  rune: boolean;
  enchant: boolean;
  crafted: boolean;
  fractured: boolean;
  desecrated: boolean;
}

/**
 * A mod line without PoB's {tags}, its range rolled, or undefined when it
 * doesn't apply: switched off, another variant's, or a rune's Bonded line
 * (only for some classes; the game doesn't show it as the item's own).
 */
function modLine(line: string, variant: number | undefined): ModLine | undefined {
  const mod: ModLine = { text: '', rune: false, enchant: false, crafted: false, fractured: false, desecrated: false };
  let range: number | undefined;
  let rest = line;
  for (let m = /^\{([^}]*)\}/.exec(rest); m; m = /^\{([^}]*)\}/.exec(rest)) {
    rest = rest.slice(m[0].length);
    const [tag, value = ''] = m[1]!.split(':', 2) as [string, string?];
    switch (tag.trim().toLowerCase()) {
      case 'rune':
        mod.rune = true;
        break;
      case 'enchant':
        mod.enchant = true;
        break;
      case 'crafted':
        mod.crafted = true;
        break;
      case 'fractured':
        mod.fractured = true;
        break;
      case 'desecrated':
        mod.desecrated = true;
        break;
      case 'disabled':
        return undefined;
      case 'range':
        range = Number(value);
        break;
      case 'variant':
        if (variant !== undefined && !value.split(',').map(Number).includes(variant)) return undefined;
        break;
    }
  }
  if (/^Bonded:/i.test(rest)) return undefined;
  mod.text = applyRange(rest, range !== undefined && Number.isFinite(range) ? range : DEFAULT_RANGE);
  return mod.text ? mod : undefined;
}

export interface PobItemOptions {
  /** The selected variant of a unique with several (the <Item variant="..."> attribute). */
  variant?: number;
  /** The game item class, when the caller knows it better than the base list. */
  itemClass?: string;
}

/**
 * The item as the game would copy it: "Item Class:", "Rarity:", name and
 * base, properties, requirements, sockets, item level, then the implicit and
 * explicit mods with the game's "(rune)", "(implicit)" and the like after
 * them.
 */
export function pobItemText(raw: string, options: PobItemOptions = {}): string {
  const all = lines(raw);
  const header = pobItemHeader(raw);
  let i = 1 + (header.name ? 2 : 1);
  const properties: string[] = [];
  let itemLevel: number | undefined;
  let quality: number | undefined;
  let sockets = 0;
  let levelReq: number | undefined;
  let implicitCount = 0;
  let variant = options.variant;
  for (; i < all.length; i++) {
    const line = all[i]!;
    let m: RegExpExecArray | null;
    if ((m = /^Implicits:\s*(\d+)/.exec(line))) {
      implicitCount = Number(m[1]);
      i++;
      break;
    }
    if ((m = /^(Armour|Evasion|Evasion Rating|Energy Shield|Ward|Runic Ward|Spirit):\s*([\d.]+)/.exec(line))) {
      const name = m[1] === 'Evasion' ? 'Evasion Rating' : m[1] === 'Ward' ? 'Runic Ward' : m[1]!;
      if (Number(m[2]) > 0) properties.push(`${name}: ${m[2]} (augmented)`);
    } else if ((m = /^Item Level:\s*(\d+)/.exec(line))) itemLevel = Number(m[1]);
    else if ((m = /^Quality:\s*(\d+)/.exec(line))) quality = Number(m[1]);
    else if ((m = /^Sockets:\s*(.+)$/.exec(line))) sockets = m[1]!.split(/\s+/).filter((s) => /^S$/i.test(s)).length;
    else if ((m = /^LevelReq:\s*(\d+)/.exec(line))) levelReq = Number(m[1]);
    else if ((m = /^Selected Variant:\s*(\d+)/.exec(line)) && variant === undefined) variant = Number(m[1]);
  }

  const flags: string[] = [];
  const implicitMods: ModLine[] = [];
  const explicitMods: ModLine[] = [];
  for (let k = 0; i < all.length; i++, k++) {
    const line = all[i]!;
    if (/^(Corrupted|Twice Corrupted|Mirrored|Sanctified)$/.test(line)) {
      flags.push(line);
      continue;
    }
    const mod = modLine(line, variant);
    if (!mod) continue;
    (k < implicitCount ? implicitMods : explicitMods).push(mod);
  }

  const itemClass = options.itemClass ?? baseClass(header.base);
  const out: string[][] = [];
  const head = [...(itemClass ? [`Item Class: ${itemClass}`] : []), `Rarity: ${header.rarity}`];
  if (header.name) head.push(header.name);
  head.push(header.base);
  out.push(head);
  const props = [...(quality ? [`Quality: +${quality}% (augmented)`] : []), ...properties];
  if (props.length) out.push(props);
  if (levelReq) out.push([`Requires: Level ${levelReq}`]);
  if (sockets) out.push([`Sockets: ${Array.from({ length: sockets }, () => 'S').join(' ')} `]);
  out.push([`Item Level: ${itemLevel ?? 1}`]);
  if (implicitMods.length) out.push(implicitMods.map((m) => suffixed(m, 'implicit')));
  if (explicitMods.length) out.push(explicitMods.map((m) => suffixed(m, 'explicit')));
  if (flags.length) out.push(flags);
  return out.map((section) => section.join('\n')).join('\n--------\n');
}

function suffixed(mod: ModLine, place: 'implicit' | 'explicit'): string {
  // Lines spread over two rows in PoB stay one line each.
  const text = mod.text;
  if (/^Grants Skill:/i.test(text)) return text;
  if (mod.rune) return `${text} (rune)`;
  if (mod.enchant) return `${text} (enchant)`;
  if (mod.fractured) return `${text} (fractured)`;
  if (mod.desecrated) return `${text} (desecrated)`;
  if (mod.crafted) return `${text} (crafted)`;
  return place === 'implicit' ? `${text} (implicit)` : text;
}
