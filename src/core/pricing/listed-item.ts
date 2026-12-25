/**
 * The item a trade listing sells, cut down from the trade site's /fetch
 * result to what the overlay's hover card shows: name, base, properties,
 * requirements, sockets, mod lines (with their affix tiers) and corruption.
 *
 * markMatches then flags the lines the search's own filters matched, so the
 * card can show why the listing came up.
 */
import { toTemplate } from '../trade/stat-index';
import { UNREVEALED_STAT } from './heart-of-the-well';
import { PSEUDO_RULES } from './pseudo';
import type { SearchDraft } from './types';

/** How the game colours a value: augmented by mods, an element, or a requirement not met. */
export type ValueTone = 'augmented' | 'unmet' | 'physical' | 'fire' | 'cold' | 'lightning' | 'chaos';

export interface ListedProperty {
  /** "Physical Damage", or the whole line when it has no values ("Staff"). */
  label: string;
  values: { text: string; tone?: ValueTone }[];
  /** "values label" ("46 Int") rather than "label: values". */
  valueFirst?: boolean;
  /** A search filter matched it (armour, DPS, quality...). */
  matched?: boolean;
  /** How it compares with the checked item's (see compare.ts). */
  vs?: Versus;
}

/** A listed value against the checked item's: better, worse or the same, and the item's own. */
export interface Versus {
  dir: 'up' | 'down' | 'same';
  /** The checked item's value, for the tooltip. */
  yours: string;
}

export type ListedModKind =
  | 'enchant'
  | 'rune'
  | 'implicit'
  | 'skill'
  | 'explicit'
  | 'fractured'
  | 'desecrated'
  | 'crafted'
  | 'sanctified';

export interface ListedMod {
  /** The line as the game shows it. */
  text: string;
  kind: ListedModKind;
  /** Trade stat id, e.g. "explicit.stat_3299347043", when the API gives one. */
  stat?: string;
  /** Affix tiers as the trade site shows them, e.g. ["P7"] (prefix tier 7); hybrids have two. */
  tiers?: string[];
  /** Affix names, e.g. ["Serrated"]. */
  affixes?: string[];
  /** One of the search's stat filters matched it. */
  matched?: boolean;
  /** How it compares with the same stat on the checked item. */
  vs?: Versus;
  /** A desecrated mod not yet revealed: the item has the slot, not the stat. */
  unrevealed?: boolean;
}

export interface ListedItem {
  name?: string;
  baseType: string;
  /** Normal, Magic, Rare, Unique, Gem, Currency... */
  rarity: string;
  /** Its art (trade site image URL). */
  icon?: string;
  identified: boolean;
  itemLevel?: number;
  /** Item level was one of the search's filters. */
  itemLevelMatched?: boolean;
  properties: ListedProperty[];
  /** "Level 36, 46 Int". */
  requirements?: string;
  /** Weapon damage per second, as the trade site computes it. */
  dps?: {
    total: number;
    physical?: number;
    elemental?: number;
    matched?: ('dps' | 'pdps' | 'edps')[];
    /** Each against the checked item's DPS at the same quality. */
    vs?: { dps?: Versus; pdps?: Versus; edps?: Versus };
  };
  /** Rune sockets and what's in them (an empty slot is missing from `filled`). */
  sockets?: { count: number; filled: string[]; matched?: boolean };
  mods: ListedMod[];
  /** Corrupted, Mirrored, Unidentified... shown at the foot like the game does. */
  flags: { text: string; danger?: boolean; matched?: boolean }[];
}

/** Mod lists on a fetched item, in the order the game shows them. */
const MOD_LISTS: [string, ListedModKind][] = [
  ['enchantMods', 'enchant'],
  ['runeMods', 'rune'],
  ['implicitMods', 'implicit'],
  ['fracturedMods', 'fractured'],
  ['explicitMods', 'explicit'],
  ['desecratedMods', 'desecrated'],
  ['craftedMods', 'crafted'],
  ['sanctifiedMods', 'sanctified'],
];

const KINDS = new Set<string>(MOD_LISTS.map(([, kind]) => kind));

const RARITIES: Record<number, string> = { 0: 'Normal', 1: 'Magic', 2: 'Rare', 3: 'Unique', 4: 'Gem', 5: 'Currency' };

const TONES: Record<number, ValueTone> = {
  1: 'augmented',
  2: 'unmet',
  3: 'physical',
  4: 'fire',
  5: 'cold',
  6: 'lightning',
  7: 'chaos',
};

/** "[Resistances|Cold Resistance]" -> "Cold Resistance", "[Curse]" -> "Curse". */
export function stripMarkup(text: string): string {
  return text.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');
}

type Raw = Record<string, unknown>;

const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * The listed item from a trade /fetch result, or undefined when the result
 * doesn't describe one. Copes with mod lines as plain strings (stat ids then
 * come from `extended.hashes`) and as objects with their own hash and tiers.
 */
export function listedItem(raw: unknown): ListedItem | undefined {
  if (!isRaw(raw)) return undefined;
  const baseType = str(raw.baseType) ?? str(raw.typeLine);
  if (!baseType) return undefined;
  const extended = isRaw(raw.extended) ? raw.extended : {};
  const hashes = isRaw(extended.hashes) ? extended.hashes : {};

  const mods: ListedMod[] = [];
  for (const [key, listKind] of MOD_LISTS) {
    const lines = list(raw[key]);
    // Old-style string lines: the n-th hash of this kind names the n-th line's stat.
    const kindHashes = list(hashes[listKind]);
    lines.forEach((line, i) => {
      const mod = modLine(line, listKind, kindHashes[i]);
      if (mod) mods.push(mod);
    });
    // Granted skills sit with the implicits, as in game.
    if (listKind === 'implicit') mods.push(...grantedSkills(raw.grantedSkills));
  }
  mods.push(...unrevealedMods(raw.veiledMods));

  const properties = list(raw.properties).map(property).filter((p): p is ListedProperty => p !== undefined);

  const requirements = list(raw.requirements)
    .map((r) => {
      const p = property(r);
      if (!p) return undefined;
      const value = p.values.map((v) => v.text).join(' ');
      if (!value) return p.label;
      return p.valueFirst ? `${value} ${p.label}` : `${p.label} ${value}`;
    })
    .filter((r): r is string => !!r);

  const name = str(raw.name);
  const rarity = str(raw.rarity) ?? str(raw.frameTypeId) ?? RARITIES[num(raw.frameType) ?? 0] ?? 'Normal';
  const item: ListedItem = {
    baseType,
    rarity,
    identified: raw.identified !== false,
    properties,
    mods,
    flags: [],
  };
  // Magic items have no separate name: their typeLine is the whole name.
  if (name) item.name = stripMarkup(name);
  else if (rarity === 'Magic' && str(raw.typeLine) && raw.typeLine !== baseType) item.name = stripMarkup(raw.typeLine as string);
  const icon = str(raw.icon);
  if (icon) item.icon = icon;
  const ilvl = num(raw.ilvl);
  if (ilvl) item.itemLevel = ilvl;
  if (requirements.length) item.requirements = requirements.join(', ');

  const dps = num(extended.dps);
  if (dps) {
    item.dps = { total: dps };
    const pdps = num(extended.pdps);
    const edps = num(extended.edps);
    if (pdps) item.dps.physical = pdps;
    if (edps) item.dps.elemental = edps;
  }

  const sockets = list(raw.sockets).filter((s) => !isRaw(s) || s.type !== 'gem');
  if (sockets.length) {
    // Socketed gems belong to granted skills, not the item's rune sockets.
    const filled = list(raw.socketedItems)
      .filter((s): s is Raw => isRaw(s) && num(s.frameType) !== 4 && s.support === undefined)
      .map((s) => stripMarkup(str(s.typeLine) ?? str(s.baseType) ?? ''))
      .filter((n) => n)
      .slice(0, sockets.length);
    item.sockets = { count: sockets.length, filled };
  }

  if (!item.identified) item.flags.push({ text: 'Unidentified', danger: true });
  if (raw.mirrored === true) item.flags.push({ text: 'Mirrored' });
  if (raw.sanctified === true) item.flags.push({ text: 'Sanctified' });
  if (raw.corrupted === true) item.flags.push({ text: 'Corrupted', danger: true });
  return item;
}

function modLine(line: unknown, listKind: ListedModKind, hash: unknown): ListedMod | undefined {
  if (typeof line === 'string') {
    const mod: ListedMod = { text: stripMarkup(line), kind: listKind };
    const stat = Array.isArray(hash) ? str(hash[0]) : undefined;
    if (stat) mod.stat = stat;
    return mod;
  }
  if (!isRaw(line)) return undefined;
  const text = str(line.description) ?? str(line.text);
  if (!text) return undefined;
  // Fractured and desecrated lines come in the explicit list, marked by domain.
  const domain = str(line.domain);
  const kind = domain && KINDS.has(domain) ? (domain as ListedModKind) : listKind;
  const mod: ListedMod = { text: stripMarkup(text), kind };
  const stat = str(line.hash)?.replace(/^stat\./, '');
  if (stat) mod.stat = stat;
  const affixes = list(line.mods).filter(isRaw);
  const tiers = affixes.map((a) => str(a.tier)).filter((t): t is string => !!t);
  const names = affixes.map((a) => str(a.name)).filter((n): n is string => !!n);
  if (tiers.length) mod.tiers = tiers;
  if (names.length) mod.affixes = names;
  return mod;
}

/**
 * Unrevealed desecrated mods: the trade site lists them as `veiledMods`,
 * each only its side (live, 2026-12-19: `{description: 'Prefix Modifier ""',
 * flags: {veiled: true}}` on an unrevealed Heart of the Well).
 */
function unrevealedMods(raw: unknown): ListedMod[] {
  return list(raw)
    .filter(isRaw)
    .map((m): ListedMod => {
      const side = /\b(prefix|suffix)\b/i.exec(str(m.description) ?? '')?.[1];
      const text = side ? `Unrevealed ${side.charAt(0).toUpperCase()}${side.slice(1).toLowerCase()}` : 'Unrevealed Modifier';
      return { text, kind: 'desecrated', unrevealed: true };
    });
}

function grantedSkills(raw: unknown): ListedMod[] {
  return list(raw)
    .filter(isRaw)
    .map((s): ListedMod | undefined => {
      const label = stripMarkup(str(s.name) ?? 'Grants Skill');
      const value = list(s.values)
        .map((v) => (Array.isArray(v) ? str(v[0]) : undefined))
        .filter((v): v is string => !!v)
        .join(', ');
      if (!value) return undefined;
      const mod: ListedMod = { text: `${label}: ${stripMarkup(value)}`, kind: 'skill' };
      const stat = str(s.hash)?.replace(/^stat\./, '');
      if (stat) mod.stat = stat;
      return mod;
    })
    .filter((m): m is ListedMod => m !== undefined);
}

/** A property or requirement line: { name, values: [[text, colour]], displayMode }. */
function property(raw: unknown): ListedProperty | undefined {
  if (!isRaw(raw)) return undefined;
  let label = stripMarkup(str(raw.name) ?? '');
  const values = list(raw.values)
    .map((v) => (Array.isArray(v) ? { text: stripMarkup(String(v[0] ?? '')), tone: TONES[num(v[1]) ?? 0] } : undefined))
    .filter((v): v is { text: string; tone: ValueTone | undefined } => !!v && v.text !== '')
    .map((v) => (v.tone ? v : { text: v.text }));
  const mode = num(raw.displayMode);
  // Mode 3: the values go into {0}, {1}... in the label itself.
  if (mode === 3) {
    label = label.replace(/\{(\d+)\}/g, (_, i: string) => values[Number(i)]?.text ?? '');
    return label ? { label, values: [] } : undefined;
  }
  if (!label && !values.length) return undefined;
  const prop: ListedProperty = { label, values };
  if (mode === 1) prop.valueFirst = true;
  return prop;
}

/* ---------- Matching the search's filters ---------- */

/** Mod kinds an "explicit" filter also matches: fractured and desecrated mods are explicit mods. */
const EXPLICIT_LIKE = new Set<ListedModKind>(['explicit', 'fractured', 'desecrated', 'crafted', 'sanctified']);

/** Which property lines each property filter (equipment_filters key) is about. */
const PROPERTY_LINES: Record<string, RegExp> = {
  ar: /^armour$/i,
  ev: /^evasion( rating)?$/i,
  es: /^energy shield$/i,
  ward: /ward/i,
  block: /block/i,
  spirit: /^spirit$/i,
  aps: /^attacks per second$/i,
  crit: /^critical (hit|strike) chance$/i,
  pdps: /^physical damage$/i,
  edps: /^(elemental|fire|cold|lightning) damage$/i,
  dps: /damage$/i,
  // A waystone's totals (waystone.ts).
  map_iir: /^item rarity$/i,
  map_packsize: /^pack size$/i,
  map_rare_monsters: /^monster rarity$/i,
  map_magic_monsters: /^monster effectiveness$/i,
  map_bonus: /^waystone drop chance$/i,
  map_revives: /^revives available$/i,
};

/**
 * Flags the lines of a listed item that the search's enabled filters
 * matched: mod lines by stat id (and pseudo totals by the lines that feed
 * them), properties by their filter, plus item level, quality and
 * corruption. Changes the item in place.
 */
export function markMatches(item: ListedItem, draft: SearchDraft): ListedItem {
  const stats = draft.stats.filter((s) => s.enabled);
  const groupIds = (draft.groups ?? []).filter((g) => g.enabled).flatMap((g) => g.filters.map((f) => f.id));
  const unrevealed = stats.some((s) => s.id === UNREVEALED_STAT);
  for (const mod of item.mods) {
    const lineMatches = (s: (typeof stats)[number]) => [s.id, ...(s.anyOf ?? [])].some((id) => statMatches(mod, id));
    if (mod.unrevealed) {
      if (unrevealed) mod.matched = true;
    } else if (stats.some((s) => (s.source === 'pseudo' ? feedsPseudo(mod, s.label) : lineMatches(s)))) mod.matched = true;
    // An "any element" group: any of its stats counts (the trade site checked the minimums).
    else if (groupIds.some((id) => statMatches(mod, id))) mod.matched = true;
  }

  const props = (draft.properties ?? []).filter((p) => p.enabled).map((p) => p.id);
  const misc = draft.misc;
  for (const prop of item.properties) {
    const on =
      props.some((id) => PROPERTY_LINES[id]?.test(prop.label) && prop.values.length > 0) ||
      (!!misc.quality?.enabled && /^quality$/i.test(prop.label)) ||
      (!!misc.gemLevel?.enabled && /^level$/i.test(prop.label)) ||
      (!!misc.waystoneTier?.enabled && /tier$/i.test(prop.label));
    if (on) prop.matched = true;
  }
  if (item.dps) {
    const matched = (['dps', 'pdps', 'edps'] as const).filter((id) => props.includes(id));
    if (matched.length) item.dps.matched = matched;
  }
  if (misc.itemLevel?.enabled && item.itemLevel !== undefined) item.itemLevelMatched = true;
  if (misc.sockets?.enabled && item.sockets) item.sockets.matched = true;
  for (const [toggle, text] of [
    [misc.corrupted, 'Corrupted'],
    [misc.mirrored, 'Mirrored'],
    [misc.sanctified, 'Sanctified'],
  ] as const) {
    if (!toggle?.enabled) continue;
    const flag = item.flags.find((f) => f.text === text);
    if (flag) flag.matched = true;
  }
  return item;
}

/** A stat filter id matches a line with the same stat, from the same kind of mod. */
function statMatches(mod: ListedMod, filterId: string): boolean {
  if (!mod.stat) return false;
  const [filterKind, ...rest] = filterId.split('.');
  const [lineKind, ...lineRest] = mod.stat.split('.');
  if (rest.join('.') !== lineRest.join('.')) return false;
  if (filterKind === lineKind) return true;
  // An explicit filter finds the stat on fractured and desecrated lines too.
  return filterKind === 'explicit' && EXPLICIT_LIKE.has(mod.kind);
}

/** Whether a line counts toward the pseudo total with this label ("Total maximum Life"). */
function feedsPseudo(mod: ListedMod, label: string): boolean {
  if (mod.kind === 'skill') return false;
  const sources = pseudoSources(label);
  return sources.has(toTemplate(mod.text));
}

const sourceCache = new Map<string, Set<string>>();

/** Line templates feeding a pseudo total, including the totals it supersedes ("Total Resistance"). */
function pseudoSources(label: string): Set<string> {
  let hit = sourceCache.get(label);
  if (hit) return hit;
  hit = new Set<string>();
  const rule = PSEUDO_RULES.find((r) => r.label === label);
  if (rule) {
    const rules = [rule, ...PSEUDO_RULES.filter((r) => rule.supersedes?.includes(r.key))];
    for (const r of rules) for (const template of Object.keys(r.sources)) hit.add(template);
  }
  sourceCache.set(label, hit);
  return hit;
}
