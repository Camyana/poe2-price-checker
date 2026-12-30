/**
 * Types of the pricing layer: the editable drafts the overlay shows and
 * sends back to be run again (SearchDraft, ExchangeDraft), the PriceResult it
 * draws, the PricingContext every provider gets, and the PriceProvider
 * interface (at the bottom) that a new price source implements.
 */
import type { ParsedItem } from '../item/types';
import type { AppConfig } from '../config';
import type { TradeApi } from '../trade/trade-api';
import type { TradeData } from './trade-data';
import type { Range } from '../trade/types';
import type { MarketSource } from './currency-market';
import type { AffixCounts, ModVerdict } from './mod-value';
import type { ListedItem } from './listed-item';
import type { ValueEstimate } from './estimate';
import type { UniqueArt } from './unique-art';

/** A filter the user can switch on or off in the overlay. */
export interface Toggle<T> {
  enabled: boolean;
  value: T;
}

/**
 * The overlay's Base Type line (see base-type.ts). On: the search's `type`
 * only, as always. Off: no type, every base of the kind (`category`).
 */
export interface BaseTypeToggle {
  enabled: boolean;
  /** The trade site's category id for the item's kind, like "armour.chest". */
  category: string;
  /** The category as the site names it, like "Body Armour". */
  categoryLabel: string;
}

export interface StatFilterDraft {
  /** Trade stat id. */
  id: string;
  /**
   * Other trade stats the site words exactly like `id` (see
   * StatMatch.alternatives): an item has one of them, and the search asks
   * for any of them with this filter's Min and Max.
   */
  anyOf?: string[];
  /** The line as it reads on the item. */
  label: string;
  source: string;
  /** Prefix or suffix, when the mod table or advanced copy says which. */
  affix?: 'prefix' | 'suffix';
  /**
   * Lines of one affix share this number (see ModValue.affix): the overlay
   * draws a hybrid or two-line desecrated mod as one affix with one tier.
   */
  affixGroup?: number;
  /** The affix's name ("of Amanamu"), when known. */
  affixName?: string;
  /** The mod's tier on this base (1 = best), when the mod table knows it. */
  tier?: number;
  tierCount?: number;
  /** How the value rules judged the mod (see mod-value.ts); colours the tier badge. */
  verdict?: ModVerdict;
  /** A unique's roll: how far up its range, 0-100, and the range (see unique-rolls.ts). */
  roll?: { percent: number; range: string };
  /**
   * A Timeless jewel's number, which says which jewel it is rather than how
   * good: searched exactly, never weighed or called better or worse (timeless.ts).
   */
  seed?: boolean;
  /** A unique's line that is the same on every copy (the advanced copy shows no range): weighing it says nothing. */
  fixed?: boolean;
  /**
   * The totals this line feeds: property filters as "property:<id>" (the
   * energy shield a "% increased Energy Shield" line raises) and pseudo
   * totals by stat id. Weigh stats weighs the total in place of its lines.
   */
  feeds?: string[];
  /**
   * The item raises the mod's roll (catalyst quality): by how much, in %, and
   * the line as it rolled. `label` and `itemValue` are after the raise.
   */
  raised?: { percent: number; rolled: string };
  /** A pseudo total buyers search on (resistances, life, attributes), not filler (mana). */
  keyTotal?: boolean;
  /** Why the filter started on or off, for the overlay tooltip. */
  why?: string;
  enabled: boolean;
  /** The item's own value, for reference. */
  itemValue?: number;
  min?: number;
  max?: number;
}

/**
 * Several stat filters of which a listing must match at least `count` (a
 * trade "count" group), shown as one switch: e.g. added attack damage of
 * any element at the item's tier.
 */
export interface StatGroupDraft {
  key: string;
  label: string;
  enabled: boolean;
  /** How many of the filters a listing must match. */
  count: number;
  /** The item's own count, shown as "Yours". */
  itemValue?: number;
  filters: { id: string; label: string; min?: number }[];
  /** Why it started on or off, for the overlay tooltip. */
  why?: string;
}

/**
 * A filter on an item property the trade site computes itself: armour,
 * evasion, energy shield, runic ward, block or spirit; on a waystone its
 * pack size, rarity and the other totals (see waystone.ts).
 */
export interface PropertyFilterDraft {
  /** Key in the trade site's equipment_filters, e.g. "ar", or map_filters with `group` "map". */
  id: string;
  /** "map": a waystone total, searched in the site's map_filters ("Endgame Filters"). */
  group?: 'map';
  label: string;
  enabled: boolean;
  /**
   * The item's value as the trade site compares it: armour, evasion and
   * energy shield are scaled to 20% quality on items that can still take it.
   */
  itemValue: number;
  /** The quality itemValue was scaled to, when it differs from the item's own. */
  atQuality?: number;
  /**
   * A mod on the item raises it, so it differs from copy to copy (for a
   * unique, a mod that rolls): Weigh stats weighs it.
   */
  varies?: boolean;
  min?: number;
  max?: number;
}

/** One of the uniques an unidentified unique could be, for the overlay's picker. */
export interface UniqueChoice {
  name: string;
  /** Its art (trade site image URL), once known: see unique-art.ts. */
  icon?: string;
}

/** An editable description of a trade search. The overlay edits it and sends it back. */
export interface SearchDraft {
  kind: 'search';
  provider: string;
  league: string;
  status: string;
  name?: string;
  type?: string;
  /**
   * The trade site's item category (type_filters.category), for a search
   * that leaves the type open: a waystone is searched as "map.waystone" with
   * its tier as a filter, so the tier can be widened.
   */
  category?: string;
  /** Gear's base type as a filter: off leaves `type` out and searches its kind instead. */
  base?: BaseTypeToggle;
  /**
   * The trade site's Item Rarity option. A check searches unique or nonunique
   * (any rarity but unique); the overlay's rarity picker narrows a non-unique
   * to normal, magic or rare (see rarity.ts). (2026-12-19: the site's options
   * are Any, Normal, Magic, Rare, Unique, Unique (Foil) and Any Non-Unique.)
   */
  rarity?: 'unique' | 'nonunique' | 'normal' | 'magic' | 'rare';
  /** The checked item's own rarity (equipment), for Weigh stats' "any copy" search. */
  itemRarity?: 'Normal' | 'Magic' | 'Rare' | 'Unique';
  /**
   * An unidentified unique: every unique on its base type, which the overlay
   * shows by their art to pick from. `name` is the one picked (set from the
   * start when the base has only one); without it, all of them are searched.
   */
  uniques?: UniqueChoice[];
  /** Defence, block and spirit filters. Always all required. */
  properties?: PropertyFilterDraft[];
  stats: StatFilterDraft[];
  /** "Any of these" filters, each searched as its own count group. */
  groups?: StatGroupDraft[];
  /** pricing.statMinPercent when the draft was made: how far under the item's values mins start. */
  minPercent?: number;
  /** Mins are the item's exact values (the overlay's "under your rolls" switch off). */
  exactMins?: boolean;
  /** The item's mod lines the trade site has no filter for (shown, not searched). */
  unsearchable?: string[];
  /** The item's prefixes and suffixes, a mod with two lines counted once (see affixCounts). */
  affixCounts?: AffixCounts;
  /**
   * Match at least this many of the enabled stat filters instead of all of
   * them (a trade "count" group). Undefined = all must match.
   */
  statCount?: number;
  /**
   * pricing.allowMissingFilters at the time of the search, so the overlay
   * can work out a fresh default "match n" as filters are switched.
   */
  allowMissing?: number;
  /**
   * statCount was typed by the player or set by a closest search (closest.ts),
   * so searching again keeps it. Switching a filter on or off drops it.
   */
  statCountTyped?: boolean;
  /**
   * A seller whose listings don't count as comparables (marked `own`, left
   * out of the estimate and total). Without it, the account set in My Sales
   * (config.sales.account), so a price check doesn't value an item by the player's own ask.
   */
  excludeAccount?: string;
  misc: {
    itemLevel?: Toggle<Range>;
    quality?: Toggle<Range>;
    gemLevel?: Toggle<Range>;
    waystoneTier?: Toggle<Range>;
    /**
     * How many mods (prefixes and suffixes) to ask for: the site's "#
     * Modifiers". Set for waystones; itemValue is the item's own count.
     */
    modifiers?: Toggle<Range> & { itemValue?: number };
    /** Augment sockets, filled or empty: set for Exceptional bases. */
    sockets?: Toggle<Range>;
    /** A skill gem's support sockets (the site's "Gem Sockets"). */
    gemSockets?: Toggle<Range>;
    /** An unidentified item's tier, "Unidentified (Tier 4)": the site's "Unidentified Tier". */
    unidentifiedTier?: Toggle<Range>;
    /** A trial item's area level (Djinn Barya, Inscribed Ultimatum): see trials.ts. */
    areaLevel?: Toggle<Range>;
    corrupted?: Toggle<boolean>;
    /** Twice corrupted or not, for a corrupted item. */
    twiceCorrupted?: Toggle<boolean>;
    /** Mirrored or not (a mirrored copy can't be changed). */
    mirrored?: Toggle<boolean>;
    /** Sanctified or not (a sanctified item can't be changed). */
    sanctified?: Toggle<boolean>;
    /**
     * Only listings priced in this currency: a trade site price option,
     * e.g. "exalted_divine" (Exalted or Divine Orbs).
     */
    priceCurrency?: Toggle<string>;
  };
}

export interface ExchangeDraft {
  kind: 'exchange';
  provider: string;
  league: string;
  status: string;
  want: string;
  wantName: string;
  /**
   * Set for items the trade site has no bulk id for (lineage support gems,
   * some pinnacle keys and idols): where the Currency Exchange source lists
   * them. These are priced off the Currency Exchange alone, and `want` is
   * that source's id.
   */
  marketGroup?: string;
  /** Currencies we'd pay with, e.g. ["exalted", "divine"]. */
  have: string[];
  haveName: string;
}

export type QueryDraft = SearchDraft | ExchangeDraft;

export interface Listing {
  amount: number;
  currency: string;
  account?: string;
  /** ISO timestamp the listing was indexed. */
  indexed?: string;
  /** Exchange offers: how many the seller has. */
  stock?: number;
  /** Whether the seller is online, when the API says. */
  online?: boolean;
  /** Bought straight from the seller's merchant tab: they needn't be online. */
  instantBuyout?: boolean;
  /** The instant buyout's gold fee. */
  fee?: number;
  /** What the seller actually asks, when `amount` was converted to another currency. */
  asked?: { amount: number; currency: string };
  /**
   * Its estimated worth in exalted (or divine from 1 divine up), for a
   * listing priced in another currency: "3 chaos ~18 ex".
   */
  worth?: { amount: number; currency: string };
  /**
   * Its worth in exalted at Currency Exchange rates, for trade listings.
   * Listings in different currencies are compared and summarized by it.
   */
  exalted?: number;
  /** The item on sale, for trade search listings: shown when the listing is hovered. */
  item?: ListedItem;
  /**
   * The player's own listing (the account set in My Sales). Shown, but not a
   * comparable: it is left out of the estimate, summary and total.
   */
  own?: boolean;
}

/** An amount of one currency. */
export interface Price {
  amount: number;
  currency: string;
}

export interface PriceSummary {
  currency: string;
  min: number;
  median: number;
  count: number;
  /** The same prices in the other currency (divine <-> exalted), when the rate is known. */
  alt?: { currency: string; min: number; median: number };
  /**
   * Trade listings: min and median each in its display currency (divine
   * from 1 divine up, alchemy under 1 exalted, else exalted). min and median
   * above are then in exalted.
   */
  shown?: { min: Price; median: Price };
}

/** The next listings of a trade search (SearchProvider.more). */
export interface MoreListings {
  listings: Listing[];
  /** How many of the search's listings have been fetched now, these included. */
  fetched: number;
  currencyIcons?: Record<string, string>;
}

/** 1 `per` is worth `amount` of `currency`, e.g. 1 divine = 70 exalted. */
export interface ExchangeRate {
  per: string;
  currency: string;
  amount: number;
}

export type HistoryRange = '7d' | '24h';

/** How an item's Currency Exchange price moved, oldest point first. */
export interface PriceHistory {
  range: HistoryRange;
  /** Currency the prices are in. */
  currency: string;
  /** Currency the volumes are in. */
  volumeCurrency: string;
  /** One per day (7d) or hour (24h). Price is null when nothing traded. */
  points: { at: string; price: number | null; volume: number }[];
  /** Where the history came from. */
  source: string;
}

/** The in-game Currency Exchange price of a bulk item. */
export interface MarketQuote {
  /** Where the price came from, e.g. poe.ninja. */
  source: string;
  amount: number;
  currency: string;
  /** The same price in the other currency (divine <-> exalted). */
  alt?: { amount: number; currency: string };
  /**
   * How many of the item trade for one of the next currency up: exalted when
   * it is worth less than one, else divine ("31 for 1 div" at 7.23 ex).
   * Absent once it is worth a divine or more.
   */
  forOne?: { count: number; currency: string };
  /** Value traded recently. */
  volume?: { amount: number; currency: string };
  /** Price change over the last week, in percent. */
  change?: number;
}

export interface PriceResult {
  provider: string;
  draft: QueryDraft;
  /** League the search ran in, shown in the overlay header. */
  league: string;
  total: number;
  listings: Listing[];
  summary: PriceSummary | null;
  tradeUrl?: string;
  /**
   * Trade searches: the site's id for the search and the ids of every listing
   * it found (the site gives the first 100), for fetching more than the
   * `fetched` first ones shown here (SearchProvider.more).
   */
  found?: { id: string; listings: string[]; fetched: number };
  /** Item art URL, when the API provides one. */
  icon?: string;
  /** Divine to exalted rate used for the prices, for bulk exchange results. */
  rate?: ExchangeRate;
  /**
   * Currency Exchange price, for bulk exchange results. Null when the
   * market has no price for the item; absent when it wasn't looked up.
   */
  market?: MarketQuote | null;
  /**
   * The last 7 days of Currency Exchange prices. When the item has an
   * exchange price, the trade site isn't searched and this is shown instead.
   */
  history?: PriceHistory | null;
  /**
   * Trade searches: what the cheapest listings say the item is worth, with
   * a range and a reliability rating (see estimate.ts). Null when nothing
   * priced was found.
   */
  estimate?: ValueEstimate | null;
  /**
   * Set when nobody is selling a Timeless jewel with this item's number: the
   * listings are the cheapest of any number, so the estimate is a floor price.
   */
  floor?: { number: number };
  /** Currency art by currency id ("exalted" -> image URL), for drawing prices. */
  currencyIcons?: Record<string, string>;
  warnings: string[];
}

export interface PricingContext {
  api: TradeApi;
  data: TradeData;
  config: AppConfig;
  league: string;
  /** In-game Currency Exchange prices, when available. */
  market?: MarketSource;
  /** Art of uniques seen in listings, for the unidentified unique picker. */
  art?: UniqueArt;
  /**
   * A check of an item (not an edited search): the same search made within
   * this many ms is answered from memory instead of asking the trade site again.
   */
  reuseMs?: number;
  /**
   * A check from the overlay: when nothing but the player's own listing
   * matches, search a little looser and show the closest (closest.ts).
   * Off for edited searches, Weigh stats and the sale tracker.
   */
  findClosest?: boolean;
}

/**
 * A pricing strategy. Add a new source (poe.ninja, a local cache, a
 * different query style) by implementing this and registering it in
 * PriceChecker. Providers are tried in order; the first that can handle the
 * item wins.
 */
export interface PriceProvider<D extends QueryDraft = QueryDraft> {
  readonly id: string;
  canHandle(item: ParsedItem, ctx: PricingContext): Promise<boolean>;
  createDraft(item: ParsedItem, ctx: PricingContext): Promise<D>;
  run(draft: D, ctx: PricingContext): Promise<PriceResult>;
}
