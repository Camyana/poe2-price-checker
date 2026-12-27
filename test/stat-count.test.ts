import { describe, expect, it } from 'vitest';
import { clampStatCount, defaultStatCount, selectionKey } from '../src/core/pricing/stat-count';
import type { StatFilterDraft, StatGroupDraft } from '../src/core/pricing/types';

const stats = (on: number, off = 0): StatFilterDraft[] => [
  ...Array.from({ length: on }, (_, i) => ({ id: `on${i}`, label: '', source: 'explicit', enabled: true })),
  ...Array.from({ length: off }, (_, i) => ({ id: `off${i}`, label: '', source: 'explicit', enabled: false })),
];

describe('match count', () => {
  it('allows one missing filter from 4 on, and none below, when the setting says so', () => {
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

  it('sees every change to which filters are on, and nothing else', () => {
    const draft = stats(3, 1);
    const before = selectionKey(draft);
    draft[0]!.min = 12;
    expect(selectionKey(draft)).toBe(before);
    draft[3]!.enabled = true;
    expect(selectionKey(draft)).not.toBe(before);
    // One off for another on: still 3, but not the same 3.
    draft[0]!.enabled = false;
    expect(selectionKey(draft)).not.toBe(before);
    // A damage group asking for one roll more.
    const group = { id: 'g', label: '', enabled: true, count: 1, filters: [{ id: 'a' }, { id: 'b' }] } as unknown as StatGroupDraft;
    expect(selectionKey(draft, [group])).not.toBe(selectionKey(draft, [{ ...group, count: 2 }]));
  });
});
