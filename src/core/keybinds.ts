/**
 * The Keybinds page of the main window: every hotkey with its key, and the
 * rules for changing one. Pure so it can be unit tested; src/main/dashboard.ts
 * saves a change and src/main/index.ts registers the keys again.
 */
import type { AppConfig } from './config';
import { keyLabel } from './hotkey-menu';

export type HotkeyId = keyof AppConfig['hotkeys'];

/** 'game': works over the game. 'window': opens one of the app's pages. 'more': extra keys few players change. */
export type KeybindGroup = 'game' | 'window' | 'more';

export const KEYBIND_GROUPS: { id: KeybindGroup; name: string }[] = [
  { id: 'game', name: 'In game' },
  { id: 'window', name: 'This window' },
  { id: 'more', name: 'More keys' },
];

interface KeybindDef {
  id: HotkeyId;
  group: KeybindGroup;
  name: string;
  /** What it does, in a few words: under the name. */
  hint: string;
  /** Anything else worth knowing: the row's tooltip. */
  note?: string;
}

/** Every hotkey, in the order the page lists them. */
export const KEYBINDS: readonly KeybindDef[] = [
  { id: 'priceCheck', group: 'game', name: 'Price check', hint: 'What the item under your mouse sells for' },
  { id: 'screenCheck', group: 'game', name: 'Screen check', hint: 'Best pick on a reward list, map or temple' },
  { id: 'craftSim', group: 'game', name: 'Crafting simulator', hint: 'Try crafts on a copy of an item', note: 'The game also reads Ctrl+T as a skill slot.' },
  { id: 'tierCheck', group: 'game', name: 'Mod tiers', hint: 'How good each stat on an item is' },
  { id: 'guideToggle', group: 'game', name: 'Campaign guide', hint: 'Your next step, by the minimap' },
  { id: 'dashboard', group: 'window', name: 'Dashboard', hint: 'Opens this window, or hides it' },
  { id: 'filterDesigner', group: 'window', name: 'Loot filter designer', hint: 'Choose which drops you see', note: 'Plain Ctrl+F is only taken while the game or this app is in front.' },
  { id: 'moneyGuides', group: 'window', name: 'Money making guides', hint: 'Farms that pay well', note: 'While a price check shows, Ctrl+O opens its trade search instead.' },
  { id: 'currencyExchange', group: 'window', name: 'Currency exchange', hint: 'What a currency is worth' },
  { id: 'closeOverlay', group: 'more', name: 'Close an overlay', hint: 'Only while one is open' },
  { id: 'revealCheck', group: 'more', name: 'Screen check, second key', hint: 'The same as Screen check' },
  { id: 'guideNext', group: 'more', name: 'Guide: next step', hint: 'Moves the campaign guide on' },
  { id: 'guidePrev', group: 'more', name: 'Guide: previous step', hint: 'Moves the campaign guide back' },
];

const IDS = new Set<string>(KEYBINDS.map((k) => k.id));

export function isHotkeyId(value: unknown): value is HotkeyId {
  return typeof value === 'string' && IDS.has(value);
}

export interface KeybindRow {
  id: HotkeyId;
  group: KeybindGroup;
  name: string;
  hint: string;
  note?: string;
  /** The Electron accelerator, '' when the key is off. */
  accelerator: string;
  /** As the player reads it ("Ctrl+E"), '' when off. */
  label: string;
  /** The default key as the player reads it, '' when it has none. */
  defaultLabel: string;
  isDefault: boolean;
  /** Another app owns the key, so it does nothing. */
  taken: boolean;
}

export function keybindRows(
  hotkeys: AppConfig['hotkeys'],
  defaults: AppConfig['hotkeys'],
  taken: Partial<Record<HotkeyId, boolean>> = {},
): KeybindRow[] {
  return KEYBINDS.map((k) => {
    const accelerator = hotkeys[k.id] ?? '';
    return {
      ...k,
      accelerator,
      label: keyLabel(accelerator),
      defaultLabel: keyLabel(defaults[k.id] ?? ''),
      isDefault: sameKey(accelerator, defaults[k.id] ?? ''),
      taken: !!accelerator && !!taken[k.id],
    };
  });
}

// ---------------------------------------------------------------- reading a key press

/** What a key press carries (a KeyboardEvent, or Electron's before-input-event input). */
export interface KeyPress {
  /** The physical key: "KeyE", "Digit1", "F9", "ArrowLeft", "Numpad3"... */
  code: string;
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

const MODIFIER_CODES = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/;

const NAMED: Record<string, string> = {
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Escape: 'Escape',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec',
  PrintScreen: 'PrintScreen',
  ScrollLock: 'Scrolllock',
};

/** The key of a press in Electron's accelerator spelling, or null for keys it can't bind. */
function keyName(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1]!;
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1]!;
  m = /^Numpad([0-9])$/.exec(code);
  if (m) return `num${m[1]}`;
  m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code);
  if (m) return code;
  return NAMED[code] ?? null;
}

/**
 * A key press as an Electron accelerator ("CommandOrControl+Shift+G"), or
 * null while only modifiers are held or for a key that can't be bound.
 */
export function acceleratorFromPress(press: KeyPress): string | null {
  if (MODIFIER_CODES.test(press.code)) return null;
  const key = keyName(press.code);
  if (!key) return null;
  const parts: string[] = [];
  if (press.control) parts.push('CommandOrControl');
  if (press.alt) parts.push('Alt');
  if (press.shift) parts.push('Shift');
  if (press.meta) parts.push('Super');
  parts.push(key);
  return parts.join('+');
}

// ---------------------------------------------------------------- checking a new key

const MODIFIER_NAMES: Record<string, string> = {
  commandorcontrol: 'ctrl',
  cmdorctrl: 'ctrl',
  control: 'ctrl',
  ctrl: 'ctrl',
  alt: 'alt',
  option: 'alt',
  altgr: 'altgr',
  shift: 'shift',
  super: 'super',
  meta: 'super',
  command: 'super',
  cmd: 'super',
};

/** One spelling per key, so "Ctrl+Shift+G" and "Shift+CommandOrControl+G" compare equal. */
export function normalizeKey(accelerator: string): string {
  if (!accelerator) return '';
  const parts = accelerator.split('+').map((p) => p.trim().toLowerCase());
  // "Ctrl++" is Ctrl and the plus key.
  const key = parts.at(-1) === '' ? 'plus' : parts.pop()!;
  const mods = [...new Set(parts.filter(Boolean).map((p) => MODIFIER_NAMES[p] ?? p))].sort();
  return [...mods, key].join('+');
}

export function sameKey(a: string, b: string): boolean {
  return normalizeKey(a) === normalizeKey(b);
}

/** A letter, digit, space or punctuation key: typing, chat and the game's own keys use these. */
function isTypingKey(key: string): boolean {
  return /^([a-z0-9]|space|tab|enter|backspace|plus|[-=[\]\\;'`,./])$/.test(key);
}

export type KeybindCheck = { ok: true } | { ok: false; reason: string };

/**
 * Whether `accelerator` can be the key of `id`: '' turns it off; a typing
 * key needs Ctrl, Alt or the Windows key with it (a global hotkey takes the
 * key from every app); no two features share a key.
 */
export function checkKeybind(hotkeys: AppConfig['hotkeys'], id: HotkeyId, accelerator: string): KeybindCheck {
  if (!isHotkeyId(id)) return { ok: false, reason: 'Unknown hotkey.' };
  if (!accelerator) return { ok: true };
  if (accelerator.length > 64) return { ok: false, reason: 'That key is too long.' };
  const parts = normalizeKey(accelerator).split('+');
  const key = parts.at(-1)!;
  const mods = parts.slice(0, -1);
  if (isTypingKey(key) && !mods.some((m) => m === 'ctrl' || m === 'alt' || m === 'super')) {
    return { ok: false, reason: `${keyLabel(accelerator)} would stop that key working everywhere. Add Ctrl or Alt.` };
  }
  if (key === 'escape' && id !== 'closeOverlay') {
    return { ok: false, reason: 'Escape is kept for closing overlays.' };
  }
  const clash = KEYBINDS.find((k) => k.id !== id && sameKey(hotkeys[k.id] ?? '', accelerator));
  if (clash) return { ok: false, reason: `${keyLabel(accelerator)} is already ${clash.name}.` };
  return { ok: true };
}
