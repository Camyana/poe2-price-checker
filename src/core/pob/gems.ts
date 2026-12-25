/**
 * The build's gems as the Path of Building page's Skills tab changes them:
 * what the engine (src/pob-engine/gems.lua) says about them, which of the
 * build's skills is which before and after a change, what changed in words,
 * and the gem picker's list. Pure.
 */
import { searchWords } from './tree-search';

export type GemColour = 'str' | 'dex' | 'int';

/** A gem that can be picked, as Path of Building has it. */
export interface PobGemData {
  /** PoB's id ("Metadata/Items/Gems/SkillGemGasArrow"). */
  id: string;
  name: string;
  support: boolean;
  /** A lineage support: a build can use only so many. */
  lineage?: boolean;
  /** Art path into PoB's icon sheet. */
  icon?: string;
  colour?: GemColour;
  /** "Attack", "Spell", "Buff", "Support"... */
  type?: string;
  /** "Projectile, AoE, Fire". */
  tags?: string;
  description?: string;
  /** Supports of one family ("Rage") don't work together in one skill. */
  family?: string;
  tier?: number;
  /** "Bow", "Crossbow". */
  weapon?: string;
  maxLevel?: number;
  /** The character level it can be used from. */
  level?: number;
  /** Spirit it reserves at level 1. */
  spirit?: number;
}

/** A gem in one of the build's skills. */
export interface EngineGem {
  /** Its place in the skill, from 1. */
  index: number;
  id?: string;
  name: string;
  support: boolean;
  lineage?: boolean;
  family?: string;
  icon?: string;
  colour?: GemColour;
  level?: number;
  /** The level it works at with the bonuses it gets. */
  total?: number;
  maxLevel?: number;
  quality: number;
  enabled: boolean;
  /** +1 or -1 level from corruption. */
  corruptLevel: number;
  /** An item's or a passive's own skill: it can't be swapped or taken out. */
  granted?: boolean;
  /** superseded: a better support of its kind is in the skill; unused: it can't support this skill; unknown: PoB doesn't know it. */
  problem?: 'superseded' | 'unused' | 'unknown';
}

/** One of the build's skills with its gems (a PoB socket group). */
export interface EngineGroup {
  /** Its place in the build, from 1. */
  index: number;
  name: string;
  enabled: boolean;
  /** PoB's main skill. */
  main: boolean;
  source?: { kind: 'item' | 'tree' | 'other'; name?: string };
  slot?: string;
  weaponSets?: number[];
  /** Why the skill can't be used ("Main Hand weapon is not usable with this skill"). */
  problem?: string;
  gems: EngineGem[];
}

export interface EngineGems {
  groups: EngineGroup[];
  /** Skill gems in use, of the game's skill slots. */
  slotsUsed: number;
  slotsMax?: number;
  /** How many of each lineage support a build can use. */
  lineageMax?: number;
}

/** One change to the build's gems. Groups and gems by their place, from 1. */
export type GemEdit =
  | { op: 'swap'; group: number; gem: number; id: string }
  | { op: 'add'; group: number; id: string }
  | { op: 'remove'; group: number; gem: number }
  | { op: 'set'; group: number; gem: number; level?: number; quality?: number; corruptLevel?: number; enabled?: boolean }
  | { op: 'addSkill'; id: string }
  | { op: 'removeSkill'; group: number }
  | { op: 'enableSkill'; group: number; enabled: boolean }
  | { op: 'main'; group: number };

/** A skill (or one part of it) the picker's numbers can be measured on, with its DPS now. */
export interface GemTarget {
  group: number;
  skill: number;
  statSet?: number;
  name: string;
  part?: string;
  dps: number;
}

export interface GemFits {
  /** The gems that can go there. */
  ids: string[];
  targets: GemTarget[];
  /** The targets are the skill's own (else the build's main skill: this one does no damage). */
  own?: boolean;
}

export interface GemTry {
  group: number;
  /** The gem to try others in place of; one past the last for a new one. */
  gem: number;
  ids: string[];
  target: { group: number; skill: number; statSet?: number };
}

export interface GemRank {
  /** The target's DPS with each gem in the place. */
  dps: Record<string, number>;
  /** Gems whose effect PoB counts only in part. */
  partly: string[];
}

/** A line of PoB's gem tooltip, with PoB's ^ colour codes; `rule` is a line across. */
export interface GemTipLine {
  text?: string;
  size?: number;
  rule?: boolean;
}

/** A skill gem takes five supports at most. */
export const SUPPORTS_MAX = 5;

const place = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 1000;
const gemId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 300;

/** A change sent by the page, checked. */
export function readGemEdit(raw: unknown): GemEdit | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const e = raw as Record<string, unknown>;
  switch (e.op) {
    case 'swap':
      return place(e.group) && place(e.gem) && gemId(e.id) ? { op: 'swap', group: e.group, gem: e.gem, id: e.id } : undefined;
    case 'add':
      return place(e.group) && gemId(e.id) ? { op: 'add', group: e.group, id: e.id } : undefined;
    case 'remove':
      return place(e.group) && place(e.gem) ? { op: 'remove', group: e.group, gem: e.gem } : undefined;
    case 'set': {
      if (!place(e.group) || !place(e.gem)) return undefined;
      const out: Extract<GemEdit, { op: 'set' }> = { op: 'set', group: e.group, gem: e.gem };
      if (Number.isInteger(e.level)) out.level = e.level as number;
      if (Number.isInteger(e.quality)) out.quality = e.quality as number;
      if (Number.isInteger(e.corruptLevel)) out.corruptLevel = e.corruptLevel as number;
      if (typeof e.enabled === 'boolean') out.enabled = e.enabled;
      return out;
    }
    case 'addSkill':
      return gemId(e.id) ? { op: 'addSkill', id: e.id } : undefined;
    case 'removeSkill':
      return place(e.group) ? { op: 'removeSkill', group: e.group } : undefined;
    case 'enableSkill':
      return place(e.group) && typeof e.enabled === 'boolean' ? { op: 'enableSkill', group: e.group, enabled: e.enabled } : undefined;
    case 'main':
      return place(e.group) ? { op: 'main', group: e.group } : undefined;
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------- which skill is which

/** The gem a skill is about: its first that isn't a support. */
export function leadGem(group: EngineGroup): EngineGem | undefined {
  return group.gems.find((g) => !g.support) ?? group.gems[0];
}

const leadName = (g: EngineGroup) => leadGem(g)?.name ?? '';
const sourceKey = (g: EngineGroup) => `${g.source?.kind ?? ''}|${g.slot ?? ''}`;

/**
 * Which skill of the build before is which after: the same gem in the same
 * place, then the same gem anywhere, then what's left over in the same place
 * (its gem was swapped). After's place -> before's place.
 */
export function matchGroups(before: EngineGroup[], after: EngineGroup[]): Map<number, number> {
  const out = new Map<number, number>();
  const free = new Set(before.map((g) => g.index));
  const pass = (fits: (b: EngineGroup, a: EngineGroup) => boolean) => {
    for (const a of after) {
      if (out.has(a.index)) continue;
      const b = before.find((x) => free.has(x.index) && fits(x, a));
      if (!b) continue;
      out.set(a.index, b.index);
      free.delete(b.index);
    }
  };
  const same = (b: EngineGroup, a: EngineGroup) => leadName(b) === leadName(a) && sourceKey(b) === sourceKey(a);
  pass((b, a) => b.index === a.index && same(b, a));
  pass(same);
  // A swapped skill: its supports stayed, or its place did (nothing was added or taken out before it).
  const supports = (g: EngineGroup) => g.gems.filter((x) => x.support).map((x) => x.name).join('|');
  pass((b, a) => !b.source && !a.source && supports(b) !== '' && supports(b) === supports(a));
  if (before.length === after.length) pass((b, a) => b.index === a.index && sourceKey(b) === sourceKey(a));
  return out;
}

/** What matchSkills needs of a skill option (SkillOption in src/shared/trade-market-ipc.ts). */
export interface SkillRef {
  /** "group:skill". */
  id: string;
  name: string;
  parts?: { id: string; selected: boolean }[];
}

const groupOf = (id: string) => Number(id.split(':')[0]);

/** Each skill after -> the one it was before (none for a new skill). */
export function matchSkills<T extends SkillRef>(before: { groups: EngineGroup[]; skills: T[] }, after: { groups: EngineGroup[]; skills: T[] }): Map<string, T> {
  const groups = matchGroups(before.groups, after.groups);
  const out = new Map<string, T>();
  const taken = new Set<string>();
  const byPlace = (list: T[]) => [...list].sort((a, b) => Number(a.id.split(':')[1]) - Number(b.id.split(':')[1]));
  for (const g of new Set(after.skills.map((s) => groupOf(s.id)))) {
    const was = groups.get(g);
    if (was === undefined) continue;
    const mine = byPlace(after.skills.filter((s) => groupOf(s.id) === g));
    const theirs = byPlace(before.skills.filter((s) => groupOf(s.id) === was));
    for (const s of mine) {
      const b = theirs.find((x) => !taken.has(x.id) && x.name === s.name);
      if (!b) continue;
      out.set(s.id, b);
      taken.add(b.id);
    }
    // The skill itself was swapped for another.
    if (mine[0] && theirs[0] && !out.has(mine[0].id) && !taken.has(theirs[0].id)) {
      out.set(mine[0].id, theirs[0]);
      taken.add(theirs[0].id);
    }
  }
  return out;
}

/** The part a skill's part is compared with: the same one, or the one in its place for a swapped skill. */
export function matchPart(before: SkillRef, after: SkillRef, part: string): string {
  if (!before.parts?.length) return before.id;
  const n = part.split(':')[2];
  if (before.name === after.name) {
    const same = before.parts.find((p) => p.id.split(':')[2] === n);
    if (same) return same.id;
  }
  const i = after.parts?.findIndex((p) => p.id === part) ?? -1;
  return (before.parts[Math.max(0, i)] ?? before.parts[0]!).id;
}

// ---------------------------------------------------------------- what changed, in words

export interface GemChange {
  kind: 'swap' | 'add' | 'remove' | 'tune' | 'on' | 'off' | 'newSkill' | 'goneSkill';
  /** The skill it's in, as it is now. */
  skill: string;
  /** The skill's place now, when it's still there. */
  group?: number;
  from?: string;
  to?: string;
  /** "level 20 → 18, quality 20 → 0"; a new skill's supports ("with Chain II, Longshot I"). */
  detail?: string;
}

function tuned(b: EngineGem, a: EngineGem): string {
  const parts: string[] = [];
  if (b.level !== a.level) parts.push(`level ${b.level ?? '?'} → ${a.level ?? '?'}`);
  if (b.quality !== a.quality) parts.push(`quality ${b.quality} → ${a.quality}`);
  if (b.corruptLevel !== a.corruptLevel) parts.push(a.corruptLevel ? `corrupted ${a.corruptLevel > 0 ? '+1' : '−1'} level` : 'not corrupted');
  return parts.join(', ');
}

/** What changed between the build's gems before and after. */
export function gemChanges(before: EngineGroup[], after: EngineGroup[]): GemChange[] {
  const out: GemChange[] = [];
  const groups = matchGroups(before, after);
  const byIndex = new Map(before.map((g) => [g.index, g]));
  const same = (b: EngineGem, a: EngineGem) => (b.id && a.id ? b.id === a.id : b.name === a.name);
  for (const a of after) {
    const skill = leadName(a) || a.name;
    const was = groups.get(a.index);
    const b = was === undefined ? undefined : byIndex.get(was);
    if (!b) {
      // An item's or the tree's skill comes and goes with it: that's the item's change.
      const supports = a.gems.filter((g) => g !== leadGem(a)).map((g) => g.name);
      if (!a.source) out.push({ kind: 'newSkill', skill, group: a.index, to: skill, ...(supports.length ? { detail: `with ${supports.join(', ')}` } : {}) });
      continue;
    }
    if (b.enabled !== a.enabled) out.push({ kind: a.enabled ? 'on' : 'off', skill, group: a.index });
    const gone = [...b.gems];
    const fresh: EngineGem[] = [];
    for (const gem of a.gems) {
      const i = gone.findIndex((x) => same(x, gem));
      if (i < 0) {
        fresh.push(gem);
        continue;
      }
      const old = gone.splice(i, 1)[0]!;
      const detail = gem.granted ? '' : tuned(old, gem);
      if (detail) out.push({ kind: 'tune', skill, group: a.index, to: gem.name, detail });
      if (old.enabled !== gem.enabled) out.push({ kind: gem.enabled ? 'on' : 'off', skill, group: a.index, to: gem.name });
    }
    for (const gem of fresh) {
      const i = gone.findIndex((x) => x.support === gem.support);
      const old = i < 0 ? undefined : gone.splice(i, 1)[0];
      out.push(old ? { kind: 'swap', skill, group: a.index, from: old.name, to: gem.name } : { kind: 'add', skill, group: a.index, to: gem.name });
    }
    for (const old of gone) out.push({ kind: 'remove', skill, group: a.index, from: old.name });
  }
  const kept = new Set(groups.values());
  for (const b of before) {
    if (!kept.has(b.index) && !b.source) out.push({ kind: 'goneSkill', skill: leadName(b) || b.name, from: leadName(b) || b.name });
  }
  return out;
}

// ---------------------------------------------------------------- the picker's list

export interface PickRow<T extends PobGemData = PobGemData> {
  gem: T;
  /** DPS change against now; undefined while it isn't worked out. */
  change?: number;
  /** The same as a share of the DPS now (0.12: +12%). */
  share?: number;
  /** Why picking it does nothing or not what you'd think ("Rage II is in this skill already"). */
  note?: string;
}

export interface PickList<T extends PobGemData> {
  gems: readonly T[];
  query: string;
  /** The gems that fit; every gem when left out. */
  fits?: ReadonlySet<string>;
  /** DPS with each gem, as far as it's worked out, and the DPS now. */
  dps?: ReadonlyMap<string, number>;
  now?: number;
  /** The other gems in the skill (the one being swapped left out). */
  others?: readonly EngineGem[];
  /** Lineage supports in the build's other places, by name, and how many of each are allowed. */
  lineage?: ReadonlyMap<string, number>;
  lineageMax?: number;
  sort?: 'dps' | 'name';
}

/** Every word is in the gem's name, tags, type, family or text. */
function matches(gem: PobGemData, words: string[]): number {
  if (!words.length) return 1;
  const name = gem.name.toLowerCase();
  const rest = `${gem.tags ?? ''} ${gem.type ?? ''} ${gem.family ?? ''} ${gem.weapon ?? ''} ${gem.lineage ? 'lineage' : ''}`.toLowerCase();
  const text = (gem.description ?? '').toLowerCase();
  if (!words.every((w) => name.includes(w) || rest.includes(w) || text.includes(w))) return 0;
  const phrase = words.join(' ');
  if (name === phrase) return 5;
  if (name.startsWith(phrase)) return 4;
  if (words.every((w) => name.includes(w))) return 3;
  return words.every((w) => name.includes(w) || rest.includes(w)) ? 2 : 1;
}

/** What stands in a gem's way, in words. */
export function gemNote(gem: PobGemData, o: Pick<PickList<PobGemData>, 'others' | 'lineage' | 'lineageMax'>): string | undefined {
  if (!gem.support) return undefined;
  if (o.others?.some((g) => g.id === gem.id)) return 'In this skill already';
  const kin = gem.family ? o.others?.find((g) => g.support && g.family === gem.family) : undefined;
  if (kin) return `Doesn't work beside ${kin.name}`;
  if (gem.lineage && (o.lineage?.get(gem.name) ?? 0) >= (o.lineageMax ?? 1)) return 'In another skill already: a build can use it once';
  return undefined;
}

/** The picker's rows: what fits and is searched for, best DPS first (what isn't worked out yet after it), then by name. */
export function pickRows<T extends PobGemData>(o: PickList<T>): PickRow<T>[] {
  const words = searchWords(o.query);
  const rows: (PickRow<T> & { score: number })[] = [];
  for (const gem of o.gems) {
    if (o.fits && !o.fits.has(gem.id)) continue;
    const score = matches(gem, words);
    if (!score) continue;
    const row: PickRow<T> & { score: number } = { gem, score };
    const dps = o.dps?.get(gem.id);
    if (dps !== undefined && o.now !== undefined) {
      const change = dps - o.now;
      // Less than PoB prints isn't a change.
      row.change = Math.abs(change) < 0.05 ? 0 : change;
      if (o.now > 0) row.share = row.change / o.now;
    }
    const note = gemNote(gem, o);
    if (note) row.note = note;
    rows.push(row);
  }
  const byDps = o.sort !== 'name' && !!o.dps?.size;
  rows.sort((a, b) => {
    if (!!a.note !== !!b.note) return a.note ? 1 : -1;
    if (byDps && a.change !== b.change) return (b.change ?? -Infinity) - (a.change ?? -Infinity) || 0;
    if (!byDps && a.score !== b.score) return b.score - a.score;
    return a.gem.name.localeCompare(b.gem.name);
  });
  return rows.map(({ score: _score, ...row }) => row);
}

// ---------------------------------------------------------------- PoB's tooltip text

export interface TipSpan {
  text: string;
  /** "#8888ff"; none for PoB's plain text. */
  colour?: string;
}

const CODES: Record<string, string | undefined> = {
  '0': '#000000',
  '1': '#ff4422',
  '2': '#33ff77',
  '3': '#4c8bff',
  '4': '#ffe14d',
  '5': '#a020f0',
  '6': '#00ffff',
  '7': undefined,
  '8': '#b2b2b2',
  '9': '#7f7f7f',
};

/** A line with PoB's colour codes ("^7", "^x8888FF") split into spans. */
export function tipSpans(line: string): TipSpan[] {
  const out: TipSpan[] = [];
  let colour: string | undefined;
  let from = 0;
  const push = (text: string) => {
    if (text) out.push({ text, ...(colour ? { colour } : {}) });
  };
  for (const m of line.matchAll(/\^(?:x([0-9a-fA-F]{6})|(\d))/g)) {
    push(line.slice(from, m.index));
    colour = m[1] ? `#${m[1].toLowerCase()}` : CODES[m[2]!];
    from = m.index! + m[0].length;
  }
  push(line.slice(from));
  return out;
}
