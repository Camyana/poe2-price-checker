import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isGameWindow, overlaysAllowed, parseForegroundLine, windowOverGame } from '../src/core/game-focus';
import { HIDE_DELAY_MS, OverlayGate, type GatedWindow } from '../src/main/overlay-gate';

const OWN_PID = 4242;

describe('foreground matching', () => {
  it('parses helper lines, titles with tabs included', () => {
    expect(parseForegroundLine('89124\tPathOfExileSteam\tPath of Exile 2\r')).toEqual({
      pid: 89124,
      name: 'PathOfExileSteam',
      title: 'Path of Exile 2',
    });
    expect(parseForegroundLine('12\tchrome\ta\tb')).toEqual({ pid: 12, name: 'chrome', title: 'a\tb' });
    expect(parseForegroundLine('0\t\t')).toEqual({ pid: 0, name: '', title: '' });
    expect(parseForegroundLine('')).toBeNull();
    expect(parseForegroundLine('WARNING: something')).toBeNull();
  });

  it('knows the game by its exe or its title', () => {
    for (const name of ['PathOfExile', 'PathOfExileSteam', 'PathOfExile_x64', 'PathOfExile_x64EGS', 'PathOfExile_KG']) {
      expect(isGameWindow({ pid: 1, name, title: '' })).toBe(true);
    }
    expect(isGameWindow({ pid: 1, name: 'poe2-renamed', title: 'Path of Exile 2' })).toBe(true);
    expect(isGameWindow({ pid: 1, name: 'chrome', title: 'Path of Exile 2 trade - Google Chrome' })).toBe(false);
    expect(isGameWindow({ pid: 1, name: 'Discord', title: 'Discord' })).toBe(false);
  });

  it('allows overlays over the game and the app, not over other apps', () => {
    expect(overlaysAllowed({ pid: 9, name: 'PathOfExileSteam', title: 'Path of Exile 2' }, OWN_PID)).toBe(true);
    expect(overlaysAllowed({ pid: OWN_PID, name: 'electron', title: 'Loot filter designer' }, OWN_PID)).toBe(true);
    expect(overlaysAllowed({ pid: 7, name: 'chrome', title: 'Google' }, OWN_PID)).toBe(false);
    expect(overlaysAllowed({ pid: 3, name: 'explorer', title: '' }, OWN_PID)).toBe(false);
    // Nothing focused (mid alt-tab): no opinion.
    expect(overlaysAllowed({ pid: 0, name: '', title: '' }, OWN_PID)).toBeUndefined();
  });
});

class FakeWindow implements GatedWindow {
  shown = false;
  destroyed = false;
  isDestroyed = () => this.destroyed;
  isVisible = () => this.shown;
  hide = () => void (this.shown = false);
  showInactive = () => void (this.shown = true);
}

describe('OverlayGate', () => {
  let gate: OverlayGate;
  beforeEach(() => {
    vi.useFakeTimers();
    gate = new OverlayGate();
  });
  afterEach(() => vi.useRealTimers());

  const leaveGame = () => {
    gate.update(false);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
  };

  it('hides open overlays when another app is in front and brings them back with the game', () => {
    const price = new FakeWindow();
    const guide = new FakeWindow();
    const closed = new FakeWindow();
    gate.track(closed);
    gate.show(price);
    gate.show(guide);
    const changes: boolean[] = [];
    gate.onChange((active) => changes.push(active));

    leaveGame();
    expect([price.shown, guide.shown]).toEqual([false, false]);
    expect(gate.isOpen(price)).toBe(true);
    expect(gate.isActive).toBe(false);

    gate.update(true);
    expect([price.shown, guide.shown, closed.shown]).toEqual([true, true, false]);
    expect(changes).toEqual([false, true]);
  });

  it('ignores a blip shorter than the hide delay', () => {
    const win = new FakeWindow();
    gate.show(win);
    gate.update(false);
    vi.advanceTimersByTime(HIDE_DELAY_MS - 50);
    gate.update(true);
    vi.advanceTimersByTime(HIDE_DELAY_MS);
    expect(win.shown).toBe(true);
    expect(gate.isActive).toBe(true);
  });

  it('holds an overlay asked for while another app is in front until the game is back', () => {
    leaveGame();
    const win = new FakeWindow();
    gate.show(win);
    expect(win.shown).toBe(false);
    expect(gate.isOpen(win)).toBe(true);
    gate.update(true);
    expect(win.shown).toBe(true);
  });

  it('closing a waiting overlay keeps it closed when the game comes back', () => {
    const win = new FakeWindow();
    gate.show(win);
    leaveGame();
    expect(gate.hide(win)).toBe(true);
    expect(gate.isOpen(win)).toBe(false);
    expect(gate.hide(win)).toBe(false);
    gate.update(true);
    expect(win.shown).toBe(false);
  });

  it('when switched off, shows everything and stays on top whatever is focused', () => {
    const win = new FakeWindow();
    gate.show(win);
    leaveGame();
    gate.setEnabled(false);
    expect(win.shown).toBe(true);
    leaveGame();
    expect(win.shown).toBe(true);
    // Switched back on, it follows the last foreground it was told about.
    gate.setEnabled(true);
    expect(win.shown).toBe(false);
  });

  it('skips windows destroyed while waiting', () => {
    const win = new FakeWindow();
    gate.show(win);
    leaveGame();
    win.destroyed = true;
    gate.update(true);
    expect(win.shown).toBe(false);
  });
});

describe('windowOverGame (text in the app\'s own windows is left out of a screen check)', () => {
  it('always counts the always-on-top overlays', () => {
    expect(windowOverGame({ alwaysOnTop: true, focused: false }, true)).toBe(true);
    expect(windowOverGame({ alwaysOnTop: true, focused: false }, undefined)).toBe(true);
  });

  it('never counts another window while the game is in front, even one Electron calls focused', () => {
    // The dashboard opened at start-up behind the game still reported focused,
    // and a one-row list under it went missing.
    expect(windowOverGame({ alwaysOnTop: false, focused: true }, true)).toBe(false);
  });

  it('counts a focused window when the app is in front, or when the foreground isn\'t followed', () => {
    expect(windowOverGame({ alwaysOnTop: false, focused: true }, false)).toBe(true);
    expect(windowOverGame({ alwaysOnTop: false, focused: true }, undefined)).toBe(true);
    expect(windowOverGame({ alwaysOnTop: false, focused: false }, false)).toBe(false);
  });
});
