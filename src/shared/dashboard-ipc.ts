/**
 * IPC contract of the dashboard window: channel names and payload types shared by
 * src/main/dashboard.ts, src/preload/dashboard.ts and src/renderer/dashboard/dashboard.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { FeatureId, FeatureTile, PageId } from '../core/dashboard';
import type { SessionSnapshot } from '../core/session';

export const DASHBOARD_IPC = {
  /** invoke: the whole dashboard state. */
  load: 'dashboard:load',
  /** invoke(id): opens a feature. */
  launch: 'dashboard:launch',
  /** invoke(name): follows a character ('' = automatic). */
  setCharacter: 'dashboard:set-character',
  /** invoke(on): restarts the session counters now (true) or goes back to the game's launch (false). */
  newSession: 'dashboard:new-session',
  /** invoke: asks for the game's Client.txt with a file dialog. */
  chooseLog: 'dashboard:choose-log',
  /** invoke: shows the dashboard itself (the session stats) instead of an app's page. */
  home: 'dashboard:home',
  /** send(rect): where an app's page goes in the window (the content area, in window pixels). */
  area: 'dashboard:area',
  /** main -> renderer: fresh state (new log lines, every few seconds while open). */
  update: 'dashboard:update',
} as const;

export interface DashboardState {
  version: string;
  tiles: FeatureTile[];
  snapshot: SessionSnapshot;
  /** The Client.txt being read, or null when none was found. */
  logPath: string | null;
  /** The character picked on the dashboard ('' = automatic). */
  picked: string;
  /** True while the log's history is still being read. */
  loading: boolean;
  /**
   * Item art from the trade site by Currency Exchange id ("divine",
   * "waystone-16"): absolute image URLs. Empty until it has loaded, or when
   * the trade site can't be reached (the page then draws its own icons).
   */
  art: Record<string, string>;
  /** What the window shows: the dashboard ('home') or an app's page. */
  page: PageId | 'home';
}

/** The content area an app's page fills, in window pixels. */
export interface PageArea {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Measured with the narrow rail (an app's page on show); main only uses these. */
  narrow?: boolean;
}

/** What the window's preload exposes as `window.dashboard`. */
export interface DashboardBridge {
  load(): Promise<DashboardState>;
  launch(id: FeatureId): Promise<DashboardState>;
  setCharacter(name: string): Promise<DashboardState>;
  newSession(on: boolean): Promise<DashboardState>;
  chooseLog(): Promise<DashboardState>;
  home(): Promise<DashboardState>;
  setArea(area: PageArea): void;
  onUpdate(listener: (state: DashboardState) => void): void;
}
