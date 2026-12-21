import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { baseTypeFilter, itemCategory } from '../src/core/pricing/base-type';
import { anyCopyDraft, weighKey } from '../src/core/pricing/stat-weights';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import { fixture } from './helpers';

// 2026-12-20: a rare Wyrmscale Coat priced only against Wyrmscale Coats
// (2-4 div asks), while Slipstrike Vests with the same evasion and
// resistances asked 1-2 div. The player asked to switch the base off.
const RARE_BODY = fixture('items/rare-body-quality.txt');
const MAGIC_BODY = fixture('items/magic-body-sockets.txt');

async function draftFor(text: string, resolve: (name: string) => string | undefined = () => undefined) {
  const ctx = {
    league: 'Mock',
    config: DEFAULT_CONFIG,
    data: { stats: async () => new StatIndex([]), baseTypes: async () => ({ resolve }) },
  } as unknown as PricingContext;
  return new SearchProvider().createDraft(parseItem(text), ctx);
}

const typeFilters = (draft: SearchDraft) =>
  buildSearchQuery(draft).query.filters?.type_filters?.filters as Record<string, unknown> | undefined;

describe('item category', () => {
  it("maps the game's item classes to the trade site's categories", () => {
    expect(itemCategory('Body Armours')).toEqual({ id: 'armour.chest', label: 'Body Armour' });
    expect(itemCategory('Helmets')?.id).toBe('armour.helmet');
    expect(itemCategory('Gloves')?.id).toBe('armour.gloves');
    expect(itemCategory('Boots')?.id).toBe('armour.boots');
    expect(itemCategory('Tower Shields')?.id).toBe('armour.towershield');
    expect(itemCategory('Shields')?.id).toBe('armour.shield');
    expect(itemCategory('Foci')?.id).toBe('armour.focus');
    expect(itemCategory('Rings')?.id).toBe('accessory.ring');
    expect(itemCategory('One Hand Maces')?.id).toBe('weapon.onemace');
    expect(itemCategory('Two Hand Swords')?.id).toBe('weapon.twosword');
    expect(itemCategory('Quarterstaves')?.id).toBe('weapon.warstaff');
    expect(itemCategory('Trap Tools')?.id).toBe('weapon.trap');
    expect(itemCategory('Traps')?.id).toBe('weapon.trap');
    expect(itemCategory('Staves')?.id).toBe('weapon.staff');
    expect(itemCategory('Charms')?.id).toBe('flask.charm');
    expect(itemCategory('Jewels')?.id).toBe('jewel');
  });

  it('has none for kinds the site files elsewhere', () => {
    expect(itemCategory('Waystones')).toBeUndefined();
    expect(itemCategory('Stackable Currency')).toBeUndefined();
    expect(itemCategory('Skill Gems')).toBeUndefined();
  });

  it('gives no line to uniques, whose name pins them', () => {
    expect(baseTypeFilter({ rarity: 'Unique', itemClass: 'Body Armours' })).toBeUndefined();
    expect(baseTypeFilter({ rarity: 'Rare', itemClass: 'Body Armours' })).toEqual({
      enabled: true,
      category: 'armour.chest',
      categoryLabel: 'Body Armour',
    });
  });
});

describe('base type filter', () => {
  it('starts on: the search keeps its own base, with no category', async () => {
    const draft = await draftFor(RARE_BODY);
    expect(draft.base).toEqual({ enabled: true, category: 'armour.chest', categoryLabel: 'Body Armour' });
    const query = buildSearchQuery(draft).query;
    expect(query.type).toBe('Elegant Plate');
    expect(typeFilters(draft)?.category).toBeUndefined();
  });

  it('searches every base of the kind once switched off', async () => {
    const draft = await draftFor(RARE_BODY);
    draft.base!.enabled = false;
    const query = buildSearchQuery(draft).query;
    expect(query.type).toBeUndefined();
    expect(typeFilters(draft)?.category).toEqual({ option: 'armour.chest' });
    // The rest of the search is the same: rarity still applies.
    expect(typeFilters(draft)?.rarity).toEqual({ option: 'nonunique' });
  });

  it("uses a magic item's resolved base", async () => {
    const draft = await draftFor(MAGIC_BODY, () => 'Wyrmscale Coat');
    expect(draft.type).toBe('Wyrmscale Coat');
    expect(draft.base?.category).toBe('armour.chest');
    expect(buildSearchQuery(draft).query.type).toBe('Wyrmscale Coat');
  });

  it('leaves uniques and waystones without it', async () => {
    expect((await draftFor(fixture('items/unique-body.txt'))).base).toBeUndefined();
    const waystone = await draftFor(fixture('items/waystone.txt'));
    expect(waystone.base).toBeUndefined();
    expect(typeFilters(waystone)?.category).toEqual({ option: 'map.waystone' });
  });

  it("keeps the choice in Weigh stats' any-copy search, and weighs each choice apart", async () => {
    const draft = await draftFor(RARE_BODY);
    const own = weighKey(draft);
    draft.base!.enabled = false;
    const any = anyCopyDraft(draft);
    expect(buildSearchQuery(any).query.type).toBeUndefined();
    expect(typeFilters(any)?.category).toEqual({ option: 'armour.chest' });
    expect(weighKey(draft)).not.toBe(own);
  });
});
