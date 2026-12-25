/**
 * The jewel maker: magic and rare jewels from the modifiers jewels roll, and
 * the unique jewels with their choices, all from Path of Building's own data
 * (bridge.lua's jewelData). What comes out is item text in PoB's format,
 * which PoB calculates with and the app's item reader shows.
 */

export interface JewelBase {
  name: string;
  tags: string[];
  /** A Time-Lost jewel: its modifiers work on the passives around its socket. */
  radius?: boolean;
}

export interface JewelMod {
  id: string;
  type: 'Prefix' | 'Suffix';
  affix?: string;
  lines: string[];
  /** Whether PoB's mod parser understands every line (so it counts in its numbers). */
  ok: boolean;
  /** Only one modifier of a group goes on a jewel. */
  group: string;
  /** The base tags it rolls on (strjewel, dex_radius_jewel, ...). */
  keys: string[];
  tags: string[];
}

export interface CorruptedJewelMod {
  id: string;
  lines: string[];
  ok: boolean;
  group: string;
  keys: string[];
  tags: string[];
}

export interface AffinityInfo {
  /** The kind of modifier an equipped item needs to count ("fire", "energy_shield"). */
  tag: string;
  /** Bonus N needs N equipped items with such a modifier. */
  lines: { text: string; ok: boolean }[];
}

export interface JewelData {
  bases: JewelBase[];
  mods: JewelMod[];
  corrupted: CorruptedJewelMod[];
  uniques: { raw: string; flavour?: string }[];
  /** By lower-case name ("lesser molten affinity"). */
  affinities: Record<string, AffinityInfo>;
}

/** bridge.lua's jewelData, checked (its empty maps can arrive as []). */
export function readJewelData(raw: unknown): JewelData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const bases = list(r.bases)
    .filter((b) => typeof b.name === 'string')
    .map((b) => ({ name: b.name as string, tags: strings(b.tags), ...(b.radius ? { radius: true } : {}) }));
  const mods = list(r.mods)
    .filter((m) => typeof m.id === 'string' && (m.type === 'Prefix' || m.type === 'Suffix'))
    .map((m) => ({
      id: m.id as string,
      type: m.type as 'Prefix' | 'Suffix',
      ...(typeof m.affix === 'string' && m.affix ? { affix: m.affix } : {}),
      lines: strings(m.lines),
      ok: m.ok !== false,
      group: typeof m.group === 'string' ? m.group : (m.id as string),
      keys: strings(m.keys),
      tags: strings(m.tags),
    }))
    .filter((m) => m.lines.length > 0);
  const corrupted = list(r.corrupted)
    .filter((m) => typeof m.id === 'string')
    .map((m) => ({
      id: m.id as string,
      lines: strings(m.lines),
      ok: m.ok !== false,
      group: typeof m.group === 'string' ? m.group : (m.id as string),
      keys: strings(m.keys),
      tags: strings(m.tags),
    }))
    .filter((m) => m.lines.length > 0);
  const uniques = list(r.uniques)
    .filter((u) => typeof u.raw === 'string')
    .map((u) => ({ raw: u.raw as string, ...(typeof u.flavour === 'string' && u.flavour ? { flavour: u.flavour } : {}) }));
  const affinities: Record<string, AffinityInfo> = {};
  if (r.affinities && typeof r.affinities === 'object' && !Array.isArray(r.affinities)) {
    for (const [name, a] of Object.entries(r.affinities as Record<string, unknown>)) {
      const info = a as { tag?: unknown; lines?: unknown };
      if (!info || typeof info.tag !== 'string') continue;
      affinities[name.toLowerCase()] = {
        tag: info.tag,
        lines: list(info.lines)
          .filter((l) => typeof l.text === 'string')
          .map((l) => ({ text: l.text as string, ok: l.ok !== false })),
      };
    }
  }
  return { bases, mods, corrupted, uniques, affinities };
}

// ------------------------------------------------------------ bases

export type JewelColour = 'str' | 'dex' | 'int' | 'all' | 'timeless';

/** Which attribute a jewel base belongs to (Ruby str, Emerald dex, Sapphire int; Diamond all three). */
export function baseColour(base: JewelBase): JewelColour {
  if (/^Timeless/i.test(base.name)) return 'timeless';
  const has = (c: string) => base.tags.includes(`${c}jewel`) || base.tags.includes(`${c}_radius_jewel`);
  const colours = ['str', 'dex', 'int'].filter(has) as ('str' | 'dex' | 'int')[];
  return colours.length === 1 ? colours[0]! : 'all';
}

/** Bases a magic or rare jewel can be made on: Ruby, Emerald, Sapphire and their Time-Lost kinds (Diamond and Timeless are unique-only). */
export function craftableBases(data: JewelData): JewelBase[] {
  const order = (b: JewelBase) => (b.radius ? 10 : 0) + ['str', 'dex', 'int'].indexOf(baseColour(b));
  return data.bases.filter((b) => ['str', 'dex', 'int'].includes(baseColour(b))).sort((a, b) => order(a) - order(b));
}

/** The modifiers that roll on a base, prefixes first, by their first line. */
export function modsFor(data: JewelData, base: JewelBase): JewelMod[] {
  const tags = new Set(base.tags);
  return data.mods
    .filter((m) => m.keys.some((k) => tags.has(k)))
    .sort((a, b) => (a.type === b.type ? plain(a.lines[0] ?? '').localeCompare(plain(b.lines[0] ?? '')) : a.type === 'Prefix' ? -1 : 1));
}

/** The corruption implicits a jewel can get. */
export function corruptionsFor(data: JewelData, base: JewelBase): CorruptedJewelMod[] {
  const tags = new Set(base.tags);
  return data.corrupted.filter((m) => m.keys.some((k) => tags.has(k)));
}

/** A line with its ranges written as "#", for searching and sorting. */
export function plain(line: string): string {
  return line.replace(RANGE, '#');
}

// ------------------------------------------------------------ rolls

export interface Range {
  min: number;
  max: number;
  step: number;
}

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

function decimals(n: string): number {
  const dot = n.indexOf('.');
  return dot < 0 ? 0 : n.length - dot - 1;
}

/** The "(a-b)" ranges in a line, low to high ("-(20-5)%" is a range of 5 to 20 shown with its minus). */
export function rangesIn(line: string): Range[] {
  const out: Range[] = [];
  for (const m of line.matchAll(RANGE)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const dp = Math.max(decimals(m[1]!), decimals(m[2]!));
    out.push({ min: Math.min(a, b), max: Math.max(a, b), step: 10 ** -dp });
  }
  return out;
}

/** A value inside a range, on its step. */
export function clampRoll(range: Range, value: number | undefined): number {
  const v = value === undefined || !Number.isFinite(value) ? (range.min + range.max) / 2 : value;
  const stepped = Math.round(Math.min(range.max, Math.max(range.min, v)) / range.step) * range.step;
  const dp = Math.max(0, Math.round(-Math.log10(range.step)));
  return Number(Math.min(range.max, Math.max(range.min, stepped)).toFixed(dp));
}

/** The line with each range swapped for its roll (the middle when not given). */
export function rollLine(line: string, values: readonly (number | undefined)[] = []): string {
  let i = 0;
  const out = line.replace(RANGE, (_all, a: string, b: string) => {
    const dp = Math.max(decimals(a), decimals(b));
    const range = { min: Math.min(Number(a), Number(b)), max: Math.max(Number(a), Number(b)), step: 10 ** -dp };
    return String(clampRoll(range, values[i++]));
  });
  // A range that goes below zero ("+(-30-30)%") rolls as "-10%", not "+-10%".
  return out.replace(/\+-(?=\d)/g, '-');
}

// ------------------------------------------------------------ unique jewels

export interface UniqueLine {
  /** The line as PoB keeps it, tags taken off, ranges left in ('' for a tag-only line). */
  text: string;
  variants?: number[];
  versions?: number[];
  groups?: number[];
  /** PoB's line flags kept for the item text: enchant (Megalomaniac's "Allocates"), desecrated (Heart of the Well). */
  flags?: string[];
  /** The modifier's kinds ("life", "fire"), which catalysts work by. */
  tags?: string[];
  /** One of the lines "Implicits: N" counts. */
  implicit?: boolean;
}

/** A unique's base in one version ("Midnight Braid": a Rawhide Belt before 1.0, a Linen Belt since). */
export interface UniqueBase {
  name: string;
  versions?: number[];
  variants?: number[];
}

export interface UniqueJewel {
  /** Name and base ("Grand Spectrum|Ruby"): Grand Spectrum comes on three bases. */
  key: string;
  name: string;
  base: string;
  source?: string;
  league?: string;
  limit?: string;
  radius?: string;
  versions: string[];
  /** PoB's own pick, when the current version isn't the last it lists. */
  selectedVersion?: number;
  variants: string[];
  /** Variant groups (Pale Sovereign's Demand picks one Lesser, one Moderate and one Greater Affinity). */
  groups: number[];
  selectedVariant?: number;
  selectedGroups: Record<number, number>;
  /** Extra picks from the same variant list ("Has Alt Variant"): Megalomaniac allocates three notables. */
  alts: number;
  selectedAlts: (number | undefined)[];
  /** Variants PoB keeps for testing only ("Everything (QoL Test Variant)"): never offered. */
  hiddenVariants: number[];
  lines: UniqueLine[];
  flavour?: string;
  /** Its bases by version, when that changed. */
  bases?: UniqueBase[];
  /** Rune sockets it drops with. */
  sockets?: number;
  /** The level it needs, when that isn't its base's. */
  level?: number;
}

/** "1,3" or "1-3" -> [1, 3] / [1, 2, 3]. */
function idList(spec: string): number[] {
  const out: number[] = [];
  for (const part of spec.split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) out.push(n);
  }
  return out;
}

const ALT_WORDS = ['', 'two', 'three', 'four', 'five'];

/** "Has Alt Variant Two" -> 2 (no word -> 1). */
function altIndex(word: string | undefined): number {
  return word ? ALT_WORDS.indexOf(word.toLowerCase()) + 1 : 1;
}

/** PoB's markup in source lines: "Drops from unique{Trialmaster}" -> "Drops from Trialmaster". */
function cleanSource(text: string): string {
  return text.replace(/\b[a-z]+\{([^}]*)\}/g, '$1');
}

/** The base lines of a unique: usually its second line, but one whose base changed lists each with its version, and a few come after the versions. */
function uniqueBases(all: string[], isBase: (name: string) => boolean): { bases: UniqueBase[]; at: Set<number> } {
  const bases: UniqueBase[] = [];
  const at = new Set<number>();
  for (let i = 1; i < all.length; i++) {
    const name = all[i]!.replace(/\{[^}]*\}/g, '').trim();
    if (isBase(name)) {
      const base: UniqueBase = { name };
      const version = /\{version:([^}]*)\}/.exec(all[i]!);
      const variant = /\{variant:([^}]*)\}/.exec(all[i]!);
      if (version) base.versions = idList(version[1]!);
      if (variant) base.variants = idList(variant[1]!);
      bases.push(base);
      at.add(i);
    } else if (bases.length || !/^[A-Z][\w ]*:/.test(all[i]!)) break;
  }
  return { bases, at };
}

/** Patch labels: "Pre 0.4.0", "0.2.0", "Current". */
const PATCH_LABEL = /^(Pre \d|Current\b|\d+\.\d+(\.\d+)?\b)/i;

/**
 * A unique from PoB's unique lists (Data/Uniques/jewel.lua's text and its
 * siblings). `isBase` knows base names, for the uniques whose base isn't
 * plainly on their second line.
 */
export function parseUnique(raw: string, flavour?: string, isBase?: (name: string) => boolean): UniqueJewel {
  const all = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  const name = all[0] ?? '';
  const found = isBase ? uniqueBases(all, isBase) : undefined;
  const named = found?.bases.length ? found : undefined;
  // The last base listed is the current one.
  const base = named ? named.bases[named.bases.length - 1]!.name : (all[1] ?? '');
  const u: UniqueJewel = { key: `${name}|${base}`, name, base, versions: [], variants: [], groups: [], selectedGroups: {}, alts: 0, selectedAlts: [], hiddenVariants: [], lines: [] };
  if (flavour) u.flavour = flavour;
  if (named && named.bases.length > 1) u.bases = named.bases;
  const groups = new Set<number>();
  let implicits = 0;
  for (const [at, line] of all.entries()) {
    if (at === 0 || (named ? named.at.has(at) : at === 1)) continue;
    let m: RegExpExecArray | null;
    if ((m = /^Source:\s*(.+)$/.exec(line))) u.source = cleanSource(m[1]!);
    else if ((m = /^League:\s*(.+)$/.exec(line))) u.league = m[1]!;
    else if ((m = /^Limited to:\s*(.+)$/.exec(line))) u.limit = m[1]!;
    else if ((m = /^Radius:\s*(.+)$/.exec(line))) u.radius = m[1]!;
    else if ((m = /^Version:\s*(.+)$/.exec(line))) u.versions.push(m[1]!);
    else if ((m = /^Variant:\s*(.+)$/.exec(line))) {
      const label = m[1]!.replace(/^\{[\w_]+\}/, '');
      u.variants.push(label);
      if (/\(QoL Test Variant\)/i.test(label)) u.hiddenVariants.push(u.variants.length);
    } else if ((m = /^Selected Variant:\s*(\d+)/.exec(line))) u.selectedVariant = Number(m[1]);
    else if ((m = /^Selected Variant Group:\s*(\d+)\s*=\s*(\d+)/.exec(line))) u.selectedGroups[Number(m[1])] = Number(m[2]);
    else if ((m = /^Has Alt Variant(?: (Two|Three|Four|Five))?:\s*true/i.exec(line))) u.alts = Math.max(u.alts, altIndex(m[1]));
    else if ((m = /^Selected Alt Variant(?: (Two|Three|Four|Five))?:\s*(\d+)/i.exec(line))) u.selectedAlts[altIndex(m[1]) - 1] = Number(m[2]);
    else if ((m = /^Implicits:\s*(\d+)/.exec(line))) implicits = Number(m[1]);
    else if ((m = /^Sockets:\s*(.+)$/.exec(line))) u.sockets = m[1]!.split(/[\s-]+/).filter((s) => s === 'S').length;
    else if ((m = /^(?:LevelReq:|Requires Level)\s*(\d+)/.exec(line))) u.level = Number(m[1]);
    else if ((m = /^Selected Version:\s*(\d+)/.exec(line))) u.selectedVersion = Number(m[1]);
    else if (/^(Requires|Item Level|Base Type Id|Crafted|Allow Duplicate Variants|Has Alt Variant[^:]*|Selected Alt Variant[^:]*):/.test(line)) continue;
    else {
      const entry: UniqueLine = { text: line };
      const text = line.replace(/\{(\w+)(?::([^}]*))?\}/g, (_all, tag: string, value: string | undefined) => {
        if (value === undefined) (entry.flags ??= []).push(tag);
        else if (tag === 'variant') entry.variants = idList(value);
        else if (tag === 'version') entry.versions = idList(value);
        else if (tag === 'group') {
          entry.groups = idList(value);
          for (const g of entry.groups) groups.add(g);
        } else if (tag === 'tags') entry.tags = value.split(',').map((t) => t.trim()).filter(Boolean);
        return '';
      });
      entry.text = text.trim();
      if (implicits > 0) {
        entry.implicit = true;
        implicits--;
      }
      // A tag-only line still counts: it makes a "none" option (No Greater Affinity) pickable.
      if (entry.text || entry.variants) u.lines.push(entry);
    }
  }
  u.groups = [...groups].sort((a, b) => a - b);
  // Among real choices, the ones that stand for an old patch ("Life (Pre 0.4.0)") aren't offered.
  if (!patchVariants(u)) {
    u.variants.forEach((v, i) => {
      if (/\(Pre \d[\d.]*\)|^Pre \d/i.test(v) && !u.hiddenVariants.includes(i + 1)) u.hiddenVariants.push(i + 1);
    });
    if (u.hiddenVariants.length >= u.variants.length) u.hiddenVariants = [];
  }
  return u;
}

export function uniqueJewels(data: JewelData): UniqueJewel[] {
  return data.uniques.map((u) => parseUnique(u.raw, u.flavour));
}

export interface UniquePick {
  variant?: number;
  /** The extra picks, in order (Megalomaniac's second and third notables). */
  alts?: (number | undefined)[];
  groups?: Record<number, number>;
  /** Rolls by line index in UniqueJewel.lines, one per range in the line. */
  rolls?: Record<number, number[]>;
}

/** The version a made unique uses: always the current one. */
function versionOf(u: UniqueJewel): number | undefined {
  return u.versions.length ? (u.selectedVersion ?? u.versions.length) : undefined;
}

/** Variants that only stand for old patches ("Pre 0.4.0", "Current"): the maker always uses the current one. */
export function patchVariants(u: UniqueJewel): boolean {
  return u.variants.length > 0 && u.variants.every((v) => PATCH_LABEL.test(v));
}

function groupEligible(u: UniqueJewel, group: number, variant: number): boolean {
  const version = versionOf(u);
  return u.lines.some(
    (l) => l.groups?.includes(group) && l.variants?.includes(variant) && (!l.versions || (version !== undefined && l.versions.includes(version))),
  );
}

export interface UniqueChoice {
  /** "variant", "alt:N" (the Nth extra pick) or "group:N". */
  id: string;
  group?: number;
  alt?: number;
  options: { value: number; label: string }[];
  value: number;
}

/** The choices a unique has, with what is picked (PoB's rules: groups pick different variants; the default is PoB's own). */
export function uniqueChoices(u: UniqueJewel, pick: UniquePick = {}): UniqueChoice[] {
  if (u.groups.length) {
    const out: UniqueChoice[] = [];
    const used = new Set<number>();
    const chosen: Record<number, number> = {};
    // Picks first (the user's, then PoB's defaults), each variant once.
    for (const g of u.groups) {
      for (const want of [pick.groups?.[g], u.selectedGroups[g]]) {
        if (want !== undefined && !used.has(want) && groupEligible(u, g, want)) {
          chosen[g] = want;
          used.add(want);
          break;
        }
      }
    }
    for (const g of u.groups) {
      const eligible = u.variants.map((_, i) => i + 1).filter((v) => groupEligible(u, g, v));
      if (!eligible.length) continue;
      if (chosen[g] === undefined) {
        const first = eligible.find((v) => !used.has(v));
        if (first === undefined) continue;
        chosen[g] = first;
        used.add(first);
      }
      const others = new Set(Object.entries(chosen).filter(([k]) => Number(k) !== g).map(([, v]) => v));
      out.push({
        id: `group:${g}`,
        group: g,
        options: eligible.filter((v) => !others.has(v)).map((v) => ({ value: v, label: u.variants[v - 1]! })),
        value: chosen[g]!,
      });
    }
    return out;
  }
  if (u.variants.length > 1 && !patchVariants(u)) {
    const n = u.variants.length;
    const hidden = new Set(u.hiddenVariants);
    const offered = u.variants.map((_, i) => i + 1).filter((v) => !hidden.has(v));
    const valid = (v: number | undefined): v is number => v !== undefined && v >= 1 && v <= n && !hidden.has(v);
    // The main pick, then each extra pick, each a different variant (PoB's defaults where they are free).
    const wants: (number | undefined)[] = [pick.variant ?? u.selectedVariant ?? (u.alts ? 1 : n)];
    for (let a = 1; a <= u.alts; a++) wants.push(pick.alts?.[a - 1] ?? u.selectedAlts[a - 1]);
    const chosen: number[] = [];
    for (const want of wants) {
      const v = valid(want) && !chosen.includes(want) ? want : offered.find((o) => !chosen.includes(o));
      if (v === undefined) break;
      chosen.push(v);
    }
    // One of Morior Invictus's picks is the patch it dropped in: that one stays "Current", and the others don't offer it.
    const patch = (v: number) => PATCH_LABEL.test(u.variants[v - 1]!);
    return chosen.map((value, i) => {
      const others = new Set(chosen.filter((_, j) => j !== i));
      const options = offered.filter((v) => (patch(value) ? v === value : !others.has(v) && !patch(v))).map((v) => ({ value: v, label: u.variants[v - 1]! }));
      return i === 0 ? { id: 'variant', options, value } : { id: `alt:${i}`, alt: i, options, value };
    });
  }
  return [];
}

/** The variant and group picks in force (defaults filled in). */
function resolvedPick(u: UniqueJewel, pick: UniquePick): { variants: number[]; groups: Record<number, number> } {
  const groups: Record<number, number> = {};
  const variants: number[] = [];
  for (const c of uniqueChoices(u, pick)) {
    if (c.group !== undefined) groups[c.group] = c.value;
    else variants.push(c.value);
  }
  if (!variants.length) variants.push(u.selectedVariant ?? u.variants.length);
  return { variants, groups };
}

/** Whether a line shows with these picks (PoB's ItemClass:CheckModLineVariant). */
function lineShows(u: UniqueJewel, line: UniqueLine, variants: number[], groups: Record<number, number>): boolean {
  const version = versionOf(u);
  if (u.versions.length || u.groups.length) {
    if (line.versions && (version === undefined || !line.versions.includes(version))) return false;
    if (line.groups) return !!line.variants && line.groups.some((g) => groups[g] !== undefined && line.variants!.includes(groups[g]!));
    const independent = u.versions.length > 0 && u.variants.length > 0 && !u.groups.length;
    if (!independent) return !line.variants;
  }
  return !line.variants || variants.some((v) => line.variants!.includes(v));
}

export interface UniqueShownLine {
  index: number;
  /** As PoB keeps it, with ranges. */
  text: string;
  /** With the rolls put in. */
  rolled: string;
  flags?: string[];
  tags?: string[];
  implicit?: boolean;
  ranges: Range[];
  values: number[];
}

/** The lines the unique has with these picks, rolled. */
export function uniqueLines(u: UniqueJewel, pick: UniquePick = {}): UniqueShownLine[] {
  const { variants, groups } = resolvedPick(u, pick);
  const out: UniqueShownLine[] = [];
  u.lines.forEach((line, index) => {
    if (!line.text || !lineShows(u, line, variants, groups)) return;
    const ranges = rangesIn(line.text);
    const given = pick.rolls?.[index] ?? [];
    const values = ranges.map((r, i) => clampRoll(r, given[i]));
    const shown: UniqueShownLine = { index, text: line.text, rolled: rollLine(line.text, values), ranges, values };
    if (line.flags) shown.flags = line.flags;
    if (line.tags) shown.tags = line.tags;
    if (line.implicit) shown.implicit = true;
    out.push(shown);
  });
  return out;
}

/** The base it has with these picks: the current version's, or the variant's. */
export function uniqueBase(u: UniqueJewel, pick: UniquePick = {}): string {
  if (!u.bases) return u.base;
  const { variants } = resolvedPick(u, pick);
  const version = versionOf(u);
  const fits = u.bases.find((b) => (!b.versions || (version !== undefined && b.versions.includes(version))) && (!b.variants || variants.some((v) => b.variants!.includes(v))));
  return fits?.name ?? u.base;
}

/** Lines that describe a jewel rather than give it a modifier. */
export const FLAG_LINES = new Set(['Corrupted', 'Twice Corrupted', 'Mirrored', 'Historic']);

/** Item text for a unique jewel with these picks, in PoB's format. */
export function uniqueText(u: UniqueJewel, pick: UniquePick = {}): string {
  const out = ['Rarity: UNIQUE', u.name, u.base];
  if (u.limit) out.push(`Limited to: ${u.limit}`);
  if (u.radius) out.push(`Radius: ${u.radius}`);
  out.push('Implicits: 0');
  // Flags go back on (PoB reads {enchant} lines as enchantments, {desecrated} ones as desecrated).
  for (const line of uniqueLines(u, pick)) out.push(`${(line.flags ?? []).map((f) => `{${f}}`).join('')}${line.rolled}`);
  return out.join('\n');
}

// ------------------------------------------------------------ magic and rare jewels

export interface ModPick {
  id: string;
  /** One per range across the modifier's lines; the middle when left out. */
  values?: number[];
}

export interface CraftPick {
  base: string;
  rarity: 'Magic' | 'Rare';
  /** A rare's name. */
  name?: string;
  mods: ModPick[];
  corrupted?: boolean;
  /** A corruption implicit (needs corrupted). */
  implicit?: ModPick;
}

export const AFFIX_LIMIT = { Magic: 1, Rare: 2 } as const;

function modById(data: JewelData, id: string): JewelMod | undefined {
  return data.mods.find((m) => m.id === id);
}

/** Why a modifier can't be added to the jewel as it is (undefined when it can). */
export function cannotAdd(data: JewelData, pick: CraftPick, mod: JewelMod): string | undefined {
  const base = data.bases.find((b) => b.name === pick.base);
  if (!base || !mod.keys.some((k) => base.tags.includes(k))) return `It doesn't roll on ${pick.base}.`;
  if (pick.mods.some((p) => p.id === mod.id)) return 'It is on the jewel already.';
  const picked = pick.mods.map((p) => modById(data, p.id)).filter((m): m is JewelMod => !!m);
  if (picked.some((m) => m.group === mod.group)) return 'A modifier of the same kind is on the jewel already.';
  const limit = AFFIX_LIMIT[pick.rarity];
  if (picked.filter((m) => m.type === mod.type).length >= limit) {
    return `A ${pick.rarity.toLowerCase()} jewel has room for ${limit} ${mod.type.toLowerCase()}${limit > 1 ? 'es' : ''}.`;
  }
  return undefined;
}

/** A mod's lines rolled with its values (spread over the lines' ranges in order). */
export function rolledLines(lines: readonly string[], values: readonly (number | undefined)[] = []): string[] {
  let at = 0;
  return lines.map((line) => {
    const n = rangesIn(line).length;
    const out = rollLine(line, values.slice(at, at + n));
    at += n;
    return out;
  });
}

/** Every range across a modifier's lines. */
export function modRanges(lines: readonly string[]): Range[] {
  return lines.flatMap((l) => rangesIn(l));
}

/** Item text for a magic or rare jewel, in PoB's format (prefixes, then suffixes). */
export function craftText(data: JewelData, pick: CraftPick): string {
  const base = data.bases.find((b) => b.name === pick.base);
  const rare = pick.rarity === 'Rare';
  const out = [`Rarity: ${rare ? 'RARE' : 'MAGIC'}`];
  if (rare) out.push(pick.name?.trim() || 'New Jewel');
  out.push(pick.base);
  if (base?.radius) out.push('Radius: Small');
  const implicit = pick.corrupted && pick.implicit ? data.corrupted.find((m) => m.id === pick.implicit!.id) : undefined;
  const implicitLines = implicit ? rolledLines(implicit.lines, pick.implicit!.values) : [];
  out.push(`Implicits: ${implicitLines.length}`);
  out.push(...implicitLines);
  const picked = pick.mods.map((p) => ({ p, m: modById(data, p.id) })).filter((x): x is { p: ModPick; m: JewelMod } => !!x.m);
  for (const type of ['Prefix', 'Suffix'] as const) {
    for (const { p, m } of picked.filter((x) => x.m.type === type)) out.push(...rolledLines(m.lines, p.values));
  }
  if (pick.corrupted) out.push('Corrupted');
  return out.join('\n');
}

/** A magic jewel's name as the game shows it: "Accurate Emerald of the Thicker". */
export function magicName(data: JewelData, pick: CraftPick): string {
  const picked = pick.mods.map((p) => modById(data, p.id)).filter((m): m is JewelMod => !!m);
  const prefix = picked.find((m) => m.type === 'Prefix')?.affix;
  const suffix = picked.find((m) => m.type === 'Suffix')?.affix;
  return [prefix, pick.base, suffix].filter(Boolean).join(' ');
}

const NAME_FIRST = ['Ancient', 'Blood', 'Bramble', 'Brood', 'Carrion', 'Cataclysm', 'Dread', 'Eagle', 'Ember', 'Gale', 'Ghoul', 'Glyph', 'Grim', 'Havoc', 'Hollow', 'Kraken', 'Mind', 'Miracle', 'Morbid', 'Oblivion', 'Pandemonium', 'Rapture', 'Rune', 'Sol', 'Soul', 'Storm', 'Tempest', 'Vengeance', 'Vortex', 'Woe', 'Wrath'];
const NAME_SECOND = ['Bead', 'Eye', 'Facet', 'Glimmer', 'Heart', 'Ornament', 'Prism', 'Spark', 'Splinter', 'Star', 'Stone', 'Tear'];

/** A rare-style name ("Storm Glimmer"), from a number so tests can pin it; `second` is the words it can end in. */
export function rareName(seed = Math.random(), second: readonly string[] = NAME_SECOND): string {
  const n = Math.floor(Math.abs(seed) * NAME_FIRST.length * second.length) % (NAME_FIRST.length * second.length);
  return `${NAME_FIRST[n % NAME_FIRST.length]} ${second[Math.floor(n / NAME_FIRST.length)]}`;
}

// ------------------------------------------------------------ what the uniques do

export interface UniqueNote {
  /** What the jewel does, in plain words. */
  what: string;
  /** What the choice (variant) means, and its label. */
  choiceLabel?: string;
  choice?: string;
  /** Labels for variant groups. */
  groupLabels?: Record<number, string>;
}

/** Plain-words notes for the unique jewels PoB knows, so the maker can explain their choices. */
export const UNIQUE_NOTES: Record<string, UniqueNote> = {
  'The Adorned': {
    what: 'Makes your Corrupted jewels stronger: every jewel socket holding a Corrupted Magic jewel (or a Corrupted Rare jewel, for the Cultivated kind) gives more of its modifiers. Jewels that are not Corrupted get nothing.',
    groupLabels: { 1: 'Kind' },
    choice: 'Uncultivated boosts Corrupted Magic jewels, with a bigger roll. Cultivated (the Vaal kind) boosts Corrupted Rare jewels, with a smaller roll.',
  },
  'Controlled Metamorphosis': {
    what: 'Its radius is a ring, not a circle: only passives inside the ring count. Passives in that ring can be taken without linking them to the rest of your tree, so you can reach notables far from your path. It costs you elemental resistance (the roll).',
    choiceLabel: 'Ring',
    choice: 'How far from the socket the ring sits: Very Small is right next to it, Massive reaches furthest.',
  },
  'Grand Spectrum': {
    what: 'Grows with every Grand Spectrum you have socketed, of any colour: with three of them, each one gives three times its bonus. You can socket up to 3.',
  },
  'Split Personality': {
    what: "Lets you take passives starting from another class's start on the tree, as well as your own, so you can path out from there.",
    choiceLabel: 'Starting point',
    choice: 'Which class start you can path from.',
  },
  Voices: {
    what: 'Gives you Sinister jewel sockets on the tree without spending passive points, so you can socket more jewels.',
    choiceLabel: 'Sockets',
    choice: 'How many Sinister jewel sockets it gives.',
  },
  'Against the Darkness': {
    what: 'Adds two bonuses to the passives you take around its socket: each bonus is given by every small passive (or every notable, as the bonus says) that you have allocated within its radius.',
    groupLabels: { 1: 'First bonus', 2: 'Second bonus' },
    choice: 'Each bonus says whether small passives or notables give it.',
  },
  'From Nothing': {
    what: "Frees up the passives around one keystone: anything within a Small radius of the keystone you pick can be taken without linking it to the rest of your tree, wherever this jewel is socketed.",
    choiceLabel: 'Keystone',
    choice: 'The keystone whose surroundings you can take freely.',
  },
  'Prism of Belief': {
    what: 'Raises the level of one skill: +1 to +3 to the level of every skill of the kind you pick. It comes Corrupted, so it can\u2019t be changed further.',
    choiceLabel: 'Skill',
    choice: 'The skill it levels up.',
  },
  Megalomaniac: {
    what: 'Allocates three notables for you without spending passive points: you get each one as if you had taken it, wherever it is on the tree. They are notables that can be anointed.',
    choiceLabel: 'Notable',
    choice: 'Each notable it allocates. Pick three different ones.',
  },
  'Flesh Crucible': {
    what: 'Grants a keystone of your choice, at a price: it also gives a large penalty, such as 10-20% less Damage or less maximum Life.',
    groupLabels: { 1: 'Keystone', 2: 'Price' },
    choice: 'The keystone you get, and what it costs you.',
  },
  'Heart of the Well': {
    what: 'Has four desecrated modifiers, each picked from a pool of Abyss modifiers (it came with the Rise of the Abyssal league).',
    choiceLabel: 'Modifier',
    choice: 'Its four modifiers, each a different one.',
  },
  "Pale Sovereign's Demand": {
    what: 'Grants three Affinities: a Lesser, a Moderate and a Greater one (or no Greater). Each Affinity is a list of bonuses that unlock one at a time: the first needs 1 equipped item with a modifier of its kind, the second needs 2 such items, and so on.',
    groupLabels: { 1: 'Lesser Affinity', 2: 'Moderate Affinity', 3: 'Greater Affinity' },
  },
  'Heroic Tragedy': {
    what: 'A Timeless jewel: the passives in its very large radius are Conquered by the Kalguur, so notables turn into Kalguur notables and small passives gain new stats. The number (its seed) and the name decide exactly what each passive becomes; PoB works it out from them, so use the numbers on your own jewel.',
    choiceLabel: 'Line of',
    choice: 'Whose line the deeds are by. Together with the number it decides what the passives in range become.',
  },
  'Undying Hate': {
    what: 'A Timeless jewel: the passives in its very large radius are Conquered by the Abyssals, so notables turn into Abyssal notables and small passives gain new stats. The number (its seed) and the name decide exactly what each passive becomes; PoB works it out from them, so use the numbers on your own jewel.',
    choiceLabel: 'In tribute to',
    choice: 'Whose tribute the souls are in. Together with the number it decides what the passives in range become.',
  },
};

/** What a jewel's limit and radius mean, in plain words. */
export function limitNote(limit: string): string {
  const m = /^(\d+)\s*(.*)$/.exec(limit.trim());
  if (!m) return `Limited to ${limit}.`;
  const n = Number(m[1]);
  if (m[2]) return `Only ${n} ${m[2]} jewel${n === 1 ? '' : 's'} can be socketed at once, of any name.`;
  return n === 1 ? 'Only one of these can be socketed at once.' : `Up to ${n} of these can be socketed at once.`;
}

export function radiusNote(radius: string): string {
  if (/^variable/i.test(radius)) return 'Its radius is a ring you pick (see Ring).';
  return `Works on the passives within a ${radius.toLowerCase()} radius of its socket.`;
}

/** An affinity's kind as words: "energy_shield" -> "Energy Shield". */
export function affinityKind(tag: string): string {
  return tag
    .split('_')
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
}

/** The affinity a "Grants Lesser Molten Affinity" line or option label names. */
export function affinityFor(data: JewelData, text: string): { name: string; info: AffinityInfo } | undefined {
  const m = /^(?:grants\s+)?(.+ affinity)$/i.exec(text.trim());
  const name = m?.[1];
  const info = name ? data.affinities[name.toLowerCase()] : undefined;
  return name && info ? { name, info } : undefined;
}
