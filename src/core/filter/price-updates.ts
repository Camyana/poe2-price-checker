import type { CatalogItem } from './catalog';
import { applyAutoTier, DEFAULT_TIER_PRICES, isPriceUnit, planAutoTier, tierThresholds, type ExchangeRates, type TierPrice, type TierPrices, type ValuedItem } from './currency-tiers';
import { parseFilter, serializeFilter, type FilterDocument } from './document';
import { filterCatalog, filterVoice, savedFilter, type TtsSettings } from './filter-voice';
import { repairGemLevelNames } from './gem-levels';
import { updateGambles } from './gambles';
import { withoutGenerated } from './generated';
import { PARENT_TIERS } from './parent-tiers';
import { migrateRenamedBases } from './renamed-bases';
import { applyUniqueTiers, dropGoneUniques, placeUnlistedUniques, planUniqueTiers, type UniqueBase, type UniquePrice } from './unlisted-uniques';
import { ORIGINAL_VOICE, type VoicePackInfo, type VoiceScale } from './voices';

/**
 * Automatic price updates: every few hours the app does to a filter what the
 * player would do on the Prices page: open it, press Update and Update
 * uniques, and save. This file says when and what; src/main/price-updates.ts
 * keeps the time, gets the prices and writes the file.
 */

/** What the player set for tiering by price, on the Prices page and the Currency tab. */
export interface TierPicks {
  prices: TierPrices;
  /** Currency Exchange items locked where they are. */
  keep: string[];
  /** Unique bases locked in their tier. */
  keepUniques: string[];
}

/** How the last update of a filter went. */
export interface PriceUpdateRun {
  /** When its tiers last matched the prices (ms since 1970); unset until one update worked. */
  at?: number;
  /** Items that changed tier then. */
  currency: number;
  uniques: number;
  /** Gamble bases that came into the filter or left it. */
  gambles: number;
  /** Names fixed that would have stopped the game loading the filter. */
  fixed: number;
  /** When the latest try failed, and why. */
  failedAt?: number;
  problem?: string;
}

export interface PriceUpdateSettings {
  /** Hours between updates. */
  hours: number;
  /** Paths of the filters that update by themselves. */
  filters: string[];
  picks: TierPicks;
  /** By path. */
  last: Record<string, PriceUpdateRun>;
}

export const DEFAULT_UPDATE_HOURS = 6;
/** poe.ninja's prices change about hourly, so more often than that finds nothing new. */
export const MIN_UPDATE_HOURS = 1;
export const MAX_UPDATE_HOURS = 168;
/** After a failed try (no internet, poe.ninja down), how long until the next. */
const RETRY_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** Whole hours within the limits; undefined for anything that is no number. */
export function updateHours(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(MAX_UPDATE_HOURS, Math.max(MIN_UPDATE_HOURS, Math.round(value)));
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);
const count = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.round(v) : 0);
const time = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function readTierPrices(raw: unknown): TierPrices {
  const out: TierPrices = { ...DEFAULT_TIER_PRICES };
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Partial<TierPrice> | undefined>;
  for (const tier of PARENT_TIERS) {
    const p = saved[tier];
    if (typeof p?.amount === 'number' && p.amount >= 0 && isPriceUnit(p.unit)) out[tier] = { amount: p.amount, unit: p.unit };
  }
  return out;
}

export function readTierPicks(raw: unknown): TierPicks {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof TierPicks, unknown>>;
  return { prices: readTierPrices(saved.prices), keep: strings(saved.keep), keepUniques: strings(saved.keepUniques) };
}

/** The settings from their file; anything missing or broken becomes the default. */
export function readPriceUpdateSettings(raw: unknown): PriceUpdateSettings {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof PriceUpdateSettings, unknown>>;
  const filters = strings(saved.filters);
  const last: Record<string, PriceUpdateRun> = {};
  const runs = (saved.last && typeof saved.last === 'object' ? saved.last : {}) as Record<string, Partial<PriceUpdateRun> | undefined>;
  for (const path of filters) {
    const run = runs[path];
    if (!run || typeof run !== 'object') continue;
    const at = time(run.at);
    const failedAt = time(run.failedAt);
    last[path] = {
      ...(at === undefined ? {} : { at }),
      currency: count(run.currency),
      uniques: count(run.uniques),
      gambles: count(run.gambles),
      fixed: count(run.fixed),
      ...(failedAt === undefined ? {} : { failedAt, problem: typeof run.problem === 'string' ? run.problem : '' }),
    };
  }
  return { hours: updateHours(saved.hours) ?? DEFAULT_UPDATE_HOURS, filters, picks: readTierPicks(saved.picks), last };
}

/** When a filter's next update is due (ms since 1970): 0 when it never had one. */
export function nextUpdateAt(run: PriceUpdateRun | undefined, hours: number): number {
  if (run?.failedAt !== undefined) return run.failedAt + RETRY_MS;
  return run?.at === undefined ? 0 : run.at + hours * HOUR_MS;
}

/** The filters whose update is due. A last update in the future means the PC's clock was put back: due. */
export function dueFilters(settings: PriceUpdateSettings, now: number): string[] {
  return settings.filters.filter((path) => {
    const run = settings.last[path];
    return now >= nextUpdateAt(run, settings.hours) || (run?.failedAt ?? run?.at ?? 0) > now;
  });
}

// ---------------------------------------------------------------------------
// One update

/** Today's prices: the Currency Exchange in exalted orbs, uniques in divines. */
export interface TierPriceData extends ExchangeRates {
  items: ValuedItem[];
  bases: UniqueBase[];
  uniquePrices: UniquePrice[];
}

export interface RetierResult {
  /** Currency Exchange items that changed tier or were added. */
  currency: number;
  /** Unique bases that changed tier or got their first. */
  uniques: number;
  /** Bases that now are, or no longer are, worth an Orb of Chance by the player's price. */
  gambles: number;
  /** Names the game no longer has, renamed or taken out, and uncut gem levels it would have ignored. */
  fixed: number;
}

/**
 * Puts everything the filter tiers by price where today's prices say, as
 * opening it and pressing every Update button would. The player's locks and
 * overrides stay.
 */
export function retierByPrice(doc: FilterDocument, data: TierPriceData, picks: TierPicks): RetierResult {
  const thresholds = tierThresholds(picks.prices, data);
  if (!thresholds) throw new Error("today's prices have no divine or chaos rate");
  // The same repairs, in the same order, as opening the filter in the designer.
  const fixed = migrateRenamedBases(doc).length + repairGemLevelNames(doc).length + dropGoneUniques(doc, data.bases).length;
  const placed = placeUnlistedUniques(doc, data.bases, data.uniquePrices).length;
  const uniqueMoves = planUniqueTiers(doc, data.uniquePrices, new Set(picks.keepUniques));
  applyUniqueTiers(doc, uniqueMoves);
  const moves = planAutoTier(doc, data.items, thresholds, new Set(picks.keep));
  applyAutoTier(doc, moves);
  const gambles = updateGambles(doc, data.uniquePrices, data);
  return { currency: moves.length, uniques: placed + uniqueMoves.length, gambles, fixed };
}

/** Everything one update of one filter needs, so it can run in a process of its own. */
export interface PriceUpdateJob {
  /** The filter file's text. */
  text: string;
  fileName: string;
  data: TierPriceData;
  picks: TierPicks;
  /** Spoken names are written fresh on every save (filter-voice.ts). */
  tts: { settings: TtsSettings; files: string[]; packs: VoicePackInfo[] };
  /** The trade site's items; empty when it can't be reached. */
  catalog: CatalogItem[];
}

export interface PriceUpdateResult extends RetierResult {
  /** The text to save; unset when the tiers already match the prices. */
  text?: string;
  /** The voice pack the text plays clips of. */
  pack?: { id: string; scale: VoiceScale };
}

export function runPriceUpdate(job: PriceUpdateJob): PriceUpdateResult {
  const doc = parseFilter(withoutGenerated(job.text));
  const before = serializeFilter(doc);
  const result = retierByPrice(doc, job.data, job.picks);
  if (serializeFilter(doc) === before) return { ...result, currency: 0, uniques: 0, gambles: 0, fixed: 0 };
  const names = filterCatalog(doc, job.catalog).map((i) => i.name);
  const voice = filterVoice(job.fileName, job.tts.settings, job.tts, names);
  // Without the trade site's list some items would lose their spoken name.
  if (voice.on && !job.catalog.length) throw new Error("the trade site's item list didn't load");
  const { text } = savedFilter(doc, voice);
  return { ...result, text, ...(voice.on && voice.voice !== ORIGINAL_VOICE ? { pack: { id: voice.voice, scale: voice.scale } } : {}) };
}

/** "14 items and 3 uniques changed tier, 1 gamble base changed", or undefined when nothing did. */
export function retierText(result: RetierResult): string | undefined {
  const n = (count: number, word: string) => (count ? `${count} ${word}${count === 1 ? '' : 's'}` : '');
  const moved = [n(result.currency, 'item'), n(result.uniques, 'unique')].filter(Boolean).join(' and ');
  const changes = [moved && `${moved} changed tier`, result.gambles && `${n(result.gambles, 'gamble base')} changed`].filter(Boolean).join(', ');
  if (changes) return changes;
  return result.fixed ? `${n(result.fixed, 'old name')} fixed` : undefined;
}
