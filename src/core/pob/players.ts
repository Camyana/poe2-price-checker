/**
 * "Players like you" on the Path of Building page: what poe.ninja's builds
 * page says players of the same class and skill use, against what the build
 * has. Being popular only puts a thing on the list; what it does for the build
 * is Path of Building's answer (src/pob-engine/players.lua). Everything here is
 * plain rules and wording: no Electron, no page, no engine.
 *
 * poe.ninja's builds data has no public API, and its rules allow an app to
 * read what is on a page its user opened (poe.ninja/docs/api, read
 * 2026-12-30). So the page is one the player opens in the app, and what's here
 * works on the rows that page shows.
 */

// ---------------------------------------------------------------- the skill compared by

/** A skill of the build, as the page's skill pickers have it. */
export interface PlayersSkill {
  /** "group:skill". */
  id: string;
  name: string;
  /** The gem it comes with ("Projected Mirage" fires its own Gas Arrow). */
  via?: string;
  main?: boolean;
}

/**
 * The skills to compare by, each name once, the main one marked. poe.ninja
 * lists players by a skill's name, so the copy another gem fires isn't a
 * skill of its own; and when the build's main skill is such a gem, the skill
 * it copies is the one.
 */
export function playersSkills(skills: readonly PlayersSkill[]): PlayersSkill[] {
  const byName = new Map<string, PlayersSkill>();
  const better = (a: PlayersSkill, b: PlayersSkill) => Number(!!b.via) - Number(!!a.via) || Number(!!a.main) - Number(!!b.main);
  for (const s of skills) {
    const had = byName.get(s.name);
    if (!had || better(s, had) > 0) byName.set(s.name, s);
  }
  const main = skills.find((s) => s.main) ?? skills[0];
  const group = main?.id.split(':')[0];
  const copied = main && skills.map((s) => (s.via === main.name && s.id.split(':')[0] === group ? byName.get(s.name) : undefined)).find((s) => s && !s.via);
  const lead = copied ?? (main && byName.get(main.name));
  return [...byName.values()].map((s) => ({ id: s.id, name: s.name, ...(s.via ? { via: s.via } : {}), ...(s === lead ? { main: true } : {}) }));
}

// ---------------------------------------------------------------- the group of players

/** The players to compare with: a poe.ninja builds page, as its address says it. */
export interface PlayersGroup {
  /** poe.ninja's name for the league in its addresses ("conquerorsofwraeclast"). */
  league: string;
  /** Ascendancy, or the class of a character without one. */
  className: string;
  skill: string;
  /** Only players with this much DPS or more, as poe.ninja shows it. */
  minDps?: number;
  /** Uniques whose users are left out: they play the skill another way. */
  leftOut: string[];
  /** Filters set on the page by hand, as its address has them ("weaponmode" -> "Bow / Quiver"). */
  other: [string, string][];
}

export const NINJA_BUILDS = 'https://poe.ninja';

/** "HC Conquerors of Wraeclast" -> "conquerorsofwraeclasthc": poe.ninja puts the mode last. */
export function ninjaLeague(name: string): string {
  const plain = name.replace(/\s*\(.*\)\s*$/, '');
  const ssf = /\bSSF\b/i.test(plain);
  const hc = /\bHC\b|^Hardcore\b/i.test(plain);
  const slug = plain
    .replace(/\bSSF\b|\bHC\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `${slug}${hc && slug !== 'hardcore' ? 'hc' : ''}${ssf ? 'ssf' : ''}`;
}

/** The builds page that shows a group. */
export function playersUrl(group: PlayersGroup, base = NINJA_BUILDS): string {
  const q = new URLSearchParams();
  q.set('class', group.className);
  q.set('skills', group.skill);
  for (const [key, value] of group.other) q.append(key, value);
  if (group.leftOut.length) q.set('items', group.leftOut.map((n) => `!${n}`).join(','));
  if (group.minDps) q.set('min-dps', String(group.minDps));
  return `${base}/poe2/builds/${encodeURIComponent(group.league)}?${q.toString()}`;
}

/** The group a builds page address shows; undefined when it's another page, or not one class and skill. */
export function readPlayersUrl(url: string, base = NINJA_BUILDS): PlayersGroup | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  const m = /^\/poe2\/builds\/([^/]+)\/?$/.exec(u.pathname);
  if (u.origin !== new URL(base).origin || !m) return undefined;
  const group: PlayersGroup = { league: decodeURIComponent(m[1]!), className: '', skill: '', leftOut: [], other: [] };
  for (const [key, value] of u.searchParams) {
    if (key === 'class') group.className = value;
    else if (key === 'skills' && !value.includes(',') && !value.startsWith('!')) group.skill = value;
    else if (key === 'min-dps' && Number(value) > 0) group.minDps = Number(value);
    else if (key === 'items') {
      const parts = value.split(',').filter(Boolean);
      group.leftOut = parts.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
      const asked = parts.filter((p) => !p.startsWith('!'));
      if (asked.length) group.other.push(['items', asked.join(',')]);
    } else group.other.push([key, value]);
  }
  return group;
}

/**
 * The name a builds page is searched by. Such a page is one player (often the
 * one asking, looking for their own character), not a group to compare with.
 */
export function searchedName(group: PlayersGroup | undefined): string | undefined {
  return group?.other.find(([key]) => key === 'name')?.[1] || undefined;
}

/** Where to start the group: the build's own DPS, rounded down to the thousand poe.ninja shows it by. */
export function dpsFloor(dps: number): number | undefined {
  if (!(dps >= 1000)) return undefined;
  const step = dps >= 1_000_000 ? 10_000 : 1000;
  return Math.floor(dps / step) * step;
}

/** 41328 -> "41k", 1184650 -> "1.18M". */
export function shortDps(dps: number): string {
  if (dps >= 1_000_000) return `${(dps / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (dps >= 1000) return `${Math.floor(dps / 1000)}k`;
  return String(Math.round(dps));
}

// ---------------------------------------------------------------- the page, read

export interface UsageRow {
  name: string;
  percent: number;
}

export interface UsageList {
  /** poe.ninja's id for the list ("items", "linkedgems-Gas Arrow"). */
  dimension: string;
  title: string;
  rows: UsageRow[];
  /** Read down to where names drop under the least that counts. */
  complete: boolean;
}

/** What was read off a builds page. */
export interface PlayersPage {
  url: string;
  players: number;
  /** ms since 1970. */
  at: number;
  lists: UsageList[];
}

/** Checks what came from the page (or a file): the shape can't be trusted. */
export function readPlayersPage(raw: unknown): PlayersPage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { url?: unknown; players?: unknown; at?: unknown; lists?: unknown };
  if (typeof r.url !== 'string' || typeof r.players !== 'number' || !Number.isFinite(r.players) || !Array.isArray(r.lists)) return undefined;
  const lists: UsageList[] = [];
  for (const l of r.lists.slice(0, 80) as Partial<UsageList>[]) {
    if (!l || typeof l.dimension !== 'string' || !Array.isArray(l.rows)) continue;
    const rows: UsageRow[] = [];
    const seen = new Set<string>();
    for (const row of l.rows.slice(0, 400)) {
      if (!row || typeof row.name !== 'string' || typeof row.percent !== 'number' || !(row.percent >= 0 && row.percent <= 100)) continue;
      const name = row.name.trim().slice(0, 80);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      rows.push({ name, percent: row.percent });
    }
    lists.push({ dimension: l.dimension.slice(0, 120), title: String(l.title ?? '').slice(0, 120), rows, complete: l.complete === true });
  }
  return { url: r.url.slice(0, 2000), players: Math.round(r.players), at: typeof r.at === 'number' ? r.at : 0, lists };
}

export function usageList(page: PlayersPage | undefined, dimension: string): UsageRow[] {
  return page?.lists.find((l) => l.dimension.toLowerCase() === dimension.toLowerCase())?.rows ?? [];
}

const usageIn = (rows: UsageRow[], name: string): number | undefined => rows.find((r) => r.name === name)?.percent;

// ---------------------------------------------------------------- what to try

/** The least share of the players ahead that puts something on the list. */
export const TRY_FROM = 10;
/** Uniques this common are the group's standard gear ("you have 8 of the 9 uniques that 30% use"). */
export const STANDARD_FROM = 30;

export type PlayerKind = 'unique' | 'jewel' | 'support' | 'lineage' | 'anoint';

/** What the engine measures a build by: one part of a skill, with the weapon set it does the most with. */
export interface PlayersTarget {
  group: number;
  skill: number;
  statSet?: number;
  weaponSet?: number;
  name: string;
  part?: string;
  /** Combined DPS, as the build is set. */
  dps: number;
}

/** players.lua's playersPlan. */
export interface PlayersPlan {
  targets: PlayersTarget[];
  /** The skill's DPS as poe.ninja lists it: the hits of the part the build has picked. */
  listed?: number;
  /** Uniques worn: name -> slot. */
  worn: Record<string, string>;
  /** Every gem in use in the build. */
  gems: Record<string, true>;
  /** The supports of the measured skill. */
  mainGems: string[];
  /** Supports of the measured skill Path of Building sees no damage from. */
  silent: string[];
  anointed: string[];
  uniques: Record<string, { type: string; base: string; varies?: boolean }>;
  supports: Record<string, { id: string; lineage?: boolean; about?: string }>;
  /** `recipe`: the three emotions, by their last word ("Isolation"). */
  anoints: Record<string, { socket?: boolean; taken?: boolean; recipe?: string[] }>;
  /** Measured at full Rage, which the build's file doesn't say. */
  rage?: boolean;
}

export interface Candidate {
  name: string;
  kind: PlayerKind;
  /** "Belt", "Support gem", "Lineage gem", "Anoint". */
  label: string;
  /** Share of the players ahead that use it. */
  ahead: number;
  /** Share of everyone on the build, when that page was read. */
  everyone?: number;
  /** What to ask Path of Building; none when there's no single thing to try. */
  ask?: { kind: 'unique' | 'support' | 'anoint'; name: string; everywhere?: boolean };
  /** Why there's nothing to ask. */
  untried?: string;
  /** What the gem does, in the game's words. */
  about?: string;
  /** An anointment that opens a jewel socket. */
  socket?: boolean;
}

/** Something popular the build has. */
export interface Owned {
  name: string;
  kind: PlayerKind;
  ahead: number;
}

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5 };

/** "Execute III" -> ["Execute", 3]: a gem that comes in tiers. */
function tierOf(name: string): [string, number] {
  const m = /^(.*) (I{1,3}|IV|V)$/.exec(name);
  return m ? [m[1]!, ROMAN[m[2]!]!] : [name, 0];
}

/** The build has this support, or a higher tier of it. */
function hasGem(have: Iterable<string>, name: string): boolean {
  const [base, tier] = tierOf(name);
  for (const h of have) {
    if (h === name) return true;
    const [b, t] = tierOf(h);
    if (tier && b === base && t >= tier) return true;
  }
  return false;
}

/** The lists' names, for playersPlan to say what each one is. */
export function namesToPlan(page: PlayersPage, skill: string): { uniques: string[]; supports: string[]; anoints: string[] } {
  const from = (dimension: string) =>
    usageList(page, dimension)
      .filter((r) => r.percent >= TRY_FROM)
      .map((r) => r.name);
  return {
    uniques: from('items').slice(0, 60),
    supports: [...new Set([...from(`linkedgems-${skill}`), ...from('allskills')])].slice(0, 120),
    anoints: from('anointed').slice(0, 20),
  };
}

/** What the players ahead use that the build doesn't, and what it has already. Most used first. */
export function planPlayers(page: PlayersPage, plan: PlayersPlan, skill: string, everyone?: PlayersPage): { candidates: Candidate[]; owned: Owned[] } {
  const candidates: Candidate[] = [];
  const owned: Owned[] = [];
  const add = (c: Omit<Candidate, 'everyone'>, dimension: string) => {
    const all = everyone && usageIn(usageList(everyone, dimension), c.name);
    // Not on the longer list: fewer than it was read down to.
    candidates.push({ ...c, ...(everyone ? { everyone: all ?? 0 } : {}) });
  };
  for (const row of usageList(page, 'items')) {
    const u = plan.uniques[row.name];
    if (!u || row.percent < TRY_FROM) continue;
    const kind: PlayerKind = u.type === 'Jewel' ? 'jewel' : 'unique';
    if (plan.worn[row.name]) owned.push({ name: row.name, kind, ahead: row.percent });
    else
      add(
        {
          name: row.name,
          kind,
          label: u.type || 'Unique',
          ahead: row.percent,
          ...(u.varies ? { untried: 'Its stats differ from one to the next, so there\u2019s no one number for it.' } : { ask: { kind: 'unique', name: row.name } }),
        },
        'items',
      );
  }
  const linked = `linkedgems-${skill}`;
  const seen = new Set<string>();
  for (const row of usageList(page, linked)) {
    const s = plan.supports[row.name];
    if (!s || row.percent < TRY_FROM) continue;
    seen.add(row.name);
    const kind: PlayerKind = s.lineage ? 'lineage' : 'support';
    if (plan.mainGems.includes(row.name)) owned.push({ name: row.name, kind, ahead: row.percent });
    else if (!hasGem(plan.mainGems, row.name))
      add({ name: row.name, kind, label: s.lineage ? 'Lineage gem' : 'Support gem', ahead: row.percent, ask: { kind: 'support', name: row.name }, ...(s.about ? { about: s.about } : {}) }, linked);
  }
  // Lineage gems on the other skills (auras, curses): the ordinary supports there are too many to say much.
  for (const row of usageList(page, 'allskills')) {
    const s = plan.supports[row.name];
    if (!s?.lineage || row.percent < TRY_FROM || seen.has(row.name)) continue;
    if (plan.gems[row.name]) owned.push({ name: row.name, kind: 'lineage', ahead: row.percent });
    else add({ name: row.name, kind: 'lineage', label: 'Lineage gem', ahead: row.percent, ask: { kind: 'support', name: row.name, everywhere: true }, ...(s.about ? { about: s.about } : {}) }, 'allskills');
  }
  for (const row of usageList(page, 'anointed')) {
    const a = plan.anoints[row.name];
    if (!a || row.percent < TRY_FROM) continue;
    if (plan.anointed.includes(row.name) || a.taken) owned.push({ name: row.name, kind: 'anoint', ahead: row.percent });
    else add({ name: row.name, kind: 'anoint', label: 'Anoint', ahead: row.percent, ask: { kind: 'anoint', name: row.name }, ...(a.socket ? { socket: true } : {}) }, 'anointed');
  }
  const most = (a: { ahead: number; name: string }, b: { ahead: number; name: string }) => b.ahead - a.ahead || a.name.localeCompare(b.name);
  return { candidates: candidates.sort(most), owned: owned.sort(most) };
}

/** "You already have 8 of the 9 uniques that 30% or more of them use": how many, of how many. */
export function standardUniques(page: PlayersPage, plan: PlayersPlan): { have: number; of: number } {
  const standard = usageList(page, 'items').filter((r) => r.percent >= STANDARD_FROM && plan.uniques[r.name]);
  return { have: standard.filter((r) => plan.worn[r.name]).length, of: standard.length };
}

// ---------------------------------------------------------------- Path of Building's answer, in words

/** players.lua's playersTry: changes in percent. */
export interface PlayersTry {
  boss: number;
  map: number;
  /** Effective life, in maps and on bosses. */
  ehp: number;
  ehpBoss: number;
  /** "Ring 2", "Gas Arrow". */
  place: string;
  slot?: string;
  /** What made way for it. */
  instead?: string;
  /** The kinds a unique was given, when it comes in kinds. */
  versions?: string[];
  /** What it gives with something met that Path of Building's settings leave out. */
  conditions: { condition: string; enemy?: boolean; label: string; boss: number; map: number }[];
  /** It reserves life: the change once that has the build on Low Life. */
  lowLife?: { boss: number; map: number };
}

export const whole = (n: number): number => {
  const r = Math.round(n);
  return r === 0 ? 0 : r;
};

/** +26%, −2%, 0%. */
export function percent(n: number): string {
  const r = whole(n);
  return `${r > 0 ? '+' : r < 0 ? '\u2212' : ''}${Math.abs(r)}%`;
}

export function andList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Path of Building's checkbox as a condition: "Is the enemy on Low Life?" -> "the enemy is on Low Life". */
export function conditionText(label: string): string {
  const plain = label
    .replace(/\^x[0-9a-f]{6}|\^\d/gi, '')
    .replace(/[?:]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const turned = (
    [
      [/^Is the enemy (.+)$/i, 'the enemy is $1'],
      [/^Has the enemy (.+)$/i, 'the enemy has $1'],
      [/^Are you (?:always )?(.+)$/i, 'you\u2019re $1'],
      [/^Have you (.+)$/i, 'you\u2019ve $1'],
      [/^Do you (?:always )?(.+)$/i, 'you $1'],
      [/^Is your (.+?) (on|at|in|full|low|active|out)\b(.*)$/i, 'your $1 is $2$3'],
    ] as [RegExp, string][]
  ).find(([re]) => re.test(plain));
  return turned ? plain.replace(turned[0], turned[1]) : `\u201c${plain}\u201d is on`;
}

const SLOT_WORDS: Record<string, string> = { 'Weapon 1': 'Main hand', 'Weapon 2': 'Off hand', 'Weapon 1 Swap': 'Main hand (set 2)', 'Weapon 2 Swap': 'Off hand (set 2)' };
export const slotWords = (slot: string): string => SLOT_WORDS[slot] ?? slot;

const bothFights = (t: { boss: number; map: number }): string => (whole(t.boss) === whole(t.map) ? percent(t.boss) : `${percent(t.boss)} on bosses and ${percent(t.map)} in maps`);

/** The line under a thing's name: where it went, and what the numbers leave out. */
export function tryNote(c: Candidate, t: PlayersTry): string {
  const out: string[] = [];
  const support = c.kind === 'support' || c.kind === 'lineage';
  if (t.instead) out.push(support && c.ask?.everywhere ? `On ${t.place}, in place of ${t.instead}.` : `In place of ${t.instead}.`);
  else if (support) out.push(`Added to ${t.place}, which has room for it.`);
  else if (c.kind !== 'anoint') out.push(c.kind === 'jewel' ? 'In an empty jewel socket.' : `In an empty slot (${slotWords(t.place)}).`);
  if (c.socket) out.push('The jewel socket it adds is left empty here.');
  if (t.versions?.length) out.push(`With ${andList(t.versions)}, its best for you.`);
  const [first, second] = t.conditions;
  if (first) {
    const same = second && whole(second.boss) === whole(first.boss) && whole(second.map) === whole(first.map);
    const when = same ? `${conditionText(first.label)} or ${conditionText(second.label)}` : conditionText(first.label);
    out.push(`${bothFights(first)} while ${when}.`);
  }
  if (t.lowLife) out.push(`It reserves life, and on Low Life you\u2019d do ${bothFights(t.lowLife)}.`);
  if (t.ehp <= -5) out.push(`Costs ${Math.abs(whole(t.ehp))}% effective life.`);
  else if (t.ehp >= 5) out.push(`Also ${percent(t.ehp)} effective life.`);
  if (!first && !t.lowLife && whole(t.boss) === 0 && whole(t.map) === 0 && Math.abs(t.ehp) < 5) {
    out.push(c.about ? c.about.replace(/\s+/g, ' ').trim() : 'Path of Building sees no damage from it.');
  }
  return out.join(' ');
}

export type VerdictTone = 'good' | 'plain' | 'bad';

/** The last column: what to make of it. `price` is in divine orbs. */
export function verdict(c: Candidate, t: PlayersTry | undefined, price?: number): { text: string; tone: VerdictTone } {
  if (!t) return { text: 'Not scored', tone: 'plain' };
  const boss = whole(t.boss);
  const map = whole(t.map);
  const best = Math.max(boss, map);
  const cond = t.conditions[0];
  if (best <= 0) {
    if (cond && Math.max(cond.boss, cond.map) >= 3) return { text: cond.condition === 'LowLife' ? 'Only for Low Life' : 'Only while that\u2019s true', tone: 'plain' };
    if (t.lowLife && Math.max(t.lowLife.boss, t.lowLife.map) >= 3) return { text: 'For Low Life', tone: 'plain' };
    if (c.kind === 'anoint' && t.instead) return { text: `Keep ${t.instead}`, tone: 'bad' };
    if (boss === 0 && map === 0) return t.ehp >= 5 ? { text: 'For defence', tone: 'plain' } : { text: 'No damage', tone: 'plain' };
    return { text: 'Skip', tone: 'bad' };
  }
  if (boss >= 3 && map <= 0) return { text: 'Swap in for bosses', tone: 'good' };
  if (map >= 3 && boss <= 0) return { text: 'Swap in for maps', tone: 'good' };
  if (best < 3) return { text: Math.min(boss, map) < 0 ? 'Skip' : 'Small gain', tone: Math.min(boss, map) < 0 ? 'bad' : 'plain' };
  if (price === undefined) return { text: 'Worth trying', tone: 'good' };
  // Divines for each 1% of damage, over the two fights.
  const each = price / ((Math.max(0, t.boss) + Math.max(0, t.map)) / 2);
  if (each <= 1) return { text: 'Good buy', tone: 'good' };
  if (each <= 6) return { text: 'Worth saving for', tone: 'good' };
  if (each <= 25) return { text: 'Later', tone: 'plain' };
  return { text: 'Poor value for damage', tone: 'plain' };
}

/** 253.4 div -> "253 div", 0.4 -> "8 chaos" with a rate, else "0.4 div". */
export function priceText(div: number, chaosPerDiv?: number): string {
  if (div >= 10) return `${Math.round(div).toLocaleString('en-GB')} div`;
  if (div >= 1) return `${div.toFixed(1).replace(/\.0$/, '')} div`;
  if (chaosPerDiv) {
    const chaos = div * chaosPerDiv;
    return chaos >= 1 ? `${Math.round(chaos)} chaos` : 'Under 1 chaos';
  }
  return div >= 0.1 ? `${div.toFixed(1)} div` : 'Under 0.1 div';
}

/** What an anointment's three emotions cost together; undefined when one has no price. */
export function anointPrice(recipe: string[], items: { name: string; value: number }[]): number | undefined {
  let sum = 0;
  for (const word of recipe) {
    const e = items.find((i) => !i.name.startsWith('Ancient ') && i.name.endsWith(`Liquid ${word}`));
    if (!e) return undefined;
    sum += e.value;
  }
  return recipe.length ? sum : undefined;
}

// ---------------------------------------------------------------- best stats for each slot

/** One modifier in players.lua's playersSlot; gains in percent over the bare base. */
export interface SlotLine {
  key: string;
  type: 'Prefix' | 'Suffix';
  group?: string;
  /** The modifier's lines with their ranges. */
  lines: string[];
  /** The same with middle rolls, as Path of Building took them. */
  text: string;
  gain: number;
  /** "Desecrated", or the rune that lets the item roll it. */
  from?: string;
  /** Among the best together. */
  picked?: boolean;
}

export interface SlotScene {
  /** What the worn item gives over its bare base. */
  yours: number;
  /** What the best stats together give. */
  best: number;
  /** The best against yours. */
  room: number;
  /** Effective life the worn item gives. */
  ehp: number;
  lines: SlotLine[];
  none?: boolean;
}

export interface SlotAnswer {
  empty?: boolean;
  unique?: string;
  name?: string;
  base?: string;
  /** The worn item's own modifiers. */
  mods?: string[];
  boss?: SlotScene;
  map?: SlotScene;
}

/** A modifier line whatever its roll: "Adds # to # Fire Damage". */
export function modShape(line: string): string {
  return line
    .replace(/\{[^}]*\}/g, '')
    .replace(/\([^)]*\)/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[+-]#/g, '#')
    .replace(/#\s*%/g, '#%')
    .toLowerCase()
    .trim();
}

/** The worn item has this modifier, at any roll. */
export function hasMod(mods: string[], line: SlotLine): boolean {
  const have = new Set(mods.map(modShape));
  return line.lines.length > 0 && line.lines.every((l) => have.has(modShape(l)));
}

const SHORT: [RegExp, string][] = [
  [/^Adds [\d.]+ to [\d.]+ (\w+) damage(?: to Attacks| with .*)?$/i, 'Flat $1 damage'],
  [/^\+([\d.]+) to Level of all (.+)$/i, '+$1 to $2'],
  [/^[\d.]+% increased (.+)$/i, '% $1'],
  [/^[\d.]+% more (.+)$/i, '% more $1'],
  [/^\+[\d.]+ to (.+)$/i, '+ $1'],
];

/** A modifier's lines at middle rolls, without what it gives companions or minions besides: that isn't what it's here for. */
export function modLines(line: SlotLine): string[] {
  const all = line.text.split('\n').map((l) => l.replace(/\{[^}]*\}/g, '').trim());
  return all.filter((l, i) => !i || !/^(Companions|Minions|Allies) /i.test(l));
}

/** "Adds 6.5 to 218 Lightning Damage" -> "Flat lightning damage"; "174.5% increased Physical Damage" -> "% physical damage". */
export function modName(line: SlotLine): string {
  const names = modLines(line).map((l) => {
    const hit = SHORT.find(([re]) => re.test(l));
    const text = hit ? l.replace(hit[0], hit[1]) : l;
    return hit ? text.toLowerCase().replace(/^(flat|%|\+)/, (m) => m.charAt(0).toUpperCase() + m.slice(1)) : text;
  });
  return names.slice(0, 2).join(', ');
}

/** What colour the bar of a modifier takes. */
export function modTone(line: SlotLine): 'fire' | 'cold' | 'lightning' | 'chaos' | 'physical' | 'other' {
  const t = line.text.toLowerCase();
  for (const kind of ['fire', 'cold', 'lightning', 'chaos', 'physical'] as const) if (t.includes(`${kind} damage`)) return kind;
  return 'other';
}

/** A slot's best stats together, without the ones that fill a place and do nothing worth a line. */
export const bestLines = (scene: SlotScene | undefined): SlotLine[] => (scene?.lines ?? []).filter((l) => l.picked && whole(l.gain) >= 1);

/** The sentence under a slot's stats (bestLines): which of the best it has, what it lacks, where the rest of the item stays free. */
export function slotFoot(mods: string[], best: SlotLine[]): string {
  if (!best.length) return 'No stat it can roll adds damage: pick it for defence.';
  const lower = (l: SlotLine) => modName(l).replace(/^Flat/, 'flat');
  const have = best.filter((l) => hasMod(mods, l));
  const lack = best.filter((l) => !hasMod(mods, l)).sort((a, b) => b.gain - a.gain);
  const had = new Set(have.map(lower));
  // A stat can roll twice: once as itself, once desecrated.
  const missing = (l: SlotLine) => (had.has(lower(l)) ? `${l.from === 'Desecrated' ? 'the desecrated' : 'more'} ${lower(l)}` : lower(l));
  const out: string[] = [];
  if (!lack.length) out.push('Yours has all of them: better rolls are what\u2019s left.');
  else if (have.length) out.push(`Yours has ${andList(have.map(lower))}. It lacks ${andList(lack.slice(0, 3).map(missing))}.`);
  else out.push(`Yours has none of these: ${andList(lack.slice(0, 3).map(lower))} would do the most.`);
  const runes = [...new Set(best.filter((l) => l.from && l.from !== 'Desecrated').map((l) => l.from!))];
  if (runes.length) {
    const needs = best.filter((l) => l.from && l.from !== 'Desecrated');
    out.push(`${andList(needs.map(modName))} ${needs.length === 1 ? 'needs' : 'need'} the ${andList(runes)} rune.`);
  }
  const types = new Set(best.map((l) => l.type));
  if (types.size === 1) {
    out.push(types.has('Prefix') ? 'The damage is all in prefixes, so the suffixes stay free for resistances and attributes.' : 'The damage is all in suffixes, so the prefixes stay free for life and defences.');
  }
  return out.join(' ');
}

/** "Your bow, rings and gloves have the most room": slots with real room, most first. */
export function roomHeadline(slots: { label: string; room: number }[]): string {
  const most = [...slots].sort((a, b) => b.room - a.room);
  const top = most[0]?.room ?? 0;
  if (top < 3) return 'Your gear is close to the best it can roll';
  const names = [...new Set(most.filter((s) => s.room >= Math.max(3, top / 3)).map((s) => s.label.toLowerCase().replace(/ \d$/, '')))];
  const count = (n: string) => slots.filter((s) => s.label.toLowerCase().replace(/ \d$/, '') === n).length;
  const words = names.slice(0, 3).map((n) => (count(n) > 1 && !n.endsWith('s') ? `${n}s` : n));
  const plural = words.length > 1 || words[0]!.endsWith('s');
  return `Your ${andList(words)} ${plural ? 'have' : 'has'} the most room`;
}
