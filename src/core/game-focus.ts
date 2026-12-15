/** The window in front, as reported by the foreground helper (assets/foreground.ps1). */
export interface ForegroundWindow {
  /** 0 when no window has focus, e.g. mid alt-tab or on the lock screen. */
  pid: number;
  /** Process name without ".exe". */
  name: string;
  title: string;
}

/**
 * PoE2's executables: PathOfExile.exe (standalone), PathOfExileSteam.exe,
 * and the x64 / Epic / Kakao variants. The title catches a renamed exe.
 */
const GAME_PROCESS = /^PathOfExile/i;
const GAME_TITLE = /^Path of Exile( 2)?$/;

export function isGameWindow(fg: ForegroundWindow): boolean {
  return GAME_PROCESS.test(fg.name) || GAME_TITLE.test(fg.title.trim());
}

/** Parses one line from the foreground helper: "<pid>\t<name>\t<title>". */
export function parseForegroundLine(line: string): ForegroundWindow | null {
  const [pid, name = '', ...title] = line.replace(/\r$/, '').split('\t');
  const id = Number(pid);
  if (!pid || !Number.isInteger(id) || id < 0) return null;
  return { pid: id, name, title: title.join('\t') };
}

/**
 * Whether overlays may stay on top with this window in front: yes for the
 * game and for this app's own windows (settings, filter designer, dialogs,
 * the tray menu), no for anything else. Undefined when nothing has focus,
 * which happens for a moment while switching windows: keep what's there.
 */
export function overlaysAllowed(fg: ForegroundWindow, ownPid: number): boolean | undefined {
  if (fg.pid === 0) return undefined;
  return fg.pid === ownPid || isGameWindow(fg);
}
