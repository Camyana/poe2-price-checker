import { describe, expect, it } from 'vitest';
import { blocks, itemSounds, migrateRenamedBases, parseFilter, serializeFilter, setItemSound } from '../src/core/filter';

const filter = [
  'Show # $type->xenotiering $tier->a',
  '\tBaseType == "Auric Gold" "Crimson Silver" "Eternal Gold"',
  '\tSetFontSize 45',
  '',
  'Show # $type->xenotiering $tier->b',
  '\tBaseType == "Sanguar Oil" "Vermilion Gold"',
  '',
  'Show # $type->xenotiering $tier->c',
  '\tBaseType == "Crimson Copper" "Crimson Iron" "Crimson Leather" "Sanguar Resin"',
  '',
  'Show # $type->xenotiering $tier->d',
  '\tBaseType == "Sanguar Thread"',
  '',
  '#Show # $type->xenotiering $tier->e',
  '#\tBaseType == "Crimson Silver"',
  '',
  'Hide # $type->xenotiering $tier->exhide',
  '\tBaseType == "Crimson Copper" "Crimson Iron" "Crimson Leather" "Crimson Silver" "Vermilion Gold"',
  '',
].join('\r\n');

const baseLines = (text: string) => text.split('\r\n').filter((l) => l.includes('BaseType'));

describe('migrateRenamedBases', () => {
  it('swaps renamed items and keeps the tier the designer already gave the new name', () => {
    const doc = parseFilter(filter);
    const changes = migrateRenamedBases(doc);
    const out = serializeFilter(doc);
    expect(baseLines(out)).toEqual([
      '\tBaseType == "Auric Gold" "Eternal Gold"',
      '\tBaseType == "Sanguar Oil" "Vermilion Gold"',
      '\tBaseType == "Crimson Iron" "Sanguar Resin"',
      '\tBaseType == "Sanguar Thread"',
      // Switched-off rules are updated too.
      '#\tBaseType == "Sanguar Oil"',
      // The catch-all hide comes last, so it keeps every item under its new name.
      '\tBaseType == "Crimson Iron" "Sanguar Oil" "Sanguar Resin" "Sanguar Thread" "Vermilion Gold"',
    ]);
    expect(out).not.toMatch(/Crimson (Copper|Silver|Leather)/);
    expect(changes.filter((c) => !c.dropped).map((c) => c.from)).toContain('Crimson Silver');
  });

  it('moves a sound picked for the old name', () => {
    const doc = parseFilter(filter);
    setItemSound(doc, { item: 'Crimson Silver', alert: '3', volume: 200 });
    migrateRenamedBases(doc);
    expect(itemSounds(doc)).toEqual([{ item: 'Sanguar Oil', alert: '3', volume: 200 }]);
    expect(serializeFilter(doc)).not.toContain('Crimson Silver');
  });

  it('changes nothing in a filter without renamed items', () => {
    const text = 'Show\r\n\tBaseType == "Divine Orb"\r\n';
    const doc = parseFilter(text);
    expect(migrateRenamedBases(doc)).toEqual([]);
    expect(serializeFilter(doc)).toBe(text);
    expect(blocks(doc)).toHaveLength(1);
  });
});
