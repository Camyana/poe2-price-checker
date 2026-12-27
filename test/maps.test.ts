import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  buildWatchList,
  byteRange,
  cleanWatchSettings,
  clipItem,
  clockTime,
  DropMatcher,
  dropText,
  findDrops,
  groupDrops,
  hasVideo,
  itemLines,
  MapRunTracker,
  mediaUrl,
  parseClipItem,
  parseMediaUrl,
  RitualReader,
  runEvents,
  runValue,
  totals,
  trimRuns,
  type MapRunRecord,
} from '../src/core/maps';
import { defaultMapsFolder } from '../src/core/maps/folder';
import {
  AV1_RATE,
  av1Quality,
  capMbps,
  chapterFile,
  clipArgs,
  clipMegabytes,
  clipSpan,
  isClipQuality,
  MAX_CLIP_SECONDS,
  clipRange,
  concatList,
  fileStamp,
  footageAt,
  footageLength,
  footageTime,
  footageToDelete,
  joinArgs,
  recordArgs,
  RECORD_PRESETS,
  recordPreset,
  gbPerHour,
  safeName,
  thumbArgs,
  type MapFootage,
} from '../src/core/maps';
import type { OcrLine } from '../src/core/mods/reveal';
import type { MarketCatalog } from '../src/core/pricing/currency-market';
import { DEFAULT_CONFIG, mergeConfig } from '../src/core/config';
import { isFilterTier, LootFilterTier } from '../src/main/filter-tier';

const S = 1000;
const WATCH = ['Divine Orb', 'Simulacrum', 'Orb of Annulment', "Perfect Jeweller's Orb", 'Uncut Skill Gem (Level 20)'];
const VOCAB = [...WATCH, 'Simulacrum Splinter', 'Exalted Orb', 'Perfect Exalted Orb', 'Orb of Augmentation'];

/** Frames every 2 seconds from t = 0, one list of OCR lines each. */
const frames = (...reads: string[][]) => reads.map((lines, i) => ({ time: i * 2 * S, lines }));

describe('drop matcher', () => {
  it('counts a label once while it stays on screen, and two labels as two', () => {
    expect(findDrops(frames(['DIVINE ORB'], ['DIVINE ORB'], ['DIVINE ORB', 'DIVINE ORB'], ['DIVINE ORB']), WATCH, VOCAB)).toEqual([
      { name: 'Divine Orb', count: 1, time: 0 },
      { name: 'Divine Orb', count: 1, time: 4 * S },
    ]);
  });

  it('takes a label back within a few seconds as the same drop, and later as a new one', () => {
    const gap = (n: number) => Array.from({ length: n }, () => [] as string[]);
    // Gone for 8 seconds: the same one.
    expect(findDrops(frames(['SIMULACRUM'], ...gap(3), ['SIMULACRUM']), WATCH, VOCAB)).toHaveLength(1);
    // Gone for 14 seconds: another one.
    expect(findDrops(frames(['SIMULACRUM'], ...gap(6), ['SIMULACRUM']), WATCH, VOCAB)).toHaveLength(2);
  });

  it('skips chat, overlays and other mixed-case text', () => {
    expect(
      findDrops(frames(['Trader: WTS DIVINE ORB 1:1', 'Divine Orb', '#Global: DIVINE ORB', 'divine orb x3']), WATCH, VOCAB),
    ).toEqual([]);
  });

  it('never takes a name inside a sentence, nor a label of that name just before or after it', () => {
    const omen = 'ORB OF ANNULMENT WILL REMOVE ONLY PREFIX MODIFIERS';
    expect(findDrops(frames([omen], ['ORB OF ANNULMENT']), WATCH, VOCAB)).toEqual([]);
    expect(findDrops(frames(['ORB OF ANNULMENT'], [omen]), WATCH, VOCAB)).toEqual([]);
    // Well apart from the sentence, the label is a drop.
    const later = frames([omen], [], [], [], ['ORB OF ANNULMENT']);
    expect(findDrops(later, WATCH, VOCAB)).toEqual([{ name: 'Orb of Annulment', count: 1, time: 8 * S }]);
  });

  it('takes a hovered item as a drop, unless the inventory or a stash is open near it', () => {
    const hovered = ['DIVINE ORB', 'STACK', '• 1/20'];
    expect(findDrops(frames(hovered), WATCH, VOCAB)).toEqual([{ name: 'Divine Orb', count: 1, time: 0 }]);
    expect(findDrops(frames(['DIVINE ORB', 'Stack Size: 1/20']), WATCH, VOCAB)).toEqual([{ name: 'Divine Orb', count: 1, time: 0 }]);
    // The inventory's title in that frame, or the one before or after it.
    expect(findDrops(frames(['INVENTORY', ...hovered]), WATCH, VOCAB)).toEqual([]);
    expect(findDrops(frames(hovered, ['INVENTORY']), WATCH, VOCAB)).toEqual([]);
    expect(findDrops(frames(['STASH'], hovered), WATCH, VOCAB)).toEqual([]);
    // Well after the inventory closed, it's a drop again.
    expect(findDrops(frames(['INVENTORY'], [], [], hovered), WATCH, VOCAB)).toEqual([{ name: 'Divine Orb', count: 1, time: 6 * S }]);
  });

  it('takes a label the cursor half covers, with its tooltip, as the drop even with a panel open', () => {
    // Greenhouse (Dec 19 2026): the Omen of Light's label read as "OMEN OF", its
    // tooltip elsewhere, and an omen's tooltip says "inventory" in its text.
    const watch = [...WATCH, 'Omen of Light'];
    const frame = [
      'ABYSSAL TROVE',
      'OMEN OF',
      'OMEN OF LIGHT',
      'STACK SIZE: 1/10',
      'WHILE THIS ITEM IS ACTIVE IN YOUR INVENTORY YOUR NEXT',
      'ORB OF ANNULMENT WILL REMOVE ONLY DESECRATED MODIFIERS',
      'RIGHT CLICK THIS ITEM IN YOUR INVENTORY TO SET IT TO BE',
    ];
    expect(findDrops(frames(frame), watch, VOCAB)).toEqual([{ name: 'Omen of Light', count: 1, time: 0 }]);
    expect(findDrops(frames(['INVENTORY', ...frame]), watch, VOCAB)).toEqual([{ name: 'Omen of Light', count: 1, time: 0 }]);
    // A piece of another item's label isn't one.
    expect(findDrops(frames(['INVENTORY', 'ORB OF', 'OMEN OF LIGHT', 'STACK SIZE: 1/10']), watch, VOCAB)).toEqual([]);
  });

  it('counts each item once while a tooltip is up', () => {
    // Two labels on the ground, plus a tooltip elsewhere on screen: one counted.
    expect(findDrops(frames(['DIVINE ORB', 'DIVINE ORB', 'ITEM LEVEL: 80']), WATCH, VOCAB)).toEqual([
      { name: 'Divine Orb', count: 1, time: 0 },
    ]);
  });

  it('tells a watched name from a longer item that contains it', () => {
    expect(findDrops(frames(['53X SIMULACRUM SPLINTER']), WATCH, VOCAB)).toEqual([]);
    expect(findDrops(frames(['3X SIMULACRUM SPLINTER', 'SIMULACRUM']), WATCH, VOCAB)).toEqual([{ name: 'Simulacrum', count: 1, time: 0 }]);
  });

  it('reads two labels run together as two items', () => {
    expect(findDrops(frames(['DIVINE ORB EXALTED ORB']), WATCH, VOCAB)).toEqual([{ name: 'Divine Orb', count: 1, time: 0 }]);
  });

  it('forgives small OCR slips in longer names, but never in a number', () => {
    expect(findDrops(frames(['PERFECT JEWELLERS 0RB']), WATCH, VOCAB)).toEqual([{ name: "Perfect Jeweller's Orb", count: 1, time: 0 }]);
    expect(findDrops(frames(['DIVlNE ORB']), WATCH, VOCAB)).toHaveLength(1); // two words, ten letters: one slip allowed
    expect(findDrops(frames(['SIMULACRUN']), WATCH, VOCAB)).toEqual([]); // one word: no slips
    expect(findDrops(frames(['UNCUT SKILL GEM (LEVEL 19)']), WATCH, VOCAB)).toEqual([]);
    expect(findDrops(frames(['UNCUT SKILL GEM (LEVEL 20)']), WATCH, VOCAB)).toHaveLength(1);
  });

  it('ignores the Ritual Favours shop', () => {
    expect(findDrops(frames(['FAVOURS', 'DIVINE ORB', 'TRIBUTE 1200', 'DEFER']), WATCH, VOCAB)).toEqual([]);
  });

  it('judges a frame once a few seconds of later frames are in', () => {
    const m = new DropMatcher(WATCH, VOCAB);
    expect(m.add(0, ['DIVINE ORB'])).toEqual([]);
    expect(m.add(2 * S, ['DIVINE ORB'])).toEqual([]);
    expect(m.add(4 * S, [])).toEqual([{ name: 'Divine Orb', count: 1, time: 0 }]);
    expect(m.add(6 * S, ['SIMULACRUM'])).toEqual([]);
    expect(m.flush()).toEqual([{ name: 'Simulacrum', count: 1, time: 6 * S }]);
    expect(m.watching).toBe(WATCH.length);
  });
});

// ---------------------------------------------------------------- runs

const DAY = '2026/12/18';
const line = (time: string, body: string, pid = 4242) => `${DAY} ${time} 123456 cff945b9 [INFO Client ${pid}] ${body}`;
const area = (time: string, id: string, level: number, seed: number, scene?: string) => [
  line(time, `Generating level ${level} area "${id}" with seed ${seed}`),
  ...(scene ? [line(time, `[SCENE] Set Source [${scene}]`)] : []),
];
const at = (time: string) => new Date(`2026-12-18T${time}`).getTime();

function play(lines: string[]): { tracker: MapRunTracker; finished: MapRunRecord[] } {
  const tracker = new MapRunTracker();
  const finished: MapRunRecord[] = [];
  for (const l of lines) {
    const change = tracker.addLine(l);
    if (change.finished) finished.push(change.finished);
  }
  return { tracker, finished };
}

describe('map runs', () => {
  it('counts the time inside one map across portal trips, and ends it at the next map', () => {
    const { tracker, finished } = play([
      ...area('14:00:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
      ...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'),
      ...area('14:06:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
      ...area('14:08:00', 'MapSavannah', 79, 111, 'Savannah'),
      ...area('14:10:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
      ...area('14:12:00', 'MapCrimsonShores', 80, 222, 'Crimson Shores'),
    ]);
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ name: 'Savannah', areaId: 'MapSavannah', areaLevel: 79, seed: '111', ms: 7 * 60 * S, start: at('14:01:00'), end: at('14:10:00') });
    expect(finished[0]!.open).toBeUndefined();
    expect(tracker.inside).toBe(true);
    expect(tracker.current(at('14:13:00'))).toMatchObject({ name: 'Crimson Shores', ms: 60 * S, open: true });
  });

  it('counts your deaths inside the map, not a party member\'s or one in the hideout', () => {
    const { tracker } = play([
      ...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'),
      line('14:01:30', ': PartyPal has joined the area.'),
      line('14:02:00', ': Trapwright has been slain.'),
      line('14:03:00', ': PartyPal has been slain.'),
      ...area('14:04:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
      line('14:04:30', ': Trapwright has been slain.'),
    ]);
    expect(tracker.current(at('14:05:00'))?.deaths).toBe(1);
  });

  it('keeps an area entered from inside the map in the run, and ends the run for one entered from the hideout', () => {
    const inside = play([...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'), ...area('14:03:00', 'AbyssDepths_1', 80, 5, 'Abyssal Depths')]);
    expect(inside.finished).toEqual([]);
    expect(inside.tracker.inside).toBe(true);
    expect(inside.tracker.current(at('14:04:00'))?.name).toBe('Savannah');
    const after = play([
      ...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'),
      ...area('14:05:00', 'HideoutFelled', 65, 1, 'Felled Hideout'),
      ...area('14:06:00', 'SanctumFoyer', 80, 9, 'Sanctum'),
    ]);
    expect(after.finished.map((r) => r.ms)).toEqual([4 * 60 * S]);
  });

  it('runs an Expedition logbook like a map, its boss arena included', () => {
    // As the game logged Cam's logbook (Dec 20 2026).
    const { tracker, finished } = play([
      ...area('11:06:43', 'HideoutCanal', 65, 1, 'Canal Hideout'),
      ...area('11:09:27', 'ExpeditionLogBook_Tropical', 81, 2335353345, 'Lush Isle'),
      ...area('11:15:00', 'ExpeditionSubArea_MedvedBoss', 81, 7, 'Medved'),
      ...area('11:20:15', 'HideoutCanal', 65, 1, 'Canal Hideout'),
      ...area('11:21:22', 'ExpeditionLogBook_Tropical', 81, 2335353345, 'Lush Isle'),
    ]);
    expect(finished).toEqual([]);
    expect(tracker.inside).toBe(true);
    expect(tracker.current(at('11:22:22'))).toMatchObject({ name: 'Lush Isle', areaId: 'ExpeditionLogBook_Tropical', areaLevel: 81, ms: (10 * 60 + 48 + 60) * S });
  });

  it('ends a run left for too long, and at the last line when the game starts again', () => {
    const idle = play([...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'), ...area('14:05:00', 'HideoutFelled', 65, 1, 'Felled Hideout')]);
    expect(idle.tracker.tick(at('14:10:00'), 10 * 60 * S).finished).toBeUndefined();
    expect(idle.tracker.tick(at('14:16:00'), 10 * 60 * S).finished).toMatchObject({ ms: 4 * 60 * S, end: at('14:05:00') });
    const crash = play([
      ...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'),
      line('14:03:00', 'Something else'),
      `${DAY} 18:00:00 ***** LOG FILE OPENING *****`,
    ]);
    expect(crash.finished.map((r) => r.ms)).toEqual([2 * 60 * S]);
  });

  it('ends a map by hand, and going back into it does not start it again', () => {
    const { tracker } = play([...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah')]);
    expect(tracker.end(at('14:04:00'))).toMatchObject({ name: 'Savannah', ms: 3 * 60 * S, end: at('14:04:00') });
    expect(tracker.end(at('14:05:00'))).toBeUndefined();
    expect(tracker.inside).toBe(false);
    // Back in through a portal, or after a death: still ended.
    for (const l of [...area('14:05:00', 'HideoutFelled', 65, 1, 'Felled Hideout'), ...area('14:06:00', 'MapSavannah', 79, 111, 'Savannah')]) tracker.addLine(l);
    expect(tracker.openId).toBeUndefined();
    // The next map starts as usual; the same map is only ended once.
    const next = area('14:08:00', 'MapBog', 80, 222, 'Bog').map((l) => tracker.addLine(l));
    expect(next.some((c) => c.started)).toBe(true);
    expect(tracker.current(at('14:09:00'))).toMatchObject({ name: 'Bog', ms: 60 * S });
  });

  it('lets go of a run the history already has, after a restart', () => {
    const { tracker } = play([...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'), ...area('14:05:00', 'HideoutFelled', 65, 1, 'Felled Hideout')]);
    tracker.discard();
    expect(tracker.openId).toBeUndefined();
    expect(tracker.tick(at('14:30:00'), 10 * 60 * S).finished).toBeUndefined();
    for (const l of area('14:31:00', 'MapSavannah', 79, 111, 'Savannah')) tracker.addLine(l);
    expect(tracker.openId).toBeUndefined();
  });

  it('takes back the drops and video noted before a restart, when the log shows the same run', () => {
    const { tracker } = play([...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah')]);
    const saved = { ...tracker.current(at('14:02:00'))!, drops: [{ name: 'Divine Orb', count: 1, time: at('14:01:30'), value: 1 }] };
    const footage: MapFootage = { dir: 'D:/v/run', parts: [{ file: 'part01.mkv', start: at('14:01:01'), ms: 50 * S }] };
    expect(tracker.restore({ ...saved, id: 'another run' })).toBe(false);
    expect(tracker.restore({ ...saved, footage })).toBe(true);
    expect(tracker.current(at('14:03:00'))).toMatchObject({ drops: [{ name: 'Divine Orb' }], footage });
    expect(tracker.setClip(0, 'D:/v/Clips/a.mp4')).toBe(true);
    expect(tracker.setClip(3, 'x')).toBe(false);
    expect(tracker.finish(at('14:04:00'))?.drops[0]?.clip).toBe('D:/v/Clips/a.mp4');
  });

  it('notes when you died, levelled up and came back in, for the player', () => {
    const { tracker } = play([
      ...area('14:01:00', 'MapSavannah', 79, 111, 'Savannah'),
      line('14:02:00', ': Trapwright (Infiltrator) is now level 87'),
      line('14:03:00', ': Trapwright has been slain.'),
      ...area('14:03:10', 'HideoutFelled', 65, 1, 'Felled Hideout'),
      line('14:03:20', ': Trapwright (Infiltrator) is now level 88'),
      ...area('14:04:00', 'MapSavannah', 79, 111, 'Savannah'),
    ]);
    const run = tracker.current(at('14:05:00'))!;
    expect(run.levelUps).toEqual([{ time: at('14:02:00'), level: 87 }]);
    expect(run.deathTimes).toEqual([at('14:03:00')]);
    expect(run.returns).toEqual([at('14:04:00')]);
    expect(tracker.setStar(true)).toBe(true);
    expect(tracker.addClip({ time: at('14:04:30'), path: 'D:/Clips/a.mp4' })).toBe(true);
    const done = tracker.finish(at('14:06:00'))!;
    expect(done).toMatchObject({ starred: true, clips: [{ path: 'D:/Clips/a.mp4' }] });
    expect(runEvents(done).map((e) => `${e.kind} ${e.title} ${e.at}`)).toEqual([
      'level Level 87 60',
      'death Died 120',
      'return Back in 180',
      'clip Clip 210',
    ]);
  });
  it('takes the map\'s name from its scene line, not a world map page', () => {
    const { tracker } = play([
      ...area('14:01:00', 'MapSavannah', 79, 111),
      line('14:01:00', '[SCENE] Set Source [Atlas]'),
      line('14:01:01', '[SCENE] Set Source [Savannah]'),
    ]);
    expect(tracker.current(at('14:02:00'))?.name).toBe('Savannah');
    expect(tracker.addDrops([{ name: 'Divine Orb', count: 1, time: at('14:01:30'), value: 1 }])).toBe(true);
    expect(tracker.finish(at('14:03:00'))).toMatchObject({ ms: 2 * 60 * S, drops: [{ name: 'Divine Orb' }] });
  });
});

describe('map player', () => {
  const part = (start: number, ms: number, file = 'p.mkv') => ({ file, start, ms });

  it('places events in the video, where the parts are joined', () => {
    // Two stretches in the map: 0-60 s and 120-150 s of the run; the video is 90 s.
    const parts = [part(1000 * S, 60 * S), part(1120 * S, 30 * S)];
    expect(footageLength(parts)).toBe(90 * S);
    expect(footageTime(parts, 10 * S)).toBe(1010 * S);
    expect(footageTime(parts, 70 * S)).toBe(1130 * S);
    expect(footageTime(parts, 500 * S)).toBe(1150 * S);
    expect(footageTime([], 5)).toBeUndefined();
    const run: MapRunRecord = {
      id: 'r', areaId: 'MapSavannah', name: 'Savannah', areaLevel: 79, seed: '1', start: 1000 * S, end: 1150 * S, ms: 90 * S, deaths: 1,
      drops: [{ name: 'Divine Orb', count: 2, time: 1130 * S, value: 1, clip: 'D:/c.mp4' }, { name: 'Simulacrum', count: 1, time: 1010 * S }],
      deathTimes: [1040 * S],
      footage: { dir: 'D:/v', parts, video: 'v.mp4' },
    };
    expect(runEvents(run)).toEqual([
      { kind: 'drop', time: 1010 * S, at: 10, title: 'Simulacrum', index: 1 },
      { kind: 'death', time: 1040 * S, at: 40, title: 'Died' },
      { kind: 'drop', time: 1130 * S, at: 70, title: '2\u00d7 Divine Orb', value: 2, index: 0, clip: 'D:/c.mp4' },
    ]);
    expect(hasVideo(run)).toBe(true);
    expect(hasVideo({ ...run, open: true })).toBe(false);
    expect(hasVideo({ ...run, footage: { ...run.footage!, deleted: true } })).toBe(false);
  });

  it('writes times like a player', () => {
    expect(clockTime(0)).toBe('0:00');
    expect(clockTime(247.9)).toBe('4:07');
    expect(clockTime(3729)).toBe('1:02:09');
  });

  it('gives each video, clip and thumbnail an address, and reads only its own', () => {
    const id = '1734600000000-MapSavannah-111';
    expect(mediaUrl('video', id)).toBe('poe2pc-media://video/1734600000000-MapSavannah-111');
    expect(mediaUrl('thumb', id, clipItem('drop', 3), '5')).toBe('poe2pc-media://thumb/1734600000000-MapSavannah-111/d3?v=5');
    expect(parseMediaUrl(mediaUrl('clip', id, 'c0'))).toEqual({ kind: 'clip', runId: id, item: 'c0' });
    expect(parseMediaUrl(mediaUrl('thumb', 'a/b c', undefined, '2'))).toEqual({ kind: 'thumb', runId: 'a/b c' });
    expect(parseMediaUrl('poe2pc-media://file/x')).toBeUndefined();
    // The id is looked up in the history, never used as a path.
    expect(parseMediaUrl('poe2pc-media://video/x/../../etc')).toEqual({ kind: 'video', runId: 'etc' });
    expect(parseMediaUrl('poe2pc-media://video/x/d1/more')).toBeUndefined();
    expect(parseMediaUrl('poe2pc-media://clip/x/z9')).toBeUndefined();
    expect(parseMediaUrl('https://video/x')).toBeUndefined();
    expect(parseClipItem('d12')).toEqual({ kind: 'drop', index: 12 });
    expect(parseClipItem('x1')).toBeUndefined();
  });

  it('answers a video seek with the bytes asked for', () => {
    expect(byteRange(undefined, 1000)).toBeUndefined();
    expect(byteRange('bytes=0-', 1000)).toEqual({ start: 0, end: 999 });
    expect(byteRange('bytes=100-199', 1000)).toEqual({ start: 100, end: 199 });
    expect(byteRange('bytes=900-5000', 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange('bytes=-200', 1000)).toEqual({ start: 800, end: 999 });
    expect(byteRange('bytes=1000-', 1000)).toBe('unsatisfiable');
    expect(byteRange('bytes=0-1,5-9', 1000)).toBeUndefined();
  });
});
// ---------------------------------------------------------------- history

const CATALOG: MarketCatalog = {
  primary: 'divine',
  rates: { exalted: 300, chaos: 20 },
  items: [
    { id: 'divine', name: 'Divine Orb', type: 'Currency', value: 1 },
    { id: 'annul', name: 'Orb of Annulment', type: 'Currency', value: 0.2 },
    { id: 'exalted', name: 'Exalted Orb', type: 'Currency', value: 1 / 300 },
    { id: 'simulacrum', name: 'Simulacrum', type: 'Fragments', value: 2.5 },
    { id: 'splinter', name: 'Simulacrum Splinter', type: 'Fragments', value: 0.02 },
    { id: 'uncut-20', name: 'Uncut Skill Gem (Level 20)', type: 'UncutGems', value: 4 },
  ],
};

describe('watch list', () => {
  it('watches every exchange item worth the minimum, most valuable first, plus the extra names', () => {
    const list = buildWatchList(CATALOG, { minValue: 1, minUnit: 'divine', extraItems: ["Kulemak's Invitation", 'orb of annulment'] }, 5);
    expect(list.items).toEqual(['Simulacrum', 'Divine Orb', "Kulemak's Invitation", 'Orb of Annulment']);
    expect(list.vocabulary).toContain('Simulacrum Splinter');
    expect(list.values['Simulacrum']).toBe(2.5);
    expect(list.rates).toEqual({ primary: 'divine', rates: { exalted: 300, chaos: 20 } });
    expect(list.at).toBe(5);
    // 60 exalted is 0.2 divine at these rates.
    expect(buildWatchList(CATALOG, { minValue: 60, minUnit: 'exalted', extraItems: [] }, 0).items).toEqual(['Simulacrum', 'Divine Orb', 'Orb of Annulment']);
  });

  it("watches the loot filter's S tier too, in the exchange's spelling and without repeats", () => {
    const list = buildWatchList(
      CATALOG,
      { minValue: 2, minUnit: 'divine', extraItems: ['Divine Orb'], filterItems: ['divine orb', 'Simulacrum', 'Omen of Light', 'orb of annulment'] },
      0,
    );
    expect(list.items).toEqual(['Simulacrum', 'Divine Orb', 'Omen of Light', 'Orb of Annulment']);
  });

  it('checks settings from a page or the settings file', () => {
    const fallback = { minValue: 1, minUnit: 'divine' as const, extraItems: [] };
    expect(cleanWatchSettings({ minValue: 50, minUnit: 'exalted', extraItems: ['Divine Orb', 3, ' divine orb ', ''] }, fallback)).toEqual({
      minValue: 50,
      minUnit: 'exalted',
      extraItems: ['Divine Orb'],
    });
    expect(cleanWatchSettings({ minValue: -1, minUnit: 'mirror' }, fallback)).toEqual(fallback);
    expect(itemLines("Divine Orb\n\n  Kulemak's   Invitation \nab\r\nDIVINE ORB")).toEqual(['Divine Orb', "Kulemak's Invitation"]);
  });

  it('is off until set up, and keeps its settings through the settings file', () => {
    expect(DEFAULT_CONFIG.maps.enabled).toBe(false);
    expect(DEFAULT_CONFIG.maps.setUp).toBe(false);
    const merged = mergeConfig({ maps: { enabled: true, extraItems: ['Divine Orb'], readSeconds: 'fast' } });
    expect(merged.maps).toMatchObject({ enabled: true, extraItems: ['Divine Orb'], readSeconds: 2, minUnit: 'divine' });
    // Settings from before the S tier link take it on.
    expect(merged.maps.filterTier).toBe(true);
  });
});

describe("the loot filter's S tier", () => {
  const dir = mkdtempSync(join(tmpdir(), 'poe2pc-tier-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const filter = (s: string) => `Show # $type->currency $tier->s !apex_stier\n\tClass == "Stackable Currency"\n\tBaseType == ${s}\n\tSetFontSize 45\n`;

  it('reads the filter picked in the game, again only once it is saved', () => {
    let picked: string | undefined;
    const tier = new LootFilterTier(() => picked, () => dir);
    expect(tier.read()).toEqual({ problem: 'No loot filter is picked in the game.' });
    picked = 'Mine.filter';
    expect(tier.read()).toEqual({ problem: 'Mine was not found.' });

    const path = join(dir, 'Mine.filter');
    writeFileSync(path, filter('"Divine Orb"'));
    const first = tier.read();
    expect(first).toMatchObject({ name: 'Mine', items: ['Divine Orb'] });
    expect(tier.read()).toBe(first);

    writeFileSync(path, filter('"Divine Orb" "Mirror of Kalandra"'));
    utimesSync(path, new Date(), new Date(Date.now() + 5000));
    const second = tier.read();
    expect(second).toMatchObject({ name: 'Mine', items: ['Divine Orb', 'Mirror of Kalandra'] });
    expect(isFilterTier(second) && isFilterTier(first) && second.stamp !== first.stamp).toBe(true);
  });
});

describe('map footage', () => {
  const parts = [
    { file: 'part01.mkv', start: 1000 * S, ms: 60 * S },
    // 2 minutes in the hideout between the parts.
    { file: 'part02.mkv', start: 1180 * S, ms: 30 * S },
  ];

  it('finds a moment in the parts and in the joined video, which leaves out the time away', () => {
    expect(footageAt(parts, 1010 * S)).toEqual({ part: 0, inPart: 10 * S, inVideo: 10 * S });
    expect(footageAt(parts, 1190 * S)).toEqual({ part: 1, inPart: 10 * S, inVideo: 70 * S });
    // In the hideout: where recording picked up again.
    expect(footageAt(parts, 1100 * S)).toEqual({ part: 1, inPart: 0, inVideo: 60 * S });
    expect(footageAt(parts, 2000 * S)).toEqual({ part: 1, inPart: 30 * S, inVideo: 90 * S });
    // A part still being recorded has no length yet.
    expect(footageAt([{ file: 'a', start: 0, ms: 0 }], 500 * S)).toEqual({ part: 0, inPart: 500 * S, inVideo: 500 * S });
    expect(footageAt([], 0)).toBeUndefined();
  });

  it('cuts a clip from before the moment, kept inside the video', () => {
    expect(clipRange(70 * S, 20 * S, 30 * S, 90 * S)).toEqual({ from: 50, seconds: 30 });
    expect(clipRange(5 * S, 20 * S, 30 * S, 90 * S)).toEqual({ from: 0, seconds: 30 });
    expect(clipRange(88 * S, 20 * S, 30 * S, 90 * S)).toEqual({ from: 60, seconds: 30 });
    expect(clipRange(10 * S, 20 * S, 30 * S, 12 * S)).toEqual({ from: 0, seconds: 12 });
    expect(clipRange(100 * S, 20 * S, 30 * S)).toEqual({ from: 80, seconds: 30 });
  });

  it('offers three recording qualities, Balanced being the defaults', () => {
    expect(recordPreset(DEFAULT_CONFIG.maps.quality, DEFAULT_CONFIG.maps.maxMbps)).toBe('balanced');
    expect(recordPreset(20, 40)).toBe('high');
    expect(recordPreset(23, 40)).toBeUndefined();
    expect(RECORD_PRESETS.map((p) => gbPerHour(p.maxMbps))).toEqual([18, 9, 4.5]);
    expect(gbPerHour(0)).toBeUndefined();
  });
  it('records the game window with its sound, and joins and cuts without encoding again', () => {
    const args = recordArgs({ hwnd: '30938188', fps: 60, encoder: 'h264_nvenc', quality: 23, maxMbps: 20, audio: true, out: 'D:/v/part01.mkv' });
    expect(args.join(' ')).toContain('-f s16le -ar 48000 -ac 2 -i pipe:0');
    // A quarter over the frame rate, not double: fewer frames copied while the game runs.
    expect(args).toContain('gfxcapture=hwnd=30938188:max_framerate=75:capture_cursor=1,fps=60[v]');
    expect(args.join(' ')).toContain('-c:v h264_nvenc -preset p5 -tune hq -rc vbr -cq 23 -b:v 0 -maxrate 20M -bufsize 40M');
    // Half a second of frames held to line up the sound, not ffmpeg's 10 s (gigabytes at 1440p).
    expect(args.join(' ')).toContain('-g 120 -c:a aac -b:a 160k -shortest -shortest_buf_duration 0.5 -f matroska D:/v/part01.mkv');
    const quiet = recordArgs({ hwnd: '1', fps: 30, encoder: 'libx264', quality: 23, audio: false, out: 'p.mkv' });
    expect(quiet).not.toContain('pipe:0');
    expect(quiet).toContain('gfxcapture=hwnd=1:max_framerate=38:capture_cursor=1,hwdownload,format=bgra,fps=30[v]');
    expect(quiet.join(' ')).not.toContain('aac');
    expect(quiet.join(' ')).not.toContain('maxrate');
    const capped = recordArgs({ hwnd: '1', fps: 60, encoder: 'libx264', quality: 27, maxMbps: 10, audio: false, out: 'p.mkv' });
    expect(capped.join(' ')).toContain('-crf 27 -maxrate 10M -bufsize 20M -pix_fmt yuv420p');
    expect(clipArgs('v.mp4', 50, 30, 'c.mp4').join(' ')).toBe(
      '-hide_banner -loglevel error -y -ss 50.00 -i v.mp4 -t 30.00 -map 0:v -map 0:a? -map_chapters -1 -c copy -movflags +faststart c.mp4',
    );
    expect(joinArgs('l.txt', 'c.txt', 'o.mp4')).toContain('+faststart');
    expect(concatList(['C:\\v\\part01.mkv', "C:\\v\\it's.mkv"])).toBe("file 'C:/v/part01.mkv'\nfile 'C:/v/it'\\''s.mkv'\n");
  });

  it('records AV1 smaller for the same look, and makes its clips H.264', () => {
    const args = recordArgs({ hwnd: '7', fps: 60, encoder: 'av1_nvenc', quality: 23, maxMbps: 20, audio: false, out: 'p.mkv' }).join(' ');
    // The frames stay on the graphics card, as with H.264 on NVENC.
    expect(args).toContain('gfxcapture=hwnd=7:max_framerate=75:capture_cursor=1,fps=60[v]');
    expect(args).toContain(`-c:v av1_nvenc -preset p5 -tune hq -rc vbr -cq ${av1Quality(23)} -b:v 0 -maxrate 15M -bufsize 30M -level 6.0 -g 120`);
    expect(capMbps(20, 'av1')).toBe(Math.round(20 * AV1_RATE));
    expect(capMbps(20, 'h264')).toBe(20);
    expect(capMbps(0, 'av1')).toBe(0);
    // Each preset is smaller in AV1; a better quality is a lower number on both scales.
    for (const p of RECORD_PRESETS) expect(gbPerHour(p.maxMbps, 'av1')!).toBeLessThan(gbPerHour(p.maxMbps)!);
    expect([20, 23, 27].map(av1Quality)).toEqual([22, 27, 34]);
    expect(av1Quality(15)).toBeGreaterThanOrEqual(1);
    expect(av1Quality(35)).toBeLessThanOrEqual(63);
    // A clip of an AV1 video is encoded to H.264, decoded on the graphics card where it can be.
    const clip = clipArgs('v.mp4', 50, 30, 'c.mp4', { encoder: 'h264_nvenc', quality: 23, maxMbps: 20 }).join(' ');
    expect(clip).toBe(
      '-hide_banner -loglevel error -y -hwaccel auto -ss 50.00 -i v.mp4 -t 30.00 -map 0:v -map 0:a? -map_chapters -1 ' +
        '-c:v h264_nvenc -preset p5 -tune hq -rc vbr -cq 23 -b:v 0 -maxrate 20M -bufsize 40M -c:a copy -movflags +faststart c.mp4',
    );
    expect(thumbArgs('v.mp4', -3, 't.jpg').join(' ')).toBe('-hide_banner -loglevel error -y -hwaccel auto -ss 0.00 -i v.mp4 -frames:v 1 -vf scale=320:-2 -q:v 4 t.jpg');
  });

  it('keeps a clip picked on the timeline inside its video', () => {
    expect(clipSpan(42.123, 72.5, 300)).toEqual({ from: 42.12, seconds: 30.38 });
    // Ends picked the wrong way round, past the end, too short or too long.
    expect(clipSpan(80, 50, 300)).toEqual({ from: 50, seconds: 30 });
    expect(clipSpan(290, 400, 300)).toEqual({ from: 290, seconds: 10 });
    expect(clipSpan(300, 300, 300)).toEqual({ from: 299, seconds: 1 });
    expect(clipSpan(-5, 0.2, 300)).toEqual({ from: 0, seconds: 1 });
    expect(clipSpan(10, 5000, 6000)).toEqual({ from: 10, seconds: MAX_CLIP_SECONDS });
  });

  it('saves a clip as recorded, or smaller to share, and says about how big', () => {
    const small = clipArgs('v.mp4', 50, 30, 'c.mp4', { encoder: 'h264_nvenc', quality: 25, maxMbps: 4, height: 720, fps: 30 }).join(' ');
    // Exactly from the start picked, scaled down (never up) and to 30 frames a second.
    expect(small).toContain("-hwaccel auto -ss 50.00 -i v.mp4 -t 30.00 -map 0:v -map 0:a? -map_chapters -1 -vf scale=-2:'min(720,ih)':flags=lanczos,fps=30 -c:v h264_nvenc");
    expect(small).toContain('-cq 25 -b:v 0 -maxrate 4M -bufsize 8M -c:a copy');
    expect(clipArgs('v.mp4', 50, 30, 'c.mp4', { encoder: 'libx264', quality: 23, maxMbps: 12, height: 1080 }).join(' ')).toContain(
      "-vf scale=-2:'min(1080,ih)':flags=lanczos -c:v libx264",
    );
    expect(['original', '1080p60', '720p30'].every(isClipQuality)).toBe(true);
    expect(isClipQuality('4k')).toBe(false);
    expect(clipMegabytes('720p30', 30)).toEqual({ mb: 17, atMost: true });
    // Original: the map video's own rate, 9 GB an hour.
    expect(clipMegabytes('original', 30, 9e9, 3600)).toEqual({ mb: 75, atMost: false });
    expect(clipMegabytes('original', 30)).toBeUndefined();
  });

  it('writes a chapter per drop', () => {
    const text = chapterFile('Savannah (L79)', [{ at: 70 * S, title: 'Divine Orb' }, { at: 70.2 * S, title: '2x Simulacrum' }], 90 * S);
    expect(text).toBe(
      ';FFMETADATA1\ntitle=Savannah (L79)\n' +
        '[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=70200\ntitle=Map start\n' +
        '[CHAPTER]\nTIMEBASE=1/1000\nSTART=70200\nEND=90000\ntitle=2x Simulacrum\n',
    );
    expect(chapterFile('a=b;c', [], 1000)).toContain('title=a\\=b\\;c');
  });

  it('names files Windows takes', () => {
    expect(safeName('Savannah - Divine Orb: "best" <drop>?')).toBe('Savannah - Divine Orb best drop');
    expect(safeName('  ...  ')).toBe('map');
    expect(fileStamp(new Date(2026, 11, 19, 9, 4, 3).getTime())).toBe('2026-12-19 09-04-03');
  });

  it('deletes the oldest map videos past the age and size limits, never an open run', () => {
    const DAY = 86_400_000;
    const run = (id: string, start: number, gb: number, extra: Partial<MapFootage> = {}, open?: boolean) => ({
      id,
      start,
      ...(open ? { open } : {}),
      footage: { dir: id, parts: [], video: `${id}.mp4`, bytes: gb * 1e9, ...extra },
    });
    const now = 100 * DAY;
    const runs = [
      run('old', now - 20 * DAY, 1),
      run('a', now - 5 * DAY, 20),
      run('b', now - 3 * DAY, 20),
      run('c', now - 1 * DAY, 20),
      run('gone', now - 30 * DAY, 5, { deleted: true }),
      run('live', now - 40 * DAY, 5, {}, true),
    ];
    expect(footageToDelete(runs, now, 14, 50e9)).toEqual(['old', 'a']);
    expect(footageToDelete(runs, now, 0, 0)).toEqual([]);
    expect(footageToDelete(runs, now, 0, 100e9)).toEqual([]);
  });
});

/** A Ritual fixture's reads (two a second) as the app would get them reading every `step`th, from `offset`. */
function ritualReads(file: string, step = 1, offset = 0): { time: number; lines: OcrLine[] }[] {
  const fixture = JSON.parse(readFileSync(join(__dirname, 'fixtures/maps', file), 'utf8')) as {
    frames: { t: number; lines: [string, number, number, number, number][] }[];
  };
  return fixture.frames
    .filter((_, i) => i % step === offset)
    .map((f) => ({ time: f.t * S, lines: f.lines.map(([text, x, y, width, height]) => ({ text, x, y, width, height })) }));
}

describe('Ritual favours', () => {
  // Every item named in the fixtures' tooltips, watched, so a wrong match would show.
  const NAMES = [
    'Omen of Dextral Exaltation',
    'Omen of Dextral Crystallisation',
    'Omen of Greater Exaltation',
    'Omen of Whittling',
    'Omen of Amelioration',
    'Omen of Bartering',
    'Omen of Light',
    'Carnage Heart',
    'Hoghunt',
    'Reefsteel Greaves',
    'Whispers of Doom',
    "Doedre's Tenure",
  ];
  const bought = (file: string, step = 1, offset = 0) => {
    const reader = new RitualReader(NAMES);
    return ritualReads(file, step, offset).flatMap((r) => reader.add(r.time, r.lines).map((b) => `${b.name} for ${b.cost}`));
  };
  // From Cam's recordings (Dec 20 2026), checked frame by frame.
  const TRUTH: Record<string, string[]> = {
    // Deferred four items (854 and 290), then bought the 32 omen too cheap to defer.
    'ritual-greenhouse.json': ['Omen of Dextral Exaltation for 32'],
    // Bought the omen (its price read as "2,445k" and then not at all), then deferred
    // 702, rerolled for 760 and bought an item never hovered long enough to read.
    'ritual-wayward-isle.json': ['Omen of Whittling for 1479'],
    // Deferrals and rerolls only.
    'ritual-necropolis.json': [],
    'ritual-blooming-field.json': [],
  };

  it('notes what was bought at two reads a second, the rate while the window is open', () => {
    for (const [file, items] of Object.entries(TRUTH)) expect(bought(file), file).toEqual(items);
  });

  it('never notes an item that was not bought, at any read rate', () => {
    for (const [file, items] of Object.entries(TRUTH)) {
      for (const step of [2, 4]) {
        for (let offset = 0; offset < step; offset++) {
          for (const item of bought(file, step, offset)) expect(items, `${file} every ${step / 2} s +${offset}`).toContain(item);
        }
      }
    }
  });

  it('explains a drop in tribute by deferrals, rerolls and the prices hovered', () => {
    const line = (text: string, x: number, y: number): OcrLine => ({ text, x, y, width: text.length * 12, height: 20 });
    const count = (n: string) => line(`${n} TRIBUTE`, 770, 290);
    const buy = line('OFFER TRIBUTE TO THE KING', 700, 1170);
    const tooltip = (name: string, cost: string) => [line(name.toUpperCase(), 260, 340), line('STACK SIZE: 1/10', 360, 380), line('COST:', 420, 500), line(`${cost}x TRIBUTE`, 370, 530)];
    const reader = new RitualReader(['Omen of Light']);
    const run = (from: number, reads: OcrLine[][]) => reads.flatMap((lines, i) => reader.add((from + i * 0.5) * S, lines));
    // Settles at 2,000; the omen's price is read, the count falls by it.
    expect(run(0, [[count('2,000'), buy], [count('2,000'), buy], [count('2,000'), buy, ...tooltip('Omen of Light', '1,200')]])).toEqual([]);
    expect(run(2, [[count('1,000'), buy], [count('800'), buy], [count('800'), buy]])).toEqual([{ name: 'Omen of Light', cost: 1200, time: 3 * S }]);
    // A reroll explains the next drop: nothing bought.
    const reroll = [line('Reroll to receive new Favours.', 600, 250), line('Cost: 300 Tribute', 640, 280)];
    expect(run(4, [[count('800'), buy, ...reroll], [count('500'), buy], [count('500'), buy]])).toEqual([]);
    // Offering the rest to the King at the end.
    const offer = line('Offer all of your remaining Tribute to be awarded with', 600, 400);
    expect(run(6, [[count('500'), buy, offer], [count('0'), buy], [count('0'), buy]])).toEqual([]);
    expect(reader.open).toBe(true);
    reader.add(8 * S, [line('Divine Orb', 900, 600)]);
    expect(reader.open).toBe(false);
  });
});

describe('map history sums', () => {
  const run = (start: number, ms: number, drops: MapRunRecord['drops']): MapRunRecord => ({
    id: String(start),
    areaId: 'MapSavannah',
    name: 'Savannah',
    areaLevel: 79,
    seed: '1',
    start,
    end: start + ms,
    ms,
    deaths: 0,
    drops,
  });
  const runs = [
    run(0, 10 * 60 * S, [
      { name: 'Divine Orb', count: 1, time: 1, value: 1 },
      { name: 'Simulacrum', count: 1, time: 2, value: 2.5 },
      { name: 'Divine Orb', count: 1, time: 3, value: 1 },
      { name: 'Mystery Key', count: 1, time: 4 },
    ]),
    run(20 * 60 * S, 5 * 60 * S, []),
  ];

  it('groups a run\'s drops and adds up their value', () => {
    expect(groupDrops(runs[0]!.drops)).toEqual([
      { name: 'Simulacrum', count: 1, value: 2.5 },
      { name: 'Divine Orb', count: 2, value: 2 },
      { name: 'Mystery Key', count: 1 },
    ]);
    expect(dropText(runs[0]!.drops)).toBe('Simulacrum, 2\u00d7 Divine Orb, Mystery Key');
    expect(runValue(runs[0]!)).toBe(4.5);
  });

  it('totals maps, time, drops and value per hour over a span', () => {
    expect(totals(runs, 0)).toEqual({ maps: 2, ms: 15 * 60 * S, drops: 4, value: 4.5, perHour: 18 });
    expect(totals(runs, 0, 60 * S)).toMatchObject({ maps: 1, drops: 4 });
    expect(totals(runs, 30 * 60 * S)).toEqual({ maps: 0, ms: 0, drops: 0, value: 0 });
    expect(trimRuns([1, 2, 3].map((start) => ({ start })), 2)).toEqual([{ start: 2 }, { start: 3 }]);
  });

  it("keeps using the videos folder made under the app's old name", () => {
    expect(defaultMapsFolder('/videos', () => false)).toBe(join('/videos', 'PoE2 Buddy'));
    const old = join('/videos', 'PoE2 Price Checker');
    expect(defaultMapsFolder('/videos', (p) => p === old)).toBe(old);
  });
});
