import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { listedItem, markMatches } from '../src/core/pricing/listed-item';
import { normalSockets } from '../src/core/pricing/sockets';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import { fixture } from './helpers';
// Real /fetch items from the trade site (Dec 13, Conquerors of Wraeclast).
import fetched from './fixtures/listings/fetched-items.json';

// 2026-12-20: a 2-socket magic body armour had no Sockets line to switch on.
const COAT = fixture('items/magic-body-sockets.txt');
const HELMET = fixture('items/rare-helmet-es.txt');
const corrupted = (text: string) => `${text.trimEnd()}\n--------\nCorrupted\n`;

async function draftFor(text: string) {
  const ctx = {
    league: 'Mock',
    config: DEFAULT_CONFIG,
    data: { stats: async () => new StatIndex([]), baseTypes: async () => ({ resolve: () => undefined }) },
  } as unknown as PricingContext;
  return new SearchProvider().createDraft(parseItem(text), ctx);
}

const socketFilter = (draft: SearchDraft) =>
  (buildSearchQuery(draft).query.filters?.equipment_filters?.filters as Record<string, unknown> | undefined)?.total_augment_sockets;

describe('rune socket filter', () => {
  it("offers gear's sockets as a line that starts off", async () => {
    const draft = await draftFor(COAT);
    expect(draft.misc.sockets).toEqual({ enabled: false, value: { min: 2 } });
    expect(socketFilter(draft)).toBeUndefined();
  });

  it('searches that many sockets and up once switched on', async () => {
    const draft = await draftFor(COAT);
    draft.misc.sockets!.enabled = true;
    expect(socketFilter(draft)).toEqual({ min: 2 });
  });

  it('starts on when the sockets can no longer change', async () => {
    const draft = await draftFor(corrupted(HELMET));
    expect(draft.misc.corrupted?.value).toBe(true);
    expect(draft.misc.sockets).toEqual({ enabled: true, value: { min: 1 } });
    expect(socketFilter(draft)).toEqual({ min: 1 });
  });

  it('starts on with more sockets than the kind takes', async () => {
    const draft = await draftFor(HELMET.replace('Sockets: S', 'Sockets: S S'));
    expect(draft.misc.sockets).toEqual({ enabled: true, value: { min: 2 } });
  });

  it('leaves gear without sockets and skill gems without the line', async () => {
    expect((await draftFor(fixture('items/rare-body-quality.txt'))).misc.sockets).toBeUndefined();
    const gem = await draftFor(fixture('items/gem.txt'));
    expect(gem.misc.sockets).toBeUndefined();
  });

  it('knows how many sockets each kind takes', () => {
    const kind = (itemClass: string, baseType = '', name?: string, rarity: 'Rare' | 'Unique' = 'Rare') =>
      normalSockets({ itemClass, baseType, name, rarity });
    expect(kind('Body Armours')).toBe(2);
    expect(kind('Quarterstaves')).toBe(2);
    expect(kind('Helmets')).toBe(1);
    expect(kind('Shields')).toBe(1);
    expect(kind('Rings')).toBe(0);
    expect(kind('Rings', 'Grasping Ring')).toBe(1);
    expect(kind('Body Armours', 'Silk Robe', 'Morior Invictus', 'Unique')).toBe(4);
  });

  it("highlights a listing's sockets while the line is on", () => {
    const bow = listedItem(fetched.bow[0])!;
    const draft = (enabled: boolean): SearchDraft => ({
      kind: 'search',
      provider: 'trade-search',
      league: 'Mock',
      status: 'online',
      stats: [],
      misc: { sockets: { enabled, value: { min: 2 } } },
    });
    expect(markMatches(bow, draft(false)).sockets?.matched).toBeUndefined();
    expect(markMatches(bow, draft(true)).sockets?.matched).toBe(true);
  });
});
