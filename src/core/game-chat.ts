/**
 * Chat commands the app types into the game for the player, such as the
 * filter designer's "Reload in game". The keys are sent from
 * src/main/game-chat.ts; this file holds what can be tested without a game.
 */

/** Makes the game read its item filter file again. */
export const RELOAD_FILTER_COMMAND = '/reloaditemfilter';

/**
 * What bringing the game to the front came to (assets/focus-game.ps1):
 * focused, no game window, Windows would not switch to it, or the helper
 * itself failed.
 */
export type FocusResult = 'focused' | 'not-running' | 'no-focus' | 'failed';

/** Reads the focus helper's output: its last line is "focused 1234", "not-running" or "no-focus 1234". */
export function parseFocusResult(stdout: string): FocusResult {
  const last = stdout.trim().split(/\r?\n/).pop()?.trim() ?? '';
  const word = last.split(/\s+/)[0];
  return word === 'focused' || word === 'not-running' || word === 'no-focus' ? word : 'failed';
}

/**
 * The filter the game is set to use (its item_filter setting), when that is
 * not `fileName`: /reloaditemfilter reloads the game's own choice, so edits
 * to another file stay out of sight until the player picks it. Undefined
 * when they match or the setting is unknown.
 */
export function otherGameFilter(setting: string | undefined, fileName: string): string | undefined {
  if (!setting) return undefined;
  const key = (name: string) => name.trim().replace(/\.filter$/i, '').toLowerCase();
  return key(setting) === key(fileName) ? undefined : setting;
}
