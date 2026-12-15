// Runs the app from source under its own name, so Task Manager lists
// "PoE2 Price Checker" with the app's icon instead of "Electron" (Cam asked
// 2026-12-15). Windows takes that name from the exe's version info, so the
// first run makes a renamed copy of node_modules\electron\dist in
// node_modules\.poe2pc-electron\<version>-<key>: electron.exe copied, renamed
// and edited with rcedit; every other file hard-linked, so it costs one exe of
// disk space. Later runs reuse it until Electron, the name or the icon
// changes. If anything fails it runs plain Electron. Installed builds are
// named by electron-builder and don't use this.
//
//   node scripts/electron-dev.mjs [electron args]   start it, like `electron`
//   node scripts/electron-dev.mjs --print-path      make it if needed, print the exe
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, link, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Bump when the branding below changes, so old copies are remade. */
const BRAND_VERSION = 1;
const STAMP = 'brand.json';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'node_modules', 'electron');
const copiesDir = join(root, 'node_modules', '.poe2pc-electron');
const icon = join(root, 'assets', 'icon.ico');

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

/** The plain Electron binary, as the electron package finds it. */
async function plainElectron() {
  let exe;
  try {
    exe = (await readFile(join(electronDir, 'path.txt'), 'utf8')).trim();
  } catch {
    console.error('electron-dev: Electron is not installed correctly; run npm install (or npm rebuild electron).');
    process.exit(1);
  }
  return join(electronDir, 'dist', exe);
}

/** Hard-links (or copies) every file of `from` into `to`, except `skip` at the top. */
async function mirror(from, to, skip) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name === skip) continue;
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      await mirror(src, dst);
    } else {
      try {
        await link(src, dst);
      } catch {
        await copyFile(src, dst);
      }
    }
  }
}

/** Path of the renamed Electron, made first if needed. Null off Windows. */
async function brandedElectron() {
  if (process.platform !== 'win32') return null;
  const pkg = await readJson(join(root, 'package.json'));
  const productName = pkg.build?.productName || pkg.productName || pkg.name;
  const version = (await readJson(join(electronDir, 'package.json'))).version;
  const iconStat = await stat(icon);
  const key = createHash('sha1')
    .update(JSON.stringify([BRAND_VERSION, productName, iconStat.size, iconStat.mtimeMs]))
    .digest('hex')
    .slice(0, 8);
  const outDir = join(copiesDir, `${version}-${key}`);
  const outExe = join(outDir, `${productName}.exe`);
  if (existsSync(join(outDir, STAMP)) && existsSync(outExe)) return outExe;

  console.log(`electron-dev: naming Electron "${productName}" (first run only, a few seconds)...`);
  const plain = await plainElectron();
  await rm(outDir, { recursive: true, force: true });
  await mirror(dirname(plain), outDir, basename(plain));
  await copyFile(plain, outExe);
  const { rcedit } = await import('rcedit');
  await rcedit(outExe, {
    icon,
    'version-string': {
      FileDescription: productName,
      ProductName: productName,
      InternalName: productName,
      OriginalFilename: `${productName}.exe`,
    },
  });
  await writeFile(join(outDir, STAMP), `${JSON.stringify({ electron: version, productName }, null, 2)}\n`);

  // Older copies (another Electron version or icon). One still running stays.
  for (const entry of await readdir(copiesDir, { withFileTypes: true })) {
    if (entry.isDirectory() && join(copiesDir, entry.name) !== outDir) {
      await rm(join(copiesDir, entry.name), { recursive: true, force: true }).catch(() => {});
    }
  }
  return outExe;
}

const args = process.argv.slice(2);
let exe = null;
try {
  exe = await brandedElectron();
} catch (err) {
  console.warn(`electron-dev: using plain Electron (${err?.message ?? err})`);
}
exe ??= await plainElectron();

if (args[0] === '--print-path') {
  console.log(exe);
  process.exit(0);
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(exe, args, { stdio: 'inherit', env, windowsHide: false });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on('error', (err) => {
  console.error(`electron-dev: could not start ${exe}: ${err.message}`);
  process.exit(1);
});
