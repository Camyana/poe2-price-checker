import { appendFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_GUIDE, GuideEngine, parseLevels, parseLogLine, validateGuide, zoneKey, type CampaignGuide } from '../src/core/guide';
import { steamLibraries } from '../src/main/client-log';
import { LogTailer, readLastLines } from '../src/main/log-tailer';

const prefix = '2026/12/09 20:12:33 123456 cff945b9 [INFO Client 4242]';

describe('parseLogLine', () => {
  it('reads area generation, scene changes, zone entry and level ups', () => {
    expect(parseLogLine('2026/12/09 20:12:33 123456 cff945b9 [DEBUG Client 4242] Generating level 12 area "G1_4" with seed 2831')).toEqual({
      type: 'area',
      areaId: 'G1_4',
      areaLevel: 12,
    });
    expect(parseLogLine(`${prefix} [SCENE] Set Source [The Grelwood]`)).toEqual({ type: 'zone', name: 'The Grelwood' });
    expect(parseLogLine(`${prefix} : You have entered Clearfell Encampment.`)).toEqual({ type: 'zone', name: 'Clearfell Encampment' });
    expect(parseLogLine(`${prefix} : Cam (Mercenary) is now level 14`)).toEqual({
      type: 'level',
      character: 'Cam',
      characterClass: 'Mercenary',
      level: 14,
    });
  });

  it('ignores loading scenes, chat and everything else', () => {
    expect(parseLogLine(`${prefix} [SCENE] Set Source [(null)]`)).toBeNull();
    expect(parseLogLine(`${prefix} #Someone: You have entered my heart.`)).toBeNull();
    expect(parseLogLine(`${prefix} Connecting to instance server at 1.2.3.4:6112`)).toBeNull();
  });

  it('ignores the world map pages, which the game logs as scenes', () => {
    for (const page of ['Act 1', 'Act 4', 'Interlude', 'Atlas']) {
      expect(parseLogLine(`${prefix} [SCENE] Set Source [${page}]`)).toBeNull();
    }
  });

  it('compares zones without case or a leading "The"', () => {
    expect(zoneKey('The Grelwood')).toBe(zoneKey('grelwood'));
  });
});

const guide: CampaignGuide = {
  title: 'test',
  gameVersion: 'test',
  acts: [
    {
      id: 'a1',
      name: 'Act 1',
      levels: '1-2',
      steps: [
        { zone: 'Beach', objectives: [] },
        { zone: 'Town', town: true, objectives: [] },
        { zone: 'Forest', objectives: [] },
        { zone: 'Cave', objectives: [] },
        { zone: 'Forest', objectives: ['again'] },
        { zone: 'Swamp', objectives: [] },
        { zone: 'Hill', objectives: [] },
        { zone: 'Peak', objectives: [] },
        { zone: 'Town', town: true, objectives: ['back'] },
      ],
    },
    {
      id: 'a2',
      name: 'Act 2',
      levels: '3-4',
      freeOrder: true,
      steps: [
        { zone: 'Harbour', town: true, objectives: [] },
        { zone: 'Isle A', objectives: [] },
        { zone: 'Isle B', objectives: [] },
        { zone: 'Isle C', objectives: [] },
      ],
    },
  ],
};

describe('GuideEngine', () => {
  it('moves forward to the zone you enter, even past skipped steps', () => {
    const g = new GuideEngine(guide);
    expect(g.enterZone('The Beach')).toBe(false);
    expect(g.enterZone('Town')).toBe(true);
    expect(g.view().step.zone).toBe('Town');
    g.enterZone('Cave');
    expect(g.position).toBe(3);
    expect(g.view().onRoute).toBe(true);
  });

  it('takes the next visit of a zone you come back to', () => {
    const g = new GuideEngine(guide, 3);
    g.enterZone('Forest');
    expect(g.view().step.objectives).toEqual(['again']);
  });

  it('does not jump ahead when you portal back to town mid-act', () => {
    const g = new GuideEngine(guide, 2);
    expect(g.enterZone('Town')).toBe(false);
    expect(g.position).toBe(2);
    expect(g.view().onRoute).toBe(false);
    expect(g.view().currentZone).toBe('Town');
  });

  it('a town that is one of the next steps does move the guide', () => {
    const g = new GuideEngine(guide, 6);
    expect(g.enterZone('Town')).toBe(true);
    expect(g.view().step.objectives).toEqual(['back']);
  });

  it('goes back to the zone you are in when it has no later step', () => {
    const g = new GuideEngine(guide, 5);
    expect(g.enterZone('Beach')).toBe(true);
    expect(g.position).toBe(0);
    // A town never pulls it back.
    g.goTo(5);
    expect(g.enterZone('Harbour')).toBe(false);
    expect(g.position).toBe(5);
  });

  it('jumps back and forth inside a free-order act', () => {
    const g = new GuideEngine(guide);
    g.enterZone('Isle C');
    expect(g.view().actName).toBe('Act 2');
    expect(g.enterZone('Isle A')).toBe(true);
    expect(g.view().step.zone).toBe('Isle A');
    expect(g.view().freeOrder).toBe(true);
  });

  it('ignores hideouts and steps by hand within bounds', () => {
    const g = new GuideEngine(guide);
    expect(g.enterZone('Felled Hideout')).toBe(false);
    g.prev();
    expect(g.position).toBe(0);
    g.goTo(999);
    expect(g.position).toBe(g.total - 1);
    g.goToAct(1);
    expect(g.view()).toMatchObject({ actIndex: 1, stepNumber: 1, stepCount: 4 });
  });

  it('ignores a same-named zone whose area level belongs to another act', () => {
    const levelled: CampaignGuide = {
      ...guide,
      acts: [
        { id: 'a', name: 'Act A', levels: '1-10', steps: [{ zone: 'Start', objectives: [] }, { zone: 'Village', objectives: [] }] },
        { id: 'b', name: 'Act B', levels: '50-55', steps: [{ zone: 'Village', objectives: ['late'] }, { zone: 'Woods', objectives: [] }] },
      ],
    };
    const g = new GuideEngine(levelled);
    expect(g.enterZone('Woods', 80)).toBe(false); // an endgame map with a campaign name
    expect(g.enterZone('Village', 8)).toBe(true);
    expect(g.view().step.objectives).toEqual([]);
    expect(g.enterZone('Village', 52)).toBe(true);
    expect(g.view().step.objectives).toEqual(['late']);
  });

  it('re-syncs backwards when the area level shows you are in an earlier act', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone('Arastas', 52);
    expect(g.view().actName).toContain('Act 4');
    expect(g.enterZone('Ogham Village', 13)).toBe(true);
    expect(g.view()).toMatchObject({ actIndex: 0, step: { zone: 'Ogham Village' }, onRoute: true, areaLevel: 13 });
  });

  it('knows which zones it has something for', () => {
    const g = new GuideEngine(guide);
    expect(g.covers('The Forest')).toBe(true);
    expect(g.covers('Isle B', 4)).toBe(true);
    expect(g.covers('Town', 40)).toBe(true); // towns count whatever their area level
    expect(g.covers('Cave', 70)).toBe(false); // an endgame map with a campaign name
    expect(g.covers('Felled Hideout')).toBe(false);
    expect(g.covers('Some Other Town')).toBe(false);
    // Asking does not move the guide.
    expect(g.position).toBe(0);
  });

  it('built-in guide: campaign zones and its towns yes; hideouts, maps and endgame hubs no', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    expect(g.covers('The Grelwood', 7)).toBe(true);
    expect(g.covers('Clearfell Encampment', 1)).toBe(true);
    expect(g.covers('Oriath Harbour', 54)).toBe(true);
    expect(g.covers('The Hideaway', 60)).toBe(true);
    expect(g.covers('Nexus of Nightmare', 64)).toBe(true);
    expect(g.covers('Ziggurat Refuge', 65)).toBe(false);
    expect(g.covers('Savannah', 70)).toBe(false);
    expect(g.covers('Felled Hideout', 65)).toBe(false);
  });

  it('goes back when a new character starts while the guide is further on', () => {
    // Another character dragged the guide to the level 13 Ogham Village.
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone('Ogham Village', 13);
    const ogham = g.position;
    // The new character's town keeps the guide where it is...
    expect(g.enterZone('Clearfell Encampment', 15)).toBe(false);
    // ...but walking into The Grelwood shows The Grelwood.
    expect(g.enterZone('The Grelwood', 4)).toBe(true);
    expect(g.position).toBeLessThan(ogham);
    expect(g.view()).toMatchObject({ step: { zone: 'The Grelwood' }, onRoute: true });
    // From there it follows the run as usual.
    expect(g.enterZone('The Red Vale', 5)).toBe(true);
    expect(g.enterZone('The Grelwood', 4)).toBe(true);
    expect(g.enterZone('The Grim Tangle', 6)).toBe(true);
    expect(g.view().step.zone).toBe('The Grim Tangle');
  });

  it('follows you back when you peek at a later zone first', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone('Ogham Manor', 15);
    g.enterZone('Vastiri Outskirts', 16);
    g.enterZone('The Ardura Caravan', 32);
    // Peeking at the gates first jumps ahead...
    expect(g.enterZone('The Halani Gates', 20)).toBe(true);
    // ...and the quarry and mine still show when you go there.
    expect(g.enterZone('Mawdun Quarry', 17)).toBe(true);
    expect(g.view().step.zone).toBe('Mawdun Quarry');
    expect(g.enterZone('Mawdun Mine', 18)).toBe(true);
    expect(g.view().step.zone).toBe('Mawdun Mine');
    // Back in town it keeps the mine up.
    expect(g.enterZone('The Ardura Caravan', 32)).toBe(false);
    expect(g.view()).toMatchObject({ step: { zone: 'Mawdun Mine' }, onRoute: false });
  });

  it('built-in guide: a hub zone has one step, which you come back to between its side zones', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone('Cemetery of the Eternals', 7);
    const cemetery = g.position;
    // The Tomb first this time, then the Mausoleum: the cemetery shows in between.
    expect(g.enterZone('Tomb of the Consort', 8)).toBe(true);
    expect(g.enterZone('Cemetery of the Eternals', 7)).toBe(true);
    expect(g.position).toBe(cemetery);
    expect(g.enterZone('Mausoleum of the Praetor', 9)).toBe(true);
    expect(g.enterZone('Cemetery of the Eternals', 7)).toBe(true);
    expect(g.view()).toMatchObject({ step: { zone: 'Cemetery of the Eternals' }, onRoute: true });
    expect(g.view().objectives.map((l) => l.text)).toContain('Kill Lachlann.');
    expect(g.enterZone('Hunting Grounds', 10)).toBe(true);
  });

  it('a detour back moves it, and the next zone on the route moves it on again', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone('Hunting Grounds', 10);
    const hunting = g.position;
    expect(g.enterZone('The Grelwood', 4)).toBe(true);
    expect(g.enterZone('Hunting Grounds', 10)).toBe(true);
    expect(g.position).toBe(hunting);
  });

  it('matches a side zone by its own area level: the first trial, not the endgame ones', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone("Traitor's Passage", 19);
    expect(g.covers('Trial of the Sekhemas', 22)).toBe(true);
    expect(g.enterZone('Trial of the Sekhemas', 22)).toBe(true);
    expect(g.view()).toMatchObject({ actIndex: 1, step: { zone: 'Trial of the Sekhemas', optional: true } });
    // The same name at endgame levels is a later trial.
    expect(g.covers('Trial of the Sekhemas', 65)).toBe(false);
    expect(g.enterZone('Trial of the Sekhemas', 65)).toBe(false);
    // On with the act.
    expect(g.enterZone('The Halani Gates', 20)).toBe(true);
  });

  it('matches zones whose area level depends on the order you play them by the act', () => {
    // Keth was area level 21 in one 1.0 run and 25 in the next.
    for (const level of [21, 25]) {
      const g = new GuideEngine(CAMPAIGN_GUIDE);
      g.enterZone('The Halani Gates', 20);
      expect(g.enterZone('Keth', level)).toBe(true);
      expect(g.view().step.zone).toBe('Keth');
    }
    expect(new GuideEngine(CAMPAIGN_GUIDE).covers('Keth', 75)).toBe(false);
  });

  it('lists the next zones', () => {
    const g = new GuideEngine(guide, 1);
    expect(g.view().upcoming.map((u) => u.zone)).toEqual(['Forest', 'Cave', 'Forest']);
  });
});

describe('optional content and hover details', () => {
  const sideGuide: CampaignGuide = {
    title: 'test',
    gameVersion: 'test',
    acts: [
      {
        id: 'a1',
        name: 'Act 1',
        levels: '1-5',
        steps: [
          {
            zone: 'Field',
            objectives: ['Walk.', { text: 'Kill the boss.', info: 'Dodge the slam.' }],
            side: ['A chest.', { text: 'A shrine.', info: 'Gives a buff.' }],
          },
          { zone: 'Cellar', optional: true, level: 2, objectives: [{ text: 'Kill the rat.', info: 'It bites.' }, 'Leave.'], rewards: ['+1 thing'] },
          { zone: 'Road', objectives: ['Go on.'] },
          { zone: 'Grotto', optional: true, objectives: ['Look around.'] },
          { zone: 'Hill', objectives: ['Climb.'] },
          { zone: 'Ruin', optional: true, objectives: ['Too far ahead to list.'] },
        ],
      },
      { id: 'a2', name: 'Act 2', levels: '6-9', steps: [{ zone: 'Port', objectives: ['Sail.'] }] },
    ],
  };

  it('gives each objective as text plus its detail', () => {
    expect(new GuideEngine(sideGuide).view().objectives).toEqual([
      { text: 'Walk.' },
      { text: 'Kill the boss.', info: 'Dodge the slam.' },
    ]);
  });

  it("lists the zone's side tasks, then side zones up to the second main zone ahead", () => {
    const view = new GuideEngine(sideGuide).view();
    expect(view.optional).toEqual([
      { text: 'A chest.' },
      { text: 'A shrine.', info: 'Gives a buff.' },
      { zone: 'Cellar', text: 'Kill the rat.', info: 'It bites.\nLeave.\nRewards: +1 thing.\nArea level 2.' },
      { zone: 'Grotto', text: 'Look around.' },
    ]);
  });

  it('keeps side zones out of the next zones line', () => {
    expect(new GuideEngine(sideGuide).view().upcoming.map((u) => u.zone)).toEqual(['Road', 'Hill', 'Port']);
  });

  it('does not list side zones from the next act', () => {
    const g = new GuideEngine(sideGuide, 4);
    expect(g.view().step.zone).toBe('Hill');
    expect(g.view().optional.map((l) => l.zone)).toEqual(['Ruin']);
  });

  it('still follows you into a side zone', () => {
    const g = new GuideEngine(sideGuide);
    expect(g.enterZone('Cellar', 2)).toBe(true);
    expect(g.view()).toMatchObject({ step: { zone: 'Cellar', optional: true } });
  });

  it('checks objectives and side tasks in a user guide', () => {
    const step = (extra: object) => ({ acts: [{ name: 'x', steps: [{ zone: 'Z', objectives: [], ...extra }] }] });
    expect(validateGuide(step({ objectives: ['a', { text: 'b', info: 'c' }], side: ['d'] }))).toEqual([]);
    expect(validateGuide(step({ objectives: [{ info: 'no text' }] }))).toHaveLength(1);
    expect(validateGuide(step({ side: 'not a list' }))).toHaveLength(1);
  });

  it('built-in guide: Clearfell lists Beira, the Campsite and the Mud Burrow under Optional', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    g.enterZone('Clearfell', 2);
    const view = g.view();
    expect(view.objectives.map((l) => l.text)).toEqual(['Go to The Grelwood.']);
    expect(view.upcoming[0]!.zone).toBe('The Grelwood');
    expect(view.optional.map((l) => l.zone ?? l.text)).toEqual([
      'Kill Beira: +10% Cold Resistance.',
      'Find the Campsite: a level 1 Skill Gem.',
      'Mud Burrow',
    ]);
    expect(view.optional[0]!.info).toMatch(/frost shards/);
    expect(view.step.rewards).toEqual(['+10% Cold Resistance (Beira)']);
  });
});

it('reads act level ranges', () => {
  expect(parseLevels('1-15')).toEqual([1, 15]);
  expect(parseLevels('58+')).toEqual([58, Infinity]);
  expect(parseLevels('soon')).toBeNull();
});

describe('built-in campaign guide', () => {
  it('is valid and every step has something to do', () => {
    expect(validateGuide(CAMPAIGN_GUIDE)).toEqual([]);
    for (const act of CAMPAIGN_GUIDE.acts) for (const step of act.steps) expect(step.objectives.length).toBeGreaterThan(0);
  });

  it('follows a normal Act 1 run from start to finish', () => {
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    const run = [
      'The Riverbank', 'Clearfell Encampment', 'Clearfell', 'Clearfell Encampment', 'Clearfell', 'Mud Burrow',
      'The Grelwood', 'The Red Vale', 'The Grelwood', 'The Grim Tangle', 'Cemetery of the Eternals',
      'Mausoleum of the Praetor', 'Cemetery of the Eternals', 'Tomb of the Consort', 'Cemetery of the Eternals',
      'Clearfell Encampment', 'Hunting Grounds', 'Freythorn', 'Ogham Farmlands', 'Ogham Village',
      'The Manor Ramparts', 'Ogham Manor',
    ];
    for (const zone of run) g.enterZone(zone);
    expect(g.view()).toMatchObject({ actIndex: 0, step: { zone: 'Ogham Manor' } });
    g.enterZone('Vastiri Outskirts');
    expect(g.view().actIndex).toBe(1);
  });

  it('puts the Act 5 and 6 permanent rewards where 1.0 gives them (checked Dec 16 2026)', () => {
    const rewards = (act: number) =>
      CAMPAIGN_GUIDE.acts[act]!.steps.flatMap((s) => (s.rewards ?? []).map((r) => `${s.zone}: ${r}`));
    expect(rewards(4)).toEqual([
      'The Hideaway: 5% increased maximum Life (Mysterious Vial)',
      'The Hideaway: 2 weapon set passive points (Dear Veronica)',
      'The Cisterns: 5% increased maximum Life (Mysterious Vial)',
      'The Grand Arena: 2 weapon set passive points (Dear Veronica)',
      'Blighted Crypt: +40 Spirit (Gemcrust Skull)',
      'Den of Pleasure: 2 weapon set passive points (Armando)',
    ]);
    expect(rewards(5)).toEqual([
      "Oriana's Dream: 2 weapon set passive points (Oriana)",
      'Nexus of Nightmare: 2 weapon set passive points (Doryani, after the Beast)',
    ]);
  });

  it('has one step per zone, so coming back to a zone always finds it', () => {
    const zones = CAMPAIGN_GUIDE.acts.flatMap((act) => act.steps.map((step) => zoneKey(step.zone)));
    expect(zones.filter((zone, i) => zones.indexOf(zone) !== i)).toEqual([]);
  });

  it('follows a real 1.0 run zone by zone, area levels and town trips included', () => {
    // Client.txt, 16 Dec 2026: a new character in the order PoE Overlay II recommends.
    const run = [
      'Clearfell Encampment 15', 'Clearfell 2', 'The Grelwood 4', 'The Red Vale 5', 'Clearfell Encampment 15',
      'The Grelwood 4', 'The Grim Tangle 6', 'Cemetery of the Eternals 7', 'Tomb of the Consort 8',
      'Cemetery of the Eternals 7', 'Mausoleum of the Praetor 9', 'Cemetery of the Eternals 7', 'Hunting Grounds 10',
      'Freythorn 11', 'Ogham Farmlands 12', 'Ogham Village 13', 'The Manor Ramparts 14', 'Ogham Manor 15',
      'Clearfell Encampment 15',
      'Vastiri Outskirts 16', 'The Ardura Caravan 32', 'Mawdun Quarry 17', 'Mawdun Mine 18', 'The Ardura Caravan 32',
      "Traitor's Passage 19", 'The Halani Gates 20', 'The Ardura Caravan 32', 'Mastodon Badlands 26',
      'The Bone Pits 27', 'The Ardura Caravan 32', 'Keth 25', 'The Lost City 24', 'Buried Shrines 25',
      'The Ardura Caravan 32', 'Valley of the Titans 26', 'The Titan Grotto 27', 'The Ardura Caravan 32', 'Deshar 28',
      'Path of Mourning 29', 'The Spires of Deshar 30', 'The Ardura Caravan 32', 'Dreadnought 31',
      'The Ardura Caravan 32',
      'Sandswept Marsh 33', 'Ziggurat Encampment 44', 'Jungle Ruins 34', 'The Venom Crypts 35', 'Jungle Ruins 34',
      'Infested Barrens 35', 'Chimeral Wetlands 36', "Jiquani's Machinarium 37", "Jiquani's Sanctum 38",
      'Ziggurat Encampment 44', 'Jungle Ruins 34', 'The Matlan Waterways 39', 'The Azak Bog 40',
      'The Matlan Waterways 39', 'Ziggurat Encampment 44', 'The Drowned City 40', 'The Molten Vault 41',
      'The Drowned City 40', 'Apex of Filth 41', 'Ziggurat Encampment 44', 'Temple of Kopec 42',
      'Ziggurat Encampment 44', 'Utzaal 43', 'Aggorat 44', 'The Black Chambers 45', 'Ziggurat Encampment 44',
      'Kingsmarch 53', 'Isle of Kin 46', 'Volcanic Warrens 47', 'Kingsmarch 53', 'Kedge Bay 47', "Journey's End 48",
      'Kingsmarch 53', 'Abandoned Prison 51',
    ];
    const g = new GuideEngine(CAMPAIGN_GUIDE);
    const towns = new Set(CAMPAIGN_GUIDE.acts.flatMap((a) => a.steps.filter((s) => s.town).map((s) => zoneKey(s.zone))));
    const visited = new Set<string>();
    for (const entry of run) {
      const [, name, level] = /^(.+) (\d+)$/.exec(entry)!;
      const zone = zoneKey(name!);
      const before = g.position;
      g.enterZone(name!, Number(level));
      if (towns.has(zone) && visited.has(zone)) {
        // Back in town: the zone you came from stays up, as its last line says what to do here.
        expect(g.position, entry).toBe(before);
      } else {
        expect(zoneKey(g.view().step.zone), entry).toBe(zone);
      }
      visited.add(zone);
    }
    expect(g.view().actIndex).toBe(3);
  });

  it('flags a broken user guide', () => {
    expect(validateGuide({ acts: [{ name: 'x', steps: [{ objectives: [] }] }] })).toEqual(['Act 1, step 1 needs a "zone".']);
    expect(validateGuide(null)).toHaveLength(1);
  });
});

describe('LogTailer', () => {
  it('only reports lines written after it started, including split writes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poe2pc-log-'));
    const path = join(dir, 'Client.txt');
    writeFileSync(path, `${prefix} : You have entered Old Zone.\r\n`);
    const lines: string[] = [];
    const tailer = new LogTailer(path, (l) => lines.push(l), 60_000);
    await tailer.start();
    appendFileSync(path, `${prefix} : You have entered Clear`);
    await tailer.poll();
    expect(lines).toEqual([]);
    appendFileSync(path, `fell.\r\n${prefix} [SCENE] Set Source [Mud Burrow]\r\n`);
    await tailer.poll();
    tailer.stop();
    expect(lines.map(parseLogLine)).toEqual([
      { type: 'zone', name: 'Clearfell' },
      { type: 'zone', name: 'Mud Burrow' },
    ]);
    expect((await readLastLines(path)).length).toBe(3);
  });

  it('starts over when the game truncates the log', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poe2pc-log-'));
    const path = join(dir, 'Client.txt');
    writeFileSync(path, 'x'.repeat(500) + '\n');
    const lines: string[] = [];
    const tailer = new LogTailer(path, (l) => lines.push(l), 60_000);
    await tailer.start();
    writeFileSync(path, 'fresh\n');
    await tailer.poll();
    tailer.stop();
    expect(lines).toEqual(['fresh']);
  });
});

it('reads Steam library folders', () => {
  const vdf = '"libraryfolders"\n{\n "0"\n {\n  "path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n }\n "1" { "path" "E:\\\\SteamLibrary" }\n}';
  expect(steamLibraries(vdf)).toEqual(['C:\\Program Files (x86)\\Steam', 'E:\\SteamLibrary']);
});
