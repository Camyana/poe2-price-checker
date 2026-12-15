/**
 * IPC contract of the mod tier panel: channel names and payload types shared by
 * src/main/tier-checker.ts, src/preload/tiers.ts and src/renderer/tiers/tiers.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { TierReport } from '../core/mods/types';

/** IPC channel names for the mod tier checker panel. */
export const TIERS_IPC = {
  state: 'tiers:state',
  resize: 'tiers:resize',
  close: 'tiers:close',
} as const;

export type TiersState =
  | { status: 'result'; report: TierReport; hotkey: string }
  | { status: 'error'; message: string; hotkey: string };

/** What the tier checker preload exposes as `window.tiers`. */
export interface TiersBridge {
  onState(listener: (state: TiersState) => void): void;
  /** Tells main how tall the content is so the window fits it. */
  resize(height: number): void;
  close(): void;
}
