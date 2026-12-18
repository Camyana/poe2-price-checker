import { describe, expect, it } from 'vitest';
import { describeCheckError } from '../src/core/trade/check-error';
import { RateLimitWaitError } from '../src/core/trade/rate-limiter';
import { TradeApi, TradeApiError } from '../src/core/trade/trade-api';
import type { SearchQuery } from '../src/core/trade/types';

const query: SearchQuery = { query: { status: { option: 'securable' }, type: 'Soldier Cuirass' }, sort: { price: 'asc' } };

/** A TradeApi whose every request gets this answer (or throws this error). */
function answering(answer: Response | Error | (() => Promise<Response>)) {
  const fetchImpl: typeof fetch = async () => {
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return answer();
    return answer.clone();
  };
  return new TradeApi({ userAgent: 'test', fetchImpl, timeoutMs: 50 });
}

/** What the overlay would say about a search (or fetch) that fails this way. */
async function described(answer: Response | Error | (() => Promise<Response>), request: 'search' | 'fetch' = 'search') {
  const api = answering(answer);
  const err = await (request === 'search' ? api.search('Fate of the Vaal', query) : api.fetch('abc', ['h1'])).then(
    () => {
      throw new Error('expected the request to fail');
    },
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(TradeApiError);
  return describeCheckError(err);
}

const gggError = (status: number, code: number, message: string) => Response.json({ error: { code, message } }, { status });

describe('describeCheckError: the trade site (GGG) failing says try again', () => {
  it('a 502 while fetching listings, as Cam saw it', async () => {
    const e = await described(new Response('<html>Bad gateway</html>', { status: 502 }), 'fetch');
    expect(e).toMatchObject({ side: 'site', retry: true, title: 'The trade site is having trouble' });
    expect(e.message).toMatch(/502 Bad Gateway\) while loading the listings/);
    expect(e.message).toMatch(/GGG’s side/);
    expect(e.message).toMatch(/Try again/);
    expect(e.detail).toBe('Trade site listings fetch · HTTP 502');
    // No long request path in what the player reads.
    expect(e.message + e.title).not.toMatch(/api\/trade2/);
  });

  it('500s, 504s, Cloudflare 52x and GGG internal errors', async () => {
    for (const status of [500, 504, 520, 522, 524]) {
      expect(await described(new Response('', { status }))).toMatchObject({ side: 'site', retry: true });
    }
    const internal = await described(gggError(500, 4, 'Internal error'));
    expect(internal.detail).toBe('Trade site search · HTTP 500 · code 4 (Internal error) · Internal error');
  });

  it('a blank 405 on searches is a site hiccup, not the app', async () => {
    expect(await described(new Response('', { status: 405 }))).toMatchObject({ side: 'site', retry: true });
  });

  it('503 or "temporarily unavailable" says the site is down for now', async () => {
    expect(await described(new Response('', { status: 503 }))).toMatchObject({ side: 'site', title: 'The trade site is down for now', retry: true });
    expect(await described(gggError(503, 7, 'Temporarily Unavailable'))).toMatchObject({ title: 'The trade site is down for now' });
  });

  it('a 403 turned away', async () => {
    const e = await described(new Response('<html>Just a moment...</html>', { status: 403 }));
    expect(e).toMatchObject({ side: 'site', retry: true, title: 'The trade site turned the request away' });
  });

  it('no answer in time', async () => {
    const api = new TradeApi({
      userAgent: 'test',
      timeoutMs: 30,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        }),
    });
    const err = await api.search('League', query).catch((e: unknown) => e);
    const e = describeCheckError(err);
    expect(e).toMatchObject({ side: 'site', retry: true, title: 'The trade site didn’t answer' });
    expect(e.message).toMatch(/while searching/);
    expect(e.detail).toBe('Trade site search · timed out');
  });

  it('a 200 that isn’t JSON is a broken answer', async () => {
    const e = await described(new Response('<html>oops</html>', { status: 200 }));
    expect(e).toMatchObject({ side: 'site', retry: true, title: 'The trade site sent a broken answer' });
  });
});

describe('describeCheckError: rate limits wait, then try again', () => {
  it('a 429 counts down from Retry-After', async () => {
    const e = await described(new Response('', { status: 429, headers: { 'Retry-After': '42' } }));
    expect(e).toMatchObject({ side: 'busy', retry: true, waitSec: 42, title: 'Too many searches for now' });
    expect(e.message).toMatch(/asked to wait 42s/);
    expect(e.summary).toBe('Too many searches for now. Try again in 42s.');
  });

  it('a 429 with no Retry-After still says to wait', async () => {
    const e = await described(new Response('', { status: 429 }));
    expect(e).toMatchObject({ side: 'busy', retry: true });
    expect(e.waitSec).toBeUndefined();
    expect(e.message).toMatch(/in a minute/);
  });

  it('the app holding back for the limit', () => {
    expect(describeCheckError(new RateLimitWaitError(41_200))).toMatchObject({ side: 'busy', retry: true, waitSec: 42 });
  });
});

describe('describeCheckError: the connection', () => {
  it('offline (Electron and Node wording)', async () => {
    const electronOffline = await described(new Error('net::ERR_INTERNET_DISCONNECTED'));
    expect(electronOffline).toMatchObject({ side: 'network', retry: true, title: 'You seem to be offline' });
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND www.pathofexile.com'), { code: 'ENOTFOUND' });
    const nodeOffline = await described(new TypeError('fetch failed', { cause }));
    expect(nodeOffline).toMatchObject({ side: 'network', title: 'You seem to be offline' });
    expect(nodeOffline.detail).toBe('Trade site search · connection failed · fetch failed (getaddrinfo ENOTFOUND www.pathofexile.com)');
  });

  it('a dropped connection is most likely the site', async () => {
    const e = await described(new Error('net::ERR_CONNECTION_RESET'));
    expect(e).toMatchObject({ side: 'network', retry: true, title: 'Couldn’t reach the trade site' });
  });
});

describe('describeCheckError: our side gets its own message, no try again', () => {
  it('a search the site rejects, with its words', async () => {
    const e = await described(gggError(400, 2, 'Unknown stat provided: explicit.stat_123'));
    expect(e).toMatchObject({ side: 'app', retry: false, title: 'The trade site rejected the search' });
    expect(e.message).toMatch(/It said: “Unknown stat provided: explicit.stat_123”/);
    expect(e.message).toMatch(/a problem on our side, not GGG’s/);
    expect(e.detail).toBe('Trade site search · HTTP 400 · code 2 (Invalid query) · Unknown stat provided: explicit.stat_123');
  });

  it('a league the site doesn’t know', async () => {
    const e = await described(gggError(404, 1, 'Resource not found'));
    expect(e).toMatchObject({ side: 'app', retry: false, title: 'The trade site doesn’t know the league “Fate of the Vaal”' });
    expect(e.message).toMatch(/Settings/);
  });

  it('other 4xx', async () => {
    expect(await described(new Response('', { status: 413 }))).toMatchObject({ side: 'app', retry: false, title: 'The trade site refused the request' });
  });

  it('a bug in the app', () => {
    const e = describeCheckError(new TypeError("Cannot read properties of undefined (reading 'id')"));
    expect(e).toMatchObject({ side: 'app', retry: false, title: 'Something went wrong in the price checker' });
    expect(e.detail).toBe("Cannot read properties of undefined (reading 'id')");
  });
});

describe('describeCheckError: the sign-in', () => {
  it('a 401 asks to sign in again', async () => {
    const e = await described(gggError(401, 8, 'Unauthorized'));
    expect(e).toMatchObject({ side: 'account', retry: true });
    expect(e.message).toMatch(/Sign in again from the tray menu/);
  });
});
