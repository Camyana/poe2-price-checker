import { describe, expect, it } from 'vitest';
import { clampStatCount, defaultStatCount } from '../src/core/pricing/stat-count';
import type { StatFilterDraft } from '../src/core/pricing/types';

const stats = (on: number, off = 0): StatFilterDraft[] => [
  ...Array.from({ length: on }, (_, i) => ({ id: `on${i}`, label: '', source: 'explicit', enabled: true })),
  ...Array.from({ length: off }, (_, i) => ({ id: `off${i}`, label: '', source: 'explicit', enabled: false })),
];

describe('match count', () => {
  it('allows one missing filter from 4 on, and none below', () => {
    expect(defaultStatCount(stats(6), 1)).toBe(5);
    expect(defaultStatCount(stats(3, 3), 1)).toBeUndefined();
    expect(defaultStatCount(stats(6), 0)).toBeUndefined();
  });

  it('never asks for more filters than are switched on', () => {
    // Six on with "match 5", then three switched off: 5 of 3 can never match.
    expect(clampStatCount(5, stats(3, 3))).toBeUndefined();
    expect(clampStatCount(3, stats(3))).toBeUndefined();
    expect(clampStatCount(2, stats(3))).toBe(2);
    expect(clampStatCount(undefined, stats(3))).toBeUndefined();
  });
});
