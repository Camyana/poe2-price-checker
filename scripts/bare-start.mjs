// What the renamed Electron does when it is started on its own, without the
// app's folder: open the app, not Electron's welcome screen.
//
// Windows starts "PoE2 Buddy.exe" bare in ways the app can't prevent. The first
// time a run shows a notification, Electron itself points the Start menu entry
// named after the exe ("PoE2 Buddy", the one install-shortcut.ps1 made) at the
// bare exe, and it has Windows start that same exe when an old notification is
// clicked (Dec 30 2026, Electron 45.7.0: windows_toast_activator.cc). A
// taskbar pin does it too.
//
// scripts/electron-dev.mjs copies this file into the renamed copy as
// resources\app\index.mjs, which Electron loads before its own default app.
// Started with a path or an option of Electron's, nothing changes. Bump
// BRAND_VERSION there when you edit this file.
import { fileURLToPath } from 'node:url';

/** Options Electron's default app answers itself, without an app to run. */
const ELECTRON_OPTIONS = /^(--version|-v|--abi|-a|--interactive|-i|-repl|--app=.*|--test-type=webdriver)$/;

const args = process.argv.slice(1);
if (!args.some((arg) => !arg.startsWith('-') || ELECTRON_OPTIONS.test(arg))) {
  // From node_modules\.poe2pc-electron\<copy>\resources\app up to the repo.
  // launch.cjs is what the Start menu shortcut runs: build if needed, then start.
  process.argv.splice(1, args.length, fileURLToPath(new URL('../../../../../scripts/launch.cjs', import.meta.url)));
}
await import(new URL('../default_app.asar/main.js', import.meta.url).href);
