import { describe, expect, it } from 'vitest';
import { otherGameFilter, parseFocusResult } from '../src/core/game-chat';

describe('parseFocusResult', () => {
  it("reads the focus helper's last line", () => {
    expect(parseFocusResult('focused 125136\r\n')).toBe('focused');
    expect(parseFocusResult('not-running\r\n')).toBe('not-running');
    expect(parseFocusResult('no-focus 125136')).toBe('no-focus');
    expect(parseFocusResult('WARNING: something\r\nfocused 9\r\n')).toBe('focused');
  });

  it('is failed for anything else', () => {
    expect(parseFocusResult('')).toBe('failed');
    expect(parseFocusResult('Add-Type : Cannot add type.\r\n')).toBe('failed');
    expect(parseFocusResult('focusedish 9')).toBe('failed');
  });
});

describe('otherGameFilter', () => {
  it('is undefined when the game uses the open filter', () => {
    expect(otherGameFilter('My filter.filter', 'My filter.filter')).toBeUndefined();
    expect(otherGameFilter('my FILTER.filter', 'My filter.filter')).toBeUndefined();
    expect(otherGameFilter('My filter', 'My filter.filter')).toBeUndefined();
  });

  it("names the game's filter when it is another one", () => {
    expect(otherGameFilter("NeverSink's filter 2 - 2-SEMI-STRICT.filter", 'My filter.filter')).toBe(
      "NeverSink's filter 2 - 2-SEMI-STRICT.filter",
    );
  });

  it('is undefined when the game setting is unknown', () => {
    expect(otherGameFilter(undefined, 'My filter.filter')).toBeUndefined();
    expect(otherGameFilter('', 'My filter.filter')).toBeUndefined();
  });
});
