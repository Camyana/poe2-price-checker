/**
 * When My sales price checks the player's listings by itself, and which ones:
 * the settings drawer's choices, the hours automatic checks may run in, and
 * the automatic queue (`book.queue.night`) kept in step with both.
 *
 * What the player asks for with a button goes in `book.queue.now` instead and
 * runs at any hour.
 */
import type { AppConfig } from '../config';
import { inNightWindow, nextNightStart, VALUATION_VERSION, type SaleBook, type SaleRecord } from './ledger';

/** Everything in the settings drawer: the `sales` settings without the account. */
export type SalesSettings = Omit<AppConfig['sales'], 'account'>;

const HOUR_MS = 3600 * 1000;
/** How often the drawer offers to look for changes (minutes, 0 = only by hand). */
export const SCAN_CHOICES = [0, 15, 30, 60, 120, 360];
/** How often the drawer offers to check a priced item again (hours, 0 = never). */
export const RECHECK_CHOICES = [0, 12, 24, 72, 168];
/**
 * An item is due again a little early. Its check took place somewhere inside
 * yesterday's hours, so counting full days would push it later every night.
 */
const RECHECK_SLACK = 0.9;

const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** The settings after a change from the window, ignoring anything that isn't a valid value. */
export function changeSettings(current: SalesSettings, change: unknown): SalesSettings {
  const next = { ...current, skipTabs: skippedTabs(current) };
  if (typeof change !== 'object' || change === null) return next;
  const c = change as Record<string, unknown>;
  if (typeof c.autoCheck === 'boolean') next.autoCheck = c.autoCheck;
  if (typeof c.overnight === 'boolean') next.overnight = c.overnight;
  if (isTime(c.nightStart)) next.nightStart = c.nightStart;
  if (isTime(c.nightEnd)) next.nightEnd = c.nightEnd;
  if (typeof c.scanMinutes === 'number' && SCAN_CHOICES.includes(c.scanMinutes)) next.scanMinutes = c.scanMinutes;
  if (typeof c.recheckHours === 'number' && RECHECK_CHOICES.includes(c.recheckHours)) next.recheckHours = c.recheckHours;
  if (Array.isArray(c.skipTabs)) next.skipTabs = [...new Set(c.skipTabs.filter((t): t is string => typeof t === 'string'))];
  return next;
}

/** The tabs left out of price checks (a list even if the settings file was edited into something else). */
export function skippedTabs(settings: Pick<SalesSettings, 'skipTabs'>): string[] {
  return Array.isArray(settings.skipTabs) ? settings.skipTabs : [];
}

/** Of these items, those in a tab that is price checked. */
export function inCheckedTabs(book: SaleBook, ids: string[], settings: Pick<SalesSettings, 'skipTabs'>): string[] {
  const skip = new Set(skippedTabs(settings));
  return ids.filter((id) => book.items[id] && !skip.has(book.items[id]!.location.tab));
}

/** Whether automatic checks may run at this time. The same start and end is the whole day. */
export function checksOpen(settings: SalesSettings, date: Date): boolean {
  if (!settings.autoCheck) return false;
  if (!settings.overnight || settings.nightStart === settings.nightEnd) return true;
  return inNightWindow(date, settings.nightStart, settings.nightEnd);
}

/** When automatic checks may next run, from `date` on; undefined when they're off. */
export function nextChecksOpen(settings: SalesSettings, date: Date): Date | undefined {
  if (!settings.autoCheck) return undefined;
  return checksOpen(settings, date) ? date : nextNightStart(date, settings.nightStart, settings.nightEnd);
}

/** Why an item needs an automatic check: never tried, or its last check is too old. */
function due(rec: SaleRecord, settings: SalesSettings, now: number): 'new' | 'old' | undefined {
  const last = rec.valuations[rec.valuations.length - 1];
  if (!last) return 'new';
  if (settings.recheckHours > 0 && now - last.at >= settings.recheckHours * HOUR_MS * RECHECK_SLACK) return 'old';
  const priced = [...rec.valuations].reverse().find((v) => !v.error);
  // Priced before the expected sale price was worked out as now.
  return priced && priced.v !== VALUATION_VERSION ? 'old' : undefined;
}

/**
 * Brings the automatic queue in line with the settings: out go items sold or
 * in a tab that isn't checked, in come items never priced and, after them,
 * those due again, the longest ago first. Returns whether it changed.
 */
export function syncAutoQueue(book: SaleBook, settings: SalesSettings, now: number): boolean {
  const before = book.queue.night;
  let next: string[] = [];
  if (settings.autoCheck) {
    const listed = inCheckedTabs(book, Object.keys(book.items), settings).filter((id) => book.items[id]!.goneAt === undefined);
    const allowed = new Set(listed);
    next = before.filter((id) => allowed.has(id));
    const taken = new Set([...next, ...book.queue.now]);
    const add = { new: [] as string[], old: [] as string[] };
    for (const id of listed) {
      const why = taken.has(id) ? undefined : due(book.items[id]!, settings, now);
      if (why) add[why].push(id);
    }
    const lastAt = (id: string) => book.items[id]!.valuations.at(-1)?.at ?? 0;
    add.old.sort((a, b) => lastAt(a) - lastAt(b));
    next.push(...add.new, ...add.old);
  }
  book.queue.night = next;
  return next.length !== before.length || next.some((id, i) => id !== before[i]);
}
