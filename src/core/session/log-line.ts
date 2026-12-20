/**
 * Reads the game's Client.txt for the dashboard's session stats: when the
 * game started and closed, the zones you went through, level-ups, deaths
 * and AFK. Everything else in the log is just a sign the game was running.
 *
 * Line shapes (Dec 18 2026, PoE2 1.0; the prefix is date, time, a tick
 * count, a hex id, then [LEVEL Client <process id>]):
 *   2026/12/18 14:02:11 ***** LOG FILE OPENING *****
 *   2026/12/18 14:05:40 123 abc [DEBUG Client 4242] Generating level 79 area "MapSavannah" with seed 2831
 *   2026/12/18 14:05:41 123 abc [INFO Client 4242] [SCENE] Set Source [Savannah]
 *   2026/12/18 14:20:02 123 abc [INFO Client 4242] : Trapwright (Infiltrator) is now level 87
 *   2026/12/18 14:31:09 123 abc [INFO Client 4242] : Trapwright has been slain.
 *   2026/12/18 14:40:00 123 abc [INFO Client 4242] : AFK mode is now ON. Autoreply "This player is AFK."
 *
 * System messages start with ": ". Chat lines start with the sender (or a
 * channel sign), so a player typing "X is now level 90" in trade chat never
 * looks like a level-up. Only English game text is supported.
 */

export type SessionEvent =
  /** The game started (it writes this line on every launch). */
  | { type: 'open' }
  /** The game is quitting. */
  | { type: 'close' }
  /** A zone loaded. Hideouts and towns log seed 1. */
  | { type: 'area'; areaId: string; areaLevel: number; seed: string }
  /** The loaded zone's display name. "(unknown)" is the login and character select screen. */
  | { type: 'scene'; name: string }
  /** A level-up: yours or a party member's. */
  | { type: 'level'; character: string; characterClass: string; level: number }
  /** A death: yours or a party member's. */
  | { type: 'slain'; character: string }
  | { type: 'afk'; on: boolean }
  /** Any other line. */
  | { type: 'line' };

export interface LogEntry {
  /** Local time of the line, ms since epoch. */
  time: number;
  /** The game's process id, when the line carries one: it changes when the game restarts. */
  pid?: number;
  event: SessionEvent;
}

const PREFIX = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}) (?:\d+ [0-9a-fA-F]+ \[[A-Z]+ \S+ (\d+)\] ?)?(.*)$/;
const AREA = /^(?:: )?Generating level (\d+) area "([^"]+)" with seed (\d+)/;
const SCENE = /^\[SCENE\] Set Source \[(.*)\]\s*$/;
const LEVEL = /^: (\S+) \((.+)\) is now level (\d{1,3})\s*$/;
const SLAIN = /^: (\S+) (?:has been slain|has committed suicide)\.?\s*$/;
const AFK = /^: AFK mode is now (ON|OFF)\b/;

/** Parses one line. Null for lines without the log's date prefix (a cut first line, a blank). */
export function parseSessionLine(line: string): LogEntry | null {
  const m = PREFIX.exec(line.replace(/^\uFEFF/, '').replace(/\r$/, ''));
  if (!m) return null;
  const time = new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime();
  const pid = m[7] ? Number(m[7]) : undefined;
  const entry = (event: SessionEvent): LogEntry => (pid === undefined ? { time, event } : { time, pid, event });
  const body = m[8]!.trimEnd();
  if (body.startsWith('***** LOG FILE OPENING')) return entry({ type: 'open' });
  if (body.startsWith(': ')) {
    let s = LEVEL.exec(body);
    if (s) {
      const level = Number(s[3]);
      if (level >= 1 && level <= 100) return entry({ type: 'level', character: s[1]!, characterClass: s[2]!, level });
    }
    s = SLAIN.exec(body);
    if (s) return entry({ type: 'slain', character: s[1]! });
    s = AFK.exec(body);
    if (s) return entry({ type: 'afk', on: s[1] === 'ON' });
  }
  let s = AREA.exec(body);
  if (s) return entry({ type: 'area', areaId: s[2]!, areaLevel: Number(s[1]), seed: s[3]! });
  s = SCENE.exec(body);
  if (s) return entry({ type: 'scene', name: s[1]!.trim() });
  if (body.startsWith('Closing game')) return entry({ type: 'close' });
  return entry({ type: 'line' });
}

export type ZoneKind = 'map' | 'hideout' | 'town' | 'campaign' | 'other';

/**
 * What sort of place an area id is. Ids are the game's internal names
 * (Dec 18 2026, from a real 1.0 log): "MapSavannah" for maps,
 * "HideoutCanal", "G1_town" to "G6_town" for towns, "G4_2_1", "P2_1" or
 * "C_G2_9_2_" for campaign zones. An Expedition logbook is a map too
 * ("ExpeditionLogBook_Tropical", Dec 20 2026; its bosses' arenas inside it are
 * "ExpeditionSubArea_MedvedBoss"). Abyss, Sanctum, Incursion and league boss
 * areas are "other".
 */
export function zoneKind(areaId: string): ZoneKind {
  if (/^hideout/i.test(areaId)) return 'hideout';
  if (/town$/i.test(areaId)) return 'town';
  if (/^(map|expeditionlogbook_)/i.test(areaId)) return 'map';
  if (/^(c_)?[gp]\d+_/i.test(areaId)) return 'campaign';
  return 'other';
}
