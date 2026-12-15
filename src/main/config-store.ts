import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_CONFIG, mergeConfig, type AppConfig } from '../core/config';
import { log } from './logger';

/** Reads and writes config.json in the app's user data folder. */
export class ConfigStore {
  readonly path = join(app.getPath('userData'), 'config.json');
  private current: AppConfig = DEFAULT_CONFIG;

  get(): AppConfig {
    return this.current;
  }

  load(): AppConfig {
    if (!existsSync(this.path)) {
      this.current = DEFAULT_CONFIG;
      this.save();
      return this.current;
    }
    try {
      this.current = mergeConfig(JSON.parse(readFileSync(this.path, 'utf8')));
    } catch (err) {
      log.error(`Could not read ${this.path}, using defaults`, err);
      this.current = DEFAULT_CONFIG;
    }
    return this.current;
  }

  save(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(this.current, null, 2) + '\n', 'utf8');
  }
}
