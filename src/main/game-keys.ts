import { app } from 'electron';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { altPinsPopups } from '../core/game-keys';

/**
 * Follows PoE2's key bindings file (Documents\My Games\Path of Exile 2\
 * poe2_production_Config.ini), re-reading it when the game saves a change.
 */
export class GameKeyBindings {
  private file?: string;
  private cached?: { file: string; mtimeMs: number; altPins: boolean };

  /** See altPinsPopups() in core/game-keys.ts. */
  altPinsPopups(): boolean {
    try {
      const file = (this.file ??= findConfigFile());
      if (!file) return altPinsPopups(undefined);
      const { mtimeMs } = statSync(file);
      if (this.cached?.file !== file || this.cached.mtimeMs !== mtimeMs) {
        this.cached = { file, mtimeMs, altPins: altPinsPopups(readFileSync(file, 'utf8')) };
      }
      return this.cached.altPins;
    } catch {
      this.file = undefined; // moved or not there yet: look again next time
      return altPinsPopups(undefined);
    }
  }
}

function findConfigFile(): string | undefined {
  const dir = join(app.getPath('documents'), 'My Games', 'Path of Exile 2');
  const names = readdirSync(dir).filter((n) => /^poe2_.*_Config\.ini$/i.test(n));
  const name = names.find((n) => /^poe2_production_Config\.ini$/i.test(n)) ?? names[0];
  return name ? join(dir, name) : undefined;
}
