import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestVersion } from '../src/core/pob/pob-files';
import { findPob, isPobFolder, pobCandidates, type LoadInfo } from '../src/main/pob-engine/engine';
import { decodeLayer, encodePng, readSheet, sheetLayers } from '../src/main/pob-engine/skill-icons';
import { parseSkillId, placeJewel, sheetCompare, sheetPicks, skillIdOf, skillOptions, usesBothSets } from '../src/main/trade-market';
import { sheetDelta, sheetValue } from '../src/renderer/trade-market/compare-view';
import type { SheetRow } from '../src/shared/trade-market-ipc';

const row = (over: Partial<SheetRow>): SheetRow => ({ stat: 'X', label: 'X', before: 0, after: 0, fmt: 'd', scale: 1, offset: 0, lowerIsBetter: false, percent: false, ...over });

describe("Path of Building's install", () => {
  it('looks where PoB (PoE2) installs, a folder named in POE2PC_POB_DIR first', () => {
    const dirs = pobCandidates({ POE2PC_POB_DIR: '/pob', APPDATA: 'C:\\Users\\A\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\A\\AppData\\Local', ProgramFiles: 'C:\\Program Files' });
    expect(dirs[0]).toBe('/pob');
    expect(dirs[1]).toContain('Path of Building Community (PoE2)');
    expect(dirs).toHaveLength(4);
  });

  it("reads the version from PoB's manifest", () => {
    expect(manifestVersion('<PoBVersion>\n\t<Version number="0.27.0" />\n</PoBVersion>')).toBe('0.27.0');
    expect(manifestVersion('<nothing/>')).toBeUndefined();
  });

  it('finds an install by its Launch.lua and Modules/Calcs.lua (and lua51.dll on Windows)', () => {
    const root = mkdtempSync(join(tmpdir(), 'poe2pc-pob-'));
    const pob = join(root, 'pob');
    mkdirSync(join(pob, 'Modules'), { recursive: true });
    expect(isPobFolder(pob, false)).toBe(false);
    writeFileSync(join(pob, 'Launch.lua'), '');
    writeFileSync(join(pob, 'Modules', 'Calcs.lua'), '');
    expect(isPobFolder(pob, false)).toBe(true);
    expect(isPobFolder(pob, true)).toBe(false);
    writeFileSync(join(pob, 'lua51.dll'), '');
    expect(isPobFolder(pob, true)).toBe(true);
    writeFileSync(join(pob, 'manifest.xml'), '<PoBVersion><Version number="0.27.0"/></PoBVersion>');
    expect(findPob({ POE2PC_POB_DIR: pob })).toEqual({ dir: pob, version: '0.27.0' });
    expect(findPob({ POE2PC_POB_DIR: join(root, 'nowhere') })).toBeUndefined();
  });
});

describe("Compare's skills", () => {
  const info: LoadInfo = {
    skills: [
      { group: 1, skill: 1, name: 'Herald of Ice', groupLabel: 'Herald of Ice', statSets: [{ index: 1, label: 'Buff' }, { index: 2, label: 'Explosion' }], statSet: 1, main: false, fullDps: false },
      { group: 2, skill: 1, name: 'Gas Arrow', groupLabel: 'Gas Arrow', statSets: [{ index: 1, label: 'Arrow' }, { index: 2, label: 'Gas Cloud' }], statSet: 1, main: true, fullDps: false },
      { group: 3, skill: 1, name: 'Bow Shot', groupLabel: 'Bow Shot', statSets: [{ index: 1, label: 'Bow Shot' }], statSet: 1, main: false, fullDps: false },
    ],
  };

  it('offers each skill once, its main one first, with its stat sets as parts', () => {
    const options = skillOptions(info);
    expect(options.map((o) => o.id)).toEqual(['2:1', '1:1', '3:1']);
    expect(options[0]).toEqual({
      id: '2:1',
      name: 'Gas Arrow',
      main: true,
      parts: [
        { id: '2:1:1', name: 'Arrow', selected: true },
        { id: '2:1:2', name: 'Gas Cloud', selected: false },
      ],
    });
    // One stat set: no parts.
    expect(options.find((o) => o.id === '3:1')).toEqual({ id: '3:1', name: 'Bow Shot', main: false });
  });

  it("marks the part the build has chosen, and names a part that's called like its skill", () => {
    const [option] = skillOptions({
      skills: [{ group: 5, skill: 2, name: 'Gas Arrow', groupLabel: '', statSets: [{ index: 1, label: 'Gas Arrow' }, { index: 2, label: 'Gas Cloud' }, { index: 3, label: 'Explosion' }], statSet: 3, main: false, fullDps: false }],
    });
    expect(option?.parts).toEqual([
      { id: '5:2:1', name: 'Part 1', selected: false },
      { id: '5:2:2', name: 'Gas Cloud', selected: false },
      { id: '5:2:3', name: 'Explosion', selected: true },
    ]);
  });

  it("names the skill a group is built around, and a weapon's own skill's set", () => {
    const options = skillOptions({
      skills: [
        { group: 7, skill: 1, name: 'Projected Mirage', groupLabel: '', statSets: [], statSet: 1, main: false, fullDps: false },
        { group: 7, skill: 2, name: 'Gas Arrow', groupLabel: '', statSets: [], statSet: 1, main: false, fullDps: false },
        { group: 8, skill: 1, name: 'Blazing Vortex', groupLabel: '', statSets: [], statSet: 1, main: false, fullDps: false, weaponSets: [2] },
      ],
    });
    expect(options.map((o) => [o.name, o.via, o.weaponSets])).toEqual([
      ['Projected Mirage', undefined, undefined],
      ['Gas Arrow', 'Projected Mirage', undefined],
      ['Blazing Vortex', undefined, [2]],
    ]);
  });

  it('reads skill and part ids back, and refuses anything else', () => {
    expect(parseSkillId('2:1:3')).toEqual({ group: 2, skill: 1, statSet: 3 });
    expect(parseSkillId('2:1')).toEqual({ group: 2, skill: 1 });
    expect(parseSkillId('a:b:c')).toBeUndefined();
    expect(parseSkillId('2')).toBeUndefined();
    // Picks saved when each stat set was its own skill name the skill now.
    expect(skillIdOf('2:1:3')).toBe('2:1');
    expect(skillIdOf('2:1')).toBe('2:1');
  });

  it('asks PoB for every part of a picked skill, or the skill as the build has it', () => {
    const [gas, herald, bow] = skillOptions(info);
    expect(sheetPicks(gas)).toEqual([
      { group: 2, skill: 1, statSet: 1 },
      { group: 2, skill: 1, statSet: 2 },
    ]);
    expect(sheetPicks(herald)).toHaveLength(2);
    expect(sheetPicks(bow)).toEqual([{ group: 3, skill: 1 }]);
    expect(sheetPicks(undefined)).toEqual([]);
  });

  it("turns PoB's answer into the three tabs, each skill with its parts", () => {
    const dps = row({ stat: 'TotalDPS', before: 100, after: 120 });
    const dot = row({ stat: 'TotalDotDPS', before: 50, after: 48 });
    const sheet = sheetCompare(
      {
        offence: [
          { group: 2, skill: 1, statSet: 1, name: 'Gas Arrow', rows: [dps] },
          { group: 2, skill: 1, statSet: 2, name: 'Gas Arrow', rows: [dot] },
          { group: 3, skill: 1, error: 'no such skill' },
        ],
        defence: [row({ stat: 'Life' })],
        other: undefined as never,
      },
      skillOptions(info),
    );
    expect(sheet.offence).toEqual([
      {
        id: '2:1',
        name: 'Gas Arrow',
        parts: [
          { id: '2:1:1', name: 'Arrow', rows: [dps] },
          { id: '2:1:2', name: 'Gas Cloud', rows: [dot] },
        ],
      },
      { id: '3:1', name: 'Bow Shot', parts: [{ id: '3:1:0', rows: [], error: 'no such skill' }] },
    ]);
    expect(sheet.defence).toHaveLength(1);
    expect(sheet.other).toEqual([]);
  });

  it('says which weapon set each skill was worked out with, and when the new weapon is in the other set', () => {
    const dps = row({ stat: 'TotalDPS', before: 100, after: 40 });
    const raw = {
      itemSet: 1,
      offence: [
        { group: 2, skill: 1, statSet: 1, weaponSet: 1, rows: [dps] },
        { group: 3, skill: 1, weaponSet: 2, rows: [] },
      ],
      defence: [],
      other: [],
    };
    const both = sheetCompare(raw, skillOptions(info), true);
    expect(both.itemSet).toBe(1);
    expect(both.offence.map((s) => [s.id, s.weaponSet, s.otherSet])).toEqual([
      ['2:1', 1, undefined],
      ['3:1', 2, true],
    ]);
    // One weapon set in use: no set on the cards.
    expect(sheetCompare(raw, skillOptions(info), false).offence[0]?.weaponSet).toBeUndefined();
  });

  it('knows a build that has weapons in both sets', () => {
    const slot = (name: string) => ({ slot: name, group: 'weapon' as const, item: {} as never });
    const build = (slots: string[]) => ({ className: 'Ranger', level: 90, stats: {}, weaponSet: 1 as const, slots: slots.map(slot) });
    expect(usesBothSets(build(['Weapon 1', 'Weapon 1 Swap']))).toBe(true);
    expect(usesBothSets(build(['Weapon 1', 'Weapon 2']))).toBe(false);
  });
});

describe("Sheet numbers as PoB prints them", () => {
  it('keeps its decimals and units, and separates thousands', () => {
    expect(sheetValue(row({ fmt: '.1f' }), 25197.04)).toBe('25,197.0');
    expect(sheetValue(row({ fmt: 'd' }), 1328)).toBe('1,328');
    expect(sheetValue(row({ fmt: 'd%%' }), -30)).toBe('−30%');
    expect(sheetValue(row({ fmt: '.2f%%' }), 4.25)).toBe('4.25%');
    // Crit multiplier: stored as 2, shown as 200%.
    expect(sheetValue(row({ fmt: 'd%%', scale: 100 }), 2)).toBe('200%');
    // "More" multipliers: 1.2 shows as +20%.
    expect(sheetValue(row({ fmt: '+d%%', scale: 100, offset: -100 }), 1.2)).toBe('+20%');
  });

  it('gives the change signed, with the percentage when PoB shows one', () => {
    expect(sheetDelta(row({ fmt: '.1f', before: 166.1, after: 159.3, percent: true }))).toBe('−6.8 (−4.1%)');
    expect(sheetDelta(row({ fmt: 'd', before: 1000, after: 1500, percent: true }), false)).toBe('+500');
    expect(sheetDelta(row({ fmt: 'd%%', scale: 100, offset: -100, before: 1.1, after: 1.3 }))).toBe('+20%');
  });
});

describe("PoB's skill icons", () => {
  it('reads which layer of the icon sheet each skill icon is', () => {
    const lua = `return { ddsCoords={ ["gem-icons_108_108_RGBA.dds.zst"]={ ["Art/x.dds"]=1 }, ["gem-icons_64_64_BC1.dds.zst"]={\n\t["Art/2DArt/SkillIcons/RangerGasCloudSkill.dds"]=522,\n\t["Art/2DArt/SkillIcons/BowDefaultSkill.dds"]=3\n} } }`;
    const layers = sheetLayers(lua);
    expect(layers.size).toBe(2);
    expect(layers.get('Art/2DArt/SkillIcons/RangerGasCloudSkill.dds')).toBe(522);
    expect(sheetLayers('return {}').size).toBe(0);
  });

  /** A BC1 texture array of `layers` 4x4 layers (one mip), each block filled with `colour` (RGB565). */
  function dds(layers: number, colours: number[]): Buffer {
    const head = Buffer.alloc(148);
    head.write('DDS ', 0, 'latin1');
    head.writeUInt32LE(124, 4);
    head.writeUInt32LE(4, 12);
    head.writeUInt32LE(4, 16);
    head.writeUInt32LE(1, 28);
    head.write('DX10', 84, 'latin1');
    head.writeUInt32LE(71, 128);
    head.writeUInt32LE(layers, 140);
    const body = Buffer.alloc(8 * layers);
    colours.forEach((c, i) => {
      body.writeUInt16LE(c, i * 8);
      body.writeUInt16LE(0, i * 8 + 2);
      body.writeUInt32LE(0, i * 8 + 4); // every pixel colour 0
    });
    return Buffer.concat([head, body]);
  }

  it('decodes a layer of a BC1 texture array', () => {
    const sheet = readSheet(dds(2, [0xf800, 0x07e0]));
    expect(sheet.layers).toBe(2);
    expect([...decodeLayer(sheet, 0).subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...decodeLayer(sheet, 1).subarray(0, 4)]).toEqual([0, 255, 0, 255]);
    expect(() => readSheet(Buffer.from('nope'))).toThrow();
  });

  it('writes a PNG', () => {
    const png = encodePng(Buffer.alloc(4 * 4 * 4, 255), 4, 4);
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.toString('latin1', 12, 16)).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(4);
  });

  it("gives each skill its gems: PoB's icon for its own gem, the supports in their order", () => {
    const info: LoadInfo = {
      skills: [
        {
          group: 4, skill: 1, name: 'Gas Arrow', groupLabel: '', statSets: [{ index: 1, label: 'Arrow' }], statSet: 1, main: true, fullDps: false,
          gems: [
            { name: 'Gas Arrow', icon: 'Art/2DArt/SkillIcons/RangerGasCloudSkill.dds', level: 23, colour: 'dex', support: false, active: true },
            { name: 'Fire Attunement', colour: 'str', level: 1, support: true },
            { name: 'Longshot II', colour: 'dex', level: 1, support: true },
          ],
        },
      ],
    };
    const icons = (gem: { name: string; icon?: string }) => (gem.icon ? `data:image/png;base64,${gem.name}` : gem.name === 'Longshot II' ? 'https://web.poecdn.com/longshot.png' : undefined);
    const [option] = skillOptions(info, icons);
    expect(option?.level).toBe(23);
    expect(option?.gems).toEqual([
      { name: 'Gas Arrow', icon: 'data:image/png;base64,Gas Arrow', colour: 'dex', level: 23, support: false, active: true },
      { name: 'Fire Attunement', colour: 'str', support: true },
      { name: 'Longshot II', icon: 'https://web.poecdn.com/longshot.png', colour: 'dex', support: true },
    ]);
  });
});

describe("moving jewels between the passive tree's sockets", () => {
  it("moves one of the build's jewels: the socket it leaves empties, and it is only ever in one socket", () => {
    const jewels: Record<string, string> = {};
    placeJewel(jewels, 200, 'build:100');
    expect(jewels).toEqual({ '100': '', '200': 'build:100' });
    placeJewel(jewels, 300, 'build:100');
    expect(jewels).toEqual({ '100': '', '200': '', '300': 'build:100' });
    // Back in its own socket: the one it was in empties; the sockets it pushed out stay empty until given theirs.
    placeJewel(jewels, 100, null);
    expect(jewels).toEqual({ '200': '', '300': '' });
    placeJewel(jewels, 200, 'build:200');
    expect(jewels).toEqual({ '300': '' });
  });

  it('swaps two of the build\'s jewels, and puts stash copies anywhere', () => {
    const jewels: Record<string, string> = {};
    placeJewel(jewels, 200, 'build:100');
    placeJewel(jewels, 100, 'build:200');
    expect(jewels).toEqual({ '100': 'build:200', '200': 'build:100' });
    placeJewel(jewels, 300, 'stash-1');
    placeJewel(jewels, 400, 'stash-1');
    expect(jewels).toMatchObject({ '300': 'stash-1', '400': 'stash-1' });
    placeJewel(jewels, 200, '');
    expect(jewels['200']).toBe('');
    expect(jewels['100']).toBe('build:200');
  });
});
