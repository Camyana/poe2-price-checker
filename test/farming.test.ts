import { describe, expect, it } from 'vitest';
import {
  ATLAS,
  ATLAS_CHOICES,
  ATLAS_MASTERS,
  TABLET_MOD_LINES,
  TABLET_MODS,
  tabletSearches,
  MASTER_POINTS,
  masterPassive,
  masterPassiveArt,
  atlasChoice,
  atlasChoiceNode,
  atlasIconUrl,
  atlasPoints,
  findAtlasNode,
  routeAtlas,
  type AtlasTree,
  exchangeQuery,
  gemQuery,
  GUIDES,
  guideArt,
  guideItemNames,
  guideSearch,
  guideVideoIds,
  inlineTradeUrl,
  priceGuideItems,
  RANKS,
  resolveVariant,
  searchQuery,
  SITUATIONS,
  type SearchSpec,
} from '../src/core/farming';
import type { MarketCatalog } from '../src/core/pricing/currency-market';
import { StaticIndex } from '../src/core/trade/static-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixtureJson } from './helpers';

const names = fixtureJson<{ exchange: string[]; types: string[] }>('farming-names.json');
const stats = new Set(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result.flatMap((g) => g.entries.map((e) => e.id)));
/**
 * Uniques and bases the trade fixture's type list doesn't carry (it holds
 * map items and currency), checked by name in RePoE's game data, 22 Dec 2026.
 */
const GAME_DATA = new Set(['The Adorned', 'Mahuxotl\'s Machination', 'Diamond', 'Omen Crest Shield', 'Time-Lost Diamond']);

/** Every trade search a guide's buttons run, with the key the window sends for it. */
function searches(): { guide: string; key: string; search: SearchSpec }[] {
  const out: { guide: string; key: string; search: SearchSpec }[] = [];
  for (const g of GUIDES) {
    g.links.forEach((l, i) => l.search && out.push({ guide: g.id, key: `link-${i}`, search: l.search }));
    for (const v of g.variants) v.tablets?.forEach((t, i) => t.search && out.push({ guide: g.id, key: `${v.id}-tablet-${i}`, search: t.search }));
  }
  return out;
}

describe('money making guides', () => {
  it('has unique ids, every rank in use and ranks in tier list order', () => {
    expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length);
    expect(RANKS.map((r) => r.id)).toEqual(['S', 'A', 'B', 'C', 'extra']);
    for (const rank of RANKS) expect(GUIDES.some((g) => g.rank === rank.id), rank.id).toBe(true);
  });

  it('rates every guide and variant 1 to 5 and fills the sections the window shows', () => {
    for (const g of GUIDES) {
      expect(g.variants.length, `${g.id} variants`).toBeGreaterThan(0);
      expect(new Set(g.variants.map((v) => v.id)).size, `${g.id} variant ids`).toBe(g.variants.length);
      for (const v of g.variants) {
        const r = resolveVariant(g, v.id);
        for (const score of Object.values(r.ratings)) expect(score >= 1 && score <= 5, `${g.id}/${v.id} rating`).toBe(true);
        expect(r.steps.length, `${g.id}/${v.id} steps`).toBeGreaterThanOrEqual(3);
      }
      expect(g.loot.length, `${g.id} loot`).toBeGreaterThan(0);
      expect(g.tips.length, `${g.id} tips`).toBeGreaterThan(0);
      expect(g.pitfalls.length, `${g.id} pitfalls`).toBeGreaterThan(0);
      expect(g.sources.length, `${g.id} sources`).toBeGreaterThan(0);
      for (const s of g.sources) expect(s.url).toMatch(/^https:\/\//);
    }
  });

  it('falls back to the first variant and the guide\'s own steps', () => {
    const g = GUIDES.find((x) => x.variants.some((v) => !v.steps))!;
    const v = g.variants.find((x) => !x.steps)!;
    expect(resolveVariant(g, v.id).steps).toBe(g.steps);
    expect(resolveVariant(g, 'no-such-variant').id).toBe(g.variants[0]!.id);
  });

  it('gives every trade link a search or an exchange', () => {
    for (const g of GUIDES) for (const l of g.links) expect(!!l.search !== !!l.exchange, `${g.id}: ${l.label}`).toBe(true);
  });

  it('names real items, base types and stats (trade data of 14 Dec 2026)', () => {
    const exchange = new Set(names.exchange);
    const types = new Set(names.types);
    // An item the window draws is on the exchange (priced, with art) or has game art of its own.
    expect(guideItemNames().filter((n) => !exchange.has(n) && !guideArt(n))).toEqual([]);
    for (const { guide, key, search } of searches()) {
      if (search.type) expect(types.has(search.type) || GAME_DATA.has(search.type), `${guide} ${key}: type ${search.type}`).toBe(true);
      if (search.name) expect(types.has(search.name) || GAME_DATA.has(search.name), `${guide} ${key}: unique ${search.name}`).toBe(true);
      for (const f of search.stats ?? []) expect(stats.has(f.id), `${guide} ${key}: stat ${f.id}`).toBe(true);
    }
  });

  it('draws every tablet, waystone and bring item with game art', () => {
    for (const g of GUIDES) {
      for (const v of g.variants) {
        for (const t of v.tablets ?? []) expect(guideArt(t.unique ?? t.type), `${g.id}/${v.id}: ${t.unique ?? t.type}`).toBeDefined();
      }
    }
    expect(guideArt('Waystone (Tier 15)')).toMatch(/^https:\/\/cdn\.poe2db\.tw\/image\/.+\.webp$/);
    expect(guideArt('Not An Item')).toBeUndefined();
  });

  it('finds every button\'s search by the key the window sends, and nothing else', () => {
    for (const { guide, key, search } of searches()) {
      expect(guideSearch(GUIDES.find((g) => g.id === guide)!, key)?.search, `${guide} ${key}`).toBe(search);
    }
    const g = GUIDES[0]!;
    expect(guideSearch(g, `link-${g.links.length}`)).toBeUndefined();
    expect(guideSearch(g, 'nope-tablet-0')).toBeUndefined();
    expect(guideSearch(g, '../link-0')).toBeUndefined();
  });

  it('collects the currencies the window prices in', () => {
    const all = guideItemNames();
    expect(all).toEqual(expect.arrayContaining(['Divine Orb', 'Exalted Orb', 'Chaos Orb']));
    expect(new Set(all).size).toBe(all.length);
  });

  it('links steps and situations to guides and variants that exist', () => {
    const ids = new Set(GUIDES.map((g) => g.id));
    for (const g of GUIDES) {
      for (const s of [...g.steps, ...g.variants.flatMap((v) => v.steps ?? [])]) if (s.guide) expect(ids.has(s.guide), `${g.id} -> ${s.guide}`).toBe(true);
    }
    expect(SITUATIONS.length).toBeGreaterThan(0);
    for (const s of SITUATIONS) {
      expect(s.picks.length, s.id).toBeGreaterThan(0);
      for (const p of s.picks) {
        const g = GUIDES.find((x) => x.id === p.guide);
        expect(g, `${s.id}: ${p.guide}`).toBeDefined();
        if (p.variant) expect(g!.variants.some((v) => v.id === p.variant), `${s.id}: ${p.guide}/${p.variant}`).toBe(true);
      }
    }
  });

  it('links YouTube videos by id only', () => {
    const ids = guideVideoIds();
    expect(ids.size).toBeGreaterThan(0);
    for (const id of ids) expect(id).toMatch(/^[\w-]{11}$/);
    for (const g of GUIDES) for (const v of g.videos ?? []) expect(v.date, `${g.id} ${v.id}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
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

  it('finds every guide pick on its 1.0 tree, within the points a player has', () => {
    for (const g of GUIDES) {
      for (const v of g.variants) {
        for (const plan of v.atlas ?? []) {
          const where = `${g.id}/${v.id} ${plan.subtree}`;
          const route = routeAtlas(ATLAS.trees[plan.subtree], plan.nodes.map((n) => n.name));
          expect(route.missing, where).toEqual([]);
          expect(route.points, where).toBeGreaterThan(0);
          // 1.0: 75 paid points on the main Atlas (free nodes cost none).
          if (plan.subtree === 'Main') expect(route.points, where).toBeLessThanOrEqual(75);
          expect(new Set(plan.nodes.map((n) => n.name)).size, `${where}: a pick listed twice`).toBe(plan.nodes.length);
        }
      }
    }
  });

  it('marks the free nodes of the main Atlas, and counts no points for them', () => {
    const tree = ATLAS.trees.Main;
    const free = Object.entries(tree.nodes).filter(([, n]) => n.free).map(([id]) => Number(id));
    expect(free.length).toBeGreaterThan(0);
    expect(atlasPoints(tree, [tree.root, ...free])).toBe(0);
  });

  it('reads a choice keystone pick by its name', () => {
    const tree = ATLAS.trees.Expedition;
    expect(findAtlasNode(tree, 'Steady Development: Remnants')).toBe(findAtlasNode(tree, 'Steady Development'));
    expect(findAtlasNode(tree, 'No Such Node')).toBeUndefined();
    expect(atlasIconUrl('Art/X')).toBe('https://cdn.poe2db.tw/image/Art/X.webp');
  });

  it('numbers every choice a guide takes the way the game numbers the options', () => {
    for (const g of GUIDES) {
      for (const v of g.variants) {
        for (const plan of v.atlas ?? []) {
          for (const pick of plan.nodes) {
            if (!pick.name.includes(':')) continue;
            expect(atlasChoice(plan.subtree, pick.name), `${g.id}/${v.id} ${plan.subtree}: ${pick.name}`).toBeDefined();
          }
        }
      }
    }
    // Checked in game, 22 Dec 2026.
    expect(atlasChoice('Abyss', 'Balance of Power: Ulaman')?.number).toBe(3);
    expect(atlasChoice('Abyss', 'Vile Treasures: Omens')?.number).toBe(2);
    const pit = atlasChoice('Abyss', 'Lord of the Pit: Agitation');
    expect(pit).toMatchObject({ node: 'Lord of the Pit', option: 'Agitation', number: 2 });
    expect(pit?.options[1]?.lines).toEqual(['Abyssal Monsters have 10% increased Effectiveness for each closed Pit, up to 100%']);
    expect(atlasChoice('Main', 'Heart of Corruption: Rogue Exiles')?.options[0]?.lines).toEqual(['100% increased chance of Rogue Exiles', 'Rogue Exiles are Corrupted']);
    expect(atlasChoice('Main', 'the chosen path:  rogue exiles')?.number).toBe(4);
    expect(atlasChoice('Abyss', 'Balance of Power')).toBeUndefined();
    expect(atlasChoice('Abyss', 'Balance of Power: Nobody')).toBeUndefined();
    expect(atlasChoice('Main', 'Balance of Power: Ulaman')).toBeUndefined();
    // Any choice node shows its options, taken or not.
    expect(atlasChoiceNode('Breach', 'breeding program')?.options.map((o) => o.lines[0])).toEqual([
      'Lavish Wombgifts', 'Ornate Wombgifts', 'Banded Wombgifts', 'Signet Wombgifts',
    ]);
    expect(atlasChoiceNode('Breach', 'Sole Purpose: Destruction')).toBeUndefined();
  });

  it('lists options only for choice keystones on each tree', () => {
    for (const [id, nodes] of Object.entries(ATLAS_CHOICES)) {
      const tree = ATLAS.trees[id as keyof typeof ATLAS_CHOICES];
      for (const [name, options] of Object.entries(nodes)) {
        const node = findAtlasNode(tree, name);
        expect(node, `${id}: ${name}`).toBeDefined();
        expect(tree.nodes[node!]?.kind, `${id}: ${name}`).toBe('keystone');
        expect(options.length, `${id}: ${name}`).toBeGreaterThan(1);
        expect(new Set(options.map(([o]) => o)).size, `${id}: ${name}`).toBe(options.length);
        for (const [o, text] of options) expect(text.split('\n').every((l) => l.trim() === l && l.length > 0), `${id}: ${name}: ${o}`).toBe(true);
      }
    }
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
    // The levelling path: what each pick added, in order.
    expect(both.steps.map((s) => [...s].sort())).toEqual([[4, 5], [3, 6]]);
  });

  it('adds nothing for a pick already on the path, and skips free nodes in the count', () => {
    const node = (name: string, free = false) => ({ name, kind: 'small' as const, x: 0, y: 0, stats: [], ...(free ? { free } : {}) });
    const tree: AtlasTree = {
      root: 1,
      nodes: { 1: { ...node(''), kind: 'root' }, 2: node('Gift', true), 3: node('Beyond') },
      links: [[1, 2], [2, 3]],
    };
    const route = routeAtlas(tree, ['Beyond', 'Gift']);
    expect(route.steps).toEqual([[2, 3], []]);
    expect(route.points).toBe(1);
  });
});

describe('Atlas masters', () => {
  it('lays out each master as the game does: four rows of three, one row per tier', () => {
    for (const m of Object.values(ATLAS_MASTERS)) {
      expect(m.rows).toHaveLength(4);
      const ids = m.rows.flat().map((p) => p.id);
      expect(new Set(ids).size).toBe(12);
      m.rows.forEach((row, r) => {
        expect(row).toHaveLength(3);
        // Row r holds the passives numbered 3r+1 to 3r+3, in the panel's own order.
        const nums = row.map((p) => Number(p.id.replace(`${m.name}Keystone`, ''))).sort((a, b) => a - b);
        expect(nums).toEqual([3 * r + 1, 3 * r + 2, 3 * r + 3]);
        for (const p of row) {
          expect(p.lines.length).toBeGreaterThan(0);
          for (const line of p.lines) expect(line).toBe(line.trim());
        }
      });
    }
    // The game's Doryani panel (22 Dec 2026): Evolutionary Pressure top left, Stitch the Flesh next to it.
    expect(masterPassive('Doryani', 'evolutionary pressure')).toMatchObject({ row: 0, col: 0 });
    expect(masterPassive('Doryani', 'Stitch the Flesh')).toMatchObject({ row: 0, col: 1 });
    expect(masterPassive('Doryani', 'Volatile Connection')).toMatchObject({ row: 2, col: 2 });
    expect(masterPassive('Hilda', 'Stitch the Flesh')).toBeUndefined();
    expect(masterPassiveArt('HildaKeystone8', true)).toBe(
      'https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/AtlasMasters/HildaKeystoneActive8.webp',
    );
    expect(masterPassiveArt('HildaKeystone8', false)).toMatch(/AtlasMasters\/HildaKeystone8\.webp$/);
  });

  it('takes only passives the master has, spending every point a player has', () => {
    for (const g of GUIDES) {
      for (const v of g.variants) {
        if (!v.master) continue;
        const names = v.master.passives.map((p) => p.name);
        expect(names.length, `${g.id}/${v.id}`).toBe(MASTER_POINTS);
        expect(new Set(names).size, `${g.id}/${v.id}`).toBe(names.length);
        for (const name of names) expect(masterPassive(v.master.name, name), `${g.id}/${v.id}: ${name}`).toBeDefined();
      }
    }
  });

  it('gives every farm run in waystone maps a master', () => {
    for (const g of GUIDES) {
      for (const v of g.variants) if (v.waystone) expect(v.master, `${g.id}/${v.id}`).toBeDefined();
    }
  });
});

describe('tablet stash searches', () => {
  // The game's text with numbers in, one line per mod; ^ in a piece ties it to a line's start.
  const lines = TABLET_MOD_LINES.map((l) => l.replace(/#/g, '25'));
  const finds = (piece: string, line: string) => new RegExp(piece, 'i').test(line);

  it('finds each mod by a piece of text no other tablet mod has', () => {
    expect(new Set(TABLET_MOD_LINES).size).toBe(TABLET_MOD_LINES.length);
    for (const m of TABLET_MODS) {
      expect(TABLET_MOD_LINES, m.line).toContain(m.line);
      expect(m.find).not.toMatch(/"/);
      const hits = lines.filter((l) => finds(m.find, l));
      expect(hits, m.find).toEqual([m.line.replace(/#/g, '25')]);
      // Nor a tablet's base type or its uses line.
      for (const other of ['Abyss Tablet', 'Breach Tablet', 'Delirium Tablet', 'Expedition Tablet', 'Ritual Tablet', 'Irradiated Tablet', 'Overseer Tablet', 'Temple Tablet', 'Uses Remaining: 10']) {
        expect(finds(m.find, other), `${m.find} in ${other}`).toBe(false);
      }
    }
  });

  it('has a search for every tablet a guide asks for, within the search box\'s 250 characters', () => {
    for (const g of GUIDES) {
      for (const v of g.variants) {
        for (const t of v.tablets ?? []) {
          const searches = tabletSearches(t);
          expect(searches.length, `${g.id}/${v.id} ${t.unique ?? t.type}`).toBeGreaterThan(0);
          for (const s of searches) expect(s.value.length).toBeLessThanOrEqual(250);
        }
      }
    }
  });

  it('asks for the base and every must-have, then any one nice-to-have', () => {
    const t = {
      type: 'Breach Tablet',
      must: ['Map has 1 additional random Modifier', 'Map has 25-35% increased number of Rare Monsters'],
      nice: ['Monsters have increased Effectiveness', 'Increased Item Rarity'],
    };
    expect(tabletSearches(t)).toEqual([
      { label: 'Must have', value: '"breach tablet" "random mod" "number of rare"' },
      { label: 'Must + a nice one', value: '"breach tablet" "random mod" "number of rare" "^monsters have|items found"' },
    ]);
    // Each piece must match some line of a tablet that has the mods.
    const tablet = ['Breach Tablet', 'Map has 1 additional random Modifier', 'Map has 30% increased number of Rare Monsters', 'Monsters have 20% increased Effectiveness'];
    for (const piece of tabletSearches(t)[1]!.value.match(/"[^"]*"/g)!.map((p) => p.slice(1, -1))) {
      expect(tablet.some((line) => finds(piece, line)), piece).toBe(true);
    }
    expect(tabletSearches({ type: 'Abyss Tablet', unique: 'Unforeseen Consequences' })).toEqual([{ label: 'Find it', value: '"unforeseen consequences"' }]);
    expect(tabletSearches({ type: 'Temple Tablet' })).toEqual([{ label: 'Any roll', value: '"temple tablet"' }]);
    // A mod without a search piece gives no search, never a looser one.
    expect(tabletSearches({ type: 'Breach Tablet', must: ['Something new'] })).toEqual([]);
  });
});
