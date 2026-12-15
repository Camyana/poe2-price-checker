/**
 * Reads the game's Client.txt log, one line at a time. Only the lines the
 * guide needs are understood; everything else returns null.
 *
 * Example lines (the prefix before the message varies between builds):
 *   2026/12/09 20:12:33 123 abc [DEBUG Client 42] Generating level 12 area "G1_4" with seed 1
 *   2026/12/09 20:12:34 123 abc [INFO Client 42] [SCENE] Set Source [The Grelwood]
 *   2026/12/09 20:12:34 123 abc [INFO Client 42] : You have entered The Grelwood.
 *   2026/12/09 20:15:01 123 abc [INFO Client 42] : Exile (Warrior) is now level 12
 */
export type LogEvent =
  | { type: 'area'; areaId: string; areaLevel: number }
  | { type: 'zone'; name: string }
  | { type: 'level'; character: string; characterClass: string; level: number };

const AREA = /Generating level (\d+) area "([^"]+)"/;
const SCENE = /\[SCENE\] Set Source \[([^\]]+)\]/;
const ENTERED = /\] : You have entered (.+?)\.?\s*$/;
const LEVEL = /\] : (.+?) \(([^)]+)\) is now level (\d+)\s*$/;

/** Scene names that are not real zones (loading screens and so on). */
const IGNORED_SCENES = new Set(['(null)', '(unknown)', '']);
/** Opening the world map logs its page as a scene: "Act 1", "Interlude", "Atlas". */
const WORLD_MAP_SCENE = /^(?:act \d+|interludes?|epilogue|atlas)$/i;

export function parseLogLine(line: string): LogEvent | null {
  let m = AREA.exec(line);
  if (m) return { type: 'area', areaId: m[2]!, areaLevel: Number(m[1]) };
  m = SCENE.exec(line);
  if (m) {
    const name = m[1]!.trim();
    return IGNORED_SCENES.has(name) || WORLD_MAP_SCENE.test(name) ? null : { type: 'zone', name };
  }
  m = ENTERED.exec(line);
  if (m) return { type: 'zone', name: m[1]!.trim() };
  m = LEVEL.exec(line);
  if (m) return { type: 'level', character: m[1]!, characterClass: m[2]!, level: Number(m[3]) };
  return null;
}

/** Zone names compare case-insensitively and with or without a leading "The". */
export function zoneKey(name: string): string {
  return name.trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ');
}

/** Hideouts and other places the guide should never react to. */
export function isIgnorableZone(name: string): boolean {
  return /hideout/i.test(name);
}
