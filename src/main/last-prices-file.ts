import { app } from 'electron';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LastPricesStore } from '../core/pricing/last-prices';
import { log } from './logger';

/**
 * The last price check of each unique (see core/pricing/last-prices.ts), in
 * last-prices.json in the settings folder.
 */
export function lastPricesFile(): LastPricesStore {
  const file = join(app.getPath('userData'), 'last-prices.json');
  let writing = Promise.resolve();
  return {
    load: () => JSON.parse(readFileSync(file, 'utf8')) as unknown,
    save: (data) => {
      const text = JSON.stringify(data) + '\n';
      writing = writing.then(() => writeFile(file, text, 'utf8')).catch((err) => log.warn('Could not save the last unique prices', err));
    },
  };
}
