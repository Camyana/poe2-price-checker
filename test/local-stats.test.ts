import { describe, expect, it } from 'vitest';
import { parseItem, parseModLine } from '../src/core/item/parser';
import { isLocalLine } from '../src/core/pricing/local-stats';
import { statDrafts } from '../src/core/pricing/search-provider';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

describe('local stats', () => {
  it("treats a weapon's accuracy and attack speed as its own", () => {
    expect(isLocalLine('Trap Tools', '+126 to Accuracy Rating')).toBe(true);
    expect(isLocalLine('Crossbows', '12% increased Attack Speed')).toBe(true);
    expect(isLocalLine('One Hand Maces', '5% reduced Attack Speed')).toBe(true);
    // On armour these are the character's.
    expect(isLocalLine('Helmets', '+327 to Accuracy Rating')).toBe(false);
    expect(isLocalLine('Gloves', '12% increased Attack Speed')).toBe(false);
  });

  it("treats armour's defences and a shield's block as its own, not jewellery's", () => {
    expect(isLocalLine('Body Armours', '+76 to Armour')).toBe(true);
    expect(isLocalLine('Gloves', '31% increased Armour')).toBe(true);
    expect(isLocalLine('Foci', '+40 to maximum Energy Shield')).toBe(true);
    expect(isLocalLine('Shields', '12% increased Block chance')).toBe(true);
    expect(isLocalLine('Tower Shields', '30% increased Block chance')).toBe(true);
    expect(isLocalLine('Tower Shields', '111% increased Armour')).toBe(true);
    expect(isLocalLine('Amulets', '+40 to maximum Energy Shield')).toBe(false);
    expect(isLocalLine('Rings', '+32 to Evasion Rating')).toBe(false);
    expect(isLocalLine('Body Armours', '+31 to maximum Life')).toBe(false);
  });

  it('matches the "(Local)" trade stat when asked, global otherwise', () => {
    const accuracy = parseModLine('+126 to Accuracy Rating');
    expect(live.match(accuracy)?.id).toBe('explicit.stat_803737631');
    expect(live.match(accuracy, { local: true })).toMatchObject({ id: 'explicit.stat_691932474', value: 126 });
    // "reduced" finds the local "increased" stat, negated.
    expect(live.match(parseModLine('5% reduced Attack Speed'), { local: true })).toMatchObject({
      id: 'explicit.stat_210067635',
      value: -5,
      negated: true,
    });
    // No local version: the global one.
    expect(live.match(parseModLine('+31 to maximum Life'), { local: true })?.id).toBe(live.match(parseModLine('+31 to maximum Life'))?.id);
  });

  // Cam's real copy (2026-12-14): "Item Class: Tower Shields". Searched as the
  // global stat, its block found nothing, in any currency.
  it("searches a Redblade Banner's block as its local stat", () => {
    const item = parseItem(fixture('items/unique-shield-advanced.txt'));
    expect(item.itemClass).toBe('Tower Shields');
    const stats = statDrafts(item, live, { minPercent: 95, enableByDefault: false, preferPseudo: true, uniqueRolls: undefined });
    expect(stats.find((s) => s.label === '30% increased Block chance')?.id).toBe('explicit.stat_2481353198');
    expect(stats.find((s) => s.label === '111% increased Armour')?.id).toBe('explicit.stat_1062208444');
  });

  // Cam's Clockwork Trap (2026-12-14) found nothing with its accuracy ticked.
  it('searches a trap tool\'s accuracy as its local stat', () => {
    const item = parseItem(fixture('items/rare-trap-tool.txt').replace('+120 to maximum Mana', '+126 to Accuracy Rating'));
    const stats = statDrafts(item, live, { minPercent: 95, enableByDefault: true, preferPseudo: true });
    expect(stats.find((s) => s.label === '+126 to Accuracy Rating')?.id).toBe('explicit.stat_691932474');
  });

  it('keeps a helmet\'s accuracy global', () => {
    const item = parseItem(fixture('items/rare-helmet-es.txt'));
    const stats = statDrafts(item, live, { minPercent: 95, enableByDefault: true, preferPseudo: true });
    expect(stats.find((s) => s.label === '+327 to Accuracy Rating')?.id).toBe('explicit.stat_803737631');
  });
});
