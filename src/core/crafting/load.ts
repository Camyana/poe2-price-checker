import data from './craft-data.json';
import { CraftPools } from './pools';
import type { CraftData } from './types';

let pools: CraftPools | null = null;

/** The bundled modifier pools (built by scripts/build-craft-data.mjs), loaded once. */
export function bundledCraftPools(): CraftPools {
  pools ??= new CraftPools(data as unknown as CraftData);
  return pools;
}
