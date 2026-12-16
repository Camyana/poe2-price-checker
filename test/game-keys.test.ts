import { describe, expect, it } from 'vitest';
import { altPinsPopups, enterOpensChat, selectedItemFilter } from '../src/core/game-keys';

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

// The game's own file, trimmed (Dec 16 2026): CRLF lines, both movement modes.
const settings = (chat: string, wasdChat = chat, filter = "NeverSink's filter 2 - 2-SEMI-STRICT.filter") =>
  [
    '[UI]',
    'apply_item_filter_to_ritual=false',
    `item_filter=${filter}`,
    `item_filter_loaded_successfully=${filter}`,
    '[ACTION_KEYS]',
    `chat=${chat}`,
    'pin_popups=18',
    '[WASD_ACTION_KEYS]',
    `chat=${wasdChat}`,
    'pin_popups=221',
    '',
  ].join('\r\n');

describe('enterOpensChat', () => {
  it('is true with the default binding (Enter)', () => {
    expect(enterOpensChat(settings('13'))).toBe(true);
  });

  it('is false once chat moves off a plain Enter', () => {
    expect(enterOpensChat(settings('84'))).toBe(false);
    expect(enterOpensChat(settings('13 2'))).toBe(false);
    expect(enterOpensChat(settings('0'))).toBe(false);
  });

  it('is true if either movement mode still has chat on Enter', () => {
    expect(enterOpensChat(settings('84', '13'))).toBe(true);
  });

  it("assumes the game's default without the file or the binding", () => {
    expect(enterOpensChat(undefined)).toBe(true);
    expect(enterOpensChat('[ACTION_KEYS]\r\npin_popups=18\r\n')).toBe(true);
  });

  it('does not read other bindings ending in chat', () => {
    expect(enterOpensChat('[ACTION_KEYS]\r\nparty_chat=84\r\nchat=13\r\n')).toBe(true);
    expect(enterOpensChat('[ACTION_KEYS]\r\nchat=84\r\nguild_chat=13\r\n')).toBe(false);
  });
});

describe('selectedItemFilter', () => {
  it('reads the picked filter, not the last one that loaded', () => {
    expect(selectedItemFilter(settings('13'))).toBe("NeverSink's filter 2 - 2-SEMI-STRICT.filter");
    expect(selectedItemFilter(settings('13', '13', 'My filter.filter').replace(/^item_filter_loaded_successfully=.*$/m, 'item_filter_loaded_successfully=Old.filter'))).toBe(
      'My filter.filter',
    );
  });

  it('is undefined with no filter picked or no file', () => {
    expect(selectedItemFilter(settings('13', '13', ''))).toBeUndefined();
    expect(selectedItemFilter('[UI]\r\napply_item_filter_to_ritual=false\r\n')).toBeUndefined();
    expect(selectedItemFilter(undefined)).toBeUndefined();
  });
});
