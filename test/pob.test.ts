import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { buildSummary, parseBuild, PobBuildError, slotLabel } from '../src/core/pob/build';
import { buildEffect, diffItems, guessSlot, handsHold, slotsFor } from '../src/core/pob/compare';
import { applyRange, baseClass, isPobItemText, pobItemHeader, pobItemText } from '../src/core/pob/item';
import { children, parseXml, XmlError } from '../src/core/pob/xml';
import { BuildSourceError, decodeBuildCode, loadPastedBuild, ninjaCharacter, ninjaAnswer, ninjaIcons } from '../src/main/pob-sources';

const xml = readFileSync(join(__dirname, 'fixtures/pob/ranger.xml'), 'utf8');
const build = parseBuild(xml);
const slot = (name: string) => build.slots.find((s) => s.slot === name)!;
const code = (text: string) => deflateSync(Buffer.from(text, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

describe('PoB XML', () => {
  it('reads elements, attributes, text, entities, CDATA and comments', () => {
    const root = parseXml('<?xml version="1.0"?><!-- note --><A x="1 &amp; 2"><B/><B y=\'q\'>t &lt;3 &#65;&#x42;</B><![CDATA[<raw>]]></A>');
    expect(root.name).toBe('A');
    expect(root.attrs.x).toBe('1 & 2');
    expect(children(root, 'B').map((b) => b.text)).toEqual(['', 't <3 AB']);
    expect(root.text).toContain('<raw>');
  });

  it('refuses what is not XML', () => {
    expect(() => parseXml('<A><B></A>')).toThrow(XmlError);
    expect(() => parseXml('just text')).toThrow(XmlError);
  });
});

describe('PoB items', () => {
  it('rolls ranges the way PoB does', () => {
    expect(applyRange('+(60-69) to maximum Life', 0.5)).toBe('+65 to maximum Life');
    expect(applyRange('Adds (10-15) to (20-25) Physical Damage', 1)).toBe('Adds 15 to 25 Physical Damage');
    expect(applyRange('(0.5-1.5)% of Damage Leeched', 0.5)).toBe('1% of Damage Leeched');
    expect(applyRange('(1.25-1.75)% of Damage', 0)).toBe('1.25% of Damage');
  });

  it('knows item classes by base, inside magic names too', () => {
    expect(baseClass('Lazuli Ring')).toBe('Rings');
    expect(baseClass('Fire Quiver of the Bear')).toBe('Quivers');
    expect(baseClass('Ultimate Life Flask of the Surgeon')).toBe('Life Flasks');
    expect(baseClass('Nothing Like It')).toBeUndefined();
  });

  it('reads the header and tells PoB text from game text', () => {
    expect(pobItemHeader(slot('Ring 1').item.raw)).toEqual({ rarity: 'Rare', name: 'Gloom Loop', base: 'Lazuli Ring' });
    expect(pobItemHeader(slot('Weapon 2').item.raw)).toEqual({ rarity: 'Magic', base: 'Fire Quiver of the Bear' });
    expect(isPobItemText(slot('Ring 1').item.raw)).toBe(true);
    expect(isPobItemText('Item Class: Rings\nRarity: Rare\nGloom Loop\nLazuli Ring\n--------\nItem Level: 82')).toBe(false);
  });

  it('writes an item out as the game copies it, mod sources and all', () => {
    const helmet = parseItem(pobItemText(slot('Helmet').item.raw));
    expect(helmet).toMatchObject({ itemClass: 'Helmets', rarity: 'Rare', name: 'Ghoul Veil', baseType: 'Shabby Hood', itemLevel: 81, sockets: 1 });
    expect(helmet.equipment?.evasion).toBe(210);
    expect(helmet.mods.map((m) => [m.text, m.source])).toEqual([
      ['12% increased Evasion Rating', 'rune'],
      ['+70 to maximum Life', 'explicit'],
      ['+18% to Lightning Resistance', 'crafted'],
      ['+12% to Chaos Resistance', 'desecrated'],
    ]);
    const bow = parseItem(pobItemText(slot('Weapon 1').item.raw));
    expect(bow.mods.map((m) => [m.text, m.source])).toEqual([
      ['Bow Attacks fire an additional Arrow', 'implicit'],
      ['Adds 15 to 25 Physical Damage', 'explicit'],
      ['110% increased Physical Damage', 'explicit'],
      ['+3 to Level of all Projectile Skills', 'explicit'],
    ]);
    const belt = parseItem(pobItemText(slot('Belt').item.raw));
    expect(belt.corrupted).toBe(true);
    expect(belt.mods.map((m) => m.source)).toEqual(['implicit']);
  });

  it("keeps only a unique's chosen variant", () => {
    const swap = slot('Weapon 1 Swap').item;
    const text = pobItemText(swap.raw, { variant: swap.variant });
    expect(text).toContain('Projectiles Pierce all Targets');
    expect(text).not.toContain('Pierce 2 additional');
    expect(text).toContain('15% increased Physical Damage');
  });
});

describe('PoB builds', () => {
  it('reads the class, level, main skill, totals and slots', () => {
    expect(build).toMatchObject({ className: 'Ranger', ascendancy: 'Deadeye', level: 90, mainSkill: 'Lightning Arrow', weaponSet: 1 });
    expect(build.stats.Life).toBe(2400);
    expect(buildSummary(build)).toBe('Deadeye (Ranger), level 90, Lightning Arrow');
    // Weapons first, then gear, the swap, flasks and jewels; empty slots and Arm slots left out.
    expect(build.slots.map((s) => [s.slot, s.group])).toEqual([
      ['Weapon 1', 'weapon'],
      ['Weapon 2', 'weapon'],
      ['Helmet', 'gear'],
      ['Boots', 'gear'],
      ['Belt', 'gear'],
      ['Ring 1', 'gear'],
      ['Ring 2', 'gear'],
      ['Weapon 1 Swap', 'swap'],
      ['Flask 1', 'flask'],
      ['Jewel 26196', 'jewel'],
    ]);
    expect(slotLabel('Weapon 1')).toBe('Main hand');
    expect(slotLabel('Jewel 26196', build)).toBe('Jewel 1');
  });

  it('swaps weapon groups when the second set is in use', () => {
    const second = parseBuild(xml.replace('useSecondWeaponSet="false"', 'useSecondWeaponSet="true"'));
    expect(second.weaponSet).toBe(2);
    expect(second.slots.find((s) => s.slot === 'Weapon 1 Swap')?.group).toBe('weapon');
    expect(second.slots.find((s) => s.slot === 'Weapon 1')?.group).toBe('swap');
  });

  it('refuses a PoE1 build and anything else', () => {
    expect(() => parseBuild('<PathOfBuilding><Build/></PathOfBuilding>')).toThrow(/Path of Exile 1/);
    expect(() => parseBuild('<Other/>')).toThrow(PobBuildError);
    expect(() => parseBuild('not xml')).toThrow(PobBuildError);
  });
});

describe('comparing with a build', () => {
  const ringText = [
    'Item Class: Rings',
    'Rarity: Rare',
    'Storm Knot',
    'Lazuli Ring',
    '--------',
    'Requires: Level 50',
    '--------',
    'Item Level: 80',
    '--------',
    '+25% to Cold Resistance (implicit)',
    '--------',
    '+90 to maximum Life',
    '+12% to Fire Resistance',
    '+35 to Dexterity',
    '+20% to Lightning Resistance',
  ].join('\n');
  const ring = parseItem(ringText);

  it('lists the slots an item fits, the likeliest first', () => {
    expect(slotsFor('Rings', build)).toEqual(['Ring 1', 'Ring 2']);
    expect(slotsFor('Bows', build)).toEqual(['Weapon 1', 'Weapon 1 Swap']);
    expect(slotsFor('Quivers', build)).toEqual(['Weapon 2', 'Weapon 2 Swap']);
    expect(slotsFor('Helmets', build)).toEqual(['Helmet']);
    expect(slotsFor('Jewels', build)).toEqual(['Jewel 26196']);
    expect(guessSlot(ring, build)).toBe('Ring 1');
    expect(guessSlot({ itemClass: 'Jewels', baseType: 'Emerald' }, build)).toBe('Jewel 26196');
  });

  it('knows what both hands can hold, and the passive it takes', () => {
    expect(handsHold('Bows', 'Quivers')).toBe(true);
    expect(handsHold('Bows', 'Bucklers')).toBe(false);
    expect(handsHold('Bows', 'Wands')).toBe('Arcane Archery');
    expect(handsHold(undefined, 'Quivers')).toBe(false);
    expect(handsHold(undefined, 'Foci')).toBe(true);
    expect(handsHold('Two Hand Maces', 'Tower Shields')).toBe("Giant's Blood");
    expect(handsHold('Two Hand Maces', 'Quivers')).toBe(false);
    expect(handsHold('Quarterstaves', 'Bucklers')).toBe(false);
    expect(handsHold('Staves', 'Foci')).toBe('Instruments of Power');
    expect(handsHold('Talismans', 'Sceptres')).toBe('Lord of the Wilds');
    expect(handsHold('One Hand Maces', 'One Hand Swords')).toBe(true);
    expect(handsHold('One Hand Maces', 'Two Hand Swords')).toBe("Giant's Blood");
    expect(handsHold('One Hand Maces', 'Spears')).toBe(false);
    expect(handsHold('Wands', 'Wands')).toBe(false);
    expect(handsHold('Sceptres', 'Targes')).toBe(true);
  });

  it('adds up what changes, and what that does to the build', () => {
    const before = parseItem(pobItemText(slot('Ring 1').item.raw));
    const diff = diffItems(before, ring);
    const total = (key: string) => diff.totals.find((t) => t.key === key);
    expect(total('life')).toMatchObject({ before: 60, after: 90 });
    expect(total('fire_resistance')).toMatchObject({ before: 30, after: 12 });
    expect(total('lightning_resistance')).toMatchObject({ before: 0, after: 20 });
    expect(total('dexterity')).toMatchObject({ before: 20, after: 35 });
    // Cold is the same on both: no line for it.
    expect(total('cold_resistance')).toMatchObject({ before: 25, after: 25 });

    const effect = buildEffect(build, diff);
    const change = (key: string) => effect.find((e) => e.key === key);
    // 30 more life at 50% increased.
    expect(change('life')).toMatchObject({ before: 2400, after: 2445 });
    // Fire was 10 over the cap: losing 18 leaves it 8 under.
    expect(change('fire_res')).toMatchObject({ before: 75, after: 67, warning: '8% under the cap' });
    // Lightning was 5 under: 20 more caps it.
    expect(change('lightning_res')).toMatchObject({ before: 70, after: 75 });
    expect(change('lightning_res')?.warning).toBeUndefined();
    expect(change('dexterity')).toMatchObject({ before: 210, after: 225 });
  });

  it('warns when an attribute falls short of what the gear needs', () => {
    const before = parseItem(pobItemText(slot('Ring 1').item.raw));
    const plain = parseItem(['Item Class: Rings', 'Rarity: Normal', 'Lazuli Ring', '--------', 'Item Level: 80'].join('\n'));
    const effect = buildEffect({ ...build, stats: { ...build.stats, Dex: 190 } }, diffItems(before, plain));
    expect(effect.find((e) => e.key === 'dexterity')).toMatchObject({ after: 170, warning: '10 short of what your gear and gems need (180)' });
  });

  it("doesn't count weapon damage a PoB weapon has no lines for", () => {
    const before = parseItem(pobItemText(slot('Weapon 1').item.raw));
    const listed = parseItem(
      ['Item Class: Bows', 'Rarity: Rare', 'Doom Song', 'Dualstring Bow', '--------', 'Physical Damage: 50-100 (augmented)', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.20', '--------', 'Item Level: 80', '--------', '+60 to maximum Life'].join('\n'),
    );
    const diff = diffItems(before, listed);
    expect(diff.properties.map((p) => p.key)).not.toContain('property:dps');
    expect(diff.properties.map((p) => p.key)).not.toContain('property:attacksPerSecond');
    // Into an empty slot it does.
    const empty = diffItems(undefined, listed);
    expect(empty.properties.find((p) => p.key === 'property:dps')).toMatchObject({ before: 0, after: 90 });
  });

  it("doesn't count defences a PoB armour piece has no lines for", () => {
    const pobUnique = parseItem(pobItemText(['Rarity: UNIQUE', 'Some Dome', 'Shabby Hood', 'Item Level: 80', 'Implicits: 0', '+50 to maximum Life'].join('\n')));
    const listed = parseItem(['Item Class: Helmets', 'Rarity: Rare', 'Doom Cowl', 'Shabby Hood', '--------', 'Evasion Rating: 300 (augmented)', '--------', 'Item Level: 80', '--------', '+60 to maximum Life'].join('\n'));
    const diff = diffItems(pobUnique, listed);
    expect(diff.properties.map((p) => p.key)).not.toContain('property:evasion');
    expect(diff.totals.find((t) => t.key === 'life')).toMatchObject({ before: 50, after: 60 });
    expect(diffItems(parseItem(pobItemText(slot('Helmet').item.raw)), listed).properties.find((p) => p.key === 'property:evasion')).toMatchObject({ before: 210, after: 300 });
  });
});

describe('build sources', () => {
  it('decodes a PoB code', () => {
    expect(decodeBuildCode(code(xml))).toBe(xml);
    expect(() => decodeBuildCode('not a code')).toThrow(BuildSourceError);
    expect(() => decodeBuildCode(code('<Other/>' + 'x'.repeat(30)))).toThrow(BuildSourceError);
  });

  it('reads poe.ninja character addresses', () => {
    expect(ninjaCharacter(new URL('https://poe.ninja/poe2/builds/vaal/character/Some-1234/SomeRanger'))).toEqual({ league: 'vaal', account: 'Some-1234', name: 'SomeRanger' });
    expect(ninjaCharacter(new URL('https://poe.ninja/poe2/profile/Some-1234/Standard/character/SomeRanger'))).toEqual({ league: 'Standard', account: 'Some-1234', name: 'SomeRanger' });
    expect(ninjaCharacter(new URL('https://poe.ninja/poe2/builds/vaal'))).toBeUndefined();
  });

  it('collects item art from a poe.ninja model', () => {
    const icons = ninjaIcons({
      items: [{ itemData: { id: '3333cccc', icon: 'https://web.poecdn.com/ring.png', name: 'Gloom Loop', typeLine: 'Lazuli Ring', baseType: 'Lazuli Ring' } }],
      flasks: [{ itemData: { icon: 'http://not-https/flask.png', typeLine: 'Ultimate Life Flask' } }],
    });
    expect(icons.get('3333cccc')).toBe('https://web.poecdn.com/ring.png');
    expect(icons.get('Gloom Loop|Lazuli Ring')).toBe('https://web.poecdn.com/ring.png');
    expect([...icons.values()].some((v) => v.includes('not-https'))).toBe(false);
  });

  it("collects skill gem art from a poe.ninja model's skills, supports included", () => {
    const icons = ninjaIcons({
      skills: [
        {
          allGems: [
            { name: 'Gas Arrow', itemData: { icon: 'https://web.poecdn.com/gas.png', typeLine: 'Gas Arrow' } },
            { name: 'Longshot II', itemData: { icon: 'https://web.poecdn.com/longshot.png' } },
            { name: 'Broken', itemData: { icon: 'data:nope' } },
          ],
        },
        { allGems: 'not a list' },
      ],
    });
    expect(icons.get('gem|gas arrow')).toBe('https://web.poecdn.com/gas.png');
    expect(icons.get('gem|longshot ii')).toBe('https://web.poecdn.com/longshot.png');
    expect(icons.has('gem|broken')).toBe(false);
  });

  it('loads a poe.ninja character, a pobb.in link, a code or XML', async () => {
    const asked: string[] = [];
    const fetchImpl = async (url: string) => {
      asked.push(url);
      if (url === 'https://pobb.in/abc123/raw') return new Response(code(xml));
      return new Response('', { status: 404 });
    };
    const pages: string[] = [];
    const model = { items: [{ itemData: { id: '1111aaaa', icon: 'https://web.poecdn.com/bow.png' } }] };
    const readNinja = async (page: string) => {
      pages.push(page);
      return { code: code(xml), page, model };
    };
    const via = { fetchImpl, userAgent: 'test', readNinja };
    const ninja = await loadPastedBuild('https://poe.ninja/poe2/builds/vaal/character/Some-1234/SomeRanger?i=2', via);
    expect(ninja.label).toBe('poe.ninja: SomeRanger');
    expect(ninja.icons?.get('1111aaaa')).toBe('https://web.poecdn.com/bow.png');
    // The page is shown to the player; poe.ninja's API isn't asked for anything.
    expect(pages).toEqual(['https://poe.ninja/poe2/builds/vaal/character/Some-1234/SomeRanger']);
    expect(asked.some((u) => u.includes('poe.ninja'))).toBe(false);
    await loadPastedBuild('poe.ninja/poe2/profile/Some-1234/vaal/character/SomeRanger', via);
    expect(pages[1]).toBe('https://poe.ninja/poe2/profile/Some-1234/vaal/character/SomeRanger');
    // From the builds page, the character is the one whose page the player copied on.
    const found = await loadPastedBuild('https://poe.ninja/poe2/builds/vaal?class=Deadeye', {
      ...via,
      readNinja: async (page) => {
        pages.push(page);
        return { code: code(xml), page: 'https://poe.ninja/poe2/builds/vaal/character/Some-1234/Another' };
      },
    });
    expect(pages[2]).toBe('https://poe.ninja/poe2/builds/vaal?class=Deadeye');
    expect(found).toMatchObject({ label: 'poe.ninja: Another', page: 'https://poe.ninja/poe2/builds/vaal/character/Some-1234/Another' });
    await expect(loadPastedBuild('https://poe.ninja/poe2/economy/vaal', via)).rejects.toThrow(/isn't a PoE2 character/);
    expect((await loadPastedBuild('pobb.in/abc123', via)).label).toBe('pobb.in/abc123');
    expect((await loadPastedBuild(code(xml), via)).xml).toBe(xml);
    expect((await loadPastedBuild(xml, via)).label).toBe('Pasted build');
    await expect(loadPastedBuild('https://example.com/build', via)).rejects.toThrow(/poe.ninja, pobb.in and pastebin/);
    await expect(loadPastedBuild('   ', via)).rejects.toThrow(BuildSourceError);
  });

  it("finds the build and the character in poe.ninja's answers", () => {
    const c = code(xml);
    // As its character pages have it since 2026-12: the character without its code, then the code by itself.
    expect(ninjaAnswer(JSON.stringify({ name: 'A', items: [], hasPathOfBuildingExport: true }))).toEqual({ model: { name: 'A', items: [], hasPathOfBuildingExport: true } });
    expect(ninjaAnswer(JSON.stringify({ export: c }))).toEqual({ code: c });
    expect(ninjaAnswer(`${c}\n`)).toEqual({ code: c });
    // As they had it before.
    expect(ninjaAnswer(JSON.stringify({ type: 'found', charModel: { pathOfBuildingExport: c, items: [] } }))).toEqual({ code: c, model: { pathOfBuildingExport: c, items: [] } });
    expect(ninjaAnswer(JSON.stringify({ charModel: { pathOfBuildingExport: null, items: [] } }))).toEqual({ model: { pathOfBuildingExport: null, items: [] } });
    for (const other of ['{"type":"notFound"}', 'null', '[]', '<!doctype html>', '{"export":"too short"}']) expect(ninjaAnswer(other)).toEqual({});
  });
});
