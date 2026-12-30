import { BrowserWindow, WebContentsView, session as electronSession, shell, type Session, type WebContents } from 'electron';
import { log } from './logger';
import { BuildSourceError, ninjaAnswer, type NinjaCopy } from './pob-sources';

/**
 * poe.ninja in a window of its own, for bringing a character in: the player
 * finds their character and presses the page's "Copy PoB code" button, and the
 * build it copied goes to the app.
 *
 * poe.ninja's rules for apps (poe.ninja/docs/api) let one read what's on a
 * page the player opened, and ask it for nothing. So the page is always in
 * sight, and the app only looks at the answers the page itself got, through
 * the DevTools protocol: no request, click or refresh of the app's own.
 */

const NINJA = 'https://poe.ninja';
/** The app's own poe.ninja cookies: the Players like you tab's view has them too, so a choice made on one holds on the other. */
export const NINJA_PARTITION = 'persist:poeninja-builds';
const BAR = 48;
const HOW = 'Press \u201cCopy PoB code\u201d on your character\u2019s page (under Export) and the build loads in the app.';
const FIND = 'Search your character\u2019s name on the left and click it. Then press \u201cCopy PoB code\u201d on its page.';

let session: Session | undefined;

/** The session poe.ninja's pages run in: they may put text on the clipboard when a copy button is pressed, and nothing else. */
export function ninjaSession(): Session {
  if (session) return session;
  session = electronSession.fromPartition(NINJA_PARTITION);
  session.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
  session.setPermissionCheckHandler((_wc, permission) => permission === 'clipboard-sanitized-write');
  return session;
}

const sameOrigin = (url: string, base: string) => {
  try {
    return new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
};

/** Tells what poe.ninja's answers about characters hold, as the page gets them. */
function watchAnswers(wc: WebContents, base: string, got: (answer: ReturnType<typeof ninjaAnswer>) => void): void {
  /** Answers that came, waiting for their body. */
  const waiting = new Set<string>();
  wc.debugger.attach('1.3');
  wc.debugger.on('message', (_event, method, params: Record<string, unknown>) => {
    if (method === 'Network.responseReceived') {
      const res = params.response as { url?: string; status?: number } | undefined;
      if (res?.status === 200 && res.url && sameOrigin(res.url, base) && /^\/api\/.*character/i.test(new URL(res.url).pathname)) waiting.add(String(params.requestId));
    } else if (method === 'Network.loadingFinished') {
      const id = String(params.requestId);
      if (!waiting.delete(id)) return;
      void wc.debugger
        .sendCommand('Network.getResponseBody', { requestId: id })
        .then((body: { body: string; base64Encoded: boolean }) => got(ninjaAnswer(body.base64Encoded ? Buffer.from(body.body, 'base64').toString('utf8') : body.body)))
        .catch((err: unknown) => log.warn('poe.ninja page: an answer could not be read', err));
    }
  });
  // Answered once the page's renderer is up, which is before the page asks for anything.
  wc.debugger
    .sendCommand('Network.enable', { maxResourceBufferSize: 16 * 1024 * 1024, maxTotalBufferSize: 48 * 1024 * 1024 })
    .catch((err: unknown) => log.warn('poe.ninja page: its answers cannot be read', err));
}

/** The line over the page: what to press, and what happened. */
const bar = (text: string) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(
    `<!doctype html><title>poe.ninja</title><style>
      html,body{margin:0;height:100%;background:#14110d;color:#e8dcc4;font:600 14px "Segoe UI",sans-serif;user-select:none}
      p{margin:0;height:${BAR - 1}px;display:flex;align-items:center;padding:0 16px;border-bottom:1px solid #6b5430;box-sizing:border-box}
      p::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:#d8a94b;margin-right:12px}
    </style><p id="say" role="status">${text}</p>`,
  )}`;

let open: { close(): void } | undefined;

/** Shows a poe.ninja page over the app and resolves with the build the player copies on it. `base`: poe.ninja's address (tests have a page of their own). */
export function readNinjaPage(pageUrl: string, parent?: BrowserWindow | null, base = NINJA): Promise<NinjaCopy> {
  if (!sameOrigin(pageUrl, NINJA)) return Promise.reject(new BuildSourceError("That isn't a poe.ninja page."));
  // One at a time: asked again (from the other page), the newer one counts.
  open?.close();
  const over = parent && !parent.isDestroyed() ? parent : undefined;
  const area = over?.getContentBounds();
  const win = new BrowserWindow({
    ...(over ? { parent: over } : {}),
    width: Math.min(1360, Math.max(1000, (area?.width ?? 1400) - 80)),
    height: Math.min(1000, Math.max(640, (area?.height ?? 900) - 40)),
    minWidth: 720,
    minHeight: 480,
    title: 'poe.ninja',
    backgroundColor: '#14110d',
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  win.on('page-title-updated', (e) => e.preventDefault());
  const isCharacter = (url: string) => /\/character\//.test(url);
  void win.loadURL(bar(isCharacter(pageUrl) ? HOW : FIND)).catch(() => undefined);
  const say = (text: string) => {
    if (!win.isDestroyed()) void win.webContents.executeJavaScript(`document.getElementById('say').textContent = ${JSON.stringify(text)}`).catch(() => undefined);
  };

  const view = new WebContentsView({ webPreferences: { session: ninjaSession(), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false } });
  win.contentView.addChildView(view);
  const lay = () => {
    const { width, height } = win.getContentBounds();
    view.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) });
  };
  lay();
  win.on('resize', lay);
  const wc = view.webContents;
  wc.setAudioMuted(true);
  const elsewhere = (url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    else if (/^pob2?:/.test(url)) say('That button is for Path of Building itself. Press \u201cCopy PoB code\u201d next to it and the build loads here.');
  };
  wc.setWindowOpenHandler(({ url }) => {
    elsewhere(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (sameOrigin(url, base)) return;
    e.preventDefault();
    elsewhere(url);
  });
  const moved = () => say(isCharacter(wc.getURL()) ? HOW : FIND);
  wc.on('did-navigate', moved);
  wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
    if (isMainFrame) moved();
  });
  wc.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
    // -3 is a load that another one took the place of, not a failure.
    if (isMainFrame && code !== -3) say(`poe.ninja didn\u2019t open (${description || code}). Check your connection, then close this and try again.`);
  });

  return new Promise<NinjaCopy>((resolve, reject) => {
    let model: Record<string, unknown> | undefined;
    const mine = {
      close: () => {
        if (!win.isDestroyed()) win.close();
      },
    };
    open = mine;
    win.on('closed', () => {
      if (open === mine) open = undefined;
      // A view outlives the window it was in.
      if (!wc.isDestroyed()) wc.close();
      reject(new BuildSourceError('poe.ninja was closed before \u201cCopy PoB code\u201d was pressed, so your build is as it was.'));
    });
    try {
      watchAnswers(wc, base, (answer) => {
        if (answer.model) model = answer.model;
        if (!answer.code || win.isDestroyed()) return;
        const at = new URL(wc.getURL());
        resolve({ code: answer.code, page: `${NINJA}${at.pathname}`, ...(model ? { model } : {}) });
        // Closed on the next turn: destroying a page inside one of its own events can crash Electron.
        setImmediate(mine.close);
      });
    } catch (err) {
      reject(new BuildSourceError(`poe.ninja couldn't be opened here (${err instanceof Error ? err.message : String(err)}).`));
      setImmediate(mine.close);
      return;
    }
    const at = new URL(pageUrl);
    wc.loadURL(new URL(`${at.pathname}${at.search}`, base).href).catch((err: unknown) => {
      // Cut short by another load, or did-fail-load says why.
      log.info('poe.ninja page: load ended early', err instanceof Error ? err.message : err);
    });
  });
}
