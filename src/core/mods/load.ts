import data from './mod-data.json';
import { ModDatabase } from './mod-db';
import type { ModData } from './types';

let db: ModDatabase | null = null;

/** The bundled mod table (built by scripts/build-mod-data.mjs), loaded once. */
export function bundledModDatabase(): ModDatabase {
  db ??= new ModDatabase(data as unknown as ModData);
  return db;
}
