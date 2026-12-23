import { describe, expect, it } from 'vitest';
import { RateLimiter, parseRuleList, type Clock } from '../src/core/trade/rate-limiter';
import { headers } from './helpers';

function fakeClock(start = 1_000_000): Clock & { slept: number[] } {
  let now = start;
  const slept: number[] = [];
  return {
    slept,
    now: () => now,
    sleep: async (ms) => {
      slept.push(ms);
      now += ms;
    },
  };
}

const searchHeaders = (state: string) =>
  headers({
    'X-Rate-Limit-Policy': 'trade-search-request-limit',
    'X-Rate-Limit-Rules': 'Ip',
    'X-Rate-Limit-Ip': '5:10:60',
    'X-Rate-Limit-Ip-State': state,
  });

describe('parseRuleList', () => {
  it('parses limit triples', () => {
    expect(parseRuleList('8:10:60,15:60:120')).toEqual([
      { maxHits: 8, periodSec: 10, penaltySec: 60 },
      { maxHits: 15, periodSec: 60, penaltySec: 120 },
    ]);
    expect(parseRuleList(null)).toEqual([]);
    expect(parseRuleList('garbage')).toEqual([]);
  });
});

describe('RateLimiter', () => {
  it('does not wait before rules are known', () => {
    const limiter = new RateLimiter(fakeClock());
    expect(limiter.waitTime('search')).toBe(0);
  });

  it('waits once the window budget (minus headroom) is used', async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(clock);
    let hits = 0;
    const send = async () => {
      hits++;
      return { status: 200, headers: searchHeaders(`${hits}:10:0`) };
    };
    // Limit 5 per 10s, one hit kept as headroom: 4 go through immediately.
    for (let i = 0; i < 4; i++) await limiter.schedule('search', send);
    expect(clock.slept).toEqual([]);
    await limiter.schedule('search', send);
    expect(clock.slept.length).toBe(1);
    expect(clock.slept[0]).toBeGreaterThanOrEqual(10_000);
  });

  it('respects an active penalty from the state header', () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(clock);
    limiter.observe('search', 200, searchHeaders('6:10:30'));
    expect(limiter.waitTime('search')).toBe(30_000);
  });

  it('blocks for Retry-After on 429', () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(clock);
    limiter.observe('fetch', 429, headers({ 'Retry-After': '12' }));
    expect(limiter.waitTime('fetch')).toBe(12_000);
  });

  it('shares state between buckets on the same server policy', () => {
    const clock = fakeClock();
    const limiter = new RateLimiter(clock);
    limiter.observe('a', 429, searchHeaders('1:10:0'));
    limiter.observe('b', 200, searchHeaders('1:10:0'));
    expect(limiter.waitTime('b')).toBe(60_000);
  });

  it('runs requests in a bucket one at a time, in order', async () => {
    const limiter = new RateLimiter(fakeClock());
    const order: number[] = [];
    const make = (n: number) => async () => {
      order.push(n);
      return { status: 200, headers: headers({}) };
    };
    await Promise.all([limiter.schedule('x', make(1)), limiter.schedule('x', make(2)), limiter.schedule('x', make(3))]);
    expect(order).toEqual([1, 2, 3]);
  });
});

describe('RateLimiter with the real trade2 search rules', () => {
  // Headers as returned by /api/trade2/search on 2026-12-09.
  const realHeaders = (state: string) =>
    headers({
      'X-Rate-Limit-Policy': 'trade-search-request-limit',
      'X-Rate-Limit-Rules': 'Ip',
      'X-Rate-Limit-Ip': '5:10:60,15:60:300,30:300:1800,600:21600:3600',
      'X-Rate-Limit-Ip-State': state,
    });

  it('does not treat hits from earlier in the day as recent', () => {
    const limiter = new RateLimiter(fakeClock());
    // 1 search in the last 10s, 6 in the last minute, 7 in 5 minutes, 38 today.
    limiter.observe('search', 200, realHeaders('1:10:0,6:60:0,7:300:0,38:21600:0'));
    expect(limiter.waitTime('search')).toBe(0);
  });

  it('still waits when a short window really is full', () => {
    const limiter = new RateLimiter(fakeClock());
    limiter.observe('search', 200, realHeaders('4:10:0,6:60:0,7:300:0,38:21600:0'));
    const wait = limiter.waitTime('search');
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(10_100);
  });

  it('follows the server when its 6-hour count drops below ours', async () => {
    // 2026-12-15: the app had counted itself past its background share
    // of the 600 a day while the site said 318, and the sale tracker waited
    // for hours.
    const clock = fakeClock();
    const limiter = new RateLimiter(clock);
    limiter.observe('search', 200, realHeaders('1:10:0,1:60:0,1:300:0,380:21600:0'));
    // An hour on, after 20 more searches, older ones have aged out on the site.
    for (let i = 0; i < 20; i++) {
      await clock.sleep(180_000);
      await limiter.schedule('search', async () => ({ status: 200, headers: realHeaders('1:10:0,1:60:0,2:300:0,300:21600:0') }));
    }
    // 35% kept free: 390 of 600 for background work.
    expect(limiter.waitTime('search', 0.35)).toBe(0);
  });

  it('keeps a lighter reserve on the 6-hour window when asked', () => {
    const limiter = new RateLimiter(fakeClock());
    limiter.observe('search', 200, realHeaders('1:10:0,1:60:0,1:300:0,450:21600:0'));
    expect(limiter.waitTime('search', 0.35)).toBeGreaterThan(3_600_000);
    expect(limiter.waitTime('search', 0.35, 0.1)).toBe(0);
  });

  it('says how far apart a long run should space its requests', () => {
    const limiter = new RateLimiter(fakeClock());
    expect(limiter.pace('search', 0.4)).toBe(0);
    limiter.observe('search', 200, headers({
      'X-Rate-Limit-Policy': 'trade-search-request-limit',
      'X-Rate-Limit-Rules': 'Ip',
      'X-Rate-Limit-Ip': '5:10:60,15:60:300,30:300:1800,600:21600:3600', // Dec 23 2026
      'X-Rate-Limit-Ip-State': '1:10:0,1:60:0,1:300:0,207:21600:0',
    }));
    // 18 of the 30 searches in 5 minutes; the 6-hour window sets no pace.
    expect(limiter.pace('search', 0.4)).toBeCloseTo(300_000 / 18);
    expect(limiter.pace('search')).toBe(10_000);
  });

  it('waits out the 5-minute window when it is full', () => {
    const limiter = new RateLimiter(fakeClock());
    limiter.observe('search', 200, realHeaders('1:10:0,10:60:0,29:300:0,38:21600:0'));
    const wait = limiter.waitTime('search');
    expect(wait).toBeGreaterThan(200_000);
    expect(wait).toBeLessThanOrEqual(300_100);
  });
});
