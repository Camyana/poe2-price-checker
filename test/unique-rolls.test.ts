import { describe, expect, it } from 'vitest';
import { parseItem, parseModLine } from '../src/core/item/parser';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

describe('roll ranges from the advanced copy', () => {
  it('keeps each value its range', () => {
    expect(parseModLine('+174(100-200) to maximum Energy Shield').ranges).toEqual([{ min: 100, max: 200 }]);
    expect(parseModLine('Adds 1 to 40(30-50) Lightning Damage').ranges).toEqual([undefined, { min: 30, max: 50 }]);
    expect(parseModLine('-10(-15--5)% to Chaos Resistance').ranges).toEqual([{ min: -15, max: -5 }]);
    expect(parseModLine('Gains 0.15(0.1-0.2) Charges per Second').ranges).toEqual([{ min: 0.1, max: 0.2 }]);
    expect(parseModLine('+20 to Spirit').ranges).toBeUndefined();
  });

  // 2026-12-26: a Controlled Metamorphosis's ring size was struck out as unsearchable.
  it('takes the choices off a line that rolls a word', () => {
    expect(parseModLine('Only affects Passives in Very Large Ring(Very Small-Massive Ring)')).toEqual({
      text: 'Only affects Passives in Very Large Ring',
      source: 'explicit',
      values: [],
      choices: 'Very Small-Massive Ring',
    });
    expect(parseModLine('Only affects Passives in Medium-Small Ring').choices).toBeUndefined();
    expect(parseModLine('+20(10-30) to Spirit').choices).toBeUndefined();
  });
});

describe('unique defaults', () => {
  const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
  const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => live } } as unknown as PricingContext;
  const draftOf = (name: string) => new SearchProvider().createDraft(parseItem(fixture(`items/${name}`)), ctx);
  const on = (d: SearchDraft) => [
    ...(d.properties ?? []).filter((p) => p.enabled).map((p) => p.label),
    ...d.stats.filter((s) => s.enabled).map((s) => s.label),
  ];

  // A real Waveshaper (2026-12-14) opened with every filter off.
  it('starts the stats that roll on, and the defence a rolled mod raises', async () => {
    const d = await draftOf('unique-body-advanced.txt');
    expect(on(d)).toEqual([
      'Energy Shield',
      '+20 to Spirit',
      '+33% to Fire Resistance',
      '+28% to Cold Resistance',
      'Gain 34% of Maximum Mana as Armour',
    ]);
    // The flat energy shield line is in the Energy Shield total already.
    const es = d.stats.find((s) => s.label === '+174 to maximum Energy Shield')!;
    expect(es.enabled).toBe(false);
    expect(es.roll).toEqual({ percent: 74, range: '100-200' });
    expect(d.stats.find((s) => s.label === '+33% to Fire Resistance')!.min).toBe(32);
  });

  it('leaves fixed lines and drawbacks off', async () => {
    const text = fixture('items/unique-body-advanced.txt')
      .replace('+20(20-40) to Spirit', '+20 to Spirit')
      .replace('Gain 34(30-50)%', 'Gain 34%')
      .replace('+28(25-35)% to Cold Resistance', '6(5-8)% reduced Attack Speed');
    const d = await new SearchProvider().createDraft(parseItem(text), ctx);
    expect(on(d)).toEqual(['Energy Shield', '+33% to Fire Resistance']);
    expect(d.stats.find((s) => s.label === '+20 to Spirit')!.why).toMatch(/same on every copy/);
    expect(d.stats.find((s) => s.label === '6% reduced Attack Speed')!.why).toMatch(/drawback/);
  });

  it('searches the ring size of a Controlled Metamorphosis', async () => {
    const advanced = fixture('items/unique-jewel-metamorphosis-advanced.txt');
    const d = await new SearchProvider().createDraft(parseItem(advanced), ctx);
    expect(d.unsearchable).toBeUndefined();
    expect(on(d)).toEqual(['Only affects Passives in Very Large Ring']);
    expect(buildSearchQuery(d).query.stats).toEqual([{ type: 'and', filters: [{ id: 'explicit.stat_3642528642|7' }] }]);

    // Every size is a filter of its own on the site.
    const sizes = ['Very Small', 'Small', 'Medium-Small', 'Medium', 'Medium-Large', 'Large', 'Very Large', 'Massive'];
    for (const [i, size] of sizes.entries()) {
      const copy = parseItem(advanced.replace('Very Large Ring(', `${size} Ring(`));
      const ring = (await new SearchProvider().createDraft(copy, ctx)).stats.find((s) => /Ring$/.test(s.label))!;
      expect([ring.label, ring.id]).toEqual([`Only affects Passives in ${size} Ring`, `explicit.stat_3642528642|${i + 1}`]);
    }
  });

  it('starts every numbered mod on when the copy has no ranges', async () => {
    const d = await draftOf('unique-body.txt');
    // Corrupted Bristleboar: its armour line feeds the Armour filter, the rune stays off.
    expect(on(d)).toEqual(['Armour', '+30 to maximum Life']);
  });
});
