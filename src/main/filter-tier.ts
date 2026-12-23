import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseFilter, plainTierItems } from '../core/filter';
import { basesFromFilter } from '../core/pricing/base-value-lists';
import type { BaseCheck } from '../core/pricing/base-values';

/** The S tier of the loot filter the game uses, as Map history watches for it. */
export interface FilterTier {
  /** The filter's name, without ".filter". */
  name: string;
  items: string[];
  /** Changes when the filter is saved or another one is picked. */
  stamp: string;
}

/** The white bases the filter calls valuable, for the Valuable bases page. */
export interface FilterBases {
  name: string;
  checks: BaseCheck[];
}

/**
 * Reads the S tier of the loot filter picked in the game's options (the
 * same filter /reloaditemfilter reloads), again only when the file changes.
 */
export class LootFilterTier {
  private cached?: { path: string; mtimeMs: number; tier: FilterTier };

  constructor(
    /** The picked filter's file name ("My filter.filter"), or undefined. */
    private readonly picked: () => string | undefined,
    /** The folder the game reads filters from. */
    private readonly folder: () => string,
  ) {}

  read(): FilterTier | { problem: string } {
    const file = this.picked();
    if (!file) return { problem: 'No loot filter is picked in the game.' };
    const path = join(this.folder(), basename(file));
    const name = basename(file).replace(/\.filter$/i, '');
    let mtimeMs: number;
    try {
      mtimeMs = statSync(path).mtimeMs;
    } catch {
      return { problem: `${name} was not found.` };
    }
    if (this.cached?.path === path && this.cached.mtimeMs === mtimeMs) return this.cached.tier;
    try {
      const items = plainTierItems(parseFilter(readFileSync(path, 'utf8')), 's');
      const tier = { name, items, stamp: `${path}|${mtimeMs}` };
      this.cached = { path, mtimeMs, tier };
      return tier;
    } catch (err) {
      return { problem: `${name} couldn't be read (${err instanceof Error ? err.message : String(err)}).` };
    }
  }

  /** The filter's valuable white bases. Read when the page opens, so nothing is kept. */
  readBases(): FilterBases | { problem: string } {
    const file = this.picked();
    if (!file) return { problem: 'No loot filter is picked in the game.' };
    const name = basename(file).replace(/\.filter$/i, '');
    try {
      return { name, checks: basesFromFilter(parseFilter(readFileSync(join(this.folder(), basename(file)), 'utf8'))) };
    } catch (err) {
      return { problem: `${name} couldn't be read (${err instanceof Error ? err.message : String(err)}).` };
    }
  }
}

export function isFilterTier(value: FilterTier | { problem: string }): value is FilterTier {
  return 'items' in value;
}
