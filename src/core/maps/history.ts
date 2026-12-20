/**
 * The Map history's data: which drops to watch for (from Currency Exchange
 * prices), and the sums and lines the Map history page shows. Pure, so the
 * main process, the renderer and the tests share it.
 */
import { convert, type MarketCatalog, type MarketRates } from '../pricing/currency-market';
import type { MapDrop, MapRunRecord } from './map-runs';

export type ValueUnit = 'exalted' | 'chaos' | 'divine';
export const VALUE_UNITS: readonly ValueUnit[] = ['exalted', 'chaos', 'divine'];
export const UNIT_SHORT: Record<ValueUnit, string> = { exalted: 'ex', chaos: 'chaos', divine: 'div' };

export function isValueUnit(value: unknown): value is ValueUnit {
  return VALUE_UNITS.includes(value as ValueUnit);
}

/** What the setup chose to watch for. */
export interface WatchSettings {
  /** Drops worth at least this much are noted... */
  minValue: number;
  /** ...in this currency. */
  minUnit: ValueUnit;
  /** Also noted whatever they're worth. */
  extraItems: string[];
  /** The loot filter's S tier items (main reads them from the filter the game uses), noted too. */
  filterItems?: string[];
}

/** The drops to watch for, worked out from prices. */
export interface WatchList {
  /** Item names to watch for, most valuable first. */
  items: string[];
  /** Every Currency Exchange item name, to tell a watched name inside a longer one. */
  vocabulary: string[];
  /** Price of one, in divine, by name. */
  values: Record<string, number>;
  /** Rates against divine, to show values in. */
  rates?: MarketRates;
  /** When the prices were read (ms). */
  at: number;
}

/**
 * poe.ninja categories left out: an uncut gem's name only differs by its
 * level ("Uncut Skill Gem (Level 19)"), which a ground label read doesn't
 * reliably tell apart.
 */
const SKIPPED_TYPES = new Set(['UncutGems']);
/** Most a run keeps in the history file; the oldest go first. */
export const MAX_RUNS = 2000;

/** At least `min`, give or take rounding (a Divine Orb is worth 1 div however rates were converted). */
const reaches = (value: number, min: number) => value >= min * (1 - 1e-9);

/** Clean names from a text box: one per line, blank lines and repeats dropped. */
export function itemLines(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const name = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (name.length < 3 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out.slice(0, 200);
}

/** Watch-list settings checked (they come from a page or the settings file). */
export function cleanWatchSettings(value: unknown, fallback: WatchSettings): WatchSettings {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const min = typeof v.minValue === 'number' && Number.isFinite(v.minValue) && v.minValue >= 0 ? Math.min(v.minValue, 1e6) : fallback.minValue;
  const unit = isValueUnit(v.minUnit) ? v.minUnit : fallback.minUnit;
  const extra = Array.isArray(v.extraItems) ? itemLines(v.extraItems.filter((x) => typeof x === 'string').join('\n')) : fallback.extraItems;
  return { minValue: min, minUnit: unit, extraItems: extra };
}

/** The items worth watching for: every exchange item worth the minimum, plus the extra names and the filter's. */
export function buildWatchList(catalog: MarketCatalog, settings: WatchSettings, now: number): WatchList {
  const min = convert(settings.minValue, settings.minUnit, catalog.primary, catalog);
  const values: Record<string, number> = {};
  const vocabulary: string[] = [];
  const worth: { name: string; value: number }[] = [];
  for (const item of catalog.items) {
    vocabulary.push(item.name);
    values[item.name] = item.value;
    if (SKIPPED_TYPES.has(item.type) || min === undefined) continue;
    if (reaches(item.value, min)) worth.push({ name: item.name, value: item.value });
  }
  worth.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const items = worth.map((w) => w.name);
  const lower = new Set(items.map((n) => n.toLowerCase()));
  for (const name of [...settings.extraItems, ...(settings.filterItems ?? [])]) {
    if (lower.has(name.toLowerCase())) continue;
    lower.add(name.toLowerCase());
    // The exchange's spelling, when it has the item.
    items.push(catalog.items.find((i) => i.name.toLowerCase() === name.toLowerCase())?.name ?? name);
  }
  return { items, vocabulary, values, rates: { primary: catalog.primary, rates: catalog.rates }, at: now };
}

/** A run's drops by item: counts added up, most valuable first. */
export function groupDrops(drops: readonly MapDrop[]): { name: string; count: number; value?: number }[] {
  const by = new Map<string, { name: string; count: number; value?: number }>();
  for (const d of drops) {
    const g = by.get(d.name) ?? { name: d.name, count: 0 };
    g.count += d.count;
    if (d.value !== undefined) g.value = (g.value ?? 0) + d.value * d.count;
    by.set(d.name, g);
  }
  return [...by.values()].sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.count - a.count || a.name.localeCompare(b.name));
}

/** "Divine Orb, 2× Simulacrum". */
export function dropText(drops: readonly MapDrop[]): string {
  return groupDrops(drops)
    .map((g) => (g.count > 1 ? `${g.count}\u00d7 ${g.name}` : g.name))
    .join(', ');
}

/** What a run's drops were worth when they dropped, in divine (unpriced drops left out). */
export function runValue(run: Pick<MapRunRecord, 'drops'>): number {
  return run.drops.reduce((sum, d) => sum + (d.value ?? 0) * d.count, 0);
}

export interface MapTotals {
  maps: number;
  /** Time inside maps. */
  ms: number;
  drops: number;
  /** In divine. */
  value: number;
  /** Divine per hour inside maps, once there's enough time to say. */
  perHour?: number;
}

/** Totals of the runs that started in [from, to). */
export function totals(runs: readonly MapRunRecord[], from: number, to = Infinity): MapTotals {
  const out: MapTotals = { maps: 0, ms: 0, drops: 0, value: 0 };
  for (const r of runs) {
    if (r.start < from || r.start >= to) continue;
    out.maps++;
    out.ms += r.ms;
    out.drops += r.drops.reduce((n, d) => n + d.count, 0);
    out.value += runValue(r);
  }
  if (out.ms >= 10 * 60_000) out.perHour = out.value / (out.ms / 3_600_000);
  return out;
}

/** Start of the day (local time) `time` falls in. */
export function dayStart(time: number): number {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Keeps the newest MAX_RUNS runs. */
export function trimRuns<T extends { start: number }>(runs: T[], max = MAX_RUNS): T[] {
  return runs.length > max ? runs.slice(runs.length - max) : runs;
}
