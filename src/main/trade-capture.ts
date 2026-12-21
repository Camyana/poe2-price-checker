import type { WebContents } from 'electron';
import { apiRequest, searchBody, type ApiRequest, type TradeBucket, type TradeKind } from '../core/trade-market/records';
import type { HeaderSource } from '../core/trade/rate-limiter';
import { log } from './logger';

/**
 * Watches the trade site inside the Trade market page for its own API
 * calls, through the guest's DevTools protocol (Network domain only, read
 * only): each search it runs (what it sent, and the id and count it got
 * back) for the history, the listings it fetches for Compare, and every
 * answer's rate limit headers, so the app's own trade requests know what
 * the page has used of the shared per-IP budget.
 */
export interface CaptureEvents {
  search(kind: TradeKind, league: string, body: Record<string, unknown>, answer: { id?: string; total?: number }): void;
  listings(results: unknown[], searchId?: string): void;
  rateLimit(bucket: TradeBucket, status: number, headers: HeaderSource): void;
}

interface Pending {
  api: ApiRequest;
  method: string;
  postData?: string;
  hasPostData?: boolean;
  status?: number;
}

/** Response headers from the protocol (any case) as the rate limiter reads them. */
function headerSource(headers: Record<string, unknown>): HeaderSource {
  const lower = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { get: (name) => lower.get(name.toLowerCase()) ?? null };
}

/** Starts watching; returns a function that stops. */
export function captureTrade(guest: WebContents, baseUrl: string, events: CaptureEvents): () => void {
  const dbg = guest.debugger;
  try {
    if (!dbg.isAttached()) dbg.attach('1.3');
  } catch (err) {
    log.warn('Trade market: cannot watch the trade page (history and Compare are off)', err);
    return () => undefined;
  }
  const pending = new Map<string, Pending>();

  const finish = async (requestId: string, p: Pending) => {
    if (p.status !== 200) return;
    const kind: TradeKind | undefined = p.api.kind;
    const wanted = p.api.bucket === 'fetch' || (kind && p.method === 'POST');
    if (!wanted) return;
    const { body, base64Encoded } = (await dbg.sendCommand('Network.getResponseBody', { requestId })) as { body: string; base64Encoded: boolean };
    const answer = JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body) as Record<string, unknown>;
    if (p.api.bucket === 'fetch') {
      if (Array.isArray(answer.result)) events.listings(answer.result, p.api.searchId);
      return;
    }
    let posted = p.postData;
    if (posted === undefined && p.hasPostData) {
      posted = ((await dbg.sendCommand('Network.getRequestPostData', { requestId })) as { postData: string }).postData;
    }
    const sent = searchBody(kind!, posted ? JSON.parse(posted) : undefined);
    if (!sent || !p.api.league) return;
    events.search(kind!, p.api.league, sent, {
      ...(typeof answer.id === 'string' ? { id: answer.id } : {}),
      ...(typeof answer.total === 'number' ? { total: answer.total } : {}),
    });
  };

  const onMessage = (_e: unknown, method: string, params: Record<string, any>) => {
    const requestId = params.requestId as string | undefined;
    if (!requestId) return;
    if (method === 'Network.requestWillBeSent') {
      const api = apiRequest(String(params.request?.url ?? ''), baseUrl);
      if (!api) return;
      pending.set(requestId, {
        api,
        method: String(params.request.method ?? 'GET'),
        ...(typeof params.request.postData === 'string' ? { postData: params.request.postData } : {}),
        ...(params.request.hasPostData ? { hasPostData: true } : {}),
      });
    } else if (method === 'Network.responseReceived') {
      const p = pending.get(requestId);
      if (!p) return;
      p.status = Number(params.response?.status ?? 0);
      events.rateLimit(p.api.bucket, p.status, headerSource(params.response?.headers ?? {}));
    } else if (method === 'Network.loadingFinished') {
      const p = pending.get(requestId);
      pending.delete(requestId);
      if (p) finish(requestId, p).catch((err) => log.warn('Trade market: could not read a trade answer', err));
    } else if (method === 'Network.loadingFailed') {
      pending.delete(requestId);
    }
  };
  dbg.on('message', onMessage);
  dbg.sendCommand('Network.enable', { maxPostDataSize: 256 * 1024 }).catch((err) => log.warn('Trade market: network watch failed', err));

  return () => {
    dbg.removeListener('message', onMessage);
    try {
      if (!guest.isDestroyed() && dbg.isAttached()) dbg.detach();
    } catch {
      // Already gone with the page.
    }
  };
}
