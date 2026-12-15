import { app } from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WAITED_MS } from '../core/trade/trade-api';
import { log } from './logger';

/**
 * A small record of the last price checks, for finding out why a search
 * found nothing: the item text the game copied, and each trade request with
 * its body and what came back (total, error). Kept in the settings folder as
 * check-log.json, newest last, at most 40 entries. Never holds cookies or
 * headers. Added 2026-12-14 for Cam's Redblade Banner, which found 0 in the
 * app while the same filters found listings on the site.
 *
 * Timings (2026-12-15, "price checks feel slower"): `at` is when a request
 * was sent, `ms` how long the trade site took to answer, `waitedMs` how long
 * it waited for rate limit room first. A "result" entry gives a check's
 * whole time, from the hotkey to the overlay showing prices (a few ms when
 * the same search from the last minute was reused).
 */
const MAX_ENTRIES = 40;

interface Entry {
  at: string;
  kind: 'item' | 'request' | 'result';
  text?: string;
  ms?: number;
  waitedMs?: number;
  method?: string;
  path?: string;
  body?: unknown;
  status?: number;
  total?: number;
  results?: number;
  error?: unknown;
}

const entries: Entry[] = [];
let writing = Promise.resolve();

function push(entry: Entry): void {
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  const file = join(app.getPath('userData'), 'check-log.json');
  const text = JSON.stringify(entries, null, 1) + '\n';
  writing = writing.then(() => writeFile(file, text, 'utf8')).catch((err) => log.warn('Could not write the check log', err));
}

/** The item text a price check started from. */
export function logItemText(text: string): void {
  push({ at: new Date().toISOString(), kind: 'item', text });
}

/** A price check's whole time, from the hotkey (or Search) to the overlay showing it. */
export function logResult(ms: number): void {
  push({ at: new Date().toISOString(), kind: 'result', ms });
}

/** Wraps a fetch so each trade API request and its outcome is logged. */
export function loggedFetch(inner: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const started = Date.now();
    const entry: Entry = { at: new Date(started).toISOString(), kind: 'request', method: init?.method ?? 'GET', path: url.pathname + url.search };
    if (!url.pathname.includes('/api/trade2/')) return inner(input, init);
    const waited = (init as { [WAITED_MS]?: number } | undefined)?.[WAITED_MS];
    if (typeof waited === 'number' && waited >= 1) entry.waitedMs = waited;
    if (typeof init?.body === 'string') {
      try {
        entry.body = JSON.parse(init.body);
      } catch {
        entry.body = init.body.slice(0, 2000);
      }
    }
    try {
      const res = await inner(input, init);
      entry.ms = Date.now() - started;
      entry.status = res.status;
      // The stat list is huge and the same every time; only searches and fetches matter.
      if (!url.pathname.includes('/data/')) {
        try {
          const json = (await res.clone().json()) as { total?: number; result?: unknown; error?: unknown };
          if (typeof json.total === 'number') entry.total = json.total;
          if (Array.isArray(json.result)) entry.results = json.result.length;
          else if (json.result && typeof json.result === 'object') entry.results = Object.keys(json.result).length;
          if (json.error) entry.error = json.error;
        } catch {
          // not JSON
        }
      }
      push(entry);
      return res;
    } catch (err) {
      entry.ms = Date.now() - started;
      entry.error = err instanceof Error ? err.message : String(err);
      push(entry);
      throw err;
    }
  };
}
