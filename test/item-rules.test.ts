import { describe, expect, it } from 'vitest';
import { blocks, describeCondition, itemClassOf, itemRules, parseFilter, tierLabel } from '../src/core/filter';

const text = [
  'Show # $type->exotic->exceptional $tier->overqual1q1',
  '\tQuality >= 27',
  '\tRarity Normal Magic Rare',
  '\tBaseType == "Rattling Sceptre" "Omen Sceptre"',
  '',
  'Show # $type->decorators->rareeg $tier->ilvl82',
  '\tItemLevel >= 82',
  '\tRarity Rare',
  '\tContinue',
  '',
  'Show # $type->leveling->normalmagic->weapons $tier->sceptres',
  '\tRarity Normal Magic',
  '\tClass == "Sceptres"',
  '\tAreaLevel <= 64',
  '',
  'Hide # $type->hidelayer $tier->normalmagicendgame',
  '\tRarity Normal Magic',
  '\tClass == "Sceptres" "Wands"',
  '\tAreaLevel >= 65',
  '',
  'Show # $type->waystones $tier->any',
  '\tClass == "Waystones"',
  '',
  'Hide # $type->hidelayer $tier->final',
  '',
].join('\n');

describe('every rule an item can land on', () => {
  const doc = parseFilter(text);

  it('counts a rule by a one-item class as naming the item', () => {
    const logbooks = parseFilter('Show # $type->maplike->special $tier->logbookshigh\n\tClass == "Expedition Logbook"\n\tSetFontSize 45\n');
    const cls = itemClassOf(logbooks, 'Expedition Logbook');
    expect(cls).toBe('Expedition Logbook');
    const [rule] = itemRules(logbooks, 'Expedition Logbook', { itemClass: cls });
    expect(rule).toMatchObject({ match: 'always', named: true, specific: true });
  });

  it('finds the class from the name', () => {
    expect(itemClassOf(doc, 'Rattling Sceptre')).toBe('Sceptres');
    expect(itemClassOf(doc, 'Divine Orb')).toBeUndefined();
  });

  it('lists general rules too, up to the first one that is sure', () => {
    const all = itemRules(doc, 'Rattling Sceptre', { itemClass: 'Sceptres' });
    expect(all.map((r) => tierLabel(r.block))).toEqual([
      'Best bases, 27%+ quality',
      'Item level 82+',
      'Sceptres',
      'Normal and magic gear in maps',
      'Final catch-all',
    ]);
    expect(all.map((r) => r.match)).toEqual(['maybe', 'maybe', 'maybe', 'maybe', 'always']);
    expect(all[0]!.named).toBe(true);
    // Named, but for a quality roll: not a rule about this item.
    expect(all[0]!.specific).toBe(false);
    expect(itemRules(doc, 'Rattling Sceptre', { itemClass: 'Sceptres' }).filter((r) => r.specific)).toEqual([]);
    expect(all[1]!.continues).toBe(true);
    expect(all[0]!.conditions).toEqual(['quality 27%+', 'normal, magic or rare']);
  });

  it('narrows by rarity and where it drops', () => {
    const normalInMaps = itemRules(doc, 'Rattling Sceptre', { itemClass: 'Sceptres', rarity: 'Normal', area: [65, 83] });
    expect(normalInMaps.map((r) => [tierLabel(r.block), r.match])).toEqual([
      ['Best bases, 27%+ quality', 'maybe'],
      ['Normal and magic gear in maps', 'always'],
    ]);
    const rareCampaign = itemRules(doc, 'Rattling Sceptre', { itemClass: 'Sceptres', rarity: 'Rare', area: [1, 64] });
    expect(rareCampaign.map((r) => tierLabel(r.block))).toEqual(['Best bases, 27%+ quality', 'Item level 82+', 'Final catch-all']);
  });

  it('counts a short tier list as about the item', () => {
    const tiers = parseFilter('Show # $type->currency $tier->s\n\tClass == "Stackable Currency"\n\tBaseType == "Divine Orb" "Mirror of Kalandra"\n\tPlayAlertSound 6 300\n');
    const [rule] = itemRules(tiers, 'Divine Orb', { itemClass: 'Stackable Currency' });
    expect(rule!.specific).toBe(true);
    expect(rule!.match).toBe('always');
  });

  it('describes conditions in plain English', () => {
    const lines = blocks(parseFilter('Show\n\tCorrupted False\n\tItemLevel >= 82\n\tAreaLevel <= 64\n\tRarity <= Magic\n\tSockets > 0\n\tWaystoneTier == 15\n')).flatMap((b) => b.lines);
    expect(lines.map(describeCondition)).toEqual(['not corrupted', 'item level 82+', 'area level up to 64', 'magic or worse', 'sockets over 0', 'waystone tier 15']);
  });
});
