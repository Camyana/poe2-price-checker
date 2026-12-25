import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/core/config';
import { parseItem } from '../src/core/item/parser';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { sameOnEveryCopy, weighableLines } from '../src/core/pricing/stat-weights';
import type { Listing, PricingContext, SearchDraft } from '../src/core/pricing/types';
import { explicitId, StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const groups = fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result;
const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => new StatIndex(groups) } } as unknown as PricingContext;
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx) as Promise<SearchDraft>;

/** The lines a 2026-12-24 check found nothing for, on an amulet with a fractured and a desecrated prefix. */
const amulet = (energyShield: string, defences: string) => `Item Class: Amulets
Rarity: Rare
Doom Clasp
Stellar Amulet
--------
Item Level: 82
--------
{ ${energyShield}Prefix Modifier "Incandescent" (Tier: 1) — Energy Shield }
+97(90-100) to maximum Energy Shield
{ ${defences}Prefix Modifier "Impervious" (Tier: 1) — Defences }
30(27-32)% increased Global Armour, Evasion and Energy Shield
{ Suffix Modifier "of the Sniper" (Tier: 1) — Attack }
+3 to Level of all Projectile Skills`;

describe('fractured and desecrated mods in a price check', () => {
  it('are searched as any other mod, so the same item without them has the same search', async () => {
    const special = await draftOf(amulet('Fractured ', 'Desecrated '));
    const plain = await draftOf(amulet('', ''));
    // Still known for what they are.
    expect(special.stats.map((s) => s.source)).toEqual(expect.arrayContaining(['fractured', 'desecrated']));
    expect(buildSearchQuery(special)).toEqual(buildSearchQuery(plain));
    expect(JSON.stringify(buildSearchQuery(special))).toContain('explicit.stat_1177404658');
  });

  it('are searched as one with the same stat on another affix, which the site adds up', async () => {
    const bow = await draftOf(fixture('items/rare-bow-desecrated-advanced.txt').replace('{ Prefix Modifier "Cruel"', '{ Fractured Prefix Modifier "Cruel"'));
    for (const s of bow.stats) Object.assign(s, { enabled: /increased Physical Damage$/.test(s.label), min: s.itemValue });
    bow.statCount = undefined;
    expect(buildSearchQuery(bow).query.stats).toEqual([{ type: 'and', filters: [{ id: 'explicit.stat_1509134228', value: { min: 209 } }] }]);
  });

  it('leave no fractured or desecrated stat in the search, other ids for the same words included', async () => {
    for (const name of ['rare-bow-desecrated-advanced', 'rare-amulet-quality-advanced', 'abyss-amulet-advanced']) {
      const d = await draftOf(fixture(`items/${name}.txt`));
      const ids = d.stats.flatMap((s) => [s.id, ...(s.anyOf ?? [])]);
      expect(ids.filter((id) => explicitId(id) !== id)).toEqual([]);
    }
  });

  it('always have an explicit stat with the same hash on the site', () => {
    const entries = (id: string) => groups.find((g) => g.id === id)!.entries.map((e) => e.id);
    const explicit = new Set(entries('explicit'));
    expect([...entries('fractured'), ...entries('desecrated')].filter((id) => !explicit.has(explicitId(id)))).toEqual([]);
  });

  it('are the same line as a listing\'s when Weigh stats looks for lines every copy shares', async () => {
    const d = await draftOf(amulet('', 'Desecrated '));
    const line = weighableLines(d).find((l) => l.label.startsWith('30% increased Global'))!;
    const copy = (kind: 'fractured' | 'desecrated' | 'explicit'): Listing => ({
      amount: 5,
      currency: 'exalted',
      item: { baseType: 'Stellar Amulet', rarity: 'Rare', identified: true, properties: [], flags: [], mods: [{ text: line.label, kind, stat: `${kind}.stat_1177404658` }] },
    });
    expect(sameOnEveryCopy(line, [copy('desecrated'), copy('fractured'), copy('explicit')])).toBe(true);
  });
});
