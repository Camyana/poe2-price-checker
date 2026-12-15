import type { TradeApi } from '../trade/trade-api';
import { StatIndex } from '../trade/stat-index';
import { BaseTypeIndex, StaticIndex } from '../trade/static-index';

/** Lazily builds the lookup indexes from the trade API's data endpoints. */
export class TradeData {
  readonly stats: () => Promise<StatIndex>;
  readonly static: () => Promise<StaticIndex>;
  readonly baseTypes: () => Promise<BaseTypeIndex>;

  constructor(private readonly api: TradeApi) {
    this.stats = memo(() => api.stats().then((g) => new StatIndex(g)));
    this.static = memo(() => api.static().then((g) => new StaticIndex(g)));
    this.baseTypes = memo(() => api.items().then((g) => new BaseTypeIndex(g)));
  }

  /**
   * Configured league, or the first non-Standard, non-hardcore league.
   * Called on every price check; api.leagues() refreshes its list every 30
   * minutes, so a league that launches mid-session is picked up without a
   * restart.
   */
  async resolveLeague(configured: string): Promise<string> {
    if (configured) return configured;
    const leagues = await this.api.leagues();
    const realm = leagues.filter((l) => !l.realm || l.realm === this.api.realm);
    const softcore = realm.filter(
      (l) => !/standard|hardcore|ruthless|\bhc\b|ssf/i.test(l.id),
    );
    // No challenge league running: Standard, never Hardcore/SSF by accident.
    return softcore[0]?.id ?? 'Standard';
  }
}

/** Caches a promise, but forgets it if it rejects so the next call retries. */
function memo<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | undefined;
  return () => {
    if (!cached) {
      cached = load();
      cached.catch(() => (cached = undefined));
    }
    return cached;
  };
}
