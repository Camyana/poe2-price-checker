import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '../src/core/config';
import { parseItem } from '../src/core/item/parser';
import { PriceChecker } from '../src/core/pricing/price-checker';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { TradeApi } from '../src/core/trade/trade-api';

const RING = 'Item Class: Rings\nRarity: Normal\nTopaz Ring\n--------\nItem Level: 80\n';

/** A trade site that answers every search with one listing, counting requests. */
function tradeSite() {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    const path = String(url).replace('https://www.pathofexile.com', '').split('?')[0]!;
    if (path.includes('/data/')) return Response.json({ result: [] });
    requests.push(`${init?.method ?? 'GET'} ${path}`);
    if (path.includes('/search/')) return Response.json({ id: `s${requests.length}`, result: ['h1'], total: 1 });
    return Response.json({
      result: [
        {
          id: 'h1',
          listing: { price: { amount: 3, currency: 'exalted' }, account: { name: 'Seller#1' }, indexed: '2026-12-15T18:00:00Z' },
          item: { baseType: 'Topaz Ring', typeLine: 'Topaz Ring', rarity: 'Normal', identified: true },
        },
      ],
    });
  };
  return { requests, fetchImpl };
}

function checker(fetchImpl: typeof fetch, now: () => number) {
  const config: AppConfig = { ...DEFAULT_CONFIG, league: 'Conquerors of Wraeclast' };
  const api = new TradeApi({ userAgent: 'test', fetchImpl, now });
  return new PriceChecker(api, () => config, [new SearchProvider()]);
}

describe('checking the same item again', () => {
  it("reuses the last minute's search and listings instead of asking the trade site again", async () => {
    let now = 0;
    const site = tradeSite();
    const prices = checker(site.fetchImpl, () => now);
    const first = await prices.check(parseItem(RING));
    expect(site.requests).toEqual(['POST /api/trade2/search/poe2/Conquerors%20of%20Wraeclast', 'GET /api/trade2/fetch/h1']);

    now = 20_000;
    const again = await prices.check(parseItem(RING));
    expect(site.requests).toHaveLength(2);
    expect(again.listings).toEqual(first.listings);
    expect(again.tradeUrl).toBe(first.tradeUrl);

    now = 90_000;
    await prices.check(parseItem(RING));
    expect(site.requests).toHaveLength(4);
  });

  it('always asks again when the overlay searches (Search button, refresh, edited filters)', async () => {
    const site = tradeSite();
    const prices = checker(site.fetchImpl, () => 0);
    const first = await prices.check(parseItem(RING));
    await prices.rerun(first.draft);
    expect(site.requests).toHaveLength(4);
  });
});
