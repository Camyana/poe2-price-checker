import { describe, expect, it } from 'vitest';
import { catalogValue, OVERVIEW_TTL_MS, PoeNinjaMarket } from '../src/core/pricing/currency-market';
import { tierForValue } from '../src/core/filter';

const CURRENCY = {
  core: { primary: 'divine', secondary: 'exalted', rates: { exalted: 65.37, chaos: 16.33 }, items: [] },
  lines: [
    { id: 'divine', primaryValue: 1, volumePrimaryValue: 5835 },
    { id: 'chaos', primaryValue: 0.06125, volumePrimaryValue: 5771, sparkline: { totalChange: -0.3 } },
  ],
  items: [],
};
const SOUL_CORES = {
  core: { primary: 'divine', rates: { exalted: 65.37 }, items: [] },
  lines: [{ id: 'soul-core-of-tacati', primaryValue: 0.2 }],
  items: [],
};

function market(overviews: Record<string, unknown>) {
  let now = 0;
  const requests: { type: string; etag?: string }[] = [];
  let down = false;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const params = new URL(url).searchParams;
    const etag = (init?.headers as Record<string, string>)['If-None-Match'];
    const type = params.get('type')!;
    requests.push({ type, etag });
    if (down) return new Response('down', { status: 503 });
    if (etag === `"${type}"`) return new Response(null, { status: 304 });
    return new Response(JSON.stringify(overviews[type] ?? { core: CURRENCY.core, lines: [] }), {
      headers: { etag: `"${type}"`, 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const source = new PoeNinjaMarket({ userAgent: 'test', fetchImpl, now: () => now });
  return {
    source,
    requests,
    advance: (ms: number) => (now += ms),
    setDown: (d: boolean) => (down = d),
  };
}

describe('PoeNinjaMarket', () => {
  it('prices an item from its overview', async () => {
    const { source } = market({ Currency: CURRENCY });
    expect(await source.price('L', 'chaos', 'Currency')).toEqual({
      value: 0.06125,
      primary: 'divine',
      rates: { exalted: 65.37, chaos: 16.33 },
      volume: 5771,
      change: -0.3,
    });
    expect(await source.rates('L')).toEqual({ primary: 'divine', rates: { exalted: 65.37, chaos: 16.33 } });
    expect(await source.price('L', 'mirror', 'Currency')).toBeUndefined();
  });

  it('gives a rate for every currency on the exchange, for trade listings', async () => {
    const { source } = market({
      Currency: { ...CURRENCY, lines: [...CURRENCY.lines, { id: 'alch', primaryValue: 0.0125 }, { id: 'dead', primaryValue: 0 }] },
    });
    // Core rates win; divine (the primary) and unpriced lines are left out.
    expect(await source.currencyRates('L')).toEqual({ primary: 'divine', rates: { exalted: 65.37, chaos: 16.33, alch: 80 } });
  });

  it('looks in every overview a trade group can be in', async () => {
    const { source, requests } = market({ Currency: CURRENCY, SoulCores: SOUL_CORES });
    expect(await source.price('L', 'soul-core-of-tacati', 'Vaal')).toMatchObject({ value: 0.2 });
    expect(requests.map((r) => r.type)).toEqual(['Currency', 'SoulCores']);
    expect(await source.price('L', 'waystone-1', 'Waystones')).toBeUndefined();
    expect(requests).toHaveLength(2);
  });

  it('finds items poe.ninja files away from their trade group', async () => {
    const ritual = { core: CURRENCY.core, lines: [{ id: 'medveds-saga', primaryValue: 0.5 }], items: [{ id: 'medveds-saga', name: "Medved's Saga" }] };
    const { source, requests } = market({ Currency: CURRENCY, Ritual: ritual });
    // The trade site has sagas under Expedition; poe.ninja under Ritual.
    expect(await source.price('L', 'medveds-saga', 'Expedition')).toMatchObject({ value: 0.5 });
    expect(requests[0]!.type).toBe('Expedition');
    expect(new Set(requests.map((r) => r.type)).size).toBe(15);
    // Every overview is kept, so a second look asks nothing more.
    expect(await source.price('L', 'medveds-saga', 'Expedition')).toMatchObject({ value: 0.5 });
    expect(requests).toHaveLength(15);
  });

  it('finds items by name, for those the trade site has no bulk id for', async () => {
    const gems = {
      core: CURRENCY.core,
      lines: [{ id: 'ahns-citadel', primaryValue: 2 }],
      items: [{ id: 'ahns-citadel', name: "Ahn's Citadel" }, { id: 'unpriced', name: 'Unpriced Gem' }],
    };
    const { source } = market({ Currency: CURRENCY, LineageSupportGems: gems });
    expect(await source.itemByName('L', "ahn's citadel")).toEqual({ id: 'ahns-citadel', group: 'LineageSupportGems' });
    expect(await source.itemByName('L', 'Unpriced Gem')).toBeUndefined();
    expect(await source.itemByName('L', 'Topaz Ring')).toBeUndefined();
    expect(await source.price('L', 'ahns-citadel', 'LineageSupportGems')).toMatchObject({ value: 2 });
  });

  it('says so when no overview can be reached for a name', async () => {
    const { source, setDown } = market({ Currency: CURRENCY });
    setDown(true);
    await expect(source.itemByName('L', "Ahn's Citadel")).rejects.toThrow();
  });

  it('reuses an overview, then refreshes it with its etag', async () => {
    const { source, requests, advance } = market({ Currency: CURRENCY });
    await source.price('L', 'chaos', 'Currency');
    await source.rates('L');
    expect(requests).toHaveLength(1);
    advance(OVERVIEW_TTL_MS + 1);
    expect(await source.price('L', 'chaos', 'Currency')).toMatchObject({ value: 0.06125 });
    expect(requests).toEqual([{ type: 'Currency', etag: undefined }, { type: 'Currency', etag: '"Currency"' }]);
  });

  it('keeps the last prices when poe.ninja is down, and fails when it never answered', async () => {
    const { source, setDown, advance, requests } = market({ Currency: CURRENCY });
    await source.price('L', 'chaos', 'Currency');
    setDown(true);
    advance(OVERVIEW_TTL_MS + 1);
    expect(await source.price('L', 'chaos', 'Currency')).toMatchObject({ value: 0.06125 });
    // ...and waits a minute before trying again.
    await source.price('L', 'chaos', 'Currency');
    expect(requests).toHaveLength(2);

    await expect(source.price('Other', 'chaos', 'Currency')).rejects.toThrow('503');
    await expect(source.price('Other', 'chaos', 'Currency')).rejects.toThrow('unavailable');
    expect(requests).toHaveLength(3);
  });
});

describe('catalogValue', () => {
  // poe.ninja quotes everything in divines; an exalt's own price times the exalted rate misses 1 ex.
  const market = { primary: 'divine', rates: { exalted: 298, chaos: 26.1 } };

  it('prices the unit currencies at the exact rate', () => {
    expect(0.003344 * 298).toBeLessThan(1);
    expect(catalogValue({ name: 'Exalted Orb', value: 0.003344 }, 'exalted', market)).toBe(1);
    expect(catalogValue({ name: 'Divine Orb', value: 1.02 }, 'exalted', market)).toBe(298);
    expect(catalogValue({ name: 'Chaos Orb', value: 0.0371 }, 'exalted', market)).toBeCloseTo(298 / 26.1, 9);
    expect(catalogValue({ name: 'Exalted Orb', value: 0.003344 }, 'divine', market)).toBeCloseTo(1 / 298, 12);
  });

  it('prices everything else from its own market price', () => {
    expect(catalogValue({ name: 'Orb of Annulment', value: 0.2 }, 'exalted', market)).toBeCloseTo(59.6, 9);
    expect(catalogValue({ name: 'Orb of Annulment', value: 0.2 }, 'exalted', { primary: 'divine', rates: {} })).toBeUndefined();
  });

  it('an Exalted Orb lands in a tier that starts at 1 ex', () => {
    const thresholds = { s: 298, a: 150, b: 50, c: 10, d: 1, e: 0.25 };
    expect(tierForValue(0.003344 * 298, thresholds)).toBe('e');
    expect(tierForValue(catalogValue({ name: 'Exalted Orb', value: 0.003344 }, 'exalted', market)!, thresholds)).toBe('d');
  });
});

describe('PoeNinjaMarket history', () => {
  const DETAILS = {
    pairs: [
      {
        id: 'exalted',
        volumePrimaryValue: 10,
        history: [
          { timestamp: '2026-12-12T00:00:00Z', rate: 0.4589, volumePrimaryValue: 10.11 },
          { timestamp: '2026-12-11T00:00:00Z', rate: 0.2426, volumePrimaryValue: 0.25 },
        ],
      },
      { id: 'divine', volumePrimaryValue: 0.33, history: [{ timestamp: '2026-12-12T00:00:00Z', rate: 0.0062, volumePrimaryValue: 0.31 }] },
    ],
  };
  const withBauble = {
    ...CURRENCY,
    lines: [...CURRENCY.lines, { id: 'bauble', primaryValue: 0.007 }],
    items: [{ id: 'bauble', detailsId: 'glassblowers-bauble' }],
  };

  function ninja() {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      const body = url.includes('/details?') ? DETAILS : withBauble;
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    return { source: new PoeNinjaMarket({ userAgent: 'test', fetchImpl }), urls };
  }

  it('charts 7 days from the pair in the shown currency, oldest first', async () => {
    const { source, urls } = ninja();
    const h = await source.history('L', { id: 'bauble', name: "Glassblower's Bauble", group: 'Currency', range: '7d', currency: 'exalted' });
    expect(h).toEqual({
      range: '7d',
      currency: 'exalted',
      volumeCurrency: 'divine',
      source: 'poe.ninja',
      points: [
        { at: '2026-12-11T00:00:00Z', price: 0.2426, volume: 0.25 },
        { at: '2026-12-12T00:00:00Z', price: 0.4589, volume: 10.42 },
      ],
    });
    expect(urls.some((u) => u.includes('details?league=L&type=Currency&id=glassblowers-bauble'))).toBe(true);
  });

  it('converts another pair when the shown currency has no history', async () => {
    const { source } = ninja();
    const h = await source.history('L', { id: 'bauble', name: "Glassblower's Bauble", group: 'Currency', range: '7d', currency: 'chaos' });
    // The busiest pair (exalted) at today's rate: 16.33 chaos = 65.37 ex.
    expect(h?.points.map((p) => p.price)).toEqual([0.0606, 0.1146]);
  });

  it('has no 24 hour chart without the hourly source', async () => {
    const { source } = ninja();
    expect(await source.history('L', { id: 'bauble', name: "Glassblower's Bauble", range: '24h', currency: 'exalted' })).toBeUndefined();
  });
});

describe('PoeNinjaMarket.catalog', () => {
  it('lists every priced exchange item once, with its art and the primary currency', async () => {
    const { source } = market({
      Currency: {
        core: { ...CURRENCY.core, items: [{ id: 'divine', name: 'Divine Orb', image: '/divine.webp' }] },
        lines: [
          { id: 'chaos', primaryValue: 0.06125, volumePrimaryValue: 5771, sparkline: { totalChange: -0.3 } },
          { id: 'dead', primaryValue: 0 },
        ],
        items: [{ id: 'chaos', name: 'Chaos Orb', image: '/chaos.webp' }],
      },
      SoulCores: { ...SOUL_CORES, lines: [...SOUL_CORES.lines, { id: 'chaos', primaryValue: 9 }] },
    });
    const catalog = await source.catalog('L');
    expect(catalog.primary).toBe('divine');
    expect(catalog.rates).toEqual({ exalted: 65.37, chaos: 16.33 });
    expect(catalog.items.find((i) => i.id === 'chaos')).toEqual({
      id: 'chaos',
      name: 'Chaos Orb',
      type: 'Currency',
      value: 0.06125,
      volume: 5771,
      change: -0.3,
      image: '/chaos.webp',
    });
    expect(catalog.items.filter((i) => i.id === 'chaos')).toHaveLength(1);
    expect(catalog.items.find((i) => i.id === 'dead')).toBeUndefined();
    expect(catalog.items.find((i) => i.id === 'soul-core-of-tacati')).toMatchObject({ type: 'SoulCores', value: 0.2 });
    expect(catalog.items.find((i) => i.id === 'divine')).toEqual({
      id: 'divine',
      name: 'Divine Orb',
      type: 'Currency',
      value: 1,
      image: '/divine.webp',
    });
  });

  it('keeps each item\'s 7 day trend and the currency it trades against most', async () => {
    // Shape of a live line (Dec 18 2026): 9.77 Orbs of Alchemy per Chaos Orb.
    const { source } = market({
      Currency: {
        ...CURRENCY,
        lines: [
          {
            id: 'alch',
            primaryValue: 0.005595,
            volumePrimaryValue: 388.1,
            maxVolumeCurrency: 'chaos',
            maxVolumeRate: 9.77,
            sparkline: { totalChange: -51.44, data: [0, -7.24, null, -6.22, -22.25, -30.75, -51.44] },
          },
          { id: 'chaos', primaryValue: 0.06125, sparkline: { data: [0] } },
        ],
      },
    });
    const catalog = await source.catalog('L');
    expect(catalog.items.find((i) => i.id === 'alch')).toMatchObject({
      change: -51.44,
      trend: [0, -7.24, null, -6.22, -22.25, -30.75, -51.44],
      pair: { currency: 'chaos', rate: 9.77 },
    });
    // One point is no trend.
    expect(catalog.items.find((i) => i.id === 'chaos')?.trend).toBeUndefined();
  });

  it('fails when poe.ninja is unreachable', async () => {
    const { source, setDown } = market({ Currency: CURRENCY });
    setDown(true);
    await expect(source.catalog('L')).rejects.toThrow(/poe\.ninja/);
  });
});

describe('PoeNinjaMarket.uniquePrices', () => {
  it('lists uncorrupted unique prices from every unique item overview', async () => {
    const paths: string[] = [];
    const lists: Record<string, unknown> = {
      UniqueArmours: {
        lines: [
          { name: 'Nightwalker', baseType: 'Frayed Shoes', primaryValue: 0.004, listingCount: 527 },
          { name: 'Nightwalker', baseType: 'Frayed Shoes', primaryValue: 0.5, listingCount: 3, corrupted: true },
          { name: "Alpha's Howl", baseType: 'Runemastered Plumed Cap', primaryValue: 4, listingCount: 34 },
          { name: 'Unpriced', baseType: 'Plumed Cap', primaryValue: 0, listingCount: 0 },
        ],
      },
      UniqueWeapons: { lines: [{ name: 'Pragmatism', baseType: 'Maji Platemail', icon: 'https://web.poecdn.com/p.png', primaryValue: 49, listingCount: 12 }] },
    };
    const fetchImpl = (async (url: string) => {
      const u = new URL(url);
      paths.push(`${u.pathname} ${u.searchParams.get('type')}`);
      const type = u.searchParams.get('type')!;
      // poe.ninja has no list for some types (UniqueRelics answers 404).
      if (!lists[type]) return new Response('missing', { status: 404 });
      return new Response(JSON.stringify(lists[type]), { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const source = new PoeNinjaMarket({ userAgent: 'test', fetchImpl });
    expect(await source.uniquePrices('L')).toEqual([
      { base: 'Maji Platemail', name: 'Pragmatism', value: 49, listings: 12, icon: 'https://web.poecdn.com/p.png' },
      { base: 'Frayed Shoes', name: 'Nightwalker', value: 0.004, listings: 527 },
      { base: 'Runemastered Plumed Cap', name: "Alpha's Howl", value: 4, listings: 34 },
    ]);
    expect(paths).toContain('/poe2/api/economy/stash/current/item/overview UniqueArmours');
    expect(paths).toHaveLength(7);
  });

  it('fails when no unique list can be reached', async () => {
    const fetchImpl = (async () => new Response('down', { status: 503 })) as typeof fetch;
    await expect(new PoeNinjaMarket({ userAgent: 'test', fetchImpl }).uniquePrices('L')).rejects.toThrow(/poe.ninja/);
  });
});
