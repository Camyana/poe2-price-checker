import { app } from 'electron';
import { execFile, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { constants as osConstants, setPriority } from 'node:os';
import { dirname, join } from 'node:path';
import {
  chapterFile,
  clipArgs,
  clipQualityPreset,
  clipRange,
  concatList,
  fileStamp,
  footageAt,
  joinArgs,
  montageJoinArgs,
  recordArgs,
  safeName,
  snapArgs,
  thumbArgs,
  type ClipEncode,
  type ClipQuality,
  type FootagePart,
  type MapFootage,
  type MontageSnap,
  type SnapEncode,
} from '../core/maps';
import type { FfmpegInfo } from './ffmpeg';
import { log } from './logger';

export interface RecorderSettings {
  fps: number;
  quality: number;
  maxMbps: number;
  /** 'av1' records in AV1 where the graphics card can; anything else is H.264. */
  codec: string;
  gameSound: boolean;
  clipLeadSeconds: number;
  clipSeconds: number;
  /** How a clip is saved when none is picked (CLIP_QUALITIES in core/maps). */
  clipQuality: string;
}

/** The part being recorded. */
interface Recording {
  runId: string;
  footage: MapFootage;
  part: FootagePart;
  ffmpeg: ChildProcessWithoutNullStreams;
  audio: ChildProcessWithoutNullStreams | null;
  spawnedAt: number;
  exited: Promise<number | null>;
  stopping: boolean;
}

/** After a part fails to start (game window gone, encoder error), wait this long before trying again. */
const RETRY_MS = 30_000;
/** A run's poster frame, beside its video. */
export const THUMB_FILE = 'thumb.jpg';

function helperPath(): string {
  // electron-builder unpacks the script (asarUnpack): PowerShell can't read inside app.asar.
  return join(app.getAppPath(), 'assets', 'game-audio.ps1').replace('app.asar', 'app.asar.unpacked');
}

function powershell(args: string[]): string[] {
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath(), ...args];
}

function run(file: string, args: string[], timeout = 120_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

/** The game's process id and window handle, or null when it isn't running. */
async function findGameWindow(): Promise<{ pid: number; hwnd: string } | null> {
  const { out } = await run('powershell.exe', powershell(['-Find']), 15_000);
  const m = /^(\d+)\t(\d+)\s*$/m.exec(out);
  return m && m[2] !== '0' ? { pid: Number(m[1]), hwnd: m[2]! } : null;
}

/** A video's length (ms) from ffmpeg's own report, when it has one. */
async function videoLength(ffmpeg: string, file: string): Promise<number | undefined> {
  const { out } = await run(ffmpeg, ['-hide_banner', '-i', file], 20_000);
  const m = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(out);
  return m ? Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000) : undefined;
}

/** A video's picture size, frame rate and whether it has sound, from ffmpeg's own report. */
async function videoInfo(ffmpeg: string, file: string): Promise<{ height: number; fps: number; audio: boolean } | undefined> {
  const { out } = await run(ffmpeg, ['-hide_banner', '-i', file], 20_000);
  const video = /Stream #\S+.*?Video: .*?, (\d{2,5})x(\d{2,5})[^\n]*/.exec(out);
  if (!video) return undefined;
  const fps = /(\d+(?:\.\d+)?) fps/.exec(video[0]);
  return { height: Number(video[2]), fps: fps ? Number(fps[1]) : 60, audio: /Stream #\S+.*?Audio: /.test(out) };
}

/** The bold and regular Segoe UI that captions are written in (every Windows 10 and 11 has them). */
function captionFonts(): { bold: string; regular: string } | undefined {
  const dir = join(process.env.WINDIR ?? 'C:\\Windows', 'Fonts');
  const bold = join(dir, 'segoeuib.ttf');
  const regular = join(dir, 'segoeui.ttf');
  return existsSync(bold) && existsSync(regular) ? { bold, regular } : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Records maps for the Map history the way the player's own recorder did
 * (Sep 2026): ffmpeg captures only the game's window (gfxcapture), and a
 * PowerShell helper (assets/game-audio.ps1) pipes in only the game's sound.
 * One Matroska part per stretch inside the map; the parts become one MP4
 * with a chapter per drop when the run ends. Clips are cut from that video
 * (or from a part, while the run is still going) only when asked for.
 */
export class MapRecorder {
  private current: Recording | null = null;
  /** The montage being made. */
  private montageRun: { cancelled: boolean; child: ChildProcess | null } | null = null;
  /** Starts, stops and joins run one at a time, in order. */
  private chain: Promise<unknown> = Promise.resolve();
  private failedAt = 0;
  /** Why the last part didn't start, for the Map history page. */
  problem = '';
  /** Thumbnails are made one at a time, apart from the recording's own queue. */
  private thumbChain: Promise<unknown> = Promise.resolve();
  private readonly thumbs = new Map<string, Promise<boolean>>();

  constructor(
    private readonly ffmpeg: () => FfmpegInfo | null,
    private readonly settings: () => RecorderSettings,
    private readonly clipsDir: () => string,
  ) {}

  /** The run being recorded now, if any. */
  get recordingRun(): string | null {
    return this.current && !this.current.stopping ? this.current.runId : null;
  }

  private queue<T>(job: () => Promise<T>): Promise<T> {
    const next = this.chain.then(job, job);
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** Starts recording the run's next part, unless one is going or a start just failed. */
  start(runId: string, footage: MapFootage): Promise<boolean> {
    return this.queue(async () => {
      if (this.current && !this.current.stopping) return this.current.runId === runId;
      if (Date.now() - this.failedAt < RETRY_MS) return false;
      const info = this.ffmpeg();
      if (!info) return false;
      try {
        await this.startPart(info, runId, footage);
        this.problem = '';
        return true;
      } catch (err) {
        this.failedAt = Date.now();
        this.problem = err instanceof Error ? err.message : String(err);
        log.warn(`Map history: not recording: ${this.problem}`);
        return false;
      }
    });
  }

  private async startPart(info: FfmpegInfo, runId: string, footage: MapFootage): Promise<void> {
    const game = await findGameWindow();
    if (!game) throw new Error("the game's window wasn't found.");
    mkdirSync(footage.dir, { recursive: true });
    const file = `part${String(footage.parts.length + 1).padStart(2, '0')}.mkv`;
    const settings = this.settings();
    // A run keeps the format of its first part: the parts are joined without encoding again.
    const av1 = footage.parts.length ? footage.codec === 'av1' : settings.codec === 'av1';
    const encoder = av1 && info.av1 ? info.av1 : info.encoder;
    if (!footage.parts.length && encoder === info.av1) footage.codec = 'av1';
    const audio = settings.gameSound ? await this.startAudio(game.pid) : null;
    const args = recordArgs({
      hwnd: game.hwnd,
      fps: settings.fps,
      encoder,
      quality: settings.quality,
      maxMbps: settings.maxMbps,
      audio: !!audio,
      out: join(footage.dir, file),
    });
    const ffmpeg = spawn(info.path, args, { windowsHide: true });
    let errors = '';
    ffmpeg.stderr.on('data', (d: Buffer) => {
      errors = (errors + d.toString()).slice(-2000);
    });
    ffmpeg.stdin.on('error', () => undefined); // closed by ffmpeg: nothing to do
    const exited = new Promise<number | null>((resolve) => ffmpeg.on('exit', (code) => resolve(code)));
    if (audio) {
      audio.stdout.pipe(ffmpeg.stdin);
      audio.on('exit', () => ffmpeg.stdin.end());
    }
    // A bad window, a busy encoder or a broken build stops it within a moment.
    const early = await Promise.race([exited.then(() => true), sleep(2000).then(() => false)]);
    if (early) {
      audio?.kill();
      throw new Error(`ffmpeg stopped at once: ${errors.trim().split('\n').pop() || 'no reason given'}`);
    }
    const part: FootagePart = { file, start: Date.now() - 1500, ms: 0 };
    footage.parts.push(part);
    const rec: Recording = { runId, footage, part, ffmpeg, audio, spawnedAt: Date.now() - 2000, exited, stopping: false };
    this.current = rec;
    log.info(`Map history: recording ${join(footage.dir, file)} (${encoder}${audio ? ', game sound' : ''})`);
    // The game closed or the capture broke: the part ends there.
    void exited.then(() => {
      if (this.current !== rec || rec.stopping) return;
      log.warn(`Map history: recording stopped by itself: ${errors.trim().split('\n').pop() ?? ''}`);
      void this.queue(() => this.closePart(rec, Date.now()));
    });
  }

  /** The game's sound, piped out by the helper; null when Windows won't give it (the part has no sound then). */
  private async startAudio(pid: number): Promise<ChildProcessWithoutNullStreams | null> {
    const proc = spawn('powershell.exe', ['-MTA', ...powershell(['-GamePid', String(pid), '-ParentPid', String(process.pid)])], {
      windowsHide: true,
    });
    const answer = await new Promise<string>((resolve) => {
      let text = '';
      const timer = setTimeout(() => resolve('error: no answer'), 8000);
      proc.stderr.on('data', (d: Buffer) => {
        text += d.toString();
        if (/ready|error/i.test(text)) {
          clearTimeout(timer);
          resolve(text.trim());
        }
      });
      proc.on('exit', () => {
        clearTimeout(timer);
        resolve(text.trim() || 'error: it stopped');
      });
    });
    if (/^ready/m.test(answer)) return proc;
    proc.kill();
    log.warn(`Map history: recording without the game's sound (${answer.replace(/^error:\s*/i, '')})`);
    return null;
  }

  /** Stops the part being recorded (you left the map). */
  stop(): Promise<void> {
    const rec = this.current;
    if (!rec || rec.stopping) return this.chain.then(() => undefined);
    rec.stopping = true;
    const at = Date.now();
    return this.queue(() => this.closePart(rec, at));
  }

  private async closePart(rec: Recording, at: number): Promise<void> {
    rec.stopping = true;
    // Without its sound coming in, ffmpeg ends the part (-shortest); without sound, "q" ends it.
    if (rec.audio) rec.audio.kill();
    else {
      try {
        rec.ffmpeg.stdin.write('q');
        rec.ffmpeg.stdin.end();
      } catch {
        // already gone
      }
    }
    const done = await Promise.race([rec.exited.then(() => true), sleep(20_000).then(() => false)]);
    if (!done) {
      log.warn('Map history: ffmpeg did not stop in time');
      rec.ffmpeg.kill();
    }
    const info = this.ffmpeg();
    const length = info ? await videoLength(info.path, join(rec.footage.dir, rec.part.file)) : undefined;
    // ffmpeg's own length is exact; when the part ends is known, so that says when it started.
    rec.part.ms = Math.max(1, length ?? at - rec.spawnedAt);
    rec.part.start = Math.max(rec.spawnedAt, at - rec.part.ms);
    if (this.current === rec) this.current = null;
  }

  /** Ends recording now without waiting (the app is quitting): ffmpeg finishes the part on its own. */
  stopNow(): void {
    const rec = this.current;
    if (!rec) return;
    rec.stopping = true;
    if (rec.audio) rec.audio.kill();
    else {
      try {
        rec.ffmpeg.stdin.write('q');
        rec.ffmpeg.stdin.end();
      } catch {
        // already gone
      }
    }
  }

  /**
   * Joins a finished run's parts into one MP4 with a chapter per marker
   * (drops), and deletes the parts. Leaves the parts when joining fails.
   */
  async finish(runId: string, footage: MapFootage, title: string, markers: { time: number; title: string }[]): Promise<MapFootage> {
    // Only closing the part waits its turn: the next map's recording needn't wait for the join.
    const at = Date.now();
    await this.queue(async () => {
      const rec = this.current;
      if (rec && rec.runId === runId) await this.closePart(rec, at);
    });
    return this.join(footage, title, markers);
  }

  private async join(footage: MapFootage, title: string, markers: { time: number; title: string }[]): Promise<MapFootage> {
    const info = this.ffmpeg();
    const parts = footage.parts.filter((p) => existsSync(join(footage.dir, p.file)));
    if (!info || !parts.length || footage.video) return footage;
    const total = footage.parts.reduce((sum, p) => sum + p.ms, 0);
    const list = join(footage.dir, 'parts.txt');
    const chapters = join(footage.dir, 'chapters.txt');
    writeFileSync(list, concatList(parts.map((p) => join(footage.dir, p.file))));
    const points = markers.map((m) => ({ at: (footageAt(footage.parts, m.time)?.inVideo ?? 0) - 5000, title: m.title }));
    writeFileSync(chapters, chapterFile(title, points, total));
    const video = `${safeName(title)}.mp4`;
    const out = join(footage.dir, video);
    const result = await run(info.path, joinArgs(list, chapters, out), 10 * 60_000);
    if (result.code !== 0 || !existsSync(out)) {
      log.warn(`Map history: could not join ${footage.dir}, keeping its parts: ${result.out.trim().split('\n').pop() ?? ''}`);
      return footage;
    }
    for (const f of [...parts.map((p) => join(footage.dir, p.file)), list, chapters]) rmSync(f, { force: true });
    return { ...footage, video, bytes: statSync(out).size };
  }

  /**
   * Cuts a clip of the moment `time` from a run's video: from
   * clipLeadSeconds before it, clipSeconds long, or exactly as picked on the
   * player's timeline (`picked.span`, seconds into the joined video). Copied
   * as recorded, it starts at the keyframe before, at most 2 seconds early;
   * encoded (an AV1 video, or a smaller quality) it starts where asked. A
   * moment that is still being recorded waits until the clip's end is on disk.
   */
  clip(
    footage: MapFootage,
    time: number,
    title: string,
    picked?: { span: { from: number; seconds: number }; quality: ClipQuality },
  ): Promise<string> {
    const settings = this.settings();
    const span = picked?.span;
    const lead = settings.clipLeadSeconds * 1000;
    const length = settings.clipSeconds * 1000;
    return (async () => {
      const at = footageAt(footage.parts, time);
      if (!at) throw new Error('This map has no video.');
      if (span && !footage.video) throw new Error("This map's video isn't ready.");
      const live = this.current && this.current.footage === footage && footage.parts[at.part] === this.current.part;
      if (live) {
        const ready = time + (length - lead) + 2000;
        if (Date.now() < ready) await sleep(ready - Date.now());
      }
      const info = this.ffmpeg();
      if (!info) throw new Error('ffmpeg is needed to cut clips.');
      let source: string;
      let range: { from: number; seconds: number };
      if (footage.video) {
        source = join(footage.dir, footage.video);
        range = span ?? clipRange(at.inVideo, lead, length, footage.parts.reduce((sum, p) => sum + p.ms, 0));
      } else {
        const part = footage.parts[at.part]!;
        source = join(footage.dir, part.file);
        range = clipRange(at.inPart, lead, length, part.ms || undefined);
      }
      if (!existsSync(source)) throw new Error("This map's video was deleted.");
      const dir = this.clipsDir();
      mkdirSync(dir, { recursive: true });
      const base = `${fileStamp(time)} ${safeName(title)}`;
      let out = join(dir, `${base}.mp4`);
      for (let i = 2; existsSync(out); i++) out = join(dir, `${base} (${i}).mp4`);
      // Smaller to share, or an AV1 video's clip made H.264, so it plays wherever it's shared.
      const preset = clipQualityPreset(picked?.quality ?? settings.clipQuality);
      const encode: ClipEncode | undefined = preset.height
        ? { encoder: info.encoder, quality: preset.quality ?? settings.quality, maxMbps: preset.maxMbps ?? 0, height: preset.height, ...(preset.fps ? { fps: preset.fps } : {}) }
        : footage.codec === 'av1'
          ? { encoder: info.encoder, quality: settings.quality, maxMbps: settings.maxMbps }
          : undefined;
      // Encoding (AV1) takes a while for a long clip: two seconds a second of it at most.
      const result = await run(info.path, clipArgs(source, range.from, range.seconds, out, encode), Math.max(5 * 60_000, range.seconds * 2000));
      if (result.code !== 0 || !existsSync(out)) throw new Error(`ffmpeg could not cut the clip: ${result.out.trim().split('\n').pop() ?? ''}`);
      log.info(`Map history: clip ${out}`);
      return out;
    })();
  }

  /**
   * Makes a montage of drops (core/maps/montage.ts): each snap is encoded on
   * its own in a work folder, H.264 at one size and frame rate, then they're
   * joined without encoding again into the clips folder. One snap at a time,
   * at idle priority, so a game being played keeps its frames (the player felt
   * ffmpeg's lag while playing before).
   * `progress` hears after each snap; cancelMontage stops it between snaps
   * (and the one being cut). Captions need Segoe UI and ffmpeg's drawtext:
   * without either, the snaps go without.
   */
  async montage(
    snaps: readonly MontageSnap[],
    o: { quality: ClipQuality; title: string; captions?: (snap: MontageSnap) => { title: string; sub: string } },
    progress: (done: number, total: number) => void,
  ): Promise<string> {
    const info = this.ffmpeg();
    if (!info) throw new Error('ffmpeg is needed to make a montage.');
    if (this.montageRun) throw new Error('A montage is being made already.');
    const job = { cancelled: false, child: null as ChildProcess | null };
    this.montageRun = job;
    const work = join(app.getPath('temp'), `poe2pc-montage-${process.pid}-${Date.now()}`);
    try {
      // One size and frame rate for every snap: the size picked, else the largest recorded.
      const sources = new Map<string, Awaited<ReturnType<typeof videoInfo>>>();
      for (const snap of snaps) {
        const file = join(snap.dir, snap.video);
        if (!sources.has(file)) sources.set(file, existsSync(file) ? await videoInfo(info.path, file) : undefined);
      }
      const known = [...sources.values()].filter((v) => !!v);
      if (!known.length) throw new Error("Those maps' videos aren't there any more.");
      const settings = this.settings();
      const preset = clipQualityPreset(o.quality);
      const height = preset.height ?? Math.min(2160, Math.max(...known.map((v) => v.height)));
      const fps = preset.fps ?? Math.min(60, Math.max(30, ...known.map((v) => Math.round(v.fps))));
      const encode: Omit<SnapEncode, 'audio' | 'caption'> = {
        encoder: info.encoder,
        quality: preset.quality ?? settings.quality,
        maxMbps: preset.maxMbps ?? settings.maxMbps,
        width: (height * 16) / 9,
        height,
        fps,
      };
      mkdirSync(work, { recursive: true });
      const fonts = o.captions ? captionFonts() : undefined;
      let captions = !!fonts;
      if (fonts) {
        copyFileSync(fonts.bold, join(work, 'bold.ttf'));
        copyFileSync(fonts.regular, join(work, 'regular.ttf'));
      }
      const files: string[] = [];
      for (const [i, snap] of snaps.entries()) {
        if (job.cancelled) throw new Error('cancelled');
        const source = join(snap.dir, snap.video);
        const src = sources.get(source);
        if (!src) continue;
        const file = `snap${String(i + 1).padStart(4, '0')}.mp4`;
        const cut = async (withCaption: boolean) => {
          let caption: SnapEncode['caption'];
          if (withCaption && o.captions) {
            const text = o.captions(snap);
            writeFileSync(join(work, `title${i}.txt`), text.title);
            writeFileSync(join(work, `sub${i}.txt`), text.sub);
            caption = { title: `title${i}.txt`, sub: `sub${i}.txt`, bold: 'bold.ttf', regular: 'regular.ttf' };
          }
          const args = snapArgs(source, snap.from, snap.seconds, file, { ...encode, audio: src.audio, ...(caption ? { caption } : {}) });
          return this.runMontageStep(job, info.path, args, work);
        };
        let result = await cut(captions);
        if (result.code !== 0 && captions && !job.cancelled) {
          // An ffmpeg without drawtext (one the player picked): the rest go without captions.
          log.warn(`Map history: montage captions failed, going on without: ${result.out.trim().split('\n').pop() ?? ''}`);
          captions = false;
          result = await cut(false);
        }
        if (job.cancelled) throw new Error('cancelled');
        if (result.code !== 0 || !existsSync(join(work, file))) {
          throw new Error(`ffmpeg could not cut a snap of ${snap.map}: ${result.out.trim().split('\n').pop() ?? ''}`);
        }
        files.push(join(work, file));
        progress(i + 1, snaps.length);
      }
      if (!files.length) throw new Error("Those maps' videos aren't there any more.");
      const list = join(work, 'list.txt');
      writeFileSync(list, concatList(files));
      const dir = this.clipsDir();
      mkdirSync(dir, { recursive: true });
      const base = `${fileStamp(Date.now())} ${safeName(o.title)}`;
      let out = join(dir, `${base}.mp4`);
      for (let i = 2; existsSync(out); i++) out = join(dir, `${base} (${i}).mp4`);
      const joined = await this.runMontageStep(job, info.path, montageJoinArgs(list, out), work);
      if (job.cancelled) throw new Error('cancelled');
      if (joined.code !== 0 || !existsSync(out)) throw new Error(`ffmpeg could not join the montage: ${joined.out.trim().split('\n').pop() ?? ''}`);
      log.info(`Map history: montage ${out} (${files.length} snaps)`);
      return out;
    } finally {
      this.montageRun = null;
      try {
        rmSync(work, { recursive: true, force: true });
      } catch (err) {
        log.warn(`Map history: could not delete the montage's work folder ${work}`, err);
      }
    }
  }

  /** Stops the montage being made, if one is. */
  cancelMontage(): void {
    const job = this.montageRun;
    if (!job) return;
    job.cancelled = true;
    job.child?.kill();
  }

  /** One ffmpeg of a montage: idle priority (any program in use goes first), in the work folder, stoppable. */
  private runMontageStep(job: { child: ChildProcess | null }, file: string, args: string[], cwd: string): Promise<{ code: number; out: string }> {
    return new Promise((resolve) => {
      const child = execFile(file, args, { cwd, windowsHide: true, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        job.child = null;
        resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: `${stdout}${stderr}` });
      });
      job.child = child;
      try {
        if (child.pid) setPriority(child.pid, osConstants.priority.PRIORITY_LOW);
      } catch {
        // gone already
      }
    });
  }

  /**
   * A poster frame of `video` at `atSeconds`, 320 px wide, for the page's run
   * list (made once, then kept beside the video). One at a time: a long list
   * mustn't start dozens of ffmpegs, and they wait behind nothing else.
   */
  thumbnail(video: string, out: string, atSeconds: number): Promise<boolean> {
    if (existsSync(out)) return Promise.resolve(true);
    const known = this.thumbs.get(out);
    if (known) return known;
    const job = this.thumbChain.then(async () => {
      const info = this.ffmpeg();
      if (!info || !existsSync(video)) return false;
      mkdirSync(dirname(out), { recursive: true });
      const result = await run(info.path, thumbArgs(video, atSeconds, out), 30_000);
      return result.code === 0 && existsSync(out);
    });
    this.thumbChain = job.catch(() => false);
    this.thumbs.set(out, job);
    void job.finally(() => this.thumbs.delete(out));
    return job;
  }

  /** Deletes a run's video (to make room); its folder goes too once empty. */
  deleteVideo(footage: MapFootage): MapFootage {
    if (footage.video) rmSync(join(footage.dir, footage.video), { force: true });
    rmSync(join(footage.dir, THUMB_FILE), { force: true });
    try {
      if (existsSync(footage.dir) && readdirSync(footage.dir).length === 0) rmdirSync(footage.dir);
    } catch {
      // still in use: left for later
    }
    return { ...footage, deleted: true };
  }
}
