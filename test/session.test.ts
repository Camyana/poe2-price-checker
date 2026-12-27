import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dashboardArtIds, featureTiles, tileIcon, waystoneArt, type FeatureId } from '../src/core/dashboard';
import { CLASS_ART_BASE, classArt, classArtCss } from '../src/core/class-art';
import { DEFAULT_CONFIG } from '../src/core/config';
import {
  formatApprox,
  formatClock,
  formatDuration,
  formatXp,
  parseSessionLine,
  SessionLog,
  xpAtLevel,
  xpMultiplier,
  xpToNext,
  zoneKind,
} from '../src/core/session';

const DAY = '2026/12/18';
const PID = 4242;
const MIN = 60_000;
const HOUR = 60 * MIN;

/** A Client.txt line at a time of day (local time, like the game writes). */
function line(time: string, body: string, opts: { pid?: number; level?: string; day?: string } = {}): string {
  return `${opts.day ?? DAY} ${time} 123456 cff945b9 [${opts.level ?? 'INFO'} Client ${opts.pid ?? PID}] ${body}`;
}
const opening = (time: string, day = DAY) => `${day} ${time} ***** LOG FILE OPENING *****`;
const area = (time: string, id: string, level: number, seed: number | string, scene: string, pid?: number, day?: string) => [
  line(time, `Generating level ${level} area "${id}" with seed ${seed}`, { level: 'DEBUG', pid, day }),
  line(time, `[SCENE] Set Source [${scene}]`, { pid, day }),
];
const at = (time: string, day = DAY) => {
  const [y, mo, d] = day.split('/').map(Number);
  const [h, mi, s] = time.split(':').map(Number);
  return new Date(y!, mo! - 1, d!, h!, mi!, s!).getTime();
};

function logOf(lines: string[]): SessionLog {
  const log = new SessionLog();
  for (const l of lines) log.addLine(l);
  return log;
}

describe('Client.txt lines for the session tracker', () => {
  it('reads the lines it needs, with time and process id', () => {
    expect(parseSessionLine(opening('14:00:00'))).toEqual({ time: at('14:00:00'), event: { type: 'open' } });
    expect(parseSessionLine(line('14:05:40', 'Generating level 79 area "MapSavannah" with seed 2831', { level: 'DEBUG' }))).toEqual({
      time: at('14:05:40'),
      pid: PID,
      event: { type: 'area', areaId: 'MapSavannah', areaLevel: 79, seed: '2831' },
    });
    expect(parseSessionLine(line('14:05:41', '[SCENE] Set Source [Savannah]'))?.event).toEqual({ type: 'scene', name: 'Savannah' });
    expect(parseSessionLine(line('14:20:02', ': Trapwright (Infiltrator) is now level 87'))?.event).toEqual({
      type: 'level',
      character: 'Trapwright',
      characterClass: 'Infiltrator',
      level: 87,
    });
    expect(parseSessionLine(line('14:20:02', ': Exile (Acolyte of Chayula) is now level 12\r'))?.event).toMatchObject({
      characterClass: 'Acolyte of Chayula',
      level: 12,
    });
    expect(parseSessionLine(line('14:31:09', ': Trapwright has been slain.'))?.event).toEqual({ type: 'slain', character: 'Trapwright' });
    expect(parseSessionLine(line('14:40:00', ': AFK mode is now ON. Autoreply "This player is AFK."'))?.event).toEqual({ type: 'afk', on: true });
    expect(parseSessionLine(line('14:50:00', ': AFK mode is now OFF.'))?.event).toEqual({ type: 'afk', on: false });
    expect(parseSessionLine(line('16:00:00', 'Closing game gracefully'))?.event).toEqual({ type: 'close' });
    expect(parseSessionLine(line('16:00:00', '[WINDOW] Lost focus'))?.event).toEqual({ type: 'line' });
  });

  it("doesn't take chat for a level-up or a death", () => {
    expect(parseSessionLine(line('14:00:00', '$Trader: Someone (Witch) is now level 90'))?.event).toEqual({ type: 'line' });
    expect(parseSessionLine(line('14:00:00', '@From Trader: : Trapwright has been slain.'))?.event).toEqual({ type: 'line' });
    expect(parseSessionLine(line('14:00:00', '#Global: : AFK mode is now ON'))?.event).toEqual({ type: 'line' });
  });

  it('skips a line cut in half and blank lines', () => {
    expect(parseSessionLine('ent] : Trapwright (Infiltrator) is now level 87')).toBeNull();
    expect(parseSessionLine('')).toBeNull();
  });

  it('sorts area ids into maps, hideouts, towns and the campaign', () => {
    expect(zoneKind('MapSavannah')).toBe('map');
    expect(zoneKind('HideoutFelled')).toBe('hideout');
    expect(zoneKind('G1_town')).toBe('town');
    expect(zoneKind('G1_2')).toBe('campaign');
    expect(zoneKind('C_G2_9_2_')).toBe('campaign');
    expect(zoneKind('P2_1')).toBe('campaign');
    expect(zoneKind('G6_town')).toBe('town');
    expect(zoneKind('Abyss_Depths1')).toBe('other');
    expect(zoneKind('SanctumFoyer_1_1')).toBe('other');
    // An Expedition logbook is a map; a boss arena inside it is part of it.
    expect(zoneKind('ExpeditionLogBook_Tropical')).toBe('map');
    expect(zoneKind('ExpeditionSubArea_MedvedBoss')).toBe('other');
  });
});

describe('experience table', () => {
  it('has the client data, level 34 included', () => {
    expect(xpAtLevel(1)).toBe(0);
    expect(xpAtLevel(2)).toBe(525);
    expect(xpAtLevel(34)).toBe(8348398);
    expect(xpAtLevel(100)).toBe(4250334444);
    for (let l = 1; l < 100; l++) expect(xpToNext(l)).toBeGreaterThan(xpToNext(l - 1 || 1) - 1);
    expect(xpToNext(100)).toBe(0);
  });

  it('works out the campaign experience penalty', () => {
    expect(xpMultiplier(30, 30)).toBe(1);
    // The safe zone is 4 levels at level 30.
    expect(xpMultiplier(30, 34)).toBe(1);
    expect(xpMultiplier(30, 35)).toBeLessThan(1);
    expect(xpMultiplier(30, 35)).toBeGreaterThan(0.9);
    expect(xpMultiplier(40, 20)).toBeLessThan(0.2);
    expect(xpMultiplier(1, 70)).toBe(0.01);
  });
});

describe('play session stats', () => {
  /** A session: hideout, two maps (one entered twice), a death, AFK, two level-ups. */
  const session = [
    opening('14:00:00'),
    line('14:00:08', 'Connected to wdc.login.pathofexile2.com in 16ms.'),
    line('14:00:10', '[SCENE] Set Source [(unknown)]'),
    ...area('14:01:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
    line('14:01:30', ': Trapwright (Infiltrator) is now level 86'),
    ...area('14:05:00', 'MapSavannah', 79, 111, 'Savannah'),
    line('14:09:00', ': Trapwright has been slain.'),
    ...area('14:10:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
    ...area('14:12:00', 'MapSavannah', 79, 111, 'Savannah'),
    ...area('14:15:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
    line('14:20:00', ': AFK mode is now ON. Autoreply "This player is AFK."'),
    line('14:30:00', ': AFK mode is now OFF.'),
    ...area('14:31:00', 'MapCrimsonShores', 80, 222, 'Crimson Shores'),
    line('15:01:30', ': Trapwright (Infiltrator) is now level 87'),
  ];

  it('counts time played, active time, AFK, zones, maps and deaths', () => {
    const snap = logOf(session).snapshot({ now: at('15:10:00'), running: true });
    const s = snap.session!;
    expect(snap.running).toBe(true);
    expect(s.start).toBe(at('14:00:00'));
    expect(s.partial).toBe(false);
    expect(s.durationMs).toBe(70 * MIN);
    // In zones from 14:01 to 15:10 (69 min), less 10 min AFK.
    expect(s.activeMs).toBe(59 * MIN);
    expect(s.afkMs).toBe(10 * MIN);
    expect(s.afkNow).toBe(false);
    expect(s.zones.map).toBe((5 + 3 + 39) * MIN);
    expect(s.zones.hideout).toBe((4 + 2 + 16) * MIN);
    expect(s.deaths).toBe(1);
    expect(s.maps.map((m) => [m.name, m.areaLevel, m.ms / MIN, m.deaths, m.current])).toEqual([
      ['Crimson Shores', 80, 39, 0, true],
      ['Savannah', 79, 8, 1, false],
    ]);
    expect(s.avgMapMs).toBe(8 * MIN);
    expect(s.mapsPerHour).toBeCloseTo(2 / (59 / 60));
    expect(s.zone).toMatchObject({ name: 'Crimson Shores', kind: 'map', areaLevel: 80, since: at('14:31:00') });
  });

  it('measures experience per hour between level-ups and estimates the rest', () => {
    const c = logOf(session).snapshot({ now: at('15:10:00'), running: true }).character!;
    expect(c).toMatchObject({ name: 'Trapwright', characterClass: 'Infiltrator', level: 87, auto: true, startLevel: 85, levelsGained: 2 });
    expect(c.levelUps.map((l) => l.level)).toEqual([87, 86]);
    // 86 -> 87 took 14:01:30 to 15:01:30 less 10 min AFK.
    expect(c.levelUps[0]!.tookMs).toBe(50 * MIN);
    expect(c.levelUps[1]!.tookMs).toBeUndefined();
    expect(c.rateLevels).toBe(1);
    expect(c.xpPerHour).toBeCloseTo(xpToNext(86) / (50 / 60));
    // 8.5 active minutes since 87 at that rate.
    const gained = (c.xpPerHour! * 8.5) / 60;
    expect(c.progress).toBeCloseTo(gained / xpToNext(87));
    expect(c.nextLevelMs).toBeCloseTo(((xpToNext(87) - gained) / c.xpPerHour!) * HOUR);
    expect(c.sessionXp).toBeGreaterThan(xpToNext(86));
  });

  it('gives no estimate when far more time passed than a level takes', () => {
    const log = logOf([
      ...session,
      opening('10:00:00', '2026/12/19'),
      ...area('10:01:00', 'MapPort', 79, 9, 'Port', undefined, '2026/12/19'),
    ]);
    // 8.5 min after 87 on the first day, then four hours the next: a level takes 50 min.
    const c = log.snapshot({ now: at('14:01:00', '2026/12/19'), running: true }).character!;
    expect(c.levelMs! / MIN).toBeCloseTo((50 * xpToNext(87)) / xpToNext(86));
    expect(c.sinceLevelMs).toBeCloseTo(240 * MIN);
    expect(c.stale).toBe(true);
    expect(c.progress).toBeUndefined();
    expect(c.sessionXp).toBeUndefined();
  });

  it('follows the player, not a party member who also levels', () => {
    const log = logOf([
      ...session,
      line('15:02:00', ': PartyPal (Witch) is now level 40'),
    ]);
    expect(log.snapshot({ now: at('15:10:00'), running: true }).character?.name).toBe('Trapwright');
    const picked = log.snapshot({ now: at('15:10:00'), running: true, character: 'PartyPal' }).character!;
    expect(picked).toMatchObject({ name: 'PartyPal', level: 40, auto: false });
    expect(picked.xpPerHour).toBeUndefined();
    expect(log.snapshot({ now: at('15:10:00'), running: true }).characters.map((c) => c.name)).toEqual(['PartyPal', 'Trapwright']);
  });

  it('guesses the character from zone levels when nobody levelled this session', () => {
    const history = [
      opening('10:00:00', '2026/12/15'),
      ...area('10:01:00', 'MapSavannah', 79, 5, 'Savannah', undefined, '2026/12/15'),
      ...[84, 85, 86, 87].map((l, i) => line(`1${i}:30:00`, `: Trapwright (Infiltrator) is now level ${l}`, { day: '2026/12/15' })),
      opening('20:00:00', '2026/12/16'),
      ...area('20:01:00', 'G3_1', 55, 6, 'Sandswept Marsh', undefined, '2026/12/16'),
      ...[58, 59, 60, 61].map((l, i) => line(`20:${i}5:00`, `: Duskwalker (Shadow) is now level ${l}`, { day: '2026/12/16' })),
    ];
    // A party member who levelled once doesn't count, even at a closer level.
    history.push(line('20:40:00', ': Thornvale (Infernalist) is now level 84', { day: '2026/12/16' }));
    const mapping = logOf([...history, opening('13:00:00'), ...area('13:01:00', 'HideoutCanal', 65, 1, 'Canal Hideout'), ...area('13:05:00', 'MapPort', 79, 7, 'Port')]);
    expect(mapping.snapshot({ now: at('13:30:00'), running: true }).character).toMatchObject({ name: 'Trapwright', guessed: true, auto: true });
    const campaign = logOf([...history, opening('13:00:00'), ...area('13:01:00', 'G3_2', 58, 8, 'Jungle Ruins')]);
    expect(campaign.snapshot({ now: at('13:30:00'), running: true }).character).toMatchObject({ name: 'Duskwalker', guessed: true });
    // A level-up this session settles it.
    const levelled = logOf([...history, opening('13:00:00'), ...area('13:05:00', 'MapPort', 79, 7, 'Port'), line('13:20:00', ': Duskwalker (Shadow) is now level 62')]);
    expect(levelled.snapshot({ now: at('13:30:00'), running: true }).character?.guessed).toBeUndefined();
  });

  it('shows the last session once the game is closed', () => {
    const snap = logOf([...session, line('15:20:00', 'Closing game gracefully'), line('15:20:01', '[JOB] shutdown')]).snapshot({
      now: at('18:00:00'),
      running: true, // a closed session never runs again
    });
    expect(snap.running).toBe(false);
    expect(snap.session!.end).toBe(at('15:20:00'));
    expect(snap.session!.durationMs).toBe(80 * MIN);
    expect(snap.session!.zone).toBeUndefined();
    expect(snap.session!.maps.every((m) => !m.current)).toBe(true);
  });

  it('starts a new session when the game is launched again, and adds up the day', () => {
    const log = logOf([
      ...session,
      opening('17:00:00'),
      ...area('17:01:00', 'HideoutFelled', 65, 1, 'Felled Hideout', 5555),
    ]);
    expect(log.sessions).toHaveLength(2);
    expect(log.sessions[0]!.last).toBe(at('15:01:30'));
    const snap = log.snapshot({ now: at('17:30:00'), running: true });
    expect(snap.session!.start).toBe(at('17:00:00'));
    expect(snap.session!.maps).toHaveLength(0);
    expect(snap.character!.levelsGained).toBe(0);
    expect(snap.character!.startLevel).toBe(87);
    expect(snap.today).toEqual({ playedMs: (61.5 + 30) * MIN, maps: 2, levels: 2 });
  });

  it('treats a new process id as a restart even without the opening line', () => {
    const log = logOf([...area('10:00:00', 'G1_town', 15, 1, 'Clearfell Encampment', 1), ...area('11:00:00', 'G1_town', 15, 1, 'Clearfell Encampment', 2)]);
    expect(log.sessions).toHaveLength(2);
    expect(log.sessions[0]!.partial).toBe(true);
  });

  it('counts from "New session" when it was pressed during this game session', () => {
    const log = logOf(session);
    const snap = log.snapshot({ now: at('15:10:00'), running: true, resetAt: at('14:30:00') });
    expect(snap.session).toMatchObject({ reset: true, start: at('14:30:00'), gameStart: at('14:00:00'), durationMs: 40 * MIN, deaths: 0 });
    expect(snap.session!.maps.map((m) => m.name)).toEqual(['Crimson Shores']);
    expect(snap.character).toMatchObject({ startLevel: 86, levelsGained: 1 });
    // A reset from an earlier game session doesn't apply.
    expect(log.snapshot({ now: at('15:10:00'), running: true, resetAt: at('09:00:00') }).session!.reset).toBe(false);
  });

  it('marks AFK that is still on, and stops the clock when the game is not running', () => {
    const log = logOf([...session, line('15:05:00', ': AFK mode is now ON. Autoreply "This player is AFK."')]);
    const live = log.snapshot({ now: at('15:10:00'), running: true }).session!;
    expect(live.afkNow).toBe(true);
    expect(live.afkMs).toBe(15 * MIN);
    const crashed = log.snapshot({ now: at('15:10:00'), running: false });
    expect(crashed.running).toBe(false);
    expect(crashed.session!.end).toBe(at('15:05:00'));
  });

  it('shows the campaign experience penalty in campaign zones', () => {
    const log = logOf([
      opening('10:00:00'),
      ...area('10:01:00', 'G1_2', 2, 99, 'Clearfell'),
      line('10:02:00', ': Exile (Warrior) is now level 20'),
    ]);
    const zone = log.snapshot({ now: at('10:03:00'), running: true }).session!.zone!;
    expect(zone.kind).toBe('campaign');
    expect(zone.xpPercent).toBeLessThan(30);
  });

  it('has nothing to show for an empty log', () => {
    const snap = new SessionLog().snapshot({ now: at('10:00:00'), running: true });
    expect(snap).toMatchObject({ running: false, session: null, character: null, characters: [] });
  });
});

describe('dashboard formats', () => {
  it('writes durations, clocks and experience', () => {
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(6 * MIN + 10_000)).toBe('6m 10s');
    expect(formatDuration(HOUR + 42 * MIN)).toBe('1h 42m');
    expect(formatClock(HOUR + 42 * MIN + 13_000)).toBe('1:42:13');
    expect(formatClock(6 * MIN + 5000)).toBe('6:05');
    expect(formatXp(48_234_000)).toBe('48.2M');
    expect(formatXp(1_234_000_000)).toBe('1.23B');
    expect(formatXp(950_400)).toBe('950K');
    expect(formatXp(512)).toBe('512');
    expect(formatApprox(45 * MIN + 20_000)).toBe('45m');
    expect(formatApprox(HOUR + 9 * MIN)).toBe('1h 09m');
    expect(formatApprox(10_000)).toBe('under a minute');
  });
});

describe('dashboard feature tiles', () => {
  it('lists the apps and the settings pages, and greys out what has no launcher', () => {
    const launchable = new Set<FeatureId>(['filterDesigner', 'moneyGuides', 'sales', 'appearance']);
    const tiles = featureTiles(DEFAULT_CONFIG.hotkeys, { launchable });
    expect(tiles.map((t) => [t.group, t.name, t.key])).toEqual([
      ['app', 'Trade market', ''],
      ['app', 'Path of Building', ''],
      ['app', 'Currency exchange', 'F9'],
      ['app', 'Valuable bases', ''],
      ['app', 'Loot filter designer', 'Ctrl+F'],
      ['app', 'Money making guides', 'Ctrl+O'],
      ['app', 'My sales', ''],
      ['app', 'Map history', ''],
      ['settings', 'Keybinds', ''],
      ['settings', 'Overlay appearance', ''],
      ['settings', 'General', ''],
    ]);
    expect(tiles.find((t) => t.id === 'currencyExchange')?.unavailable).toBe(true);
    // The Trade market and the Path of Building page are still being built, and say so (only they).
    expect(tiles.filter((t) => t.wip).map((t) => t.id)).toEqual(['tradeMarket', 'pathOfBuilding']);
    // The Map history and the settings pages are drawn by the dashboard itself: never greyed.
    expect(tiles.find((t) => t.id === 'maps')?.unavailable).toBeUndefined();
    expect(tiles.find((t) => t.id === 'keybinds')?.unavailable).toBeUndefined();
    expect(tiles.find((t) => t.id === 'general')?.unavailable).toBeUndefined();
    expect(featureTiles({ ...DEFAULT_CONFIG.hotkeys, currencyExchange: '' }, { launchable }).find((t) => t.id === 'currencyExchange')?.key).toBe('');
  });

  it('has an icon of its own for each tile and the Dashboard button', () => {
    const tiles = featureTiles(DEFAULT_CONFIG.hotkeys, { launchable: new Set() });
    const icons = [tileIcon('home'), ...tiles.map((t) => tileIcon(t.id))];
    const digests = icons.map((icon) => {
      const png = readFileSync(join(__dirname, '../src/renderer/dashboard', icon));
      expect(png.subarray(1, 4).toString(), icon).toBe('PNG');
      return createHash('sha1').update(png).digest('hex');
    });
    expect(new Set(digests).size).toBe(tiles.length + 1);
  });

  it("shows each page's own icon in its heading, and the logo on the main window", () => {
    const pages: Record<string, FeatureId> = {
      'appearance': 'appearance',
      'base-values': 'baseValues',
      'currency-exchange': 'currencyExchange',
      'filter-designer': 'filterDesigner',
      'money-guides': 'moneyGuides',
      'pob': 'pathOfBuilding',
      'sales': 'sales',
      'trade-market': 'tradeMarket',
    };
    const mark = (page: string) =>
      /<img class="brand-mark" src="([^"]+)"/.exec(readFileSync(join(__dirname, '../src/renderer', page, 'index.html'), 'utf8'))?.[1];
    for (const [page, id] of Object.entries(pages)) expect(mark(page), page).toBe(`../dashboard/${tileIcon(id)}`);
    expect(mark('dashboard')).toBe('icons/logo.png');
  });

  it('draws each map with its waystone', () => {
    expect(waystoneArt(80)).toBe('waystone-16');
    expect(waystoneArt(65)).toBe('waystone-1');
    expect(waystoneArt(72)).toBe('waystone-8');
    expect(waystoneArt(83)).toBe('waystone-16');
    expect(waystoneArt(40)).toBe('waystone-1');
    const ids = dashboardArtIds();
    expect(ids).toHaveLength(16);
    expect(ids[0]).toBe('waystone-1');
    expect(ids[15]).toBe('waystone-16');
  });
});

describe('class art', () => {
  it('finds the painting for every class and ascendancy the log names', () => {
    expect(classArt('Infiltrator')).toEqual({ url: `${CLASS_ART_BASE}background-shadow.webp`, cols: 2, rows: 2, col: 0, row: 1 });
    expect(classArt('Shadow')).toMatchObject({ col: 0, row: 0 });
    expect(classArt(' gemling legionnaire ')?.url).toBe(`${CLASS_ART_BASE}background-mercenary.webp`);
    // The witch sheet is three cells wide.
    expect(classArt('Lich')).toMatchObject({ cols: 3, rows: 2, col: 0, row: 1 });
    expect(classArt('Abyssal Lich')).toMatchObject({ col: 1, row: 1 });
    expect(classArt('Blood Mage')).toMatchObject({ col: 2, row: 0 });
    for (const name of ['Master at Arms', 'Spirit Walker', 'Oracle', 'Disciple of Varashta', 'Acolyte of Chayula', 'Smith of Kitava']) {
      expect(classArt(name), name).toBeDefined();
    }
    expect(classArt('Marauder')).toBeUndefined();
    expect(classArt(undefined)).toBeUndefined();
  });

  it('crops a sheet to one cell with CSS', () => {
    expect(classArtCss(classArt('Infiltrator')!)).toEqual({ size: '200% 200%', position: '0% 100%' });
    expect(classArtCss(classArt('Abyssal Lich')!)).toEqual({ size: '300% 200%', position: '50% 100%' });
    // Zoomed in on the middle of the bottom-left cell of a 2 x 2 sheet.
    const zoomed = classArtCss(classArt('Infiltrator')!, 1.5);
    expect(zoomed.size).toBe('300% 300%');
    // The cell's middle (25%, 75% of the sheet) lands in the box's middle: offset = 0.5 - 0.25 * 3 = -0.25 box widths.
    expect(zoomed.position).toBe('12.5% 87.5%');
  });
});
