/**
 * The item maker: any gear, flask or charm, made from the bases, modifiers,
 * runes, corruptions, anointments and uniques Path of Building knows
 * (item-maker.lua's itemData), or an existing item read back so it can be
 * changed. What comes out is item text in PoB's format, which PoB calculates
 * with, the app's item reader shows, and PoB itself can paste. Jewels have
 * their own maker (jewel-maker.ts).
 */
import { STAT_KINDS, statKind } from './stat-kinds';
import {
  clampRoll,
  parseUnique,
  patchVariants,
  rangesIn,
  rareName,
  uniqueBase,
  uniqueChoices,
  uniqueLines,
  type Range,
  type UniqueChoice,
  type UniqueJewel,
  type UniquePick,
} from './jewel-maker';

// ------------------------------------------------------------ what PoB offers

export interface MakerBase {
  /** PoB's id for it: two bases can share a name (Two-Stone Ring comes in three kinds). */
  id: string;
  name: string;
  type: string;
  subType?: string;
  tags: string[];
  /** Which modifier list it rolls from: "Item", "Flask", "Charm"... */
  pool: string;
  /** Only comes as a unique. */
  hidden?: boolean;
  /** Another base has the same name, so the item's text needs the id. */
  shared?: boolean;
  req: { level: number; str: number; dex: number; int: number };
  implicits: { text: string; tags: string[] }[];
  /** The most quality it normally takes; none for jewellery, which takes catalysts. */
  quality?: number;
  /** The most rune sockets it can have. */
  sockets: number;
  spirit?: number;
  /** What runes in it count as: "armour" and "boots". */
  augments: string[];
  weapon?: { min: number; max: number; crit: number; speed: number };
  armour?: { armour?: number; evasion?: number; energyShield?: number; ward?: number; block?: number };
  flask?: { life?: number; mana?: number };
  /** A charm's effect. */
  buff?: string[];
}

/** Where a modifier comes from, when it isn't a normal roll. */
export type ModSource = 'desecrated' | 'bloodmarked' | 'corrupted' | 'glimpse';

export interface MakerMod {
  id: string;
  type: 'Prefix' | 'Suffix' | 'Corrupted' | 'SpecialCorrupted';
  affix?: string;
  lines: string[];
  /** Only one modifier of a group goes on an item. */
  group: string;
  /** The item level it needs. */
  level: number;
  /** Base tags in the order PoB checks them; the first one a base has decides ("!ring" = not on rings). */
  keys: string[];
  /** What kinds of modifier it is ("life", "fire"): catalysts work by these. */
  tags: string[];
  source?: ModSource;
  /** The Abyssal lord whose desecrated modifier it is. */
  lord?: string;
  pool?: string;
  /** PoB's sort order for its first stat. */
  order: number;
}

export interface MakerRune {
  name: string;
  /** Rune, SoulCore, Idol, AbyssalEye, CongealedMist. */
  type: string;
  limit?: number;
  level: number;
  unique: boolean;
  jewellery: boolean;
  bound: boolean;
  order: number;
  /** What it gives, by what it's socketed in ("weapon", "armour", "boots"...). */
  slots: Record<string, { lines: string[]; bonded: string[] }>;
}

export interface MakerCatalyst {
  name: string;
  label: string;
  tags: string[];
}

export interface MakerEssence {
  name: string;
  level: number;
  /** The modifier it puts on each kind of item ("Ring", "Body Armour", "Crest Shield"...). */
  mods: Record<string, string>;
}

export interface ItemData {
  bases: MakerBase[];
  mods: MakerMod[];
  runes: MakerRune[];
  catalysts: MakerCatalyst[];
  essences: MakerEssence[];
  anoints: { name: string; lines: string[] }[];
  uniques: { raw: string; flavour?: string }[];
  /** The spawn tags a socketed influence rune adds, by what it's socketed in ("boots": chronomancy). */
  influences: Record<string, string[]>;
  /** Modifiers alloys put on an item, by base name (from the crafting simulator's data; PoB doesn't say). */
  alloys: { name: string; id: string; bases: string[] }[];
}

type Raw = Record<string, unknown>;
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x): x is Raw => !!x && typeof x === 'object') : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const number = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const map = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});

function numbers<K extends string>(v: unknown, keys: readonly K[]): Partial<Record<K, number>> | undefined {
  const r = map(v);
  const out: Partial<Record<K, number>> = {};
  for (const k of keys) {
    const n = number(r[k]);
    if (n) out[k] = n;
  }
  return Object.keys(out).length ? out : undefined;
}

const MOD_TYPES = new Set(['Prefix', 'Suffix', 'Corrupted', 'SpecialCorrupted']);

/** item-maker.lua's itemData, checked (its empty maps can arrive as []). */
export function readItemData(raw: unknown): ItemData {
  const r = map(raw);
  const bases: MakerBase[] = [];
  for (const b of list(r.bases)) {
    const id = text(b.id);
    const name = text(b.name);
    const type = text(b.type);
    if (!id || !name || !type) continue;
    const req = map(b.req);
    const base: MakerBase = {
      id,
      name,
      type,
      tags: strings(b.tags),
      pool: text(b.pool) ?? 'Item',
      req: { level: number(req.level) ?? 0, str: number(req.str) ?? 0, dex: number(req.dex) ?? 0, int: number(req.int) ?? 0 },
      implicits: list(b.implicits).flatMap((l) => (text(l.text) ? [{ text: l.text as string, tags: strings(l.tags) }] : [])),
      sockets: number(b.sockets) ?? 0,
      augments: strings(b.augments),
    };
    const subType = text(b.subType);
    if (subType) base.subType = subType;
    if (b.hidden) base.hidden = true;
    if (b.shared) base.shared = true;
    const quality = number(b.quality);
    if (quality) base.quality = quality;
    const spirit = number(b.spirit);
    if (spirit) base.spirit = spirit;
    const weapon = numbers(b.weapon, ['min', 'max', 'crit', 'speed'] as const);
    if (weapon) base.weapon = { min: weapon.min ?? 0, max: weapon.max ?? 0, crit: weapon.crit ?? 0, speed: weapon.speed ?? 0 };
    const armour = numbers(b.armour, ['armour', 'evasion', 'energyShield', 'ward', 'block'] as const);
    if (armour) base.armour = armour;
    const flask = numbers(b.flask, ['life', 'mana'] as const);
    if (flask) base.flask = flask;
    const buff = strings(b.buff);
    if (buff.length) base.buff = buff;
    bases.push(base);
  }

  const mods: MakerMod[] = [];
  for (const m of list(r.mods)) {
    const id = text(m.id);
    const lines = strings(m.lines);
    if (!id || !lines.length || typeof m.type !== 'string' || !MOD_TYPES.has(m.type)) continue;
    const mod: MakerMod = {
      id,
      type: m.type as MakerMod['type'],
      // PoB writes a two-line stat as one line with a break in it.
      lines: lines.flatMap((l) => l.split('\n')),
      group: text(m.group) ?? id,
      level: number(m.level) ?? 1,
      keys: strings(m.keys),
      tags: strings(m.tags),
      order: number(m.order) ?? 0,
    };
    const affix = text(m.affix);
    if (affix) mod.affix = affix;
    if (m.source === 'desecrated' || m.source === 'bloodmarked' || m.source === 'corrupted' || m.source === 'glimpse') mod.source = m.source;
    const lord = text(m.lord);
    if (lord) mod.lord = lord;
    const pool = text(m.pool);
    if (pool) mod.pool = pool;
    mods.push(mod);
  }

  const runes: MakerRune[] = [];
  for (const x of list(r.runes)) {
    const name = text(x.name);
    if (!name) continue;
    const slots: MakerRune['slots'] = {};
    for (const [slot, s] of Object.entries(map(x.slots))) {
      const lines = strings(map(s).lines);
      const bonded = strings(map(s).bonded);
      if (lines.length || bonded.length) slots[slot] = { lines, bonded };
    }
    const rune: MakerRune = {
      name,
      type: text(x.type) ?? 'Rune',
      level: number(x.level) ?? 0,
      unique: x.unique === true,
      jewellery: x.jewellery === true,
      bound: x.bound === true,
      order: number(x.order) ?? 0,
      slots,
    };
    const limit = number(x.limit);
    if (limit) rune.limit = limit;
    runes.push(rune);
  }

  const influences: ItemData['influences'] = {};
  for (const [slot, tags] of Object.entries(map(r.influences))) influences[slot] = strings(tags);

  return {
    bases,
    mods,
    runes,
    catalysts: list(r.catalysts).flatMap((c) => (text(c.name) ? [{ name: c.name as string, label: text(c.label) ?? (c.name as string), tags: strings(c.tags) }] : [])),
    essences: list(r.essences).flatMap((e) => {
      const name = text(e.name);
      const puts = Object.entries(map(e.mods)).filter((x): x is [string, string] => typeof x[1] === 'string');
      return name ? [{ name, level: number(e.level) ?? 0, mods: Object.fromEntries(puts) }] : [];
    }),
    anoints: list(r.anoints).flatMap((a) => (text(a.name) ? [{ name: a.name as string, lines: strings(a.lines) }] : [])),
    uniques: list(r.uniques).flatMap((u) => (text(u.raw) ? [{ raw: u.raw as string, ...(text(u.flavour) ? { flavour: u.flavour as string } : {}) }] : [])),
    influences,
    alloys: list(r.alloys).flatMap((a) => (text(a.name) && text(a.id) ? [{ name: a.name as string, id: a.id as string, bases: strings(a.bases) }] : [])),
  };
}

/** What item-maker.lua's itemCheck answers: the item as PoB reads it. */
export interface ItemCheck {
  /** Its full text: rune lines worked out, defences filled in, ready to paste into PoB. */
  text: string;
  name?: string;
  base: string;
  baseId: string;
  rarity: string;
  req: { level: number; str: number; dex: number; int: number };
  quality?: number;
  /** Which stats its catalyst raises ("Attribute") and by how much. */
  catalyst?: { label: string; quality: number };
  spirit?: number;
  charms?: number;
  sockets: number;
  /** How many of each fit. */
  prefixes: number;
  suffixes: number;
  armour?: { armour?: number; evasion?: number; energyShield?: number; ward?: number; block?: number };
  weapon?: { damage: { type: string; min: number; max: number }[]; crit?: number; speed?: number; dps?: number; physicalDps?: number; elementalDps?: number };
  flask?: { life?: number; mana?: number; duration?: number; charges?: number; used?: number };
  lines: CheckedLine[];
  /** The runes PoB lets into its sockets. */
  runes?: string[];
}

export interface CheckedLine {
  text: string;
  place: 'rune' | 'enchant' | 'implicit' | 'explicit';
  /** Whether PoB understands it (a line it doesn't changes none of its numbers). */
  ok: boolean;
  /** What it gives with a catalyst's quality on top, as the game shows it. */
  raised?: string;
  /** A rune's Bonded line: only counts for characters that can use it. */
  bonded?: boolean;
  crafted?: boolean;
  fractured?: boolean;
  desecrated?: boolean;
}

export function readItemCheck(raw: unknown): ItemCheck {
  const r = map(raw);
  const req = map(r.req);
  const check: ItemCheck = {
    text: text(r.text) ?? '',
    base: text(r.base) ?? '',
    baseId: text(r.baseId) ?? '',
    rarity: text(r.rarity) ?? 'NORMAL',
    req: { level: number(req.level) ?? 0, str: number(req.str) ?? 0, dex: number(req.dex) ?? 0, int: number(req.int) ?? 0 },
    sockets: number(r.sockets) ?? 0,
    prefixes: number(r.prefixes) ?? 0,
    suffixes: number(r.suffixes) ?? 0,
    lines: list(r.lines).flatMap((l): CheckedLine[] => {
      const line = text(l.text);
      const place = l.place;
      if (!line || (place !== 'rune' && place !== 'enchant' && place !== 'implicit' && place !== 'explicit')) return [];
      return [
        {
          text: line,
          place,
          ok: l.ok !== false,
          ...(text(l.raised) ? { raised: l.raised as string } : {}),
          ...(l.bonded ? { bonded: true } : {}),
          ...(l.crafted ? { crafted: true } : {}),
          ...(l.fractured ? { fractured: true } : {}),
          ...(l.desecrated ? { desecrated: true } : {}),
        },
      ];
    }),
  };
  const name = text(r.name);
  if (name) check.name = name;
  for (const k of ['quality', 'spirit', 'charms'] as const) {
    const n = number(r[k]);
    if (n) check[k] = n;
  }
  const armour = numbers(r.armour, ['armour', 'evasion', 'energyShield', 'ward', 'block'] as const);
  if (armour) check.armour = armour;
  const flask = numbers(r.flask, ['life', 'mana', 'duration', 'charges', 'used'] as const);
  if (flask) check.flask = flask;
  if (r.weapon && typeof r.weapon === 'object') {
    const w = map(r.weapon);
    check.weapon = {
      ...numbers(w, ['crit', 'speed', 'dps', 'physicalDps', 'elementalDps'] as const),
      damage: list(w.damage).flatMap((d) => (text(d.type) && number(d.max) !== undefined ? [{ type: d.type as string, min: number(d.min) ?? 0, max: number(d.max)! }] : [])),
    };
  }
  const catalyst = map(r.catalyst);
  if (text(catalyst.label) && number(catalyst.quality)) check.catalyst = { label: catalyst.label as string, quality: catalyst.quality as number };
  if (Array.isArray(r.runes)) check.runes = strings(r.runes);
  return check;
}

/**
 * The item the way poe.ninja's builds write theirs: no kinds of modifier on
 * its lines, and a catalyst's quality worked into the numbers instead. Some
 * jewels count the kinds, so one item with them on a build without would
 * look better than it is.
 */
export function untaggedText(check: ItemCheck): string {
  const raised = check.lines.filter((l) => l.raised);
  return check.text
    .split('\n')
    .flatMap((line) => {
      if (check.catalyst && /^Catalyst(Quality)?:/.test(line)) return [];
      const m = /^((?:\{[^}]*\})*)(.*)$/.exec(line)!;
      const at = raised.findIndex((l) => l.text === m[2]);
      return [m[1]!.replace(/\{tags:[^}]*\}/g, '') + (at < 0 ? m[2]! : raised.splice(at, 1)[0]!.raised!)];
    })
    .join('\n');
}

// ------------------------------------------------------------ kinds of item

export interface ItemKind {
  id: string;
  /** "Body Armours", as a heading and the game's item class. */
  itemClass: string;
  label: string;
  group: 'Armour' | 'Jewellery' | 'One-handed' | 'Two-handed' | 'Off hand' | 'Flasks and charms';
  type: string;
  subType?: string;
}

const kind = (group: ItemKind['group'], label: string, itemClass: string, type: string, subType?: string): ItemKind => ({
  id: subType === undefined ? type : `${type}:${subType}`,
  group,
  label,
  itemClass,
  type,
  ...(subType === undefined ? {} : { subType }),
});

/** Every kind of item the maker makes, in the order it lists them. */
export const ITEM_KINDS: ItemKind[] = [
  kind('Armour', 'Helmets', 'Helmets', 'Helmet'),
  kind('Armour', 'Body armours', 'Body Armours', 'Body Armour'),
  kind('Armour', 'Gloves', 'Gloves', 'Gloves'),
  kind('Armour', 'Boots', 'Boots', 'Boots'),
  kind('Jewellery', 'Amulets', 'Amulets', 'Amulet'),
  kind('Jewellery', 'Rings', 'Rings', 'Ring'),
  kind('Jewellery', 'Belts', 'Belts', 'Belt'),
  kind('One-handed', 'Wands', 'Wands', 'Wand'),
  kind('One-handed', 'Sceptres', 'Sceptres', 'Sceptre'),
  kind('One-handed', 'Spears', 'Spears', 'Spear'),
  kind('One-handed', 'Daggers', 'Daggers', 'Dagger'),
  kind('One-handed', 'One-hand swords', 'One Hand Swords', 'One Hand Sword'),
  kind('One-handed', 'One-hand maces', 'One Hand Maces', 'One Hand Mace'),
  kind('One-handed', 'Traps', 'Traps', 'Trap'),
  kind('Two-handed', 'Bows', 'Bows', 'Bow'),
  kind('Two-handed', 'Crossbows', 'Crossbows', 'Crossbow'),
  kind('Two-handed', 'Quarterstaves', 'Quarterstaves', 'Staff', 'Warstaff'),
  kind('Two-handed', 'Staves', 'Staves', 'Staff', ''),
  kind('Two-handed', 'Talismans', 'Talismans', 'Talisman'),
  kind('Two-handed', 'Two-hand swords', 'Two Hand Swords', 'Two Hand Sword'),
  kind('Two-handed', 'Two-hand maces', 'Two Hand Maces', 'Two Hand Mace'),
  kind('Off hand', 'Quivers', 'Quivers', 'Quiver'),
  kind('Off hand', 'Foci', 'Foci', 'Focus'),
  kind('Off hand', 'Tower shields', 'Tower Shields', 'Shield', 'Armour'),
  kind('Off hand', 'Bucklers', 'Bucklers', 'Shield', 'Evasion'),
  kind('Off hand', 'Crest shields', 'Crest Shields', 'Shield', 'Armour/Energy Shield'),
  kind('Off hand', 'Targes', 'Targes', 'Shield', 'Armour/Evasion'),
  kind('Flasks and charms', 'Life flasks', 'Life Flasks', 'Flask', 'Life'),
  kind('Flasks and charms', 'Mana flasks', 'Mana Flasks', 'Flask', 'Mana'),
  kind('Flasks and charms', 'Charms', 'Charms', 'Charm'),
];

/** The kind a base belongs to (none for the ones the game doesn't have yet: claws, axes, flails). */
export function kindOf(base: Pick<MakerBase, 'type' | 'subType'>): ItemKind | undefined {
  return ITEM_KINDS.find((k) => k.type === base.type && (k.subType === undefined || k.subType === (base.subType ?? '')));
}

const NAME_ENDS: Record<string, string[]> = {
  Helmet: ['Crown', 'Dome', 'Visage', 'Crest', 'Veil'],
  'Body Armour': ['Shell', 'Mantle', 'Carapace', 'Ward', 'Shroud'],
  Gloves: ['Grip', 'Claw', 'Touch', 'Fist', 'Clutches'],
  Boots: ['Stride', 'Trail', 'Hoof', 'Pace', 'Track'],
  Amulet: ['Talisman', 'Pendant', 'Collar', 'Locket', 'Choker'],
  Ring: ['Band', 'Coil', 'Loop', 'Knot', 'Circle'],
  Belt: ['Cord', 'Buckle', 'Strap', 'Clasp', 'Lash'],
  Quiver: ['Barb', 'Flight', 'Quill', 'Arrow'],
  Focus: ['Sigil', 'Lens', 'Glyph', 'Beacon'],
  Shield: ['Bastion', 'Rampart', 'Aegis', 'Bulwark'],
  '': ['Edge', 'Bane', 'Song', 'Bite', 'Call', 'Thirst'],
};

/** A rare-style name for gear of this type: "Storm Band" for a ring. */
export function gearName(type: string, seed?: number): string {
  return rareName(seed, NAME_ENDS[type] ?? NAME_ENDS['']);
}

/** The names data.essences uses for a base's kind. */
function essenceTypes(base: MakerBase): string[] {
  if (base.type === 'Staff') return [base.subType ?? 'Staff'];
  if (base.type === 'Trap') return ['TrapTool'];
  if (base.type === 'Shield') {
    const own = { Armour: 'TowerShield', Evasion: 'Buckler', 'Armour/Energy Shield': 'CrestShield', 'Armour/Evasion': 'Targe' }[base.subType ?? ''];
    return own ? [own, 'Shield'] : ['Shield'];
  }
  return [base.type];
}

// ------------------------------------------------------------ the item being made

/** A line with its rolls: a base's implicit, a unique's line, a corruption, or one typed by hand. */
export interface MadeLine {
  /** With its ranges ("+(10-20) to Spirit"); plain text once it has none. */
  text: string;
  values: number[];
  tags?: string[];
  /** PoB's line flags: fractured, desecrated, crafted, mutated, unscalable... */
  flags?: string[];
  /** Typed or changed by hand. */
  own?: boolean;
}

export interface MadeMod {
  id: string;
  /** One per range across its lines. */
  values: number[];
  state?: ModState;
}

export type ModState = 'fractured' | 'desecrated' | 'crafted';

export type MadeRarity = 'Normal' | 'Magic' | 'Rare' | 'Unique';

export interface MadeItem {
  /** PoB's base id. */
  base: string;
  rarity: MadeRarity;
  /** A rare's or unique's name. */
  name: string;
  itemLevel: number;
  /** The level it needs, when its text said one its modifiers don't explain. */
  levelReq?: number;
  quality: number;
  /** A catalyst's name on jewellery, with its quality in `quality`. */
  catalyst?: string;
  /** One rune name per socket ('' = empty). */
  sockets: string[];
  implicits: MadeLine[];
  /** Corruption enchantments and anointments. */
  enchants: MadeLine[];
  mods: MadeMod[];
  /** Lines that aren't from the modifier lists: a unique's own, or typed by hand. */
  lines: MadeLine[];
  unique?: { key: string; variant?: number; alts?: (number | undefined)[]; groups?: Record<number, number> };
  corrupted?: boolean;
  twiceCorrupted?: boolean;
  mirrored?: boolean;
  sanctified?: boolean;
}

/** One stat a base can roll, with its tiers. */
export interface ModFamily {
  key: string;
  type: 'Prefix' | 'Suffix';
  /** Its lines with "#" for each number, for searching and showing. */
  lines: string[];
  /** Best first. */
  tiers: MakerMod[];
  /** "Desecrated", "Essence of the Breach", "Chronomancy rune"...; none for normal rolls. */
  from?: string;
  source: 'normal' | 'desecrated' | 'bloodmarked' | 'essence' | 'alloy' | 'influence';
}

export const DEFAULT_ITEM_LEVEL = 82;
/** Corrupted items show at most this many corruption enchantments. */
export const MAX_CORRUPTIONS = 2;

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

/** A line with every number (and range) as "#", so tiers of one stat and rolled lines read the same. */
export function template(line: string): string {
  // "+(5-10)" and "-(5-3)" keep their sign as part of the number, as a rolled line has it.
  return line.replace(RANGE, '#').replace(/[+-]?\d+(?:\.\d+)?/g, '#').replace(/[+-]#/g, '#');
}

interface Span {
  min: number;
  max: number;
  /** Its place among the line's ranges; undefined for a fixed number. */
  range?: number;
}

/** The numbers of a modifier line in order: a range, or a fixed value. */
function spans(line: string): Span[] {
  const out: Span[] = [];
  let ranges = 0;
  for (const m of line.matchAll(/([+-]?)(?:\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|(\d+(?:\.\d+)?))/g)) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[4] !== undefined) out.push({ min: sign * Number(m[4]), max: sign * Number(m[4]) });
    else {
      const a = sign * Number(m[2]);
      const b = sign * Number(m[3]);
      out.push({ min: Math.min(a, b), max: Math.max(a, b), range: ranges++ });
    }
  }
  return out;
}

/** The numbers in a rolled line, signs kept. */
function valuesIn(line: string): number[] {
  return [...line.matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}

const EPS = 0.0051;
const fits = (v: number, s: Span) => v >= s.min - EPS && v <= s.max + EPS;

/** The roll (as the line's range shows it) for a signed value. */
function rollFor(line: string, spansOf: Span[], values: number[]): number[] {
  const ranges = rangesIn(line);
  const out = ranges.map((r) => clampRoll(r, undefined));
  // Kept as read, not on the range's step: an imported "7.31%" stays 7.31%.
  const inside = (r: Range, v: number) => Math.min(r.max, Math.max(r.min, v));
  spansOf.forEach((s, i) => {
    if (s.range === undefined || values[i] === undefined) return;
    const r = ranges[s.range]!;
    // "-(20-5)%" shows its range without the minus.
    out[s.range] = inside(r, r.min >= 0 && values[i]! < 0 ? -values[i]! : values[i]!);
  });
  return out;
}

/** A line matched against a template with ranges: its rolls, or undefined when it's another line or out of range. */
export function matchLine(withRanges: string, rolled: string, loose = false): number[] | undefined {
  if (template(withRanges) !== template(rolled)) return undefined;
  const s = spans(withRanges);
  const v = valuesIn(rolled);
  if (s.length !== v.length) return undefined;
  if (!loose && !s.every((x, i) => fits(v[i]!, x))) return undefined;
  return rollFor(withRanges, s, v);
}

/** How many numbers of a mod's lines roll. */
export function modRolls(mod: Pick<MakerMod, 'lines'>): Range[] {
  return mod.lines.flatMap((l) => rangesIn(l));
}

function rolled(lines: readonly string[], values: readonly number[]): string[] {
  let at = 0;
  return lines.map((line) => {
    const n = rangesIn(line).length;
    const out = roll(line, values.slice(at, at + n));
    at += n;
    return out;
  });
}

/** A line with its ranges swapped for these rolls, to two decimals at most (the middle when one isn't given). */
function roll(line: string, values: readonly (number | undefined)[]): string {
  const ranges = rangesIn(line);
  let i = 0;
  return line
    .replace(RANGE, () => {
      const r = ranges[i]!;
      const v = values[i++];
      return String(v === undefined || !Number.isFinite(v) ? clampRoll(r, undefined) : Number(Math.min(r.max, Math.max(r.min, v)).toFixed(2)));
    })
    .replace(/\+-(?=\d)/g, '-');
}

export function rolledLine(line: MadeLine): string {
  return roll(line.text, line.values);
}

/** What a modifier's lines say with these rolls. */
export function rolledMod(mod: Pick<MakerMod, 'lines'>, values: readonly number[]): string[] {
  return rolled(mod.lines, values);
}

/** Values part of the way through each range: 0 the low end, 1 the top (for a "reduced" line, the top is still the better end). */
export function rollsAt(lines: readonly string[], part: number): number[] {
  return lines.flatMap((line) => rangesIn(line).map((r) => clampRoll(r, r.min + (r.max - r.min) * part)));
}

/** Lines whose number the item's level or luck decides, not a craft: start them at the top. */
const TOP_ROLL = /^(Grants Skill: Level|Has \(\d+-\d+\) Charm Slot)/;

function freshLine(text: string, tags?: string[], flags?: string[], implicit = false): MadeLine {
  const line: MadeLine = { text, values: rollsAt([text], implicit && TOP_ROLL.test(text) ? 1 : 0.5) };
  if (tags?.length) line.tags = tags;
  if (flags?.length) line.flags = flags;
  return line;
}

const SOURCE_LABEL: Record<string, string> = {
  chronomancy: 'Chronomancy rune',
  marksman: 'Marksman rune',
  decay: 'Decay rune',
  berserking: 'Berserking rune',
  destruction: 'Destruction rune',
  soul: 'Soul rune',
};

const AFFIX_LIMIT: Record<MadeRarity, number> = { Normal: 0, Magic: 1, Rare: 3, Unique: 0 };

/** A line that changes how many modifiers fit ("+1 Prefix Modifier allowed"). */
function limitChange(line: string): { prefix: number; suffix: number } | undefined {
  const m = /^([+-]\d+) (Prefix|Suffix) Modifiers? allowed$/i.exec(line.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  return /prefix/i.test(m[2]!) ? { prefix: n, suffix: 0 } : { prefix: 0, suffix: n };
}

/** A checked, indexed copy of what PoB offers, with the maker's rules. */
/** A plain rune, with no word in front of its name, is the second of them. */
const RUNE_RANKS = ['Lesser', '', 'Greater', 'Perfect'];

export class ItemMaker {
  private readonly basesById = new Map<string, MakerBase>();
  private readonly basesByName = new Map<string, MakerBase[]>();
  private readonly modsById = new Map<string, MakerMod>();
  private readonly runesByName = new Map<string, MakerRune>();
  private readonly familyCache = new Map<string, ModFamily[]>();
  private uniqueCache: UniqueJewel[] | undefined;

  constructor(readonly data: ItemData) {
    for (const b of data.bases) {
      this.basesById.set(b.id, b);
      const same = this.basesByName.get(b.name);
      if (same) same.push(b);
      else this.basesByName.set(b.name, [b]);
    }
    for (const m of data.mods) this.modsById.set(m.id, m);
    for (const r of data.runes) this.runesByName.set(r.name, r);
  }

  base(id: string): MakerBase | undefined {
    return this.basesById.get(id);
  }

  mod(id: string): MakerMod | undefined {
    return this.modsById.get(id);
  }

  rune(name: string): MakerRune | undefined {
    return this.runesByName.get(name);
  }

  /** The bases of a kind you can make yourself, the highest level first. */
  basesOf(kind: ItemKind): MakerBase[] {
    return this.data.bases
      // PoB has a bare "Ring" too, which isn't an item in the game.
      .filter((b) => !b.hidden && b.name !== b.type && kindOf(b) === kind)
      .sort((a, b) => b.req.level - a.req.level || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  // ---------------------------------------------------------- uniques

  /** Every unique, on the base it has now. */
  uniques(): UniqueJewel[] {
    this.uniqueCache ??= this.data.uniques
      .map((u) => parseUnique(u.raw, u.flavour, (name) => this.basesByName.has(name)))
      .filter((u) => this.basesByName.has(u.base))
      .sort((a, b) => a.name.localeCompare(b.name));
    return this.uniqueCache;
  }

  uniquesOf(kind: ItemKind): UniqueJewel[] {
    return this.uniques().filter((u) => {
      const base = this.basesByName.get(u.base)?.[0];
      return !!base && kindOf(base) === kind;
    });
  }

  unique(key: string): UniqueJewel | undefined {
    return this.uniques().find((u) => u.key === key);
  }

  /** The choices a unique has (Loreweave's rings, Morior Invictus's bonuses), with what's picked. */
  choicesOf(item: MadeItem): UniqueChoice[] {
    const u = item.unique && this.unique(item.unique.key);
    return u ? uniqueChoices(u, item.unique) : [];
  }

  /** A unique as it drops now, middle rolls; `keep` carries over the parts of an item that aren't the unique's own. */
  makeUnique(key: string, pick: UniquePick = {}, keep?: MadeItem): MadeItem | undefined {
    const u = this.unique(key);
    if (!u) return undefined;
    const base = this.pickBase(uniqueBase(u, pick), (u.lines.filter((l) => l.implicit).map((l) => l.text)));
    if (!base) return undefined;
    // A roll already set stays when the same line shows with the new choice.
    const before = [...(keep?.implicits ?? []), ...(keep?.lines ?? [])];
    const lineOf = (l: { text: string; tags?: string[]; flags?: string[]; implicit?: boolean }): MadeLine => {
      const old = before.find((b) => b.text === l.text);
      return old ? { ...old } : freshLine(l.text, l.tags, l.flags?.filter((f) => f !== 'enchant'), l.implicit);
    };
    const shown = uniqueLines(u, pick).filter((l) => l.text !== 'Corrupted' && l.text !== 'Mirrored');
    const item: MadeItem = {
      base: base.id,
      rarity: 'Unique',
      name: u.name,
      itemLevel: keep?.itemLevel ?? DEFAULT_ITEM_LEVEL,
      quality: keep?.quality ?? base.quality ?? 0,
      sockets: keep?.sockets ?? Array.from({ length: u.sockets ?? socketsLine(shown.map((l) => l.text)) ?? this.normalSockets(base) }, () => ''),
      implicits: shown.filter((l) => l.implicit).map(lineOf),
      enchants: keep?.enchants ?? [],
      mods: keep?.mods ?? [],
      lines: [...shown.filter((l) => !l.implicit).map(lineOf), ...(keep?.lines ?? []).filter((l) => l.own)],
      unique: { key, ...(pick.variant !== undefined ? { variant: pick.variant } : {}), ...(pick.alts ? { alts: pick.alts } : {}), ...(pick.groups ? { groups: pick.groups } : {}) },
    };
    if (keep?.catalyst) item.catalyst = keep.catalyst;
    if (keep?.corrupted || uniqueLines(u, pick).some((l) => l.text === 'Corrupted')) item.corrupted = true;
    for (const flag of ['twiceCorrupted', 'mirrored', 'sanctified'] as const) if (keep?.[flag]) item[flag] = true;
    return item;
  }

  /** Changes one of a unique's choices. */
  choose(item: MadeItem, choice: UniqueChoice, value: number): MadeItem {
    if (!item.unique) return item;
    const now = this.choicesOf(item);
    const pick: UniquePick = { groups: {}, alts: [] };
    for (const c of now) {
      const v = c.id === choice.id ? value : c.value;
      if (c.group !== undefined) pick.groups![c.group] = v;
      else if (c.alt !== undefined) pick.alts![c.alt - 1] = v;
      else pick.variant = v;
    }
    return this.makeUnique(item.unique.key, pick, item) ?? item;
  }

  // ---------------------------------------------------------- bases

  /** Sockets an item normally has: PoB's most counts one an Exceptional base brings and one from corrupting it. */
  normalSockets(base: MakerBase): number {
    return Math.max(0, base.sockets - 2);
  }

  /** The base of that name; of several, the one with these implicit lines, else the first you can make. */
  private pickBase(name: string, implicits: string[] = []): MakerBase | undefined {
    const all = this.basesByName.get(name) ?? [];
    if (all.length < 2) return all[0];
    const want = new Set(implicits.map(template));
    const score = (b: MakerBase) => b.implicits.filter((l) => want.has(template(l.text))).length * 4 - Math.abs(b.implicits.length - want.size) - (b.hidden ? 1 : 0);
    return [...all].sort((a, b) => score(b) - score(a))[0];
  }

  /** A new item on a base: rare, no modifiers yet, full quality. */
  fresh(baseId: string, rarity: MadeRarity = 'Rare', name = ''): MadeItem {
    const base = this.base(baseId)!;
    return {
      base: base.id,
      rarity,
      name,
      itemLevel: DEFAULT_ITEM_LEVEL,
      quality: base.quality ?? 0,
      sockets: Array.from({ length: this.normalSockets(base) }, () => ''),
      implicits: base.implicits.map((l) => freshLine(l.text, l.tags, undefined, true)),
      enchants: [],
      mods: [],
      lines: [],
    };
  }

  /** The same item on another base: the modifiers that roll there stay, and so do runes that fit. */
  rebase(item: MadeItem, baseId: string): MadeItem {
    const next = this.fresh(baseId, item.rarity === 'Unique' ? 'Rare' : item.rarity, item.name);
    const base = this.base(baseId)!;
    const roll = new Set(this.families(base).flatMap((f) => f.tiers.map((t) => t.id)));
    next.itemLevel = item.itemLevel;
    next.mods = item.mods.filter((m) => roll.has(m.id));
    next.lines = item.rarity === 'Unique' ? [] : item.lines;
    if (base.quality && item.quality) next.quality = item.quality;
    if (this.takesCatalyst(next) && item.catalyst) {
      next.catalyst = item.catalyst;
      next.quality = item.quality;
    }
    next.sockets = next.sockets.map((_, i) => (item.sockets[i] && this.runeFits(base, item.sockets[i]!) ? item.sockets[i]! : ''));
    if (item.corrupted) {
      next.corrupted = true;
      const corrupt = new Set(this.corruptions(base).flatMap((m) => m.lines));
      next.enchants = item.enchants.filter((l) => corrupt.has(l.text));
    }
    if (this.canAnoint(next)) next.enchants.push(...item.enchants.filter((l) => /^Allocates /.test(l.text)));
    return next;
  }

  takesCatalyst(item: MadeItem): boolean {
    const base = this.base(item.base);
    if (!base) return false;
    return base.type === 'Amulet' || base.type === 'Ring' || item.implicits.some((l) => /Catalysts can be applied to this item/i.test(l.text));
  }

  canAnoint(item: MadeItem): boolean {
    const base = this.base(item.base);
    return base?.type === 'Amulet' || [...item.lines, ...item.implicits].some((l) => /\bcan be anointed\b|\bAnointed\b/i.test(l.text)) || item.enchants.some((l) => /^Allocates /.test(l.text));
  }

  /** The most sockets the maker offers: PoB's limit for the base, or what a unique comes with. */
  maxSockets(item: MadeItem): number {
    const base = this.base(item.base);
    const u = item.unique && this.unique(item.unique.key);
    return Math.max(base?.sockets ?? 0, u?.sockets ?? 0, socketsLine([...item.implicits, ...item.lines].map((l) => l.text)) ?? 0, item.sockets.length);
  }

  // ---------------------------------------------------------- modifiers

  /** Whether a mod spawns on something with these tags (PoB's GetModSpawnWeight: the first key it has decides). */
  spawns(mod: MakerMod, tags: ReadonlySet<string>): boolean {
    for (const key of mod.keys) {
      const not = key.startsWith('!');
      if (tags.has(not ? key.slice(1) : key)) return !not;
    }
    return false;
  }

  /** Every stat a base can have, prefixes first, each with its tiers best first. */
  families(base: MakerBase): ModFamily[] {
    const known = this.familyCache.get(base.id);
    if (known) return known;
    const tags = new Set(base.tags);
    const byKey = new Map<string, ModFamily>();
    const taken = new Set<string>();
    const add = (mod: MakerMod, source: ModFamily['source'], from?: string) => {
      if ((mod.type !== 'Prefix' && mod.type !== 'Suffix') || (taken.has(mod.id) && source !== 'essence')) return;
      taken.add(mod.id);
      const lines = mod.lines.map(template);
      const key = `${source}|${mod.type}|${mod.group}|${lines.join('\n')}${from ? `|${from}` : ''}`;
      const family = byKey.get(key);
      if (family) family.tiers.push(mod);
      else byKey.set(key, { key, type: mod.type, lines, tiers: [mod], source, ...(from ? { from } : {}) });
    };
    const pool = this.data.mods.filter((m) => m.pool === base.pool);
    for (const mod of pool) if (this.spawns(mod, tags)) add(mod, 'normal');
    for (const mod of this.data.mods) {
      if ((mod.source === 'desecrated' || mod.source === 'bloodmarked') && base.pool === 'Item' && this.spawns(mod, tags)) {
        add(mod, mod.source, mod.source === 'bloodmarked' ? 'Bloodmarked' : mod.lord ? `Desecrated, ${mod.lord}` : 'Desecrated');
      }
    }
    for (const slot of base.augments) {
      for (const tag of this.data.influences[slot] ?? []) {
        const more = new Set([...tags, tag]);
        const label = SOURCE_LABEL[tag] ?? `${tag[0]!.toUpperCase()}${tag.slice(1)} rune`;
        for (const mod of pool) if (mod.keys.includes(tag) && this.spawns(mod, more)) add(mod, 'influence', label);
      }
    }
    // Essences and alloys: only the modifiers the base can't roll otherwise.
    if (base.pool === 'Item') {
      const types = essenceTypes(base);
      const own = new Set(taken);
      for (const essence of this.data.essences) {
        for (const type of types) {
          const mod = essence.mods[type] ? this.mod(essence.mods[type]!) : undefined;
          if (mod && !own.has(mod.id)) add(mod, 'essence', essence.name);
        }
      }
      for (const alloy of this.data.alloys) {
        const mod = this.mod(alloy.id);
        if (mod && alloy.bases.includes(base.name) && !own.has(mod.id)) add(mod, 'alloy', alloy.name);
      }
    }
    const rank = { normal: 0, influence: 1, desecrated: 2, essence: 3, alloy: 4, bloodmarked: 5 };
    const out = [...byKey.values()];
    for (const f of out) f.tiers.sort((a, b) => b.level - a.level || total(b) - total(a));
    out.sort((a, b) => (a.type === b.type ? rank[a.source] - rank[b.source] || a.tiers[0]!.order - b.tiers[0]!.order || a.lines[0]!.localeCompare(b.lines[0]!) : a.type === 'Prefix' ? -1 : 1));
    this.familyCache.set(base.id, out);
    return out;
  }

  familyOf(base: MakerBase, modId: string): ModFamily | undefined {
    return this.families(base).find((f) => f.tiers.some((t) => t.id === modId));
  }

  /** How many prefixes and suffixes fit, with lines such as "+1 Prefix Modifier allowed" counted. */
  limits(item: MadeItem): { Prefix: number; Suffix: number } {
    const base = this.base(item.base);
    // Flasks and charms are never rare, whatever a file says.
    const each = AFFIX_LIMIT[item.rarity === 'Rare' && base && (base.type === 'Flask' || base.type === 'Charm') ? 'Magic' : item.rarity];
    const out = { Prefix: each, Suffix: each };
    if (item.rarity !== 'Rare' && item.rarity !== 'Magic') return out;
    const runes = base ? item.sockets.flatMap((r) => this.runeLines(base, r)) : [];
    for (const line of [...item.implicits, ...item.enchants, ...item.lines].map(rolledLine).concat(runes)) {
      const change = limitChange(line);
      if (!change) continue;
      out.Prefix = Math.max(0, out.Prefix + change.prefix);
      out.Suffix = Math.max(0, out.Suffix + change.suffix);
    }
    return out;
  }

  /** Why a modifier can't go on (undefined when it can); `replacing` is the index of the one it takes the place of. */
  cannotAdd(item: MadeItem, mod: MakerMod, replacing?: number): string | undefined {
    if (item.rarity === 'Unique') return 'A unique has its own modifiers.';
    const others = item.mods.filter((_, i) => i !== replacing).flatMap((m) => this.mod(m.id) ?? []);
    if (others.some((m) => m.group === mod.group)) return 'A modifier of the same kind is on the item already.';
    if (mod.type !== 'Prefix' && mod.type !== 'Suffix') return undefined;
    const limit = this.limits(item)[mod.type];
    if (others.filter((m) => m.type === mod.type).length >= limit) {
      if (limit === 0) return 'A normal item has no modifiers.';
      return `There\u2019s room for ${limit} ${mod.type.toLowerCase()}${limit > 1 ? 'es' : ''}, and ${limit > 1 ? 'they\u2019re all' : 'it\u2019s'} taken.`;
    }
    return undefined;
  }

  /** The same item as a rare, with a name when it has none; a flask or charm can't be one. */
  asRare(item: MadeItem): MadeItem {
    const base = this.base(item.base);
    if (!base || base.type === 'Flask' || base.type === 'Charm') return { ...item, rarity: 'Magic' };
    return { ...item, rarity: 'Rare', name: item.name || gearName(base.type) };
  }

  /** The state a modifier has just by where it comes from. */
  ownState(mod: MakerMod, family?: ModFamily): ModState | undefined {
    if (mod.source === 'desecrated') return 'desecrated';
    if (mod.source === 'bloodmarked') return 'fractured';
    if (family && (family.source === 'essence' || family.source === 'alloy')) return 'crafted';
    return undefined;
  }

  /** Corruption enchantments the base can get. */
  corruptions(base: MakerBase): MakerMod[] {
    const tags = new Set(base.tags);
    return this.data.mods.filter((m) => m.source === 'corrupted' && this.spawns(m, tags)).sort((a, b) => a.order - b.order || a.level - b.level);
  }

  /** A corruption as the lines it puts on the item, middle rolls. */
  corruptionLines(mod: MakerMod): MadeLine[] {
    return mod.lines.map((l) => freshLine(l, mod.tags));
  }

  // ---------------------------------------------------------- runes

  /** What a rune gives in this base. */
  runeLines(base: MakerBase, name: string): string[] {
    const rune = this.rune(name);
    return rune ? base.augments.flatMap((a) => rune.slots[a]?.lines ?? []) : [];
  }

  runeBonded(base: MakerBase, name: string): string[] {
    const rune = this.rune(name);
    return rune ? base.augments.flatMap((a) => rune.slots[a]?.bonded ?? []) : [];
  }

  runeFits(base: MakerBase, name: string): boolean {
    const rune = this.rune(name);
    return !!rune && base.augments.some((a) => rune.slots[a]);
  }

  /** The runes that go in an item: `allowed` is PoB's own list for it, when it's been asked. */
  runesFor(item: MadeItem, allowed?: readonly string[]): MakerRune[] {
    const base = this.base(item.base);
    if (!base) return [];
    if (allowed) {
      const names = new Set(allowed);
      return this.data.runes.filter((r) => names.has(r.name));
    }
    return this.data.runes.filter((r) => this.runeFits(base, r.name) && (item.rarity !== 'Unique' || r.unique));
  }

  /**
   * The runes worth showing first: of "Lesser Iron Rune", "Iron Rune" and
   * "Greater Iron Rune" only the best, without the ones a character can only
   * have one of, sorted by what they do.
   */
  bestRunes(item: MadeItem, runes: readonly MakerRune[]): MakerRune[] {
    const base = this.base(item.base);
    if (!base) return [];
    const best = new Map<string, { rune: MakerRune; rank: number }>();
    for (const rune of runes) {
      if (rune.limit) continue;
      const m = /^(Lesser|Greater|Perfect) (.+)$/.exec(rune.name);
      const rank = m ? RUNE_RANKS.indexOf(m[1]!) : 1;
      const family = m?.[2] ?? rune.name;
      if (rank >= (best.get(family)?.rank ?? -1)) best.set(family, { rune, rank });
    }
    const kinds = STAT_KINDS.map((k) => k.id);
    const kind = (r: MakerRune) => kinds.indexOf(statKind(this.runeLines(base, r.name)));
    return [...best.values()].map((x) => x.rune).sort((a, b) => kind(a) - kind(b) || b.level - a.level || a.name.localeCompare(b.name));
  }

  // ---------------------------------------------------------- item text

  /** A magic item's name as the game shows it: "Stout Iron Greaves of the Cheetah". */
  magicName(item: MadeItem): string {
    const base = this.base(item.base);
    const on = item.mods.flatMap((m) => this.mod(m.id) ?? []);
    return [on.find((m) => m.type === 'Prefix')?.affix, base?.name, on.find((m) => m.type === 'Suffix')?.affix].filter(Boolean).join(' ');
  }

  /**
   * The item's text in PoB's format. Modifiers from PoB's lists also go in
   * its header ("Prefix: {range:0.5}IncreasedLife5"), so PoB can still change
   * them there after a paste. Rune lines are left to PoB (itemCheck adds them).
   */
  itemText(item: MadeItem): string {
    const base = this.base(item.base)!;
    const out = [`Rarity: ${item.rarity.toUpperCase()}`];
    if (item.rarity === 'Rare' || item.rarity === 'Unique') out.push(item.name.trim() || 'New Item', base.name);
    else out.push(item.rarity === 'Magic' ? this.magicName(item) : base.name);
    if (base.shared) out.push(`Base Type Id: ${base.id}`);
    const placed = item.rarity === 'Magic' || item.rarity === 'Rare' ? this.ordered(item) : [];
    // PoB rebuilds a crafted item's lines from this list, so only what's in the base's own pool belongs in it.
    const crafted = placed.length > 0;
    if (crafted) {
      out.push('Crafted: true');
      for (const type of ['Prefix', 'Suffix'] as const) {
        for (const { made, mod } of placed.filter((p) => p.mod.type === type && p.mod.pool === base.pool)) {
          out.push(`${type}: ${made.state ? `{${made.state}}` : ''}${rangeTag(mod.lines, made.values)}${mod.id}`);
        }
      }
    }
    if (item.catalyst && item.quality > 0 && this.takesCatalyst(item)) out.push(`Catalyst: ${item.catalyst}`, `CatalystQuality: ${item.quality}`);
    out.push(`Item Level: ${item.itemLevel}`);
    if (base.quality && item.quality > 0) out.push(`Quality: ${item.quality}`);
    if (item.sockets.length) {
      out.push(`Sockets: ${item.sockets.map(() => 'S').join(' ')}`);
      for (const rune of item.sockets) out.push(`Rune: ${rune || 'None'}`);
    }
    out.push(`LevelReq: ${this.levelReq(item)}`);
    const implicits = [...item.enchants.map((l) => `{enchant}${lineText(l)}`), ...item.implicits.map((l) => lineText(l))];
    out.push(`Implicits: ${implicits.length}`, ...implicits);
    // Two modifiers with the same stat show as one line, as the game (and PoB) adds them up.
    const lines: { tags: string; text: string }[] = [];
    for (const { made, mod } of placed) {
      const tags = [
        mod.type === 'Prefix' ? '{prefix}' : mod.type === 'Suffix' ? '{suffix}' : '',
        mod.pool === base.pool ? '' : '{custom}',
        made.state ? `{${made.state}}` : '',
        mod.tags.length ? `{tags:${mod.tags.join(',')}}` : '',
      ].join('');
      for (const line of rolled(mod.lines, made.values)) {
        const same = lines.find((l) => /\d/.test(line) && template(l.text) === template(line));
        if (same) same.text = addLines(same.text, line);
        else lines.push({ tags, text: line });
      }
    }
    out.push(...lines.map((l) => `${l.tags}${l.text}`));
    for (const line of item.lines) out.push(`${crafted ? '{custom}' : ''}${lineText(line)}`);
    if (item.mirrored) out.push('Mirrored');
    if (item.sanctified) out.push('Sanctified');
    if (item.twiceCorrupted) out.push('Twice Corrupted');
    else if (item.corrupted) out.push('Corrupted');
    return out.join('\n');
  }

  /** The level it needs: its base's, or four fifths of its highest modifier's (runes come on top, PoB adds those). */
  levelReq(item: MadeItem): number {
    const u = item.unique && this.unique(item.unique.key);
    const mods = item.rarity === 'Unique' ? [] : item.mods.map((m) => Math.floor((this.mod(m.id)?.level ?? 0) * 0.8));
    return Math.max(this.base(item.base)?.req.level ?? 0, u?.level ?? 0, item.levelReq ?? 0, ...mods);
  }

  /** An item's modifiers with what they are, prefixes before suffixes. */
  ordered(item: MadeItem): { made: MadeMod; mod: MakerMod; index: number }[] {
    const all = item.mods.flatMap((made, index) => {
      const mod = this.mod(made.id);
      return mod ? [{ made, mod, index }] : [];
    });
    return [...all.filter((x) => x.mod.type === 'Prefix'), ...all.filter((x) => x.mod.type !== 'Prefix')];
  }

  // ---------------------------------------------------------- reading an item back

  /**
   * An item's PoB text as something to edit. `baseId` is what PoB says its
   * base is (itemCheck). Modifiers are matched to PoB's lists by their
   * wording and rolls; a line that matches none stays as its own line, so
   * nothing on the item gets lost.
   */
  fromText(raw: string, baseId?: string): MadeItem | undefined {
    const read = readPobText(raw);
    const base = (baseId ? this.base(baseId) : undefined) ?? this.findBase(read);
    if (!base) return undefined;
    const item: MadeItem = {
      base: base.id,
      rarity: read.rarity,
      name: read.name,
      itemLevel: read.itemLevel ?? DEFAULT_ITEM_LEVEL,
      quality: read.catalyst ? (read.catalystQuality ?? 20) : (read.quality ?? 0),
      sockets: read.runes,
      implicits: [],
      enchants: [],
      mods: [],
      lines: [],
    };
    if (read.catalyst) item.catalyst = read.catalyst;
    const keepLevel = () => {
      // Only a level the modifiers don't explain is worth keeping (a rune's comes from the rune).
      const runes = Math.max(0, ...read.runes.map((r) => this.rune(r)?.level ?? 0));
      if (read.levelReq && item.lines.some((l) => l.own) && read.levelReq > Math.max(runes, this.levelReq(item))) item.levelReq = read.levelReq;
      return item;
    };
    for (const flag of ['corrupted', 'twiceCorrupted', 'mirrored', 'sanctified'] as const) if (read[flag]) item[flag] = true;

    const corrupt = this.corruptions(base);
    for (const line of read.lines.filter((l) => l.place === 'enchant')) {
      const known = corrupt.flatMap((m) => m.lines.map((l) => ({ l, tags: m.tags, values: matchLine(l, line.text) }))).find((m) => m.values);
      item.enchants.push(known ? { text: known.l, values: known.values!, ...(known.tags.length ? { tags: known.tags } : {}) } : plainLine(line));
    }

    const u = read.rarity === 'Unique' ? this.uniqueNamed(read.name, base.name) : undefined;
    if (u) {
      const pick = this.pickFor(u, read.lines.filter((l) => l.place !== 'enchant').map((l) => l.text));
      item.unique = { key: u.key, ...pick };
      const own = uniqueLines(u, pick);
      const take = (line: ReadLine): MadeLine => {
        // Prefer a line whose range holds the roll; an old roll outside it stays as it is.
        const i = own.findIndex((o) => matchLine(o.text, line.text));
        if (i < 0) return plainLine(line);
        const [hit] = own.splice(i, 1);
        const flags = [...new Set([...(hit!.flags ?? []).filter((f) => f !== 'enchant'), ...line.flags])];
        return { text: hit!.text, values: matchLine(hit!.text, line.text)!, ...(hit!.tags?.length ? { tags: hit!.tags } : {}), ...(flags.length ? { flags } : {}) };
      };
      for (const line of read.lines) {
        if (line.place === 'implicit') item.implicits.push(this.implicitFor(base, line) ?? take(line));
        else if (line.place === 'explicit') item.lines.push(take(line));
      }
      return keepLevel();
    }

    for (const line of read.lines.filter((l) => l.place === 'implicit')) item.implicits.push(this.implicitFor(base, line) ?? plainLine(line));
    const explicit = read.lines.filter((l) => l.place === 'explicit');
    if (item.rarity === 'Unique') {
      item.lines = explicit.map(plainLine);
      return keepLevel();
    }
    const found = this.matchMods(base, explicit, read.affixes);
    item.mods = found.mods;
    item.lines = found.left.map(plainLine);
    return keepLevel();
  }

  private implicitFor(base: MakerBase, line: ReadLine): MadeLine | undefined {
    for (const l of base.implicits) {
      const values = matchLine(l.text, line.text);
      if (values) return { text: l.text, values, ...(l.tags.length ? { tags: l.tags } : {}) };
    }
    return undefined;
  }

  private findBase(read: ReadItem): MakerBase | undefined {
    const byId = read.baseId ? this.base(read.baseId) : undefined;
    if (byId) return byId;
    const implicits = read.lines.filter((l) => l.place === 'implicit').map((l) => l.text);
    if (this.basesByName.has(read.base)) return this.pickBase(read.base, implicits);
    // A magic item's base is inside its name; the longest that fits wins.
    let name: string | undefined;
    for (const n of this.basesByName.keys()) if (read.base.includes(n) && (!name || n.length > name.length)) name = n;
    return name ? this.pickBase(name, implicits) : undefined;
  }

  private uniqueNamed(name: string, base: string): UniqueJewel | undefined {
    const plainName = name.replace(/^Foulborn /, '');
    const same = this.uniques().filter((u) => u.name === plainName);
    return same.find((u) => u.base === base || u.bases?.some((b) => b.name === base)) ?? (same.length === 1 ? same[0] : undefined);
  }

  /** The choices that show the most of an item's lines. */
  private pickFor(u: UniqueJewel, lines: string[]): UniquePick {
    const score = (pick: UniquePick) => {
      const left = [...lines];
      let n = 0;
      for (const l of uniqueLines(u, pick)) {
        const exact = left.findIndex((x) => matchLine(l.text, x));
        const at = exact >= 0 ? exact : left.findIndex((x) => matchLine(l.text, x, true));
        if (at < 0) continue;
        n += exact >= 0 ? 2 : 1;
        left.splice(at, 1);
      }
      return n;
    };
    let pick: UniquePick = {};
    const choices = uniqueChoices(u, pick);
    if (!choices.length || patchVariants(u)) return pick;
    // One choice at a time, twice round, since picks can block one another.
    for (let round = 0; round < 2; round++) {
      for (let c = 0; c < uniqueChoices(u, pick).length; c++) {
        const choice = uniqueChoices(u, pick)[c]!;
        let best = { value: choice.value, score: -1 };
        for (const value of [choice.value, ...choice.options.map((o) => o.value)]) {
          const s = score(withChoice(u, pick, choice, value));
          if (s > best.score) best = { value, score: s };
        }
        pick = withChoice(u, pick, choice, best.value);
      }
    }
    return pick;
  }

  /**
   * Which modifiers make up these lines. A line can be one modifier's, or the
   * sum of two (a life roll on its own and one from a two-stat modifier);
   * PoB's own list of affixes settles it when the text has one.
   */
  private matchMods(base: MakerBase, lines: ReadLine[], affixes: ReadAffix[]): { mods: MadeMod[]; left: ReadLine[] } {
    const tags = new Set(base.tags);
    const families = this.families(base);
    const rolls = new Set(families.flatMap((f) => f.tiers.map((t) => t.id)));
    const given = new Set(affixes.map((a) => a.id));
    const byTemplate = new Map<string, MakerMod[]>();
    for (const m of this.data.mods) {
      if (m.type !== 'Prefix' && m.type !== 'Suffix') continue;
      if (m.pool !== undefined && m.pool !== base.pool) continue;
      for (const t of new Set(m.lines.map(template))) {
        const same = byTemplate.get(t);
        if (same) same.push(m);
        else byTemplate.set(t, [m]);
      }
    }
    const parsed = lines.map((l) => ({ line: l, template: template(l.text), values: valuesIn(l.text) }));
    const cost = (m: MakerMod, l: ReadLine): number => {
      let c = 1;
      if (given.size && !given.has(m.id)) c += 3;
      if (!rolls.has(m.id)) c += this.spawns(m, tags) ? 1 : 4;
      const desecrated = l.flags.includes('desecrated');
      if (m.source === 'desecrated' && !desecrated) c += 1.5;
      if (m.source !== 'desecrated' && desecrated) c += 0.5;
      if (m.source === 'bloodmarked' && !l.flags.includes('fractured')) c += 2;
      return c;
    };
    interface Placed {
      mod: MakerMod;
      /** The item line each of its lines is on. */
      at: number[];
    }
    /** What two modifiers on a line add up to, number by number. */
    const sum = (covers: Span[][], n: number): Span => ({ min: covers.reduce((t, c) => t + c[n]!.min, 0), max: covers.reduce((t, c) => t + c[n]!.max, 0) });
    const holds = (i: number, covers: Span[][]) => covers.length > 0 && parsed[i]!.values.every((v, n) => fits(v, sum(covers, n)));
    /** Whether a second modifier could still bring the line up to its value. */
    const short = (i: number, covers: Span[][]) =>
      covers.length === 1 && parsed[i]!.values.some((v, n) => v !== 0 && (v > 0 ? v > covers[0]![n]!.max : v < covers[0]![n]!.min)) && parsed[i]!.values.every((v, n) => (v >= 0 ? v >= covers[0]![n]!.min : v <= covers[0]![n]!.max));
    const spansOf = new Map<MakerMod, Span[][]>();
    const modSpans = (m: MakerMod) => {
      let got = spansOf.get(m);
      if (!got) spansOf.set(m, (got = m.lines.map(spans)));
      return got;
    };
    let best: { cost: number; placed: Placed[] } = { cost: Infinity, placed: [] };
    let steps = 0;
    const UNREAD = 20;
    const covers: Span[][][] = parsed.map(() => []);
    const unread = new Set<number>();
    const groups = new Set<string>();
    const placed: Placed[] = [];
    const search = (spent: number) => {
      if (spent >= best.cost || steps++ > 40_000) return;
      const next = parsed.findIndex((_, i) => !unread.has(i) && !holds(i, covers[i]!));
      if (next < 0) {
        best = { cost: spent, placed: [...placed] };
        return;
      }
      const p = parsed[next]!;
      const options: { mod: MakerMod; at: number[]; cost: number; done: boolean }[] = [];
      for (const mod of byTemplate.get(p.template) ?? []) {
        if (groups.has(mod.group) || placed.filter((x) => x.mod.type === mod.type).length >= 4) continue;
        const own = modSpans(mod);
        const at: number[] = [];
        let done = true;
        for (let k = 0; k < mod.lines.length; k++) {
          const t = template(mod.lines[k]!);
          const i = parsed.findIndex((q, j) => {
            if (q.template !== t || at.includes(j) || unread.has(j) || covers[j]!.length >= 2 || q.values.length !== own[k]!.length) return false;
            const with_ = [...covers[j]!, own[k]!];
            return holds(j, with_) || short(j, with_);
          });
          if (i < 0) break;
          done &&= holds(i, [...covers[i]!, own[k]!]);
          at.push(i);
        }
        if (at.length === mod.lines.length && at.includes(next)) options.push({ mod, at, cost: cost(mod, p.line), done });
      }
      // The ones that explain their lines in full first: a good answer early cuts the rest short.
      options.sort((x, y) => Number(y.done) - Number(x.done) || x.cost - y.cost || y.at.length - x.at.length);
      for (const o of options) {
        const own = modSpans(o.mod);
        o.at.forEach((i, k) => covers[i]!.push(own[k]!));
        placed.push({ mod: o.mod, at: o.at });
        groups.add(o.mod.group);
        search(spent + o.cost);
        groups.delete(o.mod.group);
        placed.pop();
        o.at.forEach((i) => covers[i]!.pop());
      }
      if (!covers[next]!.length) {
        unread.add(next);
        search(spent + UNREAD);
        unread.delete(next);
      }
    };
    search(0);

    const covered = new Set(best.placed.flatMap((x) => x.at));
    // In the order PoB lists its affixes, else the order of the item's lines.
    const place = (x: Placed) => {
      const listed = affixes.findIndex((a) => a.id === x.mod.id);
      return listed >= 0 ? listed : affixes.length + Math.min(...x.at);
    };
    best.placed.sort((a, b) => place(a) - place(b));
    const mods = best.placed.map(({ mod, at }, order): MadeMod => {
      const values = mod.lines.flatMap((l, k) => {
        const p = parsed[at[k]!]!;
        const s = spans(l);
        const partner = best.placed.findIndex((x, i) => i !== order && x.at.includes(at[k]!));
        if (partner < 0) return rollFor(l, s, p.values);
        // A shared line is split so both rolls sit the same way through their ranges.
        const other = best.placed[partner]!;
        const o = spans(other.mod.lines[other.at.indexOf(at[k]!)]!);
        return rollFor(l, s, s.map((x, n) => split(p.values[n]!, x, o[n]!, order > partner)));
      });
      const made: MadeMod = { id: mod.id, values };
      const flags = new Set(at.flatMap((i) => parsed[i]!.line.flags));
      const state = (['fractured', 'desecrated', 'crafted'] as const).find((f) => flags.has(f)) ?? affixes.find((a) => a.id === mod.id)?.state ?? (mod.source === 'desecrated' ? 'desecrated' : undefined);
      if (state) made.state = state;
      return made;
    });
    return { mods, left: lines.filter((_, i) => !covered.has(i)) };
  }
}

/** "Has 4 Augment Sockets" on a unique. */
function socketsLine(lines: string[]): number | undefined {
  for (const line of lines) {
    const m = /^Has (\d+) (?:Augment )?Sockets?$/i.exec(line);
    if (m) return Number(m[1]);
  }
  return undefined;
}

/** This one's part of a value two rolls add up to; the second of the pair takes what's left over the first. */
function split(value: number, a: Span, b: Span, second: boolean): number {
  const room = a.max - a.min + (b.max - b.min);
  const part = room > 0 ? (value - a.min - b.min) / room : 0;
  if (!second) return Math.round(a.min + part * (a.max - a.min));
  return value - Math.round(b.min + part * (b.max - b.min));
}

function total(mod: MakerMod): number {
  return spans(mod.lines[0] ?? '').reduce((sum, s) => sum + Math.abs(s.max), 0);
}

function withChoice(u: UniqueJewel, pick: UniquePick, choice: UniqueChoice, value: number): UniquePick {
  const next: UniquePick = { groups: {}, alts: [] };
  for (const c of uniqueChoices(u, pick)) {
    const v = c.id === choice.id ? value : c.value;
    if (c.group !== undefined) next.groups![c.group] = v;
    else if (c.alt !== undefined) next.alts![c.alt - 1] = v;
    else next.variant = v;
  }
  return next;
}

/** "{range:0.25,1}": where each roll sits in its range, the way PoB keeps it. */
function rangeTag(lines: readonly string[], values: readonly number[]): string {
  const parts: number[] = [];
  let at = 0;
  for (const line of lines) {
    for (const m of line.matchAll(RANGE)) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const v = values[at++] ?? (a + b) / 2;
      parts.push(a === b ? 0.5 : Math.round(((v - a) / (b - a)) * 1000) / 1000);
    }
  }
  return parts.length ? `{range:${parts.join(',')}}` : '';
}

/** "+20 to maximum Life" and "+35 to maximum Life" as one line. */
function addLines(a: string, b: string): string {
  const more = valuesIn(b);
  let i = 0;
  return a.replace(/([+-]?)(\d+(?:\.\d+)?)/g, (_all, sign: string, n: string) => {
    const sum = Number(((sign === '-' ? -1 : 1) * Number(n) + (more[i++] ?? 0)).toFixed(2));
    return sum < 0 ? String(sum) : `${sign === '+' ? '+' : ''}${sum}`;
  });
}

function lineText(line: MadeLine): string {
  const flags = (line.flags ?? []).map((f) => `{${f}}`).join('');
  return `${flags}${line.tags?.length ? `{tags:${line.tags.join(',')}}` : ''}${rolledLine(line)}`;
}

// ------------------------------------------------------------ PoB's item text

interface ReadLine {
  text: string;
  place: 'enchant' | 'implicit' | 'explicit';
  flags: string[];
  tags: string[];
}

interface ReadAffix {
  id: string;
  state?: ModState;
}

interface ReadItem {
  rarity: MadeRarity;
  name: string;
  /** The base, or a magic item's whole name. */
  base: string;
  baseId?: string;
  itemLevel?: number;
  levelReq?: number;
  quality?: number;
  catalyst?: string;
  catalystQuality?: number;
  runes: string[];
  affixes: ReadAffix[];
  lines: ReadLine[];
  corrupted?: boolean;
  twiceCorrupted?: boolean;
  mirrored?: boolean;
  sanctified?: boolean;
}

const HEADER =
  /^(Unique ID|League|Unreleased|Crafted|Cluster Jewel [\w ]+|Talisman Tier|Charm Slots|Spirit|Armour|Evasion|Evasion Rating|Energy Shield|Ward|Runic Ward|Radius|Limited to|Source|Version|Variant|Selected [\w ]+|Has Alt Variant[\w ]*|Allow Duplicate Variants|Base Variant|Armour ?BasePercentile|\w+BasePercentile):/;
const KEPT_FLAGS = new Set(['fractured', 'desecrated', 'crafted', 'mutated', 'unscalable']);

function plainLine(line: ReadLine): MadeLine {
  const out: MadeLine = { text: line.text, values: [], own: true };
  if (line.tags.length) out.tags = line.tags;
  if (line.flags.length) out.flags = line.flags;
  return out;
}

/** Rolls an unrolled range the way PoB does ("{range:0.5}+(60-69) to maximum Life"). */
function atRange(line: string, ranges: number[]): string {
  let i = 0;
  return line.replace(RANGE, (_all, a: string, b: string) => {
    const part = ranges[i++] ?? ranges[0] ?? 0.5;
    const dp = Math.max(...[a, b].map((n) => (n.includes('.') ? n.length - n.indexOf('.') - 1 : 0)));
    return String(Number((Number(a) + (Number(b) - Number(a)) * part).toFixed(dp ? 2 : 0)));
  });
}

/** PoB's item text, taken apart. Rune lines are dropped: they come from the runes. */
export function readPobText(raw: string): ReadItem {
  const all = raw.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const rarity = /^Rarity:\s*(\w+)/i.exec(all[0] ?? '')?.[1]?.toUpperCase() ?? 'NORMAL';
  const kinds: Record<string, MadeRarity> = { NORMAL: 'Normal', MAGIC: 'Magic', RARE: 'Rare', UNIQUE: 'Unique', RELIC: 'Unique' };
  const named = rarity === 'RARE' || rarity === 'UNIQUE' || rarity === 'RELIC';
  const read: ReadItem = { rarity: kinds[rarity] ?? 'Rare', name: named ? (all[1] ?? '') : '', base: all[named ? 2 : 1] ?? '', runes: [], affixes: [], lines: [] };
  let sockets = 0;
  let implicits = 0;
  let variant: number | undefined;
  const variants = new Set<number>();
  for (const line of all) {
    const m = /^Selected (?:Alt )?Variant(?: \w+)?:\s*(\d+)/.exec(line);
    if (m) variants.add(Number(m[1]));
    if (/^Selected Variant:/.test(line)) variant = Number(m?.[1]);
  }
  for (const line of all.slice(named ? 3 : 2)) {
    let m: RegExpExecArray | null;
    if ((m = /^Base Type Id:\s*(\S+)/.exec(line))) read.baseId = m[1]!;
    else if ((m = /^Item Level:\s*(\d+)/.exec(line))) read.itemLevel = Number(m[1]);
    else if ((m = /^LevelReq:\s*(\d+)/.exec(line))) read.levelReq = Number(m[1]);
    else if ((m = /^Quality:\s*\+?(\d+)/.exec(line))) read.quality = Number(m[1]);
    else if ((m = /^Catalyst:\s*(.+)$/.exec(line))) read.catalyst = m[1]!;
    else if ((m = /^CatalystQuality:\s*(\d+)/.exec(line))) read.catalystQuality = Number(m[1]);
    else if ((m = /^Sockets:\s*(.+)$/.exec(line))) sockets += m[1]!.split(/[\s-]+/).filter((s) => s === 'S').length;
    else if ((m = /^Rune:\s*(.+)$/.exec(line))) read.runes.push(m[1] === 'None' ? '' : m[1]!);
    else if ((m = /^(Prefix|Suffix):\s*((?:\{[^}]*\})*)(\S+)$/.exec(line))) {
      const state = (['fractured', 'desecrated', 'crafted'] as const).find((f) => m![2]!.includes(`{${f}}`));
      if (m[3] !== 'None') read.affixes.push({ id: m[3]!, ...(state ? { state } : {}) });
    } else if ((m = /^Implicits:\s*(\d+)/.exec(line))) implicits = Number(m[1]);
    else if (line === 'Corrupted') read.corrupted = true;
    else if (line === 'Twice Corrupted') read.corrupted = read.twiceCorrupted = true;
    else if (line === 'Mirrored') read.mirrored = true;
    else if (line === 'Sanctified') read.sanctified = true;
    else if (HEADER.test(line)) continue;
    else {
      const implicit = implicits-- > 0;
      const flags: string[] = [];
      let tags: string[] = [];
      let ranges: number[] = [];
      let skip = false;
      let rune = false;
      let enchant = false;
      const rest = line.replace(/^(?:\{[^}]*\})+/, (all) => {
        for (const t of all.matchAll(/\{(\w+)(?::([^}]*))?\}/g)) {
          if (t[1] === 'tags') tags = (t[2] ?? '').split(',').filter(Boolean);
          else if (t[1] === 'range') ranges = (t[2] ?? '').split(',').map(Number);
          else if (t[1] === 'variant') skip ||= variant !== undefined && !(t[2] ?? '').split(',').some((v) => variants.has(Number(v)));
          else if (t[1] === 'disabled') skip = true;
          else if (t[1] === 'rune') rune = true;
          else if (t[1] === 'enchant') enchant = true;
          else if (KEPT_FLAGS.has(t[1]!)) flags.push(t[1]!);
        }
        return '';
      });
      if (skip || rune || !rest) continue;
      read.lines.push({ text: atRange(rest, ranges), place: enchant ? 'enchant' : implicit ? 'implicit' : 'explicit', flags, tags });
    }
  }
  if (!Number.isFinite(sockets)) sockets = 0;
  read.runes = Array.from({ length: Math.max(sockets, read.runes.length) }, (_, i) => read.runes[i] ?? '');
  return read;
}
