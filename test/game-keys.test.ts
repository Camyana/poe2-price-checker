import { describe, expect, it } from 'vitest';
import { altPinsPopups } from '../src/core/game-keys';

const ini = (pin: string, wasdPin = pin) =>
  `[ACTION_KEYS]\r\nhighlight=18\r\nshow_advanced_item_descriptions=18\r\npin_popups=${pin}\r\n[WASD_ACTION_KEYS]\r\nmove_up=87\r\npin_popups=${wasdPin}\r\n`;

describe('altPinsPopups', () => {
  it('is true with the default binding (Alt)', () => {
    expect(altPinsPopups(ini('18'))).toBe(true);
    expect(altPinsPopups(ini('164'))).toBe(true);
  });

  it('is false once Pin popups is moved off Alt or unbound', () => {
    expect(altPinsPopups(ini('86'))).toBe(false);
    expect(altPinsPopups(ini('0'))).toBe(false);
    expect(altPinsPopups(ini('81 2'))).toBe(false);
  });

  it('is true if either movement mode still pins on Alt', () => {
    expect(altPinsPopups(ini('0', '18'))).toBe(true);
  });

  it("assumes the game's default without the file or the binding", () => {
    expect(altPinsPopups(undefined)).toBe(true);
    expect(altPinsPopups('[ACTION_KEYS]\nhighlight=18\n')).toBe(true);
  });
});
