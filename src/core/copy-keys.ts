/** Modifier keys the item copy can hold down. */
export type ModifierKey = 'Ctrl' | 'Alt' | 'Shift';

const MODIFIER_NAMES: Record<string, ModifierKey> = {
  commandorcontrol: 'Ctrl',
  cmdorctrl: 'Ctrl',
  control: 'Ctrl',
  ctrl: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
};

/**
 * The modifier keys a hotkey (an Electron accelerator) has the user holding
 * when it fires: "CommandOrControl+Alt+D" gives Ctrl and Alt, "F6" none.
 */
export function acceleratorModifiers(accelerator: string): Set<ModifierKey> {
  const held = new Set<ModifierKey>();
  for (const part of accelerator.split('+')) {
    const key = MODIFIER_NAMES[part.trim().toLowerCase()];
    if (key) held.add(key);
  }
  return held;
}

/**
 * Plain Ctrl+F. It's the find key in the app's own windows and in most other
 * apps, so a hotkey set to it needs extra care (see main/index.ts).
 */
export function isFindKey(accelerator: string): boolean {
  return isPlainCtrl(accelerator, 'f');
}

/** Plain Ctrl+T, which opens a new tab in every browser: lent out only while the game is in front. */
export function isNewTabKey(accelerator: string): boolean {
  return isPlainCtrl(accelerator, 't');
}

function isPlainCtrl(accelerator: string, letter: string): boolean {
  const [modifier = '', key, ...rest] = accelerator.split('+').map((part) => part.trim().toLowerCase());
  return rest.length === 0 && key === letter && MODIFIER_NAMES[modifier] === 'Ctrl';
}

/**
 * Which modifiers to press (and let go of again) around the C of the item
 * copy: Ctrl, plus Alt for the advanced copy. Ones the user is already
 * holding for the hotkey are left out. Sending a key-up for a key that's
 * still held makes Windows and the game treat it as released, so after a
 * Ctrl+E check the next Ctrl+click in the game would arrive without Ctrl.
 */
export function copyModifiers(advanced: boolean, held: ReadonlySet<ModifierKey>): ModifierKey[] {
  const wanted: ModifierKey[] = advanced ? ['Ctrl', 'Alt'] : ['Ctrl'];
  return wanted.filter((key) => !held.has(key));
}
