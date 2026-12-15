import { app } from 'electron';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { UniqueArtStore } from '../core/pricing/unique-art';
import { log } from './logger';

/**
 * Unique art for the unidentified unique picker, in unique-art.json in the
 * settings folder: each unique's art is looked up once and kept.
 */
export function uniqueArtFile(): UniqueArtStore {
  const file = join(app.getPath('userData'), 'unique-art.json');
  let writing = Promise.resolve();
  return {
    load: () => JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>,
    save: (art) => {
      const text = JSON.stringify(art, null, 1) + '\n';
      writing = writing.then(() => writeFile(file, text, 'utf8')).catch((err) => log.warn('Could not save unique art', err));
    },
  };
}
