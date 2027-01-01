import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import { acceleratorFromPress, checkKeybind, KEYBIND_GROUPS, KEYBINDS, keybindRows, normalizeKey, sameKey, type KeyPress } from '../src/core/keybinds';

const press = (code: string, mods: Partial<Omit<KeyPress, 'code'>> = {}): KeyPress => ({
  code,
  control: false,
  alt: false,
  shift: false,
  meta: false,
  ...mods,
});

describe('keybinds page rows', () => {
  it('lists every hotkey once, the in-game keys first', () => {
    const ids = KEYBINDS.map((k) => k.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(Object.keys(DEFAULT_CONFIG.hotkeys).sort());
    expect([...new Set(KEYBINDS.map((k) => k.group))]).toEqual(KEYBIND_GROUPS.map((g) => g.id));
  });

  it('shows each key as the player reads it, whether it is the default, and keys another app took', () => {
    const hotkeys = { ...DEFAULT_CONFIG.hotkeys, priceCheck: 'CommandOrControl+D', tierCheck: '' };
    const rows = keybindRows(hotkeys, DEFAULT_CONFIG.hotkeys, { currencyExchange: true, tierCheck: true });
    const row = (id: string) => rows.find((r) => r.id === id)!;
    expect(row('priceCheck')).toMatchObject({ label: 'Ctrl+D', defaultLabel: 'Ctrl+E', isDefault: false, taken: false });
    expect(row('guideToggle')).toMatchObject({ label: 'Ctrl+Shift+G', isDefault: true });
    expect(row('currencyExchange')).toMatchObject({ label: 'F9', taken: true });
    // A key that's off can't be taken.
    expect(row('tierCheck')).toMatchObject({ label: '', accelerator: '', taken: false, isDefault: false });
  });
});

describe('reading a key press', () => {
  it('spells it the way Electron registers it', () => {
    expect(acceleratorFromPress(press('KeyE', { control: true }))).toBe('CommandOrControl+E');
    expect(acceleratorFromPress(press('KeyG', { control: true, shift: true }))).toBe('CommandOrControl+Shift+G');
    expect(acceleratorFromPress(press('F9'))).toBe('F9');
    expect(acceleratorFromPress(press('F24'))).toBe('F24');
    expect(acceleratorFromPress(press('ArrowRight', { control: true, shift: true }))).toBe('CommandOrControl+Shift+Right');
    expect(acceleratorFromPress(press('Digit3', { alt: true }))).toBe('Alt+3');
    expect(acceleratorFromPress(press('Numpad7', { control: true }))).toBe('CommandOrControl+num7');
    expect(acceleratorFromPress(press('NumpadAdd'))).toBe('numadd');
    expect(acceleratorFromPress(press('Backquote', { control: true }))).toBe('CommandOrControl+`');
    expect(acceleratorFromPress(press('KeyQ', { meta: true }))).toBe('Super+Q');
  });

  it('waits while only modifiers are held, and skips keys it cannot bind', () => {
    expect(acceleratorFromPress(press('ControlLeft', { control: true }))).toBeNull();
    expect(acceleratorFromPress(press('ShiftRight', { shift: true }))).toBeNull();
    expect(acceleratorFromPress(press('AltLeft', { alt: true }))).toBeNull();
    expect(acceleratorFromPress(press('MetaLeft', { meta: true }))).toBeNull();
    expect(acceleratorFromPress(press('IntlBackslash'))).toBeNull();
    expect(acceleratorFromPress(press('Unidentified'))).toBeNull();
  });
});

describe('checking a new key', () => {
  const hotkeys = DEFAULT_CONFIG.hotkeys;

  it('compares keys however they are spelled', () => {
    expect(normalizeKey('Shift+CommandOrControl+G')).toBe('ctrl+shift+g');
    expect(sameKey('Ctrl+Shift+G', 'CommandOrControl+Shift+G')).toBe(true);
    expect(sameKey('Control+F9', 'CmdOrCtrl+f9')).toBe(true);
    expect(sameKey('Ctrl+Plus', 'Ctrl++')).toBe(true);
    expect(sameKey('Ctrl+E', 'Alt+E')).toBe(false);
    expect(sameKey('', '')).toBe(true);
  });

  it('takes F-keys, Ctrl combinations and turning a key off', () => {
    expect(checkKeybind(hotkeys, 'priceCheck', 'F2')).toEqual({ ok: true });
    expect(checkKeybind(hotkeys, 'priceCheck', 'CommandOrControl+D')).toEqual({ ok: true });
    expect(checkKeybind(hotkeys, 'tierCheck', 'Alt+3')).toEqual({ ok: true });
    expect(checkKeybind(hotkeys, 'dashboard', '')).toEqual({ ok: true });
    // Its own key again is fine.
    expect(checkKeybind(hotkeys, 'currencyExchange', 'F9')).toEqual({ ok: true });
  });

  it('refuses a key another feature has', () => {
    expect(checkKeybind(hotkeys, 'priceCheck', 'F9')).toEqual({ ok: false, reason: 'F9 is already Currency exchange.' });
    expect(checkKeybind(hotkeys, 'dashboard', 'CommandOrControl+Shift+G')).toMatchObject({ ok: false, reason: 'Ctrl+Shift+G is already Campaign guide.' });
  });

  it('refuses typing keys on their own, which would stop working in every app', () => {
    expect(checkKeybind(hotkeys, 'priceCheck', 'E')).toMatchObject({ ok: false });
    expect(checkKeybind(hotkeys, 'priceCheck', 'Shift+E')).toMatchObject({ ok: false });
    expect(checkKeybind(hotkeys, 'priceCheck', 'Space')).toMatchObject({ ok: false });
    expect(checkKeybind(hotkeys, 'priceCheck', '5')).toMatchObject({ ok: false, reason: '5 would stop that key working everywhere. Add Ctrl or Alt.' });
  });

  it('keeps Escape for closing overlays', () => {
    expect(checkKeybind(hotkeys, 'priceCheck', 'Escape')).toMatchObject({ ok: false });
    expect(checkKeybind({ ...hotkeys, closeOverlay: '' }, 'closeOverlay', 'Escape')).toEqual({ ok: true });
  });

  it('refuses ids that are not hotkeys', () => {
    expect(checkKeybind(hotkeys, 'nope' as never, 'F2')).toMatchObject({ ok: false });
  });
});
