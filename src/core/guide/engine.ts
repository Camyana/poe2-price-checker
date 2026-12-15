import { isIgnorableZone, zoneKey } from './log-parser';
import type { CampaignGuide, GuideAct, GuideObjective, GuideStep } from './types';

interface FlatStep {
  act: GuideAct;
  actIndex: number;
  /** Index of the step inside its act. */
  index: number;
  step: GuideStep;
  key: string;
}

/** One line of the overlay: what to do, and the detail shown on hover. */
export interface GuideLine {
  text: string;
  /** More detail, shown when you rest the mouse on the line. Lines are split by "\n". */
  info?: string;
  /** Set for a side zone in the Optional section: the zone's name. */
  zone?: string;
}

/** What the overlay draws. Plain data so it can cross IPC. */
export interface GuideView {
  actIndex: number;
  actCount: number;
  actName: string;
  actLevels: string;
  actNote?: string;
  freeOrder: boolean;
  /** 1-based step number inside the act, and the act's step count. */
  stepNumber: number;
  stepCount: number;
  /** Position in the whole guide, 0-based, and the total. */
  position: number;
  total: number;
  step: GuideStep;
  /** The step's objectives, with any hover detail. */
  objectives: GuideLine[];
  /**
   * The Optional section: side tasks in this zone, then the side zones coming
   * up before the next main zones.
   */
  optional: GuideLine[];
  /** The next few main (not optional) zones, for a "then" line. */
  upcoming: { zone: string; town?: boolean; optional?: boolean }[];
  /** The zone the game says you are in, if known. */
  currentZone?: string;
  areaLevel?: number;
  /** True when the game zone is the step's zone (or unknown). */
  onRoute: boolean;
  character?: { name: string; className: string; level: number };
}

/** How far ahead a town visit may move the guide (e.g. "go back to town" steps). */
const TOWN_LOOKAHEAD = 3;
/** Area levels this far outside an act's level range still count as that act. */
const LEVEL_SLACK = 3;

/** How many side zones ahead the Optional section lists at most. */
const MAX_SIDE_ZONES = 4;

/** "1-15" -> [1, 15]; "58+" -> [58, Infinity]. Null when it can't be read. */
export function parseLevels(levels: string): [number, number] | null {
  const m = /^\s*(\d+)\s*(?:-\s*(\d+)|(\+))?\s*$/.exec(levels ?? '');
  if (!m) return null;
  const min = Number(m[1]);
  return [min, m[3] ? Infinity : m[2] ? Number(m[2]) : min];
}

/** Could a zone of this area level belong to this act? Unknown level or range = yes. */
export function levelFitsAct(areaLevel: number | undefined, act: GuideAct): boolean {
  if (areaLevel === undefined) return true;
  const range = parseLevels(act.levels);
  if (!range) return true;
  return areaLevel >= range[0] - LEVEL_SLACK && areaLevel <= range[1] + LEVEL_SLACK;
}

/**
 * Could a zone of this area level be this step? Uses the step's own level
 * when the guide gives one (side zones can sit outside their act's range),
 * else the act's range. Unknown level = yes.
 */
export function levelFitsStep(areaLevel: number | undefined, step: GuideStep, act: GuideAct): boolean {
  if (areaLevel === undefined) return true;
  if (typeof step.level === 'number') return Math.abs(areaLevel - step.level) <= LEVEL_SLACK;
  return levelFitsAct(areaLevel, act);
}

export function toLine(objective: GuideObjective): GuideLine {
  if (typeof objective === 'string') return { text: objective };
  return objective.info ? { text: objective.text, info: objective.info } : { text: objective.text };
}

/**
 * A side zone as one line of the Optional section: its first objective, with
 * the rest of the step (other objectives, rewards, tip, area level) as detail.
 */
function sideZoneLine(step: GuideStep): GuideLine {
  const [first, ...rest] = step.objectives.map(toLine);
  const info = [
    first?.info,
    ...rest.map((l) => (l.info ? `${l.text} ${l.info}` : l.text)),
    ...(step.side ?? []).map(toLine).map((l) => `Also: ${l.text}${l.info ? ` ${l.info}` : ''}`),
    step.rewards?.length ? `Rewards: ${step.rewards.join(', ')}.` : undefined,
    step.tip,
    typeof step.level === 'number' ? `Area level ${step.level}.` : undefined,
  ]
    .filter(Boolean)
    .join('\n');
  return { zone: step.zone, text: first?.text ?? '', ...(info ? { info } : {}) };
}

/**
 * Tracks where you are in the guide and moves it when you change zones, so
 * it shows the step for the zone you are in:
 * - Entering the current step's zone does nothing.
 * - Entering any other zone the guide knows goes to that zone's next step
 *   ahead (a zone you pass through more than once, like the Cemetery of the
 *   Eternals, has a step per visit). With none ahead it goes back to the
 *   nearest one behind: a hub you return to, a zone you went past to peek
 *   at a later one, or a new character starting over.
 * - Towns keep your place: entering one only moves the guide if that town is
 *   one of the next few steps, never backwards, so portalling to town mid-zone
 *   leaves the zone's step up.
 * - The area level from the log (when known) must fit the step's own level,
 *   or its act's range when the guide gives no level, so endgame maps and
 *   same-named places elsewhere never move it. Hideouts are ignored.
 */
export class GuideEngine {
  private readonly steps: FlatStep[];
  private pos = 0;
  private zone?: string;
  private areaLevel?: number;
  private character?: { name: string; className: string; level: number };

  constructor(readonly guide: CampaignGuide, position = 0) {
    this.steps = guide.acts.flatMap((act, actIndex) =>
      act.steps.map((step, index) => ({ act, actIndex, index, step, key: zoneKey(step.zone) })),
    );
    if (this.steps.length === 0) throw new Error('The campaign guide has no steps.');
    this.pos = this.clamp(position);
  }

  get position(): number {
    return this.pos;
  }

  get total(): number {
    return this.steps.length;
  }

  goTo(position: number): void {
    this.pos = this.clamp(position);
  }

  next(): void {
    this.goTo(this.pos + 1);
  }

  prev(): void {
    this.goTo(this.pos - 1);
  }

  /** Jumps to the first step of an act (by index). */
  goToAct(actIndex: number): void {
    const i = this.steps.findIndex((s) => s.actIndex === actIndex);
    if (i >= 0) this.goTo(i);
  }

  setAreaLevel(level: number): void {
    this.areaLevel = level;
  }

  setCharacter(name: string, className: string, level: number): void {
    this.character = { name, className, level };
  }

  /**
   * Call when the game reports a new zone. Pass the area level from the
   * log's "Generating level N area" line when you have it. Returns true if
   * the guide moved.
   */
  enterZone(name: string, areaLevel?: number): boolean {
    if (isIgnorableZone(name)) return false;
    this.zone = name;
    if (areaLevel !== undefined) this.areaLevel = areaLevel;
    const key = zoneKey(name);
    const fits = (s: FlatStep) => s.key === key && levelFitsStep(areaLevel, s.step, s.act);
    if (fits(this.steps[this.pos]!)) return false;

    const isTown = this.steps.some((s) => s.key === key && s.step.town);
    const forwardLimit = isTown ? Math.min(this.steps.length, this.pos + 1 + TOWN_LOOKAHEAD) : this.steps.length;
    for (let i = this.pos + 1; i < forwardLimit; i++) {
      if (fits(this.steps[i]!)) return this.moveTo(i);
    }
    if (isTown) return false;
    for (let i = this.pos - 1; i >= 0; i--) {
      if (fits(this.steps[i]!)) return this.moveTo(i);
    }
    return false;
  }

  /**
   * Does the guide have anything to say about this zone? True when one of
   * its steps is set there and, outside towns, the area level (when known)
   * fits that step. Hideouts, maps, endgame hubs and towns the guide never
   * visits are false.
   */
  covers(name: string, areaLevel?: number): boolean {
    if (isIgnorableZone(name)) return false;
    const key = zoneKey(name);
    return this.steps.some((s) => s.key === key && (s.step.town || levelFitsStep(areaLevel, s.step, s.act)));
  }

  view(): GuideView {
    const cur = this.steps[this.pos]!;
    const upcoming = this.steps
      .slice(this.pos + 1)
      .filter((s) => !s.step.optional)
      .slice(0, 3)
      .map((s) => ({ zone: s.step.zone, town: s.step.town, optional: s.step.optional }));
    return {
      actIndex: cur.actIndex,
      actCount: this.guide.acts.length,
      actName: cur.act.name,
      actLevels: cur.act.levels,
      actNote: cur.act.note,
      freeOrder: !!cur.act.freeOrder,
      stepNumber: cur.index + 1,
      stepCount: cur.act.steps.length,
      position: this.pos,
      total: this.steps.length,
      step: cur.step,
      objectives: cur.step.objectives.map(toLine),
      optional: [...(cur.step.side ?? []).map(toLine), ...this.sideZonesAhead()],
      upcoming,
      currentZone: this.zone,
      areaLevel: this.areaLevel,
      onRoute: !this.zone || zoneKey(this.zone) === cur.key,
      character: this.character,
    };
  }

  /**
   * Side zones coming up in this act, up to the second main zone ahead, so a
   * side zone entered from the next main zone shows before you get there.
   */
  private sideZonesAhead(): GuideLine[] {
    const cur = this.steps[this.pos]!;
    const lines: GuideLine[] = [];
    let mainZones = 0;
    for (let i = this.pos + 1; i < this.steps.length && lines.length < MAX_SIDE_ZONES; i++) {
      const s = this.steps[i]!;
      if (s.actIndex !== cur.actIndex) break;
      if (!s.step.optional) {
        if (++mainZones >= 2) break;
        continue;
      }
      lines.push(sideZoneLine(s.step));
    }
    return lines;
  }

  private moveTo(i: number): boolean {
    this.pos = i;
    return true;
  }

  private clamp(n: number): number {
    return Math.min(Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)), this.steps.length - 1);
  }
}

/** Checks a guide loaded from a user file. Returns a list of problems (empty = fine). */
export function validateGuide(value: unknown): string[] {
  const problems: string[] = [];
  const g = value as Partial<CampaignGuide> | null;
  if (!g || typeof g !== 'object') return ['The guide is not a JSON object.'];
  if (!Array.isArray(g.acts) || g.acts.length === 0) return ['The guide needs an "acts" list.'];
  g.acts.forEach((act, a) => {
    if (!act || typeof act.name !== 'string') problems.push(`Act ${a + 1} needs a "name".`);
    if (!Array.isArray(act?.steps) || act.steps.length === 0) {
      problems.push(`Act ${a + 1} needs a "steps" list.`);
      return;
    }
    act.steps.forEach((step, s) => {
      if (!step || typeof step.zone !== 'string' || !step.zone.trim()) problems.push(`Act ${a + 1}, step ${s + 1} needs a "zone".`);
      if (!Array.isArray(step?.objectives)) problems.push(`Act ${a + 1}, step ${s + 1} needs an "objectives" list.`);
      else if (!step.objectives.every(isObjective)) problems.push(`Act ${a + 1}, step ${s + 1}: each objective must be text or { "text", "info" }.`);
      if (step?.side !== undefined && !(Array.isArray(step.side) && step.side.every(isObjective))) {
        problems.push(`Act ${a + 1}, step ${s + 1}: "side" must be a list of text or { "text", "info" }.`);
      }
      if (step?.level !== undefined && !Number.isFinite(step.level)) problems.push(`Act ${a + 1}, step ${s + 1}: "level" must be a number.`);
    });
  });
  return problems;
}

function isObjective(o: unknown): boolean {
  if (typeof o === 'string') return true;
  const obj = o as { text?: unknown; info?: unknown } | null;
  return !!obj && typeof obj === 'object' && typeof obj.text === 'string' && (obj.info === undefined || typeof obj.info === 'string');
}
