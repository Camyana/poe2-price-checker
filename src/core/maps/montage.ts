/**
 * A montage of a map's (or several maps') valuable drops: a short snap of
 * each drop's moment, cut from the maps' videos and joined into one video
 * to share (Dec 21 2026, the player's ask: "a montage of quick snaps about 1-2
 * seconds each of all the valuable loot drops", from one map or several).
 *
 * Each snap is encoded on its own (H.264 at one size and frame rate, sound
 * at one rate), so the snaps join without encoding again, whatever each map
 * was recorded in. Snaps that would overlap in one video become one.
 */
import { footageAt, footageLength, videoArgs, type ClipQuality, type VideoEncoder } from './footage';
import type { MapDrop, MapRunRecord } from './map-runs';

/** Seconds a drop's snap can last; 2 unless picked. */
export const MONTAGE_SECONDS = [1, 1.5, 2, 3] as const;

/**
 * A drop lands about this long before its label is read: the screen is read
 * every 2 s and a read takes a moment (Dec 21 2026: in a Vaal City
 * video, a Divine Orb's label shows 1.25 s before the drop's noted time).
 */
export const DROP_SEEN_MS = 1200;

/** Snaps closer than this in one video are joined into one. */
const JOIN_GAP_S = 0.25;
/** A drop this close outside a part is still on video (a part starts a moment after you enter the map). */
const ON_VIDEO_SLACK_MS = 2000;

export interface MontageOptions {
  /** How long each drop's snap lasts. */
  seconds: number;
  /** Only drops worth at least this (divine). 0: every drop noted. */
  minValue: number;
}

/** One snap of a montage: a stretch of one map's video, and the drops it shows. */
export interface MontageSnap {
  runId: string;
  map: string;
  /** The map's video: its folder and file name. */
  dir: string;
  video: string;
  /** Seconds into the video. */
  from: number;
  seconds: number;
  drops: MapDrop[];
}

/** A finished map whose video is there to cut snaps from. */
export function montageRun(run: MapRunRecord): boolean {
  const f = run.footage;
  return !run.open && !!f?.video && !f.deleted && f.parts.length > 0;
}

/** A drop the montage shows: worth `minValue` or more (every drop noted at 0). */
export function montageDrop(drop: MapDrop, minValue: number): boolean {
  return minValue <= 0 || (drop.value ?? 0) * Math.max(1, drop.count) >= minValue;
}

/**
 * The snaps of a montage of `runs`, oldest map first: each drop's moment,
 * `seconds` long, inside its video. Drops noted while the map wasn't being
 * recorded have no snap.
 */
export function montageSnaps(runs: readonly MapRunRecord[], o: MontageOptions): MontageSnap[] {
  const seconds = Math.min(10, Math.max(0.5, o.seconds));
  const snaps: MontageSnap[] = [];
  for (const run of [...runs].sort((a, b) => a.start - b.start)) {
    const f = run.footage;
    if (!f?.video || !montageRun(run)) continue;
    const total = footageLength(f.parts) / 1000;
    if (total <= 0) continue;
    let last: MontageSnap | undefined;
    for (const drop of [...run.drops].sort((a, b) => a.time - b.time)) {
      if (!montageDrop(drop, o.minValue)) continue;
      // Only drops recorded: footageAt takes a moment off the video to the next part's start.
      if (!f.parts.some((p) => drop.time >= p.start - ON_VIDEO_SLACK_MS && drop.time <= p.start + p.ms + ON_VIDEO_SLACK_MS)) continue;
      const at = footageAt(f.parts, drop.time);
      if (!at) continue;
      const moment = (at.inVideo - DROP_SEEN_MS) / 1000;
      const length = Math.min(seconds, total);
      const from = Math.min(Math.max(0, moment - length * 0.4), total - length);
      if (last && from <= last.from + last.seconds + JOIN_GAP_S) {
        last.seconds = round2(Math.max(last.seconds, from + length - last.from));
        last.drops.push(drop);
        continue;
      }
      last = { runId: run.id, map: run.name || run.areaId, dir: f.dir, video: f.video, from: round2(from), seconds: round2(length), drops: [drop] };
      snaps.push(last);
    }
  }
  return snaps;
}

/** How long a montage of these snaps lasts (seconds). */
export function montageLength(snaps: readonly MontageSnap[]): number {
  return round2(snaps.reduce((sum, s) => sum + s.seconds, 0));
}

/** What a snap's caption says: its drops ("2x Divine Orb", "Divine Orb + Omen of Light"). */
export function snapTitle(snap: MontageSnap): string {
  const counts = new Map<string, number>();
  for (const d of snap.drops) counts.set(d.name, (counts.get(d.name) ?? 0) + Math.max(1, d.count));
  return [...counts].map(([name, n]) => (n > 1 ? `${n}x ${name}` : name)).join(' + ');
}

/** Montage sizes: the clip qualities, Original standing for the maps' own size (encoded too). */
export const MONTAGE_SIZES: readonly { id: ClipQuality; name: string; sub: string }[] = [
  { id: 'original', name: 'Full size', sub: 'As recorded' },
  { id: '1080p60', name: '1080p', sub: 'Up to 60 fps' },
  { id: '720p30', name: '720p 30 fps', sub: 'Small, to share' },
];

export interface SnapEncode {
  encoder: VideoEncoder;
  quality: number;
  maxMbps: number;
  /** Every snap's size: the picture fits inside, centred on black. */
  width: number;
  height: number;
  fps: number;
  /** The source has sound; without, the snap gets silence, so every snap joins alike. */
  audio: boolean;
  /**
   * The caption's two lines, as text files and font files in ffmpeg's
   * working folder (named, so nothing needs escaping in the filter).
   */
  caption?: { title: string; sub: string; bold: string; regular: string };
}

/**
 * ffmpeg's arguments for one snap: `seconds` of `video` from `from`, made
 * `width` x `height` at `fps`, H.264 with AAC sound, captioned near the top
 * when asked. The sound fades in and out over a few frames, so the cuts
 * don't click.
 */
export function snapArgs(video: string, from: number, seconds: number, out: string, e: SnapEncode): string[] {
  const w = even(e.width);
  const h = even(e.height);
  const video_ = [
    `scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos`,
    `pad=${w}:${h}:-1:-1:color=black`,
    'setsar=1',
    `fps=${Math.round(e.fps)}`,
    'format=yuv420p',
  ];
  if (e.caption) {
    // Centred near the top, between the game's buffs (top left) and minimap (top right),
    // under where a boss's life bar shows: the life and mana globes, flasks and skills
    // fill the bottom (Dec 21 2026, checked on real recordings).
    const big = Math.round(h / 24);
    const small = Math.round(h / 40);
    const top = Math.round(h / 12);
    const box = (size: number) => `box=1:boxcolor=black@0.55:boxborderw=${Math.round(size / 3)}`;
    video_.push(
      `drawtext=fontfile=${e.caption.bold}:textfile=${e.caption.title}:expansion=none:fontsize=${big}:fontcolor=white:` +
        `x=(w-text_w)/2:y=${top}:${box(big)}`,
      `drawtext=fontfile=${e.caption.regular}:textfile=${e.caption.sub}:expansion=none:fontsize=${small}:fontcolor=0xF2C14E:` +
        `x=(w-text_w)/2:y=${top + big + Math.round(small * 0.9)}:${box(small)}`,
    );
  }
  const fade = Math.min(0.06, seconds / 4).toFixed(2);
  const sound = `${e.audio ? '[0:a]' : '[1:a]'}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,afade=t=in:d=${fade},afade=t=out:st=${(seconds - Number(fade)).toFixed(2)}:d=${fade}[a]`;
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-hwaccel', 'auto', '-ss', from.toFixed(2), '-i', video,
    ...(e.audio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
    '-t', seconds.toFixed(2),
    '-filter_complex', `[0:v]${video_.join(',')}[v];${sound}`,
    '-map', '[v]', '-map', '[a]',
    ...videoArgs(e.encoder, e.quality, e.maxMbps),
    '-c:a', 'aac', '-b:a', '160k', '-map_chapters', '-1', out,
  ];
}

/** ffmpeg's arguments to join the snaps (listed by concatList) into the montage, without encoding again. */
export function montageJoinArgs(list: string, out: string): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out];
}

/** About how many MB a montage takes: a sized quality's cap, else the full size's (the settings' cap). */
export function montageMegabytes(maxMbps: number, seconds: number): number {
  return Math.max(1, Math.ceil(((maxMbps + 0.3) * seconds) / 8));
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
