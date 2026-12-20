// Puts the ffmpeg that Map history records with into build/ffmpeg, which the
// installer ships (package.json extraResources) and a copy run from source
// uses as it is. Runs before every installer build; does nothing when
// build/ffmpeg already holds a working one.
//
//   node scripts/ffmpeg.mjs                       keep build/ffmpeg, or copy one found on PATH / in a usual folder
//   node scripts/ffmpeg.mjs --from C:\x\ffmpeg.exe  copy this one (replaces build/ffmpeg)
//   POE2PC_FFMPEG=C:\x\ffmpeg.exe                  same as --from
//
// It must be a static Windows build of ffmpeg 8 or newer (gfxcapture, Windows'
// own window capture, came in 8.0), such as gyan.dev's "essentials" build.
// Its LICENSE and README (the build's licence and where its source is) are
// copied with it; the installer ships them beside ffmpeg.exe.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'build', 'ffmpeg');
const target = join(out, 'ffmpeg.exe');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

/** Version, or why this ffmpeg can't record the game. */
function check(exe) {
  try {
    const version = /ffmpeg version (\S+)/.exec(execFileSync(exe, ['-hide_banner', '-version'], { encoding: 'utf8' }))?.[1];
    if (!version) return { problem: "doesn't run as ffmpeg" };
    const help = execFileSync(exe, ['-hide_banner', '-h', 'filter=gfxcapture'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (!/gfxcapture AVOptions/i.test(help)) return { problem: `ffmpeg ${version} has no gfxcapture (needs 8 or newer)` };
    return { version };
  } catch (err) {
    return { problem: err instanceof Error ? err.message : String(err) };
  }
}

function found() {
  const env = process.env;
  const places = [];
  try {
    const where = execFileSync('where.exe', ['ffmpeg'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    places.push(...where.split(/\r?\n/).map((l) => l.trim()).filter((l) => /ffmpeg\.exe$/i.test(l)));
  } catch {
    // not on PATH
  }
  places.push(
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'),
    env.ProgramData && join(env.ProgramData, 'chocolatey', 'bin', 'ffmpeg.exe'),
    env.USERPROFILE && join(env.USERPROFILE, 'scoop', 'shims', 'ffmpeg.exe'),
    env.ProgramFiles && join(env.ProgramFiles, 'ffmpeg', 'bin', 'ffmpeg.exe'),
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
  );
  return places.filter((p) => p && existsSync(p));
}

const from = arg('--from') ?? process.env.POE2PC_FFMPEG;
if (!from && existsSync(target)) {
  const ok = check(target);
  if (ok.version) {
    console.log(`ffmpeg ${ok.version} is in build/ffmpeg.`);
    process.exit(0);
  }
  console.warn(`build/ffmpeg/ffmpeg.exe can't be used (${ok.problem}); looking for another.`);
}

const candidates = from ? [from] : found();
let picked;
for (const exe of candidates) {
  const ok = check(exe);
  if (ok.version) {
    picked = { exe, version: ok.version };
    break;
  }
  console.warn(`Skipping ${exe}: ${ok.problem}`);
}
if (!picked) {
  console.error(
    'No ffmpeg 8 or newer found for the installer. Get a static Windows build (gyan.dev "essentials"),\n' +
      'then run: node scripts/ffmpeg.mjs --from <path to its bin\\ffmpeg.exe>',
  );
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const bin = dirname(picked.exe);
copyFileSync(picked.exe, target);
// A shared build needs its DLLs beside it.
for (const name of readdirSync(bin)) if (/\.dll$/i.test(name)) copyFileSync(join(bin, name), join(out, name));
// The build's licence and notes (gyan.dev keeps them one folder up from bin).
for (const dir of [bin, dirname(bin)]) {
  for (const name of ['LICENSE', 'LICENSE.txt', 'README.txt']) {
    if (existsSync(join(dir, name)) && !existsSync(join(out, name))) copyFileSync(join(dir, name), join(out, name));
  }
}
console.log(`ffmpeg ${picked.version} copied to build/ffmpeg from ${picked.exe}.`);
