import { BrowserWindow, session as electronSession, type Session } from 'electron';
import { log } from './logger';
import { BuildSourceError, ninjaModel } from './pob-sources';

/**
 * Reads a poe.ninja character page in a hidden window, as a browser visit
 * would, and hands back the build the page itself asked poe.ninja for.
 *
 * poe.ninja's character API (/api/protected/...) answers 403 to requests that
 * don't come from a page of its own, so asking it directly doesn't work. The
 * window only ever shows poe.ninja: other hosts (ads, trackers) and pictures
 * aren't loaded, and it closes as soon as the build arrives.
 */

const PARTITION = 'persist:poeninja';
/** poe.ninja, its assets, and Cloudflare's check page that it may show first. */
const HOSTS = new Set(['poe.ninja', 'assets.poe.ninja', 'challenges.cloudflare.com']);
const API_PATH = '/api/protected/characters/poe2/';
const TIMEOUT_MS = 25_000;

let ninjaSession: Session | undefined;

function sessionFor(): Session {
  if (ninjaSession) return ninjaSession;
  const ses = electronSession.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.webRequest.onBeforeRequest((details, callback) => {
    let allowed = false;
    try {
      const u = new URL(details.url);
      allowed = (u.protocol === 'https:' && HOSTS.has(u.hostname)) || u.protocol === 'data:' || u.protocol === 'blob:';
    } catch {
      allowed = false;
    }
    if (details.resourceType === 'image' || details.resourceType === 'media') allowed = false;
    callback({ cancel: !allowed });
  });
  ninjaSession = ses;
  return ses;
}

function isNinjaPage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'poe.ninja';
  } catch {
    return false;
  }
}

function isBuildRequest(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === 'poe.ninja' && u.pathname.startsWith(API_PATH);
  } catch {
    return false;
  }
}

const notFound = () =>
  new BuildSourceError("poe.ninja doesn't have that character. Check the link, or paste the build's Path of Building code instead.");

/** The page's answer that has a Path of Building export in it, parsed. */
export function readNinjaPage(pageUrl: string, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  if (!isNinjaPage(pageUrl)) return Promise.reject(new BuildSourceError("That isn't a poe.ninja page."));
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      session: sessionFor(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      images: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, url) => {
    if (!isNinjaPage(url)) e.preventDefault();
  });

  return new Promise<unknown>((resolve, reject) => {
    let finished = false;
    /** Build requests that answered 200, waiting for their body. */
    const waiting = new Set<string>();
    /** The last error status poe.ninja gave the page or its build request. */
    let refused = 0;

    const finish = (err: Error | undefined, value?: unknown) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        if (wc.debugger.isAttached()) wc.debugger.detach();
      } catch {
        // Already gone.
      }
      // Closed on the next turn: destroying a page inside one of its own events can crash Electron.
      setImmediate(() => {
        if (!win.isDestroyed()) win.destroy();
      });
      if (err) reject(err);
      else resolve(value);
    };

    const timer = setTimeout(() => {
      if (refused === 404) {
        finish(notFound());
        return;
      }
      finish(
        new BuildSourceError(
          refused
            ? `poe.ninja wouldn't send the build (it answered ${refused}). Copy the Path of Building code from the character's page on poe.ninja and paste it here instead.`
            : "poe.ninja didn't send the build in time. Try again, or copy the Path of Building code from the character's page on poe.ninja and paste it here.",
        ),
      );
    }, timeoutMs);

    wc.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
      // -3 is a navigation that was replaced by another one, not a failure.
      if (isMainFrame && code !== -3) finish(new BuildSourceError(`poe.ninja didn't open (${description || code}). Check your connection and try again.`));
    });
    wc.on('did-navigate', (_e, _url, status) => {
      if (status === 404) finish(notFound());
      // Cloudflare's check page comes back as 403 or 503 and then reloads itself, so this only notes it.
      else if (status >= 400) refused = status;
    });

    const onMessage = (_event: unknown, method: string, params: Record<string, unknown>) => {
      if (finished) return;
      if (method === 'Network.responseReceived') {
        const res = params.response as { url?: string; status?: number } | undefined;
        if (!res?.url || !isBuildRequest(res.url)) return;
        if (res.status === 200) waiting.add(String(params.requestId));
        else if (res.status) refused = res.status;
      } else if (method === 'Network.loadingFinished') {
        const id = String(params.requestId);
        if (!waiting.delete(id)) return;
        void wc.debugger
          .sendCommand('Network.getResponseBody', { requestId: id })
          .then((body: { body: string; base64Encoded: boolean }) => {
            const text = body.base64Encoded ? Buffer.from(body.body, 'base64').toString('utf8') : body.body;
            const json: unknown = JSON.parse(text);
            if (ninjaModel(json)) finish(undefined, json);
          })
          .catch((err: unknown) => log.warn('poe.ninja page: build answer unreadable', err));
      }
    };

    try {
      wc.debugger.attach('1.3');
    } catch (err) {
      finish(new BuildSourceError(`poe.ninja couldn't be opened here (${err instanceof Error ? err.message : String(err)}).`));
      return;
    }
    wc.debugger.on('message', onMessage);
    // Answered once the page's renderer is up, which is before the page asks for the build.
    wc.debugger
      .sendCommand('Network.enable', { maxResourceBufferSize: 32 * 1024 * 1024, maxTotalBufferSize: 64 * 1024 * 1024 })
      .catch((err: unknown) => {
        if (!finished) log.warn('poe.ninja page: network capture failed', err);
      });
    wc.loadURL(pageUrl).catch((err: unknown) => {
      // loadURL rejects when the page's load is cut short; did-fail-load says why.
      log.info('poe.ninja page: load ended early', err instanceof Error ? err.message : err);
    });
  });
}
