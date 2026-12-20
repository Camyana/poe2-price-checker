/**
 * What the Map history's player shows of a run: its events in time order
 * (drops, deaths, level-ups, coming back in, clips) and where each sits in
 * the run's video, plus the addresses the page loads videos, clips and
 * thumbnails from (src/main/map-media.ts serves them).
 *
 * Pure: the dashboard page and the main process both use it.
 */
import { footageAt } from './footage';
import type { MapRunRecord } from './map-runs';

export type RunEventKind = 'drop' | 'death' | 'level' | 'return' | 'clip';

export interface RunEvent {
  kind: RunEventKind;
  /** Wall-clock time (ms). */
  time: number;
  /** Where it is in the run's video (seconds); since the run started when it has no video. */
  at: number;
  title: string;
  /** A drop's worth in divine (the whole stack), when it was priced. */
  value?: number;
  /** A drop's index in run.drops, or a clip's in run.clips. */
  index?: number;
  /** The clip file, once one was cut. */
  clip?: string;
}

const KIND_ORDER: Record<RunEventKind, number> = { return: 0, level: 1, death: 2, drop: 3, clip: 4 };

/** The run's video can be played: joined, and not deleted. */
export function hasVideo(run: Pick<MapRunRecord, 'footage' | 'open'>): boolean {
  return !run.open && !!run.footage?.video && !run.footage.deleted;
}

/** The run's events, first first. */
export function runEvents(run: MapRunRecord): RunEvent[] {
  const parts = run.footage?.parts;
  const at = (time: number) =>
    (parts?.length ? (footageAt(parts, time)?.inVideo ?? 0) : Math.max(0, time - run.start)) / 1000;
  const events: RunEvent[] = [];
  run.drops.forEach((d, index) => {
    events.push({
      kind: 'drop',
      time: d.time,
      at: at(d.time),
      title: `${d.count > 1 ? `${d.count}\u00d7 ` : ''}${d.name}${d.ritual ? ' (Ritual)' : ''}`,
      ...(d.value !== undefined ? { value: d.value * d.count } : {}),
      index,
      ...(d.clip ? { clip: d.clip } : {}),
    });
  });
  for (const time of run.deathTimes ?? []) events.push({ kind: 'death', time, at: at(time), title: 'Died' });
  for (const time of run.returns ?? []) events.push({ kind: 'return', time, at: at(time), title: 'Back in' });
  for (const l of run.levelUps ?? []) events.push({ kind: 'level', time: l.time, at: at(l.time), title: `Level ${l.level}` });
  (run.clips ?? []).forEach((c, index) => events.push({ kind: 'clip', time: c.time, at: at(c.time), title: 'Clip', index, clip: c.path }));
  return events.sort((a, b) => a.time - b.time || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

/** "4:07", or "1:02:09" past an hour. */
export function clockTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// ---------------------------------------------------------------- media addresses

/** The page's own scheme for map videos, clips and thumbnails (registered in src/main/map-media.ts). */
export const MEDIA_SCHEME = 'poe2pc-media';
export type MediaKind = 'video' | 'clip' | 'thumb';
const MEDIA_KINDS: readonly MediaKind[] = ['video', 'clip', 'thumb'];

/** A drop's clip ("d3") or one of the run's own clips ("c0"). */
export function clipItem(kind: 'drop' | 'clip', index: number): string {
  return `${kind === 'drop' ? 'd' : 'c'}${index}`;
}

export function parseClipItem(item: string | undefined): { kind: 'drop' | 'clip'; index: number } | undefined {
  const m = /^([dc])(\d{1,5})$/.exec(item ?? '');
  return m ? { kind: m[1] === 'd' ? 'drop' : 'clip', index: Number(m[2]) } : undefined;
}

/**
 * The address of a run's video, a clip of it (`item` from clipItem), or a
 * thumbnail of either. `version` changes the address when the file does
 * (the page caches by address).
 */
export function mediaUrl(kind: MediaKind, runId: string, item?: string, version?: string): string {
  const path = `${MEDIA_SCHEME}://${kind}/${encodeURIComponent(runId)}${item ? `/${item}` : ''}`;
  return version ? `${path}?v=${encodeURIComponent(version)}` : path;
}

export function parseMediaUrl(url: string): { kind: MediaKind; runId: string; item?: string } | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  const kind = u.hostname as MediaKind;
  if (u.protocol !== `${MEDIA_SCHEME}:` || !MEDIA_KINDS.includes(kind)) return undefined;
  const [id, item, ...rest] = u.pathname.slice(1).split('/');
  if (!id || rest.length) return undefined;
  let runId: string;
  try {
    runId = decodeURIComponent(id);
  } catch {
    return undefined;
  }
  if (item !== undefined && !parseClipItem(item)) return undefined;
  return { kind, runId, ...(item ? { item } : {}) };
}

/**
 * The bytes a Range header asks for ("bytes=0-", "bytes=100-199",
 * "bytes=-500"), within a file of `size`. Undefined for the whole file (no
 * header, or one this doesn't read); 'unsatisfiable' past the end.
 */
export function byteRange(header: string | null | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | undefined {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!m || (!m[1] && !m[2])) return undefined;
  let start: number;
  let end: number;
  if (!m[1]) {
    // The last N bytes.
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}
