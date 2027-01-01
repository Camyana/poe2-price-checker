import { describe, expect, it } from 'vitest';
import {
  blocks,
  defaultTier,
  isOverride,
  itemTiers,
  overriddenItems,
  overrides,
  parseFilter,
  PARENT_TIERS,
  pickTier,
  placeUnique,
  readStyle,
  serializeFilter,
  setOverride,
  TIER_PICKS,
  tierShownBy,
  type FilterDocument,
} from '../src/core/filter';
import { matches } from '../src/core/filter/loot-preview';
import { fixture } from './helpers';

// NeverSink's 1.0.1a lists for tablets and uniques, cut down: the base is named by its unique's tier first.
const TABLETS = [
  'Show # $type->uniques $tier->t1 !apex_stier',
  '\tRarity Unique',
  '\tBaseType == "Abyss Tablet"',
  '\tSetFontSize 45',
  '\tSetTextColor 255 0 0 255',
  '\tSetBackgroundColor 255 255 255 255',
  '',
  'Show # %H8 $type->uniques $tier->t2 !uniques_a',
  '\tRarity Unique',
  '\tBaseType == "Plumed Cap"',
  '\tSetFontSize 45',
  '\tSetBackgroundColor 188 96 37 255',
  '',
  'Show # %H5 $type->uniques $tier->t3 !uniques_b',
  '\tRarity Unique',
  '\tBaseType == "Expedition Tablet"',
  '\tSetFontSize 42',
  '\tSetTextColor 188 96 37 255',
  '\tSetBackgroundColor 53 13 13 255',
  '',
  'Hide # %H4 $type->uniques $tier->hideable !uniques_c',
  '\tRarity Unique',
  '\tBaseType == "Torn Gloves"',
  '\tSetFontSize 40',
  '\tSetTextColor 188 96 37 255',
  '\tPlayAlertSound 3 300',
  '',
  'Show # $type->fragments->generic $tier->a !fragments_a',
  '\tBaseType == "Breachstone"',
  '\tSetFontSize 45',
  '\tSetBackgroundColor 220 0 255 255',
  '',
  'Show # $type->fragments->generic $tier->b !fragments_b',
  '\tBaseType == "Abyss Tablet" "Expedition Tablet"',
  '\tSetFontSize 42',
  '\tSetBackgroundColor 220 0 255 255',
  '\tPlayAlertSound 2 300',
  '',
  '#Show # $type->fragments->generic $tier->d !fragments_d',
  '#\tSetFontSize 40',
  '#\tSetTextColor 200 75 200 255',
  '',
  'Hide # $type->fragments->generic $tier->exhide !utility_minimize',
  '\tBaseType == "Expedition Tablet"',
  '\tSetFontSize 18',
  '',
  'Show # %H6 $type->miscmapitemsextra $tier->trialkeysanctumtop !fragments_c',
  '\tBaseType == "Djinn Barya"',
  '\tSetFontSize 42',
  '\tSetBackgroundColor 180 75 225 255',
  '',
].join('\n');

const TABLET = 'Expedition Tablet';
const tablets = () => parseFilter(TABLETS);
const uncut = () => parseFilter(fixture('filters/uncut-gems.filter'));
/** The first rule that catches a tablet of this rarity, as the game reads the filter. */
const drop = (doc: FilterDocument, rarity: 'Normal' | 'Magic' | 'Rare' | 'Unique') =>
  blocks(doc).find((b) => b.enabled && matches(b, { label: TABLET, baseType: TABLET, itemClass: 'Tablet', rarity, kind: 'map' }, 75))!;

describe('the Items page\'s tier picker', () => {
  it('offers S to E, Hide and Default, with a look for every letter in any filter', () => {
    expect(TIER_PICKS).toEqual(['s', 'a', 'b', 'c', 'd', 'e', 'hide', 'default']);
    for (const text of [TABLETS, fixture('filters/uncut-gems.filter'), fixture('filters/tiered.filter'), 'Show\n\tClass "Currency"\n']) {
      const { looks, current } = itemTiers(parseFilter(text), { name: 'Chaos Orb' });
      expect(current).toBe('default');
      for (const letter of PARENT_TIERS) expect(readStyle(looks[letter]).fontSize).toBeGreaterThan(20);
    }
  });

  it('an ordinary drop\'s default is not its unique\'s tier', () => {
    const doc = tablets();
    expect(defaultTier(doc, { name: TABLET })).toMatchObject({ letter: 'b', shown: true, block: { type: 'fragments->generic', tier: 'b' } });
    expect(defaultTier(doc, { name: TABLET, unique: true })).toMatchObject({ letter: 'b', shown: true, block: { type: 'uniques', tier: 't3' } });
    expect(defaultTier(doc, { name: 'Torn Gloves', unique: true })).toMatchObject({ letter: 'c', shown: false });
  });

  it('takes each letter\'s look from the item\'s own kind', () => {
    const doc = tablets();
    const fragment = itemTiers(doc, { name: TABLET }).looks;
    expect(fragment.d.type).toBe('fragments->generic');
    // Its list has no C: another list in the same colours does.
    expect(fragment.c.type).toBe('miscmapitemsextra');
    const unique = itemTiers(doc, { name: TABLET, unique: true }).looks;
    expect([unique.s, unique.a, unique.b, unique.c].map((b) => b.tier)).toEqual(['t1', 't2', 't3', 'hideable']);
    // No unique tier is as low as D and E: C's colour, smaller and silent.
    expect(readStyle(unique.d)).toEqual({ fontSize: 36, textColor: { r: 188, g: 96, b: 37, a: 255 } });
    expect(readStyle(unique.e).fontSize).toBe(32);
    // Making those left the filter's own rule as it was.
    expect(serializeFilter(doc)).toBe(TABLETS);
  });

  it('remembers the default under a pick, and goes back to it byte for byte', () => {
    const doc = tablets();
    for (const pick of ['s', 'd', 'hide', 'b'] as const) {
      pickTier(doc, { name: TABLET }, pick);
      const now = itemTiers(doc, { name: TABLET });
      expect(now.current).toBe(pick);
      expect(now.default).toMatchObject({ letter: 'b', shown: true });
      expect(overrides(doc)).toHaveLength(1);
      expect(tierShownBy(doc, { name: TABLET })).toBe(now.override);
      // Read back from the saved file it is the same pick.
      expect(itemTiers(parseFilter(serializeFilter(doc)), { name: TABLET }).current).toBe(pick);
    }
    pickTier(doc, { name: TABLET }, 'default');
    expect(itemTiers(doc, { name: TABLET }).current).toBe('default');
    expect(serializeFilter(doc)).toBe(TABLETS);
  });

  it('shows a tier the loot level hides once it is picked', () => {
    const doc = tablets();
    pickTier(doc, { name: TABLET, unique: true }, 'c');
    expect(placeUnique(doc, TABLET)).toMatchObject({ shown: true, style: { fontSize: 40 } });
  });

  it('keeps a base and its unique apart', () => {
    const doc = tablets();
    pickTier(doc, { name: TABLET }, 'hide');
    for (const rarity of ['Normal', 'Magic', 'Rare'] as const) expect(drop(doc, rarity).visibility).toBe('Hide');
    expect(drop(doc, 'Unique')).toMatchObject({ type: 'uniques', tier: 't3' });
    expect(itemTiers(doc, { name: TABLET, unique: true }).current).toBe('default');
    pickTier(doc, { name: TABLET, unique: true }, 'a');
    expect(isOverride(drop(doc, 'Unique'))).toBe(true);
    expect(drop(doc, 'Rare').visibility).toBe('Hide');
    expect([overriddenItems(doc), overriddenItems(doc, true)]).toEqual([[TABLET], [TABLET]]);
    pickTier(doc, { name: TABLET }, 'default');
    expect(itemTiers(doc, { name: TABLET, unique: true }).current).toBe('a');
    pickTier(doc, { name: TABLET, unique: true }, 'default');
    expect(serializeFilter(doc)).toBe(TABLETS);
  });

  it('an older pick, made for every rarity, has the unique until one of them is picked anew', () => {
    const old = () => {
      const doc = tablets();
      setOverride(doc, TABLET, { block: blocks(doc).find((b) => b.tier === 'hideable')!, hide: true });
      return doc;
    };
    let doc = old();
    expect(itemTiers(doc, { name: TABLET, unique: true })).toMatchObject({ current: 'hide', default: { letter: 'b' } });
    // The unique's own pick goes above it.
    pickTier(doc, { name: TABLET, unique: true }, 's');
    expect(drop(doc, 'Unique')).toMatchObject({ visibility: 'Show', type: 'overrides' });
    expect(drop(doc, 'Magic').visibility).toBe('Hide');
    // Default for the unique leaves the base hidden.
    doc = old();
    pickTier(doc, { name: TABLET, unique: true }, 'default');
    expect(drop(doc, 'Unique')).toMatchObject({ type: 'uniques', tier: 't3' });
    expect(drop(doc, 'Magic').visibility).toBe('Hide');
    expect(itemTiers(doc, { name: TABLET }).current).toBe('hide');
  });

  it('an uncut gem level takes the same tiers', () => {
    const doc = uncut();
    const before = serializeFilter(doc);
    const name = 'Uncut Skill Gem (Level 18)';
    expect(itemTiers(doc, { name }).default.block?.tier).toBe('skillgemprogression18');
    pickTier(doc, { name }, 'a');
    expect(itemTiers(doc, { name }).current).toBe('a');
    expect(serializeFilter(doc)).toContain('!custom_a Uncut Skill Gem (Level 18)\n\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n');
    pickTier(doc, { name }, 'default');
    expect(serializeFilter(doc)).toBe(before);
  });

  it('currency says nothing about rarity in its rule', () => {
    const doc = uncut();
    pickTier(doc, { name: 'Divine Orb' }, 'e');
    expect(overrides(doc)[0]!.lines.map((l) => l.keyword)).not.toContain('Rarity');
  });
});
