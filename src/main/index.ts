/**
 * Main process entry point (bundled to dist/main/index.js, package.json "main").
 *
 * start() builds every window and service; applyConfig() registers the
 * global hotkeys from config.json and rebuilds the tray menu, and runs again
 * on the tray's Reload settings. A new hotkey, tray entry or window is wired
 * in here. With POE2PC_E2E=1 the end of start() exposes test hooks on
 * globalThis.__poe2pc for the Playwright tests in e2e/.
 *
 * How the codebase fits together, and how to build and test it: AGENTS.md.
 */
import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { join } from 'node:path';
import { PoeNinjaMarket } from '../core/pricing/currency-market';
import { ExchangeHistory } from '../core/pricing/exchange-history';
import { PriceChecker } from '../core/pricing/price-checker';
import { UniqueArt } from '../core/pricing/unique-art';
import type { ExchangeDraft, HistoryRange, QueryDraft } from '../core/pricing/types';
import { RateLimiter } from '../core/trade/rate-limiter';
import { TradeApi } from '../core/trade/trade-api';
import { IPC } from '../shared/ipc';
import { acceleratorModifiers, isFindKey } from '../core/copy-keys';
import { CampaignGuideOverlay, label } from './campaign-guide';
import { ConfigStore } from './config-store';
import { FilterDesigner } from './filter-designer';
import { designerMarket } from './designer-market';
import { overlaysAllowed, type ForegroundWindow } from '../core/game-focus';
import { ForegroundWatcher } from './foreground-watcher';
import { GameKeyBindings } from './game-keys';
import { reloadFilterInGame } from './game-chat';
import type { ReloadInGameResult } from '../shared/filter-designer-ipc';
import { overlayGate } from './overlay-gate';
import { HotkeyManager } from './hotkeys';
import { log } from './logger';
import { MoneyGuides } from './money-guides';
import { OverlayWindow } from './overlay-window';
import { PriceCheckService } from './price-check-service';
import { isSignedIn, openSignIn, poeFetch, signOut } from './poe-account';
import { loggedFetch } from './check-log';
import type { OcrLine } from '../core/mods/reveal';
import { RevealOverlay } from './reveal-overlay';
import { SalesTracker } from './sales-tracker';
import { TierChecker } from './tier-checker';
import { uniqueArtFile } from './unique-art-store';
import { Updater } from './updater';

const isDev = process.argv.includes('--dev');

/**
 * End-to-end test mode (see e2e/). Lets Playwright point the app at a mock
 * trade server, use a throwaway settings folder, and trigger a check with
 * item text directly instead of the hotkey + clipboard.
 */
const e2e = process.env.POE2PC_E2E === '1';
// Also outside e2e: update tests use it to run an installed copy beside the dev copy.
if (process.env.POE2PC_USER_DATA) app.setPath('userData', process.env.POE2PC_USER_DATA);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(start).catch((err) => {
    log.error('Startup failed', err);
    app.quit();
  });
}

// A tray app: closing the overlay must not quit it.
app.on('window-all-closed', () => undefined);

let tray: Tray | null = null;

/**
 * One rate limiter for every trade client: the overlay's checker is rebuilt
 * on settings reloads and sign-in, and the reward overlay and designer have
 * their own clients, but they all spend the same per-IP budget. Separate
 * limiters each thought they had all of it.
 */
const tradeLimiter = new RateLimiter();

function createApi(store: ConfigStore): TradeApi {
  const config = store.get();
  const contact = config.trade.contact ? ` (contact: ${config.trade.contact})` : '';
  return new TradeApi({
    userAgent: `poe2-price-checker/${app.getVersion()}${contact}`,
    poesessid: config.trade.poesessid || undefined,
    baseUrl: e2e ? process.env.POE2PC_TRADE_BASE_URL : undefined,
    fetchImpl: loggedFetch(poeFetch),
    limiter: tradeLimiter,
  });
}

/** Hourly digests are big and never change, so they're kept across settings changes. */
let exchangeHistory: ExchangeHistory | undefined;
/** Unique art for the unidentified unique picker, kept on disk and across settings changes. */
let uniqueArt: UniqueArt | undefined;

function createChecker(store: ConfigStore): PriceChecker {
  const api = createApi(store);
  // In-game Currency Exchange prices (poe.ninja) and hourly history (GGG).
  // e2e runs get both from the mock trade server.
  const mock = (name: string) => (e2e ? process.env[name] ?? process.env.POE2PC_TRADE_BASE_URL : undefined);
  const market = new PoeNinjaMarket({
    userAgent: api.userAgent,
    baseUrl: mock('POE2PC_NINJA_BASE_URL'),
    hourly: (exchangeHistory ??= new ExchangeHistory({ userAgent: api.userAgent, baseUrl: mock('POE2PC_HISTORY_BASE_URL') })),
  });
  return new PriceChecker(api, () => store.get(), undefined, market, (uniqueArt ??= new UniqueArt({ store: uniqueArtFile() })));
}

async function start(): Promise<void> {
  const store = new ConfigStore();
  store.load();

  const hotkeys = new HotkeyManager();
  // Escape is only grabbed while a popup (price overlay or tier panel) is open, so the game keeps it otherwise.
  let tiers: TierChecker | null = null;
  let reveal: RevealOverlay | null = null;
  const syncCloseKey = () => {
    if (overlay.visible || tiers?.visible || reveal?.visible) {
      hotkeys.set('close', store.get().hotkeys.closeOverlay, () => {
        overlay.hide();
        tiers?.hide();
        reveal?.hide();
      });
    } else hotkeys.clear('close');
  };
  const overlay = new OverlayWindow(store.get().overlay, syncCloseKey, !e2e);
  tiers = new TierChecker(() => label(store.get().hotkeys.tierCheck), syncCloseKey);
  // Reward lists are priced with their own checker so the price overlay's state is left alone.
  let rewardChecker: PriceChecker | null = null;
  reveal = new RevealOverlay(
    () => label(store.get().hotkeys.screenCheck || store.get().hotkeys.revealCheck),
    () => tiers!.lastItem,
    syncCloseKey,
    () => (rewardChecker ??= createChecker(store)).context(),
  );
  // Copies with Ctrl+Alt+C only while Alt doesn't pin tooltips in the game.
  const gameKeys = new GameKeyBindings();
  const service = new PriceCheckService(overlay, createChecker(store), () => !gameKeys.altPinsPopups());
  // "Reload in game" types /reloaditemfilter in the game's chat. e2e runs never
  // type into a real window: they only note which filter asked.
  const filterReloads: string[] = [];
  const reloadInGame = e2e
    ? async (file: string): Promise<ReloadInGameResult> => (filterReloads.push(file), { outcome: 'sent' })
    : (file: string) => reloadFilterInGame(file, gameKeys);
  // The Currency tab prices items through the overlay's checker (same league and poe.ninja cache).
  const designer = new FilterDesigner(() => createApi(store).static(), designerMarket(() => service.context()), reloadInGame);
  const guide = new CampaignGuideOverlay(store);
  const moneyGuides = new MoneyGuides(() => service.context(), () => void designer.open());
  // Prices the player's own listings through the overlay's checker, so both share one rate limiter.
  const sales = new SalesTracker(store, () => service.currentChecker(), !e2e);

  // Overlays stay on top only while PoE2 or this app is in front; with another
  // app focused they hide and come back with the game (overlay-gate.ts). Off in
  // e2e runs, where whatever window happens to be in front is not the game.
  overlayGate.onChange(syncCloseKey);

  // The loot filter designer's hotkey. Plain Ctrl+F is the find key almost
  // everywhere, so as the designer's key it is only grabbed while the game or
  // this app is in front (Find keeps working in a browser), and an app window
  // with focus (sales, money guides) gets it back for its own search box.
  // Inside the designer it hides the designer, like any other designer key.
  let gameOrAppInFront = true;
  const onDesignerKey = () => {
    const focused = BrowserWindow.getFocusedWindow();
    if (focused && !focused.isDestroyed() && !designer.owns(focused) && isFindKey(store.get().hotkeys.filterDesigner)) {
      // Lower-case: an upper-case key code would add Shift.
      focused.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'f', modifiers: ['control'] });
      focused.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'f', modifiers: ['control'] });
      return;
    }
    designer.toggle();
  };
  /** Registers the designer's key, or lets go of Ctrl+F while another app is in front. Returns false if it's taken. */
  const syncDesignerKey = (): boolean => {
    const key = store.get().hotkeys.filterDesigner;
    if (isFindKey(key) && !gameOrAppInFront) {
      hotkeys.clear('filterDesigner');
      return true;
    }
    return hotkeys.set('filterDesigner', key, onDesignerKey);
  };

  const onForeground = (fg: ForegroundWindow) => {
    const allowed = overlaysAllowed(fg, process.pid);
    if (allowed === undefined) return;
    overlayGate.update(allowed);
    if (allowed !== gameOrAppInFront) {
      gameOrAppInFront = allowed;
      syncDesignerKey();
    }
  };
  let foregroundOk = !e2e;
  const syncGate = () => {
    const config = store.get();
    const gate = foregroundOk && config.overlay.hideWhenUnfocused;
    overlayGate.setEnabled(gate);
    // Ctrl+F as the designer's key needs the foreground too, gate or not.
    if (gate || (foregroundOk && isFindKey(config.hotkeys.filterDesigner))) {
      foreground.start();
    } else {
      foreground.stop();
      if (!gameOrAppInFront) {
        gameOrAppInFront = true;
        syncDesignerKey();
      }
    }
  };
  const foreground = new ForegroundWatcher(onForeground, () => {
    foregroundOk = false;
    syncGate();
  });
  app.on('browser-window-focus', () => overlayGate.update(true));

  let designerMenuItem = 'Loot filter designer';
  let moneyMenuItem = 'Money making guides';
  let tierKeyOk = true;
  let revealKeyOk = true;
  let guideKeysOk = true;
  let rebuildTrayMenu = () => {};
  let signedIn = false;
  void isSignedIn().then((value) => {
    signedIn = value;
    rebuildTrayMenu();
  });

  const config = () => store.get();
  const applyConfig = () => {
    const config = store.get();
    overlay.setSize(config.overlay);
    syncGate();
    service.setChecker(createChecker(store));
    // The copy leaves the hotkey's own modifiers (Ctrl for Ctrl+E) held, so
    // a Ctrl+click right after the check still has Ctrl in the game.
    const ok = hotkeys.set('priceCheck', config.hotkeys.priceCheck, () => {
      tiers!.hide();
      service.checkItemUnderCursor(acceleratorModifiers(config.hotkeys.priceCheck)).catch((err) => log.error(err));
    });
    const designerOk = syncDesignerKey();
    // Ctrl+O also opens the price overlay's trade search. A global hotkey
    // swallows the key before the overlay sees it, so the overlay gets first go.
    const sharesOverlayKey = /^(CommandOrControl|CmdOrCtrl|Control|Ctrl)\+O$/i.test(config.hotkeys.moneyGuides);
    const moneyOk = hotkeys.set('moneyGuides', config.hotkeys.moneyGuides, () => {
      if (!sharesOverlayKey) return moneyGuides.toggle();
      void overlay.openTrade().then((opened) => {
        if (!opened) moneyGuides.toggle();
      });
    });
    tierKeyOk = hotkeys.set('tierCheck', config.hotkeys.tierCheck, () => {
      overlay.hide();
      tiers!.checkItemUnderCursor(acceleratorModifiers(config.hotkeys.tierCheck)).catch((err) => log.error(err));
    });
    rewardChecker = null; // settings may have changed (league, POESESSID)
    revealKeyOk = [
      hotkeys.set('revealCheck', config.hotkeys.revealCheck, () => {
        reveal!.toggle().catch((err) => log.error(err));
      }),
      hotkeys.set('screenCheck', config.hotkeys.screenCheck, () => {
        reveal!.toggle().catch((err) => log.error(err));
      }),
    ].every(Boolean);
    guideKeysOk = [
      hotkeys.set('guideToggle', config.hotkeys.guideToggle, () => {
        guide.toggle();
        rebuildTrayMenu();
      }),
      hotkeys.set('guideNext', config.hotkeys.guideNext, () => guide.step(1)),
      hotkeys.set('guidePrev', config.hotkeys.guidePrev, () => guide.step(-1)),
    ].every(Boolean);
    guide.applyConfig();
    designerMenuItem = `Loot filter designer${designerOk && config.hotkeys.filterDesigner ? ` (${config.hotkeys.filterDesigner.replace('CommandOrControl', 'Ctrl')})` : ''}`;
    moneyMenuItem = `Money making guides${moneyOk && config.hotkeys.moneyGuides ? ` (${label(config.hotkeys.moneyGuides)})` : ''}`;
    rebuildTrayMenu();
    tray?.setToolTip(
      ok
        ? `PoE2 Price Checker: ${config.hotkeys.priceCheck} to check an item`
        : `PoE2 Price Checker: hotkey ${config.hotkeys.priceCheck} is unavailable`,
    );
  };

  ipcMain.on(IPC.rerun, (_e, draft: QueryDraft) => {
    service.rerun(draft).catch((err) => log.error(err));
  });
  ipcMain.on(IPC.retry, () => {
    service.retry().catch((err) => log.error(err));
  });
  ipcMain.on(IPC.weigh, (_e, draft: QueryDraft) => {
    service.weigh(draft).catch((err) => log.error(err));
  });
  ipcMain.handle(IPC.history, (_e, draft: ExchangeDraft, range: HistoryRange, currency: string) =>
    service.history(draft, range, currency),
  );
  ipcMain.on(IPC.openExternal, (_e, url: string) => {
    if (/^https:\/\/(www\.)?pathofexile\.com\//.test(url)) shell.openExternal(url);
  });
  ipcMain.on(IPC.close, () => overlay.hide());
  ipcMain.on(IPC.setExactMins, (_e, exact: unknown) => {
    store.get().pricing.exactMins = exact === true;
    store.save();
  });

  const updater = new Updater();
  const updateMenuItem = () => {
    const item = updater.menuItem();
    return {
      label: item.label,
      enabled: item.action !== 'none',
      click: () => (item.action === 'install' ? updater.install() : updater.check(true)),
    };
  };

  tray = new Tray(nativeImage.createFromPath(join(__dirname, '../../assets/icon.png')));
  rebuildTrayMenu = () => tray?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'PoE2 Price Checker', enabled: false },
      { type: 'separator' },
      { label: designerMenuItem, click: () => designer.open() },
      { label: moneyMenuItem, click: () => moneyGuides.open() },
      { label: 'My sales', click: () => sales.open() },
      {
        label: config().hotkeys.tierCheck
          ? tierKeyOk
            ? `Mod tiers: hover an item, press ${label(config().hotkeys.tierCheck)}`
            : `Mod tiers: hotkey ${label(config().hotkeys.tierCheck)} is taken by another app`
          : 'Mod tiers: set hotkeys.tierCheck in settings',
        enabled: false,
      },
      {
        label: config().hotkeys.revealCheck
          ? revealKeyOk
            ? `Screen check (reveal tiers, Aldur prices): ${[config().hotkeys.screenCheck, config().hotkeys.revealCheck].filter(Boolean).map(label).join(' or ')}`
            : `Screen check: hotkey ${[config().hotkeys.screenCheck, config().hotkeys.revealCheck].filter(Boolean).map(label).join(' / ')} is taken by another app`
          : 'Reveal tiers: set hotkeys.revealCheck in settings',
        enabled: false,
      },
      {
        label: 'Campaign guide',
        submenu: [
          {
            label: `Show guide${config().hotkeys.guideToggle ? ` (${label(config().hotkeys.guideToggle)})` : ''}`,
            type: 'checkbox',
            checked: guide.visible,
            click: () => {
              guide.toggle();
              rebuildTrayMenu();
            },
          },
          {
            label: 'Move guide (unlock)',
            type: 'checkbox',
            checked: !guide.isLocked,
            click: () => {
              guide.setLocked(!guide.isLocked);
              rebuildTrayMenu();
            },
          },
          {
            label: 'Jump to act',
            submenu: guide.acts.map((name, i) => ({
              label: name,
              type: 'radio' as const,
              checked: guide.currentAct === i,
              click: () => guide.goToAct(i),
            })),
          },
          { label: 'Put guide back beside the minimap', click: () => guide.resetPosition() },
          { label: 'Restart from Act 1', click: () => guide.resetProgress() },
          { type: 'separator' },
          {
            label: guide.followedLog ? `Following ${guide.followedLog}` : 'Client.txt not found',
            enabled: false,
          },
          { label: 'Choose Client.txt...', click: () => void guide.chooseLogFile().then(rebuildTrayMenu) },
          { label: 'Edit guide steps (JSON)', click: () => void guide.editGuide() },
          {
            label: 'Reload guide steps',
            click: () => {
              guide.reloadGuide();
              rebuildTrayMenu();
            },
          },
          ...(guideKeysOk ? [] : [{ label: 'Some guide hotkeys are taken by another app', enabled: false }]),
        ],
      },
      { type: 'separator' },
      {
        label: signedIn ? 'Signed in to pathofexile.com (click to sign out)' : 'Sign in to pathofexile.com...',
        click: () => {
          const done = (value: unknown) => {
            signedIn = value === true;
            service.setChecker(createChecker(store));
            rebuildTrayMenu();
          };
          if (signedIn) void signOut().then(() => done(false));
          else void openSignIn().then(done);
        },
      },
      updateMenuItem(),
      { label: 'Open settings file', click: () => shell.openPath(store.path) },
      {
        label: 'Reload settings',
        click: () => {
          store.load();
          applyConfig();
          void guide.startLog().then(rebuildTrayMenu);
        },
      },
      { label: 'Open overlay dev tools', click: () => overlay.openDevTools() },
      { label: 'Open guide dev tools', click: () => guide.openDevTools() },
      { label: 'Open mod tiers dev tools', click: () => tiers!.openDevTools() },
      { label: 'Open reveal tiers dev tools', click: () => reveal!.openDevTools() },
      { label: 'Open money guides dev tools', click: () => moneyGuides.openDevTools() },
      { label: 'Open sales dev tools', click: () => sales.openDevTools() },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );

  applyConfig();
  await guide.startLog();
  guide.onVisibilityChange = () => rebuildTrayMenu();
  // The guide shows itself in the zones it covers. In e2e runs only the guide
  // spec (which sets POE2PC_CLIENT_LOG) wants it on screen.
  if (!e2e || process.env.POE2PC_CLIENT_LOG) guide.startAutoShow();
  updater.onChange = () => rebuildTrayMenu();
  updater.start();
  rebuildTrayMenu();
  log.info(`Ready. Press ${store.get().hotkeys.priceCheck} over an item. Settings: ${store.path}`);

  if (isDev) overlay.openDevTools();
  if (process.argv.includes('--filter-designer')) designer.open();
  if (process.argv.includes('--money-guides')) moneyGuides.open();
  if (process.argv.includes('--sales')) sales.open();

  if (e2e) {
    (globalThis as Record<string, unknown>).__poe2pc = {
      checkText: (text: string) => service.checkText(text),
      openFilterDesigner: () => void designer.open(),
      /** Runs the designer's hotkey as if it was pressed (a global key can't be pressed from a test). */
      pressDesignerKey: () => onDesignerKey(),
      /** Filters the designer's "Reload in game" asked for, in order. */
      filterReloads: () => [...filterReloads],
      openMoneyGuides: () => moneyGuides.open(),
      openSales: () => sales.open(),
      checkTiers: (text: string) => tiers!.checkText(text),
      tierState: () => tiers!.state,
      revealLines: (lines: OcrLine[]) => reveal!.showLines(lines),
      rewardLines: (lines: OcrLine[]) => reveal!.showRewards(lines),
      revealBusy: (cursor?: { x: number; y: number }) => reveal!.showBusy(undefined, cursor),
      revealState: () => reveal!.state,
      guide,
      /** Pretends this window is in front, to test the overlays stepping aside. */
      setForeground: (fg: ForegroundWindow) => {
        overlayGate.setEnabled(true);
        onForeground(fg);
      },
    };
  }

  app.on('will-quit', () => {
    hotkeys.clearAll();
    foreground.stop();
    overlay.destroy();
    guide.destroy();
    tiers!.destroy();
    reveal!.destroy();
    sales.destroy();
  });
}
