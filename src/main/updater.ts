/**
 * Auto-update from GitHub Releases (electron-updater).
 *
 * Installed copies check the repo in package.json "build.publish" shortly
 * after start and every few hours, download a newer release in the
 * background, and install it when the app quits. The tray menu shows the
 * state and can restart into the update straight away. Dev copies (npm start)
 * and e2e runs never check: only a packaged install has an app-update.yml.
 *
 * Publishing a release: npm run release (scripts/release.mjs).
 *
 * Testing an update on a scratch install: start the installed exe with
 * POE2PC_USER_DATA set to a scratch folder (so it runs beside a dev copy) and
 * POE2PC_UPDATE_TEST=1, which installs a downloaded update at once, as a click
 * on the Update ready notification would.
 */
import { app, Notification } from 'electron';
import { autoUpdater } from 'electron-updater';
import { progressStep, updateMenuItem, type UpdateMenuItem, type UpdateState } from '../core/update-status';
import { log } from './logger';
import { isInstalledBuild } from './voices-dir';

const FIRST_CHECK_MS = 20_000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
/** package.json "build.appId": Windows needs it to show the app's notifications. */
const APP_ID = 'dev.local.poe2-price-checker';

export class Updater {
  state: UpdateState;
  /** Called when the state changes, to redraw the tray menu. */
  onChange: () => void = () => undefined;
  private manual = false;
  private lastPercent: number | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor() {
    // Not app.isPackaged alone: a copy run from source under its renamed exe says it is packaged too.
    const installed = isInstalledBuild({ isPackaged: app.isPackaged, appPath: app.getAppPath(), resourcesPath: process.resourcesPath });
    const off = !installed || process.env.POE2PC_E2E === '1' || process.env.POE2PC_NO_UPDATES === '1';
    this.state = off ? { kind: 'off' } : { kind: 'idle' };
    if (off) return;

    app.setAppUserModelId(APP_ID);
    autoUpdater.logger = log;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => this.set({ kind: 'checking' }));
    autoUpdater.on('update-not-available', () => {
      this.set({ kind: 'current', checkedAt: Date.now() });
      if (this.manual) this.notify('No update yet', `You have the latest version (v${app.getVersion()}).`);
      this.manual = false;
    });
    autoUpdater.on('update-available', (info) => {
      this.lastPercent = null;
      this.set({ kind: 'downloading', version: info.version, percent: 0 });
      if (this.manual) this.notify(`Downloading v${info.version}`, 'It installs when you quit, or restart from the tray menu once it is ready.');
      this.manual = false;
    });
    autoUpdater.on('download-progress', (progress) => {
      if (this.state.kind !== 'downloading' || !progressStep(this.lastPercent, progress.percent)) return;
      this.lastPercent = progress.percent;
      this.set({ ...this.state, percent: progress.percent });
    });
    autoUpdater.on('update-downloaded', (info) => {
      this.set({ kind: 'ready', version: info.version });
      if (process.env.POE2PC_UPDATE_TEST === '1') {
        this.install();
        return;
      }
      this.notify(
        `Update ready: v${info.version}`,
        'It installs when you quit the app. Click here to restart and update now.',
        () => this.install(),
      );
    });
    autoUpdater.on('error', (err) => {
      log.warn('Update check failed', err);
      // A failed download keeps an update that is already waiting.
      if (this.state.kind === 'ready') return;
      this.set({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      if (this.manual) this.notify('Update check failed', 'Check your connection and try again from the tray menu.');
      this.manual = false;
    });
  }

  get enabled(): boolean {
    return this.state.kind !== 'off';
  }

  /** Starts the background checks. */
  start(): void {
    if (!this.enabled || this.timer) return;
    setTimeout(() => this.check(), FIRST_CHECK_MS).unref();
    this.timer = setInterval(() => this.check(), CHECK_EVERY_MS);
    this.timer.unref();
  }

  /** Checks now. manual = the player asked, so say what happened even if nothing changed. */
  check(manual = false): void {
    if (!this.enabled || this.state.kind === 'checking' || this.state.kind === 'downloading' || this.state.kind === 'ready') return;
    this.manual = manual;
    // Failures also arrive as 'error' events, which report them.
    autoUpdater.checkForUpdates().catch(() => undefined);
  }

  /** Quits and runs the downloaded installer, then starts the new version. */
  install(): void {
    if (this.state.kind !== 'ready') return;
    log.info(`Restarting to install v${this.state.version}`);
    autoUpdater.quitAndInstall(true, true);
  }

  /** The tray menu entry for the current state. */
  menuItem(): UpdateMenuItem {
    return updateMenuItem(this.state, app.getVersion());
  }

  private set(state: UpdateState): void {
    this.state = state;
    this.onChange();
  }

  private notify(title: string, body: string, onClick?: () => void): void {
    if (!Notification.isSupported()) return;
    const note = new Notification({ title, body, silent: true });
    if (onClick) note.on('click', onClick);
    note.show();
  }
}
