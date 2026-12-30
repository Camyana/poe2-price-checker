import type { ItemMod, ParsedItem } from '../item/types';
import { buildSearchQuery } from './query-builder';
import { closestSteps, closestWarning, type ClosestStep } from './closest';
import { summarize } from './summarize';
import { normalizeListings, summarizeNormalized } from './normalize';
import { estimateValue } from './estimate';
import { defaultStatCount } from './stat-count';
import { filterBounds } from './bounds';
import { anyElementDamage } from './any-element';
import type { MarketRates } from './currency-market';
import { computePseudoTotals } from './pseudo';
import { propertyDrafts } from './properties';
import { listedItem, markMatches } from './listed-item';
import { compareWithYours } from './compare';
import { uniqueRolls, type UniqueRoll } from './unique-rolls';
import { heartMods, heartWhy, isHeartOfTheWell, UNREVEALED_STAT, unrevealedSide, type HeartMod } from './heart-of-the-well';
import { isLocalLine } from './local-stats';
import { affixCounts, MID_SCORE, modValues, type ModValue } from './mod-value';
import { startingRarity } from './rarity';
import { isWaystone, modifierCount, WAYSTONE_CATEGORY, WAYSTONE_MOD_WHY, waystoneDrafts, waystoneTier } from './waystone';
import { isSeedStat, searchSeed } from './timeless';
import { usefulItemLevel } from './item-level';
import { isTrialItem, trialAreaLevels } from './trials';
import { socketFilter } from './sockets';
import { baseTypeFilter } from './base-type';
import type {
  Listing,
  MoreListings,
  PriceProvider,
  PriceResult,
  PricingContext,
  SearchDraft,
  StatFilterDraft,
  UniqueChoice,
} from './types';
import { cleanModText, explicitId, type StatIndex, type StatMatch } from '../trade/stat-index';
import { FETCH_BATCH_SIZE } from '../trade/trade-api';
import type { FetchedListing } from '../trade/types';

/** The trade site's "Exalted or Divine Orbs" price option. */
export const EXALTED_OR_DIVINE = 'exalted_divine';
/** What to look for when nothing is listed for exalted or divine: items worth under an exalt. */
const CHEAP_CURRENCY = 'alch';

/** Mod sources that are filtered on by default for non-unique items. */
const DEFAULT_ON_SOURCES = new Set(['explicit', 'implicit', 'fractured', 'desecrated']);

/**
 * Prices anything by running a normal trade search: equipment, uniques,
 * gems, waystones, and items the bulk exchange doesn't list.
 */
export class SearchProvider implements PriceProvider<SearchDraft> {
  readonly id = 'trade-search';

  async canHandle(): Promise<boolean> {
    return true; // The fallback: always last in the provider list.
  }

  async createDraft(item: ParsedItem, ctx: PricingContext): Promise<SearchDraft> {
    const draft: SearchDraft = {
      kind: 'search',
      provider: this.id,
      league: ctx.league,
      status: ctx.config.trade.listingStatus,
      stats: [],
      misc: {},
    };

    const isUnique = item.rarity === 'Unique';
    const isEquipment = ['Normal', 'Magic', 'Rare', 'Unique'].includes(item.rarity);
    // A waystone is searched by category and tier rather than by its base
    // ("Waystone (Tier 15)"), so the tier filter can take in other tiers.
    const waystone = isWaystone(item);

    draft.type = item.baseType;
    if (waystone) {
      delete draft.type;
      draft.category = WAYSTONE_CATEGORY;
    } else if (item.rarity === 'Magic') {
      const bases = await ctx.data.baseTypes();
      draft.type = bases.resolve(item.baseType) ?? item.baseType;
    }
    // Non-unique gear: the base as a line the player can switch off, to
    // compare with every base of the kind (2026-12-20, base-type.ts).
    const base = draft.type && !waystone ? baseTypeFilter(item) : undefined;
    if (base) draft.base = base;
    if (isUnique && item.identified && item.name) draft.name = item.name;
    if (isUnique && !item.identified) await addUniqueChoices(draft, item.baseType, ctx);
    // Normal and magic items are compared with their own rarity; rares with any non-unique.
    if (isEquipment) draft.rarity = startingRarity(item.rarity);
    if (isEquipment) draft.itemRarity = item.rarity as SearchDraft['itemRarity'];

    if (isEquipment && item.identified) {
      const index = await ctx.data.stats();
      // Mins start a little under the item's values (statMinPercent), or at
      // them exactly with the overlay's "under your rolls" switch off.
      const { statMinPercent, exactMins } = ctx.config.pricing;
      const minPercent = exactMins ? 100 : statMinPercent;
      draft.minPercent = statMinPercent;
      draft.exactMins = exactMins;
      // A plain base's defences follow from its type, so only magic and rare
      // items start with them on.
      // A unique's mods are always the same: only the ones that roll set one
      // copy apart from another.
      const rolls = isUnique ? uniqueRolls(item) : undefined;
      // Heart of the Well's mods are drawn from a pool, so which ones it got
      // sets its price, not how they rolled (heart-of-the-well.ts).
      const heart = isUnique && isHeartOfTheWell(item) ? heartMods(item) : undefined;
      const properties = propertyDrafts(item, {
        minPercent,
        enableByDefault: !isUnique && item.rarity !== 'Normal',
        enableWhenFedBy: rolls ? rolledBoosts(item, rolls) : undefined,
      });
      if (properties.drafts.length) draft.properties = properties.drafts;
      // A waystone's pack size, rarity and the like: what it sells for.
      if (waystone) {
        const totals = waystoneDrafts(item, minPercent);
        if (totals.length) draft.properties = [...(draft.properties ?? []), ...totals];
      }
      const values = isUnique ? undefined : modValues(item);
      const { autoSelectMods, preferPseudo } = ctx.config.pricing;
      // Added attack damage of any element at the item's tier, in place of
      // the per-element lines while it's on.
      const anyElement = values ? anyElementDamage(item, values, index, autoSelectMods && preferPseudo) : undefined;
      const coveredMods = new Set(properties.coveredMods);
      if (anyElement) {
        draft.groups = [anyElement.draft];
        if (anyElement.draft.enabled) anyElement.modIndexes.forEach((i) => coveredMods.add(i));
      }
      const unmatched: string[] = [];
      draft.stats = statDrafts(item, index, {
        minPercent,
        enableByDefault: !isUnique,
        preferPseudo,
        coveredMods,
        affixes: values,
        // Without the value rules every mod line starts on.
        values: ctx.config.pricing.autoSelectMods ? values : undefined,
        unmatched,
        uniqueRolls: rolls,
        heart,
        propertyFeeds: properties.feeds,
      });
      if (unmatched.length) draft.unsearchable = unmatched;
      const unrevealed = unrevealedFilter(item, isUnique);
      if (unrevealed) draft.stats.push(unrevealed);
      const uses = usesRemainingFilter(item);
      if (uses) draft.stats.push(uses);
      const counts = values ? affixCounts(item) : heart ? heartAffixCounts(item, heart) : undefined;
      if (counts) draft.affixCounts = counts;
      if (counts && !waystone) draft.stats.push(...openAffixFilters(item, counts));
      if (waystone) {
        // Its mods are the dangers that pay for its totals: shown, not searched.
        for (const stat of draft.stats) {
          stat.enabled = false;
          if (stat.source !== 'pseudo') stat.why = WAYSTONE_MOD_WHY;
        }
        // How many mods it has, for the player to switch on.
        const mods = modifierCount(item, counts);
        if (mods !== undefined) draft.misc.modifiers = { enabled: false, value: { min: mods }, itemValue: mods };
      }
      // Value rules only switch on what sets the price, so every one of those
      // must match (a listing missing the resistance isn't the same ring).
      // The missing-filter allowance is for the old everything-on default.
      draft.allowMissing = ctx.config.pricing.autoSelectMods ? 0 : ctx.config.pricing.allowMissingFilters;
      draft.statCount = defaultStatCount(draft.stats, draft.allowMissing, draft.groups);
    }

    // A trial item is bought for the ascendancy points its area level awards.
    const trial = isTrialItem(item);
    const trialLevels = trial ? trialAreaLevels(item) : undefined;
    if (trialLevels) draft.misc.areaLevel = { enabled: true, value: trialLevels };
    if (item.itemLevel !== undefined && isEquipment && !isUnique && !trial) {
      // Item level matters most for bases and unidentified items, and for
      // unrevealed desecrated mods (which ones can be revealed); a
      // waystone's tier already says what it is.
      const unrevealed = item.mods.some((m) => unrevealedSide(m.text));
      const relevant = !waystone && (item.rarity === 'Normal' || !item.identified || unrevealed);
      // Past its best mod's level, a higher item level adds nothing.
      const cap = usefulItemLevel(item);
      draft.misc.itemLevel = { enabled: relevant && cap !== undefined, value: { min: Math.min(item.itemLevel, cap ?? item.itemLevel) } };
    }
    // "Unidentified (Tier 4)": the higher the tier, the better the mods it can
    // roll, so it is compared with that tier and up.
    if (item.unidentifiedTier !== undefined && isEquipment) {
      draft.misc.unidentifiedTier = { enabled: true, value: { min: item.unidentifiedTier } };
    }
    if (item.gemLevel !== undefined) {
      draft.misc.gemLevel = { enabled: true, value: { min: item.gemLevel } };
    }
    // Gear gets no quality filter: its defences are already compared at max quality.
    if (item.quality !== undefined && item.rarity === 'Gem') {
      draft.misc.quality = { enabled: item.quality > 0, value: { min: item.quality } };
    }
    // A skill gem's support sockets: each more costs Jeweller's Orbs, and a
    // 5-socket gem sells for far more than a 2-socket one.
    if (item.rarity === 'Gem' && item.sockets) {
      draft.misc.gemSockets = { enabled: item.sockets >= 3, value: { min: item.sockets } };
    }
    // Rune sockets: shown on all gear that has them, and on only when the
    // count can't be changed any more or is past what the kind takes
    // (2026-12-20: the player had no way to search a 2-socket body armour's).
    const sockets = isEquipment && !trial ? socketFilter(item) : undefined;
    if (sockets) draft.misc.sockets = sockets;
    // A flask's or charm's quality is what it does (more recovery, more
    // charges), not something its search already counts.
    if (item.quality && /\b(flasks?|charms?)$/i.test(item.itemClass) && isEquipment && !isUnique) {
      draft.misc.quality = { enabled: item.quality > 20, value: { min: item.quality } };
    }
    // An Exceptional base sells for what makes it exceptional: quality over
    // 20% or an extra augment socket. It is compared with bases that have the
    // same, not with plain ones (2026-12-17: 3-socket Spiny Talismans were
    // listed at 3-4 ex, plain ones at a regal).
    if (item.exceptional) {
      const overQuality = (item.quality ?? 0) > 20;
      if (item.quality !== undefined) draft.misc.quality = { enabled: overQuality, value: { min: item.quality } };
      if (item.sockets) draft.misc.sockets = { enabled: !overQuality, value: { min: item.sockets } };
    }
    // A higher tier sells for more, so a waystone is compared with its own
    // tier; clearing Max takes in higher ones.
    const tier = waystone ? waystoneTier(item) : item.waystoneTier;
    if (tier !== undefined) {
      draft.misc.waystoneTier = { enabled: true, value: waystone ? { min: tier, max: tier } : { min: tier } };
    }
    addLockedStates(draft, item, { isUnique, isEquipment, waystone, trial });
    // Every currency by default, each counted by its worth in exalted, so the
    // cheapest is right when an item sells for chaos (2026-12-14: a
    // Redblade Banner showed 50 ex while it sells for 3 chaos). The switch
    // can still narrow it to exalted or divine asks. Instant buyouts only, so
    // every ask is a real price.
    draft.misc.priceCurrency = { enabled: false, value: EXALTED_OR_DIVINE };
    return draft;
  }

  async run(draft: SearchDraft, ctx: PricingContext): Promise<PriceResult> {
    // Looked up alongside the search: prices are shown in exalted or divine.
    const rates = currencyRates(ctx, draft.league);
    const reuse = { reuseMs: ctx.reuseMs };
    let search = await ctx.api.search(draft.league, buildSearchQuery(draft), reuse);
    // Nothing listed for exalted or divine: the item may be worth less than an
    // exalt. Listings priced in alchemy come first; failing those, any currency
    // (2026-12-14: Redblade Banners are all listed for chaos). Any
    // currency is asked first, so a search nothing matches at all still costs
    // only two requests.
    let shownIn: 'alch' | 'any' | undefined;
    let shownDraft = draft;
    // The draft searched in every currency, when nothing was listed for exalted or divine.
    let everyCurrency: SearchDraft | undefined;
    const price = draft.misc.priceCurrency;
    if (search.total === 0 && price?.enabled && price.value === EXALTED_OR_DIVINE) {
      const anyDraft: SearchDraft = { ...draft, misc: { ...draft.misc, priceCurrency: { ...price, enabled: false } } };
      const any = await ctx.api.search(draft.league, buildSearchQuery(anyDraft), reuse);
      everyCurrency = anyDraft;
      if (any.total > 0) {
        const misc = { ...draft.misc, priceCurrency: { enabled: true, value: CHEAP_CURRENCY } };
        const alch = await ctx.api.search(draft.league, buildSearchQuery({ ...draft, misc }), reuse);
        if (alch.total > 0) {
          search = alch;
          shownIn = 'alch';
        } else {
          search = any;
          shownIn = 'any';
          // The switch shows "Any currency", and searching again keeps it.
          shownDraft = anyDraft;
        }
      }
    }
    const count = Math.min(Math.max(ctx.config.pricing.listingCount, 1), 20);
    const fetchFor = async (found: typeof search) =>
      found.result.length ? await ctx.api.fetch(found.id, found.result.slice(0, count), reuse) : [];
    let fetched = await fetchFor(search);

    // The player's own listings say nothing about what the item is worth: they are
    // shown, marked, and left out of the estimate and the count.
    const isOwn = ownListings(draft, ctx);
    const notOwn = (found: typeof search, entries: typeof fetched) => found.total - entries.filter(isOwn).length;

    // Nothing listed but the player's own: a check of an item shows the
    // closest listings instead, saying how they were found (closest.ts).
    let closest: ClosestStep | undefined;
    if (ctx.findClosest && notOwn(search, fetched) <= 0) {
      for (const step of closestSteps(everyCurrency ?? shownDraft)) {
        const found = await ctx.api.search(draft.league, buildSearchQuery(step.draft), reuse);
        if (found.total === 0) continue;
        const entries = await fetchFor(found);
        if (notOwn(found, entries) <= 0) continue;
        search = found;
        fetched = entries;
        shownDraft = step.draft;
        shownIn = undefined;
        closest = step;
        break;
      }
    }
    // Unique art for the unidentified unique picker, from whatever came back.
    ctx.art?.remember(fetched);
    if (shownDraft.uniques) shownDraft = { ...shownDraft, uniques: withArt(shownDraft.uniques, ctx) };

    const listings = pricedListings(fetched, shownDraft, isOwn);
    const own = fetched.filter(isOwn).length;
    const unpriced = fetched.length - own - listings.filter((l) => !l.own).length;
    const icon = fetched.map((f) => f.item.icon).find((i): i is string => typeof i === 'string');

    const warnings: string[] = [];
    // The seller's own listings were left out, so they don't count as matches.
    const total = Math.max(0, search.total - own);
    if (total === 0) {
      // Only exalted or divine already tried any currency; a single currency hasn't.
      const onlyIn = price?.enabled && price.value !== EXALTED_OR_DIVINE ? price.value : undefined;
      warnings.push(
        onlyIn
          ? `No listings priced in ${onlyIn} matched. Try Any currency, or turn some filters off.`
          : 'No listings matched. Try turning some filters off.',
      );
    }
    else if (unpriced) warnings.push('Some listings had no price set.');
    if (shownIn === 'alch') warnings.push('Nothing is listed for exalted or divine, so these are the listings priced in alchemy.');
    if (shownIn === 'any') warnings.push('Nothing is listed for exalted, divine or alchemy, so these are the listings in any currency.');
    if (closest) warnings.push(closestWarning(closest));

    const market = await rates;
    if (market === null && listings.length) {
      warnings.push(`Couldn't load currency rates from ${ctx.market!.name}, so prices are as listed.`);
    }
    const shown = market ? normalizeListings(listings, market) : listings;
    const others = shown.filter((l) => !l.own);

    return {
      provider: this.id,
      draft: shownDraft,
      league: draft.league,
      total,
      listings: shown,
      summary: (market && summarizeNormalized(others, market)) || summarize(listings.filter((l) => !l.own)),
      estimate: estimateValue(others, total, market),
      tradeUrl: ctx.api.searchPageUrl(draft.league, search.id),
      found: { id: search.id, listings: search.result, fetched: Math.min(count, search.result.length) },
      icon,
      ...(closest?.floor ? { floor: closest.floor } : {}),
      warnings,
    };
  }

  /**
   * The listings after the first `from` of a search already run, FETCH_BATCH_SIZE
   * at a time (one request), for the listings panel. Priced and marked like the first ones.
   */
  async more(result: PriceResult, from: number, ctx: PricingContext): Promise<MoreListings> {
    const { found, draft } = result;
    if (!found || draft.kind !== 'search') return { listings: [], fetched: from };
    const next = found.listings.slice(from, from + FETCH_BATCH_SIZE);
    if (!next.length) return { listings: [], fetched: from };
    const rates = currencyRates(ctx, draft.league);
    const fetched = await ctx.api.fetch(found.id, next, { reuseMs: ctx.reuseMs });
    const listings = pricedListings(fetched, draft, ownListings(draft, ctx));
    const market = await rates;
    return { listings: market ? normalizeListings(listings, market) : listings, fetched: from + next.length };
  }
}

/** Tells the player's own listings from the rest: the draft's excludeAccount, else the account set in My Sales. */
function ownListings(draft: SearchDraft, ctx: PricingContext): (entry: FetchedListing) => boolean {
  const mine = (draft.excludeAccount || ctx.config.sales?.account || '').trim().toLowerCase();
  return (entry) => !!mine && entry.listing.account?.name?.toLowerCase() === mine;
}

/** The fetched listings that have a price, each with its item and the lines the search matched marked on it. */
function pricedListings(fetched: FetchedListing[], draft: SearchDraft, isOwn: (entry: FetchedListing) => boolean): Listing[] {
  const listings: Listing[] = [];
  for (const entry of fetched) {
    const price = entry.listing.price;
    if (!price || typeof price.amount !== 'number') continue;
    const listing: Listing = {
      amount: price.amount,
      currency: price.currency,
      account: entry.listing.account?.name,
      indexed: entry.listing.indexed,
      online: onlineStatus(entry.listing.account),
    };
    if (typeof entry.listing.fee === 'number') {
      listing.instantBuyout = true;
      listing.fee = entry.listing.fee;
    }
    if (isOwn(entry)) listing.own = true;
    // The item itself, for the hover card and the listings panel.
    const item = listedItem(entry.item);
    if (item) listing.item = compareWithYours(markMatches(item, draft), draft);
    listings.push(listing);
  }
  return listings;
}

export interface StatDraftOptions {
  minPercent: number;
  /** Switch filters on by default (false for uniques). */
  enableByDefault: boolean;
  /** Prefer pseudo totals over the mod lines they cover. */
  preferPseudo: boolean;
  /** Mod lines already covered by another enabled filter (e.g. total armour); they start off. */
  coveredMods?: Set<number>;
  /**
   * For each of item.mods: prefix or suffix, and which affix its line is part
   * of, for grouping in the overlay. Given whether or not the value rules are.
   */
  affixes?: (Pick<ModValue, 'side' | 'affix' | 'affixName'> | undefined)[];
  /**
   * How each of item.mods was judged (see mod-value.ts). When given, only
   * valuable mods and the totals they feed start on; without it every mod
   * line starts on.
   */
  values?: (ModValue | undefined)[];
  /** Collects mod lines the trade site has no filter for, to show greyed out. */
  unmatched?: string[];
  /** For a unique: each mod's roll (see unique-rolls.ts). Rolled mods start on. */
  uniqueRolls?: (UniqueRoll | undefined)[];
  /**
   * For a Heart of the Well: which of its pool's mods each line is (see
   * heart-of-the-well.ts). Judged by which mod it is, in place of uniqueRolls.
   */
  heart?: (HeartMod | undefined)[];
  /** For each mod (index into item.mods), the property filters it feeds (see PropertyDrafts.feeds). */
  propertyFeeds?: Map<number, string[]>;
}

function tidy(text: string): string {
  return cleanModText(text).replace(/\s+/g, ' ').trim();
}

/** Lines of one stat read as one: their words joined, their numbers in order. */
function joinedMod(mods: ItemMod[]): ItemMod {
  return { ...mods[0]!, text: mods.map((m) => m.text).join(' '), values: mods.flatMap((m) => m.values) };
}

/** The most lines one stat takes ("Alternating every 5 seconds:" and two "Take ..." lines). */
const MAX_STAT_LINES = 4;

/**
 * The trade stat a price check searches a mod line by. Whether a mod is
 * fractured or desecrated doesn't matter to its price, so those are searched
 * as the explicit stat, which finds the mod on any copy (see explicitId).
 */
function matchMod(index: StatIndex, mod: ItemMod, options: Parameters<StatIndex['match']>[1]): StatMatch | undefined {
  if (mod.source !== 'fractured' && mod.source !== 'desecrated') return index.match(mod, options);
  // Its own list first: it has fewer stats worded alike to confuse it with.
  const match = index.match(mod, options) ?? index.match({ ...mod, source: 'explicit' }, options);
  if (!match) return undefined;
  const out: StatMatch = { ...match, id: explicitId(match.id) };
  if (match.alternatives) out.alternatives = match.alternatives.map(explicitId);
  return out;
}

/**
 * A stat the site words over several lines, starting at item.mods[i]: the
 * longest run of lines of one kind whose joined words are exactly the
 * site's. Loose wordings don't count here: two separate stats must never
 * read as one.
 */
function multiLineStat(
  item: ParsedItem,
  i: number,
  index: StatIndex,
  sanctum: boolean,
): { match?: StatMatch; lines: number } {
  const source = item.mods[i]!.source;
  let end = i + 1;
  while (end < item.mods.length && end - i < MAX_STAT_LINES && item.mods[end]!.source === source) end++;
  for (let n = end - i; n >= 2; n--) {
    const mod = joinedMod(item.mods.slice(i, i + n));
    const match = matchMod(index, mod, { local: isLocalLine(item.itemClass, mod.text), sanctum, exact: true });
    if (match) return { match, lines: n };
  }
  return { lines: 1 };
}

/** "+20% to Maximum Quality", the Breachlord's prefix on rings and amulets. */
const MAX_QUALITY = /% to Maximum Quality$/i;

/** A mod line with a number in it: worth saying when it can't be searched. */
const SEARCHABLE_LOOKING = /\d/;
/** Lines with numbers that aren't mods: use counts, stack sizes, reminder text. */
const NOT_A_MOD = /^\d+ uses? remaining$|^Can be used|^Right click|^Place into/i;

/**
 * Builds the stat filters for an item: pseudo totals first, then each mod
 * line. With preferPseudo, the preferred pseudo totals start switched on and
 * the mod lines (and narrower pseudos) they cover start switched off. With
 * values, a total only starts on when a good roll feeds it.
 */
export function statDrafts(item: ParsedItem, index: StatIndex, options: StatDraftOptions): StatFilterDraft[] {
  const { minPercent, enableByDefault, preferPseudo, values } = options;
  const usePseudo = enableByDefault && preferPseudo;

  // A hybrid affix whose other line a property filter already counts (the
  // armour half of "armour + life", the damage half of "damage + accuracy")
  // is accounted for: its leftover line doesn't set the price by itself.
  const countedAffixes = new Set<number>();
  options.coveredMods?.forEach((i) => {
    const affix = values?.[i]?.affix;
    if (affix !== undefined) countedAffixes.add(affix);
  });
  const isCounted = (v: ModValue | undefined) => !v?.standalone && v?.affix !== undefined && countedAffixes.has(v.affix);

  const totals = computePseudoTotals(item.mods, index);
  const onKeys = new Set<string>();
  const judged = new Map<string, { on: boolean; why: string }>();
  const coveredMods = new Set<number>(options.coveredMods);
  if (usePseudo) {
    for (const t of totals) {
      if (!t.rule.preferred) continue;
      if (!values) {
        onKeys.add(t.rule.key);
        continue;
      }
      const worth = t.rule.filler
        ? { on: false, why: 'A total that rarely moves the price. Starts off.' }
        : totalWorth(t.modIndexes.map((i) => (isCounted(values[i]) ? undefined : values[i])));
      judged.set(t.rule.key, worth);
      if (worth.on) onKeys.add(t.rule.key);
    }
    // With both elemental and chaos resistance, one total is the broadest search.
    if (onKeys.has('chaos_resistance') && onKeys.has('total_elemental_resistance')) {
      onKeys.add('total_resistance');
      if (values) judged.set('total_resistance', { on: true, why: 'Elemental and chaos resistance in one total. Starts on.' });
    }
    for (const t of totals) {
      if (onKeys.has(t.rule.key)) for (const k of t.rule.supersedes ?? []) onKeys.delete(k);
    }
    // A narrower total fed only by lines a broader one already counts adds
    // nothing: "+10 to all Attributes" alone makes Total Strength 10 too.
    // A narrower total whose good rolls a broader one already counts adds
    // nothing either: +12 to all Attributes is in Total Strength, but a
    // middling +18 Strength beside it doesn't make Strength worth a filter.
    for (const t of totals) {
      if (!onKeys.has(t.rule.key)) continue;
      for (const k of t.rule.coversIfOnlySource ?? []) {
        const narrow = totals.find((n) => n.rule.key === k);
        if (!narrow) continue;
        const own = narrow.modIndexes.filter((i) => !t.modIndexes.includes(i));
        const ownWorth = values ? totalWorth(own.map((i) => values[i])) : undefined;
        if (own.length === 0 || (ownWorth && !ownWorth.on)) {
          onKeys.delete(k);
          if (judged.has(k)) judged.set(k, { on: false, why: `${t.rule.label} above already counts its good rolls. Starts off.` });
        }
      }
    }
    for (const t of totals) if (onKeys.has(t.rule.key)) t.modIndexes.forEach((i) => coveredMods.add(i));
  }

  // What each mod line feeds, for Weigh stats: property filters and pseudo totals.
  const feeds = new Map<number, string[]>(options.propertyFeeds);
  for (const t of totals) for (const i of t.modIndexes) feeds.set(i, [...(feeds.get(i) ?? []), t.stat.id]);

  const drafts: StatFilterDraft[] = totals.map((t) => {
    const enabled = onKeys.has(t.rule.key);
    const draft: StatFilterDraft = { id: t.stat.id, label: t.rule.label, source: 'pseudo', enabled, itemValue: t.total };
    if (t.rule.preferred && !t.rule.filler) draft.keyTotal = true;
    const worth = judged.get(t.rule.key);
    if (worth) draft.why = worth.on && !enabled ? 'A broader total above already counts it. Starts off.' : worth.why;
    return withBounds(draft, t.total, minPercent);
  });

  const joinedInto = new Set<number>();
  // What the value rules said of each line, without the "Starts on/off" part.
  const judgedWhy = new Map<StatFilterDraft, string>();
  // A relic's lines are the trade site's Sanctum stats.
  const sanctum = /\bRelics?$/i.test(item.itemClass);
  // A Heart of the Well with an Extra Damage mod: that mod sets its price.
  const heartPriced = !!options.heart?.some((h) => h?.worth === 'sets');
  item.mods.forEach((mod, i) => {
    if (joinedInto.has(i)) return;
    const heartMod = options.heart?.[i];
    // A stat the site words over several lines, read whole: its first line
    // alone can be another stat (2026-12-19: "70% increased Rarity of Items
    // found" over "Your other Modifiers to Rarity of Items found do not
    // apply" is one stat, not plain rarity).
    let { match, lines } = heartMod ? { match: undefined, lines: 1 } : multiLineStat(item, i, index, sanctum);
    match ??= matchMod(index, mod, { local: isLocalLine(item.itemClass, mod.text), sanctum });
    // A Heart of the Well's mod is searched by the pool's own stat, so it is
    // found even if the stat list words it differently.
    if (heartMod && !match) match = heartMatch(heartMod, mod);
    // A line the game broke in two (around an inline icon, or a long line it
    // wrapped): try it joined with the next line.
    const next = item.mods[i + 1];
    if (!match && next && next.source === mod.source) {
      match = matchMod(index, joinedMod(item.mods.slice(i, i + 2)), { sanctum });
      if (match) lines = 2;
    }
    for (let j = 1; j < lines; j++) joinedInto.add(i + j);
    // Without any icon or markup the game left in the copied line.
    const label = tidy(item.mods.slice(i, i + lines).map((m) => m.text).join(' '));
    if (!match) {
      // A line without a number may be flavour text, unless the advanced copy
      // put it under a modifier header.
      const isMod = (mod.labelled || SEARCHABLE_LOOKING.test(mod.text)) && !NOT_A_MOD.test(mod.text);
      // An unrevealed mod has no stat yet; a unique's count of them is a filter of its own.
      if (options.unmatched && isMod && !unrevealedSide(mod.text)) options.unmatched.push(tidy(mod.text));
      return;
    }
    const value = values?.[i];
    const draft: StatFilterDraft = {
      id: match.id,
      label,
      source: mod.source,
      enabled: enableByDefault && DEFAULT_ON_SOURCES.has(mod.source) && !coveredMods.has(i),
      itemValue: match.value,
    };
    if (match.alternatives) draft.anyOf = match.alternatives;
    if (mod.raised) {
      const rolled = tidy(item.mods.slice(i, i + lines).map((m) => m.raised?.rolled.text ?? m.text).join(' '));
      if (rolled !== label) draft.raised = { percent: mod.raised.percent, rolled };
    }
    const joined = item.mods.slice(i + 1, i + lines).flatMap((_, j) => feeds.get(i + 1 + j) ?? []);
    const fed = [...new Set([...(feeds.get(i) ?? []), ...joined])];
    if (fed.length) draft.feeds = fed;
    if (values && enableByDefault) {
      if (mod.source === 'implicit') {
        // Implicits come with the base type, which the search already sets.
        draft.enabled = false;
        draft.why = 'Comes with the base type, which the search already sets. Starts off.';
      } else if (value) {
        if (value.tier !== undefined) {
          draft.tier = value.tier;
          draft.tierCount = value.tierCount;
        }
        draft.verdict = value.verdict;
        // Mods the table doesn't know keep the old default: on.
        if (value.verdict === 'low' || value.verdict === 'filler') draft.enabled = false;
        let state = draft.enabled ? 'Starts on.' : 'Starts off.';
        if (value.verdict === 'valuable' && DEFAULT_ON_SOURCES.has(mod.source)) {
          if (coveredMods.has(i)) state = 'Starts off: a total or property filter above already counts it.';
          else if (isCounted(value)) {
            draft.enabled = false;
            state = 'Starts off: a property filter above already counts the rest of this mod.';
          }
        }
        draft.why = `${value.why}. ${state}`;
        judgedWhy.set(draft, value.why);
      }
    }
    // "+20% to Maximum Quality" is worth the levels the extra quality gives,
    // and those are searched as raised: asking for both finds next to nothing.
    if (draft.enabled && MAX_QUALITY.test(mod.text) && item.mods.some((m) => m.raised)) {
      draft.enabled = false;
      draft.why = 'What the extra quality gives is already in the mods it raises. Starts off.';
    }
    // A Timeless jewel's number says which jewel it is: not a roll to judge.
    const ownName = isSeedStat(draft.id) ? searchSeed(draft, index) : undefined;
    if (heartMod) judgeHeartMod(draft, heartMod, heartPriced);
    else if (options.uniqueRolls && !draft.seed) judgeUniqueRoll(draft, options.uniqueRolls[i], match.value, coveredMods.has(i));
    const affix = options.affixes?.[i] ?? value;
    if (affix?.side) draft.affix = affix.side;
    if (affix?.affix !== undefined) draft.affixGroup = affix.affix;
    if (affix?.affixName) draft.affixName = affix.affixName;
    drafts.push(withBounds(draft, match.value, minPercent));
    if (ownName) drafts.push(ownName);
  });
  startAffixesTogether(drafts, judgedWhy);
  return drafts;
}

/**
 * The lines of one affix (a hybrid, or a desecrated mod with two stats) are
 * one switch in the overlay, so they start in one state: on when any of
 * them would. The accuracy half of a damage hybrid is filler on its own,
 * but the affix is searched whole.
 */
function startAffixesTogether(drafts: StatFilterDraft[], judgedWhy: Map<StatFilterDraft, string>): void {
  const affixes = new Map<number, StatFilterDraft[]>();
  for (const d of drafts) {
    if (d.affixGroup === undefined) continue;
    const lines = affixes.get(d.affixGroup);
    if (lines) lines.push(d);
    else affixes.set(d.affixGroup, [d]);
  }
  for (const lines of affixes.values()) {
    if (lines.length < 2 || !lines.some((l) => l.enabled)) continue;
    for (const line of lines) {
      if (line.enabled) continue;
      line.enabled = true;
      const why = judgedWhy.get(line);
      line.why = `${why ? `${why}. ` : ''}Starts on with the rest of its affix.`;
    }
  }
}

/**
 * Corrupted, twice corrupted, mirrored and sanctified: states that stop an
 * item being changed, so a copy in one sells apart from a copy that can
 * still be crafted on. Each item is compared with copies in its own states.
 */
function addLockedStates(
  draft: SearchDraft,
  item: ParsedItem,
  kind: { isUnique: boolean; isEquipment: boolean; waystone: boolean; trial: boolean },
): void {
  const { isUnique, isEquipment, waystone, trial } = kind;
  const on = <T>(value: T) => ({ enabled: true, value });
  if (isUnique || item.rarity === 'Gem' || waystone) {
    // A corrupted waystone can't be rolled again (and may carry an extra
    // mod); a clean one still can. Each is compared with its own kind.
    draft.misc.corrupted = on(item.corrupted);
  } else if (isEquipment && !trial && !item.unmodifiable) {
    // Gear that can't be changed any more is compared with its own kind; gear
    // that can still be crafted on leaves out every copy that can't
    // (Exiled Exchange 2 does the same for normal, magic and rare items).
    // Some kinds only come corrupted (Prospero's Coins), and there the
    // filter changes nothing.
    if (item.sanctified) draft.misc.sanctified = on(true);
    else if (item.mirrored) draft.misc.mirrored = on(true);
    else if (item.corrupted) draft.misc.corrupted = on(true);
    else {
      draft.misc.corrupted = on(false);
      draft.misc.mirrored = on(false);
      draft.misc.sanctified = on(false);
    }
  }
  // A second corruption can add or brick a lot, so a twice corrupted item
  // and a once corrupted one are priced apart.
  if (draft.misc.corrupted?.value === true && !waystone) {
    draft.misc.twiceCorrupted = on(item.twiceCorrupted === true);
  }
}

/**
 * An unidentified unique could be any unique on its base: they go on the
 * draft for the overlay to show by their art. With only one, it can only be
 * that one, so it is searched by name from the start. The picker is an
 * extra: if the item list can't load, the check goes on without it.
 */
async function addUniqueChoices(draft: SearchDraft, baseType: string, ctx: PricingContext): Promise<void> {
  let names: string[];
  try {
    names = (await ctx.data.baseTypes()).uniquesFor(baseType);
  } catch {
    return;
  }
  if (!names.length) return;
  draft.uniques = withArt(names.map((name) => ({ name })), ctx);
  if (names.length === 1) draft.name = names[0];
}

/** Fills in the art already known for each choice. */
function withArt(choices: UniqueChoice[], ctx: PricingContext): UniqueChoice[] {
  return choices.map((c) => {
    const icon = c.icon ?? ctx.art?.get(c.name);
    return icon ? { ...c, icon } : c;
  });
}

/** A unique's rolled mods that raise something (not "reduced" or negative ones), by index. */
function rolledBoosts(item: ParsedItem, rolls: (UniqueRoll | undefined)[]): Set<number> {
  const out = new Set<number>();
  rolls.forEach((r, i) => {
    const mod = item.mods[i]!;
    if (r?.rolled && !/\b(reduced|less)\b/i.test(mod.text) && mod.values.every((v) => v >= 0)) out.add(i);
  });
  return out;
}

/** Starts a unique's mod on when its roll varies between copies, and says why. */
function judgeUniqueRoll(draft: StatFilterDraft, roll: UniqueRoll | undefined, value: number | undefined, covered: boolean): void {
  if (!roll) return;
  if (roll.choices) {
    draft.enabled = true;
    draft.why = `Copies of this unique differ here (${roll.choices}), so the search asks for yours. Starts on.`;
    return;
  }
  if (roll.position !== undefined && roll.range) draft.roll = { percent: Math.round(roll.position * 100), range: roll.range };
  const rolls = roll.range ? `Rolls ${roll.range}` : 'Can roll';
  if (!roll.rolled) {
    draft.fixed = true;
    draft.why = 'The same on every copy of this unique. Starts off.';
  } else if (value !== undefined && value < 0) {
    // "5% reduced Attack Speed": a smaller penalty is the better copy, which a minimum can't ask for.
    draft.why = `${rolls}, but it's a drawback. Starts off.`;
  } else if (covered) {
    draft.why = `${rolls}. Starts off: a filter above already counts it.`;
  } else {
    draft.enabled = true;
    draft.why = roll.range
      ? `${rolls} on this unique; yours is ${Math.round(roll.position! * 100)}% of the way up. Starts on.`
      : 'Roll range unknown, so it starts on: a line that never changes matches every copy anyway.';
  }
}

/** A Heart of the Well line the stat list didn't match, searched by its pool stat. */
function heartMatch(heart: HeartMod, mod: ItemMod): StatMatch | undefined {
  const value = mod.values[0];
  if (value === undefined) return undefined;
  // "(5-10)% reduced Slowing Potency" is the site's "increased" stat, negative.
  const negated = /\b(reduced|less)\b/i.test(mod.text);
  return { id: heart.stat, tradeText: mod.text, value: negated ? -Math.abs(value) : value, negated };
}

/**
 * A Heart of the Well's line: on when it's a mod that sets or lifts the
 * price, off otherwise. Searched as the trade site's desecrated stat, the
 * domain its listings give these lines, whatever the copy called it.
 */
function judgeHeartMod(draft: StatFilterDraft, heart: HeartMod, priced: boolean): void {
  draft.id = heart.stat;
  delete draft.anyOf;
  draft.affix = heart.side;
  if (heart.range && heart.position !== undefined) draft.roll = { percent: Math.round(heart.position * 100), range: heart.range };
  const { on, why } = heartWhy(heart, priced);
  draft.enabled = on;
  draft.verdict = on ? 'valuable' : 'low';
  draft.why = heart.range ? `Rolls ${heart.range}. ${why}` : why;
}

/**
 * An item's unrevealed mods, as one filter: the count of them. On a unique it
 * starts on (Dec 19 2026: unrevealed Hearts of the Well asked about 4 div,
 * revealed ones mostly 5 to 15 chaos); on other gear it starts off, as the
 * revealed mods set most of the price. Undefined when every mod is revealed.
 */
function unrevealedFilter(item: ParsedItem, isUnique: boolean): StatFilterDraft | undefined {
  const count = item.mods.filter((m) => unrevealedSide(m.text)).length;
  if (!count) return undefined;
  return {
    id: UNREVEALED_STAT,
    label: 'Unrevealed Modifiers',
    source: 'pseudo',
    enabled: isUnique,
    keyTotal: true,
    itemValue: count,
    min: count,
    max: count,
    why: isUnique
      ? 'Unrevealed mods are a gamble buyers pay for, so the search keeps to copies with as many still unrevealed. ' +
        'Starts on.'
      : 'Copies with as many mods still to reveal. Starts off: the mods already on it set most of the price.',
  };
}

/** The trade site's count of a tablet's uses left. */
export const USES_REMAINING_STAT = 'pseudo.pseudo_number_of_uses_remaining';

/**
 * A tablet's "10 uses remaining", as a filter: one with a single use left is
 * worth a fraction of a fresh one. Undefined for anything else.
 */
function usesRemainingFilter(item: ParsedItem): StatFilterDraft | undefined {
  if (!/\btablets?$/i.test(item.itemClass)) return undefined;
  const line = item.mods.find((m) => /^\d+ uses? remaining$/i.test(m.text));
  const uses = line?.values[0];
  if (uses === undefined) return undefined;
  return {
    id: USES_REMAINING_STAT,
    label: 'Uses Remaining',
    source: 'pseudo',
    enabled: true,
    keyTotal: true,
    itemValue: uses,
    min: uses,
    why: 'Each use is a map it adds to, so copies with fewer uses left are worth less. Starts on.',
  };
}

/** The trade site's counts of a listing's free prefix and suffix slots. */
export const OPEN_PREFIX_STAT = 'pseudo.pseudo_number_of_empty_prefix_mods';
export const OPEN_SUFFIX_STAT = 'pseudo.pseudo_number_of_empty_suffix_mods';

/**
 * Free prefix and suffix slots, as filters that start off: worth switching
 * on for a base still to be crafted on. Not for items that can't be changed.
 */
function openAffixFilters(item: ParsedItem, counts: NonNullable<SearchDraft['affixCounts']>): StatFilterDraft[] {
  if (counts.max === undefined || item.corrupted || item.mirrored || item.sanctified || item.unmodifiable) return [];
  const why = 'Copies with as many free slots or more, for crafting on. Starts off.';
  const open = (id: string, label: string, free: number): StatFilterDraft[] =>
    free > 0 ? [{ id, label, source: 'pseudo', enabled: false, itemValue: free, min: free, why }] : [];
  return [
    ...open(OPEN_PREFIX_STAT, 'Open Prefixes', counts.max - counts.prefixes),
    ...open(OPEN_SUFFIX_STAT, 'Open Suffixes', counts.max - counts.suffixes),
  ];
}

/** A Heart of the Well's prefixes and suffixes, revealed or not; undefined when a line's side is unknown. */
function heartAffixCounts(item: ParsedItem, heart: (HeartMod | undefined)[]): SearchDraft['affixCounts'] {
  let prefixes = 0;
  let suffixes = 0;
  for (const [i, mod] of item.mods.entries()) {
    const side = heart[i]?.side ?? unrevealedSide(mod.text);
    if (side === 'unknown') return undefined;
    if (side === 'prefix') prefixes++;
    else if (side === 'suffix') suffixes++;
  }
  return prefixes + suffixes ? { prefixes, suffixes } : undefined;
}

/**
 * Whether a pseudo total is worth searching on: a good roll feeds it, or two
 * or more middling rolls add up (three 30% resistances on a ring). Totals
 * fed only by implicits or runes come with the base and don't count; nor do
 * lines of hybrid affixes a property filter already counts (undefined here).
 */
function totalWorth(feeding: (ModValue | undefined)[]): { on: boolean; why: string } {
  const fed = feeding.filter((v): v is ModValue => v !== undefined);
  if (fed.some((v) => v.verdict === 'valuable')) return { on: true, why: 'A high roll feeds this total. Starts on.' };
  const mid = fed.filter((v) => v.worth !== undefined && v.worth !== 'minor' && (v.score ?? 0) >= MID_SCORE);
  if (mid.length >= 2) return { on: true, why: 'Several middling rolls add up. Starts on.' };
  if (fed.length > 0 && fed.every((v) => v.verdict === 'unknown')) return { on: true, why: 'Tiers unknown. Starts on.' };
  if (fed.length === 0) return { on: false, why: 'Only the base (implicit or rune) feeds this total. Starts off.' };
  return { on: false, why: 'Only low rolls feed this total. Starts off.' };
}

/** Sets min (or max, for negative values) to minPercent of the item's value; both to a Timeless jewel's number. */
function withBounds(draft: StatFilterDraft, value: number | undefined, minPercent: number): StatFilterDraft {
  if (value === undefined) return draft;
  return Object.assign(draft, filterBounds({ itemValue: value, seed: draft.seed }, minPercent));
}

/**
 * Currency Exchange rates for converting listings. Null when the market
 * source failed; undefined when there is none.
 */
function currencyRates(ctx: PricingContext, league: string): Promise<MarketRates | null | undefined> {
  const market = ctx.market;
  if (!market) return Promise.resolve(undefined);
  const lookup = market.currencyRates ? market.currencyRates(league) : market.rates(league);
  return lookup.catch(() => null);
}

/** The API sends `online: null` for offline sellers and an object when online. */
export function onlineStatus(account?: { online?: unknown }): boolean | undefined {
  if (!account || !('online' in account)) return undefined;
  return account.online != null;
}

// Lives in its own module so the overlay can recompute it without the mod table.
export { defaultStatCount } from './stat-count';
