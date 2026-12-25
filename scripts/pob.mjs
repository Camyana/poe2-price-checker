// Puts the parts of Path of Building (PoE2) the app's calculations need into
// build/pob, which the installer ships (package.json extraResources), so the
// Path of Building page works on a PC without PoB. Runs before every
// installer build and takes PoB's latest release; files that haven't changed
// since the last run are kept. A copy run from source uses build/pob too.
//
//   node scripts/pob.mjs             PoB's latest release
//   node scripts/pob.mjs --offline   keep what build/pob has, if it's complete
//
// Which files, and how each is checked: src/core/pob/pob-files.ts and
// src/main/pob-engine/pob-fetch.ts. PoB's LICENSE.md is one of them.
import { build } from 'esbuild';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'build', 'pob');

const bundled = await build({
  stdin: {
    contents: "export { copyPob } from './src/main/pob-engine/pob-fetch'; export { manifestVersion, POB_SOURCE } from './src/core/pob/pob-files';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'warning',
});
const { copyPob, manifestVersion, POB_SOURCE } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const have = existsSync(join(out, 'manifest.xml')) ? manifestVersion(readFileSync(join(out, 'manifest.xml'), 'utf8')) : undefined;
if (process.argv.includes('--offline')) {
  if (!have) fail('build/pob has no complete copy of Path of Building. Run node scripts/pob.mjs with a connection.');
  console.log(`Path of Building ${have} is in build/pob (not checked for a newer one).`);
  process.exit(0);
}

const source = process.env.POE2PC_POB_SOURCE || POB_SOURCE;
async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

try {
  const manifest = (await get(`${source}/manifest.xml`)).toString('utf8');
  let shown = 0;
  const res = await copyPob({
    manifest,
    target: out,
    get,
    source,
    onProgress: (done, total) => {
      const tenth = Math.floor((done / total) * 10);
      if (tenth > shown) console.log(`Path of Building: ${(shown = tenth) * 10}%`);
    },
  });
  console.log(`Path of Building ${res.version} is in build/pob (${res.files} files, ${res.fetched} downloaded).`);
} catch (err) {
  fail(`couldn't get Path of Building: ${err instanceof Error ? err.message : err}\nIf build/pob had a complete copy it may now be half updated: run this again before building the installer.`);
}

function fail(message) {
  console.error(`pob: ${message}`);
  process.exit(1);
}
