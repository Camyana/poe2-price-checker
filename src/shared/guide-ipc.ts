/**
 * IPC contract of the campaign guide overlay: channel names and payload types shared by
 * src/main/campaign-guide.ts, src/preload/guide.ts and src/renderer/guide/guide.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { GuideView } from '../core/guide/engine';

/** IPC channel names for the campaign guide overlay. */
export const GUIDE_IPC = {
  state: 'guide:state',
  next: 'guide:next',
  prev: 'guide:prev',
  lock: 'guide:lock',
  unlock: 'guide:unlock',
  hover: 'guide:hover',
  resize: 'guide:resize',
} as const;

export interface GuideState {
  view: GuideView;
  /** True while the overlay is click-through; false while you move it. */
  locked: boolean;
  /** The Client.txt being followed, or null when none was found. */
  logPath: string | null;
  /** Hotkey labels for the footer, e.g. "Ctrl+Shift+Right". */
  hotkeys: { next: string; prev: string; toggle: string };
  opacity: number;
}

/** What the guide preload exposes as `window.guide`. */
export interface GuideBridge {
  onState(listener: (state: GuideState) => void): void;
  next(): void;
  prev(): void;
  /** Locks the overlay in place (click-through again). */
  lock(): void;
  /** Unlocks it so it can be dragged (the corner move button). */
  unlock(): void;
  /**
   * The pointer is over a control: take clicks while true, even when locked.
   * Everywhere else stays click-through.
   */
  hover(over: boolean): void;
  /** Tells main how tall the content is so the window fits it. */
  resize(height: number): void;
}
