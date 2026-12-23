import { describe, expect, it } from 'vitest';
import {
  DROP_SEEN_MS,
  montageDrop,
  montageJoinArgs,
  montageLength,
  montageMegabytes,
  montageRun,
  montageSnaps,
  snapArgs,
  snapTitle,
  type MapDrop,
  type MapRunRecord,
} from '../src/core/maps';

const S = 1000;
const T0 = new Date('2026-12-21T20:00:00').getTime();

/** A finished map with a joined video of two parts (a town visit between them), and its drops. */
function run(id: string, start: number, drops: Partial<MapDrop>[], extra: Partial<MapRunRecord> = {}): MapRunRecord {
  return {
    id,
    areaId: 'MapOverlook',
    name: id,
    areaLevel: 80,
    seed: '1',
    start,
    end: start + 600 * S,
    ms: 500 * S,
    deaths: 0,
    drops: drops.map((d) => ({ name: 'Divine Orb', count: 1, time: start, value: 1, ...d })),
    footage: {
      dir: `D:/Maps/${id}`,
      video: `${id}.mp4`,
      parts: [
        { file: 'part01.mkv', start, ms: 300 * S },
        { file: 'part02.mkv', start: start + 400 * S, ms: 200 * S },
      ],
    },
    ...extra,
  };
}

describe('montage of drops', () => {
  it('cuts a snap around each drop, from just before its label was read', () => {
    const a = run('Vaal City', T0, [{ time: T0 + 100 * S }, { time: T0 + 450 * S, name: 'Omen of Light', value: 2.4 }]);
    const snaps = montageSnaps([a], { seconds: 2, minValue: 0 });
    // The drop lands about DROP_SEEN_MS before its label is read; the snap starts a little before that.
    expect(DROP_SEEN_MS).toBe(1200);
    expect(snaps.map((s) => [s.from, s.seconds, s.video, s.dir])).toEqual([
      [100 - 1.2 - 0.8, 2, 'Vaal City.mp4', 'D:/Maps/Vaal City'],
      // In the second part: 300 s of the first, then 50 s in.
      [350 - 1.2 - 0.8, 2, 'Vaal City.mp4', 'D:/Maps/Vaal City'],
    ]);
    expect(montageLength(snaps)).toBe(4);
    expect(snaps.map(snapTitle)).toEqual(['Divine Orb', 'Omen of Light']);
  });

  it('joins drops close together into one snap, and orders maps oldest first', () => {
    const later = run('Wharf', T0 + 3600 * S, [{ time: T0 + 3610 * S }]);
    const a = run('Colony', T0, [
      { time: T0 + 50 * S },
      { time: T0 + 51 * S, name: 'Exalted Orb', value: 0.01 },
      { time: T0 + 51.5 * S },
    ]);
    const snaps = montageSnaps([later, a], { seconds: 2, minValue: 0 });
    expect(snaps.map((s) => [s.map, s.from, s.seconds])).toEqual([
      ['Colony', 48, 3.5],
      ['Wharf', 8, 2],
    ]);
    expect(snapTitle(snaps[0]!)).toBe('2x Divine Orb + Exalted Orb');
  });

  it('leaves out cheap drops when asked, drops not on video, and maps without a video', () => {
    const a = run('Caldera', T0, [
      { time: T0 + 20 * S, name: 'Exalted Orb', value: 0.01 },
      { time: T0 + 30 * S, name: 'Divine Orb', value: 1, count: 2 },
      // In town: no video then.
      { time: T0 + 350 * S },
    ]);
    expect(montageSnaps([a], { seconds: 1, minValue: 2 }).map((s) => snapTitle(s))).toEqual(['2x Divine Orb']);
    expect(montageSnaps([a], { seconds: 1, minValue: 0 })).toHaveLength(2);
    expect(montageDrop({ name: 'Named item', count: 1, time: 0 }, 0)).toBe(true);
    expect(montageDrop({ name: 'Named item', count: 1, time: 0 }, 1)).toBe(false);
    const gone = run('Gone', T0, [{ time: T0 + 10 * S }]);
    gone.footage!.deleted = true;
    const open = run('Open', T0, [{ time: T0 + 10 * S }], { open: true });
    expect([gone, open].map(montageRun)).toEqual([false, false]);
    expect(montageSnaps([gone, open], { seconds: 2, minValue: 0 })).toEqual([]);
  });

  it('keeps a snap inside its video', () => {
    const a = run('Edge', T0, [{ time: T0 + 0.5 * S }, { time: T0 + 599.9 * S }]);
    expect(montageSnaps([a], { seconds: 3, minValue: 0 }).map((s) => [s.from, s.seconds])).toEqual([
      [0, 3],
      [497, 3],
    ]);
  });

  it('encodes each snap alike, with silence for a map recorded without sound, and joins them as they are', () => {
    const base = { encoder: 'h264_nvenc' as const, quality: 23, maxMbps: 12, width: 1920, height: 1080, fps: 60, audio: true };
    const plain = snapArgs('v.mp4', 48, 2, 'snap1.mp4', base).join(' ');
    expect(plain).toContain('-hwaccel auto -ss 48.00 -i v.mp4 -t 2.00 -filter_complex');
    expect(plain).toContain(
      '[0:v]scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:-1:-1:color=black,setsar=1,fps=60,format=yuv420p[v]',
    );
    expect(plain).toContain('[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:d=0.06,afade=t=out:st=1.94:d=0.06[a]');
    expect(plain).toContain('-map [v] -map [a] -c:v h264_nvenc');
    expect(plain).toContain('-c:a aac -b:a 160k -map_chapters -1 snap1.mp4');
    const silent = snapArgs('v.mp4', 48, 2, 'snap1.mp4', { ...base, audio: false }).join(' ');
    expect(silent).toContain('-f lavfi -i anullsrc=r=48000:cl=stereo');
    expect(silent).toContain('[1:a]aresample');
    const captioned = snapArgs('v.mp4', 48, 2, 'snap1.mp4', {
      ...base,
      height: 720,
      width: 1280,
      caption: { title: 'title0.txt', sub: 'sub0.txt', bold: 'bold.ttf', regular: 'regular.ttf' },
    }).join(' ');
    // File names only: nothing in the filter needs escaping.
    expect(captioned).toContain('drawtext=fontfile=bold.ttf:textfile=title0.txt:expansion=none:fontsize=30:fontcolor=white:x=(w-text_w)/2:y=60');
    expect(captioned).toContain('drawtext=fontfile=regular.ttf:textfile=sub0.txt:expansion=none:fontsize=18');
    expect(montageJoinArgs('list.txt', 'out.mp4').join(' ')).toBe(
      '-hide_banner -loglevel error -y -f concat -safe 0 -i list.txt -c copy -movflags +faststart out.mp4',
    );
    expect(montageMegabytes(12, 60)).toBe(93);
  });
});
