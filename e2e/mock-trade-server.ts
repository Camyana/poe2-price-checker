import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A stand-in for www.pathofexile.com/api/trade2 so end-to-end tests are
 * fast, offline and never touch the real rate limits.
 */
export interface MockTradeServer {
  url: string;
  /** Bodies of every POST /search, in order. */
  searches: unknown[];
  exchanges: unknown[];
  /** Query strings of every poe.ninja Currency Exchange overview request. */
  ninja: string[];
  /** Hours (unix seconds) of every Currency Exchange history request. */
  history: number[];
  /**
   * Answers to fail with, each used once, by the first request whose path
   * contains `path` (like the trade site's 502s, 429s or a rejected search).
   */
  failures: MockFailure[];
  /** Slow answers, each used once, by the first request whose path contains `path`. */
  delays: MockDelay[];
  /** Art for the trade site's items by id ("divine" -> image URL). None unless a test sets it. */
  images: Record<string, string>;
  close(): Promise<void>;
}

export interface MockDelay {
  path: string;
  ms: number;
}

export interface MockFailure {
  path: string;
  status: number;
  body?: string;
  headers?: Record<string, string>;
}

const stats = JSON.parse(readFileSync(join(__dirname, '../test/fixtures/stats.json'), 'utf8'));

/**
 * Every search listing sells this real ring (from a live /fetch), for the
 * hover card. Its icon is dropped so the overlay header stays offline.
 */
const { icon: _icon, ...LISTED_ITEM } = JSON.parse(readFileSync(join(__dirname, '../test/fixtures/listings/fetched-items.json'), 'utf8')).ring[1];

/**
 * Bows for the listings panel (listings.spec.ts): 23 of 140 can be fetched,
 * real items (from a live /fetch) with a drawn bow as their art, sold as
 * instant buyouts from 1 to 23 exalted.
 */
export const LISTED_BASE = 'Double Limb Bow';
const BOW_COUNT = 23;
const BOW_ART = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='104' height='208' viewBox='0 0 104 208'><path d='M30 8 C96 50 96 158 30 200' fill='none' stroke='#8a6a3c' stroke-width='9'/><path d='M30 8 L30 200' stroke='#cfc6b2' stroke-width='1.5'/><rect x='70' y='88' width='14' height='32' rx='4' fill='#4a2f1c'/></svg>",
)}`;
const BOWS = (JSON.parse(readFileSync(join(__dirname, '../test/fixtures/listings/fetched-items.json'), 'utf8')).bow as object[]).map((b) => ({ ...b, icon: BOW_ART }));

const RATE_HEADERS = {
  'X-Rate-Limit-Policy': 'trade-search-request-limit',
  'X-Rate-Limit-Rules': 'Ip',
  'X-Rate-Limit-Ip': '8:10:60',
  'X-Rate-Limit-Ip-State': '1:10:0',
};

const PRICES = [4, 5, 6, 7, 9];

/**
 * A stand-in for the trade site's search page (2026-12-21): a `?q=` address
 * runs its search through the API like the site does, moves to the search's
 * own address, fetches the first three results and lists them with the
 * site's markup (`.resultset .row[data-id]`, buttons in `.right .details`).
 */
const TRADE_PAGE = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Trade - Path of Exile (mock)</title>
<style>body{background:#0c0c0c;color:#ddd;font:14px sans-serif;margin:0;padding:16px}.row{display:flex;gap:12px;border:1px solid #333;margin:6px 0;padding:8px}.middle{flex:1}</style>
</head><body><h1>Mock trade</h1><div class="resultset"></div>
<script>
(async () => {
  const [, , kind, realm, league] = location.pathname.split('/');
  const q = new URLSearchParams(location.search).get('q');
  if (!q) return;
  const body = JSON.parse(q);
  const post = (path, data) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }).then((r) => r.json());
  if (kind === 'exchange') {
    const res = await post('/api/trade2/exchange/' + realm + '/' + league, { query: body.exchange, sort: { have: 'asc' }, engine: 'new' });
    history.replaceState(null, '', '/trade2/exchange/' + realm + '/' + league + '/' + res.id);
    return;
  }
  const res = await post('/api/trade2/search/' + realm + '/' + league, { query: body.query, sort: body.sort });
  history.replaceState(null, '', '/trade2/search/' + realm + '/' + league + '/' + res.id);
  const fetched = await fetch('/api/trade2/fetch/' + res.result.slice(0, 3).join(',') + '?query=' + res.id + '&realm=poe2').then((r) => r.json());
  const set = document.querySelector('.resultset');
  for (const l of fetched.result) {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.id = l.id;
    row.innerHTML = '<div class="left"></div><div class="middle"></div><div class="right"><div class="details"><button class="btn btn-xs btn-default direct-btn">Travel to Hideout</button></div></div>';
    row.querySelector('.middle').textContent = (l.item.name || '') + ' ' + l.item.typeLine + ' - ' + l.listing.price.amount + ' ' + l.listing.price.currency;
    set.append(row);
  }
})();
</script></body></html>`;

/**
 * Items for weighing stats (stat-weights.spec.ts): a made-up unique ring,
 * searched by name, and rare Broadswords, searched by type. Their listings
 * ask PRICES times a factor that depends on the one filter on: maximum Life
 * drives the price (x3), Fire Resistance adds a little (x1.2), nobody lists
 * one with a Lightning Resistance roll as good, Physical DPS drives a
 * sword's price (x2.5), and with two or more filters on they ask x3.5.
 */
export const WEIGHED_UNIQUE = 'Glimmerband';
export const WEIGHED_BASE = 'Broadsword';
const WEIGHTS: Record<string, { factor: number; total: number }> = {
  'explicit.stat_3299347043': { factor: 3, total: 8 },
  'explicit.stat_3372524247': { factor: 1.2, total: 20 },
  'explicit.stat_1671376347': { factor: 1, total: 0 },
  pdps: { factor: 2.5, total: 12 },
};

type WeighedQuery = { query?: { stats?: { filters?: { id: string }[] }[]; filters?: { equipment_filters?: { filters?: Record<string, unknown> } } } };

function weighedSearch(id: string, body: WeighedQuery) {
  const on = [
    ...(body.query?.stats ?? []).flatMap((g) => g.filters ?? []).map((f) => f.id),
    ...Object.keys(body.query?.filters?.equipment_filters?.filters ?? {}),
  ];
  const { factor, total } = on.length === 0 ? { factor: 1, total: 42 } : on.length > 1 ? { factor: 3.5, total: 5 } : (WEIGHTS[on[0]!] ?? { factor: 1, total: 42 });
  return { id, result: total ? PRICES.map((_, i) => `w${factor}x${i}`) : [], total };
}

/**
 * A unique ring nobody lists as good in every roll (closest.spec.ts): a
 * search needing all of its filters finds nothing; "match n of m" finds
 * PRICES copies.
 */
export const CLOSEST_UNIQUE = 'Nearmiss Loop';

function closestSearch(id: string, body: { query?: { stats?: { type: string }[] } }) {
  const counted = (body.query?.stats ?? []).some((g) => g.type === 'count');
  return { id, result: counted ? PRICES.map((_, i) => `hash${i}`) : [], total: counted ? PRICES.length : 0 };
}

/** A sword drawn in one colour, as a unique's art (data URLs pass the overlay's CSP offline). */
function swordArt(blade: string, hilt: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 47 141'><path d='M23.5 3 L30 92 L17 92 Z' fill='${blade}' stroke='#111' stroke-width='1'/><rect x='8' y='92' width='31' height='7' rx='2' fill='${hilt}'/><rect x='21' y='99' width='5' height='28' fill='#4a2f1c'/><circle cx='23.5' cy='132' r='6' fill='${hilt}'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Two uniques share the Shortsword base, as on the live site (2026-12-15):
 * an unidentified one could be either. Searched by name, each lists one
 * copy with its art.
 */
export const UNIQUE_SHORTSWORDS: Record<string, string> = {
  Redbeak: swordArt('#d8443a', '#7a1d18'),
  Bluefang: swordArt('#6fa8ff', '#c9a24a'),
};

/**
 * White bases for the Valuable bases page (base-values.spec.ts): what each
 * asks, in divine orbs, by what is searched: extra sockets, quality or
 * neither, and at item level 82 and up or any. Each ask is its own seller.
 */
export const WHITE_BASES: Record<string, Record<string, number[]>> = {
  'Vile Robe': { 'sockets 82': [22, 23, 23, 25], 'sockets 0': [5, 6, 6, 6], 'quality 82': [2.5, 3, 3], 'quality 0': [1.2, 1.5, 1.5], 'plain 82': [0.4, 0.5, 0.5], 'plain 81': [0.1, 0.1, 0.1] },
  'Sirenscale Gloves': { 'sockets 82': [12, 12, 13], 'sockets 0': [3, 3, 4], 'quality 82': [90], 'quality 0': [40, 60] },
  'Sandsworn Sandals': { 'sockets 82': [24, 25, 26], 'sockets 0': [2, 2, 2] },
  'Ancestral Tiara': { 'sockets 82': [47, 48, 49], 'sockets 0': [9, 10, 10], 'quality 82': [], 'plain 82': [1.5, 2, 2], 'plain 81': [0.5, 0.6, 0.6] },
};

type BaseQueryBody = { query?: { type?: string; filters?: { type_filters?: { filters?: Record<string, { min?: number }> }; equipment_filters?: { filters?: Record<string, unknown> } } } };

function whiteBaseSearch(id: string, body: BaseQueryBody) {
  const type = body.query?.filters?.type_filters?.filters ?? {};
  const kind = body.query?.filters?.equipment_filters?.filters?.total_augment_sockets ? 'sockets' : type.quality ? 'quality' : 'plain';
  const asks = WHITE_BASES[body.query!.type!]![`${kind} ${type.ilvl?.min ?? 0}`] ?? [];
  return { id, result: asks.map((ask, i) => `base${i}:${ask}`), total: asks.length };
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data ? JSON.parse(data) : undefined));
  });
}

export async function startMockTradeServer(): Promise<MockTradeServer> {
  const searches: unknown[] = [];
  const exchanges: unknown[] = [];
  const ninja: string[] = [];
  const history: number[] = [];
  const failures: MockFailure[] = [];
  const delays: MockDelay[] = [];
  const images: Record<string, string> = {};
  const now = Date.now();

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    // Only searches, fetches and exchange queries carry the rate limit, so the
    // one-off data lookups (leagues, stats, currency art) don't use up the
    // search budget of a test that searches a few times.
    const limited = !path.startsWith('/api/trade2/data/');
    const send = (body: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...(limited ? RATE_HEADERS : {}) });
      res.end(JSON.stringify(body));
    };

    const delay = delays.findIndex((d) => path.includes(d.path));
    if (delay >= 0) {
      const d = delays.splice(delay, 1)[0]!;
      await new Promise((resolve) => setTimeout(resolve, d.ms));
    }

    const failure = failures.findIndex((f) => path.includes(f.path));
    if (failure >= 0) {
      const f = failures.splice(failure, 1)[0]!;
      res.writeHead(f.status, { 'Content-Type': 'text/html', ...(limited ? RATE_HEADERS : {}), ...f.headers });
      res.end(f.body ?? '');
      return;
    }

    if (path === '/api/trade2/data/leagues') {
      return send({ result: [{ id: 'Standard', realm: 'poe2' }, { id: 'Mock League', realm: 'poe2' }] });
    }
    if (path === '/api/trade2/data/stats') return send(stats);
    // poe.ninja's Currency Exchange overview: 1 div = 70 ex, a chaos is 6 ex.
    if (path === '/poe2/api/economy/exchange/current/overview') {
      ninja.push(url.search);
      if (url.searchParams.get('type') !== 'Currency') return send({ core: { primary: 'divine', rates: { exalted: 70 } }, lines: [], items: [] });
      return send({
        core: { primary: 'divine', secondary: 'exalted', rates: { exalted: 70, chaos: 11.6667 }, items: [] },
        lines: [
          { id: 'divine', primaryValue: 1, volumePrimaryValue: 5000 },
          { id: 'exalted', primaryValue: 1 / 70, volumePrimaryValue: 4800 },
          { id: 'chaos', primaryValue: 6 / 70, volumePrimaryValue: 1234.5, sparkline: { totalChange: 12.4 } },
        ],
        items: [
          { id: 'divine', detailsId: 'divine-orb' },
          { id: 'exalted', detailsId: 'exalted-orb' },
          { id: 'chaos', detailsId: 'chaos-orb' },
        ],
      });
    }
    // poe.ninja's unique prices: both Shortsword uniques are Tier 1 (2 and 1.5 div).
    if (path === '/poe2/api/economy/stash/current/item/overview') {
      if (url.searchParams.get('type') !== 'UniqueWeapons') return send({ lines: [] });
      return send({
        lines: [
          { name: 'Redbeak', baseType: 'Shortsword', primaryValue: 2, listingCount: 40 },
          { name: 'Bluefang', baseType: 'Shortsword', primaryValue: 1.5, listingCount: 25 },
          { name: 'Bluefang', baseType: 'Shortsword', primaryValue: 9, listingCount: 2, corrupted: true },
        ],
      });
    }
    // poe.ninja's daily history: chaos went 5 -> 5.5 -> 6 ex over three days.
    if (path === '/poe2/api/economy/exchange/current/details') {
      const day = (ago: number) => new Date(Math.floor(now / 86_400_000) * 86_400_000 - ago * 86_400_000).toISOString();
      if (url.searchParams.get('id') !== 'chaos-orb') return send({ pairs: [] });
      return send({
        item: { id: 'chaos', name: 'Chaos Orb' },
        pairs: [
          {
            id: 'exalted',
            rate: 6,
            volumePrimaryValue: 900,
            history: [
              { timestamp: day(0), rate: 6, volumePrimaryValue: 900 },
              { timestamp: day(1), rate: 5.5, volumePrimaryValue: 400 },
              { timestamp: day(2), rate: 5, volumePrimaryValue: 100 },
            ],
          },
          { id: 'divine', rate: 0.0857, volumePrimaryValue: 300, history: [{ timestamp: day(0), rate: 0.0857, volumePrimaryValue: 300 }] },
        ],
      });
    }
    // GGG's hourly Currency Exchange digests: 1 div = 70 ex, chaos between 5 and 6 ex.
    if (path.startsWith('/api/currency-exchange/poe2/')) {
      const id = Number(path.split('/').pop());
      history.push(id);
      const EX = 'Metadata/Items/Currency/CurrencyAddModToRare';
      const DIV = 'Metadata/Items/Currency/CurrencyModValues';
      const CHAOS = 'Metadata/Items/Currency/CurrencyRerollRare';
      const market = (a: string, b: string, va: number, vb: number) => ({
        league: 'Mock League',
        market_id: `${a}|${b}`,
        market_pair: [a, b],
        volume_traded: { [a]: va, [b]: vb },
      });
      const chaosPrice = 5 + ((id / 3600) % 3) * 0.5;
      return send({
        next_change_id: id + 3600,
        markets: [market(DIV, EX, 10, 700), market(CHAOS, EX, 100, 100 * chaosPrice)],
      });
    }
    if (path === '/api/trade2/data/static') {
      return send({
        result: [
          {
            id: 'Currency',
            label: 'Currency',
            entries: [
              { id: 'exalted', text: 'Exalted Orb', image: images.exalted },
              { id: 'divine', text: 'Divine Orb', image: images.divine },
              { id: 'chaos', text: 'Chaos Orb' },
              { id: 'annul', text: 'Orb of Annulment' },
            ],
          },
          {
            // A filter knows these as "Uncut Skill Gem" + GemLevel (gem-levels.ts).
            id: 'UncutGems',
            label: 'Uncut Gems',
            entries: [
              { id: 'uncut-skill-gem-17', text: 'Uncut Skill Gem (Level 17)' },
              { id: 'uncut-skill-gem-18', text: 'Uncut Skill Gem (Level 18)' },
              { id: 'uncut-spirit-gem-18', text: 'Uncut Spirit Gem (Level 18)' },
            ],
          },
        ],
      });
    }
    if (path === '/api/trade2/data/items') {
      return send({
        result: [
          { id: 'accessory', label: 'Accessories', entries: [{ type: 'Sapphire Ring' }] },
          // Gems a Runeshape Combinations list can give.
          { id: 'gem', label: 'Gems', entries: [{ type: 'Conductive Runes' }, { type: 'Repulsion' }, { type: 'Concussive Runes' }] },
          {
            id: 'weapon',
            label: 'Weapons',
            entries: [
              { type: 'Shortsword' },
              ...Object.keys(UNIQUE_SHORTSWORDS).map((name) => ({ type: 'Shortsword', name, text: `${name} Shortsword`, flags: { unique: true } })),
              // A Runemastered copy, so the list can tell which copies the game no longer has.
              { type: 'Runemastered Shortsword', name: 'Redbeak', text: 'Redbeak Runemastered Shortsword', flags: { unique: true } },
            ],
          },
        ],
      });
    }
    // The trade site's own pages, for the Trade market's <webview>.
    if (req.method === 'GET' && /^\/trade2\/(search|exchange)\/poe2\//.test(path)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(TRADE_PAGE);
      return;
    }
    if (req.method === 'POST' && path.startsWith('/api/trade2/search/poe2/')) {
      const body = (await readBody(req)) as { query?: { name?: string; type?: string; status?: { option?: string } } };
      searches.push(body);
      if (body.query?.name === WEIGHED_UNIQUE || body.query?.type === WEIGHED_BASE) {
        return send(weighedSearch(`search${searches.length}`, body as WeighedQuery));
      }
      if (body.query?.type && WHITE_BASES[body.query.type]) return send(whiteBaseSearch(`search${searches.length}`, body as BaseQueryBody));
      if (body.query?.type === LISTED_BASE) {
        return send({ id: `search${searches.length}`, result: Array.from({ length: BOW_COUNT }, (_, i) => `bow${i}`), total: 140 });
      }
      if (body.query?.name === CLOSEST_UNIQUE) return send(closestSearch(`search${searches.length}`, body as WeighedQuery));
      // The unique picker looking up art: one listing of that unique, any status.
      const name = body.query?.name;
      if (name && UNIQUE_SHORTSWORDS[name] && body.query?.status?.option === 'any') {
        return send({ id: `art-${searches.length}`, result: [`art:${name}`], total: 1 });
      }
      return send({ id: `search${searches.length}`, result: PRICES.map((_, i) => `hash${i}`), total: 42 });
    }
    if (path.startsWith('/api/trade2/fetch/')) {
      const hashes = path.split('/').pop()!.split(',');
      const art = hashes.find((h) => decodeURIComponent(h).startsWith('art:'));
      if (art) {
        const name = decodeURIComponent(art).slice(4);
        return send({
          result: [
            {
              id: art,
              listing: { indexed: new Date(now).toISOString(), account: { name: 'ArtSeller#0001' }, price: { type: '~price', amount: 1, currency: 'chaos' } },
              item: { rarity: 'Unique', name, typeLine: 'Shortsword', baseType: 'Shortsword', identified: true, icon: UNIQUE_SHORTSWORDS[name], w: 1, h: 3 },
            },
          ],
        });
      }
      return send({
        result: hashes.map((id, i) => {
          // A weighed unique's copy: "w<factor>x<index>".
          const weighed = /^w([\d.]+)x(\d+)$/.exec(decodeURIComponent(id));
          // A white base's ask in divine: "base<index>:<amount>".
          const base = /^base\d+:([\d.]+)$/.exec(decodeURIComponent(id));
          const bow = /^bow(\d+)$/.exec(id);
          if (bow) {
            const n = Number(bow[1]);
            return {
              id,
              listing: {
                indexed: new Date(now - n * 5 * 3_600_000).toISOString(),
                account: { name: `BowSeller${n}#0001` },
                price: { type: '~price', amount: n + 1, currency: 'exalted' },
                fee: 1500 * (n + 1),
              },
              item: BOWS[n % BOWS.length],
            };
          }
          const amount = base ? Number(base[1]) : weighed ? Math.round(PRICES[Number(weighed[2])]! * Number(weighed[1]) * 100) / 100 : (PRICES[i] ?? 10);
          return {
            id,
            listing: {
              indexed: new Date(now - i * 3_600_000).toISOString(),
              account: { name: `MockSeller${i}#0001`, online: i === 2 ? null : { league: 'Mock League' } },
              price: { type: '~price', amount, currency: base ? 'divine' : 'exalted' },
            },
            item: LISTED_ITEM,
          };
        }),
      });
    }
    if (req.method === 'POST' && path.startsWith('/api/trade2/exchange/poe2/')) {
      const body = (await readBody(req)) as { query: { want: string[] } };
      exchanges.push(body);
      // [price, currency paid, items got, stock]
      const bulk = (want: string, offers: [number, string, number, number][]) =>
        send({
          id: `ex-${want}`,
          total: offers.length,
          result: Object.fromEntries(
            offers.map(([amount, currency, got, stock], i) => [
              `${want}${i}`,
              {
                id: `${want}${i}`,
                listing: {
                  account: { name: `Bulk#${i + 1}`, online: {} },
                  indexed: new Date(now - i * 600_000).toISOString(),
                  offers: [{ exchange: { currency, amount }, item: { currency: want, amount: got, stock } }],
                },
              },
            ]),
          ),
        });
      const want = body.query.want[0];
      if (want === 'divine') {
        return bulk('divine', [
          [1, 'exalted', 1, 2],
          [68, 'exalted', 1, 20],
          [70, 'exalted', 1, 40],
          [70, 'exalted', 1, 6],
          [72, 'exalted', 1, 9],
        ]);
      }
      if (want === 'annul') {
        return bulk('annul', [
          [1, 'exalted', 1, 3], // a 1:1 placeholder
          [4, 'exalted', 1, 16],
          [5, 'exalted', 1, 5],
          [6, 'exalted', 1, 102],
          [1, 'divine', 10, 50],
        ]);
      }
      if (want === 'chaos') {
        return bulk('chaos', [
          [1, 'exalted', 1, 3], // a 1:1 placeholder
          [4, 'exalted', 1, 16],
          [5, 'exalted', 1, 5],
          [6, 'exalted', 1, 102],
          [1, 'divine', 10, 50],
        ]);
      }
      return send({
        id: 'ex1',
        total: 2,
        result: {
          a: {
            id: 'a',
            listing: {
              account: { name: 'Bulk#1' },
              offers: [{ exchange: { currency: 'divine', amount: 1 }, item: { currency: 'exalted', amount: 33, stock: 2000 } }],
            },
          },
          b: {
            id: 'b',
            listing: {
              account: { name: 'Bulk#2' },
              offers: [{ exchange: { currency: 'divine', amount: 1 }, item: { currency: 'exalted', amount: 30, stock: 500 } }],
            },
          },
        },
      });
    }
    send({ error: { code: 404, message: `Mock has no route for ${path}` } }, 404);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    searches,
    exchanges,
    ninja,
    history,
    failures,
    delays,
    images,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
