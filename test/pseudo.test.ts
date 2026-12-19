import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { computePseudoTotals } from '../src/core/pricing/pseudo';
import { statDrafts } from '../src/core/pricing/search-provider';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import type { ItemMod } from '../src/core/item/types';
import { fixture, fixtureJson } from './helpers';

const index = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('stats.json').result);
const mod = (text: string, source: ItemMod['source'] = 'explicit'): ItemMod => ({
  text,
  source,
  values: [...text.matchAll(/\d+/g)].map((m) => Number(m[0])),
});

describe('computePseudoTotals', () => {
  it('sums resistances across implicit and explicit lines', () => {
    const totals = computePseudoTotals(parseItem(fixture('items/rare-ring.txt')).mods, index);
    const byKey = Object.fromEntries(totals.map((t) => [t.rule.key, t.total]));
    expect(byKey.total_elemental_resistance).toBe(67); // 20 cold + 35 fire + 12 lightning
    expect(byKey.total_resistance).toBe(67);
    expect(byKey.fire_resistance).toBe(35);
    expect(byKey.life).toBe(82);
  });

  it('counts "all elemental" three times toward the elemental total', () => {
    const totals = computePseudoTotals([mod('+10% to all Elemental Resistances'), mod('+30% to Fire Resistance')], index);
    const byKey = Object.fromEntries(totals.map((t) => [t.rule.key, t.total]));
    expect(byKey.total_elemental_resistance).toBe(60);
    expect(byKey.fire_resistance).toBe(40);
    expect(byKey.cold_resistance).toBe(10);
  });

  it('includes rune mods and skips rules the trade site does not list', () => {
    const totals = computePseudoTotals([mod('+15 to Strength', 'rune'), mod('+20 to Strength'), mod('+30 to maximum Mana')], index);
    expect(totals.find((t) => t.rule.key === 'strength')?.total).toBe(35);
    // The fixture stat list has no "total maximum Mana" pseudo.
    expect(totals.find((t) => t.rule.key === 'mana')).toBeUndefined();
  });
});

describe('statDrafts with preferPseudo', () => {
  const drafts = statDrafts(parseItem(fixture('items/rare-ring.txt')), index, {
    minPercent: 90,
    enableByDefault: true,
    preferPseudo: true,
  });
  const byLabel = (label: string) => drafts.find((d) => d.label === label);

  it('puts pseudo filters first and switches on the broad ones', () => {
    expect(drafts[0]!.source).toBe('pseudo');
    expect(byLabel('Total Elemental Resistance')).toMatchObject({ enabled: true, itemValue: 67, min: 61 });
    expect(byLabel('Total maximum Life')).toMatchObject({ enabled: true, min: 74 });
  });

  it('keeps narrower pseudos and Total Resistance off to avoid double counting', () => {
    expect(byLabel('Total Fire Resistance')?.enabled).toBe(false);
    expect(byLabel('Total Resistance')?.enabled).toBe(false);
  });

  it('switches off the mod lines a pseudo covers but keeps the rest on', () => {
    expect(byLabel('+82 to maximum Life')?.enabled).toBe(false);
    expect(byLabel('+35% to Fire Resistance')?.enabled).toBe(false);
    expect(byLabel('+20% to Cold Resistance')?.enabled).toBe(false);
    expect(byLabel('Adds 4 to 9 Physical Damage to Attacks')?.enabled).toBe(true);
    expect(byLabel('8% reduced Mana Cost of Skills')?.enabled).toBe(true);
  });

  it('leaves everything off for uniques', () => {
    const unique = statDrafts(parseItem(fixture('items/unique-body.txt')), index, {
      minPercent: 90,
      enableByDefault: false,
      preferPseudo: true,
    });
    expect(unique.every((d) => !d.enabled)).toBe(true);
  });
});
