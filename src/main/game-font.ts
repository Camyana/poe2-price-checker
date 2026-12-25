import { app } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GAME_FONT_FILE, gameFontCss } from '../core/appearance';
import { log } from './logger';

/**
 * Gives the app's pages the player's own copy of the game's font, from `dir`.
 * The app reads the file itself because the font must not be installed in
 * Windows: the game then uses that copy in place of its own, and its "ffi" is
 * blank ("Suffix" reads "Su x" in game, Dec 24 2026). Its licence forbids
 * shipping it, so without the file the pages use the bundled Marcellus SC.
 * Call it before any window opens, so it sees every page load.
 */
export function useGameFont(dir: string): void {
  const file = join(dir, GAME_FONT_FILE);
  app.on('web-contents-created', (_e, contents) => {
    contents.on('dom-ready', () => {
      if (!contents.getURL().startsWith('file:') || !existsSync(file)) return;
      contents.insertCSS(gameFontCss(pathToFileURL(file).href)).catch((err: unknown) => {
        if (!contents.isDestroyed()) log.warn('Game font: could not add it to a page', err);
      });
    });
  });
}
