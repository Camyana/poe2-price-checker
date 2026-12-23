import { describe, expect, it } from 'vitest';
import { acceleratorModifiers, copyModifiers, isFindKey, isNewTabKey } from '../src/core/copy-keys';

describe('isNewTabKey', () => {
  it('is plain Ctrl+T only', () => {
    expect(isNewTabKey('CommandOrControl+T')).toBe(true);
    expect(isNewTabKey('CommandOrControl+Shift+T')).toBe(false);
    expect(isNewTabKey('CommandOrControl+F')).toBe(false);
  });
});

describe('isFindKey', () => {
  it('knows plain Ctrl+F however it is spelled', () => {
    expect(isFindKey('CommandOrControl+F')).toBe(true);
    expect(isFindKey('CmdOrCtrl+f')).toBe(true);
    expect(isFindKey('ctrl + F')).toBe(true);
  });

  it('leaves other keys alone', () => {
    expect(isFindKey('CommandOrControl+Shift+F')).toBe(false);
    expect(isFindKey('Alt+F')).toBe(false);
    expect(isFindKey('F')).toBe(false);
    expect(isFindKey('CommandOrControl+F6')).toBe(false);
    expect(isFindKey('')).toBe(false);
  });
});

describe('acceleratorModifiers', () => {
  it('reads the modifiers a hotkey holds', () => {
    expect([...acceleratorModifiers('CommandOrControl+D')]).toEqual(['Ctrl']);
    expect([...acceleratorModifiers('CmdOrCtrl+Alt+D')].sort()).toEqual(['Alt', 'Ctrl']);
    expect([...acceleratorModifiers('Ctrl+Shift+Right')].sort()).toEqual(['Ctrl', 'Shift']);
    expect([...acceleratorModifiers('control + option + w')].sort()).toEqual(['Alt', 'Ctrl']);
  });

  it('finds none on a plain key', () => {
    expect(acceleratorModifiers('F6').size).toBe(0);
    expect(acceleratorModifiers('').size).toBe(0);
  });
});

describe('copyModifiers', () => {
  it('presses Ctrl (and Alt for the advanced copy) when nothing is held', () => {
    expect(copyModifiers(false, new Set())).toEqual(['Ctrl']);
    expect(copyModifiers(true, new Set())).toEqual(['Ctrl', 'Alt']);
  });

  it('leaves Ctrl alone when the hotkey holds it (Ctrl+D)', () => {
    expect(copyModifiers(true, acceleratorModifiers('CommandOrControl+D'))).toEqual(['Alt']);
    expect(copyModifiers(false, acceleratorModifiers('CommandOrControl+D'))).toEqual([]);
  });

  it('presses nothing when the hotkey holds Ctrl and Alt (Ctrl+Alt+D)', () => {
    expect(copyModifiers(true, acceleratorModifiers('CommandOrControl+Alt+D'))).toEqual([]);
  });
});
