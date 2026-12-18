/**
 * IPC contract of the Appearance window: channel names and payload types shared by
 * src/main/appearance.ts, src/preload/appearance.ts and src/renderer/appearance/appearance.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { AppearanceSettings } from '../core/appearance';

/** IPC channels of the Appearance window (all invoke/handle). */
export const APPEARANCE_IPC = {
  get: 'appearance:get',
  set: 'appearance:set',
  reset: 'appearance:reset',
} as const;

/** Everything the window edits. */
export interface AppearanceState {
  appearance: AppearanceSettings;
  /** The price check overlay's zoom (config overlay.scale). */
  overlayScale: number;
}

/** What the window's preload exposes as `window.appearance`. */
export interface AppearanceBridge {
  get(): Promise<AppearanceState>;
  /** Applies to every overlay at once and saves; returns the settings as kept (limits applied). */
  set(state: AppearanceState): Promise<AppearanceState>;
  /** Back to the defaults. */
  reset(): Promise<AppearanceState>;
}
