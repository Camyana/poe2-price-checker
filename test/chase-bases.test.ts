import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addChase,
  applyStrictness,
  availableLooks,
  baseGroups,
  blocks,
  chaseRules,
  CHASE_STYLE,
  currentChaseLook,
  findBase,
  GEAR_BASES,
  lookStyle,
  parseFilter,
  readChase,
  readChaseRule,
  readStyle,
  removeChase,
  searchBases,
  serializeFilter,
  setChaseLook,
  updateChase,
} from '../src/core/filter';

const text = readFileSync(join(__dirname, 'fixtures/filters/build-strictness.filter'), 'utf8');

describe('gear bases', () => {
  it('knows 1.0 bases with their class and level', () => {
    expect(findBase('Warmonger Bow')).toEqual({ name: 'Warmonger Bow', itemClass: 'Bows', level: 77, defence: undefined });
    expect(findBase('warmonger bow')?.name).toBe('Warmonger Bow');
    expect(GEAR_BASES.length).toBeGreaterThan(1000);
    // Not in the game yet: no filter or trade class names them.
    expect(GEAR_BASES.some((b) => ['Claws', 'Flails', 'One Hand Axes', 'Two Hand Axes'].includes(b.itemClass))).toBe(false);
  });

  it('searches by name, plain bases before Runeforged copies', () => {
    expect(searchBases('warmonger')[0]?.name).toBe('Warmonger Bow');
    const shortbows = searchBases('shortbow').map((b) => b.name);
    expect(shortbows.indexOf('Shortbow')).toBeLessThan(shortbows.indexOf('Runeforged Shortbow'));
    expect(searchBases('  ')).toEqual([]);
  });

  it('groups bases for browsing, highest level first', () => {
    const groups = baseGroups();
    expect(groups[0]!.section).toBe('Weapons');
    const bows = groups.find((g) => g.key === 'Bows')!;
    expect(bows.bases.map((b) => b.name)).toContain('Warmonger Bow');
    expect(bows.bases[0]!.level).toBeGreaterThanOrEqual(bows.bases[bows.bases.length - 1]!.level);
    const evBody = groups.find((g) => g.key === 'Body Armours|ev')!;
    expect(evBody.label).toBe('Body Armours · Evasion');
    expect(evBody.bases.every((b) => b.defence === 'ev')).toBe(true);
  });
});

describe('chase rules', () => {
  it('adds a chase base above every other rule, and takes it out again byte for byte', () => {
    const doc = parseFilter(text);
    const firstBefore = blocks(doc)[0]!;
    addChase(doc, { name: 'Warmonger Bow', rarity: ['Normal', 'Magic', 'Rare'] });
    const out = serializeFilter(doc);
    expect(out).toContain('Show # $type->chase $tier->warmongerbow Warmonger Bow\n\tBaseType == "Warmonger Bow"\n\tRarity Normal Magic Rare\n');
    expect(out).toContain('PlayEffect Green');
    expect(out).toContain('MinimapIcon 0 Green Star');

    const again = parseFilter(out);
    expect(blocks(again)[0]!.type).toBe('chase');
    expect(blocks(again)[1]!.headerComment).toBe(firstBefore.headerComment);
    expect(readChase(again)).toEqual([{ name: 'Warmonger Bow', rarity: ['Normal', 'Magic', 'Rare'], itemLevel: undefined }]);
    // Ids follow file order without a re-read.
    expect(blocks(doc).map((b) => b.id)).toEqual(blocks(again).map((b) => b.id));

    removeChase(again, 'Warmonger Bow');
    expect(serializeFilter(again)).toBe(text);
  });

  it('keeps several in the order picked, edits rarity and item level, and shares one look', () => {
    const doc = parseFilter(text);
    addChase(doc, { name: 'Warmonger Bow', rarity: ['Normal', 'Magic', 'Rare'] });
    addChase(doc, { name: 'Gemini Bow', rarity: ['Rare'], itemLevel: 82 });
    expect(readChase(doc).map((c) => c.name)).toEqual(['Warmonger Bow', 'Gemini Bow']);
    expect(readChase(doc)[1]).toEqual({ name: 'Gemini Bow', rarity: ['Rare'], itemLevel: 82 });

    updateChase(doc, 'Warmonger Bow', { rarity: ['Normal'], itemLevel: 79 });
    const out = serializeFilter(doc);
    expect(out).toContain('BaseType == "Warmonger Bow"\n\tRarity Normal\n\tItemLevel >= 79\n');
    // Adding one that is already there just updates it.
    addChase(doc, { name: 'warmonger bow', rarity: ['Rare'] });
    expect(chaseRules(doc)).toHaveLength(2);
    expect(readChase(doc)[0]).toEqual({ name: 'Warmonger Bow', rarity: ['Rare'], itemLevel: 79 });

    expect(currentChaseLook(doc)).toBe('chase');
    const looks = availableLooks(doc);
    expect(looks[0]).toBe('chase');
    const other = looks.find((l) => l !== 'chase')!;
    expect(other).toBeDefined();
    setChaseLook(doc, other);
    expect(currentChaseLook(doc)).toBe(other);
    for (const b of chaseRules(doc)) expect(readStyle(b)).toEqual(readStyle(chaseRules(doc)[0]!));
    // A new one takes the look the others have.
    addChase(doc, { name: 'Obliterator Bow', rarity: ['Rare'] }, 'chase');
    expect(readStyle(chaseRules(doc)[2]!)).toEqual(lookStyle(doc, other));

    for (const c of readChase(doc)) removeChase(doc, c.name);
    expect(serializeFilter(doc)).toBe(text);
  });

  it('reads Rarity <= Rare and stays shown at every strictness', () => {
    const doc = parseFilter(`Show # $type->chase $tier->x Heavy Bow\n\tBaseType == "Heavy Bow"\n\tRarity <= Rare\n`);
    expect(readChaseRule(blocks(doc)[0]!).rarity).toEqual(['Normal', 'Magic', 'Rare']);

    const full = parseFilter(text);
    addChase(full, { name: 'Warmonger Bow', rarity: ['Normal', 'Magic', 'Rare'] });
    applyStrictness(full, 6);
    const rule = chaseRules(full)[0]!;
    expect(rule.enabled).toBe(true);
    expect(rule.visibility).toBe('Show');
    expect(readStyle(rule)).toEqual(readStyle(blocks(parseFilter(serializeFilter(full))).find((b) => b.type === 'chase')!));
    expect(readStyle(rule).effect).toEqual(CHASE_STYLE.effect);
  });
});
