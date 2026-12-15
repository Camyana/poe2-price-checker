import { clipboard } from 'electron';
import { uIOhook, UiohookKey } from 'uiohook-napi';
import { copyModifiers, type ModifierKey } from '../core/copy-keys';

const POLL_INTERVAL_MS = 15;
const TIMEOUT_MS = 500;

/**
 * Copies the item under the cursor by sending Ctrl+C to the game, then reads
 * the clipboard. The user's previous clipboard text is put back afterwards.
 * `advanced` sends Ctrl+Alt+C instead, which adds affix names and tiers.
 * `held` names the modifiers the user is holding for the hotkey (Ctrl for
 * Ctrl+D): those are left down, so the game still sees them afterwards.
 *
 * Returns null if the game did not put item text on the clipboard (for
 * example, the cursor was not over an item).
 */
export async function captureItemText(
  options: { advanced?: boolean; held?: ReadonlySet<ModifierKey> } = {},
): Promise<string | null> {
  const previous = await clipboard.readText();
  await clipboard.writeText('');

  // The keys go through the OS input queue, so the game window under the
  // cursor receives them. Modifiers held for the hotkey are not pressed or
  // released here: a synthetic key-up would make the game think Ctrl was let
  // go while it's still held, and the next Ctrl+click would lose its Ctrl.
  const modifiers = copyModifiers(!!options.advanced, options.held ?? new Set());
  for (const key of modifiers) uIOhook.keyToggle(UiohookKey[key], 'down');
  uIOhook.keyTap(UiohookKey.C);
  for (const key of [...modifiers].reverse()) uIOhook.keyToggle(UiohookKey[key], 'up');

  const deadline = Date.now() + TIMEOUT_MS;
  let text = '';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    text = await clipboard.readText();
    if (text) break;
  }

  await clipboard.writeText(previous);
  return text && /^Item Class:|\nRarity:/m.test(text) ? text : null;
}
