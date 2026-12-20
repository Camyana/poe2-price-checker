import { protocol } from 'electron';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { byteRange, MEDIA_SCHEME, parseMediaUrl, type MediaKind } from '../core/maps';

/**
 * The Map history's player loads map videos, clips and their thumbnails from
 * its own scheme (poe2pc-media://video/<run id>, see mediaUrl in
 * core/maps/player.ts), not from file:// paths: the page can only name a run
 * and a clip of it, and main decides which file that is. Seeking works
 * (byte ranges), so a 3 GB video plays without being read whole.
 *
 * Must run before the app is ready.
 */
export function registerMapMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
  ]);
}

/** Answers the scheme's requests; `file` gives the file for an address, or null. */
export function serveMapMedia(file: (kind: MediaKind, runId: string, item?: string) => Promise<string | null>): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const asked = parseMediaUrl(request.url);
    const path = asked ? await file(asked.kind, asked.runId, asked.item).catch(() => null) : null;
    const size = path ? await stat(path).then((s) => s.size, () => 0) : 0;
    if (!asked || !path || !size) return new Response('Not found', { status: 404 });
    const range = byteRange(request.headers.get('range'), size);
    if (range === 'unsatisfiable') return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const { start, end } = range ?? { start: 0, end: size - 1 };
    const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>;
    return new Response(body, {
      status: range ? 206 : 200,
      headers: {
        'Content-Type': asked.kind === 'thumb' ? 'image/jpeg' : 'video/mp4',
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
        // Thumbnail addresses carry a version; a video's file can be replaced (joined again).
        'Cache-Control': asked.kind === 'thumb' ? 'max-age=86400' : 'no-cache',
      },
    });
  });
}
