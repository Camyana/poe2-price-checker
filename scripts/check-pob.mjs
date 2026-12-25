// Tries out the copy of Path of Building a built app ships: starts the built
// exe with --check-pob, which runs PoB's calculations on a small made-up
// build and quits (no windows, its own settings folder, so it can run beside
// the app). Fails when that copy is missing or doesn't work.
//
//   node scripts/check-pob.mjs                    release/win-unpacked, as npm run dist:win leaves it
//   node scripts/check-pob.mjs <path to the exe>  another build, or an installed copy
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const exe = resolve(process.argv[2] ?? join(import.meta.dirname, '..', 'release', 'win-unpacked', 'PoE2 Price Checker.exe'));
if (!existsSync(exe)) fail(`${exe} isn't there. Build it first (npm run dist:win).`);
const out = join(mkdtempSync(join(tmpdir(), 'poe2pc-check-')), 'pob.json');
const run = spawnSync(exe, [`--check-pob=${out}`], { stdio: 'ignore', timeout: 180_000 });
if (!existsSync(out)) fail(`${exe} gave no answer (exit ${run.status ?? run.error?.message}).`);
const result = JSON.parse(readFileSync(out, 'utf8'));
if (!result.ok) fail(`${result.error} (${result.dir ?? 'no folder'})`);
console.log(`check-pob: Path of Building ${result.version} works in this build (${Math.round(result.before)} DPS, ${Math.round(result.after)} with a better bow).`);

function fail(message) {
  console.error(`check-pob: ${message}`);
  process.exit(1);
}
