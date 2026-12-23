import { describe, expect, it } from 'vitest';
import { parseItem, raiseValue } from '../src/core/item/parser';
import { checkTiers } from '../src/core/mods/tier-check';
import { bundledModDatabase } from '../src/core/mods/load';
import { anyElementDamage } from '../src/core/pricing/any-element';
import { affixCounts, modValues } from '../src/core/pricing/mod-value';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

/**
 * Catalyst quality raises a ring's or amulet's mods. The advanced copy prints
 * the roll and says the raise in the header (2026-12-23: an amulet giving +4
 * to Melee Skills was searched as +3).
 */
const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
const amulet = fixture('items/rare-amulet-quality-advanced.txt');

const draftFor = (text: string) => {
  const ctx = { league: 'Mock', config: DEFAULT_CONFIG, data: { stats: async () => live } } as unknown as PricingContext;
  return new SearchProvider().createDraft(parseItem(text), ctx);
};

/** A rare ring with one attack mod raised by `percent`. */
const ring = (lines: string, percent = 20) =>
  [
    'Item Class: Rings\nRarity: Rare\nDoom Loop\nIron Ring',
    `Quality (Attack Modifiers): +${percent}% (augmented)`,
    'Item Level: 82',
    lines,
  ].join('\n--------\n');

describe('raiseValue', () => {
  it('cuts to whole numbers, as the game does', () => {
    expect(raiseValue(3, 34)).toBe(4);
    expect(raiseValue(3, 33)).toBe(3);
    expect(raiseValue(5, 20)).toBe(6);
    expect(raiseValue(-15, 20)).toBe(-18);
    expect(raiseValue(-3, 20)).toBe(-3);
  });

  it('keeps decimals on values that have them', () => {
    expect(raiseValue(15.6, 34)).toBe(20.9);
    expect(raiseValue(0.5, 20)).toBe(0.6);
  });
});

describe('a mod raised by quality', () => {
  it('reads as what the item gives, and keeps the roll', () => {
    const item = parseItem(amulet);
    expect(item.quality).toBe(34);
    const melee = item.mods.find((m) => /Melee Skills/.test(m.text))!;
    expect(melee).toMatchObject({ text: '+4 to Level of all Melee Skills', values: [4] });
    expect(melee.raised).toEqual({ percent: 34, rolled: { text: '+3 to Level of all Melee Skills', values: [3] } });
  });

  it("leaves the mods quality doesn't raise alone", () => {
    const others = parseItem(amulet).mods.filter((m) => !/Melee/.test(m.text));
    expect(others.every((m) => m.raised === undefined)).toBe(true);
    expect(others.map((m) => m.text)).toEqual([
      'Allocates Fervour',
      '+7 to all Attributes',
      '+20% to Maximum Quality',
      '33% increased maximum Energy Shield',
      '+103 to maximum Life',
      '+26% to Lightning Resistance',
      '15.6 Life Regeneration per second',
    ]);
  });

  it('raises every number and range that rolls, not the fixed wording', () => {
    const [damage, per] = parseItem(
      ring(
        '{ Prefix Modifier "Frozen" (Tier: 2) — Damage, Elemental, Cold, Attack — 20% Increased }\nAdds 20(18-21) to 28(26-31) Cold damage to Attacks\n' +
          '{ Suffix Modifier "of Test" (Tier: 1) — Attack — 20% Increased }\n10(8-12)% increased Attack Damage per 50 Strength',
      ),
    ).mods;
    expect(damage).toMatchObject({ text: 'Adds 24 to 33 Cold damage to Attacks', values: [24, 33], ranges: [{ min: 21, max: 25 }, { min: 31, max: 37 }] });
    expect(per).toMatchObject({ text: '12% increased Attack Damage per 50 Strength', values: [12, 50] });
  });

  it('leaves an unscalable value as it is', () => {
    const [mod] = parseItem(ring('{ Prefix Modifier "Test" (Tier: 1) — Attack — 20% Increased }\n+20% to Maximum Quality — Unscalable Value')).mods;
    expect(mod).toMatchObject({ text: '+20% to Maximum Quality', values: [20] });
    expect(mod!.raised).toBeUndefined();
  });
});

describe('its price check', () => {
  it('searches the raised level and says what it rolled', async () => {
    const draft = await draftFor(amulet);
    const melee = draft.stats.find((s) => /Melee Skills/.test(s.label))!;
    expect(melee).toMatchObject({
      label: '+4 to Level of all Melee Skills',
      itemValue: 4,
      min: 4,
      enabled: true,
      affix: 'suffix',
      tier: 1,
      raised: { percent: 34, rolled: '+3 to Level of all Melee Skills' },
    });
    expect(JSON.stringify(buildSearchQuery(draft))).toContain('{"id":"explicit.stat_9187492","value":{"min":4}');
    expect(draft.stats.filter((s) => s.raised)).toHaveLength(1);
  });

  it('leaves out the extra maximum quality, which the raise already counts', async () => {
    const draft = await draftFor(amulet);
    expect(draft.stats.find((s) => /Maximum Quality/.test(s.label))).toMatchObject({ enabled: false });
    // Without quality on it yet, the room for it is worth searching.
    const bare = await draftFor(amulet.replace(' — 34% Increased', '').replace(/Quality \(.*\n--------\n/, ''));
    expect(bare.stats.find((s) => /Maximum Quality/.test(s.label))).toMatchObject({ enabled: true });
    expect(bare.stats.find((s) => /Melee Skills/.test(s.label))).toMatchObject({ itemValue: 3, min: 3 });
  });

  it("searches an anoint under { Enhancement } as the site's enchant", async () => {
    const anoint = (await draftFor(amulet)).stats.find((s) => /Fervour/.test(s.label))!;
    expect(anoint).toMatchObject({ source: 'enchant', enabled: false });
    expect(anoint.id).toMatch(/^enchant\./);
    const [corrupted] = parseItem(ring('{ Corruption Enhancement }\n+1 to Level of all Melee Skills')).mods;
    expect(corrupted!.source).toBe('enchant');
  });

  it('still judges tiers and affixes by the roll', () => {
    const item = parseItem(amulet);
    const row = checkTiers(amulet, bundledModDatabase()).rows.find((r) => /Melee/.test(r.lines[0]!))!;
    expect(row).toMatchObject({ tier: 1, status: 'matched', lines: ['+3 to Level of all Melee Skills'] });
    expect(affixCounts(item)).toMatchObject({ prefixes: 3, suffixes: 3 });
  });

  it('raises the any-element damage minimums with the ring', () => {
    const cold = (header: string, percent: number) => {
      const item = parseItem(ring(`{ Prefix Modifier "Frozen" (Tier: 2) — Damage, Elemental, Cold, Attack${header} }\nAdds 20(18-21) to 28(26-31) Cold damage to Attacks`, percent));
      return anyElementDamage(item, modValues(item)!, live, true)!.draft.filters.find((f) => f.label === 'Cold')!.min!;
    };
    const plain = cold('', 0);
    expect(cold(' — 20% Increased', 20)).toBeGreaterThan(plain * 1.1);
  });
});
