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
 * Which modifiers to press (and let go of again) around the C of the item
 * copy: Ctrl, plus Alt for the advanced copy. Ones the user is already
 * holding for the hotkey are left out. Sending a key-up for a key that's
 * still held makes Windows and the game treat it as released, so after a
 * Ctrl+D check the next Ctrl+click in the game would arrive without Ctrl.
 */
export function copyModifiers(advanced: boolean, held: ReadonlySet<ModifierKey>): ModifierKey[] {
  const wanted: ModifierKey[] = advanced ? ['Ctrl', 'Alt'] : ['Ctrl'];
  return wanted.filter((key) => !held.has(key));
}
