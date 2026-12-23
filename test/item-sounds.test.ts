import { describe, expect, it } from 'vitest';
import {
  blocks,
  isItemSoundBlock,
  itemSoundFor,
  itemSounds,
  matchClips,
  parentTiers,
  parseFilter,
  planItemSounds,
  planTts,
  removeItemSound,
  removeOverride,
  serializeFilter,
  setItemSound,
  setOverride,
  withItemSounds,
  withoutGenerated,
  withTts,
  type FilterDocument,
  type ItemSound,
} from '../src/core/filter';
import { placeDrop, type SampleDrop } from '../src/core/filter/loot-preview';
import { uniqueDrop } from '../src/core/filter/unique-search';
import { fixture } from './helpers';

const HORN = 'sounds/air horn.mp3';
const horn = (item: string, more: Partial<ItemSound> = {}): ItemSound => ({ item, file: HORN, volume: 250, ...more });

/** The filter as saved with these picks, and as it reads back. */
function save(text: string, ...sounds: ItemSound[]): { text: string; doc: FilterDocument; edited: string } {
  const doc = parseFilter(text);
  for (const s of sounds) setItemSound(doc, s);
  const edited = serializeFilter(doc);
  const out = withItemSounds(edited).text;
  return { text: out, doc: parseFilter(out), edited };
}

const currency = (name: string, stack = 1): SampleDrop => ({ label: name, baseType: name, itemClass: 'Stackable Currency', kind: 'currency', props: { StackSize: stack } });

const SIMPLE = `# My header
# VERSION 1

Show # $type->currency $tier->s !apex_stier
	Class == "Stackable Currency"
	BaseType == "Divine Orb" "Mirror of Kalandra"
	SetFontSize 45
	PlayAlertSound 6 300
	PlayEffect Red

Show # $type->currency $tier->stacks
	StackSize >= 10
	BaseType == "Chaos Orb" "Exalted Orb"
	SetFontSize 42
	PlayAlertSound 2 300

Show # $type->currency $tier->b
	BaseType == "Chaos Orb" "Exalted Orb"
	SetFontSize 38

Hide # $type->currency $tier->hide
	BaseType == "Scroll of Wisdom"

Show # $type->uniques $tier->t1
	Rarity Unique
	BaseType == "Heavy Belt" "Sapphire Ring"
	PlayAlertSound 6 300
	SetFontSize 45

Show # $type->rares $tier->belts
	Rarity Rare
	Class == "Belts"
	ItemLevel >= 80
	SetFontSize 40

Hide
	Class == "Belts" "Rings"
`;

describe('sounds picked for one item', () => {
  it('keeps the picks as comments above the first rule, and puts the file back as it was', () => {
    const doc = parseFilter(SIMPLE);
    setItemSound(doc, horn('Divine Orb'));
    setItemSound(doc, { item: 'Heavy Belt', unique: true, alert: '3', volume: 300 });
    setItemSound(doc, { item: 'Chaos Orb', volume: 300 });
    const text = serializeFilter(doc);
    expect(text).toContain('# @sound "Divine Orb" "sounds/air horn.mp3" 250\n# @sound unique "Heavy Belt" alert 3 300\n# @sound "Chaos Orb" none\n');
    expect(text.indexOf('# My header')).toBe(0);
    expect(text.indexOf('@sound')).toBeLessThan(text.indexOf('Show #'));
    // Read back from the file, they are the same picks.
    const again = parseFilter(text);
    expect(itemSounds(again)).toEqual([
      { item: 'Divine Orb', file: HORN, volume: 250 },
      { item: 'Heavy Belt', unique: true, alert: '3', volume: 300 },
      { item: 'Chaos Orb', volume: 300 },
    ]);
    expect(itemSoundFor(again, { item: 'Heavy Belt' })).toBeUndefined();
    // A new pick replaces the old one in place.
    setItemSound(again, { item: 'Divine Orb', file: 'other.wav', volume: 100 });
    expect(itemSounds(again).map((s) => s.file)).toEqual(['other.wav', undefined, undefined]);
    for (const s of itemSounds(again)) expect(removeItemSound(again, s)).toBe(true);
    expect(removeItemSound(again, { item: 'Divine Orb' })).toBe(false);
    expect(serializeFilter(again)).toBe(SIMPLE);
  });

  it('writes a copy of the item\'s rule, for that item alone, with its sound', () => {
    const out = save(SIMPLE, horn('Divine Orb'));
    expect(out.text).toContain(
      'Show # [SOUND] Divine Orb - its own sound, copy of the rule below\n' +
        '\tClass == "Stackable Currency"\n\tBaseType == "Divine Orb"\n\tSetFontSize 45\n\tPlayAlertSound 6 300\n\tPlayEffect Red\n' +
        '\tCustomAlertSoundOptional "sounds/air horn.mp3" 250\n\nShow # $type->currency $tier->s !apex_stier\n',
    );
    const divine = placeDrop(out.doc, currency('Divine Orb'), 75);
    expect(divine.style.customSound).toEqual({ file: HORN, volume: 250, optional: true });
    expect(divine.style.fontSize).toBe(45);
    expect(placeDrop(out.doc, currency('Mirror of Kalandra'), 75).style.customSound).toBeUndefined();
    // The copies come off when the filter is opened, and saving again writes the same file.
    expect(withoutGenerated(out.text)).toBe(out.edited);
    expect(withItemSounds(out.text).text).toBe(out.text);
  });

  it('covers every rule that can show the item, on a silent tier too', () => {
    const out = save(SIMPLE, horn('Exalted Orb'));
    expect(blocks(out.doc).filter(isItemSoundBlock)).toHaveLength(2);
    expect(placeDrop(out.doc, currency('Exalted Orb', 20), 75).style).toMatchObject({ fontSize: 42, customSound: { file: HORN } });
    expect(placeDrop(out.doc, currency('Exalted Orb'), 75).style).toMatchObject({ fontSize: 38, customSound: { file: HORN } });
    expect(placeDrop(out.doc, currency('Chaos Orb'), 75).style.customSound).toBeUndefined();
  });

  it('plays a game sound, or nothing, in place of the tier\'s', () => {
    const out = save(SIMPLE, { item: 'Divine Orb', alert: '9', volume: 200 }, { item: 'Mirror of Kalandra', volume: 300 });
    expect(placeDrop(out.doc, currency('Divine Orb'), 75).style.alertSound).toMatchObject({ id: '9', volume: 200 });
    expect(placeDrop(out.doc, currency('Mirror of Kalandra'), 75).style.alertSound).toBe('none');
  });

  it('leaves a hidden item hidden, and says its sound can\'t play', () => {
    const doc = parseFilter(SIMPLE);
    setItemSound(doc, horn('Scroll of Wisdom'));
    expect(planItemSounds(doc)[0]).toMatchObject({ plays: false, rules: [], atEnd: false });
    const out = withItemSounds(serializeFilter(doc));
    expect(out).toMatchObject({ rules: 0, items: 0 });
    // The pick is kept for when the item shows again.
    expect(out.text).toContain('@sound "Scroll of Wisdom"');
  });

  it('a unique\'s sound is for uniques on its base, not the plain base', () => {
    const out = save(SIMPLE, horn('Heavy Belt', { unique: true }));
    expect(placeDrop(out.doc, uniqueDrop('Heavy Belt'), 75).style).toMatchObject({ fontSize: 45, customSound: { file: HORN } });
    expect(placeDrop(out.doc, uniqueDrop('Sapphire Ring'), 75).style.customSound).toBeUndefined();
    const rare: SampleDrop = { label: 'x', baseType: 'Heavy Belt', itemClass: 'Belts', rarity: 'Rare', kind: 'gear', props: { ItemLevel: 82 } };
    expect(placeDrop(out.doc, rare, 80).style.customSound).toBeUndefined();
    // And the base's own sound reaches rules by class, while the unique keeps its own.
    const both = save(SIMPLE, { item: 'Heavy Belt', alert: '2', volume: 300 }, horn('Heavy Belt', { unique: true }));
    expect(placeDrop(both.doc, rare, 80).style).toMatchObject({ fontSize: 40, alertSound: { id: '2' } });
    expect(placeDrop(both.doc, uniqueDrop('Heavy Belt'), 75).style.customSound).toMatchObject({ file: HORN });
  });

  it('an item no rule is sure to catch gets a rule at the end of the filter', () => {
    const text = 'Show\n\tBaseType == "Chaos Orb"\n\tSetFontSize 40';
    const out = save(text, horn('Divine Orb'));
    expect(placeDrop(out.doc, currency('Divine Orb'), 75).style.customSound).toMatchObject({ file: HORN });
    expect(withoutGenerated(out.text).trimEnd()).toBe(out.edited);
  });

  it('an uncut gem level gets its sound at that level only', () => {
    const gems = fixture('filters/uncut-gems.filter');
    const out = save(gems, horn('Uncut Skill Gem (Level 19)'));
    const gem = (level: number): SampleDrop => ({ label: 'g', baseType: `Uncut Skill Gem (Level ${level})`, itemClass: 'Uncut Skill Gems', kind: 'gem', props: { GemLevel: level, ItemLevel: level } });
    const plain = parseFilter(gems);
    for (const level of [17, 18, 19, 20]) {
      const now = placeDrop(out.doc, gem(level), 75);
      expect(now.style.customSound).toEqual(level === 19 ? { file: HORN, volume: 250, optional: true } : placeDrop(plain, gem(level), 75).style.customSound);
      expect(now.style.fontSize).toBe(placeDrop(plain, gem(level), 75).style.fontSize);
    }
    expect(out.text).toMatch(/\[SOUND\] Uncut Skill Gem \(Level 19\)[^\n]*\n(?:\t[^\n]*\n)*?\tBaseType "Uncut Skill Gem"\n(?:\t[^\n]*\n)*?\tGemLevel 19\n/);
  });

  it('beats the item\'s look override and its spoken name', () => {
    const doc = parseFilter(SIMPLE);
    setOverride(doc, 'Divine Orb', { block: blocks(doc)[2]!, hide: false });
    setItemSound(doc, horn('Divine Orb'));
    // The section sits above the overrides' banner, and either can go without taking the other or the header.
    const text = serializeFilter(doc);
    expect(text.indexOf('@sound')).toBeLessThan(text.indexOf('# Your overrides:'));
    const { clips } = matchClips(['Divine Orb.mp3', 'Mirror of Kalandra.mp3'], ['Divine Orb', 'Mirror of Kalandra']);
    const ownSounds = new Set(['Divine Orb']);
    expect(planTts(doc, clips, new Set(), { ownSounds }).map((e) => e.status)).toEqual(['ownSound', 'spoken']);
    const out = parseFilter(withTts(withItemSounds(text).text, clips, new Set(), { ownSounds }).text);
    expect(placeDrop(out, currency('Divine Orb'), 75).style).toMatchObject({ fontSize: 38, customSound: { file: HORN } });
    expect(placeDrop(out, currency('Mirror of Kalandra'), 75).style.customSound).toMatchObject({ file: 'Mirror of Kalandra.mp3' });
    // Neither kind of written rule counts as part of a tier, and both come off again.
    expect(parentTiers(out).find((g) => g.key === 's')?.rules).toHaveLength(1);
    expect(withoutGenerated(serializeFilter(out))).toBe(text);

    const again = parseFilter(text);
    removeOverride(again, 'Divine Orb');
    expect(itemSounds(again)).toHaveLength(1);
    removeItemSound(again, { item: 'Divine Orb' });
    expect(serializeFilter(again)).toBe(SIMPLE);
  });

  it('follows the item when its tier changes', () => {
    const doc = parseFilter(SIMPLE);
    setItemSound(doc, horn('Divine Orb'));
    const [s, , b] = blocks(doc);
    s!.lines.find((l) => l.keyword === 'BaseType')!.values.shift();
    s!.lines.find((l) => l.keyword === 'BaseType')!.raw = undefined;
    const names = b!.lines.find((l) => l.keyword === 'BaseType')!;
    names.values.push('Divine Orb');
    names.quoted.push(true);
    names.raw = undefined;
    const out = parseFilter(withItemSounds(serializeFilter(doc)).text);
    expect(placeDrop(out, currency('Divine Orb'), 75).style).toMatchObject({ fontSize: 38, customSound: { file: HORN } });
  });
});
