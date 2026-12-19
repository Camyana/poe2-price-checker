import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { SearchProvider } from '../src/core/pricing/search-provider';
import { estimateValue } from '../src/core/pricing/estimate';
import {
  anyCopyDraft,
  anyCopyLabel,
  judge,
  linesThatMatter,
  oneLineDraft,
  priceOf,
  sameOnEveryCopy,
  weighableLines,
  weighKey,
  weighStats,
  type WeighLine,
  type WeighReport,
} from '../src/core/pricing/stat-weights';
import type { Listing, PriceResult, PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => live } } as unknown as PricingContext;
const draftOf = (text: string) => new SearchProvider().createDraft(parseItem(text), ctx);

/** A real Waveshaper (2026-12-14), advanced copy: every unique line rolls. */
const WAVESHAPER = fixture('items/unique-body-advanced.txt');

/** A rare sword whose physical damage a mod raises. */
const SWORD = `Item Class: One Hand Swords
Rarity: Rare
Doom Edge
Broadsword
--------
One Hand Sword
Physical Damage: 40-75 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.50
--------
Requires: Level 50
--------
Item Level: 80
--------
120% increased Physical Damage
+11 to Strength
`;

/** A rare ring with two resistances. */
const RING = `Item Class: Rings
Rarity: Rare
Grim Loop
Gold Ring
--------
Requires: Level 30
--------
Item Level: 79
--------
+8% increased Rarity of Items found (implicit)
--------
+62 to maximum Life
+38% to Fire Resistance
+28% to Cold Resistance
+11 to Strength
+15 to Dexterity
`;

const labels = (lines: { label: string }[]) => lines.map((l) => l.label);
const lineOf = async (text: string, label: string): Promise<[SearchDraft, WeighLine]> => {
  const d = await draftOf(text);
  return [d, weighableLines(d).find((l) => l.label === label)!];
};

/** A search result whose listings ask these exalted prices, cheapest first. */
function result(draft: SearchDraft, prices: number[], total = prices.length, extra: Partial<Listing> = {}): PriceResult {
  const listings: Listing[] = prices.map((p) => ({ amount: p, currency: 'exalted', exalted: p, ...extra }));
  return { provider: 'trade-search', draft, league: 'Mock', total, listings, summary: null, estimate: estimateValue(listings, total), warnings: [] };
}

const enabledLabels = (d: SearchDraft) => [
  ...d.stats.filter((s) => s.enabled).map((s) => s.label),
  ...(d.properties ?? []).filter((p) => p.enabled).map((p) => p.label),
];

describe('which lines are weighed', () => {
  it("takes a unique's rolled lines, not fixed ones or drawbacks, and the defence a rolled mod raises", async () => {
    const d = await draftOf(WAVESHAPER);
    // The rolled flat energy shield is weighed as the Energy Shield total.
    expect(weighableLines(d).map((l) => [l.kind, l.label])).toEqual([
      ['property', 'Energy Shield'],
      ['stat', '+20 to Spirit'],
      ['stat', '+33% to Fire Resistance'],
      ['stat', '+28% to Cold Resistance'],
      ['stat', 'Gain 34% of Maximum Mana as Armour'],
    ]);
    const fixed = await draftOf(
      WAVESHAPER.replace('+20(20-40) to Spirit', '+20 to Spirit').replace('+28(25-35)% to Cold Resistance', '6(5-8)% reduced Attack Speed'),
    );
    expect(labels(weighableLines(fixed))).toEqual(['Energy Shield', '+33% to Fire Resistance', 'Gain 34% of Maximum Mana as Armour']);
    // With the flat energy shield fixed, every copy has the same Energy Shield.
    const sameEs = await draftOf(WAVESHAPER.replace('+174(100-200) to maximum Energy Shield', '+174 to maximum Energy Shield'));
    expect(labels(weighableLines(sameEs))).not.toContain('Energy Shield');
  });

  it('weighs weapon damage as its DPS, in place of the mods that raise it', async () => {
    const d = await draftOf(SWORD);
    expect(weighableLines(d).map((l) => [l.kind, l.id, l.label])).toEqual([
      ['property', 'pdps', 'Physical DPS'],
      ['stat', 'explicit.stat_4080418644', '+11 to Strength'],
    ]);
    // Attack speed and crit nothing on the sword raises aren't weighed.
    expect(labels(weighableLines(d))).not.toContain('Critical Hit Chance');
  });

  it("weighs a rare's resistances as their total, and its other lines", async () => {
    const d = await draftOf(RING);
    expect(labels(weighableLines(d))).toEqual(['Total Elemental Resistance', '+62 to maximum Life', '+11 to Strength', '+15 to Dexterity']);
    // A rare's resistances and life count as totals; a unique's lines are its rolls.
    const rare = await draftOf(WAVESHAPER.replace('Rarity: Unique', 'Rarity: Rare'));
    expect(labels(weighableLines(rare))).toEqual(['Energy Shield', 'Total Elemental Resistance', '+20 to Spirit', 'Gain 34% of Maximum Mana as Armour']);
  });

  it('leaves out an unidentified unique, which could be any of several', async () => {
    const d = await draftOf(WAVESHAPER);
    expect(weighableLines({ ...d, name: undefined })).toEqual([]);
  });

  it('keys reports by the item and its rolls', async () => {
    const d = await draftOf(WAVESHAPER);
    const edited = structuredClone(d);
    edited.stats.forEach((s) => (s.enabled = !s.enabled));
    expect(weighKey(edited)).toBe(weighKey(d));
    const other = await draftOf(WAVESHAPER.replace('+33(25-35)%', '+35(25-35)%'));
    expect(weighKey(other)).not.toBe(weighKey(d));
  });
});

describe('the searches', () => {
  it('prices any copy with every filter off, then each line alone at its Min', async () => {
    const d = await draftOf(WAVESHAPER);
    expect(enabledLabels(d).length).toBeGreaterThan(0);
    const base = anyCopyDraft(d);
    expect(enabledLabels(base)).toEqual([]);
    expect(base.name).toBe('Waveshaper');
    expect(base.misc.corrupted).toEqual(d.misc.corrupted);
    // Every currency, so a line nobody lists costs one search, not three.
    const exaltedOnly = structuredClone(d);
    exaltedOnly.misc.priceCurrency = { enabled: true, value: 'exalted_divine' };
    expect(anyCopyDraft(exaltedOnly).misc.priceCurrency).toEqual({ enabled: false, value: 'exalted_divine' });

    const fire = weighableLines(d).find((l) => l.label === '+33% to Fire Resistance')!;
    const one = oneLineDraft(base, fire);
    expect(enabledLabels(one)).toEqual(['+33% to Fire Resistance']);
    expect(one.stats.find((s) => s.enabled)!.min).toBe(fire.min);
    // A Min cleared in the overlay searches the item's own value.
    const cleared = oneLineDraft(base, { ...fire, min: undefined });
    expect(cleared.stats.find((s) => s.enabled)!.min).toBe(33);
  });

  it('searches a property line by its own filter', async () => {
    const [d, pdps] = await lineOf(SWORD, 'Physical DPS');
    const one = oneLineDraft(anyCopyDraft(d), pdps);
    expect(enabledLabels(one)).toEqual(['Physical DPS']);
    expect(one.properties!.find((p) => p.enabled)!.min).toBe(pdps.min);
  });

  it('compares a rare with other rares of its base, not plain or magic ones', async () => {
    const d = await draftOf(RING);
    expect(d.rarity).toBe('nonunique');
    expect(anyCopyDraft(d).rarity).toBe('rare');
    expect((await draftOf(WAVESHAPER)).rarity).toBe('unique');
    expect(anyCopyDraft(await draftOf(WAVESHAPER)).rarity).toBe('unique');
  });

  it('compares with the rarity picked in the overlay, and weighs again when it changes', async () => {
    const d = await draftOf(RING);
    expect(anyCopyLabel(d)).toBe('Any rare');
    const magic = { ...d, rarity: 'magic' as const };
    expect(anyCopyDraft(magic).rarity).toBe('magic');
    expect(anyCopyLabel(magic)).toBe('Any magic');
    expect(weighKey(magic)).not.toBe(weighKey(d));
    // Picking the item's own rarity compares with the same copies as Any.
    expect(weighKey({ ...d, rarity: 'rare' })).toBe(weighKey(d));
  });
});

describe('reading a price', () => {
  it('takes the middle of the 3 cheapest, or the cheapest with fewer', async () => {
    const d = await draftOf(WAVESHAPER);
    expect(priceOf(result(d, [10, 20, 30, 90], 40))).toMatchObject({ count: 40, worth: 20, unit: 'exalted' });
    expect(priceOf(result(d, [10, 20]))).toMatchObject({ count: 2, worth: 10, thin: true });
    expect(priceOf(result(d, [], 0))).toEqual({ count: 0 });
  });

  it("leaves the player's own listings out", async () => {
    const d = await draftOf(WAVESHAPER);
    const r = result(d, [1, 10, 20, 30]);
    r.listings[0]!.own = true;
    expect(priceOf(r).worth).toBe(20);
  });

  it('judges a line by how many times any copy it asks', () => {
    const base = { count: 50, worth: 10, unit: 'exalted' };
    expect(judge({ count: 5, worth: 30, unit: 'exalted' }, base)).toEqual({ lift: 3, verdict: 'drives' });
    expect(judge({ count: 20, worth: 12, unit: 'exalted' }, base)).toEqual({ lift: 1.2, verdict: 'some' });
    expect(judge({ count: 45, worth: 10, unit: 'exalted' }, base)).toEqual({ lift: 1, verdict: 'none' });
    expect(judge({ count: 0 }, base)).toEqual({ verdict: 'unlisted' });
    // Prices in different currencies (no rates) can't be compared.
    expect(judge({ count: 3, worth: 2, unit: 'divine' }, base)).toEqual({});
  });

  it('spots a line every listed copy has exactly as the item does', async () => {
    const [, spirit] = await lineOf(WAVESHAPER, '+20 to Spirit');
    const copy = (text: string): Listing => ({
      amount: 5,
      currency: 'exalted',
      item: { baseType: 'Tideseer Mantle', rarity: 'Unique', identified: true, properties: [], flags: [], mods: [{ text, kind: 'explicit', stat: spirit.id }] },
    });
    expect(sameOnEveryCopy(spirit, [copy('+20 to Spirit'), copy('+20 to Spirit'), copy('+20 to  spirit')])).toBe(true);
    expect(sameOnEveryCopy(spirit, [copy('+20 to Spirit'), copy('+31 to Spirit'), copy('+20 to Spirit')])).toBe(false);
    // Too few copies to tell.
    expect(sameOnEveryCopy(spirit, [copy('+20 to Spirit'), copy('+20 to Spirit')])).toBe(false);
  });
});

describe('weighing', () => {
  /** A fake trade site: any copy asks 10 ex; fire resistance copies 30 ex, spirit 12 ex, cold 10 ex, none listed with the ES roll. */
  function site(d: SearchDraft) {
    const searched: string[][] = [];
    const run = async (q: SearchDraft) => {
      const on = enabledLabels(q);
      searched.push(on);
      const line = on[0];
      if (!line) return result(q, [10, 10, 11, 14], 60);
      if (line.includes('Fire')) return result(q, [28, 30, 35], 9);
      if (line.includes('Spirit')) return result(q, [11, 12, 13], 30);
      if (line.includes('Energy Shield')) return result(q, [], 0);
      if (line.includes('Mana as Armour')) return result(q, [25], 1);
      return result(q, [10, 10, 12], 50);
    };
    return { run, searched, draft: d };
  }

  it('prices any copy, then each line, reporting as it goes', async () => {
    const d = await draftOf(WAVESHAPER);
    const { run, searched } = site(d);
    const reports: WeighReport[] = [];
    const report = await weighStats(d, run, (r) => reports.push(r));

    expect(searched).toEqual([
      [],
      ['Energy Shield'],
      ['+20 to Spirit'],
      ['+33% to Fire Resistance'],
      ['+28% to Cold Resistance'],
      ['Gain 34% of Maximum Mana as Armour'],
    ]);
    expect(report.done).toBe(true);
    expect(report.error).toBeUndefined();
    expect(report.base).toMatchObject({ count: 60, worth: 10 });
    const by = Object.fromEntries(report.stats.map((w) => [w.label, w]));
    expect(by['+33% to Fire Resistance']).toMatchObject({ verdict: 'drives', lift: 3, count: 9, state: 'done' });
    expect(by['+20 to Spirit']).toMatchObject({ verdict: 'some', lift: 1.2 });
    expect(by['+28% to Cold Resistance']).toMatchObject({ verdict: 'none', lift: 1 });
    expect(by['Energy Shield']).toMatchObject({ kind: 'property', verdict: 'unlisted', count: 0 });
    expect(by['Gain 34% of Maximum Mana as Armour']).toMatchObject({ verdict: 'drives', thin: true, lift: 2.5 });
    expect(labels(linesThatMatter(report))).toEqual(['+20 to Spirit', '+33% to Fire Resistance', 'Gain 34% of Maximum Mana as Armour']);

    // The first report shows every line waiting, then each runs in turn.
    expect(reports[0]!.baseState).toBe('running');
    expect(reports[0]!.stats.every((w) => w.state === 'waiting')).toBe(true);
    expect(reports.some((r) => r.stats.find((w) => w.label === '+20 to Spirit')?.state === 'running')).toBe(true);
    expect(reports.at(-1)).toEqual(report);
  });

  it('skips lines every listed copy shares with the item', async () => {
    const [d, spirit] = await lineOf(WAVESHAPER, '+20 to Spirit');
    const { run, searched } = site(d);
    const withCopies = async (q: SearchDraft) => {
      const r = await run(q);
      if (q.stats.some((s) => s.enabled)) return r;
      for (const l of r.listings) {
        l.item = { baseType: 'Tideseer Mantle', rarity: 'Unique', identified: true, properties: [], flags: [], mods: [{ text: '+20 to Spirit', kind: 'explicit', stat: spirit.id }] };
      }
      return r;
    };
    const report = await weighStats(d, withCopies, () => {});
    expect(report.same).toEqual([{ kind: 'stat', id: spirit.id, label: '+20 to Spirit' }]);
    expect(searched).not.toContainEqual(['+20 to Spirit']);
    expect(report.stats.map((w) => w.label)).not.toContain('+20 to Spirit');
  });

  it('stops when nothing is listed, when the site fails, or when told to', async () => {
    const d = await draftOf(WAVESHAPER);
    const none = await weighStats(d, async (q) => result(q, [], 0), () => {});
    expect(none).toMatchObject({ done: true, baseState: 'done', error: expect.stringMatching(/Nothing else like it is listed/) });

    let calls = 0;
    const failing = await weighStats(
      d,
      async (q) => {
        if (++calls === 3) throw new Error('Rate limited');
        return result(q, [10, 10, 10], 20);
      },
      () => {},
    );
    expect(failing.error).toMatch(/Rate limited/);
    expect(failing.stats.map((w) => w.state)).toEqual(['done', 'failed', 'failed', 'failed', 'failed']);

    let searches = 0;
    const stopped = await weighStats(
      d,
      async (q) => {
        searches++;
        return result(q, [10, 10, 10], 20);
      },
      () => {},
      () => searches >= 2,
    );
    expect(searches).toBe(2);
    expect(stopped).toMatchObject({ done: true, error: 'Stopped.' });
  });

  it('says so for an item with nothing to weigh', async () => {
    const d = await draftOf(WAVESHAPER);
    let searched = 0;
    const report = await weighStats({ ...d, name: undefined }, async (q) => (searched++, result(q, [1])), () => {});
    expect(searched).toBe(0);
    expect(report.error).toMatch(/no lines to weigh/);
  });
});
