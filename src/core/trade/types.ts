/** Shapes of the official PoE2 trade API (www.pathofexile.com/api/trade2). */

export interface TradeLeague {
  id: string;
  realm?: string;
  text?: string;
}

export interface TradeStatEntry {
  id: string; // e.g. "explicit.stat_3299347043"
  text: string; // e.g. "+# to maximum Life"
  type: string; // e.g. "explicit"
}

export interface TradeStatGroup {
  id: string;
  label: string;
  entries: TradeStatEntry[];
}

export interface TradeStaticEntry {
  id: string; // e.g. "exalted"
  text: string; // e.g. "Exalted Orb"
  image?: string;
}

export interface TradeStaticGroup {
  id: string;
  label: string | null;
  entries: TradeStaticEntry[];
}

export interface TradeItemEntry {
  type: string;
  name?: string;
  text?: string;
  flags?: { unique?: boolean };
  /** Tells apart versions of one unique (e.g. "legacy"). */
  disc?: string;
}

export interface TradeItemGroup {
  id: string;
  label: string;
  entries: TradeItemEntry[];
}

export interface Range {
  min?: number;
  max?: number;
}

export interface StatFilter {
  id: string;
  value?: Range;
  disabled?: boolean;
}

export interface SearchQuery {
  query: {
    status: { option: string };
    name?: string;
    type?: string;
    stats?: { type: 'and' | 'count' | 'not'; filters: StatFilter[]; value?: Range }[];
    filters?: Record<string, { filters: Record<string, unknown>; disabled?: boolean }>;
  };
  sort: Record<string, 'asc' | 'desc'>;
}

export interface SearchResponse {
  id: string;
  complexity?: number;
  result: string[];
  total: number;
}

export interface FetchedListing {
  id: string;
  listing: {
    indexed?: string;
    account?: { name?: string; online?: unknown };
    price?: { type?: string; amount: number; currency: string };
    /** The gold fee of an instant buyout; absent on in-person listings (live, Dec 14). */
    fee?: number;
  };
  item: Record<string, unknown>;
}

export interface FetchResponse {
  result: (FetchedListing | null)[];
}

export interface ExchangeQuery {
  query: {
    status: { option: string };
    have: string[];
    want: string[];
  };
  sort: { have: 'asc' };
  engine: 'new';
}

export interface ExchangeOffer {
  exchange: { currency: string; amount: number };
  item: { currency: string; amount: number; stock?: number };
}

export interface ExchangeResponse {
  id: string;
  total: number;
  result: Record<
    string,
    {
      id: string;
      listing: {
        indexed?: string;
        account?: { name?: string; online?: unknown };
        offers: ExchangeOffer[];
      };
    }
  >;
}
