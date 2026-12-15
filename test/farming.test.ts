import { describe, expect, it } from 'vitest';
import {
  ATLAS,
  atlasIconUrl,
  findAtlasNode,
  routeAtlas,
  type AtlasTree,
  exchangeQuery,
  gemQuery,
  GUIDES,
  guideItemNames,
  inlineTradeUrl,
  priceGuideItems,
  searchQuery,
  TIERS,
} from '../src/core/farming';
import type { MarketCatalog } from '../src/core/pricing/currency-market';
import { StaticIndex } from '../src/core/trade/static-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixtureJson } from './helpers';

const names = fixtureJson<{ exchange: string[]; types: string[] }>('farming-names.json');
const stats = new Set(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result.flatMap((g) => g.entries.map((e) => e.id)));

describe('money making guides', () => {
  it('has unique ids and a guide in every tier', () => {
    expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length);
    for (const tier of TIERS) expect(GUIDES.some((g) => g.tier === tier.id)).toBe(true);
  });

  it('rates every guide 1 to 5 and fills the sections the window shows', () => {
    for (const g of GUIDES) {
      for (const score of Object.values(g.ratings)) expect(score >= 1 && score <= 5, `${g.id} rating`).toBe(true);
      expect(g.steps.length, `${g.id} steps`).toBeGreaterThanOrEqual(3);
      expect(g.sell.length, `${g.id} sell`).toBeGreaterThan(0);
      expect(g.tips.length, `${g.id} tips`).toBeGreaterThan(0);
      expect(g.pitfalls.length, `${g.id} pitfalls`).toBeGreaterThan(0);
      expect(g.sources.length, `${g.id} sources`).toBeGreaterThan(0);
      for (const s of g.sources) expect(s.url).toMatch(/^https:\/\//);
    }
  });

  it('gives every trade link a search or an exchange', () => {
    for (const g of GUIDES) for (const l of g.links) expect(!!l.search !== !!l.exchange, `${g.id}: ${l.label}`).toBe(true);
  });

  it('names real items, base types and stats (trade data of 14 Dec 2026)', () => {
    const exchange = new Set(names.exchange);
    const types = new Set(names.types);
    expect(guideItemNames().filter((n) => !exchange.has(n))).toEqual([]);
    for (const g of GUIDES) {
      for (const l of g.links) {
        if (l.search?.type) expect(types.has(l.search.type), `${g.id}: type ${l.search.type}`).toBe(true);
        if (l.search?.name) expect(types.has(l.search.name), `${g.id}: unique ${l.search.name}`).toBe(true);
        for (const f of l.search?.stats ?? []) expect(stats.has(f.id), `${g.id}: stat ${f.id}`).toBe(true);
      }
    }
  });

  it('collects the currencies the window prices in', () => {
    const all = guideItemNames();
    expect(all).toEqual(expect.arrayContaining(['Divine Orb', 'Exalted Orb', 'Chaos Orb']));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('guide trade queries', () => {
  it('builds an item search with stats, rarity and a category', () => {
    const q = searchQuery(
      { name: 'Freedom of Faith', type: 'Ritual Tablet', unique: true, stats: [{ id: 'explicit.stat_1', min: 10 }, { id: 'explicit.stat_2' }] },
      'securable',
    );
    expect(q).toEqual({
      query: {
        status: { option: 'securable' },
        name: 'Freedom of Faith',
        type: 'Ritual Tablet',
        stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1', value: { min: 10, max: undefined } }, { id: 'explicit.stat_2' }] }],
        filters: { type_filters: { filters: { rarity: { option: 'unique' } } } },
      },
      sort: { price: 'asc' },
    });
    expect(searchQuery({ category: 'map.tablet' }, 'available').query).toEqual({
      status: { option: 'available' },
      filters: { type_filters: { filters: { category: { option: 'map.tablet' } } } },
    });
  });

  it('searches gems by type and bulk items on the exchange', () => {
    expect(gemQuery('Atziri\'s Allure', 'securable')).toEqual({
      query: { status: { option: 'securable' }, type: 'Atziri\'s Allure' },
      sort: { price: 'asc' },
    });
    expect(exchangeQuery(['breach-splinter'], ['exalted'])).toEqual({
      query: { status: { option: 'online' }, want: ['breach-splinter'], have: ['exalted'] },
      sort: { have: 'asc' },
      engine: 'new',
    });
  });

  it('puts the query in the trade page url when the API is unavailable', () => {
    const search = inlineTradeUrl('https://www.pathofexile.com', 'poe2', 'Conquerors of Wraeclast', 'search', gemQuery('X', 'securable'));
    expect(search.startsWith('https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast?q=')).toBe(true);
    expect(JSON.parse(decodeURIComponent(search.split('?q=')[1]!))).toEqual(gemQuery('X', 'securable'));
    const exchange = inlineTradeUrl('https://www.pathofexile.com', 'poe2', 'Standard', 'exchange', exchangeQuery(['a'], ['b']));
    expect(JSON.parse(decodeURIComponent(exchange.split('?q=')[1]!))).toEqual({
      exchange: { status: { option: 'online' }, want: ['a'], have: ['b'] },
    });
  });
});

describe('priceGuideItems', () => {
  const statics = new StaticIndex([
    {
      id: 'Currency',
      label: 'Currency',
      entries: [
        { id: 'divine', text: 'Divine Orb', image: '/gen/image/divine.png' },
        { id: 'breach-splinter', text: 'Breach Splinter', image: 'https://web.poecdn.com/splinter.png' },
      ],
    },
  ] as never);
  const catalog: MarketCatalog = {
    primary: 'divine',
    rates: { exalted: 150 },
    items: [
      { id: 'breach-splinter', name: 'Breach Splinter', type: 'Breach', value: 0.002, change: -5, image: 'https://assets.poe.ninja/splinter.webp' },
      { id: 'atziris-allure', name: 'Atziri\'s Allure', type: 'LineageSupportGems', value: 12 },
      { id: 'omen-of-light', name: 'Omen of Light', type: 'Ritual', value: 6, volume: 300 },
    ],
  };

  it('joins exchange prices, trade ids and art', () => {
    const items = priceGuideItems(
      ['Breach Splinter', 'Divine Orb', 'Atziri\'s Allure', 'Omen of Light', 'Nothing Like It'],
      catalog,
      statics,
      'https://www.pathofexile.com',
    );
    expect(items['Breach Splinter']).toEqual({
      name: 'Breach Splinter',
      tradeId: 'breach-splinter',
      value: 0.002,
      change: -5,
      icon: 'https://assets.poe.ninja/splinter.webp',
    });
    // No exchange line: the trade site's art, made absolute.
    expect(items['Divine Orb']).toEqual({ name: 'Divine Orb', tradeId: 'divine', icon: 'https://www.pathofexile.com/gen/image/divine.png' });
    // Lineage gems have no bulk id: searched by name.
    expect(items['Atziri\'s Allure']).toEqual({ name: 'Atziri\'s Allure', gem: true, value: 12 });
    // Not in the static list but on the exchange: poe.ninja's id is the trade id.
    expect(items['Omen of Light']).toMatchObject({ tradeId: 'omen-of-light', value: 6, volume: 300 });
    expect(items['Nothing Like It']).toEqual({ name: 'Nothing Like It' });
  });

  it('works without prices or the static list', () => {
    expect(priceGuideItems(['Divine Orb'], undefined, undefined, 'x')).toEqual({ 'Divine Orb': { name: 'Divine Orb' } });
  });
});

describe('Atlas trees', () => {
  it('has every tree, each with its start node, and links that stay on the tree', () => {
    expect(Object.keys(ATLAS.trees).sort()).toEqual(['Abyss', 'Breach', 'Delirium', 'Expedition', 'Incursion', 'Main', 'Ritual']);
    for (const [id, tree] of Object.entries(ATLAS.trees)) {
      expect(tree.nodes[tree.root]?.kind, id).toBe('root');
      for (const [a, b] of tree.links) expect(!!tree.nodes[a] && !!tree.nodes[b], `${id} ${a}-${b}`).toBe(true);
    }
  });

  it('finds every guide pick on its 1.0 tree', () => {
    for (const g of GUIDES) {
      for (const plan of g.atlas ?? []) {
        const route = routeAtlas(ATLAS.trees[plan.subtree], plan.nodes.map((n) => n.name));
        expect(route.missing, `${g.id} ${plan.subtree}`).toEqual([]);
        expect(route.points).toBeGreaterThan(0);
      }
    }
  });

  it('reads a choice keystone pick by its name', () => {
    const tree = ATLAS.trees.Expedition;
    expect(findAtlasNode(tree, 'Steady Development: Remnants')).toBe(findAtlasNode(tree, 'Steady Development'));
    expect(findAtlasNode(tree, 'No Such Node')).toBeUndefined();
    expect(atlasIconUrl('Art/X')).toBe('https://cdn.poe2db.tw/image/Art/X.webp');
  });

  it('routes picks the cheapest way, joining each to what is already taken', () => {
    //   root(1) - a(2) - b(3) - pick(4)
    //        \-------- c(5) ---/          and pick2(6) off b
    const node = (name: string, kind: 'root' | 'small' | 'notable' = 'small') => ({ name, kind, x: 0, y: 0, stats: [] });
    const tree: AtlasTree = {
      root: 1,
      nodes: { 1: node('', 'root'), 2: node('A'), 3: node('B'), 4: node('Far', 'notable'), 5: node('C'), 6: node('Near', 'notable') },
      links: [[1, 2], [2, 3], [3, 4], [1, 5], [5, 4], [3, 6]],
    };
    const first = routeAtlas(tree, ['Far']);
    expect([...first.allocated].sort()).toEqual([1, 4, 5]);
    expect(first.points).toBe(2);
    // Near joins through Far's neighbour B rather than from the root.
    const both = routeAtlas(tree, ['Far', 'Near', 'Missing']);
    expect([...both.allocated].sort()).toEqual([1, 3, 4, 5, 6]);
    expect(both.points).toBe(4);
    expect(both.missing).toEqual(['Missing']);
    expect(both.picks.map((p) => p.id)).toEqual([4, 6]);
  });
});
