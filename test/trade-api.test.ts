import { describe, expect, it } from 'vitest';
import { RECENT_MS, TradeApi, TradeApiError, WAITED_MS } from '../src/core/trade/trade-api';
import type { SearchQuery } from '../src/core/trade/types';

describe('TradeApi', () => {
  it('gives up on a request that never answers', async () => {
    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
    const api = new TradeApi({ userAgent: 'test', fetchImpl: hanging, timeoutMs: 50 });
    await expect(api.leagues()).rejects.toThrow(TradeApiError);
    await expect(api.leagues()).rejects.toThrow(/didn't answer/);
  });

  it('reports network errors clearly', async () => {
    const broken: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    const api = new TradeApi({ userAgent: 'test', fetchImpl: broken });
    await expect(api.stats()).rejects.toThrow(/Couldn't reach the trade site/);
  });
});

describe('TradeApi reuse of recent searches', () => {
  const query: SearchQuery = { query: { status: { option: 'securable' }, type: 'Amethyst Ring' }, sort: { price: 'asc' } };

  /** Answers searches and fetches, counting each request. */
  function counting() {
    const calls: string[] = [];
    const waits: (number | undefined)[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const path = String(url).replace('https://www.pathofexile.com', '');
      calls.push(`${init?.method ?? 'GET'} ${path.split('?')[0]}`);
      waits.push((init as { [WAITED_MS]?: number } | undefined)?.[WAITED_MS]);
      if (path.includes('/search/')) return Response.json({ id: `s${calls.length}`, result: ['h1', 'h2'], total: 2 });
      return Response.json({ result: [{ id: 'h1', listing: {}, item: {} }] });
    };
    return { calls, waits, fetchImpl };
  }

  it('asks the trade site every time unless reuse is asked for', async () => {
    const { calls, fetchImpl } = counting();
    const api = new TradeApi({ userAgent: 'test', fetchImpl });
    await api.search('League', query);
    await api.search('League', query);
    expect(calls).toHaveLength(2);
  });

  it('answers the same search and fetch from memory within the reuse time', async () => {
    let now = 0;
    const { calls, fetchImpl } = counting();
    const api = new TradeApi({ userAgent: 'test', fetchImpl, now: () => now });
    const first = await api.search('League', query, { reuseMs: RECENT_MS });
    await api.fetch(first.id, first.result, { reuseMs: RECENT_MS });
    now = 30_000;
    const again = await api.search('League', query, { reuseMs: RECENT_MS });
    const listings = await api.fetch(again.id, again.result, { reuseMs: RECENT_MS });
    expect(again).toBe(first);
    expect(listings).toHaveLength(1);
    expect(calls).toEqual(['POST /api/trade2/search/poe2/League', 'GET /api/trade2/fetch/h1,h2']);

    // Another league or other filters are another search.
    await api.search('Standard', query, { reuseMs: RECENT_MS });
    await api.search('League', { ...query, sort: { price: 'desc' } }, { reuseMs: RECENT_MS });
    expect(calls).toHaveLength(4);

    // Too old: asked again.
    now = 30_000 + RECENT_MS;
    await api.search('League', query, { reuseMs: RECENT_MS });
    expect(calls).toHaveLength(5);
  });

  it('remembers a search made without reuse for the next check', async () => {
    const { calls, fetchImpl } = counting();
    const api = new TradeApi({ userAgent: 'test', fetchImpl, now: () => 0 });
    await api.search('League', query);
    await api.search('League', query, { reuseMs: RECENT_MS });
    expect(calls).toHaveLength(1);
  });

  it('does not keep failures', async () => {
    let fail = true;
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (url) => {
      calls.push(String(url));
      if (fail) return new Response('{}', { status: 500 });
      return Response.json({ id: 's1', result: [], total: 0 });
    };
    const api = new TradeApi({ userAgent: 'test', fetchImpl, now: () => 0 });
    await expect(api.search('League', query, { reuseMs: RECENT_MS })).rejects.toThrow(TradeApiError);
    fail = false;
    await expect(api.search('League', query, { reuseMs: RECENT_MS })).resolves.toMatchObject({ total: 0 });
    expect(calls).toHaveLength(2);
  });

  it('tells the fetch how long a request waited for rate limit room', async () => {
    const { waits, fetchImpl } = counting();
    const api = new TradeApi({ userAgent: 'test', fetchImpl });
    await api.search('League', query);
    expect(typeof waits[0]).toBe('number');
    expect(waits[0]).toBeGreaterThanOrEqual(0);
  });
});
