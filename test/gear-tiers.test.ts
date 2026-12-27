import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addChase,
  applyStrictness,
  blocks,
  gearTierRarities,
  gearTiers,
  hiddenGearRarities,
  isGearTierOff,
  parseFilter,
  serializeFilter,
  setHiddenGearRarities,
  setRarityBorder,
  withoutGenerated,
  withRarityBorders,
  type FilterDocument,
} from '../src/core/filter';
import { placeDrop, type SampleDrop } from '../src/core/filter/loot-preview';

const fixture = (name: string) => readFileSync(join(__dirname, `fixtures/filters/${name}.filter`), 'utf8');

const rule = (tier: number, rarity: string, size: number) => [
  `Show # %D${tier + 2} $type->ut->${rarity.toLowerCase()} $tier->gear${tier}`,
  `\tUnidentifiedItemTier >= ${tier}`,
  `\tRarity ${rarity}`,
  '\tBaseType == "Warmonger Bow" "Gold Ring"',
  '\tAreaLevel >= 65',
  `\tSetFontSize ${size}`,
  '',
];
// As NeverSink's: each rule takes its tier or better, best first, with the plain rares and the campaign below.
const small = [
  '# TYPE:     0-SOFT',
  '',
  '# Tiered gear',
  '',
  ...rule(5, 'Rare', 45),
  ...rule(4, 'Rare', 44),
  ...rule(3, 'Rare', 43),
  ...rule(5, 'Magic', 42),
  ...rule(4, 'Magic', 41),
  ...rule(3, 'Magic', 40),
  'Show # $type->rr $tier->t1',
  '\tRarity Rare',
  '\tAreaLevel >= 65',
  '',
  'Show # $type->leveling->rare->universal $tier->highertier4',
  '\tUnidentifiedItemTier >= 4',
  '\tRarity Rare',
  '\tClass == "Amulets" "Quivers"',
  '\tAreaLevel <= 64',
  '',
].join('\r\n');

const drop = (rarity: SampleDrop['rarity'], tier: number, baseType = 'Warmonger Bow', itemClass = 'Bows'): SampleDrop =>
  ({ label: baseType, baseType, itemClass, rarity, kind: 'gear', props: { UnidentifiedItemTier: tier } });
/** Whether each tier 1 to 5 drop shows, e.g. "1.345" for all but tier 2. */
const shown = (doc: FilterDocument, rarity: SampleDrop['rarity'], area = 75) =>
  [1, 2, 3, 4, 5].map((t) => (placeDrop(doc, drop(rarity, t), area).shown ? t : '.')).join('');

describe('tiered gear by tier', () => {
  it('hides just the tier switched off, not the ones around it', () => {
    const doc = parseFilter(small);
    expect(shown(doc, 'Rare')).toBe('12345');
    setHiddenGearRarities(doc, 4, ['Magic', 'Rare']);
    expect(shown(doc, 'Rare')).toBe('123.5');
    expect(shown(doc, 'Magic')).toBe('123.5');
    setHiddenGearRarities(doc, 3, ['Magic', 'Rare']);
    setHiddenGearRarities(doc, 5, ['Magic', 'Rare']);
    expect(shown(doc, 'Rare')).toBe('12...');
    expect(blocks(doc).filter(isGearTierOff).map((b) => b.tier)).toEqual(['tier5', 'tier4', 'tier3']);
    // The off rules are no tiers of their own.
    expect(gearTiers(doc).map((t) => [t.tier, t.rules.length])).toEqual([[5, 2], [4, 3], [3, 2]]);
  });

  it('can hide only the magic or the rare gear of a tier', () => {
    const doc = parseFilter(small);
    setHiddenGearRarities(doc, 3, ['Magic']);
    expect(hiddenGearRarities(doc, 3)).toEqual(['Magic']);
    expect(shown(doc, 'Magic')).toBe('12.45');
    expect(shown(doc, 'Rare')).toBe('12345');
    setHiddenGearRarities(doc, 3, ['Rare']);
    expect(hiddenGearRarities(doc, 3)).toEqual(['Rare']);
    expect(shown(doc, 'Magic')).toBe('12345');
  });

  it('leaves the campaign and other items alone', () => {
    const doc = parseFilter(small);
    setHiddenGearRarities(doc, 4, ['Magic', 'Rare']);
    expect(shown(doc, 'Rare', 40)).toBe('12345');
    // Only the kinds of gear the tier rules are about: bows and rings here.
    const off = blocks(doc).find(isGearTierOff)!;
    expect(off.lines.find((l) => l.keyword === 'Class')!.values).toEqual(['Bows', 'Rings']);
    expect(placeDrop(doc, drop('Rare', 4, 'Emerald', 'Jewels'), 75).shown).toBe(true);
  });

  it('covers the tiers a rule takes when the filter has none for the next one', () => {
    const doc = parseFilter([...rule(5, 'Rare', 45), ...rule(2, 'Rare', 40)].join('\n'));
    setHiddenGearRarities(doc, 2, ['Rare']);
    expect(shown(doc, 'Rare')).toBe('1...5');
    expect(gearTierRarities(gearTiers(doc)[0]!)).toEqual(['Rare']);
  });

  it('switched on again leaves no trace, also after the file was saved and opened', () => {
    for (const text of [small, fixture('themes'), fixture('build-strictness')]) {
      let doc = parseFilter(text);
      const tiers = gearTiers(doc).map((t) => t.tier);
      expect(tiers.length).toBeGreaterThan(0);
      for (const t of tiers) setHiddenGearRarities(doc, t, ['Magic', 'Rare']);
      doc = parseFilter(serializeFilter(doc));
      for (const t of tiers) {
        expect(hiddenGearRarities(doc, t)).toEqual(['Magic', 'Rare']);
        setHiddenGearRarities(doc, t, []);
      }
      expect(serializeFilter(doc)).toBe(text);
    }
  });

  it('stays off at every loot level, and a chase base still shows', () => {
    const doc = parseFilter(small);
    setHiddenGearRarities(doc, 5, ['Magic', 'Rare']);
    for (const level of [6, 0]) {
      applyStrictness(doc, level);
      expect(shown(doc, 'Rare')).not.toContain('5');
    }
    addChase(doc, { name: 'Warmonger Bow', rarity: ['Rare'] });
    expect(shown(doc, 'Rare')).toContain('5');
    expect(shown(doc, 'Magic')).not.toContain('5');
  });

  it('works with rarity borders: their copies stay under the off rule', () => {
    const doc = parseFilter(small);
    for (const t of gearTiers(doc)) t.rules.forEach((b) => setRarityBorder(b, true));
    setHiddenGearRarities(doc, 3, ['Magic', 'Rare']);
    const plain = serializeFilter(doc);
    const saved = withRarityBorders(plain);
    expect(saved).toContain('[BORDER]');
    expect(shown(parseFilter(saved), 'Rare')).toBe('12.45');
    expect(withoutGenerated(saved)).toBe(plain);
  });
});
