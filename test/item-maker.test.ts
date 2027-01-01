import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { isPobItemText, pobItemText } from '../src/core/pob/item';
import { gearName, ITEM_KINDS, ItemMaker, kindOf, matchLine, readItemCheck, readItemData, rolledLine, template, untaggedText, type MadeItem, type MakerBase } from '../src/core/pob/item-maker';
import { parseUnique, rollLine, uniqueChoices } from '../src/core/pob/jewel-maker';
import { alloyMods, checkedCard } from '../src/main/item-maker';
import type { ItemCard } from '../src/shared/trade-market-ipc';

// A cut of what item-maker.lua's itemData gives with PoB 0.27.0.
const data = readItemData(JSON.parse(readFileSync(join(__dirname, 'fixtures', 'pob', 'item-data.json'), 'utf8')));
const maker = new ItemMaker(data);
const base = (name: string): MakerBase => data.bases.find((b) => b.name === name)!;
const lines = (text: string) => text.split('\n').map((l) => l.replace(/\{[^}]*\}/g, ''));
const add = (item: MadeItem, id: string, values: number[]) => {
  const mod = maker.mod(id)!;
  expect(maker.cannotAdd(item, mod)).toBeUndefined();
  const state = maker.ownState(mod, maker.familyOf(maker.base(item.base)!, id));
  item.mods.push({ id, values, ...(state ? { state } : {}) });
};
/** The text without the parts only PoB writes, as a game copy or a trade listing has it. */
const stripped = (text: string) => text.replace(/^(Prefix|Suffix|Crafted|LevelReq):.*\n/gm, '').replace(/\{(prefix|suffix|custom|tags:[^}]*)\}/g, '');

describe('lines', () => {
  it('reads tiers of one stat and rolled lines as the same line', () => {
    expect(template('+(60-79) to maximum Life')).toBe(template('+71 to maximum Life'));
    expect(template('Adds (5-7) to (10-14) Fire Damage')).toBe(template('Adds 6 to 11 Fire Damage'));
    expect(template('+(-30-30)% to Fire Resistance')).toBe(template('-12% to Fire Resistance'));
    expect(template('+12% to Fire Resistance')).not.toBe(template('+12% to Cold Resistance'));
  });

  it('finds the rolls of a line, and says when they are out of range', () => {
    expect(matchLine('Adds (5-7) to (10-14) Fire Damage', 'Adds 6 to 11 Fire Damage')).toEqual([6, 11]);
    expect(matchLine('+(60-79) to maximum Life', '+85 to maximum Life')).toBeUndefined();
    expect(matchLine('+(-30-30)% to Fire Resistance', '-12% to Fire Resistance')).toEqual([-12]);
    expect(matchLine('Skills have -(4-2) seconds to Cooldown', 'Skills have -3 seconds to Cooldown')).toEqual([3]);
  });

  it('writes a roll below zero with one sign', () => {
    expect(rollLine('+(-30-30)% to Fire Resistance', [-12])).toBe('-12% to Fire Resistance');
  });
});

describe('bases and modifiers', () => {
  it('puts every base in a kind and keeps the unique-only ones out of the list', () => {
    expect(kindOf(base('Recurve Bow'))?.id).toBe('Bow');
    expect(kindOf(base('Ultimate Life Flask'))?.itemClass).toBe('Life Flasks');
    const sceptres = maker.basesOf(ITEM_KINDS.find((k) => k.id === 'Sceptre')!);
    expect(sceptres).toHaveLength(3);
  });

  it('starts an item with the sockets it drops with, and a name that suits it', () => {
    // PoB's count has room for an Exceptional socket and one from corruption.
    expect(maker.normalSockets(base('Recurve Bow'))).toBe(2);
    expect(maker.normalSockets(base('Two-Stone Ring'))).toBe(0);
    expect(maker.fresh(base('Furtive Wraps').id).sockets).toEqual(['']);
    for (const type of ['Ring', 'Bow', 'Boots', 'Body Armour', 'Nothing known']) expect(gearName(type, 0.4)).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });

  it('lists what a base can roll, with tiers best first and where the odd ones come from', () => {
    const body = maker.families(base('Tideseer Mantle'));
    const life = body.find((f) => f.source === 'normal' && f.lines[0] === '# to maximum Life')!;
    expect(life.type).toBe('Prefix');
    expect(life.tiers[0]!.level).toBeGreaterThan(life.tiers[1]!.level);
    expect(body.some((f) => f.source === 'influence' && f.from === 'Soul rune')).toBe(true);
    expect(body.some((f) => f.from === 'Desecrated, Amanamu')).toBe(true);
    // Quality on a ring is only from the essence.
    expect(maker.families(base('Two-Stone Ring')).find((f) => f.source === 'essence')?.from).toBe('Essence of the Breach');
    expect(maker.families(base('Fine Belt')).find((f) => f.source === 'alloy')?.from).toBe('Sovereign Alloy');
  });

  it('keeps to the rules for what fits', () => {
    const item = maker.fresh(base('Tideseer Mantle').id);
    add(item, 'IncreasedLife11', [180]);
    expect(maker.cannotAdd(item, maker.mod('IncreasedLife10')!)).toMatch(/same kind/);
    expect(maker.cannotAdd(item, maker.mod('IncreasedLife10')!, 0)).toBeUndefined();
    const magic: MadeItem = { ...item, rarity: 'Magic' };
    expect(maker.cannotAdd(magic, maker.mod('LocalIncreasedArmourAndEnergyShield3')!)).toMatch(/room for 1 prefix/);
    expect(maker.limits({ ...item, lines: [{ text: '+1 Prefix Modifier allowed', values: [] }] })).toEqual({ Prefix: 4, Suffix: 3 });
    expect(maker.limits({ ...maker.fresh(base('Ultimate Life Flask').id), rarity: 'Rare' })).toEqual({ Prefix: 1, Suffix: 1 });
  });
});

describe('item text', () => {
  it('writes a rare PoB can read and still change', () => {
    const item = maker.fresh(base('Tideseer Mantle').id, 'Rare', 'Storm Shell');
    add(item, 'IncreasedLife11', [180]);
    add(item, 'FireResist5', [27]);
    item.sockets = ['Body Rune', ''];
    const text = maker.itemText(item);
    expect(text).toContain('Rarity: RARE\nStorm Shell\nTideseer Mantle\nCrafted: true');
    expect(text).toMatch(/^Prefix: \{range:0?\.?\d*\}IncreasedLife11$/m);
    expect(text).toContain('Sockets: S S\nRune: Body Rune\nRune: None');
    expect(text).toContain('{prefix}{tags:resource,life}+180 to maximum Life');
    expect(text).toMatch(/^LevelReq: \d+$/m);
    expect(isPobItemText(text)).toBe(true);
    const parsed = parseItem(pobItemText(text));
    expect(parsed.name).toBe('Storm Shell');
    expect(parsed.mods.map((m) => m.text)).toContain('+180 to maximum Life');
  });

  it('adds up two modifiers with the same stat, and takes them apart again', () => {
    const item = maker.fresh(base('Tideseer Mantle').id, 'Rare', 'Storm Shell');
    add(item, 'IncreasedLife11', [180]);
    add(item, 'LocalIncreasedArmourAndEnergyShieldAndLife5', [37, 41]);
    const text = maker.itemText(item);
    expect(lines(text).filter((l) => /maximum Life/.test(l))).toEqual(['+221 to maximum Life']);
    const back = maker.fromText(text)!;
    expect(back.mods.map((m) => m.id).sort()).toEqual(['IncreasedLife11', 'LocalIncreasedArmourAndEnergyShieldAndLife5']);
    expect(maker.itemText(back).split('\n').filter((l) => /maximum Life/.test(l))).toEqual(text.split('\n').filter((l) => /maximum Life/.test(l)));
  });

  it('names a magic item after its modifiers', () => {
    const item = maker.fresh(base('Two-Stone Ring').id, 'Magic');
    add(item, 'IncreasedLife5', [70]);
    add(item, 'ChaosResist4', [18]);
    const text = maker.itemText(item);
    expect(text.split('\n')[1]).toMatch(/^\w+ Two-Stone Ring of .+/);
    // Three bases share the name, so PoB needs to be told which.
    expect(text).toContain(`Base Type Id: ${item.base}`);
    expect(maker.fromText(text)!.base).toBe(item.base);
  });

  it('puts corruptions and anointments with the enchantments, and catalysts in their own lines', () => {
    const item = maker.fresh(base('Crimson Amulet').id, 'Rare', 'Dusk Beads');
    item.corrupted = true;
    item.enchants.push(...maker.corruptionLines(maker.corruptions(base('Crimson Amulet'))[0]!), { text: `Allocates ${data.anoints[0]!.name}`, values: [] });
    item.catalyst = 'Flesh';
    item.quality = 20;
    const text = maker.itemText(item);
    expect(text).toContain('Catalyst: Flesh\nCatalystQuality: 20');
    expect(text).not.toMatch(/^Quality:/m);
    expect(text).toContain(`{enchant}Allocates ${data.anoints[0]!.name}`);
    expect(text.endsWith('Corrupted')).toBe(true);
    const back = maker.fromText(text)!;
    expect(back).toMatchObject({ corrupted: true, catalyst: 'Flesh', quality: 20 });
    expect(maker.itemText(back)).toBe(text);
  });
});

describe('reading an item back', () => {
  it('finds the modifiers of an item without PoB\u2019s list of them', () => {
    const item = maker.fresh(base('Recurve Bow').id, 'Rare', 'Gale Song');
    add(item, 'LocalIncreasedPhysicalDamagePercent5', [120]);
    add(item, 'GlobalProjectileSkillGemLevelWeapon4', []);
    const back = maker.fromText(stripped(maker.itemText(item)))!;
    expect(back.mods).toEqual([
      { id: 'LocalIncreasedPhysicalDamagePercent5', values: [120] },
      { id: 'GlobalProjectileSkillGemLevelWeapon4', values: maker.mod('GlobalProjectileSkillGemLevelWeapon4')!.lines.flatMap(() => []) },
    ]);
    expect(back.lines).toEqual([]);
  });

  it('keeps a line it can\u2019t place as the item\u2019s own, and what else is on it', () => {
    const text = ['Rarity: RARE', 'Gale Song', 'Recurve Bow', 'Unique ID: abc', 'Item Level: 81', 'Quality: 25', 'Sockets: S S', 'Rune: Iron Rune', 'Rune: None', 'LevelReq: 70', 'Implicits: 1', '{enchant}{rune}16% increased Physical Damage', '{fractured}+(60-79) to maximum Life', '{range:0}Sings (1-9) songs', 'Mirrored'].join('\n');
    const item = maker.fromText(text)!;
    expect(item).toMatchObject({ rarity: 'Rare', itemLevel: 81, quality: 25, sockets: ['Iron Rune', ''], mirrored: true, levelReq: 70 });
    // Bows don't roll life, but the line still reads as itself.
    expect([...item.mods.map((m) => m.id), ...item.lines.map(rolledLine)].join()).toMatch(/Life/);
    expect(item.lines.map(rolledLine)).toContain('Sings 1 songs');
    expect(maker.itemText(item)).toContain('Mirrored');
  });

  it('moves an item to another base with the modifiers that roll there', () => {
    const item = maker.fresh(base('Tideseer Mantle').id, 'Rare', 'Storm Shell');
    add(item, 'IncreasedLife5', [70]);
    add(item, 'LocalIncreasedArmourAndEnergyShieldAndLife5', [37, 41]);
    const ring = maker.rebase(item, base('Two-Stone Ring').id);
    expect(ring.mods.map((m) => m.id)).toEqual(['IncreasedLife5']);
    expect(ring.sockets).toEqual([]);
    expect(ring.quality).toBe(0);
  });
});

describe('uniques', () => {
  it('uses the base and lines a unique has now', () => {
    const boots = maker.makeUnique('Beetlebite|Threaded Shoes')!;
    expect(maker.base(boots.base)!.name).toBe('Threaded Shoes');
    expect(boots.implicits.map((l) => l.text)).toEqual(['Grants Skill: Level (1-20) Beetle Swarm']);
    expect(rolledLine(boots.implicits[0]!)).toBe('Grants Skill: Level 20 Beetle Swarm');
    expect(boots.lines.map((l) => l.text)).toContain('(15-20)% increased Movement Speed');
    expect(boots.lines.map((l) => l.text)).not.toContain('100% increased Thorns damage');
    expect(maker.makeUnique('Hand of Wisdom and Action|Spiral Wraps')!.lines.map((l) => l.text)).toContain('1% increased Attack Speed per 20 Dexterity');
  });

  it('offers a unique\u2019s choices and keeps the rolls that stay', () => {
    const key = maker.uniques().find((u) => u.name === "Atziri's Splendour")!.key;
    let robe = maker.makeUnique(key)!;
    expect(robe.sockets).toHaveLength(6);
    const res = robe.lines.find((l) => /all Elemental Resistances/.test(l.text))!;
    res.values = [19];
    const kind = maker.choicesOf(robe).find((c) => c.options.some((o) => o.label === 'Gloves'))!;
    robe = maker.choose(robe, kind, kind.options.find((o) => o.label === 'Gloves')!.value);
    expect(robe.lines.map((l) => l.text)).toContain('This item gains bonuses from Socketed Soul Cores as though it was also Gloves');
    expect(rolledLine(robe.lines.find((l) => /all Elemental Resistances/.test(l.text))!)).toBe('+19% to all Elemental Resistances');
  });

  it('leaves the patch a stat is from out of the choices', () => {
    const u = parseUnique(
      ['Made-up Mantle', 'Tideseer Mantle', 'Has Alt Variant: true', 'Selected Variant: 4', 'Selected Alt Variant: 1', 'Variant: Spirit', 'Variant: Life', 'Variant: Pre 0.4.0', 'Variant: Current',
        '{variant:3}(200-300)% increased Energy Shield', '{variant:4}(300-400)% increased Energy Shield', '{variant:1}+10 to Spirit', '{variant:2}+20 to maximum Life'].join('\n'),
    );
    const choices = uniqueChoices(u).filter((c) => c.options.length > 1);
    expect(choices.map((c) => c.options.map((o) => o.label))).toEqual([['Spirit', 'Life']]);
  });

  it('reads every unique it makes back the same, choices too', () => {
    for (const u of maker.uniques()) {
      let item = maker.makeUnique(u.key)!;
      for (const c of maker.choicesOf(item)) item = maker.choose(item, c, c.options[c.options.length - 1]!.value);
      const text = maker.itemText(item);
      const back = maker.fromText(text)!;
      expect(back.unique?.key).toBe(u.key);
      expect(maker.itemText(back)).toBe(text);
    }
  });

  it('keeps an old roll of a unique as it is', () => {
    const text = ['Rarity: UNIQUE', 'Splinterheart', 'Recurve Bow', 'Implicits: 0', '70% increased Physical Damage', '+60 to Accuracy Rating'].join('\n');
    const item = maker.fromText(text)!;
    expect(item.lines.map((l) => [rolledLine(l), !!l.own])).toEqual([
      ['70% increased Physical Damage', true],
      ['+60 to Accuracy Rating', false],
    ]);
  });
});

describe('runes', () => {
  it('offers the runes that go in a base and says what they give there', () => {
    const bow = maker.fresh(base('Recurve Bow').id);
    expect(maker.runesFor(bow).map((r) => r.name)).toContain('Iron Rune');
    expect(maker.runeLines(base('Recurve Bow'), 'Iron Rune')).toEqual(['16% increased Physical Damage']);
    expect(maker.runeLines(base('Tideseer Mantle'), 'Iron Rune')).toEqual(['16% increased Armour, Evasion and Energy Shield']);
    expect(maker.runesFor(bow, ['Iron Rune']).map((r) => r.name)).toEqual(['Iron Rune']);
  });
});

describe('what PoB says about an item', () => {
  it('reads the check, leaving out what isn\u2019t there', () => {
    const check = readItemCheck({
      text: 'Rarity: RARE', base: 'Recurve Bow', baseId: 'x', rarity: 'RARE', req: { level: 16, dex: 31 }, sockets: 2, prefixes: 3, suffixes: 3,
      weapon: { damage: [{ type: 'Physical', min: 30, max: 60 }], dps: 50 }, runes: [], lines: [{ text: 'a', place: 'rune', ok: true, bonded: true }, { text: 'b', place: 'nowhere' }],
    });
    expect(check.weapon).toEqual({ damage: [{ type: 'Physical', min: 30, max: 60 }], dps: 50 });
    expect(check.lines).toEqual([{ text: 'a', place: 'rune', ok: true, bonded: true }]);
    expect(check.armour).toBeUndefined();
    expect(readItemCheck(undefined).lines).toEqual([]);
  });

  const ring = readItemCheck({
    text: ['Rarity: RARE', 'Storm Loop', 'Two-Stone Ring', 'Catalyst: Adaptive', 'CatalystQuality: 20', 'Implicits: 0', '{tags:attribute}{suffix}{desecrated}+20 to Strength', '{tags:life}{prefix}+90 to maximum Life'].join('\n'),
    base: 'Two-Stone Ring', baseId: 'x', rarity: 'RARE', req: { level: 16 }, sockets: 0, prefixes: 3, suffixes: 3, catalyst: { label: 'Attribute', quality: 20 }, runes: [],
    lines: [{ text: '+20 to Strength', raised: '+24 to Strength', place: 'explicit', ok: true }, { text: '+90 to maximum Life', place: 'explicit', ok: true }],
  });

  it('writes an item the way a build without kinds of modifier has them', () => {
    expect(untaggedText(ring).split('\n')).toEqual(['Rarity: RARE', 'Storm Loop', 'Two-Stone Ring', 'Implicits: 0', '{suffix}{desecrated}+24 to Strength', '{prefix}+90 to maximum Life']);
  });

  it('adds what PoB worked out to the card', () => {
    const card: ItemCard = {
      name: 'Storm Loop', base: 'Two-Stone Ring', rarity: 'Rare', properties: [], flags: [], requirements: 'Level 3',
      mods: [{ text: '+20 to Strength', source: 'explicit' }, { text: '+90 to maximum Life', source: 'explicit' }],
    };
    const shown = checkedCard(card, ring, 'Rings');
    expect(shown).toMatchObject({ itemClass: 'Rings', requirements: 'Level 16', properties: ['Quality (Attribute Modifiers): +20%'] });
    expect(shown.mods.map((m) => m.text)).toEqual(['+24 to Strength', '+90 to maximum Life']);
    const bow = { ...ring, catalyst: undefined, lines: [], weapon: { damage: [{ type: 'Physical', min: 30, max: 60 }], crit: 5, speed: 1.1, dps: 49.5 } };
    expect(checkedCard(card, bow).properties).toEqual(['Physical Damage: 30-60', 'Critical Hit Chance: 5%', 'Attacks per Second: 1.1', 'Damage per second: 50']);
  });

  it('knows which alloy puts a modifier on what', () => {
    const alloys = alloyMods(['Fine Belt', 'Recurve Bow', 'No such base']);
    expect(alloys.length).toBeGreaterThan(0);
    expect(alloys.every((a) => / Alloy$/.test(a.name) && a.bases.length)).toBe(true);
  });
});

describe('the simple item editor', () => {
  it('shows the best of each rune, by what they do, and leaves out the ones limited to one', () => {
    const gloves = maker.fresh(base('Furtive Wraps').id, 'Rare');
    const names = maker.bestRunes(gloves, data.runes).map((r) => r.name);
    expect(names).toEqual(['Body Rune', 'Desert Rune', 'Soul Core of Tacati', 'Greater Iron Rune']);
  });

  it('makes a plain item a rare with a name, and a flask magic', () => {
    expect(maker.asRare(maker.fresh(base('Furtive Wraps').id, 'Normal'))).toMatchObject({ rarity: 'Rare', name: expect.stringMatching(/\w+ \w+/) });
    expect(maker.asRare(maker.fresh(base('Ultimate Life Flask').id, 'Normal')).rarity).toBe('Magic');
  });
});
