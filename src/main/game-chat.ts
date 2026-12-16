import { app, clipboard } from 'electron';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { uIOhook, UiohookKey } from 'uiohook-napi';
import { otherGameFilter, parseFocusResult, RELOAD_FILTER_COMMAND, type FocusResult } from '../core/game-chat';
import type { ReloadInGameResult } from '../shared/filter-designer-ipc';
import type { GameKeyBindings } from './game-keys';
import { log } from './logger';

/** The chat box opens on one of the game's next frames; the keys wait that long between steps. */
const KEY_GAP_MS = 60;
/** The game reads the clipboard when it handles Ctrl+V, so the command stays there this long. */
const CLIPBOARD_HOLD_MS = 500;
/** PowerShell's start-up and Add-Type take most of a second; the switch itself waits up to 1.5 s. */
const FOCUS_HELPER_TIMEOUT_MS = 8000;

function scriptPath(): string {
  // electron-builder unpacks the script (asarUnpack), since PowerShell can't read inside app.asar.
  return join(app.getAppPath(), 'assets', 'focus-game.ps1').replace('app.asar', 'app.asar.unpacked');
}

/** Brings PoE2's window to the front through a PowerShell helper (assets/focus-game.ps1). */
export function focusGame(): Promise<FocusResult> {
  if (process.platform !== 'win32') return Promise.resolve('failed');
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath()];
  return new Promise((resolve) => {
    execFile('powershell.exe', args, { windowsHide: true, timeout: FOCUS_HELPER_TIMEOUT_MS }, (err, stdout, stderr) => {
      const result = parseFocusResult(String(stdout));
      if (result === 'failed') log.warn(`Focus helper failed: ${String(stderr).trim() || err?.message || String(stdout).trim()}`);
      resolve(result);
    });
  });
}

/** How a chat command went: what focusing the game came to, or busy with the last one. */
export type ChatCommandResult = FocusResult | 'busy';

let sending = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Types a command into the game's chat and sends it: brings the game to the
 * front, then presses Enter (opens chat), Ctrl+A (selects what the box
 * already holds, such as a whisper's "@name ", so the paste replaces it
 * rather than whispering the command to someone), Ctrl+V and Enter. Letters
 * are never typed one by one: if chat failed to open, the game would read
 * them as skills and movement. The player's clipboard text comes back afterwards.
 *
 * Only call this when Enter opens chat (enterOpensChat in core/game-keys.ts).
 */
export async function sendChatCommand(command: string): Promise<ChatCommandResult> {
  if (sending) return 'busy';
  sending = true;
  try {
    const focus = await focusGame();
    if (focus !== 'focused') return focus;
    const previous = await clipboard.readText();
    await clipboard.writeText(command);
    uIOhook.keyTap(UiohookKey.Enter);
    await sleep(KEY_GAP_MS);
    uIOhook.keyTap(UiohookKey.A, [UiohookKey.Ctrl]);
    uIOhook.keyTap(UiohookKey.V, [UiohookKey.Ctrl]);
    await sleep(KEY_GAP_MS);
    uIOhook.keyTap(UiohookKey.Enter);
    await sleep(CLIPBOARD_HOLD_MS);
    // Unless the player copied something else in the meantime.
    if ((await clipboard.readText()) === command) await clipboard.writeText(previous);
    log.info(`Typed ${command} in game chat`);
    return 'focused';
  } finally {
    sending = false;
  }
}

/**
 * The filter designer's "Reload in game": types /reloaditemfilter in the
 * game's chat. When it can't (chat not on Enter, the game would not come to
 * the front), the command goes on the clipboard for the player to paste.
 * `fileName` is the filter open in the designer, to warn when the game is
 * set to use another one.
 */
export async function reloadFilterInGame(fileName: string, settings: GameKeyBindings): Promise<ReloadInGameResult> {
  const gameFilter = otherGameFilter(settings.itemFilter(), fileName);
  const copy = async () => {
    await clipboard.writeText(RELOAD_FILTER_COMMAND);
    return true;
  };
  if (!settings.enterOpensChat()) return { outcome: 'chat-key', gameFilter, copied: await copy() };
  const result = await sendChatCommand(RELOAD_FILTER_COMMAND);
  if (result === 'focused') return { outcome: 'sent', gameFilter };
  if (result === 'not-running' || result === 'busy') return { outcome: result, gameFilter };
  return { outcome: result, gameFilter, copied: await copy() };
}
