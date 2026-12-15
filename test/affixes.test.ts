import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { affixSides } from '../src/core/pricing/affixes';
import { fixture } from './helpers';

const sides = (name: string) => {
  const item = parseItem(fixture(`items/${name}`));
  const result = affixSides(item);
  return Object.fromEntries(item.mods.map((m, i) => [m.text, result[i]]));
};

describe('affixSides', () => {
  it('looks plain Ctrl+C mods up in the mod table', () => {
    expect(sides('rare-gloves.txt')).toEqual({
      'Adds 2 to 46 Lightning damage to Attacks': 'prefix',
      '+113 to maximum Life': 'prefix',
      '79% increased Evasion and Energy Shield': 'prefix',
      '+35% to Cold Resistance': 'suffix',
      'Leech 8.73% of Physical Attack Damage as Mana': 'suffix',
      '+22% to Chaos Resistance': 'suffix',
    });
  });

  it('reads advanced copy headers, desecrated mods included, and leaves implicits and runes alone', () => {
    expect(sides('abyss-amulet-advanced.txt')).toEqual({
      '12% increased Rarity of Items found': undefined,
      '+82 to maximum Life': 'prefix',
      '+22 to Strength': 'suffix',
      '+33% to Fire Resistance': 'suffix',
      '21% increased Global Armour, Evasion and Energy Shield': 'prefix',
    });
    expect(sides('rare-crossbow-advanced.txt')['Gain 30 Mana per enemy killed']).toBeUndefined();
  });

  it('gives uniques no sides', () => {
    expect(Object.values(sides('unique-body.txt')).every((s) => s === undefined)).toBe(true);
  });
});
