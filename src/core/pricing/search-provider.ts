import type { ItemMod, ParsedItem } from '../item/types';
import { buildSearchQuery } from './query-builder';
import { summarize } from './summarize';
import { normalizeListings, summarizeNormalized } from './normalize';
import { estimateValue } from './estimate';
import { defaultStatCount } from './stat-count';
import { statBounds } from './bounds';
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
import type {
  Listing,
  PriceProvider,
  PriceResult,
  PricingContext,
  SearchDraft,
  StatFilterDraft,
  UniqueChoice,
} from './types';
import { cleanModText, type StatIndex, type StatMatch } from '../trade/stat-index';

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

    draft.type = item.baseType;
    if (item.rarity === 'Magic') {
      const bases = await ctx.data.baseTypes();
      draft.type = bases.resolve(item.baseType) ?? item.baseType;
    }
    if (isUnique && item.identified && item.name) draft.name = item.name;
    if (isUnique && !item.identified) await addUniqueChoices(draft, item.baseType, ctx);
    if (isEquipment) draft.rarity = isUnique ? 'unique' : 'nonunique';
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
      if (isUnique) {
        const unrevealed = unrevealedFilter(item);
        if (unrevealed) draft.stats.push(unrevealed);
      }
      const counts = values ? affixCounts(item) : heart ? heartAffixCounts(item, heart) : undefined;
      if (counts) draft.affixCounts = counts;
      // Value rules only switch on what sets the price, so every one of those
      // must match (a listing missing the resistance isn't the same ring).
      // The missing-filter allowance is for the old everything-on default.
      draft.allowMissing = ctx.config.pricing.autoSelectMods ? 0 : ctx.config.pricing.allowMissingFilters;
      draft.statCount = defaultStatCount(draft.stats, draft.allowMissing, draft.groups);
    }

    if (item.itemLevel !== undefined && isEquipment && !isUnique) {
      // Item level matters most for bases and unidentified items.
      const relevant = item.rarity === 'Normal' || !item.identified;
      draft.misc.itemLevel = { enabled: relevant, value: { min: item.itemLevel } };
    }
    if (item.gemLevel !== undefined) {
      draft.misc.gemLevel = { enabled: true, value: { min: item.gemLevel } };
    }
    // Gear gets no quality filter: its defences are already compared at max quality.
    if (item.quality !== undefined && item.rarity === 'Gem') {
      draft.misc.quality = { enabled: item.quality > 0, value: { min: item.quality } };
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
    if (item.waystoneTier !== undefined) {
      draft.misc.waystoneTier = { enabled: true, value: { min: item.waystoneTier } };
    }
    if (isUnique || item.rarity === 'Gem') {
      draft.misc.corrupted = { enabled: true, value: item.corrupted };
    } else if (isEquipment && item.corrupted) {
      // A corrupted item can't be changed any more, so it is compared with
      // other corrupted ones. Some kinds only come corrupted (Prospero's
      // Coins), and there the filter changes nothing.
      draft.misc.corrupted = { enabled: true, value: true };
    }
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
    const price = draft.misc.priceCurrency;
    if (search.total === 0 && price?.enabled && price.value === EXALTED_OR_DIVINE) {
      const anyDraft: SearchDraft = { ...draft, misc: { ...draft.misc, priceCurrency: { ...price, enabled: false } } };
      const any = await ctx.api.search(draft.league, buildSearchQuery(anyDraft), reuse);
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
    const fetched = search.result.length
      ? await ctx.api.fetch(search.id, search.result.slice(0, count), reuse)
      : [];
    // Unique art for the unidentified unique picker, from whatever came back.
    ctx.art?.remember(fetched);
    if (shownDraft.uniques) shownDraft = { ...shownDraft, uniques: withArt(shownDraft.uniques, ctx) };

    const listings: Listing[] = [];
    // The player's own listings say nothing about what the item is worth: they are
    // shown, marked, and left out of the estimate and the count.
    const mine = (draft.excludeAccount || ctx.config.sales?.account || '').trim().toLowerCase();
    let own = 0;
    let unpriced = 0;
    for (const entry of fetched) {
      const isOwn = !!mine && entry.listing.account?.name?.toLowerCase() === mine;
      if (isOwn) own++;
      const price = entry.listing.price;
      if (!price || typeof price.amount !== 'number') {
        if (!isOwn) unpriced++;
        continue;
      }
      const listing: Listing = {
        amount: price.amount,
        currency: price.currency,
        account: entry.listing.account?.name,
        indexed: entry.listing.indexed,
        online: onlineStatus(entry.listing.account),
      };
      if (typeof entry.listing.fee === 'number') listing.instantBuyout = true;
      if (isOwn) listing.own = true;
      // The item itself, for the hover card, with the lines this search matched.
      const item = listedItem(entry.item);
      if (item) listing.item = compareWithYours(markMatches(item, draft), draft);
      listings.push(listing);
    }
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
      icon,
      warnings,
    };
  }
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
    let match = index.match(mod, { local: isLocalLine(item.itemClass, mod.text), sanctum });
    // A Heart of the Well's mod is searched by the pool's own stat, so it is
    // found even if the stat list words it differently.
    if (heartMod && !match) match = heartMatch(heartMod, mod);
    // Without any icon or markup the game left in the copied line.
    let label = tidy(mod.text);
    // A line the game broke in two (around an inline icon, or a two-line
    // stat): try it joined with the next line.
    const next = item.mods[i + 1];
    if (!match && next && next.source === mod.source) {
      const text = `${mod.text} ${next.text}`;
      match = index.match({ ...mod, text, values: [...mod.values, ...next.values] }, { sanctum });
      if (match) {
        label = tidy(text);
        joinedInto.add(i + 1);
      }
    }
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
    const fed = [...new Set([...(feeds.get(i) ?? []), ...(joinedInto.has(i + 1) ? (feeds.get(i + 1) ?? []) : [])])];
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
    if (heartMod) judgeHeartMod(draft, heartMod, heartPriced);
    else if (options.uniqueRolls) judgeUniqueRoll(draft, options.uniqueRolls[i], match.value, coveredMods.has(i));
    const affix = options.affixes?.[i] ?? value;
    if (affix?.side) draft.affix = affix.side;
    if (affix?.affix !== undefined) draft.affixGroup = affix.affix;
    if (affix?.affixName) draft.affixName = affix.affixName;
    drafts.push(withBounds(draft, match.value, minPercent));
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
  draft.affix = heart.side;
  if (heart.range && heart.position !== undefined) draft.roll = { percent: Math.round(heart.position * 100), range: heart.range };
  const { on, why } = heartWhy(heart, priced);
  draft.enabled = on;
  draft.verdict = on ? 'valuable' : 'low';
  draft.why = heart.range ? `Rolls ${heart.range}. ${why}` : why;
}

/**
 * A unique's unrevealed mods, as one filter: the count of them (Dec 19 2026:
 * unrevealed Hearts of the Well asked about 4 div, revealed ones mostly 5 to
 * 15 chaos). Undefined when every mod is revealed.
 */
function unrevealedFilter(item: ParsedItem): StatFilterDraft | undefined {
  const count = item.mods.filter((m) => unrevealedSide(m.text)).length;
  if (!count) return undefined;
  return {
    id: UNREVEALED_STAT,
    label: 'Unrevealed Modifiers',
    source: 'pseudo',
    enabled: true,
    keyTotal: true,
    itemValue: count,
    min: count,
    max: count,
    why:
      'Unrevealed mods are a gamble buyers pay for, so the search keeps to copies with as many still unrevealed. ' +
      'Starts on.',
  };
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

/** Sets min (or max, for negative values) to minPercent of the item's value. */
function withBounds(draft: StatFilterDraft, value: number | undefined, minPercent: number): StatFilterDraft {
  if (value === undefined) return draft;
  return Object.assign(draft, statBounds(value, minPercent));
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
