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
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, shell, Tray, type MenuItemConstructorOptions } from 'electron';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { PoeNinjaMarket } from '../core/pricing/currency-market';
import { ExchangeHistory } from '../core/pricing/exchange-history';
import { PriceChecker } from '../core/pricing/price-checker';
import { LastPrices } from '../core/pricing/last-prices';
import { UniqueArt } from '../core/pricing/unique-art';
import type { ExchangeDraft, HistoryRange, QueryDraft } from '../core/pricing/types';
import type { UpdateState } from '../core/update-status';
import { RateLimiter } from '../core/trade/rate-limiter';
import { TradeApi } from '../core/trade/trade-api';
import { IPC } from '../shared/ipc';
import { acceleratorModifiers, isFindKey, isNewTabKey } from '../core/copy-keys';
import { CampaignGuideOverlay, label } from './campaign-guide';
import { ConfigStore } from './config-store';
import { DEFAULT_CONFIG } from '../core/config';
import { FilterDesigner, gameFilterFolder } from './filter-designer';
import { designerMarket, designerUniquePrices } from './designer-market';
import { isGameWindow, overlaysAllowed, type ForegroundWindow } from '../core/game-focus';
import { ForegroundWatcher } from './foreground-watcher';
import { GameKeyBindings } from './game-keys';
import { reloadFilterInGame } from './game-chat';
import { otherGameFilter } from '../core/game-chat';
import type { ReloadInGameResult } from '../shared/filter-designer-ipc';
import { overlayGate } from './overlay-gate';
import { HotkeyManager } from './hotkeys';
import { log, startFileLog } from './logger';
import { MoneyGuides } from './money-guides';
import { DashboardWindow, type Launchers, type SettingsHooks } from './dashboard';
import { gameProcessRunning, SessionTracker } from './session-tracker';
import { DropReader } from './drop-reader';
import { LootFilterTier } from './filter-tier';
import { registerMapMediaScheme, serveMapMedia } from './map-media';
import { MapTracker } from './map-tracker';
import { featureTiles } from '../core/dashboard';
import { checkKeybind, KEYBINDS, keybindRows, type HotkeyId } from '../core/keybinds';
import { BaseValuesWindow } from './base-values';
import { CurrencyExchangeWindow } from './currency-exchange';
import { checkShippedPob, createPobEngine } from './pob-engine/setup';
import { TradeMarketWindow } from './trade-market';
import { ListingsPanel } from './listings-panel';
import { OverlayWindow } from './overlay-window';
import { PriceCheckService } from './price-check-service';
import { isSignedIn, openSignIn, poeFetch, signOut } from './poe-account';
import { loggedFetch } from './check-log';
import type { OcrLine } from '../core/mods/reveal';
import { BiomePanel } from './biome-panel';
import { seeTemple, TemplePanel } from './temple-panel';
import { CraftOverlay } from './craft-overlay';
import { RevealOverlay } from './reveal-overlay';
import { SalesTracker } from './sales-tracker';
import { TierChecker } from './tier-checker';
import { uniqueArtFile } from './unique-art-store';
import { lastPricesFile } from './last-prices-file';
import { Updater } from './updater';
import { AppearanceWindow, OverlayAppearance } from './appearance';
import { OverlayThemes } from './overlay-themes';
import { useGameFont } from './game-font';
import { hotkeyMenuLines, withKey, type HotkeyProblems } from '../core/hotkey-menu';

const isDev = process.argv.includes('--dev');

/**
 * End-to-end test mode (see e2e/). Lets Playwright point the app at a mock
 * trade server, use a throwaway settings folder, and trigger a check with
 * item text directly instead of the hotkey + clipboard.
 */
const e2e = process.env.POE2PC_E2E === '1';
// Also outside e2e: update tests use it to run an installed copy beside the dev copy.
if (process.env.POE2PC_USER_DATA) app.setPath('userData', process.env.POE2PC_USER_DATA);

// The Map history's player loads videos from its own scheme, which must be known before ready.
registerMapMediaScheme();

// --check-pob=<file>: tries out the copy of Path of Building this build ships, writes how it went and quits (scripts/check-pob.mjs).
const checkPobTo = process.argv.find((a) => a.startsWith('--check-pob='))?.slice('--check-pob='.length);

if (checkPobTo) {
  // Its own settings folder: it can run beside the app, and leaves the player's alone.
  app.setPath('userData', mkdtempSync(join(tmpdir(), 'poe2pc-check-pob-')));
  void app.whenReady().then(async () => {
    const result = await checkShippedPob().catch((err: unknown) => ({ ok: false, error: String(err) }));
    writeFileSync(checkPobTo, JSON.stringify(result, null, 2));
    app.exit(result.ok ? 0 : 1);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // The log goes to logs/app.log in the settings folder as well as the terminal.
  startFileLog(join(app.getPath('userData'), 'logs'));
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
  // Before any window is made: it styles each overlay page as it loads.
  const overlayThemes: OverlayThemes = new OverlayThemes(join(app.getPath('userData'), 'styles', 'overlay'), () => {
    overlayAppearance.apply();
    appearanceWindow.themesChanged();
  });
  const overlayAppearance = new OverlayAppearance(
    () => store.get().appearance,
    () => overlayThemes.themes,
  );
  useGameFont(join(app.getPath('userData'), 'fonts'));

  const hotkeys = new HotkeyManager();
  // Escape is only grabbed while a popup (price overlay or tier panel) is open, so the game keeps it otherwise.
  let tiers: TierChecker | null = null;
  let reveal: RevealOverlay | null = null;
  let biomes: BiomePanel | null = null;
  let temple: TemplePanel | null = null;
  let craft: CraftOverlay | null = null;
  /** The window in front, while the foreground watcher runs; undefined when it doesn't. */
  let lastForeground: ForegroundWindow | undefined;
  const syncCloseKey = () => {
    if (overlay.visible || tiers?.visible || reveal?.visible || biomes?.visible || temple?.visible || craft?.visible) {
      hotkeys.set('close', store.get().hotkeys.closeOverlay, () => {
        overlay.hide();
        tiers?.hide();
        reveal?.hide();
        biomes?.hide();
        temple?.hide();
        craft?.hide();
      });
    } else hotkeys.clear('close');
  };
  const overlay = new OverlayWindow(store.get().overlay, syncCloseKey, !e2e);
  tiers = new TierChecker(() => label(store.get().hotkeys.tierCheck), syncCloseKey);
  // Reward lists are priced with their own checker so the price overlay's state is left alone.
  let rewardChecker: PriceChecker | null = null;
  const screenCheckKey = () => label(store.get().hotkeys.screenCheck || store.get().hotkeys.revealCheck);
  biomes = new BiomePanel(store, screenCheckKey, syncCloseKey);
  temple = new TemplePanel(screenCheckKey, syncCloseKey);
  reveal = new RevealOverlay(
    screenCheckKey,
    () => tiers!.lastItem,
    syncCloseKey,
    () => (rewardChecker ??= createChecker(store)).context(),
    () => (lastForeground ? isGameWindow(lastForeground) : undefined),
    biomes,
    temple,
  );
  // Copies with Ctrl+Alt+C only while Alt doesn't pin tooltips in the game.
  const gameKeys = new GameKeyBindings();
  const service = new PriceCheckService(overlay, createChecker(store), () => !gameKeys.altPinsPopups(), new LastPrices(lastPricesFile()));
  // Currency prices and art come through the overlay's checker (same league and caches).
  craft = new CraftOverlay(
    () => store.get().overlay,
    {
      get: () => store.get().crafting.scale,
      set: (scale) => {
        store.get().crafting.scale = scale;
        store.save();
      },
    },
    () => label(store.get().hotkeys.craftSim),
    () => service.context(),
    syncCloseKey,
  );
  // The market listings beside the price check (its Listings button).
  const listings = new ListingsPanel(overlay, () => service.currentChecker(), (url) => openTradePage(url));
  // "Reload in game" types /reloaditemfilter in the game's chat. e2e runs never
  // type into a real window: they only note which filter asked.
  const filterReloads: string[] = [];
  const reloadInGame = e2e
    ? async (file: string): Promise<ReloadInGameResult> => (filterReloads.push(file), { outcome: 'sent' })
    : (file: string) => reloadFilterInGame(file, gameKeys);
  // The Currency tab prices items through the overlay's checker (same league and poe.ninja cache).
  const designer = new FilterDesigner(
    () => createApi(store).static(),
    designerMarket(() => service.context()),
    reloadInGame,
    () => createApi(store).items(),
    designerUniquePrices(() => service.context()),
  );
  // Automatic price updates of loot filters. The game reads a filter only when
  // told to, so while it runs a quiet notification offers the reload; typing it
  // unasked would take the keyboard in the middle of a fight. e2e runs note it instead.
  const priceNotes: string[] = [];
  /** Kept here, or its click would be lost once it is garbage collected. */
  let priceNote: Notification | undefined;
  designer.priceUpdates.notify = (path, what) => {
    const file = basename(path);
    if (e2e) return void priceNotes.push(`${file}: ${what}`);
    if (!Notification.isSupported() || otherGameFilter(gameKeys.itemFilter(), file)) return;
    void gameProcessRunning().then((running) => {
      if (!running) return;
      priceNote?.close();
      priceNote = new Notification({ title: 'Loot filter prices updated', body: `${what}. Click to reload it in game.`, silent: true });
      priceNote.on('click', () => void reloadInGame(file));
      priceNote.show();
    });
  };
  if (!e2e) designer.priceUpdates.start();
  const guide = new CampaignGuideOverlay(store);
  // The guides hand trade searches to the Trade market page and charts to the
  // Currency exchange page; both are made below, before anything can call these.
  const moneyGuides = new MoneyGuides(() => service.context(), () => void designer.open(), {
    openMarket: (url) => void tradeMarket.open(url),
    openExchange: (name) => void currencyExchange.open(name),
  });
  // Looks up any Currency Exchange item through the overlay's checker (same league and poe.ninja cache).
  // e2e runs note the trade pages it would open instead of opening a browser.
  const tradeLinks: string[] = [];
  const currencyExchange = new CurrencyExchangeWindow(
    () => service.context(),
    e2e ? async (url: string) => void tradeLinks.push(url) : undefined,
  );
  // The trade site inside the app (work in progress, 2026-12-21), with search
  // history, saved searches and Path of Building compare. It shares the
  // overlay's league, trade client and rate limiter. e2e runs note the pages
  // it would open in the browser and read PoB builds from a test folder.
  // Path of Building's own calculations for the Trade market's Compare and the
  // Path of Building page, from the copy of PoB the app ships, run without its
  // window in a utility process. e2e runs use it only when given a stock
  // LuaJIT (POE2PC_POB_LUA) and a PoB to run (e2e/trade-market.spec.ts, e2e/pob-copies.spec.ts).
  const pob = !e2e || process.env.POE2PC_POB_LUA ? createPobEngine() : undefined;
  const tradeMarket = new TradeMarketWindow({
    context: () => service.context(),
    checker: () => service.currentChecker(),
    observe: (bucket, status, headers) => tradeLimiter.observe(bucket, status, headers),
    ...(e2e ? { openExternal: async (url: string) => void tradeLinks.push(url) } : {}),
    ...(e2e && process.env.POE2PC_NINJA_BUILDS ? { ninjaBuilds: process.env.POE2PC_NINJA_BUILDS } : {}),
    ...(e2e && process.env.POE2PC_POB_BUILDS ? { buildsFolder: async () => process.env.POE2PC_POB_BUILDS! } : {}),
    ...(pob ? { pob } : {}),
    // Searches and pins Claude (or another program) drops in the inbox folder: a quiet Windows notification when the page isn't in front.
    ...(e2e
      ? {}
      : {
          notify: (title: string, body: string, onClick: () => void) => {
            if (!Notification.isSupported()) return;
            const note = new Notification({ title, body, silent: true });
            note.on('click', onClick);
            note.show();
          },
        }),
  });
  // Prices the player's own listings through the overlay's checker, so both share one rate limiter.
  const sales = new SalesTracker(store, () => service.currentChecker(), !e2e);
  // Theme, font, text size and opacity for every overlay; open overlays follow each change.
  const appearanceWindow = new AppearanceWindow(store, overlayThemes, () => {
    overlayAppearance.apply();
    overlay.setSize(store.get().overlay);
  });
  void overlayThemes.start();
  // The dashboard: every feature in one window, and this play session's stats
  // from Client.txt (the same log the campaign guide follows). e2e runs say
  // whether the game is running through a test hook.
  let e2eGameRunning = false;
  const sessionTracker = new SessionTracker(() => store.get().guide.clientLog, e2e ? async () => e2eGameRunning : undefined);
  // The Map history (off until set up on its page): map runs from Client.txt,
  // valuable drops read off the screen while in a map, priced with the
  // Currency Exchange, and (if chosen) a recording of each map to cut clips
  // from. e2e runs feed it screen text through a test hook and never record.
  const gameInFront = () => (lastForeground ? isGameWindow(lastForeground) : undefined);
  const dropReader = new DropReader(gameInFront);
  // e2e runs name the "picked" filter (in POE2PC_FILTER_DIR) instead of reading the game's settings.
  const filterTier = new LootFilterTier(() => (e2e ? process.env.POE2PC_ITEM_FILTER : gameKeys.itemFilter()), gameFilterFolder);
  // What the filter's valuable white bases sell for, through the overlay's
  // checker (same league and rate limiter). e2e runs don't pause between them.
  const baseValues = new BaseValuesWindow(
    () => service.context(),
    () => filterTier.readBases(),
    e2e ? async (url: string) => void tradeLinks.push(url) : undefined,
    e2e ? { gapMs: 0, reserve: 0 } : {},
  );
  const mapTracker = new MapTracker({
    config: () => store.get().maps,
    save: () => store.save(),
    clientLog: () => store.get().guide.clientLog,
    catalog: async () => {
      const ctx = await service.context();
      if (!ctx.market?.catalog) throw new Error('no Currency Exchange prices');
      return ctx.market.catalog(ctx.league);
    },
    readScreen: e2e ? null : () => dropReader.read(),
    gameInFront,
    // The S tier of the filter picked in the game's options, read again when it's saved.
    filterTier: () => filterTier.read(),
    isRunning: e2e ? async () => e2eGameRunning : undefined,
    recording: !e2e,
    // Drop reads wait while another app is in front, so the foreground watcher runs while it's on.
    onToggle: () => syncGate(),
    onOpenMap: () => rebuildTrayMenu(),
  });
  serveMapMedia((kind, runId, item) => mapTracker.mediaFile(kind, runId, item));
  // What the dashboard's tiles open. A tile without a launcher here is greyed out.
  const launchers: Launchers = {
    tradeMarket: () => tradeMarket.open(),
    pathOfBuilding: () => tradeMarket.openPob(),
    currencyExchange: () => currencyExchange.open(),
    baseValues: () => baseValues.open(),
    filterDesigner: () => void designer.open(),
    moneyGuides: () => moneyGuides.open(),
    sales: () => sales.open(),
    appearance: () => appearanceWindow.open(),
  };
  const updater = new Updater();
  /** e2e runs count the restarts the update banner asks for instead of quitting. */
  let updateRestarts = 0;
  // What the Keybinds and General pages, and the update banner, read and change.
  const settings: SettingsHooks = {
    keybinds: () =>
      keybindRows(
        store.get().hotkeys,
        DEFAULT_CONFIG.hotkeys,
        Object.fromEntries(KEYBINDS.map((k) => [k.id, hotkeys.isTaken(k.id)])) as Partial<Record<HotkeyId, boolean>>,
      ),
    setHotkey: (id, accelerator) => {
      const check = checkKeybind(store.get().hotkeys, id, accelerator);
      if (!check.ok) return check;
      store.get().hotkeys[id] = accelerator;
      store.save();
      applyHotkeys();
      return check;
    },
    defaultKey: (id) => DEFAULT_CONFIG.hotkeys[id],
    // Global hotkeys take their keys before any window sees them, so they
    // are let go while the Keybinds page waits for a new key.
    suspendHotkeys: (on) => {
      if (on) hotkeys.clearAll();
      else {
        applyHotkeys();
        syncCloseKey();
      }
    },
    guideVisible: () => guide.visible,
    toggleGuide: () => {
      guide.toggle();
      rebuildTrayMenu();
    },
    signedIn: () => signedIn,
    toggleSignIn: () => toggleSignIn(),
    settingsPath: () => store.path,
    openSettingsFile: () => void shell.openPath(store.path),
    reloadSettings: () => reloadSettings(),
    updateState: () => updater.state,
    installUpdate: () => (e2e ? void updateRestarts++ : updater.install()),
  };
  const dashboard: DashboardWindow = new DashboardWindow(
    sessionTracker,
    () => featureTiles(store.get().hotkeys, { launchable: dashboard.launchable }),
    launchers,
    () => guide.chooseLogFile().then(() => rebuildTrayMenu()),
    settings,
    // Tile and waystone art from the trade site's item list (cached with the
    // price check's). e2e runs get theirs from a test hook instead.
    e2e
      ? undefined
      : async (ids) => {
          const ctx = await service.context();
          const index = await ctx.data.static();
          const art: Record<string, string> = {};
          for (const id of ids) {
            const image = index.imageFor(id);
            if (image) art[id] = /^(https?|data):/.test(image) ? image : ctx.api.baseUrl + image;
          }
          return art;
        },
    mapTracker,
  );
  // The apps open as pages inside the dashboard's window, not as windows of their own.
  for (const appPage of [tradeMarket, currencyExchange, baseValues, designer, moneyGuides, sales, appearanceWindow]) appPage.host = dashboard;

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
      // To the page on show in the dashboard's window (an app's search box), or the focused window.
      const target = dashboard.activeContents(focused);
      // Lower-case: an upper-case key code would add Shift.
      target.sendInputEvent({ type: 'keyDown', keyCode: 'f', modifiers: ['control'] });
      target.sendInputEvent({ type: 'keyUp', keyCode: 'f', modifiers: ['control'] });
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

  /** The same for the crafting simulator's key: Ctrl+T is a browser's new tab. */
  const syncCraftKey = (): boolean => {
    const key = store.get().hotkeys.craftSim;
    if (isNewTabKey(key) && !gameOrAppInFront) {
      hotkeys.clear('craftSim');
      return true;
    }
    return hotkeys.set('craftSim', key, () => {
      // It opens where the price check does.
      overlay.hide();
      tiers!.hide();
      craft!.toggle(acceleratorModifiers(key)).catch((err) => log.error(err));
    });
  };

  const onForeground = (fg: ForegroundWindow) => {
    lastForeground = fg;
    const allowed = overlaysAllowed(fg, process.pid);
    if (allowed === undefined) return;
    overlayGate.update(allowed);
    if (allowed !== gameOrAppInFront) {
      gameOrAppInFront = allowed;
      syncDesignerKey();
      syncCraftKey();
    }
  };
  let foregroundOk = !e2e;
  const syncGate = () => {
    const config = store.get();
    const gate = foregroundOk && config.overlay.hideWhenUnfocused;
    overlayGate.setEnabled(gate);
    // Ctrl+F as the designer's key and Ctrl+T as the simulator's need the
    // foreground too, gate or not, and so does the Map history (it reads the
    // screen only while the game is in front).
    const lentKey = isFindKey(config.hotkeys.filterDesigner) || isNewTabKey(config.hotkeys.craftSim);
    if (gate || (foregroundOk && (lentKey || config.maps.enabled))) {
      foreground.start();
    } else {
      foreground.stop();
      lastForeground = undefined;
      if (!gameOrAppInFront) {
        gameOrAppInFront = true;
        syncDesignerKey();
        syncCraftKey();
      }
    }
  };
  const foreground = new ForegroundWatcher(onForeground, () => {
    foregroundOk = false;
    syncGate();
  });
  app.on('browser-window-focus', () => overlayGate.update(true));

  let priceKeyOk = true;
  let designerKeyOk = true;
  let moneyKeyOk = true;
  let currencyKeyOk = true;
  let dashboardKeyOk = true;
  let tierKeyOk = true;
  let craftKeyOk = true;
  let revealKeyOk = true;
  let guideKeysOk = true;
  let rebuildTrayMenu = () => {};
  let signedIn = false;
  void isSignedIn().then((value) => {
    signedIn = value;
    rebuildTrayMenu();
    dashboard.refresh();
  });
  /** Signs in to pathofexile.com, or out when signed in (tray menu, General settings). */
  const toggleSignIn = async (): Promise<void> => {
    const value = signedIn ? (await signOut(), false) : await openSignIn();
    signedIn = value === true;
    service.setChecker(createChecker(store));
    rebuildTrayMenu();
  };

  const config = () => store.get();
  const applyConfig = () => {
    const config = store.get();
    overlay.setSize(config.overlay);
    overlayAppearance.apply();
    service.setChecker(createChecker(store));
    rewardChecker = null; // settings may have changed (league, POESESSID)
    applyHotkeys();
    mapTracker.applyConfig();
  };
  /** (Re)registers every hotkey from the settings: at start, after the settings file is read again, and from the Keybinds page. */
  const applyHotkeys = () => {
    const config = store.get();
    syncGate();
    // The copy leaves the hotkey's own modifiers (Ctrl for Ctrl+E) held, so
    // a Ctrl+click right after the check still has Ctrl in the game.
    const ok = hotkeys.set('priceCheck', config.hotkeys.priceCheck, () => {
      tiers!.hide();
      craft!.hide();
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
    currencyKeyOk = hotkeys.set('currencyExchange', config.hotkeys.currencyExchange, () => currencyExchange.toggle());
    dashboardKeyOk = hotkeys.set('dashboard', config.hotkeys.dashboard, () => dashboard.toggle());
    tierKeyOk = hotkeys.set('tierCheck', config.hotkeys.tierCheck, () => {
      overlay.hide();
      tiers!.checkItemUnderCursor(acceleratorModifiers(config.hotkeys.tierCheck)).catch((err) => log.error(err));
    });
    craftKeyOk = syncCraftKey();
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
    priceKeyOk = ok;
    designerKeyOk = designerOk;
    moneyKeyOk = moneyOk;
    rebuildTrayMenu();
    dashboard.refresh();
    tray?.setToolTip(
      ok
        ? `PoE2 Buddy: ${config.hotkeys.priceCheck} to check an item`
        : `PoE2 Buddy: hotkey ${config.hotkeys.priceCheck} is unavailable`,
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
  /** Trade site pages only, in the browser; e2e runs note them instead. */
  const openTradePage = (url: string) => {
    if (e2e) tradeLinks.push(url);
    else if (/^https:\/\/(www\.)?pathofexile\.com\//.test(url)) void shell.openExternal(url);
  };
  ipcMain.on(IPC.openExternal, (_e, url: string) => openTradePage(url));
  ipcMain.on(IPC.toggleListings, () => listings.toggle());
  ipcMain.on(IPC.close, () => overlay.hide());
  ipcMain.on(IPC.setExactMins, (_e, exact: unknown) => {
    store.get().pricing.exactMins = exact === true;
    store.save();
  });

  const updateMenuItem = () => {
    const item = updater.menuItem();
    return {
      label: item.label,
      enabled: item.action !== 'none',
      click: () => (item.action === 'install' ? updater.install() : updater.check(true)),
    };
  };

  tray = new Tray(nativeImage.createFromPath(join(__dirname, '../../assets/icon.png')));
  // A left click on the tray icon opens the dashboard; the right click keeps the menu.
  tray.on('click', () => dashboard.open());

  /** The campaign guide's submenu. */
  const guideMenu = (): MenuItemConstructorOptions[] => [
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
  ];

  /** Keys another app owns, for the Hotkeys submenu. */
  const takenKeys = (): HotkeyProblems => ({
    priceCheck: !priceKeyOk,
    filterDesigner: !designerKeyOk,
    moneyGuides: !moneyKeyOk,
    currencyExchange: !currencyKeyOk,
    dashboard: !dashboardKeyOk,
    tierCheck: !tierKeyOk,
    craftSim: !craftKeyOk,
    screenCheck: !revealKeyOk,
    guide: !guideKeysOk,
  });

  /**
   * The tray menu: the windows first, then a Hotkeys list, then settings.
   * Dev tools only appear when started with --dev (npm run dev).
   */
  const trayTemplate = (): MenuItemConstructorOptions[] => {
    const keys = config().hotkeys;
    const taken = Object.values(takenKeys()).filter(Boolean).length;
    const openMap = mapTracker.openMap;
    return [
      { label: `PoE2 Buddy v${app.getVersion()}${updater.enabled ? '' : ' (dev copy)'}`, enabled: false },
      { type: 'separator' },
      { label: withKey('Dashboard', keys.dashboard, dashboardKeyOk), click: () => dashboard.open() },
      { label: 'Trade market (WIP)', click: () => tradeMarket.open() },
      { label: 'Path of Building (WIP)', click: () => tradeMarket.openPob() },
      { label: withKey('Loot filter designer', keys.filterDesigner, designerKeyOk), click: () => void designer.open() },
      { label: withKey('Money making guides', keys.moneyGuides, moneyKeyOk), click: () => moneyGuides.open() },
      { label: withKey('Currency exchange', keys.currencyExchange, currencyKeyOk), click: () => currencyExchange.open() },
      { label: 'Valuable bases', click: () => baseValues.open() },
      { label: 'My sales', click: () => sales.open() },
      { label: 'Map history', click: () => dashboard.showView('maps') },
      // Ends the map now rather than when the next starts: its video is ready at once.
      ...(openMap ? [{ label: `End map (${openMap.name})`, click: () => mapTracker.endMap(openMap.id) }] : []),
      { label: 'Campaign guide', submenu: guideMenu() },
      {
        label: taken ? `Hotkeys (${taken} taken by another app)` : 'Hotkeys',
        submenu: hotkeyMenuLines(keys, takenKeys()).map((label) => ({ label, enabled: false })),
      },
      { type: 'separator' },
      { label: 'Overlay appearance...', click: () => appearanceWindow.open() },
      {
        label: signedIn ? 'Signed in to pathofexile.com (click to sign out)' : 'Sign in to pathofexile.com...',
        click: () => void toggleSignIn().then(() => dashboard.refresh()),
      },
      {
        label: 'Advanced settings',
        submenu: [
          { label: 'Edit settings file (config.json)', click: () => void shell.openPath(store.path) },
          { label: 'Reload settings file', click: () => void reloadSettings() },
        ],
      },
      ...(updater.enabled ? [updateMenuItem()] : []),
      ...(isDev
        ? [
            {
              label: 'Developer tools',
              submenu: [
                { label: 'Dashboard', click: () => dashboard.openDevTools() },
                { label: 'Price check', click: () => overlay.openDevTools() },
                { label: 'Mod tiers', click: () => tiers!.openDevTools() },
                { label: 'Screen check', click: () => reveal!.openDevTools() },
                { label: 'Map biomes', click: () => biomes!.openDevTools() },
                { label: 'Temple planner', click: () => temple!.openDevTools() },
                { label: 'Crafting simulator', click: () => craft!.openDevTools() },
                { label: 'Campaign guide', click: () => guide.openDevTools() },
                { label: 'Money making guides', click: () => moneyGuides.openDevTools() },
                { label: 'Currency exchange', click: () => currencyExchange.openDevTools() },
                { label: 'Valuable bases', click: () => baseValues.openDevTools() },
                { label: 'Trade market', click: () => tradeMarket.openDevTools() },
                { label: 'Trade market (trade site)', click: () => tradeMarket.openGuestDevTools() },
                { label: 'Path of Building', click: () => tradeMarket.openPobDevTools() },
                { label: 'My sales', click: () => sales.openDevTools() },
              ],
            },
          ]
        : []),
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ];
  };
  rebuildTrayMenu = () => tray?.setContextMenu(Menu.buildFromTemplate(trayTemplate()));
  /** Reads the settings file again (tray menu, General settings). */
  const reloadSettings = async (): Promise<void> => {
    store.load();
    applyConfig();
    await guide.startLog();
    rebuildTrayMenu();
  };

  applyConfig();
  await guide.startLog();
  guide.onVisibilityChange = () => {
    rebuildTrayMenu();
    dashboard.refresh();
  };
  // The guide shows itself in the zones it covers. In e2e runs only the guide
  // spec (which sets POE2PC_CLIENT_LOG) wants it on screen.
  if (!e2e || process.env.POE2PC_CLIENT_LOG) guide.startAutoShow();
  updater.onChange = () => {
    rebuildTrayMenu();
    dashboard.refresh();
  };
  updater.start();
  rebuildTrayMenu();
  log.info(`Ready. Press ${store.get().hotkeys.priceCheck} over an item. Settings: ${store.path}`);

  if (isDev) overlay.openDevTools();
  // The dashboard opens every time the app starts, and again when it's started
  // while already running (the second copy quits). e2e runs open it only when a
  // test asks, so the other tests start with no window up.
  if (!e2e || process.argv.includes('--dashboard')) dashboard.open();
  app.on('second-instance', () => dashboard.open());
  if (process.argv.includes('--filter-designer')) designer.open();
  if (process.argv.includes('--money-guides')) moneyGuides.open();
  if (process.argv.includes('--currency-exchange')) currencyExchange.open();
  if (process.argv.includes('--valuable-bases')) baseValues.open();
  if (process.argv.includes('--trade-market')) tradeMarket.open();
  if (process.argv.includes('--pob')) tradeMarket.openPob();
  if (process.argv.includes('--sales')) sales.open();

  if (e2e) {
    (globalThis as Record<string, unknown>).__poe2pc = {
      checkText: (text: string) => service.checkText(text),
      openFilterDesigner: () => void designer.open(),
      /** Runs the designer's hotkey as if it was pressed (a global key can't be pressed from a test). */
      pressDesignerKey: () => onDesignerKey(),
      /** Filters the designer's "Reload in game" asked for, in order. */
      filterReloads: () => [...filterReloads],
      /** Runs the automatic price updates that are due at this time (e2e runs have no timer). */
      lookAtPrices: (now?: number) => designer.priceUpdates.look(now),
      /** What the price updates would have told the player in a notification, in order. */
      priceNotes: () => [...priceNotes],
      openMoneyGuides: () => moneyGuides.open(),
      openDashboard: () => dashboard.open(),
      setDashboardArt: (art: Record<string, string>) => dashboard.setArt(art),
      /** Pretends the game is running (or not) for the dashboard. */
      setGameRunning: (on: boolean) => {
        e2eGameRunning = on;
        sessionTracker.refreshRunning();
        dashboard.refresh();
      },
      /** Opens the currency exchange window, with an item shown if named. */
      openCurrencyExchange: (name?: string) => void currencyExchange.open(name),
      openBaseValues: () => void baseValues.open(),
      /** Trade pages the currency exchange window (and the Trade market, and Valuable bases) opened in the browser, in order. */
      tradeLinks: () => [...tradeLinks],
      /** Opens the Trade market, on a trade page if given. */
      openTradeMarket: (url?: string) => void tradeMarket.open(url),
      /** Opens the Path of Building page, on a tab if given. */
      openPob: (tab?: 'items' | 'skills' | 'compare' | 'import') => void tradeMarket.openPob(tab),
      /** The Trade market's history, saved searches and the trade view's address. */
      tradeMarket: () => tradeMarket.snapshot,
      openSales: () => sales.open(),
      openAppearance: () => appearanceWindow.open(),
      /** The style sheet every overlay has now (theme, font, text size, opacity). */
      appearanceSheet: () => overlayAppearance.sheet,
      /** The tray menu as labels, submenus nested. */
      trayMenu: () => {
        const labels = (items: MenuItemConstructorOptions[]): unknown[] =>
          items.map((i) => (i.type === 'separator' ? '---' : Array.isArray(i.submenu) ? { label: i.label, submenu: labels(i.submenu) } : i.label));
        return labels(trayTemplate());
      },
      checkTiers: (text: string) => tiers!.checkText(text),
      tierState: () => tiers!.state,
      /** Opens the crafting simulator on an item's text, or as its key does over nothing. */
      craftText: (text?: string) => craft!.show(text),
      revealLines: (lines: OcrLine[]) => reveal!.showLines(lines),
      rewardLines: (lines: OcrLine[]) => reveal!.showRewards(lines),
      rumourLines: (lines: OcrLine[]) => reveal!.showRumours(lines),
      atlasMapLines: (lines: OcrLine[]) => reveal!.showMap(lines),
      biomeState: () => biomes!.state,
      /** The temple planner over this picture of the screen, as the screen check opens it. False when it shows no Temple Console. */
      templeShot: async (png: string) => {
        const sight = seeTemple(nativeImage.createFromBuffer(Buffer.from(png, 'base64')));
        return !!sight && reveal!.showTemple(sight);
      },
      templeState: () => temple!.state,
      /** What the temple planner sees when it looks at the screen, until it's called again. */
      templeScreen: (png: string) => temple!.pretend(nativeImage.createFromBuffer(Buffer.from(png, 'base64'))),
      revealBusy: (cursor?: { x: number; y: number }) => reveal!.showBusy(undefined, cursor),
      revealState: () => reveal!.state,
      /**
       * The screen check's hotkey, with these lines (screen DIPs) as what each
       * of its reads finds; a read not named finds nothing. Resolves to the
       * reads made, in order.
       */
      screenCheck: async (lines: Record<string, OcrLine[]>) => {
        const reads: string[] = [];
        reveal!.readPart = async (read) => {
          reads.push(read);
          return { lines: lines[read] ?? [], crop: { x: 0, y: 0, width: 1, height: 1 }, zoom: 1 };
        };
        await reveal!.toggle();
        return reads;
      },
      /** A mouse wheel turn at a screen point, as the mouse hook would hear it (physical pixels). */
      scrollWheel: (x: number, y: number) => reveal!.mouse.emit('wheel', x, y),
      /**
       * Stands in for the screen while reward prices watch their list: every
       * look sees this one colour, until it's called again.
       */
      fakeListScreen: (rgb: [number, number, number]) => {
        reveal!.sampleScreen = async (_rect, { cols, rows }) => {
          const cells = new Uint8Array(cols * rows * 3);
          for (let i = 0; i < cols * rows; i++) cells.set(rgb, i * 3);
          return { cols, rows, rgb: cells };
        };
      },
      guide,
      /** Pretends this window is in front, to test the overlays stepping aside. */
      setForeground: (fg: ForegroundWindow) => {
        overlayGate.setEnabled(true);
        onForeground(fg);
      },
      /** Lines "read off the screen" for the Map history's drop matcher (judged at once). */
      mapLines: (lines: string[]) => mapTracker.feed(lines),
      mapsState: () => mapTracker.state(),
      /** Pretends the updater got this far (e2e runs never check for updates). */
      setUpdate: (state: UpdateState) => {
        updater.state = state;
        updater.onChange();
      },
      /** How many times the update banner's Restart was pressed. */
      updateRestarts: () => updateRestarts,
    };
  }

  app.on('will-quit', () => {
    designer.priceUpdates.stop();
    pob?.stop();
    appearanceWindow.flush();
    overlayThemes.close();
    hotkeys.clearAll();
    foreground.stop();
    overlay.destroy();
    listings.destroy();
    guide.destroy();
    tiers!.destroy();
    reveal!.destroy();
    biomes!.destroy();
    temple!.destroy();
    craft!.destroy();
    sales.destroy();
    sessionTracker.stop();
    mapTracker.stop();
    dropReader.stop();
  });
}
