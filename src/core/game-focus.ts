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

/**
 * Whether one of the app's own windows sits over the game in a screenshot,
 * so text read inside it is the app's, not the game's. The always-on-top
 * overlays always do. Any other window only while it is in front, and with
 * the game known to be in front (`gameInFront` true) none is: Electron can
 * still call a window focused that Windows kept behind the game, such as the
 * dashboard opening at start-up while the player is already back in game.
 * `gameInFront` is undefined when the foreground isn't being followed.
 */
export function windowOverGame(win: { alwaysOnTop: boolean; focused: boolean }, gameInFront: boolean | undefined): boolean {
  if (win.alwaysOnTop) return true;
  return gameInFront !== true && win.focused;
}
