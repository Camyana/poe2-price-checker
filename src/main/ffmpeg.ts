import { app } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AV1_ENCODERS, encoderTestArgs, VIDEO_ENCODERS, type Av1Encoder, type VideoEncoder } from '../core/maps';
import { log } from './logger';

/** What the Map history's recordings can use. */
export interface FfmpegInfo {
  path: string;
  /** "9.0.1-essentials_build". */
  version: string;
  /** The first H.264 encoder that works on this PC. */
  encoder: VideoEncoder;
  /** An AV1 encoder that works on this PC (a recent graphics card), for the smaller-files option. */
  av1?: Av1Encoder;
}

/** An ffmpeg that can't record the game, and why. */
export interface FfmpegProblem {
  path: string | null;
  problem: string;
}

function run(file: string, args: string[], timeout = 20_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
      resolve({ code, out: `${stdout}${stderr}` });
    });
  });
}

/** ffmpeg.exe in the folders it's usually installed to (winget, Chocolatey, Scoop, C:\ffmpeg). */
function usualPlaces(): string[] {
  const env = process.env;
  const places = [
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
    env.ProgramData && join(env.ProgramData, 'chocolatey', 'bin', 'ffmpeg.exe'),
    env.USERPROFILE && join(env.USERPROFILE, 'scoop', 'shims', 'ffmpeg.exe'),
    env.ProgramFiles && join(env.ProgramFiles, 'ffmpeg', 'bin', 'ffmpeg.exe'),
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
  ].filter((p): p is string => !!p);
  // winget's own package folder, when its Links shim is missing.
  const packages = env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
  if (packages && existsSync(packages)) {
    try {
      for (const dir of readdirSync(packages).filter((d) => /ffmpeg/i.test(d))) {
        for (const sub of readdirSync(join(packages, dir))) places.push(join(packages, dir, sub, 'bin', 'ffmpeg.exe'));
      }
    } catch {
      // unreadable: skip
    }
  }
  return places;
}

/**
 * The ffmpeg that comes with the app: in an installed build it's in the
 * resources folder (package.json extraResources); run from source, it's
 * build/ffmpeg, which scripts/ffmpeg.mjs fills.
 */
export function bundledFfmpeg(): string | null {
  const places = [join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'), join(app.getAppPath(), 'build', 'ffmpeg', 'ffmpeg.exe')];
  return places.find((p) => existsSync(p)) ?? null;
}

/** The ffmpeg to use: the one set in the settings, else the app's own, else one on PATH or in a usual folder. */
export async function findFfmpeg(configured: string): Promise<string | null> {
  if (configured) return existsSync(configured) ? configured : null;
  const bundled = bundledFfmpeg();
  if (bundled) return bundled;
  if (process.platform !== 'win32') return null;
  const where = await run('where.exe', ['ffmpeg'], 5000);
  const onPath = where.code === 0 ? where.out.split(/\r?\n/).map((l) => l.trim()).find((l) => /ffmpeg\.exe$/i.test(l)) : undefined;
  if (onPath && existsSync(onPath)) return onPath;
  return usualPlaces().find((p) => existsSync(p)) ?? null;
}

/**
 * Checks an ffmpeg can record the game: a version with gfxcapture (Windows'
 * own window capture, ffmpeg 8 and newer), and an H.264 encoder that works
 * here, tried in VIDEO_ENCODERS order (the graphics card's first).
 */
export async function checkFfmpeg(path: string): Promise<FfmpegInfo | FfmpegProblem> {
  const version = await run(path, ['-hide_banner', '-version'], 10_000);
  const v = /ffmpeg version (\S+)/.exec(version.out)?.[1];
  if (version.code !== 0 || !v) return { path, problem: "This file doesn't run as ffmpeg." };
  const filter = await run(path, ['-hide_banner', '-h', 'filter=gfxcapture'], 10_000);
  if (!/gfxcapture AVOptions/i.test(filter.out)) {
    return { path, problem: `ffmpeg ${v} can't capture a window (gfxcapture). It needs ffmpeg 8 or newer.` };
  }
  for (const encoder of VIDEO_ENCODERS) {
    const test = await run(path, encoderTestArgs(encoder), 20_000);
    if (test.code !== 0) continue;
    let av1: Av1Encoder | undefined;
    for (const candidate of AV1_ENCODERS) {
      if ((await run(path, encoderTestArgs(candidate), 20_000)).code === 0) {
        av1 = candidate;
        break;
      }
    }
    log.info(`Map history: ffmpeg ${v} at ${path}, encoding with ${encoder}${av1 ? `, AV1 with ${av1}` : ''}`);
    return { path, version: v, encoder, ...(av1 ? { av1 } : {}) };
  }
  return { path, problem: `ffmpeg ${v} has no H.264 encoder that works on this PC.` };
}

export function isFfmpegInfo(value: FfmpegInfo | FfmpegProblem): value is FfmpegInfo {
  return 'encoder' in value;
}
