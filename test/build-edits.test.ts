import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBuild } from '../src/core/pob/build';
import { applyEdits, EDIT_SLOTS, hasEdits, mergeItems, readEdits } from '../src/core/pob/build-edits';
import { parseXml } from '../src/core/pob/xml';

const RANGER = readFileSync(join(__dirname, 'fixtures/pob/ranger.xml'), 'utf8');
const worn = (xml: string) => new Map(parseBuild(xml).slots.map((s) => [s.slot, s.item]));
const RING = 'Rarity: RARE\nStorm & <Coil>\nSapphire Ring\n+30% to Lightning Resistance';

describe('item changes', () => {
  it('merges: text wears, "" empties, null puts the own item back', () => {
    const one = mergeItems(undefined, { 'Ring 1': ` ${RING} `, Belt: '' });
    expect(one).toEqual({ 'Ring 1': RING, Belt: '' });
    expect(mergeItems(one, { 'Ring 1': null, Boots: '' })).toEqual({ Belt: '', Boots: '' });
    expect(mergeItems(one, { 'Ring 1': null, Belt: null })).toBeUndefined();
    expect(mergeItems(undefined, { 'Jewel 12345': RING, Nonsense: RING })).toBeUndefined();
  });

  it('wears and empties slots in the item set in use, the rest as it was', () => {
    const before = worn(RANGER);
    const xml = applyEdits(RANGER, { items: { 'Ring 1': RING, Belt: '', Amulet: RING.replace('Sapphire Ring', 'Azure Amulet') } });
    const after = worn(xml);
    expect(after.get('Ring 1')).toMatchObject({ name: 'Storm & <Coil>', base: 'Sapphire Ring' });
    expect(after.has('Belt')).toBe(false);
    expect(after.get('Amulet')?.base).toBe('Azure Amulet');
    for (const slot of ['Ring 2', 'Helmet', 'Boots', 'Weapon 1']) expect(after.get(slot)?.name).toBe(before.get(slot)?.name);
    // The changed file is still sound XML, and the original is untouched.
    expect(() => parseXml(xml)).not.toThrow();
    expect(worn(RANGER).get('Belt')).toBeDefined();
  });

  it("keeps an item's id whatever else is worn", () => {
    const idIn = (items: Record<string, string>) => /<Slot name="Ring 2" itemId="(\d+)"/.exec(applyEdits(RANGER, { items }))![1];
    expect(idIn({ 'Ring 2': RING })).toBe(idIn({ 'Ring 1': RING, Helmet: '', 'Ring 2': RING }));
    expect(Number(idIn({ 'Ring 2': RING }))).toBe(10 + 1 + EDIT_SLOTS.indexOf('Ring 2'));
  });

  it('switches a charm put in an empty slot on, as Path of Building needs', () => {
    expect(applyEdits(RANGER, { items: { 'Charm 1': 'Rarity: NORMAL\nThawing Charm' } })).toMatch(/<Slot name="Charm 1" itemId="\d+" active="true"\/>/);
  });

  it('reads files that list slots without an item set', () => {
    const old = '<PathOfBuilding2><Build level="1" className="Ranger" mainSocketGroup="1"/><Items><Item id="3">\nRarity: NORMAL\nIron Ring\n</Item><Slot name="Ring 1" itemId="3"/></Items></PathOfBuilding2>';
    const xml = applyEdits(old, { items: { 'Ring 1': '', 'Ring 2': RING } });
    expect(xml).toContain('<Slot name="Ring 1" itemId="0"/>');
    expect(xml).toMatch(/<Slot name="Ring 2" itemId="15"\/><\/Items>/);
  });
});

describe('gem changes', () => {
  const skills = '<Skills activeSkillSet="1"><SkillSet id="1"><Skill enabled="true"><Gem nameSpec="Gas Arrow"/></Skill></SkillSet></Skills>';

  it("puts Path of Building's <Skills> section and main skill in the build", () => {
    const xml = applyEdits(RANGER, { gems: { skills, main: 1 } });
    expect(xml).toContain('nameSpec="Gas Arrow"');
    expect(xml).not.toContain('nameSpec="Lightning Arrow"');
    expect(xml).toMatch(/<Build [^>]*mainSocketGroup="1"/);
    expect(xml.match(/<Skills/g)).toHaveLength(1);
    expect(worn(xml).size).toBe(worn(RANGER).size);
  });

  it('works for a build without gems or a main skill in its file', () => {
    const bare = '<PathOfBuilding2><Build level="1" className="Ranger"/><Skills/><Items/></PathOfBuilding2>';
    expect(applyEdits(bare, { gems: { skills, main: 2 } })).toBe(`<PathOfBuilding2><Build level="1" className="Ranger" mainSocketGroup="2"/>${skills}<Items/></PathOfBuilding2>`);
  });
});

describe('kept changes', () => {
  it('reads back only what makes sense', () => {
    expect(readEdits(undefined)).toEqual({});
    expect(readEdits({ gems: { skills: '<b>', main: 1 }, items: { 'Ring 1': 5, Other: 'x' } })).toEqual({});
    expect(readEdits({ gems: { skills: '<Skills/>', main: 'x' }, items: { Belt: '' } })).toEqual({ gems: { skills: '<Skills/>', main: 1 }, items: { Belt: '' } });
  });

  it('no changes leaves the build as it is', () => {
    expect(applyEdits(RANGER, {})).toBe(RANGER);
    expect(applyEdits(RANGER, undefined)).toBe(RANGER);
    expect(hasEdits({ items: {} })).toBe(false);
    expect(hasEdits({ items: { Belt: '' } })).toBe(true);
  });
});
