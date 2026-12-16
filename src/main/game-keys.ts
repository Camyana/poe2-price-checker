import { app } from 'electron';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { altPinsPopups, enterOpensChat, selectedItemFilter } from '../core/game-keys';

/**
 * Follows PoE2's settings file (Documents\My Games\Path of Exile 2\
 * poe2_production_Config.ini): its key bindings and the picked item filter.
 * The file is read again whenever the game saves a change.
 */
export class GameKeyBindings {
  private file?: string;
  private cached?: { file: string; mtimeMs: number; text: string };

  /** See altPinsPopups() in core/game-keys.ts. */
  altPinsPopups(): boolean {
    return altPinsPopups(this.read());
  }

  /** See enterOpensChat() in core/game-keys.ts. */
  enterOpensChat(): boolean {
    return enterOpensChat(this.read());
  }

  /** See selectedItemFilter() in core/game-keys.ts. */
  itemFilter(): string | undefined {
    return selectedItemFilter(this.read());
  }

  /** The file's text, or undefined when there is none. */
  private read(): string | undefined {
    try {
      const file = (this.file ??= findConfigFile());
      if (!file) return undefined;
      const { mtimeMs } = statSync(file);
      if (this.cached?.file !== file || this.cached.mtimeMs !== mtimeMs) {
        this.cached = { file, mtimeMs, text: readFileSync(file, 'utf8') };
      }
      return this.cached.text;
    } catch {
      this.file = undefined; // moved or not there yet: look again next time
      return undefined;
    }
  }
}

function findConfigFile(): string | undefined {
  const dir = join(app.getPath('documents'), 'My Games', 'Path of Exile 2');
  const names = readdirSync(dir).filter((n) => /^poe2_.*_Config\.ini$/i.test(n));
  const name = names.find((n) => /^poe2_production_Config\.ini$/i.test(n)) ?? names[0];
  return name ? join(dir, name) : undefined;
}
