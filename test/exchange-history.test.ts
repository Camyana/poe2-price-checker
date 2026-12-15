import { describe, expect, it } from 'vitest';
import { ExchangeHistory } from '../src/core/pricing/exchange-history';
import { PoeNinjaMarket } from '../src/core/pricing/currency-market';

const EX = 'Metadata/Items/Currency/CurrencyAddModToRare';
const DIV = 'Metadata/Items/Currency/CurrencyModValues';
const CHAOS = 'Metadata/Items/Currency/CurrencyRerollRare';
const BAUBLE = 'Metadata/Items/Currency/CurrencyFlaskQuality';
const HOUR = 3600;
const NOW = Date.UTC(2026, 11, 13, 1, 20) / 1000; // 01:20, so 01:00 isn't published

const market = (league: string, a: string, b: string, va: number, vb: number) => ({
  league,
  market_id: `${a}|${b}`,
  market_pair: [a, b],
  volume_traded: { [a]: va, [b]: vb },
});

function source(digest: (id: number) => unknown) {
  const requested: number[] = [];
  const fetchImpl = (async (url: string) => {
    const id = Number(url.split('/').pop());
    requested.push(id);
    return new Response(JSON.stringify(digest(id)), { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  let now = NOW * 1000;
  const history = new ExchangeHistory({ userAgent: 'test', fetchImpl, now: () => now });
  return { history, requested, advance: (ms: number) => (now += ms) };
}

describe('ExchangeHistory', () => {
  it('knows items by name, as the exchange does', () => {
    expect(ExchangeHistory.pathsFor('Divine Orb')).toEqual([DIV]);
    expect(ExchangeHistory.pathsFor('uncut spirit gem (level 20)')).toEqual(['Metadata/Items/Gems/ReservationGemUncut20']);
    expect(ExchangeHistory.pathsFor('Not An Item')).toEqual([]);
  });

  it('prices an item each hour from everything it traded for', async () => {
    const { history, requested } = source((id) => ({
      next_change_id: id + HOUR,
      markets:
        id === NOW - (NOW % HOUR) - HOUR
          ? [
              market('L', DIV, EX, 10, 700), // 70 ex a divine
              market('L', CHAOS, EX, 100, 400), // 4 ex a chaos
              market('L', EX, BAUBLE, 50, 100), // 100 baubles for 50 ex
              market('L', CHAOS, BAUBLE, 25, 100), // and 100 for 25 chaos = 100 ex
              market('L', DIV, BAUBLE, 1, 140), // and 140 for a divine = 70 ex
              market('Other', EX, BAUBLE, 999, 1),
            ]
          : [],
    }));
    const hours = await history.hourly('L', "Glassblower's Bauble");
    expect(hours).toHaveLength(24);
    expect(requested).toHaveLength(24);
    expect(hours![0]!.at).toBe('2026-12-12T01:00:00.000Z');
    expect(hours![23]).toEqual({
      at: '2026-12-13T00:00:00.000Z',
      exalted: 220 / 340,
      exaltedPerDivine: 70,
      volumeExalted: 220,
    });
    expect(hours![22]).toMatchObject({ exalted: null, volumeExalted: 0 });
  });

  it('keeps published hours and asks again for unpublished ones after a while', async () => {
    const latest = NOW - (NOW % HOUR) - HOUR;
    const { history, requested, advance } = source((id) => (id === latest ? { next_change_id: id, markets: [] } : { next_change_id: id + HOUR, markets: [] }));
    await history.hourly('L', 'Chaos Orb');
    await history.hourly('L', 'Chaos Orb');
    expect(requested).toHaveLength(24);
    advance(6 * 60 * 1000);
    await history.hourly('L', 'Chaos Orb');
    expect(requested).toEqual([...requested.slice(0, 24), latest]);
  });

  it('feeds the 24 hour chart, in divine when asked', async () => {
    const latest = NOW - (NOW % HOUR) - HOUR;
    const { history } = source((id) => ({
      next_change_id: id + HOUR,
      markets: id === latest ? [market('L', DIV, EX, 10, 700), market('L', 'Metadata/Items/Currency/CurrencyDuplicate', DIV, 2, 300)] : [],
    }));
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ core: { primary: 'divine', rates: { exalted: 65 } }, lines: [] }))) as typeof fetch;
    const ninja = new PoeNinjaMarket({ userAgent: 'test', fetchImpl, hourly: history, now: () => NOW * 1000 });
    const h = await ninja.history('L', { id: 'mirror', name: 'Mirror of Kalandra', range: '24h', currency: 'divine' });
    expect(h?.source).toBe('pathofexile.com');
    expect(h?.points.at(-1)).toEqual({ at: '2026-12-13T00:00:00.000Z', price: 150, volume: 300 });
    expect(h?.points[0]).toMatchObject({ price: null, volume: 0 });
  });
});
