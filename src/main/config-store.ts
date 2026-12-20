import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mergeConfig, type AppConfig } from '../core/config';
import { log } from './logger';

/** Reads and writes config.json in the app's user data folder. */
export class ConfigStore {
  readonly path = join(app.getPath('userData'), 'config.json');
  private current: AppConfig = mergeConfig({});

  get(): AppConfig {
    return this.current;
  }

  load(): AppConfig {
    // A copy of the defaults: settings changed in the app (hotkeys on the
    // Keybinds page) must never change DEFAULT_CONFIG itself.
    if (!existsSync(this.path)) {
      this.current = mergeConfig({});
      this.save();
      return this.current;
    }
    try {
      this.current = mergeConfig(JSON.parse(readFileSync(this.path, 'utf8')));
    } catch (err) {
      log.error(`Could not read ${this.path}, using defaults`, err);
      this.current = mergeConfig({});
    }
    return this.current;
  }

  save(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.current, null, 2) + '\n', 'utf8');
  }
}
