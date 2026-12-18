/**
 * The dashboard's session tracker: builds play sessions, zone visits,
 * level-ups, deaths and AFK spans from Client.txt (see log-line.ts), and
 * works out the numbers the dashboard shows.
 *
 * Experience: PoE2 writes no experience numbers to the log, and the
 * website's character list has no PoE2 characters (checked Dec 18 2026:
 * /character-window/get-characters ignores realm=poe2 and has no
 * experience field). What the log does give is the moment of every
 * level-up, and at that moment a character has exactly the experience the
 * level starts at (xp.ts). So experience per hour is measured between
 * level-ups, over active play time, and progress since the last level-up
 * is an estimate from that rate.
 *
 * Pure: give it lines (history first, then new ones as they come) and ask
 * for a snapshot with the time and whether the game is running.
 */
import { parseSessionLine, zoneKind, type LogEntry, type ZoneKind } from './log-line';
import { MAX_LEVEL, xpAtLevel, xpMultiplier, xpToNext } from './xp';

export interface ZoneVisit {
  areaId: string;
  areaLevel: number;
  seed: string;
  /** Display name, from the scene line that follows the area line. */
  name: string;
  kind: ZoneKind;
  start: number;
  /** Null while you are still there. */
  end: number | null;
}

export interface LevelUp {
  character: string;
  characterClass: string;
  level: number;
  time: number;
}

interface Span {
  start: number;
  end: number | null;
}

/** One run of the game, from launch to quit. */
export interface GameSession {
  pid?: number;
  start: number;
  /** Time of the session's last line: it ran at least until then. */
  last: number;
  /** The log was read from part-way through this session, so it started before `start`. */
  partial: boolean;
  /** The game logged that it was closing. */
  closed: boolean;
  afk: Span[];
  visits: ZoneVisit[];
  deaths: { character: string; time: number }[];
}

export interface MapRun {
  name: string;
  areaId: string;
  areaLevel: number;
  /** When you first entered it. */
  start: number;
  /** Time spent inside, portal trips out not counted. */
  ms: number;
  deaths: number;
  /** You are in it now. */
  current: boolean;
}

export interface SessionStats {
  /** Start of the counted time: the game's launch, or the last "New session". */
  start: number;
  /** When the game was launched. */
  gameStart: number;
  /** The log was read from part-way through this session: it started before gameStart. */
  partial: boolean;
  /** Counters were restarted by hand after the game launched. */
  reset: boolean;
  /** Now while the game runs, else the session's last line. */
  end: number;
  durationMs: number;
  /** Time in zones, minus AFK. Login and character select screens don't count. */
  activeMs: number;
  afkMs: number;
  afkNow: boolean;
  /** Time in each kind of zone. */
  zones: Record<ZoneKind, number>;
  /** Map runs, newest first. */
  maps: MapRun[];
  avgMapMs?: number;
  mapsPerHour?: number;
  deaths: number;
  /** Where you are now (only while the game runs). */
  zone?: {
    name: string;
    areaId: string;
    areaLevel: number;
    kind: ZoneKind;
    since: number;
    /** Share of experience your level gets here, by the campaign formula. Campaign zones only. */
    xpPercent?: number;
  };
}

export interface CharacterStats {
  name: string;
  characterClass: string;
  level: number;
  /** When it reached `level`. */
  reachedAt: number;
  /** Chosen automatically (no character picked on the dashboard). */
  auto: boolean;
  /** Chosen automatically without a level-up this session to go by: may be the wrong one. */
  guessed?: boolean;
  /** Level when the counted time started, when known. */
  startLevel?: number;
  levelsGained: number;
  /** Level-ups in the counted time, newest first. `tookMs` is the active play time the level took. */
  levelUps: { level: number; time: number; tookMs?: number }[];
  /** Experience per hour of active play, measured between recent level-ups. */
  xpPerHour?: number;
  /** How many levels that was measured over. */
  rateLevels?: number;
  /** Active play time a level takes at xpPerHour. */
  levelMs?: number;
  /** Active play time since the last level-up (on any character: the log can't tell). */
  sinceLevelMs?: number;
  /** sinceLevelMs is far beyond levelMs, so there is no progress estimate. */
  stale?: boolean;
  /** Estimated share of the current level done (0 to 0.99), from xpPerHour. */
  progress?: number;
  /** Estimated active play time to the next level. */
  nextLevelMs?: number;
  /** Estimated experience gained in the counted time. */
  sessionXp?: number;
}

export interface CharacterChoice {
  name: string;
  characterClass: string;
  level: number;
  /** Last level-up seen. */
  time: number;
}

export interface SessionSnapshot {
  now: number;
  /** The game is running and `session` is live. */
  running: boolean;
  session: SessionStats | null;
  character: CharacterStats | null;
  /** Characters seen levelling in the log, most recent first. */
  characters: CharacterChoice[];
  today: { playedMs: number; maps: number; levels: number };
}

export interface SnapshotOptions {
  now: number;
  /** Whether the game's process is running now. */
  running: boolean;
  /** Character to follow; empty or unknown = the one levelling most this session. */
  character?: string;
  /** "New session" time: counters start here if it falls inside the current game session. */
  resetAt?: number;
}

const HOUR = 3_600_000;
/** Opening the world map logs its page as a scene; those aren't zones. */
const WORLD_MAP_SCENE = /^(?:act \d+|interludes?|epilogue|atlas)$/i;
/** Level-ups measured for experience per hour, and how old they may be. */
const RATE_LEVELS = 3;
const RATE_MAX_AGE = 7 * 24 * HOUR;
const MAX_SESSIONS = 400;

const emptyZones = (): Record<ZoneKind, number> => ({ map: 0, hideout: 0, town: 0, campaign: 0, other: 0 });

function overlap(start: number, end: number, from: number, to: number): number {
  return Math.max(0, Math.min(end, to) - Math.max(start, from));
}

export class SessionLog {
  readonly sessions: GameSession[] = [];
  readonly levels: LevelUp[] = [];

  /** Adds one line of the log; returns what it was, or null for a line without the log's prefix. */
  addLine(line: string): LogEntry | null {
    const entry = parseSessionLine(line);
    if (entry) this.add(entry);
    return entry;
  }

  add(entry: LogEntry): void {
    const { event, time } = entry;
    let s = this.sessions[this.sessions.length - 1];
    if (event.type === 'open') {
      if (s) this.finish(s);
      this.push({ start: time, partial: false });
      return;
    }
    const restarted = s && entry.pid !== undefined && s.pid !== undefined && entry.pid !== s.pid;
    if (!s || restarted) {
      if (s) this.finish(s);
      s = this.push({ start: time, partial: true, pid: entry.pid });
    }
    if (s.closed) return; // shutdown noise after "Closing game"
    if (s.pid === undefined && entry.pid !== undefined) s.pid = entry.pid;
    s.last = Math.max(s.last, time);
    const visit = s.visits[s.visits.length - 1];
    const open = visit && visit.end === null ? visit : undefined;

    switch (event.type) {
      case 'close':
        s.closed = true;
        this.finish(s);
        break;
      case 'area':
        if (open) open.end = time;
        s.visits.push({
          areaId: event.areaId,
          areaLevel: event.areaLevel,
          seed: event.seed,
          name: '',
          kind: zoneKind(event.areaId),
          start: time,
          end: null,
        });
        break;
      case 'scene':
        if (event.name === '(unknown)') {
          // Back at the login or character select screen.
          if (open) open.end = time;
        } else if (open && !open.name && event.name && event.name !== '(null)' && !WORLD_MAP_SCENE.test(event.name)) {
          open.name = event.name;
        }
        break;
      case 'level':
        this.levels.push({ character: event.character, characterClass: event.characterClass, level: event.level, time });
        break;
      case 'slain':
        s.deaths.push({ character: event.character, time });
        break;
      case 'afk': {
        const span = s.afk[s.afk.length - 1];
        if (event.on && (!span || span.end !== null)) s.afk.push({ start: time, end: null });
        if (!event.on && span && span.end === null) span.end = time;
        break;
      }
      default:
        break;
    }
  }

  private push(init: { start: number; partial: boolean; pid?: number }): GameSession {
    const s: GameSession = { ...init, last: init.start, closed: false, afk: [], visits: [], deaths: [] };
    this.sessions.push(s);
    if (this.sessions.length > MAX_SESSIONS) this.sessions.splice(0, this.sessions.length - MAX_SESSIONS);
    return s;
  }

  /** Ends whatever was still open at the session's last line. */
  private finish(s: GameSession): void {
    const visit = s.visits[s.visits.length - 1];
    if (visit && visit.end === null) visit.end = Math.max(visit.start, s.last);
    const span = s.afk[s.afk.length - 1];
    if (span && span.end === null) span.end = Math.max(span.start, s.last);
  }

  snapshot(opts: SnapshotOptions): SessionSnapshot {
    const { now } = opts;
    const latest = this.sessions[this.sessions.length - 1];
    const running = !!latest && opts.running && !latest.closed;
    const endOf = (s: GameSession) => (s === latest && running ? Math.max(now, s.last) : s.last);
    /** Time in zones minus AFK between two moments, over every session. */
    const activeBetween = (from: number, to: number): number => {
      let ms = 0;
      for (const s of this.sessions) {
        const end = endOf(s);
        if (end <= from || s.start >= to) continue;
        let zone = 0;
        for (const v of s.visits) zone += overlap(v.start, v.end ?? end, from, to);
        let afk = 0;
        for (const a of s.afk) afk += overlap(a.start, a.end ?? end, from, to);
        ms += Math.max(0, zone - afk);
      }
      return ms;
    };

    const characters = this.characterChoices();
    const pick = this.pickCharacter(opts.character, latest);
    const tracked = pick?.name;
    const session = latest ? this.sessionStats(latest, endOf(latest), running, tracked, opts) : null;
    const character = pick
      ? this.characterStats(pick.name, !opts.character || opts.character !== pick.name, session, activeBetween, now)
      : null;
    if (character && pick?.guessed) character.guessed = true;
    if (session?.zone && character && session.zone.kind === 'campaign') {
      session.zone.xpPercent = Math.round(xpMultiplier(character.level, session.zone.areaLevel) * 100);
    }
    return { now, running, session, character, characters, today: this.today(now, endOf, tracked) };
  }

  private characterChoices(): CharacterChoice[] {
    const seen = new Map<string, CharacterChoice>();
    for (let i = this.levels.length - 1; i >= 0; i--) {
      const l = this.levels[i]!;
      if (!seen.has(l.character)) seen.set(l.character, { name: l.character, characterClass: l.characterClass, level: l.level, time: l.time });
    }
    return [...seen.values()].slice(0, 12);
  }

  /**
   * The character to follow: the one picked, else the one with the most
   * level-ups in the latest session (party members' level-ups are logged
   * too). The log never names the character you log in with, so a session
   * without a level-up is a guess (`guessed`): the recent character whose
   * level best fits the zones played (a character can be well above an
   * area's level, hardly below it), else the last to level up.
   */
  private pickCharacter(picked: string | undefined, latest: GameSession | undefined): { name: string; guessed: boolean } | undefined {
    if (picked && this.levels.some((l) => l.character === picked)) return { name: picked, guessed: false };
    if (!this.levels.length) return undefined;
    const counts = new Map<string, { n: number; last: number }>();
    for (const l of this.levels) {
      if (!latest || l.time < latest.start) continue;
      const c = counts.get(l.character) ?? { n: 0, last: 0 };
      counts.set(l.character, { n: c.n + 1, last: l.time });
    }
    let best: string | undefined;
    let bestScore = { n: 0, last: 0 };
    for (const [name, c] of counts) {
      if (c.n > bestScore.n || (c.n === bestScore.n && c.last > bestScore.last)) {
        best = name;
        bestScore = c;
      }
    }
    if (best) return { name: best, guessed: false };

    const fought = (latest?.visits ?? [])
      .filter((v) => v.kind !== 'town' && v.kind !== 'hideout' && v.areaLevel > 0)
      .map((v) => v.areaLevel)
      .sort((a, b) => a - b);
    const last = this.levels[this.levels.length - 1]!;
    if (!fought.length) return { name: last.character, guessed: true };
    const area = fought[Math.floor(fought.length / 2)]!;
    const misfit = (level: number) => (level < area ? (area - level) * 2 : (level - area) / 2);
    // Your own characters level far more often in your log than party members do.
    const since = last.time - 14 * 24 * HOUR;
    const often = new Map<string, number>();
    for (const l of this.levels) if (l.time >= since) often.set(l.character, (often.get(l.character) ?? 0) + 1);
    const most = Math.max(...often.values());
    const recent = this.characterChoices().filter((c) => c.time >= since && (often.get(c.name) ?? 0) > most / 4);
    let guess = recent[0]!;
    for (const c of recent) if (misfit(c.level) < misfit(guess.level)) guess = c;
    return { name: guess.name, guessed: true };
  }

  private sessionStats(s: GameSession, end: number, running: boolean, tracked: string | undefined, opts: SnapshotOptions): SessionStats {
    const reset = opts.resetAt !== undefined && opts.resetAt > s.start && opts.resetAt <= end;
    const from = reset ? opts.resetAt! : s.start;
    const zones = emptyZones();
    const runs = new Map<string, MapRun>();
    const open = running ? s.visits[s.visits.length - 1] : undefined;
    const mine = (d: { character: string }) => !tracked || d.character === tracked;
    for (const v of s.visits) {
      const ms = overlap(v.start, v.end ?? end, from, end);
      zones[v.kind] += ms;
      if (v.kind !== 'map' || ms <= 0) continue;
      const key = `${v.areaId}#${v.seed}`;
      const run = runs.get(key) ?? { name: v.name || v.areaId, areaId: v.areaId, areaLevel: v.areaLevel, start: v.start, ms: 0, deaths: 0, current: false };
      run.ms += ms;
      run.deaths += s.deaths.filter((d) => mine(d) && d.time >= Math.max(v.start, from) && d.time <= (v.end ?? end)).length;
      if (v === open && v.end === null) run.current = true;
      if (!run.name || run.name === run.areaId) run.name = v.name || run.name;
      runs.set(key, run);
    }
    const maps = [...runs.values()].sort((a, b) => b.start - a.start);
    const afkMs = s.afk.reduce((ms, a) => ms + overlap(a.start, a.end ?? end, from, end), 0);
    const zoneMs = Object.values(zones).reduce((a, b) => a + b, 0);
    const activeMs = Math.max(0, zoneMs - afkMs);
    const done = maps.filter((m) => !m.current);
    const stats: SessionStats = {
      start: from,
      gameStart: s.start,
      partial: s.partial,
      reset,
      end,
      durationMs: Math.max(0, end - from),
      activeMs,
      afkMs,
      afkNow: running && s.afk.length > 0 && s.afk[s.afk.length - 1]!.end === null,
      zones,
      maps,
      deaths: s.deaths.filter((d) => mine(d) && d.time >= from && d.time <= end).length,
    };
    if (done.length) stats.avgMapMs = done.reduce((a, m) => a + m.ms, 0) / done.length;
    if (maps.length && activeMs >= 10 * 60_000) stats.mapsPerHour = maps.length / (activeMs / HOUR);
    if (open && open.end === null) {
      stats.zone = { name: open.name || open.areaId, areaId: open.areaId, areaLevel: open.areaLevel, kind: open.kind, since: open.start };
    }
    return stats;
  }

  private characterStats(
    name: string,
    auto: boolean,
    session: SessionStats | null,
    activeBetween: (from: number, to: number) => number,
    now: number,
  ): CharacterStats {
    const mine = this.levels.filter((l) => l.character === name);
    const last = mine[mine.length - 1]!;
    const from = session?.start ?? now;
    const end = session?.end ?? now;
    const out: CharacterStats = {
      name,
      characterClass: last.characterClass,
      level: last.level,
      reachedAt: last.time,
      auto,
      levelsGained: 0,
      levelUps: [],
    };

    // Level when the counted time started.
    const before = [...mine].reverse().find((l) => l.time < from);
    const firstIn = mine.find((l) => l.time >= from && l.time <= end);
    if (before) out.startLevel = before.level;
    else if (firstIn) out.startLevel = firstIn.level - 1;
    if (out.startLevel !== undefined && firstIn) out.levelsGained = Math.max(0, last.level - out.startLevel);

    for (let i = mine.length - 1; i >= 0; i--) {
      const l = mine[i]!;
      if (l.time < from) break;
      if (l.time > end) continue;
      const prev = mine[i - 1];
      const tookMs = prev && prev.level === l.level - 1 ? activeBetween(prev.time, l.time) : undefined;
      out.levelUps.push(tookMs ? { level: l.level, time: l.time, tookMs } : { level: l.level, time: l.time });
    }

    // Experience per hour from the most recent whole levels.
    let xp = 0;
    let ms = 0;
    let levels = 0;
    for (let i = mine.length - 1; i >= 1 && levels < RATE_LEVELS; i--) {
      const a = mine[i - 1]!;
      const b = mine[i]!;
      if (b.time < now - RATE_MAX_AGE) break;
      if (b.level <= a.level) break; // a new character with the same name
      const took = activeBetween(a.time, b.time);
      if (took <= 0) continue;
      xp += xpAtLevel(b.level) - xpAtLevel(a.level);
      ms += took;
      levels += b.level - a.level;
    }
    if (!ms || last.level >= MAX_LEVEL) return out;
    const rate = (xp / ms) * HOUR;
    out.xpPerHour = rate;
    out.rateLevels = levels;

    const span = xpToNext(last.level);
    const sinceMs = activeBetween(last.time, end);
    out.levelMs = (span / rate) * HOUR;
    out.sinceLevelMs = sinceMs;
    // Much longer than a level takes: some of that play was likely on another
    // character (the log can't tell), so there's no honest estimate.
    if (sinceMs > out.levelMs * 1.5) {
      out.stale = true;
      return out;
    }
    const gained = Math.min((rate * sinceMs) / HOUR, span * 0.99);
    out.progress = gained / span;
    out.nextLevelMs = ((span - gained) / rate) * HOUR;

    /** Estimated total experience at a moment, from the nearest level-up and the rate. */
    const xpAt = (t: number): number | undefined => {
      const prev = [...mine].reverse().find((l) => l.time <= t);
      if (prev) return xpAtLevel(prev.level) + Math.min((rate * activeBetween(prev.time, t)) / HOUR, xpToNext(prev.level) * 0.99);
      const next = mine.find((l) => l.time > t);
      if (next) return Math.max(xpAtLevel(next.level) - (rate * activeBetween(t, next.time)) / HOUR, xpAtLevel(next.level - 1));
      return undefined;
    };
    const a = xpAt(from);
    const b = xpAt(end);
    if (a !== undefined && b !== undefined) out.sessionXp = Math.max(0, b - a);
    return out;
  }

  private today(now: number, endOf: (s: GameSession) => number, tracked: string | undefined) {
    const d = new Date(now);
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    let playedMs = 0;
    const maps = new Set<string>();
    for (const s of this.sessions) {
      const end = endOf(s);
      if (end <= dayStart) continue;
      playedMs += overlap(s.start, end, dayStart, now);
      for (const v of s.visits) if (v.kind === 'map' && v.start >= dayStart) maps.add(`${v.areaId}#${v.seed}`);
    }
    const levels = this.levels.filter((l) => l.time >= dayStart && (!tracked || l.character === tracked)).length;
    return { playedMs, maps: maps.size, levels };
  }
}
