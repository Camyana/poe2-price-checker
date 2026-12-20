/**
 * Map runs for the Map history, followed live from Client.txt: which map
 * you are in, the time spent inside it, deaths, and when the run is over.
 *
 * A run is one map instance: its area id plus the seed the game logs when it
 * generates the area, so going back in through a portal or after a death is
 * the same run (the same rule as the dashboard's "Maps this session").
 * - The hideout and towns pause it: that time doesn't count.
 * - Other areas entered from inside it (an Abyss, a trial, a boss arena) are
 *   part of it; entered from the hideout, they end it (you moved on).
 * - A new map, a campaign zone, the game closing or IDLE time out of it ends it.
 *
 * Pure: give it log lines (src/core/session/log-line.ts parses them) and the
 * clock; src/main/map-tracker.ts keeps the history.
 */
import { parseSessionLine, zoneKind } from '../session/log-line';
import type { MapFootage } from './footage';

export interface MapDrop {
  /** Item name, as the game writes it. */
  name: string;
  count: number;
  /** When its label first showed (ms). */
  time: number;
  /** Currency Exchange price of one, in divine, when it dropped. */
  value?: number;
  /** Bought at a Ritual altar (the Favours window), not picked up: `time` is when the tribute went. */
  ritual?: true;
  /** The clip cut of it (absolute path), once asked for. */
  clip?: string;
}

/** A clip cut at a moment picked in the player (not a drop). */
export interface MapClip {
  /** The moment (ms), as a wall-clock time like a drop's. */
  time: number;
  /** The clip file (absolute path). */
  path: string;
}

export interface MapRunRecord {
  /** Unique: when it started and where. */
  id: string;
  areaId: string;
  /** Display name, from the scene line after the area line ("Savannah"). */
  name: string;
  areaLevel: number;
  seed: string;
  /** When you first went in. */
  start: number;
  /** When you last left it (or the latest moment inside, while open). */
  end: number;
  /** Time inside, portal trips out not counted. */
  ms: number;
  deaths: number;
  /** When each death was (ms); runs from before Dec 19 2026 only have the count. */
  deathTimes?: number[];
  /** When you came back in after leaving (a portal, or after a death). */
  returns?: number[];
  /** Your level-ups inside the map. */
  levelUps?: { time: number; level: number }[];
  drops: MapDrop[];
  /** Clips cut at moments picked in the player. */
  clips?: MapClip[];
  /** Starred in the player, to find again. */
  starred?: boolean;
  /** The character who last levelled up (the log names no other). */
  character?: string;
  /** Still going (only ever true for the newest run). */
  open?: boolean;
  /** Its video, when maps are recorded. */
  footage?: MapFootage;
}

/** What a line did to the runs. */
export interface RunChange {
  /** A run ended with this line (or tick). */
  finished?: MapRunRecord;
  /** A run started with it. */
  started?: MapRunRecord;
  /** The open run changed (name, time, deaths, in or out). */
  changed: boolean;
}

/** Opening the world map logs its page as a scene; those aren't zones. */
const WORLD_MAP_SCENE = /^(?:act \d+|interludes?|epilogue|atlas)$/i;
/** "<name> has joined the area." Only logged for other players. */
const PARTY = /\] : (\S+) has (?:joined|left) the area\.?\s*$/;

export class MapRunTracker {
  private run: MapRunRecord | null = null;
  /** When you went (back) into the run's map; null while out of it. */
  private insideSince: number | null = null;
  /** The last area line was the run's own map (so the scene line names it). */
  private naming = false;
  private character: string | undefined;
  /** Time of the last line read. */
  private lastTime: number | undefined;
  /** Party members: their deaths and level-ups are logged like yours. */
  private readonly party = new Set<string>();
  /** A map ended by hand (or already in the history): going back into it doesn't start it again. */
  private ended: { areaId: string; seed: string } | null = null;

  /** The open run, with its time inside counted up to `now`. */
  current(now: number): MapRunRecord | null {
    if (!this.run) return null;
    return this.insideSince === null ? { ...this.run } : { ...this.run, ms: this.run.ms + Math.max(0, now - this.insideSince), end: Math.max(this.run.end, now) };
  }

  /** In the run's map (or an area entered from it) now: when drops can be read off the screen. */
  get inside(): boolean {
    return this.run !== null && this.insideSince !== null;
  }

  addLine(line: string): RunChange {
    const entry = parseSessionLine(line);
    if (!entry) return { changed: false };
    const { event, time } = entry;
    const before = this.lastTime ?? time;
    this.lastTime = time;
    switch (event.type) {
      case 'open':
        // A new launch: the last game ended (maybe crashed) at its last line.
        return this.finishAt(before);
      case 'close':
        return this.finishAt(time);
      case 'area':
        return this.area(event.areaId, event.areaLevel, event.seed, time);
      case 'scene':
        if (event.name === '(unknown)') {
          // Back at the login or character select screen: out of the map.
          this.naming = false;
          return { changed: this.leave(time) };
        }
        if (this.run && this.naming && !this.run.name && event.name && event.name !== '(null)' && !WORLD_MAP_SCENE.test(event.name)) {
          this.run.name = event.name;
          this.naming = false;
          return { changed: true };
        }
        return { changed: false };
      case 'level':
        if (!this.party.has(event.character)) {
          this.character = event.character;
          if (this.run && !this.run.character) this.run.character = event.character;
          if (this.run && this.insideSince !== null) {
            (this.run.levelUps ??= []).push({ time, level: event.level });
            return { changed: true };
          }
        }
        return { changed: false };
      case 'slain':
        if (this.run && this.insideSince !== null && !this.party.has(event.character)) {
          this.run.deaths++;
          (this.run.deathTimes ??= []).push(time);
          return { changed: true };
        }
        return { changed: false };
      default: {
        const party = PARTY.exec(line);
        if (party) this.party.add(party[1]!);
        return { changed: false };
      }
    }
  }

  /** Ends the run when it has been left for longer than `idleMs`. */
  tick(now: number, idleMs: number): RunChange {
    if (this.run && this.insideSince === null && now - this.run.end > idleMs) return this.finishAt(this.run.end);
    return { changed: false };
  }

  /** Ends the open run now (the tracker is turned off or the app quits). */
  finish(now: number): MapRunRecord | undefined {
    return this.finishAt(now).finished;
  }

  /**
   * Ends the open run now, by hand (End map on the page, Dec 20 2026: Cam's
   * ask). Going back into that map (a portal, a death) doesn't start it again;
   * the next map starts as usual.
   */
  end(now: number): MapRunRecord | undefined {
    const run = this.run;
    if (!run) return undefined;
    this.ended = { areaId: run.areaId, seed: run.seed };
    return this.finishAt(now).finished;
  }

  /**
   * Lets go of the open run without ending it: it's already in the history
   * (it ended before the app started again, and the log read again opened it).
   * Going back into that map doesn't start it again.
   */
  discard(): void {
    if (!this.run) return;
    this.ended = { areaId: this.run.areaId, seed: this.run.seed };
    this.run = null;
    this.insideSince = null;
    this.naming = false;
  }

  /** Ends the open run at the log's last line: the game is gone without saying so (a crash). */
  finishAtLastLine(): MapRunRecord | undefined {
    return this.lastTime === undefined ? undefined : this.finishAt(this.lastTime).finished;
  }

  /** Adds drops to the open run. */
  addDrops(drops: readonly MapDrop[]): boolean {
    if (!this.run || !drops.length) return false;
    this.run.drops.push(...drops);
    return true;
  }

  /** The open run's id, if there is one. */
  get openId(): string | undefined {
    return this.run?.id;
  }

  /** Sets (or clears) the open run's video. */
  setFootage(footage: MapFootage | undefined): void {
    if (!this.run) return;
    if (footage) this.run.footage = footage;
    else delete this.run.footage;
  }

  /** Notes the clip of one of the open run's drops. */
  setClip(index: number, path: string): boolean {
    const drop = this.run?.drops[index];
    if (!drop) return false;
    drop.clip = path;
    return true;
  }

  /** Notes a clip cut of the open run at a moment picked in the player. */
  addClip(clip: MapClip): boolean {
    if (!this.run) return false;
    (this.run.clips ??= []).push(clip);
    return true;
  }

  /** Stars the open run (or takes the star off). */
  setStar(on: boolean): boolean {
    if (!this.run) return false;
    if (on) this.run.starred = true;
    else delete this.run.starred;
    return true;
  }

  /**
   * Takes back what was noted of the open run before the app stopped (its
   * drops and video), when the log read again shows it's the same run.
   */
  restore(saved: MapRunRecord): boolean {
    if (!this.run || this.run.id !== saved.id) return false;
    this.run.drops = [...saved.drops, ...this.run.drops];
    if (saved.footage) this.run.footage = saved.footage;
    if (saved.starred) this.run.starred = true;
    if (saved.clips?.length) this.run.clips = [...saved.clips, ...(this.run.clips ?? [])];
    return true;
  }

  private area(areaId: string, areaLevel: number, seed: string, time: number): RunChange {
    const kind = zoneKind(areaId);
    const run = this.run;
    if (kind === 'map') {
      if (this.ended) {
        if (this.ended.areaId === areaId && this.ended.seed === seed) {
          this.naming = false;
          return { changed: false };
        }
        this.ended = null;
      }
      if (run && run.areaId === areaId && run.seed === seed) {
        // The same map again: back through a portal, or after a death.
        this.naming = true;
        if (this.insideSince !== null) return { changed: false };
        this.insideSince = time;
        (run.returns ??= []).push(time);
        return { changed: true };
      }
      const finished = this.finishAt(time).finished;
      this.run = {
        id: `${time}-${areaId}-${seed}`,
        areaId,
        name: '',
        areaLevel,
        seed,
        start: time,
        end: time,
        ms: 0,
        deaths: 0,
        drops: [],
        open: true,
        ...(this.character ? { character: this.character } : {}),
      };
      this.insideSince = time;
      this.naming = true;
      return { ...(finished ? { finished } : {}), started: { ...this.run }, changed: true };
    }
    this.naming = false;
    if (!run) return { changed: false };
    if (kind === 'hideout' || kind === 'town') return { changed: this.leave(time) };
    // Somewhere else: part of the run when entered from inside it, else the run is over.
    if (kind === 'other' && this.insideSince !== null) return { changed: false };
    return this.finishAt(time);
  }

  /** Stops the clock: you left the map. True when it was running. */
  private leave(time: number): boolean {
    if (!this.run || this.insideSince === null) return false;
    this.run.ms += Math.max(0, time - this.insideSince);
    this.run.end = Math.max(this.run.end, time);
    this.insideSince = null;
    return true;
  }

  private finishAt(time: number): RunChange {
    if (!this.run) return { changed: false };
    this.leave(time);
    const finished: MapRunRecord = { ...this.run, name: this.run.name || this.run.areaId };
    delete finished.open;
    this.run = null;
    this.insideSince = null;
    this.naming = false;
    return { finished, changed: true };
  }
}
