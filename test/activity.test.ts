import { describe, expect, it } from 'vitest';
import { UserActivity } from '../src/core/trade/activity';

describe('UserActivity', () => {
  it('is idle forever before any check', () => {
    const activity = new UserActivity(() => 1_000);
    expect(activity.busy).toBe(false);
    expect(activity.idleMs()).toBe(Infinity);
    expect(activity.holdMs(30_000)).toBe(0);
  });

  it('holds background work while a check runs and for the quiet time after it', () => {
    let now = 0;
    const activity = new UserActivity(() => now);
    const done = activity.begin();
    expect(activity.busy).toBe(true);
    expect(activity.idleMs()).toBe(0);
    // A short poll while it runs, never a long sleep that outlasts the check.
    expect(activity.holdMs(30_000)).toBe(1_000);
    expect(activity.holdMs(0)).toBe(250);

    now = 5_000;
    done();
    done(); // ending twice changes nothing
    expect(activity.busy).toBe(false);
    now = 15_000;
    expect(activity.idleMs()).toBe(10_000);
    expect(activity.holdMs(30_000)).toBe(20_000);
    expect(activity.holdMs(0)).toBe(0);
    now = 40_000;
    expect(activity.holdMs(30_000)).toBe(0);
  });

  it('stays busy until overlapping checks have all ended', () => {
    const activity = new UserActivity(() => 0);
    const first = activity.begin();
    const second = activity.begin();
    first();
    expect(activity.busy).toBe(true);
    second();
    expect(activity.busy).toBe(false);
  });
});
