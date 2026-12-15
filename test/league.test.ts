import { describe, expect, it } from 'vitest';
import { LEAGUES_TTL_MS, TradeApi } from '../src/core/trade/trade-api';
import { TradeData } from '../src/core/pricing/trade-data';
import type { TradeLeague } from '../src/core/trade/types';

/** A fake trade site whose league list (or failure) the test controls. */
function fakeSite(initial: TradeLeague[]) {
  const site = { leagues: initial, fail: false, calls: 0 };
  const fetchImpl: typeof fetch = async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/api/trade2/data/leagues') {
      site.calls++;
      if (site.fail) return new Response('{}', { status: 503 });
      return Response.json({ result: site.leagues });
    }
    return new Response('{}', { status: 404 });
  };
  return { site, fetchImpl };
}

function setup(initial: TradeLeague[]) {
  const clock = { t: 1_000_000 };
  const { site, fetchImpl } = fakeSite(initial);
  const api = new TradeApi({ userAgent: 'test', fetchImpl, now: () => clock.t, baseUrl: 'https://trade.test' });
  return { clock, site, api, data: new TradeData(api) };
}

const STANDARD: TradeLeague[] = [
  { id: 'Standard', realm: 'poe2' } as TradeLeague,
  { id: 'Hardcore', realm: 'poe2' } as TradeLeague,
  { id: 'SSF Standard', realm: 'poe2' } as TradeLeague,
];

describe('TradeApi.leagues cache', () => {
  it('reuses the list for 30 minutes, then fetches it again', async () => {
    const { clock, site, api } = setup(STANDARD);
    await api.leagues();
    clock.t += LEAGUES_TTL_MS - 1;
    await api.leagues();
    expect(site.calls).toBe(1);

    site.leagues = [{ id: 'Fate of the Vaal', realm: 'poe2' } as TradeLeague, ...STANDARD];
    clock.t += 1;
    const fresh = await api.leagues();
    expect(site.calls).toBe(2);
    expect(fresh[0]!.id).toBe('Fate of the Vaal');
  });

  it('keeps the last good list when a refresh fails', async () => {
    const { clock, site, api } = setup(STANDARD);
    await api.leagues();
    site.fail = true;
    clock.t += LEAGUES_TTL_MS;
    await expect(api.leagues()).resolves.toEqual(STANDARD);
    // The failure isn't cached: the next call tries the site again.
    site.fail = false;
    await api.leagues();
    expect(site.calls).toBe(3);
  });

  it('throws when the first fetch fails and there is nothing to fall back to', async () => {
    const { site, api } = setup(STANDARD);
    site.fail = true;
    await expect(api.leagues()).rejects.toThrow(/503/);
  });
});

describe('TradeData.resolveLeague', () => {
  it('picks up a new challenge league once the cache expires', async () => {
    const { clock, site, data } = setup(STANDARD);
    expect(await data.resolveLeague('')).toBe('Standard');

    site.leagues = [
      ...STANDARD,
      { id: 'HC Fate of the Vaal', realm: 'poe2' } as TradeLeague,
      { id: 'Fate of the Vaal', realm: 'poe2' } as TradeLeague,
    ];
    clock.t += LEAGUES_TTL_MS;
    expect(await data.resolveLeague('')).toBe('Fate of the Vaal');
  });

  it('falls back to Standard when only permanent leagues exist', async () => {
    // Even when the site lists Hardcore first.
    const { data } = setup([{ id: 'Hardcore', realm: 'poe2' } as TradeLeague, { id: 'Standard', realm: 'poe2' } as TradeLeague]);
    expect(await data.resolveLeague('')).toBe('Standard');
  });

  it('falls back to Standard when the site lists no leagues', async () => {
    const { data } = setup([]);
    expect(await data.resolveLeague('')).toBe('Standard');
  });

  it('ignores leagues from another realm', async () => {
    const { data } = setup([{ id: 'Keepers', realm: 'pc' } as TradeLeague, ...STANDARD]);
    expect(await data.resolveLeague('')).toBe('Standard');
  });

  it('uses the configured league when set', async () => {
    const { site, data } = setup([{ id: 'Fate of the Vaal', realm: 'poe2' } as TradeLeague, ...STANDARD]);
    expect(await data.resolveLeague('Standard')).toBe('Standard');
    expect(site.calls).toBe(0);
  });
});
