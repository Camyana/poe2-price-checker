import { describe, expect, it } from 'vitest';
import { progressStep, updateMenuItem } from '../src/core/update-status';

describe('updateMenuItem', () => {
  it('offers a check when idle, up to date or after an error', () => {
    expect(updateMenuItem({ kind: 'idle' }, '0.1.0')).toEqual({ label: 'Check for updates (v0.1.0)', action: 'check' });
    expect(updateMenuItem({ kind: 'current', checkedAt: 1 }, '0.1.0').action).toBe('check');
    expect(updateMenuItem({ kind: 'error', message: 'offline' }, '0.1.0').action).toBe('check');
  });

  it('does nothing while checking or downloading', () => {
    expect(updateMenuItem({ kind: 'checking' }, '0.1.0').action).toBe('none');
    expect(updateMenuItem({ kind: 'downloading', version: '0.2.0', percent: 42.7 }, '0.1.0')).toEqual({
      label: 'Downloading v0.2.0... 42%',
      action: 'none',
    });
  });

  it('offers a restart once the update is downloaded', () => {
    expect(updateMenuItem({ kind: 'ready', version: '0.2.0' }, '0.1.0')).toEqual({
      label: 'Restart to update to v0.2.0',
      action: 'install',
    });
  });

  it('says updates are off in a dev copy', () => {
    expect(updateMenuItem({ kind: 'off' }, '0.1.0')).toEqual({
      label: 'Version 0.1.0 (dev copy, no auto-updates)',
      action: 'none',
    });
  });
});

describe('progressStep', () => {
  it('reports the first progress and then each new 10%', () => {
    expect(progressStep(null, 0.5)).toBe(true);
    expect(progressStep(0.5, 9.9)).toBe(false);
    expect(progressStep(9.9, 10)).toBe(true);
    expect(progressStep(10, 19)).toBe(false);
    expect(progressStep(95, 100)).toBe(true);
  });
});
