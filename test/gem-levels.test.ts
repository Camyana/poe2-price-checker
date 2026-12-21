import { describe, expect, it } from 'vitest';
import {
  addBaseType,
  addCustomRule,
  blocks,
  currentGemLook,
  gemLooks,
  gemRuleAt,
  itemShownBy,
  levelledGem,
  moveItem,
  moveToTier,
  overrideFor,
  overrides,
  parseFilter,
  readRuleSpec,
  repairGemLevelNames,
  serializeFilter,
  setGemLook,
  updateCustomRule,
  type FilterDocument,
  type LevelledGem,
} from '../src/core/filter';
import { matches } from '../src/core/filter/loot-preview';
import { fixture } from './helpers';

const load = () => parseFilter(fixture('filters/uncut-gems.filter'));
const gem = (name: string) => levelledGem(name)!;
const L18 = 'Uncut Skill Gem (Level 18)';
const rule = (doc: FilterDocument, type: string, tier: string) => blocks(doc).find((b) => b.type === type && b.tier === tier)!;

/** How the game decides the gem at an area level: the first switched-on rule that matches. Its base name has the level in it. */
function decide(doc: FilterDocument, g: LevelledGem, area: number) {
  const drop = { label: g.name, baseType: g.name, itemClass: g.itemClass, kind: 'gem' as const, props: { GemLevel: g.level, ItemLevel: g.level } };
  return blocks(doc).find((b) => b.enabled && matches(b, drop, area));
}

/** Every base name in a BaseType list. */
const namedBases = (doc: FilterDocument) => blocks(doc).flatMap((b) => b.lines.filter((l) => l.keyword === 'BaseType').flatMap((l) => l.values));

describe('uncut gem levels', () => {
  it('reads a gem level\'s full name as the shared base and the level', () => {
    expect(levelledGem(L18)).toEqual({ name: L18, base: 'Uncut Skill Gem', itemClass: 'Uncut Skill Gems', level: 18 });
    expect(levelledGem('Uncut Spirit Gem (Level 20)')?.base).toBe('Uncut Spirit Gem');
    expect(levelledGem('Uncut Support Gem (Level 3)')?.level).toBe(3);
    // Thaumaturgic Flux keeps its level in its base type: not an uncut gem.
    expect(levelledGem('Thaumaturgic Flux (Level 18)')).toBeUndefined();
    expect(levelledGem('Uncut Skill Gem')).toBeUndefined();
  });

  it('finds the rules that decide a gem level, by area', () => {
    const doc = load();
    const g = gem(L18);
    expect(gemRuleAt(doc, g, 75)?.tier).toBe('skillgemprogression18');
    expect(gemRuleAt(doc, g, 40)?.tier).toBe('skillgemprogression18');
    expect(gemRuleAt(doc, g, 81)?.tier).toBe('otherskilleg');
    expect(gemRuleAt(doc, gem('Uncut Skill Gem (Level 20)'), 75)?.tier).toBe('skill20');
    expect(itemShownBy(doc, L18)?.tier).toBe('skillgemprogression18');
  });

  it('offers the looks of its tier list, then Hide', () => {
    const doc = load();
    const looks = gemLooks(doc, gem(L18));
    expect(looks.map((l) => l.label)).toEqual(['S', 'Level 19', 'Levelling', 'Low', 'Hide']);
    expect(looks.at(-1)!.block.tier).toBe('exhide');
    expect(looks.every((l) => l.block.type === 'gems->uncut')).toBe(true);
    expect(currentGemLook(doc, gem(L18), looks)?.label).toBe('Levelling');
  });

  it('hides one gem level everywhere with an override at the top', () => {
    const doc = load();
    const before = serializeFilter(doc);
    const g = gem(L18);
    const hide = gemLooks(doc, g).find((l) => l.hide)!;
    const own = setGemLook(doc, g, hide)!;

    expect(own.visibility).toBe('Hide');
    expect(own.headerComment).toBe(' $type->overrides $tier->custom1 Uncut Skill Gem (Level 18)');
    expect(overrideFor(doc, L18)).toBe(own);
    // The very first rule of the filter, under the overrides banner, ids in file order.
    expect(blocks(doc)[0]).toBe(own);
    expect(blocks(doc).map((b) => b.id)).toEqual(blocks(doc).map((_, i) => i));
    const text = serializeFilter(doc);
    expect(text).toContain('# Your overrides: looks picked on the loot filter designer\'s Items page. They come first, so they win.\n#=');
    // NeverSink's form: part of the name, no "==", and the level.
    expect(text).toContain('Hide # $type->overrides $tier->custom1 Uncut Skill Gem (Level 18)\n\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n\tSetFontSize 18\n');
    // No base type the game can't read.
    expect(namedBases(doc).some((n) => n.includes('(Level'))).toBe(false);

    for (const area of [1, 40, 65, 75, 79, 80, 83]) expect(decide(doc, g, area)).toBe(own);
    // Other levels keep their looks.
    expect(decide(doc, gem('Uncut Skill Gem (Level 17)'), 75)?.tier).toBe('skillgemprogression17');
    expect(decide(doc, gem('Uncut Skill Gem (Level 19)'), 75)?.tier).toBe('skill19');
    expect(decide(doc, gem('Uncut Spirit Gem (Level 18)'), 75)?.tier).toBe('spiritgemprogression18');
    expect(currentGemLook(doc, g)?.hide).toBe(true);
    expect(itemShownBy(doc, L18)).toBe(own);

    // Picking the filter's own look again takes the override (and the banner) out: the file is as it was.
    const back = gemLooks(doc, g).find((l) => l.label === 'Levelling')!;
    expect(setGemLook(doc, g, back)).toBeUndefined();
    expect(serializeFilter(doc)).toBe(before);
  });

  it('gives a gem level another tier look, with no sound when hidden', () => {
    const doc = load();
    const g = gem('Uncut Skill Gem (Level 17)');
    const top = gemLooks(doc, g).find((l) => l.label === 'S')!;
    const own = setGemLook(doc, g, top)!;
    expect(own.visibility).toBe('Show');
    expect(own.headerComment).toContain('!custom_s');
    expect(serializeFilter(doc)).toContain('\tGemLevel 17\n\tSetFontSize 45\n\tSetTextColor 255 0 0 255');
    expect(currentGemLook(doc, g)?.label).toBe('S');
    for (const area of [1, 40, 75, 83]) expect(decide(doc, g, area)).toBe(own);
    // Changing it again replaces the override rather than stacking another.
    const hidden = setGemLook(doc, g, { block: rule(doc, 'gems->uncut', 'skill19'), hide: true })!;
    expect(overrides(doc)).toEqual([hidden]);
    expect(hidden.lines.some((l) => /Sound|PlayEffect|MinimapIcon/.test(l.keyword))).toBe(false);
  });

  it('the old "BaseType == \\"Uncut Skill Gem\\"" form never matches a real gem', () => {
    const doc = parseFilter('Hide\n\tBaseType == "Uncut Skill Gem"\n\tGemLevel 18\n');
    expect(decide(doc, gem(L18), 75)).toBeUndefined();
    const partial = parseFilter('Hide\n\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n');
    expect(decide(partial, gem(L18), 75)).toBeDefined();
    expect(decide(partial, gem('Uncut Skill Gem (Level 17)'), 75)).toBeUndefined();
  });

  it('a tier move of a gem level makes an override instead of naming it', () => {
    const doc = load();
    // What the Items page did before: put the gem in the currency Hide rule.
    moveToTier(doc, L18, rule(doc, 'currency', 'exhide'));
    expect(namedBases(doc).some((n) => n.includes('(Level'))).toBe(false);
    expect(overrideFor(doc, L18)?.visibility).toBe('Hide');
    expect(overrideFor(doc, L18)?.type).toBe('overrides');
    expect(decide(doc, gem(L18), 75)?.visibility).toBe('Hide');
  });

  it('never names a gem level in a BaseType list', () => {
    const doc = load();
    expect(() => moveItem(doc, L18, rule(doc, 'currency', 'exhide'))).toThrow(/tiered by gem level/);
    expect(() => addBaseType(rule(doc, 'currency', 's'), L18)).toThrow(/tiered by gem level/);
    // A custom rule for it names the shared base and the level.
    addCustomRule(doc, { name: 'Mine', visibility: 'Show', items: [L18], classes: [], rarity: [] }, blocks(doc)[0]);
    expect(serializeFilter(doc)).toContain('\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n');
  });

  it('keeps the gem level when the rule builder edits the rule', () => {
    const doc = load();
    const own = setGemLook(doc, gem(L18), gemLooks(doc, gem(L18)).find((l) => l.hide)!)!;
    const spec = readRuleSpec(own);
    expect(spec).toMatchObject({ items: ['Uncut Skill Gem'], gemLevel: 18, visibility: 'Hide' });
    updateCustomRule(own, { ...spec, name: 'No level 18' });
    expect(overrideFor(doc, L18)).toBe(own);
    expect(serializeFilter(doc)).toContain('Hide # $type->overrides $tier->custom1 No level 18\n\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n');
  });

  it('repairs a filter that names a gem level in a tier', () => {
    const broken = fixture('filters/uncut-gems.filter').replace(
      'BaseType == "Chance Shard" "Transmutation Shard"',
      'BaseType == "Chance Shard" "Transmutation Shard" "Uncut Skill Gem (Level 18)"',
    ).replace(
      'BaseType == "Chaos Orb" "Vaal Orb"',
      'BaseType == "Chaos Orb" "Uncut Spirit Gem (Level 19)" "Vaal Orb"',
    );
    const doc = parseFilter(broken);
    const fixes = repairGemLevelNames(doc);
    expect(fixes.map((f) => [f.name, f.became])).toEqual([
      ['Uncut Spirit Gem (Level 19)', 'styled'],
      ['Uncut Skill Gem (Level 18)', 'hidden'],
    ]);
    expect(namedBases(doc).some((n) => n.includes('(Level'))).toBe(false);
    expect(decide(doc, gem(L18), 75)?.visibility).toBe('Hide');
    // The hidden gem takes the uncut list's hidden look (font size 18), not the currency one.
    expect(serializeFilter(doc)).toContain('$tier->custom2 Uncut Skill Gem (Level 18)\n\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n\tSetFontSize 18\n');
    const spirit = overrideFor(doc, 'Uncut Spirit Gem (Level 19)')!;
    expect(spirit.visibility).toBe('Show');
    expect(serializeFilter(doc)).toContain('\tGemLevel 19\n\tSetFontSize 45\n\tSetTextColor 0 0 0 255');
    expect(blocks(doc).map((b) => b.id)).toEqual(blocks(doc).map((_, i) => i));
    // Nothing to repair in a clean filter.
    expect(repairGemLevelNames(load())).toEqual([]);
  });

  it('turns an old rule for a gem level that never matched into an override', () => {
    // What the designer saved earlier on 21 Dec: an S look for level 18 above its tier, with "==".
    const old = fixture('filters/uncut-gems.filter').replace(
      'Show # %H5 $type->gems->uncut $tier->skillgemprogression18',
      'Show # $type->gems->uncut $tier->custom3 !custom_s Uncut Skill Gem (Level 18)\n\tBaseType == "Uncut Skill Gem"\n\tGemLevel 18\n\tSetFontSize 45\n\tSetTextColor 255 0 0 255\n\nShow # %H5 $type->gems->uncut $tier->skillgemprogression18',
    );
    const doc = parseFilter(old);
    expect(decide(doc, gem(L18), 75)?.tier).toBe('skillgemprogression18');
    expect(repairGemLevelNames(doc).map((f) => [f.name, f.became])).toEqual([['Uncut Skill Gem (Level 18)', 'styled']]);
    expect(blocks(doc).some((b) => b.tier === 'custom3')).toBe(false);
    const own = overrideFor(doc, L18)!;
    expect(own.headerComment).toContain('!custom_s');
    expect(blocks(doc)[0]).toBe(own);
    expect(decide(doc, gem(L18), 75)).toBe(own);
    expect(serializeFilter(doc)).toContain('\tBaseType "Uncut Skill Gem"\n\tGemLevel 18\n\tSetFontSize 45\n\tSetTextColor 255 0 0 255\n');
  });
});
