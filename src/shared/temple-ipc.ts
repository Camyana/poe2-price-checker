/**
 * IPC contract of the temple snake planner: channel names and payload types
 * shared by src/main/temple-panel.ts, src/preload/temple.ts and
 * src/renderer/temple/temple.ts. A new call touches all four files ("Add an
 * IPC call" in AGENTS.md).
 */
import type { Tile } from '../core/temple/board';
import type { BoardGrid, HandRead, MedallionSpot } from '../core/temple/screen';

/** IPC channel names for the temple planner (Ctrl+Q over the Temple Console). */
export const TEMPLE_IPC = {
  state: 'temple:state',
  hover: 'temple:hover',
  reread: 'temple:reread',
  close: 'temple:close',
} as const;

/** What was read off the Temple Console. Places are in the window's CSS pixels: it covers the display. */
export interface TempleState {
  grid: BoardGrid;
  board: (Tile | null)[];
  hand: HandRead;
  medallions: MedallionSpot[];
  /** Squares with something on them that wasn't recognised. */
  unsure: number[];
  hotkey: string;
}

/** What the planner's preload exposes as `window.temple`. */
export interface TempleBridge {
  onState(listener: (state: TempleState) => void): void;
  /** The pointer is over the panel, so clicks are for it; everywhere else they go to the game. */
  hover(over: boolean): void;
  /** Looks at the screen again. */
  reread(): void;
  close(): void;
}
