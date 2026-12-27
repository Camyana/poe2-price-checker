/**
 * IPC contract of the Appearance window: channel names and payload types shared by
 * src/main/appearance.ts, src/preload/appearance.ts and src/renderer/appearance/appearance.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { AppearanceSettings } from '../core/appearance';
import type { CustomTheme, ThemeFile } from '../core/custom-themes';

/** IPC channels of the Appearance window (invoke/handle, but for themesChanged: main sends that). */
export const APPEARANCE_IPC = {
  get: 'appearance:get',
  set: 'appearance:set',
  reset: 'appearance:reset',
  themes: 'appearance:themes',
  themesChanged: 'appearance:themes-changed',
  createTheme: 'appearance:create-theme',
  saveTheme: 'appearance:save-theme',
  deleteTheme: 'appearance:delete-theme',
  pasteTheme: 'appearance:paste-theme',
  copyTheme: 'appearance:copy-theme',
  choosePicture: 'appearance:choose-picture',
  openThemes: 'appearance:open-themes',
  copyInstructions: 'appearance:copy-instructions',
} as const;

/** Everything the window edits. */
export interface AppearanceState {
  appearance: AppearanceSettings;
  /** The price check overlay's zoom (config overlay.scale). */
  overlayScale: number;
}

/** The player's own themes, from the files in styles/overlay/. */
export interface OwnThemes {
  themes: CustomTheme[];
  /** The folder's pictures by file name, and the address each loads from. */
  pictures: Record<string, string>;
}

/** A theme that was added and is now in use, or why not. */
export type ThemeAdded = { id: string; state: AppearanceState; own: OwnThemes } | { error: string };

/** What the window's preload exposes as `window.appearance`. */
export interface AppearanceBridge {
  get(): Promise<AppearanceState>;
  /** Applies to every overlay at once and saves; returns the settings as kept (limits applied). */
  set(state: AppearanceState): Promise<AppearanceState>;
  /** Back to the defaults. */
  reset(): Promise<AppearanceState>;
  themes(): Promise<OwnThemes>;
  /** The themes folder changed, by this window or anything else. */
  onThemes(callback: (own: OwnThemes) => void): void;
  /** Copies the theme with this id into a new file and uses it. */
  createTheme(from: string): Promise<ThemeAdded>;
  saveTheme(id: string, content: ThemeFile): Promise<void>;
  /** To the recycle bin. If it was in use, the built-in it was based on is used instead. */
  deleteTheme(id: string): Promise<AppearanceState>;
  /** Adds the theme on the clipboard and uses it. */
  pasteTheme(): Promise<ThemeAdded>;
  /** Copies the theme's file to the clipboard. */
  copyTheme(id: string): Promise<void>;
  /** Asks for a picture and copies it into the themes folder; null when cancelled. */
  choosePicture(): Promise<{ file: string } | { error: string } | null>;
  /** Shows the themes folder in Explorer. */
  openThemes(): Promise<void>;
  /** Copies what an AI agent needs to write a theme. */
  copyInstructions(): Promise<void>;
}
