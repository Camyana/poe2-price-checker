import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readDrop } from '../src/core/trade-market/inbox';
import { addPin, listingFacts, pinSearch, samePin, type Pin } from '../src/core/trade-market/pins';
import { addRecord, addSent, searchKey, type TradeRecord } from '../src/core/trade-market/records';
import { InboxFolder, type InboxResult } from '../src/main/inbox-folder';

const BASE = 'https://www.pathofexile.com';
const bowQuery = { status: { option: 'securable' }, type: 'Double Limb Bow' };
const bowUrl = `${BASE}/trade2/search/poe2/Mock%20League?q=${encodeURIComponent(JSON.stringify({ query: bowQuery, sort: { price: 'asc' } }))}`;
const ring = JSON.parse(readFileSync(join(__dirname, 'fixtures/listings/fetched-items.json'), 'utf8')).ring[1];
const fetched = {
  id: 'listing-1',
  item: ring,
  listing: {
    indexed: '2026-12-21T10:00:00Z',
    account: { name: 'Seller#1234', lastCharacterName: 'SellerChar' },
    price: { type: '~price', amount: 4, currency: 'exalted' },
    whisper: '@SellerChar Hi, I would like to buy your Mind Eye',
    hideout_token: 'token',
  },
};

describe('Inbox drops', () => {
  it('reads searches given as ?q= addresses or as the body the site sends', () => {
    const drop = readDrop(
      {
        from: 'Claude',
        note: 'Bows for Gas Arrow',
        searches: [
          { url: bowUrl, title: '  Cheap   bows ', save: true },
          { query: { type: 'Sapphire Ring' }, league: 'Standard', note: 'Rings too' },
          { kind: 'exchange', body: { query: { status: { option: 'online' }, have: ['divine'], want: ['exalted'] } } },
        ],
      },
      BASE,
    );
    expect(drop.problems).toEqual([]);
    expect(drop.from).toBe('Claude');
    expect(drop.searches).toEqual([
      { kind: 'search', league: 'Mock League', body: { query: bowQuery, sort: { price: 'asc' } }, title: 'Cheap bows', note: 'Bows for Gas Arrow', save: true },
      // A search without a sort gets the site's own (cheapest first).
      { kind: 'search', league: 'Standard', body: { query: { type: 'Sapphire Ring' }, sort: { price: 'asc' } }, note: 'Rings too', save: false },
      {
        kind: 'exchange',
        body: { query: { status: { option: 'online' }, have: ['divine'], want: ['exalted'] }, sort: { have: 'asc' }, engine: 'new' },
        note: 'Bows for Gas Arrow',
        save: false,
      },
    ]);
    // The same search as when the site runs it, so it doesn't show twice in the history.
    expect(searchKey('search', drop.searches[0]!.body)).toBe(searchKey('search', { query: bowQuery, sort: { price: 'asc' } }));
  });

  it('takes pathofexile.com addresses with or without www', () => {
    const drop = readDrop({ searches: [bowUrl.replace('https://www.', 'https://')] }, BASE);
    expect(drop.problems).toEqual([]);
    expect(drop.searches[0]?.league).toBe('Mock League');
    expect(drop.from).toBe('Claude');
  });

  it('says what it left out, and why', () => {
    const drop = readDrop(
      {
        searches: [
          { url: `${BASE}/trade2/search/poe2/Standard/AbCdEf` },
          { url: 'https://example.com/trade2/search/poe2/Standard?q={}' },
          { sort: { price: 'asc' } },
          'not even an address',
        ],
        pins: [{ note: 'nothing to pin' }, { listing: { item: ring, listing: {} } }],
      },
      BASE,
    );
    expect(drop.searches).toEqual([]);
    expect(drop.pins).toEqual([]);
    expect(drop.problems).toHaveLength(6);
    expect(drop.problems[0]).toMatch(/^Search 1: the address has no \?q=/);
    expect(drop.problems[1]).toMatch(/^Search 2: .* is not a trade site search address/);
    expect(drop.problems[2]).toMatch(/^Search 3: no "query" object/);
    expect(drop.problems[4]).toMatch(/^Pin 1: needs "listing"/);
    expect(drop.problems[5]).toMatch(/^Pin 2: the listing has no "id"/);
    expect(readDrop([], BASE).problems).toEqual(['The file is not a JSON object.']);
    expect(readDrop({}, BASE).problems).toEqual(['Nothing to add: no "searches" or "pins".']);
  });

  it('reads pins: a fetch result (as it comes, or under "listing") or item text, with the search it came from', () => {
    const drop = readDrop(
      {
        searches: [{ url: bowUrl }],
        pins: [
          { listing: fetched, search: 0, note: 'Best value' },
          { ...fetched, id: 'listing-2' },
          { text: 'Item Class: Rings\r\nRarity: Rare\r\nMind Eye\r\nSapphire Ring', price: '3 divine', league: 'Standard', search: { query: { type: 'Sapphire Ring' } } },
          { listing: fetched, search: 4 },
        ],
      },
      BASE,
    );
    expect(drop.pins[0]).toMatchObject({ listing: { id: 'listing-1' }, league: 'Mock League', note: 'Best value', search: { kind: 'search', league: 'Mock League' } });
    expect(drop.pins[1]?.listing?.id).toBe('listing-2');
    expect(drop.pins[2]).toEqual({
      text: 'Item Class: Rings\nRarity: Rare\nMind Eye\nSapphire Ring',
      price: '3 divine',
      league: 'Standard',
      search: { kind: 'search', body: { query: { type: 'Sapphire Ring' }, sort: { price: 'asc' } } },
    });
    // A search number that names nothing: pinned without it, and said so.
    expect(drop.pins[3]?.search).toBeUndefined();
    expect(drop.problems).toEqual(['Pin 4: "search": 4 names no search in this drop (they count from 0); pinned without it.']);
  });
});

describe('Searches sent in', () => {
  const record = (over: Partial<TradeRecord> = {}): Omit<TradeRecord, 'runs'> => ({
    key: 'k',
    kind: 'search',
    league: 'L',
    body: { query: {} },
    title: 'Bow',
    details: [],
    at: 1,
    ...over,
  });

  it('go on top, unseen and not run yet; running one keeps who sent it', () => {
    let history = addRecord([], record({ key: 'other' }));
    history = addSent(history, { ...record(), from: 'Claude', note: 'Try this' });
    expect(history[0]).toMatchObject({ key: 'k', runs: 0, unseen: true, from: 'Claude', note: 'Try this' });
    // Run on the site: the site's name for it doesn't replace the one it was sent with.
    history = addRecord(history, record({ id: 'search1', total: 12, at: 2, title: 'Double Limb Bow', details: ['Instant buyout'] }));
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual({ ...record({ id: 'search1', total: 12, at: 2 }), runs: 1, from: 'Claude', note: 'Try this' });
    // Sent again after running: still counts the runs, unseen again.
    history = addSent(history, { ...record({ at: 3 }), from: 'Claude' });
    expect(history[0]).toMatchObject({ runs: 1, unseen: true, at: 3 });
    expect(history[0]?.total).toBeUndefined();
  });
});

describe('Pins', () => {
  const pin = (over: Partial<Pin<string>> = {}): Pin<string> => ({ id: 'p1', text: 'item', card: 'card', base: 'Sapphire Ring', pinnedAt: 1, ...over });

  it('keeps what a listing says: price, seller, whisper, instant buyout', () => {
    expect(listingFacts(fetched.listing)).toEqual({
      price: '4 exalted',
      seller: 'Seller#1234',
      character: 'SellerChar',
      whisper: '@SellerChar Hi, I would like to buy your Mind Eye',
      instant: true,
      listedAt: '2026-12-21T10:00:00Z',
    });
    expect(listingFacts(undefined)).toEqual({});
  });

  it('one pin per listing (or per item text): pinning again moves it up and keeps the note', () => {
    let pins = addPin([], pin({ id: 'a', listingId: 'L1', from: 'Claude', note: 'Best value' }));
    pins = addPin(pins, pin({ id: 'b', listingId: 'L2' }));
    pins = addPin(pins, pin({ id: 'c', listingId: 'L1', price: '5 exalted' }));
    expect(pins.map((p) => p.id)).toEqual(['a', 'b']);
    expect(pins[0]).toMatchObject({ price: '5 exalted', from: 'Claude', note: 'Best value' });
    expect(samePin({ text: 'x' }, { text: 'x' })).toBe(true);
    expect(samePin({ text: 'x', listingId: 'L1' }, { text: 'x' })).toBe(false);
    expect(addPin(pins, pin({ id: 'd', listingId: 'L3' }), 2).map((p) => p.id)).toEqual(['d', 'a']);
  });

  it("finds a listing again: its search narrowed to the seller's account", () => {
    const body = { query: { status: { option: 'securable' }, type: 'Sapphire Ring', filters: { trade_filters: { filters: { price: { max: 10 } } } } }, sort: { price: 'asc' } };
    const found = pinSearch(pin({ seller: 'Seller#1234', search: { kind: 'search', body } }));
    expect(found).toEqual({
      kind: 'search',
      body: {
        query: { status: { option: 'securable' }, type: 'Sapphire Ring', filters: { trade_filters: { filters: { price: { max: 10 }, account: { input: 'Seller#1234' } } } } },
        sort: { price: 'asc' },
      },
    });
    // The pin's own search isn't changed.
    expect(body.query.filters.trade_filters.filters).toEqual({ price: { max: 10 } });
    // No search: one for its name and base, any status.
    expect(pinSearch(pin({ seller: 'S#1', name: 'Mind Eye' }))?.body).toEqual({
      query: { status: { option: 'any' }, type: 'Sapphire Ring', name: 'Mind Eye', filters: { trade_filters: { filters: { account: { input: 'S#1' } } } } },
      sort: { price: 'asc' },
    });
    // An item that isn't a listing: a search for it.
    expect(pinSearch(pin())?.body).toEqual({ query: { status: { option: 'securable' }, type: 'Sapphire Ring' }, sort: { price: 'asc' } });
  });
});

describe('Inbox folder', () => {
  const folders: InboxFolder[] = [];
  afterEach(() => folders.splice(0).forEach((f) => f.stop()));

  it('takes each JSON file in, moves it to done/ and writes what became of it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poe2pc-inbox-'));
    const taken: unknown[] = [];
    const inbox = new InboxFolder(dir, async (raw): Promise<InboxResult> => {
      taken.push(raw);
      return { ok: true, added: ['Search: Bow'], problems: [] };
    });
    folders.push(inbox);
    await inbox.start();
    writeFileSync(join(dir, 'bows.json'), '\uFEFF{"searches":[]}');
    writeFileSync(join(dir, 'notes.txt'), 'not a drop');
    await inbox.scan();
    expect(taken).toEqual([{ searches: [] }]);
    expect(readdirSync(dir).sort()).toEqual(['done', 'notes.txt']);
    const done = readdirSync(join(dir, 'done')).sort();
    expect(done).toHaveLength(2);
    expect(done[0]).toMatch(/ bows\.json$/);
    const result = JSON.parse(readFileSync(join(dir, 'done', done[1]!), 'utf8'));
    expect(result).toMatchObject({ file: 'bows.json', ok: true, added: ['Search: Bow'], problems: [] });
  });

  it('waits for a file still being written, and refuses one that never becomes JSON', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poe2pc-inbox-'));
    const taken: unknown[] = [];
    const inbox = new InboxFolder(dir, async (raw) => {
      taken.push(raw);
      return { ok: true, added: [], problems: [] };
    });
    folders.push(inbox);
    await inbox.start();
    writeFileSync(join(dir, 'half.json'), '{"searches": [');
    await inbox.scan();
    // Fresh: left for later.
    expect(readdirSync(dir)).toContain('half.json');
    expect(taken).toEqual([]);
    // Old and still not JSON: refused, with the reason.
    const { utimesSync } = await import('node:fs');
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(dir, 'half.json'), old, old);
    await inbox.scan();
    expect(readdirSync(dir)).not.toContain('half.json');
    const result = readdirSync(join(dir, 'done')).find((n) => n.endsWith('.result.json'))!;
    expect(JSON.parse(readFileSync(join(dir, 'done', result), 'utf8'))).toMatchObject({ ok: false, problems: [expect.stringMatching(/^Not JSON/)] });
  });
});
