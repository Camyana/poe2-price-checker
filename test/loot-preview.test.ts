import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blocks, parentTiers, parseFilter, serializeFilter } from '../src/core/filter';
import { LOOT_SCENES, matches, previewDrops, tierVisibility, type LootScene, type SampleDrop } from '../src/core/filter/loot-preview';

// Rules taken from NeverSink's 1.0.0a semi-strict filter.
const text = readFileSync(join(__dirname, 'fixtures/filters/build-strictness.filter'), 'utf8');
const campaign = LOOT_SCENES.find((s) => s.id === 'campaign')!;
const shownAt = (scene: LootScene, label: string, level: number, doc = parseFilter(text)): boolean =>
  previewDrops(doc, scene, level).find((r) => r.drop.label === label)!.shown;

const drop = (over: Partial<SampleDrop> = {}): SampleDrop => ({
  label: 'x',
  baseType: 'Orb of Augmentation',
  itemClass: 'Stackable Currency',
  kind: 'currency',
  ...over,
});

describe('loot preview', () => {
  it('follows the strictness marks without changing the filter', () => {
    const doc = parseFilter(text);
    // "%H2 supplymagic": shows up to Semi-Strict, hidden from Strict on.
    expect(shownAt(campaign, 'Orb of Augmentation', 2, doc)).toBe(true);
    expect(shownAt(campaign, 'Orb of Augmentation', 3, doc)).toBe(false);
    // "%H1 supplieslow": hidden from Semi-Strict on.
    expect(shownAt(campaign, 'Scroll of Wisdom', 1, doc)).toBe(true);
    expect(shownAt(campaign, 'Scroll of Wisdom', 2, doc)).toBe(false);
    // Campaign rares switch off above Very Strict.
    expect(shownAt(campaign, 'Rare Bow', 4, doc)).toBe(true);
    expect(shownAt(campaign, 'Rare Bow', 5, doc)).toBe(false);
    expect(serializeFilter(doc)).toBe(text);
  });

  it('reads conditions the way the game does', () => {
    const doc = parseFilter(`Show
\tClass == "Stackable Currency"
\tStackSize >= 5
\tAreaLevel <= 64

Show
\tCorrupted False
\tWaystoneTier 3 4

Show
\tHasExplicitMod >=1 "of Many"
`);
    const [stack, waystone, mod] = blocks(doc);
    expect(matches(stack!, drop({ props: { StackSize: 5 } }), 40)).toBe(true);
    expect(matches(stack!, drop({ props: { StackSize: 4 } }), 40)).toBe(false);
    expect(matches(stack!, drop({ props: { StackSize: 5 } }), 70)).toBe(false);
    expect(matches(waystone!, drop({ props: { WaystoneTier: 4 } }), 70)).toBe(true);
    expect(matches(waystone!, drop({ props: { WaystoneTier: 4, Corrupted: true } }), 70)).toBe(false);
    expect(matches(waystone!, drop({ props: { WaystoneTier: 5 } }), 70)).toBe(false);
    // The samples carry no mods, so mod rules never catch them.
    expect(matches(mod!, drop(), 70)).toBe(false);
  });

  it('adds up Continue rules, stops at the first rule without it, and shows what no rule catches', () => {
    const doc = parseFilter(`Show
\tBaseType "Orb"
\tSetFontSize 40
\tContinue

Hide
\tClass "Stackable Currency"
\tSetTextColor 10 20 30

Show
\tSetFontSize 20
`);
    const scene: LootScene = { id: 'maps', name: 'Maps', areaLevel: 70, drops: [drop(), drop({ baseType: 'Gold', itemClass: 'Gold' })] };
    const [orb, gold] = previewDrops(doc, scene, 0);
    expect(orb!.shown).toBe(false);
    expect(orb!.style.fontSize).toBe(40);
    expect(orb!.style.textColor).toEqual({ r: 10, g: 20, b: 30, a: 255 });
    expect(gold!.shown).toBe(true);
    expect(gold!.style.fontSize).toBe(20);
    const none = previewDrops(parseFilter('Hide\n\tClass "Boots"\n'), scene, 0);
    expect(none.every((r) => r.shown && !r.block)).toBe(true);
  });

  it('skips rules that are switched off', () => {
    const doc = parseFilter('#Hide\n\tBaseType "Orb"\n\nShow\n\tSetFontSize 30\n');
    const scene: LootScene = { id: 'maps', name: 'Maps', areaLevel: 70, drops: [drop()] };
    expect(previewDrops(doc, scene, 0)[0]!.shown).toBe(true);
  });

  it('tells which tiers a level starts to hide', () => {
    const doc = parseFilter(`Show # %H3 $type->currency $tier->e
\tBaseType == "Orb of Transmutation"

Show # %H5 $type->currency->essence $tier->d
\tBaseType == "Lesser Essence of Abrasion"

Show # %H5 $type->currency $tier->d
\tBaseType == "Regal Orb"

Show # $type->currency $tier->a
\tBaseType == "Divine Orb"
`);
    const groups = parentTiers(doc);
    const at = (level: number) => Object.fromEntries(tierVisibility(doc, groups, level).map((t) => [t.key, `${t.shown}/${t.total}`]));
    expect(at(3)).toEqual({ a: '1/1', d: '2/2', e: '1/1' });
    expect(at(4)).toEqual({ a: '1/1', d: '2/2', e: '0/1' });
    expect(at(6)).toEqual({ a: '1/1', d: '0/2', e: '0/1' });
    expect(tierVisibility(doc, groups, 6).find((t) => t.key === 'd')!.hiddenLists).toEqual(['currency->essence', 'currency']);
  });
});
