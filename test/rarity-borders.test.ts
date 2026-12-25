import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addChase,
  applyTheme,
  blocks,
  currentChaseLook,
  gearTiers,
  hasRarityBorder,
  isChaseRule,
  parentTierOf,
  parseFilter,
  RARITY_COLORS,
  rarityBorders,
  readChase,
  readStyle,
  removeChase,
  rgbaToHex,
  serializeFilter,
  setChaseLook,
  setItemSound,
  setRarityBorder,
  setRuleState,
  takesRarityBorder,
  updateChase,
  withItemSounds,
  withoutGenerated,
  withRarityBorders,
  type FilterDocument,
} from '../src/core/filter';
import { placeDrop, type SampleDrop } from '../src/core/filter/loot-preview';

const fixture = (name: string) => readFileSync(join(__dirname, `fixtures/filters/${name}.filter`), 'utf8');

const small = [
  '# A filter',
  '',
  'Show # %D7 $type->ut->rare $tier->gear5a !exotics_btier',
  '\tUnidentifiedItemTier >= 5',
  '\tRarity Rare',
  '\tClass == "Bows" "Rings"',
  '\tSetBorderColor 0 240 190 255',
  '',
  'Hide # %D4 $type->ut->magic $tier->gear5b !exotics_ctier',
  '\tUnidentifiedItemTier >= 5',
  '\tRarity Magic',
  '\tSetBorderColor 0 240 190 255',
  '',
  '#Show # %D3 $type->ut->magic $tier->gear2b !gear_highlightdrop2',
  '#\tUnidentifiedItemTier >= 2',
  '#\tRarity Magic',
  '#\tSetFontSize 40',
  '',
  'Hide # $type->endgame->conditionalhiders $tier->hider',
  '\tUnidentifiedItemTier <= 4',
  '\tRarity Normal Magic',
  '',
  'Show # $type->currency $tier->s !apex_stier',
  '\tBaseType == "Divine Orb"',
  '\tSetBorderColor 255 0 0 255',
  '',
].join('\r\n');

const drop = (rarity: SampleDrop['rarity'], baseType: string, itemClass: string, props: SampleDrop['props'] = {}): SampleDrop =>
  ({ label: baseType, baseType, itemClass, rarity, kind: 'gear', props });
/** The border a drop gets from the saved text, reading it top down like the game. */
const inGame = (text: string, d: SampleDrop) => {
  const { style, shown } = placeDrop(parseFilter(text), d, 75);
  return shown ? style.borderColor && rgbaToHex(style.borderColor) : 'hidden';
};
const bow = (rarity: SampleDrop['rarity']) => drop(rarity, 'Warmonger Bow', 'Bows');
const chaseRule = (doc: FilterDocument) => blocks(doc).find(isChaseRule)!;
const withBow = (rarity: ('Normal' | 'Magic' | 'Rare')[] = ['Normal', 'Magic', 'Rare']) => {
  const doc = parseFilter(small);
  addChase(doc, { name: 'Warmonger Bow', rarity });
  setRarityBorder(chaseRule(doc), true);
  return doc;
};

describe('rarity borders', () => {
  it('change nothing until a rule is ticked, and unticking leaves no trace', () => {
    expect(withRarityBorders(small)).toBe(small);
    const doc = parseFilter(small);
    for (const block of blocks(doc)) setRarityBorder(block, true);
    expect(serializeFilter(doc)).toContain('\t# @border rarity');
    for (const block of blocks(doc)) setRarityBorder(block, false);
    expect(serializeFilter(doc)).toBe(small);
  });

  it('give a chased base white, blue or yellow by the rarity it drops in', () => {
    const doc = withBow();
    const saved = withRarityBorders(serializeFilter(doc));
    expect(inGame(saved, bow('Normal'))).toBe(RARITY_COLORS.Normal);
    expect(inGame(saved, bow('Magic'))).toBe(RARITY_COLORS.Magic);
    expect(inGame(saved, bow('Rare'))).toBe(RARITY_COLORS.Rare);
    // Uniques are not chased.
    expect(inGame(saved, bow('Unique'))).toBeUndefined();
    // Everything but the border is the chase look.
    const own = readStyle(chaseRule(doc));
    const copies = blocks(parseFilter(saved)).filter((b) => b.headerComment?.includes('[BORDER]'));
    expect(copies).toHaveLength(3);
    for (const copy of copies) expect({ ...readStyle(copy), borderColor: own.borderColor }).toEqual(own);
  });

  it('only for the rarities picked', () => {
    const doc = withBow(['Magic']);
    expect(rarityBorders(chaseRule(doc)).map(rgbaToHex)).toEqual([RARITY_COLORS.Magic]);
    const saved = withRarityBorders(serializeFilter(doc));
    expect(saved.match(/\[BORDER\]/g)).toHaveLength(1);
    expect(inGame(saved, bow('Rare'))).toBeUndefined();
  });

  it('stay with a chase base through other edits, and go on the next one', () => {
    const doc = withBow();
    updateChase(doc, 'Warmonger Bow', { rarity: ['Magic', 'Rare'], itemLevel: 82 });
    setChaseLook(doc, 's');
    expect(hasRarityBorder(chaseRule(doc))).toBe(true);
    expect(currentChaseLook(doc)).toBe('s');
    addChase(doc, { name: 'Greatsword', rarity: ['Magic'] });
    expect(blocks(doc).filter(isChaseRule).map(hasRarityBorder)).toEqual([true, true]);
    expect(readChase(doc).map((c) => c.name)).toEqual(['Warmonger Bow', 'Greatsword']);
    removeChase(doc, 'Warmonger Bow');
    removeChase(doc, 'Greatsword');
    expect(serializeFilter(doc)).toBe(small);
  });

  it('come off byte for byte when the filter is opened, however often it is saved', () => {
    for (const text of [small, fixture('themes'), fixture('build-strictness'), fixture('valuable-bases')]) {
      const doc = parseFilter(text);
      const ticked = blocks(doc).filter(takesRarityBorder);
      for (const block of ticked) setRarityBorder(block, true);
      const plain = serializeFilter(doc);
      const saved = withRarityBorders(plain);
      expect(ticked.length).toBeGreaterThan(0);
      expect(saved).toContain('[BORDER]');
      expect(withoutGenerated(saved)).toBe(plain);
      expect(withRarityBorders(saved)).toBe(saved);
    }
  });

  it('find tiered gear by its tier, not the rules that hide low tiers', () => {
    const doc = parseFilter(small);
    expect(gearTiers(doc).map((t) => [t.tier, t.rules.map((b) => b.tier)])).toEqual([[5, ['gear5a', 'gear5b']], [2, ['gear2b']]]);
  });

  it('colour tiered gear, and a hidden tier once the loot level shows it', () => {
    const doc = parseFilter(small);
    for (const rule of gearTiers(doc)[0]!.rules) setRarityBorder(rule, true);
    const rare = drop('Rare', 'Gold Ring', 'Rings', { UnidentifiedItemTier: 5 });
    const magic = drop('Magic', 'Gold Ring', 'Rings', { UnidentifiedItemTier: 5 });
    const saved = () => withRarityBorders(serializeFilter(doc));
    expect(inGame(saved(), rare)).toBe(RARITY_COLORS.Rare);
    expect(inGame(saved(), magic)).toBe('hidden');
    setRuleState(gearTiers(doc)[0]!.rules[1]!, 'show');
    expect(inGame(saved(), magic)).toBe(RARITY_COLORS.Magic);
  });

  it('keep the tier a copy belongs to, for spoken names by tier', () => {
    const doc = parseFilter(small);
    setRarityBorder(gearTiers(doc)[0]!.rules[0]!, true);
    const copy = blocks(parseFilter(withRarityBorders(serializeFilter(doc)))).find((b) => b.headerComment?.includes('[BORDER]'))!;
    expect(parentTierOf(copy)).toBe('b');
  });

  it('leave filter styles and item sounds working', () => {
    const doc = withBow();
    setItemSound(doc, { item: 'Warmonger Bow', file: 'sounds/a.mp3', volume: 300 });
    const plain = serializeFilter(doc);
    const saved = withItemSounds(withRarityBorders(plain)).text;
    const heard = placeDrop(parseFilter(saved), bow('Magic'), 75).style;
    expect(heard.customSound).toMatchObject({ file: 'sounds/a.mp3' });
    expect(rgbaToHex(heard.borderColor!)).toBe(RARITY_COLORS.Magic);
    expect(withoutGenerated(saved)).toBe(plain);
    applyTheme(doc, 'obsidian');
    expect(inGame(withRarityBorders(serializeFilter(doc)), bow('Rare'))).toBe(RARITY_COLORS.Rare);
  });
});
