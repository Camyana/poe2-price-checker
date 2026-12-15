// Start menu launcher, created by `npm run install-shortcut`.
//
// The shortcut runs this file with the repo's own electron.exe, which is a GUI
// program, so no console window opens. It does what `npm start` does: rebuild
// dist/ when the source is newer than the last build, then start the app and
// exit. If the app is already running (it lives in the tray), it does nothing.
const { app, dialog } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const { existsSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const pkg = require(join(root, 'package.json'));
const builtEntry = join(root, pkg.main);
const buildInputs = ['src', 'scripts/build.mjs', 'package.json', 'package-lock.json'];

function newestChange(path) {
  const stat = statSync(path);
  if (!stat.isDirectory()) return stat.mtimeMs;
  let newest = stat.mtimeMs;
  for (const name of readdirSync(path)) newest = Math.max(newest, newestChange(join(path, name)));
  return newest;
}

function buildIsStale() {
  if (!existsSync(builtEntry)) return true;
  const builtAt = statSync(builtEntry).mtimeMs;
  return buildInputs
    .map((input) => join(root, input))
    .some((input) => existsSync(input) && newestChange(input) > builtAt);
}

function build() {
  // electron.exe doubles as Node here, so this works without node on PATH.
  const result = spawnSync(process.execPath, [join(root, 'scripts', 'build.mjs')], {
    cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    encoding: 'utf8',
  });
  if (result.status === 0) return true;
  const output = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim();
  dialog.showErrorBox(
    'PoE2 Price Checker could not build',
    `${output.slice(-3000) || String(result.error)}\n\nFix the error, or run "npm start" in ${root} to see it in full.`,
  );
  return false;
}

// The app's own exe name in Task Manager: scripts/electron-dev.mjs makes (once)
// a renamed copy of electron.exe and prints its path. Plain electron.exe if not.
function appExe() {
  const result = spawnSync(process.execPath, [join(root, 'scripts', 'electron-dev.mjs'), '--print-path'], {
    cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    encoding: 'utf8',
    timeout: 120000,
  });
  const exe = result.status === 0 ? (result.stdout ?? '').trim().split(/\r?\n/).pop() : '';
  return exe && existsSync(exe) ? exe : process.execPath;
}

function main() {
  // Borrow the app's identity so its single-instance lock is visible from here.
  const appName = pkg.productName || pkg.name;
  app.setName(appName);
  app.setPath('userData', join(app.getPath('appData'), appName));
  if (!app.requestSingleInstanceLock()) return 0;
  app.releaseSingleInstanceLock();

  if (buildIsStale() && !build()) return 1;

  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(appExe(), [root], { cwd: root, env, detached: true, stdio: 'ignore' }).unref();
  return 0;
}

let code = 1;
try {
  code = main();
} catch (err) {
  dialog.showErrorBox('PoE2 Price Checker could not start', String(err?.stack ?? err));
}
app.exit(code);
