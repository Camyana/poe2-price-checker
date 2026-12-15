import { userActivity, type UserActivity } from '../trade/activity';
import type { TradeApi } from '../trade/trade-api';
import type { FetchedListing, SearchQuery } from '../trade/types';

/** Where unique art is kept between runs (main keeps it in a JSON file). */
export interface UniqueArtStore {
  load(): Record<string, string>;
  save(art: Record<string, string>): void;
}

/** A unique to find art for: its name and the base type it uses. */
export interface UniqueArtRequest {
  name: string;
  type: string;
}

export interface UniqueArtOptions {
  store?: UniqueArtStore;
  /**
   * Share of each short rate limit window the lookups leave free, so a price
   * check never waits on them. Default 0.4.
   */
  reserve?: number;
  /** The same for the long windows (5 minutes and up). Default 0.5. */
  longReserve?: number;
  /** Gives up rather than wait longer than this for rate limit room. Default 60s. */
  maxWaitMs?: number;
  /** Tests pass a fake one. */
  sleep?: (ms: number) => Promise<void>;
  /** Lookups wait while a price check runs. Default: the app's tracker. */
  activity?: UserActivity;
}

/**
 * The art of each unique, by name, for the picker an unidentified unique
 * shows. An unidentified unique already wears its own art in the game, so
 * the art says which of the uniques on its base it is.
 *
 * The art comes from the trade site's listings: every search that fetches a
 * unique remembers its art, and a unique not seen yet is looked up with one
 * search by name and a fetch of one listing. Art doesn't change, so it is
 * kept on disk and each unique is looked up once.
 */
export class UniqueArt {
  private readonly art = new Map<string, string>();
  private readonly pending = new Map<string, Promise<string | undefined>>();
  /** Looked up, but nothing is listed: not asked again this session. */
  private readonly unlisted = new Set<string>();

  constructor(private readonly options: UniqueArtOptions = {}) {
    try {
      for (const [name, icon] of Object.entries(options.store?.load() ?? {})) {
        if (typeof icon === 'string' && icon) this.art.set(name, icon);
      }
    } catch {
      // A missing or broken file: start empty, it fills up again.
    }
  }

  get(name: string): string | undefined {
    return this.art.get(name);
  }

  /** Remembers the art of every named unique among fetched listings. */
  remember(fetched: (FetchedListing | null | undefined)[]): void {
    let changed = false;
    for (const entry of fetched) {
      const item = entry?.item;
      if (!item || item.rarity !== 'Unique') continue;
      const { name, icon } = item;
      if (typeof name !== 'string' || !name || typeof icon !== 'string' || !icon) continue;
      changed = this.set(name, icon) || changed;
    }
    if (changed) this.save();
  }

  /**
   * Finds the art of uniques not seen yet, one at a time, calling `onArt` as
   * each is found. Each lookup waits for rate limit room so price checks keep
   * theirs. `leagues`: where to look, in order (the current league, then
   * Standard for a unique nobody is selling there).
   */
  async lookup(
    api: TradeApi,
    leagues: string[],
    uniques: UniqueArtRequest[],
    onArt: (name: string, icon: string) => void,
  ): Promise<void> {
    for (const unique of uniques) {
      const icon = this.art.get(unique.name) ?? (await this.lookupOne(api, leagues, unique));
      if (icon) onArt(unique.name, icon);
    }
  }

  private lookupOne(api: TradeApi, leagues: string[], unique: UniqueArtRequest): Promise<string | undefined> {
    if (this.unlisted.has(unique.name)) return Promise.resolve(undefined);
    let pending = this.pending.get(unique.name);
    if (!pending) {
      pending = this.search(api, leagues, unique).finally(() => this.pending.delete(unique.name));
      this.pending.set(unique.name, pending);
    }
    return pending;
  }

  private async search(api: TradeApi, leagues: string[], unique: UniqueArtRequest): Promise<string | undefined> {
    for (const league of leagues) {
      if (!(await this.waitForRoom(api, 'search'))) return undefined;
      const found = await api.search(league, artQuery(unique));
      if (!found.result.length) continue;
      if (!(await this.waitForRoom(api, 'fetch'))) return undefined;
      const fetched = await api.fetch(found.id, found.result.slice(0, 1));
      // Every listing of a search by name is that unique, named or not (an
      // unidentified copy may come back without its name).
      const icon = fetched.map((f) => f?.item?.icon).find((i): i is string => typeof i === 'string' && i !== '');
      if (icon) {
        if (this.set(unique.name, icon)) this.save();
        return icon;
      }
    }
    this.unlisted.add(unique.name);
    return undefined;
  }

  /**
   * Waits until a request leaves the reserve free and no price check is
   * running (a lookup sent during one would sit in front of its request).
   * False when that would take too long.
   */
  private async waitForRoom(api: TradeApi, bucket: 'search' | 'fetch'): Promise<boolean> {
    const { reserve = 0.4, longReserve = 0.5, maxWaitMs = 60_000, activity = userActivity } = this.options;
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let waited = 0;
    for (;;) {
      const wait = Math.max(api.roomWait(bucket, reserve, longReserve), activity.holdMs(0));
      if (wait <= 0) return true;
      if (waited + wait > maxWaitMs) return false;
      await sleep(wait);
      waited += wait;
    }
  }

  private set(name: string, icon: string): boolean {
    if (this.art.get(name) === icon) return false;
    this.art.set(name, icon);
    return true;
  }

  private save(): void {
    try {
      this.options.store?.save(Object.fromEntries(this.art));
    } catch {
      // Kept in memory; the next save tries again.
    }
  }
}

/** Any listing of one unique, in any status: only its art is wanted. */
export function artQuery(unique: UniqueArtRequest): SearchQuery {
  return {
    query: {
      status: { option: 'any' },
      name: unique.name,
      type: unique.type,
      filters: { type_filters: { filters: { rarity: { option: 'unique' } } } },
    },
    sort: { price: 'asc' },
  };
}
