import { describe, expect, it } from 'vitest';
import { ItemParseError, extractNumbers, parseItem, parseModLine, sourceFromHeader } from '../src/core/item/parser';
import { fixture } from './helpers';

describe('parseItem', () => {
  it('parses a rare ring', () => {
    const item = parseItem(fixture('items/rare-ring.txt'));
    expect(item.itemClass).toBe('Rings');
    expect(item.rarity).toBe('Rare');
    expect(item.name).toBe('Gloom Loop');
    expect(item.baseType).toBe('Sapphire Ring');
    expect(item.itemLevel).toBe(79);
    expect(item.requirements.level).toBe(40);
    expect(item.mods).toHaveLength(6);
    expect(item.mods[0]).toEqual({
      text: '+20% to Cold Resistance',
      source: 'implicit',
      values: [20],
    });
    expect(item.mods[4]).toEqual({
      text: 'Adds 4 to 9 Physical Damage to Attacks',
      source: 'explicit',
      values: [4, 9],
    });
  });

  it('strips advanced-view headers and roll ranges', () => {
    const item = parseItem(fixture('items/rare-ring-advanced.txt'));
    expect(item.mods.map((m) => m.text)).toEqual([
      '+20% to Cold Resistance',
      '+82 to maximum Life',
      '+35% to Fire Resistance',
    ]);
    expect(item.mods[1]!.values).toEqual([82]);
  });

  it('parses a corrupted unique with rune sockets', () => {
    const item = parseItem(fixture('items/unique-body.txt'));
    expect(item.rarity).toBe('Unique');
    expect(item.name).toBe('Bristleboar');
    expect(item.baseType).toBe('Rusted Cuirass');
    expect(item.corrupted).toBe(true);
    expect(item.sockets).toBe(2);
    expect(item.properties.Armour).toBe('120');
    expect(item.requirements).toEqual({ level: 11, str: 23 });
    expect(item.mods[0]).toMatchObject({ text: '+15 to Strength', source: 'rune' });
    expect(item.mods.some((m) => m.text === '57% increased Armour')).toBe(true);
  });

  it('parses stackable currency', () => {
    const item = parseItem(fixture('items/currency.txt'));
    expect(item.rarity).toBe('Currency');
    expect(item.baseType).toBe('Exalted Orb');
    expect(item.stackSize).toEqual({ current: 1234, max: 5000 });
    expect(item.mods).toHaveLength(0);
  });

  it('parses a gem', () => {
    const item = parseItem(fixture('items/gem.txt'));
    expect(item.rarity).toBe('Gem');
    expect(item.baseType).toBe('Spark');
    expect(item.gemLevel).toBe(18);
    expect(item.quality).toBe(17);
    expect(item.requirements.level).toBe(72);
  });

  it('keeps the full name of magic items as the base type for later resolving', () => {
    const item = parseItem(fixture('items/magic-flask.txt'));
    expect(item.rarity).toBe('Magic');
    expect(item.baseType).toBe('Substantial Ultimate Life Flask of the Surgeon');
    expect(item.mods.map((m) => m.text)).toContain('40% increased Amount Recovered');
  });

  it('reads waystone tier', () => {
    const item = parseItem(fixture('items/waystone.txt'));
    expect(item.waystoneTier).toBe(15);
    expect(item.corrupted).toBe(true);
    expect(item.mods).toHaveLength(2);
  });

  // Real Ctrl+Alt+C text (2026-12-15). The Ruin suffix has no number, and the
  // advanced copy tags it " — Unscalable Value".
  it('parses a Prospero\'s Coin and drops the "Unscalable Value" note', () => {
    const item = parseItem(fixture('items/magic-coin-advanced.txt'));
    expect(item).toMatchObject({ itemClass: 'Coin', rarity: 'Magic', itemLevel: 78, corrupted: true });
    expect(item.baseType).toBe("Prospero's Coin - Weapon Mastery: Ruin");
    expect(item.mods).toEqual([
      { text: '8% increased Area of Effect', source: 'explicit', values: [8], ranges: [{ min: 8, max: 12 }], labelled: true },
      { text: 'Strikes deal Splash Damage', source: 'explicit', values: [], labelled: true },
    ]);
  });

  // Real Ctrl+Alt+C text (2026-12-15). The cast speed suffix is named
  // "of Enchanting", which once made it read as an enchant.
  it('keeps a suffix explicit when its affix name holds an enchant word', () => {
    const item = parseItem(fixture('items/rare-jewel-advanced.txt'));
    expect(item).toMatchObject({ itemClass: 'Jewels', rarity: 'Rare', baseType: 'Sapphire', itemLevel: 81 });
    expect(item.mods.filter((m) => m.labelled).map((m) => [m.text, m.source])).toEqual([
      ['22% increased Presence Area of Effect', 'explicit'],
      ['14% increased maximum Energy Shield', 'explicit'],
      ['11% increased Mana Regeneration Rate', 'explicit'],
      ['3% increased Cast Speed', 'explicit'],
    ]);
  });

  it('drops the note from unique lines and marks only modifier lines as labelled', () => {
    const item = parseItem(fixture('items/unique-belt-advanced.txt'));
    expect(item.mods.map((m) => m.text)).toContain('Defend with 200% of Armour');
    expect(item.mods.find((m) => m.text.startsWith('Maximum Physical'))).toMatchObject({
      text: 'Maximum Physical Damage Reduction is 50%',
      values: [50],
      labelled: true,
    });
    // The flavour text has no header above it.
    const flavour = item.mods.find((m) => m.text.startsWith('- Hrimnor'));
    expect(flavour?.labelled).toBeUndefined();
  });

  it('drops the note before a source suffix too', () => {
    expect(parseModLine('Strikes deal Splash Damage — Unscalable Value (implicit)')).toEqual({
      text: 'Strikes deal Splash Damage',
      source: 'implicit',
      values: [],
    });
  });

  it('rejects text that is not an item', () => {
    expect(() => parseItem(fixture('items/not-an-item.txt'))).toThrow(ItemParseError);
    expect(() => parseItem('')).toThrow(ItemParseError);
  });

  it('handles CRLF line endings', () => {
    const item = parseItem(fixture('items/rare-ring.txt').replace(/\n/g, '\r\n'));
    expect(item.mods).toHaveLength(6);
  });
});

describe('helpers', () => {
  it('extracts numbers with signs, decimals and thousands separators', () => {
    expect(extractNumbers('Gains 0.15 Charges, -10% and 1,000 Life')).toEqual([0.15, -10, 1000]);
  });

  it('marks skill grants', () => {
    expect(parseModLine('Grants Skill: Level 15 Spark').source).toBe('skill');
  });

  it('reads the mod kind from the header words, not the affix name or tags', () => {
    expect(sourceFromHeader('{ Suffix Modifier "of Enchanting" (Tier: 1) — Caster, Speed }')).toBe('explicit');
    expect(sourceFromHeader('{ Suffix Modifier "of the Enchanter" (Tier: 2) — Caster, Gem }')).toBe('explicit');
    expect(sourceFromHeader('{ Prefix Modifier "Trenchant" (Tier: 4) — Damage }')).toBe('explicit');
    expect(sourceFromHeader('{ Desecrated Prefix Modifier "Amanamu\'s" — Life }')).toBe('desecrated');
    expect(sourceFromHeader('{ Implicit Modifier — Energy Shield }')).toBe('implicit');
    expect(sourceFromHeader('{ Unique Modifier }')).toBe('explicit');
  });
});
