import { BrowserWindow, session, type Session } from 'electron';
import { log } from './logger';

/**
 * Optional pathofexile.com sign-in.
 *
 * The official login page opens in an app window that uses its own
 * persistent browser session. The user types their details into GGG's page
 * themselves; this code never sees them. Afterwards, trade requests go
 * through that same session (see `poeFetch`), so the site's own cookies are
 * sent with them. No token is copied out or written to the settings file.
 */
export const POE_PARTITION = 'persist:pathofexile';
const SITE = 'https://www.pathofexile.com';
const LOGIN_URL = `${SITE}/login`;

function poeSession(): Session {
  return session.fromPartition(POE_PARTITION);
}

/** A fetch that carries the signed-in session's cookies. */
export function poeFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return poeSession().fetch(url, init);
}

export async function isSignedIn() {
  const cookies = await poeSession().cookies.get({ url: SITE, name: 'POESESSID' });
  return cookies.some((c) => !!c.value);
}

let signInWindow: BrowserWindow | null = null;

/**
 * Opens the login page. Resolves with whether the user ended up signed in,
 * once they finish (the window closes itself) or close the window.
 */
export function openSignIn() {
  if (signInWindow && !signInWindow.isDestroyed()) {
    signInWindow.focus();
    const existing = signInWindow;
    return new Promise((resolve) => existing.once('closed', () => void isSignedIn().then(resolve)));
  }

  const win = new BrowserWindow({
    width: 960,
    height: 820,
    title: 'Sign in to pathofexile.com',
    autoHideMenuBar: true,
    webPreferences: {
      partition: POE_PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  signInWindow = win;
  // Keep everything in this window: pop-ups (e.g. platform sign-in) open here.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void win.loadURL(url);
    return { action: 'deny' };
  });

  // Close once the site has issued a session and left the login page.
  const check = async (url: string) => {
    if (win.isDestroyed() || url.startsWith(LOGIN_URL)) return;
    if (url.startsWith(SITE) && (await isSignedIn())) {
      log.info('Signed in to pathofexile.com');
      win.close();
    }
  };
  win.webContents.on('did-navigate', (_e, url) => void check(url));
  win.webContents.on('did-navigate-in-page', (_e, url) => void check(url));

  void win.loadURL(LOGIN_URL);
  return new Promise((resolve) => {
    win.once('closed', () => {
      signInWindow = null;
      void isSignedIn().then(resolve);
    });
  });
}

/** Forgets the pathofexile.com session (cookies and site storage). */
export async function signOut() {
  await poeSession().clearStorageData();
}
