/**
 * What the tray menu says about app updates (src/main/updater.ts). Kept free
 * of Electron so it can be unit tested.
 */
export type UpdateState =
  /** Not a packaged install (dev copy, e2e run): updates are off. */
  | { kind: 'off' }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; checkedAt: number }
  | { kind: 'downloading'; version: string; percent: number }
  /** Downloaded; it installs on quit, or now from the tray. */
  | { kind: 'ready'; version: string }
  | { kind: 'error'; message: string };

export interface UpdateMenuItem {
  label: string;
  /** What clicking it does. */
  action: 'check' | 'install' | 'none';
}

export function updateMenuItem(state: UpdateState, version: string): UpdateMenuItem {
  switch (state.kind) {
    case 'off':
      return { label: `Version ${version} (dev copy, no auto-updates)`, action: 'none' };
    case 'idle':
      return { label: `Check for updates (v${version})`, action: 'check' };
    case 'checking':
      return { label: 'Checking for updates...', action: 'none' };
    case 'current':
      return { label: `Up to date (v${version}), check again`, action: 'check' };
    case 'downloading':
      return { label: `Downloading v${state.version}... ${Math.floor(state.percent)}%`, action: 'none' };
    case 'ready':
      return { label: `Restart to update to v${state.version}`, action: 'install' };
    case 'error':
      return { label: `Update check failed (v${version}), try again`, action: 'check' };
  }
}

/**
 * Download progress worth redrawing the tray menu for: the first report and
 * then every 10%, so a fast download doesn't rebuild the menu hundreds of times.
 */
export function progressStep(previous: number | null, percent: number): boolean {
  if (previous === null) return true;
  return Math.floor(percent / 10) !== Math.floor(previous / 10);
}

/** The strip along the bottom of the main window while an update is on its way or waiting to install. */
export interface UpdateBanner {
  kind: 'downloading' | 'ready';
  version: string;
  title: string;
  detail: string;
  /** Whole percent downloaded; only while downloading. */
  percent?: number;
}

/**
 * The banner for this update state, or null when there is nothing to say.
 * `hidden` is a version the player closed the banner for: it stays closed
 * until a newer one comes. A download says so too, so a player whose app
 * looks the same knows a new version is on its way.
 */
export function updateBanner(state: UpdateState, hidden: string | null = null): UpdateBanner | null {
  if (state.kind !== 'downloading' && state.kind !== 'ready') return null;
  if (hidden === state.version) return null;
  if (state.kind === 'ready') {
    return {
      kind: 'ready',
      version: state.version,
      title: `Update ready: v${state.version}`,
      detail: 'It installs by itself when you quit the app, or restart now to update.',
    };
  }
  const percent = Math.max(0, Math.min(100, Math.floor(state.percent)));
  return {
    kind: 'downloading',
    version: state.version,
    title: `Downloading update v${state.version}... ${percent}%`,
    detail: 'It installs by itself when you quit the app, once downloaded.',
    percent,
  };
}
