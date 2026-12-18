import { RateLimitWaitError } from './rate-limiter';
import { TradeApiError } from './trade-api';

/**
 * Turns a failed price check into words for the overlay: whose problem it
 * is, what happened, and whether trying again can help.
 *
 * - 'site': the trade site (GGG) failed, is down or didn't answer. Nothing is
 *   wrong with the app; trying again in a moment usually works.
 * - 'busy': the trade site's rate limit. Try again once the wait is over.
 * - 'network': no connection to the trade site at all.
 * - 'account': the site turned down the pathofexile.com sign-in.
 * - 'app': the price checker got it wrong: a search the site won't take, or
 *   a bug. Trying the same again won't help.
 */
export type CheckErrorSide = 'site' | 'busy' | 'network' | 'account' | 'app';

export interface CheckError {
  side: CheckErrorSide;
  /** What happened, in a few words. */
  title: string;
  /** Whose problem it is and what to do about it. */
  message: string;
  /** One line for small spaces (the Weigh stats row). */
  summary: string;
  /** Whether trying again may work: the overlay offers a Try again button. */
  retry: boolean;
  /** Seconds to wait before trying again (the rate limit). */
  waitSec?: number;
  /** The technical side, for a bug report: the request, the HTTP status and the site's own words. */
  detail?: string;
}

/** The trade site's error codes, from the answer body ({ error: { code, message } }). */
const GGG_CODES: Record<number, string> = {
  1: 'Resource not found',
  2: 'Invalid query',
  3: 'Rate limit exceeded',
  4: 'Internal error',
  5: 'Unexpected content type',
  6: 'Forbidden',
  7: 'Temporarily unavailable',
  8: 'Unauthorized',
  9: 'Method not allowed',
  10: 'Unprocessable entity',
};

const STATUS_NAMES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  408: 'Request Timeout',
  413: 'Payload Too Large',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  520: 'Unknown Error',
  521: 'Web Server Is Down',
  522: 'Connection Timed Out',
  523: 'Origin Is Unreachable',
  524: 'A Timeout Occurred',
  525: 'SSL Handshake Failed',
  526: 'Invalid SSL Certificate',
  530: 'Origin Error',
};

/** What each kind of request was doing, for "while ...". */
const DOING: Record<string, string> = {
  search: 'searching',
  fetch: 'loading the listings',
  exchange: 'searching the Currency Exchange',
  data: 'loading its item and stat lists',
};

/** Short names of each kind of request, for the detail line. */
const REQUEST_NAMES: Record<string, string> = {
  search: 'search',
  fetch: 'listings fetch',
  exchange: 'Currency Exchange search',
  data: 'data lookup',
};

/** Connection errors that mean this PC is offline, not that the trade site is. */
const OFFLINE =
  /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED|ERR_NETWORK_CHANGED|ERR_ADDRESS_UNREACHABLE|ERR_NETWORK_ACCESS_DENIED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH/;

const AGAIN = 'Try again in a moment.';

export function describeCheckError(err: unknown): CheckError {
  if (err instanceof RateLimitWaitError) {
    const waitSec = Math.max(1, Math.ceil(err.waitMs / 1000));
    return {
      side: 'busy',
      title: 'Waiting on the trade site’s search limit',
      message: `The price checker is holding back for ${waitSec}s so the trade site doesn’t lock you out of searching. That’s the site’s limit, not a fault.`,
      summary: `At the trade site’s search limit. Try again in ${waitSec}s.`,
      retry: true,
      waitSec,
    };
  }
  if (err instanceof TradeApiError) return describeTradeError(err);
  return appBug(err instanceof Error ? err.message : String(err));
}

function describeTradeError(err: TradeApiError): CheckError {
  const { status, info } = err;
  const doing = DOING[info.request ?? ''] ?? 'answering';
  const detail = detailLine(err);
  const site = (title: string, message: string, summary: string): CheckError => ({ side: 'site', title, message, summary, retry: true, detail });

  if (info.failure === 'timeout') {
    return site(
      'The trade site didn’t answer',
      `It took too long while ${doing}, which usually means it’s busy. That’s on GGG’s side, not the price checker. ${AGAIN}`,
      `The trade site didn’t answer in time. ${AGAIN}`,
    );
  }
  if (info.failure === 'network') {
    if (OFFLINE.test(info.detail ?? err.message)) {
      return {
        side: 'network',
        title: 'You seem to be offline',
        message: 'The price checker couldn’t reach pathofexile.com at all. Check your internet connection, then try again.',
        summary: 'Couldn’t reach pathofexile.com. Check your internet, then try again.',
        retry: true,
        detail,
      };
    }
    return {
      side: 'network',
      title: 'Couldn’t reach the trade site',
      message: `The connection failed while ${doing}. That’s usually the trade site being busy or down. ${AGAIN} If it keeps happening, check your internet connection.`,
      summary: `Couldn’t reach the trade site. ${AGAIN}`,
      retry: true,
      detail,
    };
  }
  if (status === 429 || info.code === 3) {
    const waitSec = info.retryAfterSec;
    const when = waitSec ? `in ${waitSec}s` : 'in a minute';
    return {
      side: 'busy',
      title: 'Too many searches for now',
      message: waitSec
        ? `The trade site limits how often anyone can search, and it asked to wait ${waitSec}s before the next one.`
        : 'The trade site limits how often anyone can search, and it asked to wait before the next one. Try again in a minute.',
      summary: `Too many searches for now. Try again ${when}.`,
      retry: true,
      ...(waitSec ? { waitSec } : {}),
      detail,
    };
  }
  if (status === 401 || info.code === 8) {
    return {
      side: 'account',
      title: 'Your pathofexile.com sign-in has run out',
      message: 'The trade site no longer accepts the sign-in. Sign in again from the tray menu (Sign in to pathofexile.com...), then try again.',
      summary: 'Your pathofexile.com sign-in has run out. Sign in again from the tray menu.',
      retry: true,
      detail,
    };
  }
  if (status === 503 || info.code === 7) {
    return site(
      'The trade site is down for now',
      `It says it’s unavailable, often for maintenance or a restart. That’s on GGG’s side, not the price checker. Try again in a few minutes.`,
      'The trade site is down for now. Try again in a few minutes.',
    );
  }
  if (status === 403 || info.code === 6) {
    return site(
      'The trade site turned the request away',
      `It refused it (403 Forbidden) while ${doing}. The site does that for a while when it’s under load or its protection is up. That’s on GGG’s side. Try again in a few minutes; if it keeps happening, sign in again from the tray menu.`,
      'The trade site turned the request away (403). Try again in a few minutes.',
    );
  }
  // A 405 with no message is a trade site hiccup: the app's requests never
  // change method (seen 2026-12-17, every search answered 405 for 10 minutes).
  if (status >= 500 || status === 408 || status === 405 || info.code === 4 || info.code === 9) {
    const name = STATUS_NAMES[status];
    return site(
      'The trade site is having trouble',
      `It answered with an error (${status}${name ? ` ${name}` : ''}) while ${doing}. That’s on GGG’s side, not the price checker. ${AGAIN}`,
      `The trade site is having trouble (${status}). ${AGAIN}`,
    );
  }
  if (info.unreadable && status >= 200 && status < 300) {
    return site(
      'The trade site sent a broken answer',
      `Its answer while ${doing} wasn’t readable. That’s on GGG’s side, not the price checker. ${AGAIN}`,
      `The trade site sent a broken answer. ${AGAIN}`,
    );
  }
  if (status === 404 && info.league && (info.request === 'search' || info.request === 'exchange')) {
    return {
      side: 'app',
      title: `The trade site doesn’t know the league “${info.league}”`,
      message: 'The league may have ended or been renamed. Pick another one in Settings (league), or leave it blank to use the current league.',
      summary: `The trade site doesn’t know the league “${info.league}”. Pick another in Settings.`,
      retry: false,
      detail,
    };
  }
  if (status === 400 || status === 422 || info.code === 2 || info.code === 10) {
    const said = info.detail ? `It said: “${info.detail}”. ` : '';
    return {
      side: 'app',
      title: info.request === 'fetch' ? 'The trade site rejected the listings request' : 'The trade site rejected the search',
      message: `${said}The price checker built a search the site won’t take: a problem on our side, not GGG’s, so trying the same again won’t help. Changing the filters and searching again may get around it.`,
      summary: `The trade site rejected the search${info.detail ? ` (${info.detail})` : ''}: a problem in the price checker.`,
      retry: false,
      detail,
    };
  }
  // Any other 4xx: the request itself was wrong.
  const name = STATUS_NAMES[status];
  return {
    side: 'app',
    title: 'The trade site refused the request',
    message: `It answered ${status}${name ? ` (${name})` : ''} while ${doing}${info.detail ? `: “${info.detail}”` : ''}. That points to a problem in the price checker, not the trade site, so trying the same again won’t help.`,
    summary: `The trade site refused the request (${status}): a problem in the price checker.`,
    retry: false,
    detail,
  };
}

function appBug(message: string): CheckError {
  return {
    side: 'app',
    title: 'Something went wrong in the price checker',
    message: 'This is a problem on our side, not the trade site’s, so trying the same again won’t help.',
    summary: `Something went wrong in the price checker: ${message}`,
    retry: false,
    detail: message,
  };
}

/** "Trade site search · HTTP 502 · Internal error: ..." */
function detailLine(err: TradeApiError): string {
  const { status, info } = err;
  const parts = [`Trade site ${REQUEST_NAMES[info.request ?? ''] ?? 'request'}`];
  if (info.failure === 'timeout') parts.push('timed out');
  else if (info.failure === 'network') parts.push('connection failed');
  else if (status) parts.push(`HTTP ${status}`);
  if (info.code !== undefined) parts.push(`code ${info.code}${GGG_CODES[info.code] ? ` (${GGG_CODES[info.code]})` : ''}`);
  if (info.detail && info.failure !== 'timeout') parts.push(info.detail);
  // An error page instead of JSON is usual for a 5xx; on a 2xx it's the fault.
  else if (info.unreadable && status >= 200 && status < 300) parts.push('not JSON');
  return parts.join(' · ');
}
