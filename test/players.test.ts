import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  anointPrice,
  bestLines,
  conditionText,
  dpsFloor,
  hasMod,
  modName,
  modTone,
  namesToPlan,
  ninjaLeague,
  percent,
  planPlayers,
  playersSkills,
  playersUrl,
  priceText,
  readPlayersPage,
  readPlayersUrl,
  searchedName,
  roomHeadline,
  shortDps,
  slotFoot,
  standardUniques,
  tryNote,
  verdict,
  type Candidate,
  type PlayersPlan,
  type PlayersTry,
  type SlotLine,
} from '../src/core/pob/players';
import { readListScript, SURVEY_SCRIPT } from '../src/core/pob/players-page-script';
import { DEFAULT_CONFIG } from '../src/core/config';
import { buildSearchQuery } from '../src/core/pricing/query-builder';
import { SearchProvider } from '../src/core/pricing/search-provider';
import type { PricingContext, SearchDraft } from '../src/core/pricing/types';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { askForMost, bestItem } from '../src/main/players-like-you';
import { fixtureJson } from './helpers';

describe('the group of players', () => {
  it('names leagues as poe.ninja does in its addresses', () => {
    expect(ninjaLeague('Conquerors of Wraeclast')).toBe('conquerorsofwraeclast');
    expect(ninjaLeague('HC Conquerors of Wraeclast')).toBe('conquerorsofwraeclasthc');
    expect(ninjaLeague('Standard')).toBe('standard');
    expect(ninjaLeague('Hardcore')).toBe('hardcore');
  });

  it('goes to an address and back', () => {
    const group = { league: 'conquerorsofwraeclast', className: 'Infiltrator', skill: 'Gas Arrow', minDps: 41000, leftOut: ['Doomfletch', 'Morior Invictus'], other: [['weaponmode', 'Bow / Quiver']] as [string, string][] };
    const url = playersUrl(group);
    expect(url).toBe('https://poe.ninja/poe2/builds/conquerorsofwraeclast?class=Infiltrator&skills=Gas+Arrow&weaponmode=Bow+%2F+Quiver&items=%21Doomfletch%2C%21Morior+Invictus&min-dps=41000');
    expect(readPlayersUrl(url)).toEqual(group);
  });

  it('knows other pages from the builds page', () => {
    expect(readPlayersUrl('https://poe.ninja/poe2/economy/x')).toBeUndefined();
    expect(readPlayersUrl('https://poe.ninja.example.com/poe2/builds/x?class=A&skills=B')).toBeUndefined();
    expect(readPlayersUrl('https://poe.ninja/poe2/builds/x/character/a/b')).toBeUndefined();
    // A search for one name is that player, not a group.
    expect(searchedName(readPlayersUrl('https://poe.ninja/poe2/builds/x?class=Infiltrator&skills=Gas+Arrow&name=someone'))).toBe('someone');
    expect(searchedName(readPlayersUrl('https://poe.ninja/poe2/builds/x?class=Infiltrator&skills=Gas+Arrow'))).toBeUndefined();
    expect(readPlayersUrl('nonsense')).toBeUndefined();
    // Two skills, or one left out, is no single main skill.
    expect(readPlayersUrl('https://poe.ninja/poe2/builds/x?class=A&skills=B,C')?.skill).toBe('');
  });

  it('starts from the DPS poe.ninja shows, in whole thousands', () => {
    expect(dpsFloor(41_328)).toBe(41_000);
    expect(dpsFloor(1_184_650)).toBe(1_180_000);
    expect(dpsFloor(999)).toBeUndefined();
    expect([shortDps(41_328), shortDps(1_184_650), shortDps(166.1)]).toEqual(['41k', '1.18M', '166']);
  });
});

describe('the skill compared by', () => {
  it('takes the skill itself when the main one is a gem that copies it', () => {
    const skills = playersSkills([
      { id: '11:1', name: 'Projected Mirage', main: true },
      { id: '10:1', name: 'Gas Arrow' },
      { id: '11:2', name: 'Projected Mirage' },
      { id: '11:3', name: 'Gas Arrow', via: 'Projected Mirage' },
      { id: '14:1', name: 'Bow Shot' },
      { id: '15:1', name: 'Bow Shot' },
    ]);
    expect(skills).toEqual([
      { id: '11:1', name: 'Projected Mirage' },
      { id: '10:1', name: 'Gas Arrow', main: true },
      { id: '14:1', name: 'Bow Shot' },
    ]);
  });

  it('keeps the main skill when what comes with it has no gem of its own', () => {
    const skills = playersSkills([
      { id: '1:1', name: 'Dart Traps', main: true },
      { id: '1:2', name: 'Living Lightning', via: 'Dart Traps' },
      { id: '2:1', name: 'Frost Bomb' },
    ]);
    expect(skills.find((s) => s.main)?.name).toBe('Dart Traps');
    expect(playersSkills([])).toEqual([]);
  });
});

const page = readPlayersPage({
  url: 'https://poe.ninja/poe2/builds/x?class=Infiltrator&skills=Gas+Arrow&min-dps=41000',
  players: 420,
  at: 1,
  lists: [
    { dimension: 'items', title: 'Items', complete: true, rows: [{ name: 'Headhunter', percent: 58 }, { name: "Kalandra's Touch", percent: 18 }, { name: 'Megalomaniac', percent: 16 }, { name: 'Prism of Belief', percent: 14 }, { name: 'A rare', percent: 90 }, { name: 'Mageblood', percent: 9 }] },
    { dimension: 'linkedgems-Gas Arrow', title: 'Supports', complete: true, rows: [{ name: 'Execute III', percent: 75 }, { name: 'Embitter', percent: 40 }, { name: 'Heavy Projectiles I', percent: 20 }, { name: 'Fire Attunement', percent: 11 }] },
    { dimension: 'allskills', title: 'All skills', complete: true, rows: [{ name: "Atziri's Communion", percent: 60 }, { name: 'Execute III', percent: 50 }, { name: "Khatal's Rejuvenation", percent: 45 }] },
    { dimension: 'anointed', title: 'Anointed', complete: true, rows: [{ name: "Zarokh's Gift", percent: 48 }, { name: 'Burnout', percent: 20 }] },
  ],
})!;
const everyone = { ...page, players: 12400, lists: [{ dimension: 'items', title: '', complete: true, rows: [{ name: "Kalandra's Touch", percent: 5 }] }] };
const plan: PlayersPlan = {
  targets: [],
  worn: { Headhunter: 'Belt' },
  gems: { 'Gas Arrow': true, "Khatal's Rejuvenation": true },
  mainGems: ['Embitter', 'Heavy Projectiles II'],
  silent: [],
  anointed: ['Burnout'],
  uniques: { Headhunter: { type: 'Belt', base: 'Heavy Belt' }, "Kalandra's Touch": { type: 'Ring', base: 'Ring' }, Megalomaniac: { type: 'Jewel', base: 'Diamond', varies: true }, 'Prism of Belief': { type: 'Jewel', base: 'Diamond' } },
  supports: { 'Execute III': { id: 'e' }, Embitter: { id: 'm' }, 'Heavy Projectiles I': { id: 'h' }, 'Fire Attunement': { id: 'f' }, "Atziri's Communion": { id: 'a', lineage: true, about: 'Reserves Life.' }, "Khatal's Rejuvenation": { id: 'k', lineage: true } },
  anoints: { "Zarokh's Gift": { socket: true }, Burnout: { recipe: ['Isolation', 'Greed', 'Paranoia'] } },
};

describe('what they run', () => {
  it('asks Path of Building about what 10% or more use', () => {
    const names = namesToPlan(page, 'Gas Arrow');
    expect(names.uniques).not.toContain('Mageblood');
    expect(names.supports.filter((n) => n === 'Execute III')).toHaveLength(1);
    expect(names.anoints).toEqual(["Zarokh's Gift", 'Burnout']);
  });

  it('splits it into what the build lacks and what it has', () => {
    const { candidates, owned } = planPlayers(page, plan, 'Gas Arrow', everyone);
    // A lower tier of a gem the build has isn't missing; a plain support on another skill isn't worth a row.
    expect(candidates.map((c) => c.name)).toEqual(['Execute III', "Atziri's Communion", "Zarokh's Gift", "Kalandra's Touch", 'Megalomaniac', 'Prism of Belief', 'Fire Attunement']);
    expect(owned.map((o) => o.name)).toEqual(['Headhunter', "Khatal's Rejuvenation", 'Embitter', 'Burnout']);
    const by = (name: string) => candidates.find((c) => c.name === name)!;
    expect(by("Kalandra's Touch")).toMatchObject({ kind: 'unique', label: 'Ring', ahead: 18, everyone: 5 });
    expect(by('Prism of Belief')).toMatchObject({ kind: 'jewel', everyone: 0 });
    expect(by('Megalomaniac').ask).toBeUndefined();
    expect(by('Megalomaniac').untried).toMatch(/differ/);
    expect(by("Atziri's Communion").ask).toEqual({ kind: 'support', name: "Atziri's Communion", everywhere: true });
    expect(standardUniques(page, plan)).toEqual({ have: 1, of: 1 });
  });

  it('takes nothing on trust from the page', () => {
    expect(readPlayersPage(undefined)).toBeUndefined();
    expect(readPlayersPage({ url: 'x', players: 'many', lists: [] })).toBeUndefined();
    const odd = readPlayersPage({ url: 'x', players: 3, lists: [null, { dimension: 'items', rows: [{ name: 'A', percent: 400 }, { name: ' B ', percent: 4 }, { name: 'B', percent: 3 }, 7] }] });
    expect(odd?.lists).toEqual([{ dimension: 'items', title: '', rows: [{ name: 'B', percent: 4 }], complete: false }]);
  });
});

const candidate = (over: Partial<Candidate> = {}): Candidate => ({ name: 'X', kind: 'support', label: 'Support gem', ahead: 40, ask: { kind: 'support', name: 'X' }, ...over });
const tried = (over: Partial<PlayersTry> = {}): PlayersTry => ({ boss: 0, map: 0, ehp: 0, ehpBoss: 0, place: 'Gas Arrow', conditions: [], ...over });
const lowLife = { condition: 'LowLife', label: 'Are you always on Low ^xE05030Life?', boss: 29.9, map: 10.5 };

describe('the words for an answer', () => {
  it('says where it went and what it costs', () => {
    expect(tryNote(candidate(), tried({ boss: 17, map: -2, instead: 'Embitter' }))).toBe('In place of Embitter.');
    expect(tryNote(candidate({ kind: 'unique' }), tried({ boss: 1, ehp: -14.6, instead: 'Dread Spiral', place: 'Ring 2' }))).toBe('In place of Dread Spiral. Costs 15% effective life.');
    expect(tryNote(candidate({ kind: 'unique' }), tried({ boss: 5, place: 'Weapon 2' }))).toBe('In an empty slot (Off hand).');
    expect(tryNote(candidate({ kind: 'anoint', socket: true }), tried({ boss: -11, map: -11, instead: 'Burnout' }))).toBe('In place of Burnout. The jewel socket it adds is left empty here.');
    expect(tryNote(candidate({ kind: 'unique' }), tried({ boss: 29, map: 29, ehp: 23, instead: 'Headhunter', versions: ['Legacy of Silver', 'Legacy of Diamond'] }))).toBe('In place of Headhunter. With Legacy of Silver and Legacy of Diamond, its best for you. Also +23% effective life.');
  });

  it('says what a number leaves out', () => {
    const enemy = { condition: 'LowLife', enemy: true, label: 'Is the enemy on Low ^xE05030Life?', boss: 30.1, map: 10.8 };
    expect(tryNote(candidate(), tried({ map: -15, instead: 'Embitter', conditions: [enemy] }))).toBe('In place of Embitter. +30% on bosses and +11% in maps while the enemy is on Low Life.');
    expect(tryNote(candidate(), tried({ instead: 'Embitter', conditions: [enemy, { ...lowLife, map: 10.8 }] }))).toBe('In place of Embitter. +30% on bosses and +11% in maps while the enemy is on Low Life or you\u2019re on Low Life.');
    expect(tryNote(candidate({ kind: 'lineage', about: 'Reserves Life.' }), tried({ ehp: -8, place: 'Ghost Dance', lowLife: { boss: 8.3, map: 8.4 } }))).toBe('Added to Ghost Dance, which has room for it. It reserves life, and on Low Life you\u2019d do +8%. Costs 8% effective life.');
    // Nothing at all: the gem's own words.
    expect(tryNote(candidate({ about: 'Minions  taunt.' }), tried({ instead: 'Embitter' }))).toBe('In place of Embitter. Minions taunt.');
    expect(conditionText('Do you have Onslaught?')).toBe('you have Onslaught');
    expect(conditionText('Onslaught:')).toBe('\u201cOnslaught\u201d is on');
  });

  it('gives a verdict by gain, fight and price', () => {
    const say = (t: PlayersTry | undefined, price?: number, c = candidate()) => verdict(c, t, price).text;
    expect(say(undefined)).toBe('Not scored');
    expect(say(tried({ boss: 17, map: -2 }))).toBe('Swap in for bosses');
    expect(say(tried({ boss: 0, map: 9 }))).toBe('Swap in for maps');
    expect(say(tried({ boss: 8, map: 8 }))).toBe('Worth trying');
    expect(say(tried({ boss: 8, map: 8 }), 3)).toBe('Good buy');
    expect(say(tried({ boss: 8, map: 8 }), 25)).toBe('Worth saving for');
    expect(say(tried({ boss: 29, map: 29 }), 560)).toBe('Later');
    expect(say(tried({ boss: 5, map: 5 }), 560)).toBe('Poor value for damage');
    expect(say(tried({ boss: 1, map: -1 }), 56)).toBe('Skip');
    expect(say(tried({ map: -15, conditions: [lowLife] }))).toBe('Only for Low Life');
    expect(say(tried({ lowLife: { boss: 8, map: 8 }, ehp: -8 }), 253)).toBe('For Low Life');
    expect(say(tried({ boss: -11, map: -11, instead: 'Burnout' }), undefined, candidate({ kind: 'anoint' }))).toBe('Keep Burnout');
    expect(say(tried({ ehp: 12 }))).toBe('For defence');
    expect(say(tried())).toBe('No damage');
  });

  it('writes numbers and prices', () => {
    expect([percent(26.4), percent(-1.6), percent(-0.4)]).toEqual(['+26%', '\u22122%', '0%']);
    expect([priceText(1560), priceText(3.54), priceText(0.4, 20), priceText(0.01, 20), priceText(0.4)]).toEqual(['1,560 div', '3.5 div', '8 chaos', 'Under 1 chaos', '0.4 div']);
    const items = [{ name: 'Concentrated Liquid Isolation', value: 3.54 }, { name: 'Ancient Diluted Liquid Greed', value: 9 }, { name: 'Diluted Liquid Greed', value: 0.02 }];
    expect(anointPrice(['Isolation', 'Greed'], items)).toBeCloseTo(3.56);
    expect(anointPrice(['Isolation', 'Paranoia'], items)).toBeUndefined();
  });
});

const line = (text: string, over: Partial<SlotLine> = {}): SlotLine => ({ key: text, type: 'Prefix', lines: text.split('\n'), text, gain: 10, picked: true, ...over });

describe('best stats by slot', () => {
  it('names a modifier in a few words', () => {
    expect(modName(line('Adds 6.5 to 218 Lightning Damage'))).toBe('Flat lightning damage');
    expect(modName(line('174.5% increased Physical Damage'))).toBe('% physical damage');
    expect(modName(line('+4 to Level of all Projectile Skills'))).toBe('+4 to projectile skills');
    expect(modName(line('16% increased Attack Speed\nCompanions have 15% increased Attack Speed'))).toBe('% attack speed');
    expect(modName(line('70% increased Physical Damage\n+150 to Accuracy Rating'))).toBe('% physical damage, + accuracy rating');
    expect([modTone(line('Adds 6 to 218 Lightning Damage')), modTone(line('16% increased Attack Speed'))]).toEqual(['lightning', 'other']);
  });

  it('knows a worn modifier at any roll', () => {
    expect(hasMod(['Adds 1 to 200 Lightning Damage'], line('Adds 6.5 to 218 Lightning Damage', { lines: ['Adds (1-12) to (200-236) Lightning Damage'] }))).toBe(true);
    expect(hasMod(['Adds 1 to 200 Fire Damage'], line('x', { lines: ['Adds (1-12) to (200-236) Lightning Damage'] }))).toBe(false);
  });

  it('leaves out stats that only fill a place', () => {
    const lines = [line('a', { gain: 9 }), line('b', { gain: 0.3 }), line('c', { picked: false })];
    expect(bestLines({ yours: 0, best: 0, room: 0, ehp: 0, lines }).map((l) => l.text)).toEqual(['a']);
    expect(bestLines(undefined)).toEqual([]);
  });

  it('says what the worn item has and lacks', () => {
    const speed = line('19% increased Attack Speed', { type: 'Suffix', gain: 19 });
    const desecrated = line('16% increased Attack Speed\nCompanions have 15% increased Attack Speed', { type: 'Suffix', gain: 13, from: 'Desecrated' });
    const flat = line('Adds 6.5 to 218 Lightning Damage', { gain: 59 });
    expect(slotFoot(['16% increased Attack Speed'], [flat, speed, desecrated])).toBe('Yours has % attack speed. It lacks flat lightning damage and the desecrated % attack speed.');
    expect(slotFoot([], [flat])).toBe('Yours has none of these: flat lightning damage would do the most. The damage is all in prefixes, so the suffixes stay free for resistances and attributes.');
    expect(slotFoot([], [])).toMatch(/pick it for defence/);
    expect(slotFoot([], [line('+10 to Maximum Rage', { from: 'Vorana\u2019s Carnage' }), speed])).toContain('+ maximum rage needs the Vorana\u2019s Carnage rune.');
  });

  it('heads the page with the slots that have the most room', () => {
    expect(roomHeadline([{ label: 'Bow', room: 36 }, { label: 'Ring 1', room: 14 }, { label: 'Ring 2', room: 12 }, { label: 'Amulet', room: 13 }, { label: 'Boots', room: 0 }])).toBe('Your bow, rings and amulet have the most room');
    expect(roomHeadline([{ label: 'Gloves', room: 9 }, { label: 'Boots', room: 1 }])).toBe('Your gloves have the most room');
    expect(roomHeadline([{ label: 'Bow', room: 2 }])).toBe('Your gear is close to the best it can roll');
  });

  it('asks trade for about half of the stats, on any base', () => {
    const draft = { kind: 'search', stats: Array.from({ length: 5 }, (_, i) => ({ id: String(i), source: 'explicit', enabled: false })), properties: [{ enabled: true }], base: { enabled: true } } as unknown as SearchDraft;
    askForMost(draft);
    expect(draft.stats.every((s) => s.enabled)).toBe(true);
    expect(draft).toMatchObject({ statCount: 3, statCountTyped: true, properties: [{ enabled: false }], base: { enabled: false } });
  });

  it('finds the best stats on the live trade site list, open affixes left out', async () => {
    const stats = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);
    const ctx = { league: 'Mock', config: { ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, statMinPercent: 70, exactMins: false } }, data: { stats: async () => stats } } as unknown as PricingContext;
    const query = async (base: string, best: SlotLine[]) => {
      const draft = (await new SearchProvider().createDraft(bestItem(base, best), ctx)) as SearchDraft;
      askForMost(draft);
      return buildSearchQuery(draft).query;
    };
    const bow = await query('Obliterator Bow', [
      line('{tags:physical_damage}174.5% increased Physical Damage'),
      line('{tags:lightning}Adds 6.5 to 218 Lightning Damage'),
      line('+4 to Level of all Projectile Skills', { type: 'Suffix' }),
      line('18% increased Attack Speed', { type: 'Suffix' }),
      line('15% increased Attack Speed\nCompanions have 15% increased Attack Speed', { type: 'Suffix', from: 'Desecrated' }),
    ]);
    expect(bow.filters?.type_filters?.filters).toMatchObject({ category: { option: 'weapon.bow' } });
    expect(bow.stats).toHaveLength(1);
    expect(bow.stats?.[0]).toMatchObject({ type: 'count', value: { min: 2 } });
    expect(bow.stats?.[0]?.filters.map((f) => f.id)).toEqual(['explicit.stat_1509134228', 'explicit.stat_3336890334', 'explicit.stat_1202301673', 'explicit.stat_210067635']);
    const ring = await query('Gold Ring', [line('Adds 2.5 to 65.5 Lightning damage to Attacks'), line('Adds 27 to 41 Fire damage to Attacks'), line('4.5% increased Skill Speed', { type: 'Suffix', from: 'Desecrated' })]);
    expect(JSON.stringify(ring)).not.toContain('pseudo');
  });
});

describe('the scripts for the page', () => {
  it('are whole scripts, with names as data', () => {
    const name = 'linkedgems-`"${x}\\';
    for (const code of [SURVEY_SCRIPT, readListScript(name, 2)]) expect(() => runInNewContext(`() => { ${code} }`)).not.toThrow();
    expect(readListScript(name, 2)).toContain(JSON.stringify(name));
  });
});

describe('the engine side', () => {
  it('is loaded by the bridge', () => {
    const lua = readFileSync(join(__dirname, '..', 'src', 'pob-engine', 'bridge.lua'), 'utf8');
    expect(lua).toContain('players.lua');
  });
});
