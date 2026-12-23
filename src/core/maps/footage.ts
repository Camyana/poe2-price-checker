/**
 * Map footage for the Map history: each map run is recorded with ffmpeg
 * (src/main/map-recorder.ts), the game's window only, one part per stretch
 * spent inside the map (a portal trip to the hideout pauses it), and the
 * parts are joined into one video when the run ends. A clip is only cut
 * when the player asks for one, from that video.
 *
 * Pure: where a moment is in the video, ffmpeg's arguments, the chapter file
 * and which old videos to delete. The same way of recording as the player's
 * earlier recorder (gfxcapture of the game window, game sound piped in).
 */

/** One stretch recorded inside the map. */
export interface FootagePart {
  /** File name in the run's folder. */
  file: string;
  /** When recording started (ms). */
  start: number;
  /** Its length (ms); 0 while it is being recorded. */
  ms: number;
}

/** A run's video. */
export interface MapFootage {
  /** The run's folder (absolute). */
  dir: string;
  /** The parts, in order, until they are joined. */
  parts: FootagePart[];
  /** The joined video's file name in `dir`, once the run is over. */
  video?: string;
  /** Size of the joined video (bytes). */
  bytes?: number;
  /** The joined video was deleted to make room (the history line stays). */
  deleted?: boolean;
  /** 'av1' when the run is recorded in AV1; H.264 otherwise. Set by its first part: every part of a run is the same. */
  codec?: VideoCodec;
}

/** H.264 encoders tried in this order; the first one this PC and ffmpeg build can use wins. */
export const VIDEO_ENCODERS = ['h264_nvenc', 'h264_amf', 'h264_mf', 'libx264'] as const;
export type VideoEncoder = (typeof VIDEO_ENCODERS)[number];

/**
 * AV1 encoders, for the smaller-files option: only a graphics card's (NVIDIA
 * RTX 40 and newer). The processor's AV1 encoders are far too slow for 60 fps,
 * and AMD's takes a different quality scale that hasn't been checked.
 */
export const AV1_ENCODERS = ['av1_nvenc'] as const;
export type Av1Encoder = (typeof AV1_ENCODERS)[number];
export type VideoCodec = 'h264' | 'av1';

export const ENCODER_NAMES: Record<VideoEncoder, string> = {
  h264_nvenc: 'NVIDIA graphics card',
  h264_amf: 'AMD graphics card',
  h264_mf: "Windows' hardware encoder",
  libx264: 'the processor (slower)',
};

/** Where `time` is in the footage: the part, the time into it, and the time into the joined video (ms). */
export function footageAt(parts: readonly FootagePart[], time: number): { part: number; inPart: number; inVideo: number } | undefined {
  let before = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    // Before this part (outside the map, or a moment before recording caught up): where it starts.
    if (time < p.start) return { part: i, inPart: 0, inVideo: before };
    const length = p.ms || Infinity;
    if (time <= p.start + length) return { part: i, inPart: time - p.start, inVideo: before + time - p.start };
    before += p.ms;
  }
  const last = parts.length - 1;
  if (last < 0) return undefined;
  return { part: last, inPart: parts[last]!.ms, inVideo: before };
}

/** The wall-clock time (ms) of a moment `inVideo` ms into the joined video: footageAt turned around. */
export function footageTime(parts: readonly FootagePart[], inVideo: number): number | undefined {
  let before = 0;
  for (const p of parts) {
    if (inVideo <= before + p.ms) return p.start + Math.max(0, inVideo - before);
    before += p.ms;
  }
  const last = parts[parts.length - 1];
  return last ? last.start + last.ms : undefined;
}

/** How long the joined video is (ms). */
export function footageLength(parts: readonly FootagePart[]): number {
  return parts.reduce((sum, p) => sum + p.ms, 0);
}

/** A clip's start and length (seconds) around a moment `at` (ms into a video `total` ms long, if known). */
export function clipRange(at: number, leadMs: number, lengthMs: number, total?: number): { from: number; seconds: number } {
  let from = Math.max(0, at - leadMs);
  if (total !== undefined && from + lengthMs > total) from = Math.max(0, total - lengthMs);
  const seconds = total !== undefined ? Math.min(lengthMs, total - from) : lengthMs;
  return { from: round2(from / 1000), seconds: round2(Math.max(1000, seconds) / 1000) };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The longest clip picked on the player's timeline (seconds). */
export const MAX_CLIP_SECONDS = 600;

/**
 * A clip picked on the timeline, `from` to `to` seconds into a video `total`
 * seconds long (0: not known): kept inside the video, at least a second and at
 * most MAX_CLIP_SECONDS long.
 */
export function clipSpan(from: number, to: number, total: number): { from: number; seconds: number } {
  let start = Math.max(0, Math.min(from, to));
  let end = Math.max(from, to, 0);
  if (total > 0) {
    start = Math.min(start, Math.max(0, total - 1));
    end = Math.min(end, total);
  }
  end = Math.min(Math.max(end, start + 1), start + MAX_CLIP_SECONDS);
  return { from: round2(start), seconds: round2(end - start) };
}

/** A name Windows takes for a file: no reserved characters, at most 120 long. */
export function safeName(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return clean.slice(0, 120) || 'map';
}

/** "2026-12-19 21-04-33", local time. */
export function fileStamp(time: number): string {
  const d = new Date(time);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/**
 * The quality choices the Map history offers: the encoder's constant quality,
 * and a cap on the bitrate that bounds the file size. Balanced is what a new
 * setup gets (the config's defaults).
 */
export const RECORD_PRESETS = [
  { id: 'high', name: 'High', quality: 20, maxMbps: 40 },
  { id: 'balanced', name: 'Balanced', quality: 23, maxMbps: 20 },
  { id: 'small', name: 'Smaller files', quality: 27, maxMbps: 10 },
] as const;
export type RecordPresetId = (typeof RECORD_PRESETS)[number]['id'];

/** Which preset these settings are, if any. */
export function recordPreset(quality: number, maxMbps: number): RecordPresetId | undefined {
  return RECORD_PRESETS.find((p) => p.quality === quality && p.maxMbps === maxMbps)?.id;
}

/** The most an hour of video takes at this cap, in GB (undefined: no cap). In AV1, the cap is AV1_RATE of it. */
export function gbPerHour(maxMbps: number, codec: VideoCodec = 'h264'): number | undefined {
  return maxMbps > 0 ? Math.round((capMbps(maxMbps, codec) * 3600) / 8 / 100) / 10 : undefined;
}

/**
 * AV1 looks the same as H.264 in this share of the bits: both on NVENC, VMAF
 * against a map recording scaled to 1080p, two stretches at two rates each
 * (Dec 20 2026: 0.72 to 0.75 of H.264's bits for the same score). The bitrate
 * cap is cut to match, so AV1 gives the same picture in smaller files. A map
 * full of effects records at the cap, so this is most of what AV1 saves.
 */
export const AV1_RATE = 0.75;

/** The bitrate cap ffmpeg is given: the setting, or AV1_RATE of it in AV1 (0: no cap). */
export function capMbps(maxMbps: number, codec: VideoCodec): number {
  return Math.max(0, Math.round(codec === 'av1' ? maxMbps * AV1_RATE : maxMbps));
}

/**
 * The settings' quality (H.264's constant quality, 15 to 35) as AV1 NVENC's
 * (0 to 63), so both look alike at each preset. Matched by VMAF on a map
 * recording scaled to 1080p, no cap (Dec 20 2026): H.264 20 scored 97.4 and
 * AV1 22 97.9; H.264 27 89.8 and AV1 34 89.5. In between, AV1 jumps from 39
 * to 20 Mbps going from 22 to 23 (VMAF 97.9 to 93.6, flat to 28), so Balanced
 * (27) is a touch softer than H.264's 23 in calm scenes; a busy map records
 * at the cap either way.
 */
export function av1Quality(quality: number): number {
  return Math.min(63, Math.max(1, Math.round((quality * 12 - 86) / 7)));
}

/** ffmpeg's video encoder arguments for one encoder, quality and bitrate cap. */
export function videoArgs(encoder: VideoEncoder | Av1Encoder, quality: number, maxMbps: number): string[] {
  const q = String(Math.round(quality));
  const max = Math.round(maxMbps);
  const rate = max > 0 ? ['-maxrate', `${max}M`, '-bufsize', `${max * 2}M`] : [];
  switch (encoder) {
    case 'h264_nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', q, '-b:v', '0', ...rate];
    case 'av1_nvenc':
      // A level of its own, up to 8K at 60 fps. Left to choose, NVENC writes level 7.3 at a
      // constant quality of 22 or better (Dec 20 2026, driver of that week), which ffmpeg's
      // AV1 decoders refuse: no thumbnail, no clip.
      return ['-c:v', 'av1_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', String(av1Quality(quality)), '-b:v', '0', ...rate, '-level', '6.0'];
    case 'h264_amf':
      return ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', q, '-qp_p', q];
    case 'h264_mf':
      return ['-c:v', 'h264_mf', '-hw_encoding', '1', '-rate_control', 'quality', '-quality', String(Math.max(1, 100 - Math.round(quality) * 2)), '-pix_fmt', 'nv12'];
    case 'libx264':
      return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', q, ...rate, '-pix_fmt', 'yuv420p'];
  }
}

export interface RecordOptions {
  /** The game window (gfxcapture's hwnd). */
  hwnd: string;
  fps: number;
  encoder: VideoEncoder | Av1Encoder;
  /** H.264's constant quality, 15 (best) to 35; av1Quality turns it into AV1's. */
  quality: number;
  /** The most megabits a second the video may take (NVIDIA and the CPU encoder), the setting's: capMbps cuts it for AV1. 0: no cap. */
  maxMbps?: number;
  /** Game sound comes in on stdin as 48 kHz 16-bit stereo PCM. */
  audio: boolean;
  out: string;
}

/**
 * ffmpeg's arguments for one part: the game window through Windows' own
 * capture (gfxcapture, ffmpeg 8 and newer), in H.264 (or AV1, smaller, when
 * picked), keyframes every 2 seconds so clips cut close to the moment, into
 * Matroska so a part survives a crash.
 */
export function recordArgs(o: RecordOptions): string[] {
  const fps = Math.round(o.fps);
  const gop = String(fps * 2);
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-y'];
  if (o.audio) args.push('-thread_queue_size', '4096', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0');
  // Windows paces capture a little under the cap (60 -> ~55 fps), so capture a
  // quarter over the rate and let the fps filter give a steady rate (Sep 2026,
  // the player's own recorder captured at double: Dec 19 2026, that is more
  // frames copied than needed while the game runs). The GPU encoders take the
  // captured frames as they are.
  const download = o.encoder === 'libx264' || o.encoder === 'h264_mf' ? ',hwdownload,format=bgra' : '';
  const cap = Math.ceil(fps * 1.25);
  args.push('-filter_complex', `gfxcapture=hwnd=${o.hwnd}:max_framerate=${cap}:capture_cursor=1${download},fps=${fps}[v]`, '-map', '[v]');
  if (o.audio) args.push('-map', '0:a');
  const codec: VideoCodec = o.encoder.startsWith('av1') ? 'av1' : 'h264';
  args.push(...videoArgs(o.encoder, o.quality, capMbps(o.maxMbps ?? 0, codec)), '-g', gop);
  // -shortest ends the part when the sound stops (the helper is killed), but by
  // default it holds up to 10 s of frames to line the two up: raw frames, on the
  // graphics card with a GPU encoder. At 1440p that was ~9 GB (Dec 19 2026), and
  // the game stuttered. Half a second is plenty for the sound's pipe.
  if (o.audio) args.push('-c:a', 'aac', '-b:a', '160k', '-shortest', '-shortest_buf_duration', '0.5');
  args.push('-f', 'matroska', o.out);
  return args;
}

/** ffmpeg's arguments to check an encoder works here: a fraction of a second of black. */
export function encoderTestArgs(encoder: VideoEncoder | Av1Encoder): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:d=0.2', '-c:v', encoder, '-f', 'null', '-'];
}

/** The concat list for the parts (paths with forward slashes, quotes escaped). */
export function concatList(files: readonly string[]): string {
  return files.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n';
}

/** ffmpeg's arguments to join the parts (and add chapters) into one MP4 that starts playing at once. */
export function joinArgs(list: string, chapters: string, out: string): string[] {
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'concat', '-safe', '0', '-i', list,
    '-i', chapters,
    '-map', '0', '-map_metadata', '1', '-map_chapters', '1',
    '-c', 'copy', '-movflags', '+faststart', out,
  ];
}

/** How a clip of an AV1 video is made H.264: the H.264 encoder found, and the settings' quality and cap. */
export interface ClipEncode {
  encoder: VideoEncoder;
  quality: number;
  maxMbps: number;
  /** Made at most this tall (never larger than recorded). */
  height?: number;
  /** Frames a second, when fewer than recorded. */
  fps?: number;
}

export type ClipQuality = 'original' | '1080p60' | '720p30';

export interface ClipQualityPreset {
  id: ClipQuality;
  name: string;
  sub: string;
  /** Unset for Original: copied as recorded (an AV1 video is made H.264 at its own size). */
  height?: number;
  fps?: number;
  quality?: number;
  maxMbps?: number;
}

/**
 * How a clip is saved: as recorded (instant, copied), or encoded smaller to
 * share (Dec 20 2026, Cam's ask: "a quick export of 720p 30fps to share").
 */
export const CLIP_QUALITIES: readonly ClipQualityPreset[] = [
  { id: 'original', name: 'Original', sub: 'As recorded' },
  { id: '1080p60', name: '1080p', sub: 'Up to 60 fps', height: 1080, quality: 23, maxMbps: 12 },
  { id: '720p30', name: '720p 30 fps', sub: 'Small, to share', height: 720, fps: 30, quality: 25, maxMbps: 4 },
];

export function isClipQuality(value: unknown): value is ClipQuality {
  return CLIP_QUALITIES.some((q) => q.id === value);
}

/** A clip quality's preset (Original for anything else). */
export function clipQualityPreset(value: unknown): ClipQualityPreset {
  return CLIP_QUALITIES.find((q) => q.id === value) ?? CLIP_QUALITIES[0]!;
}

/**
 * About how many MB a clip `seconds` long takes: an encoded quality at most
 * its cap, Original about the map video's own rate (`videoBytes` over
 * `videoSeconds`). Undefined when it can't be told.
 */
export function clipMegabytes(
  quality: ClipQuality,
  seconds: number,
  videoBytes?: number,
  videoSeconds?: number,
): { mb: number; atMost: boolean } | undefined {
  const preset = clipQualityPreset(quality);
  // The cap, plus the sound and a little over the cap the encoder allows (720p 30 fps: 16.3 MB for 30 s, Dec 20 2026).
  if (preset.maxMbps) return { mb: Math.ceil(((preset.maxMbps + 0.3) * seconds) / 8), atMost: true };
  if (!videoBytes || !videoSeconds) return undefined;
  return { mb: Math.max(1, Math.round((videoBytes / videoSeconds) * seconds / 1e6)), atMost: false };
}

/**
 * ffmpeg's arguments to cut a clip. From an H.264 video it is copied without
 * encoding again (it starts at the keyframe before `from`). Encoded
 * (`encode`: from an AV1 video, so it plays anywhere a clip is shared, or
 * made smaller) it is H.264 and starts at `from` exactly. The graphics card
 * decodes, where it can: the app's ffmpeg has no AV1 decoder of its own that
 * runs without one. Frames come back to memory to be scaled: the bundled
 * ffmpeg's scale_d3d11 failed on them (Dec 19 2026).
 */
export function clipArgs(video: string, from: number, seconds: number, out: string, encode?: ClipEncode): string[] {
  const filters = [
    ...(encode?.height ? [`scale=-2:'min(${Math.round(encode.height)},ih)':flags=lanczos`] : []),
    ...(encode?.fps ? [`fps=${Math.round(encode.fps)}`] : []),
  ];
  const encoded = encode
    ? [...(filters.length ? ['-vf', filters.join(',')] : []), ...videoArgs(encode.encoder, encode.quality, encode.maxMbps), '-c:a', 'copy']
    : ['-c', 'copy'];
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...(encode ? ['-hwaccel', 'auto'] : []),
    '-ss', from.toFixed(2), '-i', video,
    '-t', seconds.toFixed(2),
    // No chapters: in an MP4 they're a text track, which some players and sites trip on.
    '-map', '0:v', '-map', '0:a?', '-map_chapters', '-1', ...encoded, '-movflags', '+faststart', out,
  ];
}

/** ffmpeg's arguments for a poster frame of `video` at `atSeconds`, 320 px wide (the graphics card decodes, where it can). */
export function thumbArgs(video: string, atSeconds: number, out: string): string[] {
  return [
    '-hide_banner', '-loglevel', 'error', '-y', '-hwaccel', 'auto',
    '-ss', Math.max(0, atSeconds).toFixed(2), '-i', video,
    '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', out,
  ];
}

/** A chapter list (ffmpeg's metadata file): the map's start, then one chapter per marker. */
export function chapterFile(title: string, markers: readonly { at: number; title: string }[], total: number): string {
  const esc = (s: string) => s.replace(/[\\=;#\n]/g, (c) => `\\${c}`);
  const points = [{ at: 0, title: 'Map start' }, ...[...markers].sort((a, b) => a.at - b.at).map((m) => ({ at: Math.min(Math.max(0, m.at), total), title: m.title }))];
  // No chapters shorter than half a second: the later one wins.
  const kept = points.filter((p, i) => i + 1 >= points.length || points[i + 1]!.at - p.at >= 500);
  let out = `;FFMETADATA1\ntitle=${esc(title)}\n`;
  kept.forEach((p, i) => {
    const start = Math.round(p.at);
    const end = Math.round(i + 1 < kept.length ? kept[i + 1]!.at : total);
    out += `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${start}\nEND=${Math.max(end, start + 1)}\ntitle=${esc(p.title)}\n`;
  });
  return out;
}

/**
 * Which runs' videos to delete: older than `keepDays` (0 keeps them by age),
 * then the oldest until the rest fit in `keepBytes` (0: no size limit).
 * Open runs and videos already gone are never picked. Clips are separate
 * files and never deleted.
 */
export function footageToDelete(
  runs: readonly { id: string; start: number; open?: boolean; footage?: MapFootage }[],
  now: number,
  keepDays: number,
  keepBytes: number,
): string[] {
  const videos = runs
    .filter((r) => !r.open && r.footage?.video && !r.footage.deleted)
    .sort((a, b) => a.start - b.start);
  const gone = new Set<string>();
  if (keepDays > 0) for (const r of videos) if (now - r.start > keepDays * 86_400_000) gone.add(r.id);
  if (keepBytes > 0) {
    let total = videos.filter((r) => !gone.has(r.id)).reduce((sum, r) => sum + (r.footage!.bytes ?? 0), 0);
    for (const r of videos) {
      if (total <= keepBytes) break;
      if (gone.has(r.id)) continue;
      gone.add(r.id);
      total -= r.footage!.bytes ?? 0;
    }
  }
  return videos.filter((r) => gone.has(r.id)).map((r) => r.id);
}
