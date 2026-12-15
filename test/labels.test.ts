import { describe, expect, it } from 'vitest';
import { blocks, parseFilter, tierLabel, tierName, tierTag, typeName } from '../src/core/filter';

describe('plain-English tier names', () => {
  it('names tier lists', () => {
    expect(typeName('exotic->exceptional')).toBe('Exceptional bases (extra quality or sockets)');
    expect(typeName('currency->omen')).toBe('Omens');
    expect(typeName('ut->rare')).toBe('Rare gear by mod tier');
    // Unknown lists keep the old title-case name.
    expect(typeName('brand->new')).toBe('Brand › New');
  });

  it('names tiers by hand or from their parts', () => {
    expect(tierName('a')).toBe('Tier A');
    expect(tierName('t3')).toBe('Tier 3');
    expect(tierName('overqual1q1')).toBe('Best bases, 27%+ quality');
    expect(tierName('stackxl1lvl')).toBe('Big piles while levelling (500+, early)');
    expect(tierName('stack2')).toBe('Stack size 2');
    expect(tierName('gear5a')).toBe('Mod tier 5+, best bases');
    expect(tierName('waystone_t12')).toBe('Waystone tier 12');
    expect(tierName('t2_a1')).toBe('Tier 2, group A1');
    expect(tierName('cmsceptres')).toBe('Sought-after mod: sceptres');
    expect(tierName('quality2casterany')).toBe('High quality caster gear');
    expect(tierName('arevhider')).toBe('Armour/evasion bases (hidden)');
    expect(tierName('trialkeysanctum1')).toBe('Trialkeysanctum 1');
  });

  it('keeps the raw tags for tooltips and the file', () => {
    const block = blocks(parseFilter('Show # $type->exotic->exceptional $tier->overqual1q1 !exotics_artifacthigh\n\tQuality >= 27\n'))[0]!;
    expect(tierLabel(block)).toBe('Best bases, 27%+ quality');
    expect(tierTag(block)).toBe('$type->exotic->exceptional $tier->overqual1q1');
  });
});
