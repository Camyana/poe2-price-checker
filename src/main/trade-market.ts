import { app, clipboard, ipcMain, net, shell, type WebContents } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseItem } from '../core/item/parser';
import type { ParsedItem } from '../core/item/types';
import { buildSummary, GEAR_SLOTS, parseBuild, slotLabel, type PobBuild } from '../core/pob/build';
import { applyEdits, hasEdits, isEditSlot, mergeItems, readEdits, type BuildEdits, type GemEdits } from '../core/pob/build-edits';
import { buildEffect, diffItems, guessSlot, slotsFor } from '../core/pob/compare';
import { supportGemArt, supportIcon } from '../core/pob/gem-art';
import { gemChanges, matchPart, matchSkills, readGemEdit, type EngineGroup, type GemTarget, type GemTipLine } from '../core/pob/gems';
import { itemArt } from '../core/pob/item-art';
import { untaggedText } from '../core/pob/item-maker';
import { itemSockets, namedSockets, type ItemSocket } from '../core/pob/item-sockets';
import { jewelArt } from '../core/pob/jewel-art';
import { baseClass, isPobItemText, pobItemText } from '../core/pob/item';
import { buildStats } from '../core/pob/stats';
import { buildVitals, type Vitals } from '../core/pob/vitals';
import { readJewelData, type JewelData } from '../core/pob/jewel-maker';
import { fromEnginePassives, samePassives, toEnginePassives, type PobPassives, type TreePoints } from '../core/pob/tree';
import type { PriceChecker } from '../core/pricing/price-checker';
import { buildSearchQuery } from '../core/pricing/query-builder';
import type { PricingContext, SearchDraft } from '../core/pricing/types';
import type { HeaderSource } from '../core/trade/rate-limiter';
import type { ExchangeQuery, SearchQuery } from '../core/trade/types';
import { describeSearch, type DescribeLookups } from '../core/trade-market/describe';
import { readDrop, type SentPin } from '../core/trade-market/inbox';
import { listedItem } from '../core/pricing/listed-item';
import { listingPrice, listingText } from '../core/trade-market/listing-text';
import { addPin, listingFacts, pinSearch, samePin, type Pin } from '../core/trade-market/pins';
import {
  addRecord,
  addSent,
  cleanName,
  homeUrl,
  nextCheck,
  reopenUrl,
  SAVED_MAX,
  searchKey,
  tradePage,
  uniqueName,
  type SavedSearch,
  type TradeBucket,
  type TradeKind,
  type TradeRecord,
} from '../core/trade-market/records';
import {
  TM_IPC,
  buildJewelRef,
  buildJewelSocket,
  type BuildEditPart,
  type BuildEditResult,
  type BuildEditsView,
  type BuildSource,
  type BuildState,
  type BuildDamage,
  type BuildView,
  type CompareInput,
  type CompareResult,
  type CompareView,
  type CurrentSearch,
  type GemData,
  type GemDataResult,
  type GemFitsResult,
  type GemRankResult,
  type GemsView,
  type GemView,
  type InboxNews,
  type ItemCard,
  type LocalBuild,
  type MadeItemView,
  type PinInput,
  type PinResult,
  type PinView,
  type PobEngineView,
  type PobTab,
  POB_TABS,
  type SavedSearchView,
  type SheetCompare,
  type SheetPart,
  type SheetRow,
  type SheetSkill,
  type SheetState,
  type SkillOption,
  type StashInput,
  type ItemCheckResult,
  type ItemDataResult,
  type ItemFromResult,
  type JewelCheckResult,
  type JewelDataResult,
  type StashJewelView,
  type StashResult,
  type Strictness,
  type TradeMarketState,
  type TreeEditInput,
  type TreeEditResult,
  type TreeEditView,
  type TreeResult,
  type UrlResult,
} from '../shared/trade-market-ipc';
import { openAppWindow, windowOf, type AppWindow, type PageHost } from './hosted-page';
import { InboxFolder, type InboxResult } from './inbox-folder';
import { PlayersLikeYou, type PlayersBuild } from './players-like-you';
import { MAX_ITEM_TEXT, ItemMakerSource, checkedCard } from './item-maker';
import { log } from './logger';
import { readNinjaPage } from './ninja-page';
import { buildsFolder, listLocalBuilds, loadPastedBuild, ninjaCharacter, ninjaPageUrl, readLocalBuild, type LoadedBuild, type NinjaCopy, type NinjaReader } from './pob-sources';
import type { LoadInfo, PassivesRequest, PobEngine, PobGem, SkillPair } from './pob-engine/engine';
import { SkillIcons } from './pob-engine/skill-icons';
import { PassiveTrees } from './pob-engine/tree-data';
import { POE_PARTITION } from './poe-account';
import { captureTrade } from './trade-capture';

/** Hosts the trade view may go to besides the trade site: where pathofexile.com's sign-in sends people. */
const SIGN_IN_HOSTS = ['steamcommunity.com', 'steampowered.com', 'epicgames.com'];
/** Listings remembered for Compare (a results page fetches 10 at a time, up to 100). */
const LISTINGS_MAX = 600;

export interface TradeMarketOptions {
  /** The overlay's league, trade API (and its rate limiter) and trade data. */
  context: () => Promise<PricingContext>;
  /** The overlay's checker, which turns an item into a search ("find items like this"). */
  checker: () => PriceChecker;
  /** Rate limit headers of the trade view's own requests, for the shared limiter. */
  observe: (bucket: TradeBucket, status: number, headers: HeaderSource) => void;
  /** Opens a page in the browser. */
  openExternal?: (url: string) => Promise<void>;
  /** Fetch for build links (pobb.in, pastebin). */
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  /** Shows a poe.ninja page for the player to copy their build on (a window over the app by default). */
  readNinja?: NinjaReader;
  /** poe.ninja's address for its builds pages (tests have pages of their own). */
  ninjaBuilds?: string;
  /** Path of Building's builds folder (tests point it at fixtures). */
  buildsFolder?: () => Promise<string>;
  /** Where history and saved searches are kept. */
  dataDir?: string;
  /** Path of Building's own calculations (pob-engine/setup.ts); none in tests that don't need it. */
  pob?: PobEngine;
  /** The folder other programs drop searches and pins into (`inbox` in the settings folder by default). */
  inboxDir?: string;
  /** Tells the player something came in through the inbox while the page isn't in front (a Windows notification). */
  notify?: (title: string, body: string, onClick: () => void) => void;
}

/** What trade-market.json keeps. */
interface Stored {
  history: TradeRecord[];
  saved: SavedSearch[];
  pins: Pin<ItemCard>[];
  /** The jewel stash, newest first. */
  jewels: StashJewel[];
  /** Items made with the item maker, newest first. */
  items: MadeItemView[];
}

/** A jewel in the stash: its text for Path of Building, and how the page draws it. */
interface StashJewel extends StashJewelView {
  text: string;
}

/** The jewel stash keeps this many. */
const STASH_MAX = 60;
/** My items keeps this many. */
const MADE_MAX = 100;

/** The passive tree as edited on the Path of Building page (kept with the build). */
interface TreeState {
  /** The build's own passives. */
  base: PobPassives;
  basePoints?: TreePoints;
  /** As edited; undefined when they're the build's own. */
  passives?: PobPassives;
  /** Sockets given another jewel: socket id -> stash jewel id, or '' for empty. */
  jewels: Record<string, string>;
  /** Undo steps, oldest first. */
  history: { passives?: PobPassives; jewels: Record<string, string> }[];
  points?: TreePoints;
  next?: Record<string, number>;
  depends?: Record<string, number[]>;
  promotes?: Record<string, number[]>;
  /** What the hints are for (the passives as edited), so 'open' needn't ask PoB again. */
  hintsFor?: string;
  sheet?: SheetState;
  message?: string;
}

/** Undo goes back this many steps. */
const TREE_UNDO_MAX = 100;
const EDIT_UNDO_MAX = 100;

/** What trade-market-build.json keeps: the last build, so it's there next time without asking poe.ninja again. */
interface StoredBuild {
  xml: string;
  label: string;
  icons?: [string, string][];
  source?: BuildSource;
  /** When it was loaded (builds kept before 2026-12-30 don't say). */
  at?: number;
  /** The skills Compare showed sheet DPS for (SkillOption ids). */
  picked?: string[];
  /** The passive tree as edited on the Path of Building page. */
  tree?: { passives?: PobPassives; jewels?: Record<string, string> };
  /** Gems and items changed in the app (`xml` stays the build as imported). */
  edits?: BuildEdits;
}

interface LoadedState {
  /** The build as it is now, the changes made in the app in it (what Path of Building's engine loads). */
  xml: string;
  /** The build as imported, and its skills once Path of Building read it that way: "before", for what the changes do. */
  own: { xml: string; skills?: SkillOption[]; groups?: EngineGroup[]; vitals?: Vitals };
  /** What was changed: gems and items. */
  edits: BuildEdits;
  /** Undo steps for each part, oldest first. */
  undo: { gems: (GemEdits | undefined)[]; items: (BuildEdits['items'] | undefined)[] };
  /** Counts changes, so an answer about the build before one is dropped. */
  rev: number;
  /** Path of Building hasn't read the build as it is now. */
  reading?: boolean;
  /** What the changes do, once worked out. */
  editSheet?: SheetState;
  /** The skills with every gem, once Path of Building read the build. */
  gems?: GemsView;
  build: PobBuild;
  label: string;
  source?: BuildSource;
  at?: number;
  icons: Map<string, string>;
  /** Each slot's item as the item parser reads it. */
  parsed: Map<string, ParsedItem>;
  view: BuildView;
  /** The build's skills, once Path of Building read the build. */
  skills?: SkillOption[];
  /** The skills Compare shows sheet DPS for. */
  picked: string[];
  /** The build's damage, once Path of Building worked it out. */
  damage?: BuildDamage;
  /** The passive tree as edited, once the Path of Building page asked for it. */
  tree?: TreeState;
}

/** The item last compared, to compare it against another slot. */
interface Compared {
  item: ParsedItem;
  card: ItemCard;
  origin: string;
  /** The item's text for Path of Building (game copy text or PoB's own). */
  pobText: string;
  /** Counts compares, so a late answer for an older one is dropped. */
  seq: number;
  /** What a pin of it keeps: the listing it is (its id and the site's listing data), the search and league it came from. */
  listingId?: string;
  listing?: unknown;
  search?: { kind: TradeKind; body: Record<string, unknown> };
  league?: string;
  /** Its text is Path of Building's (read through pobItemText). */
  fromPin?: string;
}

/**
 * The Trade market (WIP): pathofexile.com's trade site inside the app, in a
 * <webview> signed in with the app's own pathofexile.com session, with the
 * app's extras around it:
 *  - every search it runs goes into a history (what the site sent its API,
 *    so it can be run again after its id expires), and can be saved under a
 *    name and checked for new listings later;
 *  - a Path of Building build (poe.ninja character, pobb.in, a PoB code or
 *    PoB's own folder) shown as an equipment screen, with "find items like
 *    this" for each slot;
 *  - Compare on each listing (or a pasted item) against the item it would
 *    replace, with the build's totals before and after.
 *
 * The trade view is watched through the DevTools protocol (trade-capture.ts):
 * read only, its own requests and answers, never its cookies.
 */
export class TradeMarketWindow {
  private win: AppWindow | null = null;
  /** The Path of Building page: the same build, Compare and pins as the Trade market, laid out like PoB. */
  private pobWin: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  private guest: WebContents | null = null;
  private stopCapture?: () => void;
  private data: Stored;
  private writing: Promise<void> = Promise.resolve();
  private loaded?: LoadedState;
  private buildLoading = false;
  /** The load waits for the player to copy their build on poe.ninja. */
  private buildWaiting = false;
  private buildError?: string;
  private current?: CurrentSearch & { id?: string };
  /** The league the trade view is showing (the site can switch it). */
  private pageLeague?: string;
  private baseUrl = 'https://www.pathofexile.com';
  private realm = 'poe2';
  private readonly listings = new Map<string, Record<string, unknown>>();
  private compared?: Compared;
  private readonly checking = new Set<string>();
  private readonly checkErrors = new Map<string, string>();
  private readonly openExternal: (url: string) => Promise<void>;
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  private readonly dataDir: string;
  private playersKey?: { xml: string; key: string };
  /** The compare on show (its key), so Path of Building's answer goes to the right one. */
  private shown?: CompareView;
  private compareSeq = 0;
  /** Path of Building is reading the build (after a load, or starting). */
  private engineBusy = false;
  /** TradeMarketState.stamp. */
  private stateStamp = 0;
  /** The jewel maker's data, read once per Path of Building install. */
  private jewelOffer?: { key: string; data: Promise<JewelData> };
  /** What the item maker works from. */
  private readonly itemSource?: ItemMakerSource;
  /** The Path of Building page's Players like you tab. */
  private readonly players: PlayersLikeYou;
  private engineError?: string;
  /** Changes to the build's gems and items run one after another, each on the last one's build. */
  private editQueue: Promise<unknown> = Promise.resolve();
  private editSheetSeq = 0;
  private gemReads = 0;
  /** Every gem that can be picked, from the PoB that's running. */
  private gemOffer?: { key: string; data: Promise<GemData[]> };
  /** Skill icons from the Path of Building in use, read when first needed. */
  private skillIcons?: SkillIcons;
  private storedBuild?: StoredBuild;
  /** The folder searches and pins come in through. */
  readonly inbox: InboxFolder;
  /** Passive trees for the Path of Building page, read when first shown. */
  private readonly trees: PassiveTrees;
  /** Passive tree edits run one after another, each on the last one's answer. */
  private treeQueue: Promise<unknown> = Promise.resolve();
  /** Counts tree edits, so a late answer for an older one is dropped. */
  private treeSeq = 0;

  constructor(private readonly options: TradeMarketOptions) {
    this.openExternal = options.openExternal ?? ((url) => shell.openExternal(url));
    this.fetchImpl = options.fetchImpl ?? ((url, init) => net.fetch(url, init));
    this.dataDir = options.dataDir ?? app.getPath('userData');
    this.data = this.readStore();
    this.trees = new PassiveTrees({
      pobDir: () => this.options.pob?.status().install?.dir,
      cacheDir: join(this.dataDir, 'pob-tree'),
      fetchText: async (url) => {
        const res = await this.fetchImpl(url);
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        return res.text();
      },
    });
    if (options.pob) {
      this.itemSource = new ItemMakerSource(options.pob);
      // A copy of PoB coming down: the pages show how far it is.
      options.pob.onProgress = () => this.push();
      // A newer PoB took over: it reads the build again.
      options.pob.onAdopted = () => {
        this.engineError = undefined;
        void this.warmEngine();
      };
    }
    this.players = new PlayersLikeYou({
      ...(options.pob ? { pob: options.pob } : {}),
      build: () => this.playersBuild(),
      engineTrouble: () => {
        const engine = this.engineView();
        if (engine.state === 'missing') return engine.message ?? 'Path of Building isn\u2019t here, so nothing can be tried on your build.';
        if (engine.state === 'downloading') return `Getting Path of Building (${engine.progress ?? 0}%)...`;
        if (engine.state === 'failed') return engine.message ?? 'Path of Building didn\u2019t start.';
        return engine.state === 'starting' ? 'Path of Building is reading the build...' : undefined;
      },
      context: options.context,
      checker: options.checker,
      tradeUrl: (query, league) => reopenUrl(this.baseUrl, this.realm, this.pageLeague ?? league, 'search', query),
      send: (view) => {
        if (this.pobWin && !this.pobWin.isDestroyed()) this.pobWin.webContents.send(TM_IPC.playersUpdate, view);
      },
      openExternal: (url) => this.openExternal(url),
      dataDir: this.dataDir,
      ...(options.ninjaBuilds ? { ninja: options.ninjaBuilds } : {}),
    });
    const own = (e: { sender: WebContents }) => this.pages().some((w) => e.sender === w.webContents);
    const handle = (channel: string, fn: (...args: unknown[]) => unknown) =>
      ipcMain.handle(channel, (e, ...args) => {
        if (!own(e)) throw new Error('Not the trade market page');
        return fn(...args);
      });
    handle(TM_IPC.load, () => this.state());
    handle(TM_IPC.openRecord, (key, league) => this.openRecord(key, league));
    handle(TM_IPC.forget, (key, league) => this.forget(key, league));
    handle(TM_IPC.clearHistory, () => this.clearHistory());
    handle(TM_IPC.save, (name) => this.save(name));
    handle(TM_IPC.openSaved, (id) => this.openSaved(id));
    handle(TM_IPC.rename, (id, name) => this.rename(id, name));
    handle(TM_IPC.remove, (id) => this.remove(id));
    handle(TM_IPC.check, (id) => this.check(id));
    handle(TM_IPC.localBuilds, () => this.localBuilds());
    handle(TM_IPC.loadBuild, (source) => this.loadBuild(source));
    handle(TM_IPC.clearBuild, () => this.clearBuild());
    handle(TM_IPC.similar, (slot, strictness) => this.similar(slot, strictness));
    handle(TM_IPC.compare, (input) => this.compare(input));
    handle(TM_IPC.compareSlot, (slot) => this.compareSlot(slot));
    handle(TM_IPC.pickSkills, (ids) => this.pickSkills(ids));
    handle(TM_IPC.retryPob, () => this.retryPob());
    handle(TM_IPC.pin, (input) => this.pin(input));
    handle(TM_IPC.unpin, (id) => this.unpin(id));
    handle(TM_IPC.openPin, (id) => this.openPin(id));
    handle(TM_IPC.seenPins, () => this.seenPins());
    handle(TM_IPC.tree, (version) => this.tree(version));
    handle(TM_IPC.treeEdit, (input) => this.treeEdit(input));
    handle(TM_IPC.stashJewel, (input) => this.stashJewel(input));
    handle(TM_IPC.unstashJewel, (id) => this.unstashJewel(id));
    handle(TM_IPC.jewelData, () => this.jewelData());
    handle(TM_IPC.jewelCheck, (text) => this.jewelCheck(text));
    handle(TM_IPC.setBuildEdits, (input) => this.setBuildEdits(input));
    handle(TM_IPC.undoBuildEdit, (part) => this.undoBuildEdit(part));
    handle(TM_IPC.resetBuildEdits, (part) => this.resetBuildEdits(part));
    handle(TM_IPC.gemEdit, (edit) => this.gemEdit(edit));
    handle(TM_IPC.gemData, () => this.gemData());
    handle(TM_IPC.gemFits, (where) => this.gemFits(where));
    handle(TM_IPC.gemRank, (request) => this.gemRank(request));
    handle(TM_IPC.gemTip, (gem) => this.gemTip(gem));
    handle(TM_IPC.players, () => this.players.view());
    handle(TM_IPC.playersPick, (pick) => this.players.pick(pick));
    handle(TM_IPC.playersOpen, (open) => this.players.open(open));
    handle(TM_IPC.playersRead, () => this.players.readAgain());
    handle(TM_IPC.playersClosed, () => this.players.closed());
    handle(TM_IPC.playersSlots, () => this.players.slots());
    handle(TM_IPC.playersTrade, (slot, fight) => this.players.trade(slot, fight));
    handle(TM_IPC.itemData, () => this.itemData());
    handle(TM_IPC.itemCheck, (text) => this.itemCheck(text));
    handle(TM_IPC.itemKnown, (lines) => this.itemKnown(lines));
    handle(TM_IPC.itemFrom, (from) => this.itemFrom(from));
    handle(TM_IPC.itemSheet, (text, slot, emptied) => this.itemSheet(text, slot, emptied));
    handle(TM_IPC.stashItem, (input) => this.stashItem(input));
    handle(TM_IPC.unstashItem, (id) => this.unstashItem(id));
    ipcMain.on(TM_IPC.openExternal, (e, url: unknown) => {
      if (own(e) && typeof url === 'string' && (this.isSiteUrl(url) || isHelpUrl(url))) void this.openExternal(url);
    });
    ipcMain.on(TM_IPC.copy, (e, text: unknown) => {
      if (own(e) && typeof text === 'string' && text.length <= 20_000) clipboard.writeText(text);
    });
    ipcMain.on(TM_IPC.openMarket, (e, url: unknown) => {
      if (!own(e) || typeof url !== 'string') return;
      if (!url) this.open();
      else if (this.isSiteUrl(url)) this.open(url);
    });
    ipcMain.on(TM_IPC.openPob, (e, tab: unknown) => {
      if (own(e)) this.openPob(POB_TABS.includes(tab as PobTab) ? (tab as PobTab) : undefined);
    });
    this.restoreBuild();
    this.inbox = new InboxFolder(options.inboxDir ?? join(this.dataDir, 'inbox'), (raw, file) => this.takeDrop(raw, file));
    void this.inbox.start();
  }

  /** Opens (or brings up) the page; with an address, shows that trade page. */
  open(url?: string): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      if (url) this.navigate(url);
      return this.win;
    }
    const win = openAppWindow(this.host, 'tradeMarket', {
      width: 1400,
      height: 900,
      minWidth: 1024,
      minHeight: 640,
      title: 'Trade market',
      backgroundColor: '#0b0b0e',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/trade-market.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: true,
      },
    });
    win.on('closed', () => {
      this.win = null;
      this.stopCapture?.();
      this.stopCapture = undefined;
      this.guest = null;
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // The page's one <webview>: the trade site only, in the app's pathofexile.com
    // session, sandboxed, with nothing but our small guest preload.
    win.webContents.on('will-attach-webview', (event, prefs, params) => {
      prefs.preload = join(__dirname, '../preload/trade-guest.js');
      prefs.nodeIntegration = false;
      prefs.nodeIntegrationInSubFrames = false;
      prefs.contextIsolation = true;
      prefs.sandbox = true;
      prefs.webSecurity = true;
      prefs.partition = POE_PARTITION;
      if (!this.isSiteUrl(params.src ?? '')) {
        log.warn(`Trade market: refused a webview for ${params.src}`);
        event.preventDefault();
      }
    });
    win.webContents.on('did-attach-webview', (_e, guest) => this.attachGuest(guest));
    if (url) win.webContents.once('did-finish-load', () => this.navigate(url));
    void win.loadFile(join(__dirname, '../renderer/trade-market/index.html'), modeQuery());
    this.win = win;
    return win;
  }

  /** Opens (or brings up) the Path of Building page; with a tab, shows that tab. */
  openPob(tab?: PobTab): AppWindow {
    const sendTab = (win: AppWindow) => {
      if (tab && !win.isDestroyed()) win.webContents.send(TM_IPC.pobTab, tab);
    };
    if (this.pobWin && !this.pobWin.isDestroyed()) {
      if (this.pobWin.isMinimized()) this.pobWin.restore();
      this.pobWin.show();
      this.pobWin.focus();
      sendTab(this.pobWin);
      return this.pobWin;
    }
    const win = openAppWindow(this.host, 'pathOfBuilding', {
      width: 1400,
      height: 900,
      minWidth: 1024,
      minHeight: 640,
      title: 'Path of Building',
      backgroundColor: '#0b0b0e',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/trade-market.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // For poe.ninja's builds page on the Players like you tab, and nothing else (players-like-you.ts).
        webviewTag: true,
      },
    });
    this.players.attach(win);
    win.on('closed', () => {
      if (this.pobWin === win) this.pobWin = null;
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.once('did-finish-load', () => sendTab(win));
    void win.loadFile(join(__dirname, '../renderer/pob/index.html'), modeQuery());
    this.pobWin = win;
    return win;
  }

  /** The pages open now: the Trade market and the Path of Building page. */
  private pages(): AppWindow[] {
    return [this.win, this.pobWin].filter((w): w is AppWindow => !!w && !w.isDestroyed());
  }

  /** The build as the Players like you tab needs it. */
  private playersBuild(): PlayersBuild | undefined {
    const loaded = this.loaded;
    if (!loaded) return undefined;
    if (this.playersKey?.xml !== loaded.xml) this.playersKey = { xml: loaded.xml, key: createHash('sha1').update(loaded.xml).digest('hex') };
    const page = ninjaPageOf(loaded.source);
    const league = page && ninjaCharacter(new URL(page))?.league.toLowerCase();
    return {
      xml: loaded.xml,
      key: this.playersKey.key,
      className: loaded.build.ascendancy || loaded.build.className,
      level: loaded.build.level,
      label: loaded.label.replace(/^[^:]{1,20}: /, ''),
      ...(loaded.skills && !loaded.reading ? { skills: loaded.skills } : {}),
      ...(league ? { league } : {}),
      ...(page ? { page } : {}),
      ...(loaded.at ? { loadedAt: loaded.at } : {}),
    };
  }

  /** Sends to every open page. */
  private broadcast(channel: string, payload: unknown): void {
    for (const w of this.pages()) w.webContents.send(channel, payload);
  }

  openPobDevTools(): void {
    this.openPob().webContents.openDevTools({ mode: 'detach' });
  }

  /** Hotkey behaviour: bring the page up, or minimise it if it is already in front. */
  toggle(): void {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible() && this.win.isFocused()) {
      this.win.minimize();
      return;
    }
    this.open();
  }

  openDevTools(): void {
    this.open().webContents.openDevTools({ mode: 'detach' });
  }

  /** Opens the trade view's own dev tools (the site's page). */
  openGuestDevTools(): void {
    this.guest?.openDevTools({ mode: 'detach' });
  }

  /** Shows a trade page in the trade view (a search opened from elsewhere in the app). */
  navigate(url: string): void {
    void this.knowSite().then(() => {
      if (this.isSiteUrl(url) && this.win && !this.win.isDestroyed()) this.win.webContents.send(TM_IPC.navigate, url);
    });
  }

  /** The trade site's address and realm, from the app's trade client. */
  private async knowSite(): Promise<void> {
    try {
      const ctx = await this.options.context();
      this.baseUrl = ctx.api.baseUrl;
      this.realm = ctx.api.realm;
    } catch {
      // Not reachable: keep the last known (pathofexile.com at first).
    }
  }

  /** For tests: what the page holds. */
  get snapshot(): { history: TradeRecord[]; saved: SavedSearch[]; pins: Pin<ItemCard>[]; listings: number; guestUrl?: string } {
    return {
      history: this.data.history,
      saved: this.data.saved,
      pins: this.data.pins,
      listings: this.listings.size,
      ...(this.guest ? { guestUrl: this.guest.getURL() } : {}),
    };
  }

  // ------------------------------------------------------------ the trade view

  private attachGuest(guest: WebContents): void {
    this.stopCapture?.();
    this.guest = guest;
    // The site may copy a whisper to the clipboard; nothing else (camera, notifications...) is granted.
    guest.session.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
    this.stopCapture = captureTrade(guest, this.baseUrl, {
      search: (kind, league, body, answer) => void this.onSearch(kind, league, body, answer),
      listings: (results) => this.onListings(results),
      rateLimit: (bucket, status, headers) => this.options.observe(bucket, status, headers),
    });
    // The site's own pages stay in the view; sign-in goes through its login
    // providers; any other link opens in the browser.
    guest.setWindowOpenHandler(({ url }) => {
      if (this.isSiteUrl(url)) void guest.loadURL(url);
      else if (/^https:\/\//.test(url)) void this.openExternal(url);
      return { action: 'deny' };
    });
    guest.on('will-navigate', (event, url) => {
      if (this.isSiteUrl(url) || this.isSignInUrl(url)) return;
      event.preventDefault();
      if (/^https:\/\//.test(url)) void this.openExternal(url);
    });
    const onPage = (url: string) => {
      const page = tradePage(url, this.baseUrl);
      if (page?.league) this.pageLeague = page.league;
      // Off the search pages, or on an empty search page, no search is on show.
      if (this.current && (!page || (!page.id && !url.includes('?q=')))) {
        this.current = undefined;
        this.push();
      }
    };
    guest.on('did-navigate', (_e, url) => onPage(url));
    guest.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) onPage(url);
    });
    guest.once('destroyed', () => {
      if (this.guest === guest) this.guest = null;
    });
  }

  private onListings(results: unknown[]): void {
    for (const r of results) {
      if (!r || typeof r !== 'object') continue;
      const id = (r as { id?: unknown }).id;
      if (typeof id !== 'string') continue;
      this.listings.delete(id);
      this.listings.set(id, r as Record<string, unknown>);
    }
    while (this.listings.size > LISTINGS_MAX) this.listings.delete(this.listings.keys().next().value!);
  }

  private async onSearch(kind: TradeKind, league: string, body: Record<string, unknown>, answer: { id?: string; total?: number }): Promise<void> {
    const { title, details } = describeSearch(kind, body, await this.lookups());
    const key = searchKey(kind, body);
    const run: Omit<TradeRecord, 'runs'> = { key, kind, league, body, title, details, at: Date.now() };
    if (answer.id) run.id = answer.id;
    if (answer.total !== undefined) run.total = answer.total;
    this.data.history = addRecord(this.data.history, run);
    this.pageLeague = league;
    const saved = this.data.saved.find((s) => s.key === key);
    // A search that was sent in keeps the name it came with.
    const named = this.data.history[0]!;
    this.current = { key, kind, league, title: named.title, details: named.details, ...(answer.total !== undefined ? { total: answer.total } : {}), ...(saved ? { savedId: saved.id } : {}), ...(answer.id ? { id: answer.id } : {}) };
    this.persist();
    this.push();
  }

  /** Names for stat and exchange ids, from the trade site's lists (cached with the price checker's). */
  private async lookups(): Promise<DescribeLookups> {
    try {
      const ctx = await this.options.context();
      const [stats, statics] = await Promise.all([ctx.data.stats().catch(() => undefined), ctx.data.static().catch(() => undefined)]);
      return { stat: (id) => stats?.text(id), item: (id) => statics?.nameFor(id) };
    } catch {
      return {};
    }
  }

  private isSiteUrl(url: string): boolean {
    try {
      return new URL(url).origin === new URL(this.baseUrl).origin;
    } catch {
      return false;
    }
  }

  private isSignInUrl(url: string): boolean {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:') return false;
      const host = u.hostname;
      return host === 'pathofexile.com' || host.endsWith('.pathofexile.com') || SIGN_IN_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------ state

  private async state(): Promise<TradeMarketState> {
    let league = this.pageLeague ?? 'Standard';
    let warning: string | undefined;
    try {
      const ctx = await this.options.context();
      this.baseUrl = ctx.api.baseUrl;
      this.realm = ctx.api.realm;
      league = ctx.league;
    } catch (err) {
      warning = `Couldn't reach the trade site to pick a league (${message(err)}). The site opens in Standard; pick your league on it.`;
    }
    const savedByKey = new Map(this.data.saved.map((s) => [s.key, s.id]));
    const state: TradeMarketState = {
      stamp: ++this.stateStamp,
      baseUrl: this.baseUrl,
      realm: this.realm,
      league,
      homeUrl: homeUrl(this.baseUrl, this.realm, league),
      history: this.data.history.map((r) => ({
        key: r.key,
        kind: r.kind,
        league: r.league,
        title: r.title,
        details: r.details,
        at: r.at,
        runs: r.runs,
        ...(r.total !== undefined ? { total: r.total } : {}),
        ...(savedByKey.has(r.key) ? { savedId: savedByKey.get(r.key)! } : {}),
        ...(r.from ? { from: r.from } : {}),
        ...(r.note ? { note: r.note } : {}),
        ...(r.unseen ? { unseen: true } : {}),
      })),
      saved: this.data.saved.map((s) => this.savedView(s)),
      pins: this.data.pins.map(pinView),
      jewels: this.data.jewels.map(({ text: _text, ...view }) => view),
      items: this.data.items,
      build: this.buildState(),
    };
    if (this.current) {
      const { id: _id, ...current } = this.current;
      const savedId = savedByKey.get(current.key);
      state.current = { ...current, ...(savedId ? { savedId } : {}) };
      if (!savedId) delete state.current.savedId;
    }
    if (warning) state.warning = warning;
    return state;
  }

  private savedView(s: SavedSearch): SavedSearchView {
    const view: SavedSearchView = { id: s.id, name: s.name, kind: s.kind, league: s.league, title: s.title, details: s.details, savedAt: s.savedAt };
    if (s.check) {
      const { seen: _seen, ...check } = s.check;
      view.check = check;
    }
    if (this.checking.has(s.id)) view.checking = true;
    const error = this.checkErrors.get(s.id);
    if (error) view.error = error;
    return view;
  }

  private buildState(): BuildState {
    const state: BuildState = { engine: this.engineView(), picked: this.loaded?.picked ?? [] };
    if (this.loaded) state.view = this.loaded.view;
    if (this.loaded?.skills) state.skills = this.loaded.skills;
    if (this.loaded?.gems) state.gems = this.loaded.gems;
    if (this.loaded?.damage) state.damage = this.loaded.damage;
    const edits = this.loaded && this.editsView(this.loaded);
    if (edits) state.edits = edits;
    if (this.buildLoading) state.loading = true;
    if (this.buildWaiting) state.waiting = 'Press \u201cCopy PoB code\u201d on your character\u2019s page in the poe.ninja window.';
    if (this.buildError) state.error = this.buildError;
    return state;
  }

  private engineView(): PobEngineView {
    const pob = this.options.pob;
    if (!pob) return { state: 'missing' };
    const status = pob.status();
    const view: PobEngineView = { state: status.state };
    if (status.install?.version) view.version = status.install.version;
    if (status.state === 'missing' && status.message) view.message = status.message;
    if (status.progress !== undefined) view.progress = status.progress;
    const failure = this.engineError ?? (status.state === 'failed' ? status.message : undefined);
    if (status.state !== 'missing' && failure) {
      view.state = 'failed';
      view.message = failure;
    } else if (status.state !== 'missing' && status.state !== 'downloading' && this.engineBusy) {
      // Starting, or reading the build.
      view.state = 'starting';
    }
    return view;
  }

  /** Tells the page the state changed. */
  private push(): void {
    if (!this.pages().length) return;
    void this.state().then((state) => this.broadcast(TM_IPC.update, state));
  }

  // ------------------------------------------------------------ history and saved searches

  private record(key: unknown, league: unknown): TradeRecord | undefined {
    return typeof key === 'string' && typeof league === 'string' ? this.data.history.find((r) => r.key === key && r.league === league) : undefined;
  }

  private openRecord(key: unknown, league: unknown): UrlResult {
    const r = this.record(key, league);
    if (!r) return { ok: false, message: 'That search is no longer in the history.' };
    if (r.unseen) {
      delete r.unseen;
      this.persist();
      this.push();
    }
    return { ok: true, url: reopenUrl(this.baseUrl, this.realm, r.league, r.kind, r.body) };
  }

  private forget(key: unknown, league: unknown): Promise<TradeMarketState> {
    const r = this.record(key, league);
    if (r) {
      this.data.history = this.data.history.filter((x) => x !== r);
      this.persist();
    }
    return this.state();
  }

  private clearHistory(): Promise<TradeMarketState> {
    this.data.history = [];
    this.persist();
    return this.state();
  }

  private save(name: unknown): Promise<TradeMarketState> {
    const current = this.current;
    const record = current && this.data.history.find((r) => r.key === current.key && r.league === current.league);
    if (current && record && !this.data.saved.some((s) => s.key === current.key) && this.data.saved.length < SAVED_MAX) {
      const saved: SavedSearch = {
        id: randomUUID(),
        name: cleanName(name) || uniqueName(record.title, this.data.saved),
        key: record.key,
        kind: record.kind,
        league: record.league,
        body: record.body,
        title: record.title,
        details: record.details,
        savedAt: Date.now(),
      };
      this.data.saved = [saved, ...this.data.saved];
      this.persist();
    }
    return this.state();
  }

  private saved(id: unknown): SavedSearch | undefined {
    return typeof id === 'string' ? this.data.saved.find((s) => s.id === id) : undefined;
  }

  private openSaved(id: unknown): UrlResult {
    const s = this.saved(id);
    if (!s) return { ok: false, message: 'That saved search is gone.' };
    // In the league on show: a search saved last league runs in this one.
    return { ok: true, url: reopenUrl(this.baseUrl, this.realm, this.pageLeague ?? s.league, s.kind, s.body) };
  }

  private rename(id: unknown, name: unknown): Promise<TradeMarketState> {
    const s = this.saved(id);
    const clean = cleanName(name);
    if (s && clean) {
      s.name = clean;
      this.persist();
    }
    return this.state();
  }

  private remove(id: unknown): Promise<TradeMarketState> {
    const s = this.saved(id);
    if (s) {
      this.data.saved = this.data.saved.filter((x) => x !== s);
      this.checkErrors.delete(s.id);
      this.persist();
    }
    return this.state();
  }

  /**
   * Runs a saved search through the app's trade client (and its rate
   * limiter): how many listings, the cheapest, and how many weren't there
   * at the last check.
   */
  private async check(id: unknown): Promise<TradeMarketState> {
    const s = this.saved(id);
    if (!s || this.checking.has(s.id)) return this.state();
    this.checking.add(s.id);
    this.checkErrors.delete(s.id);
    this.push();
    try {
      const ctx = await this.options.context();
      const league = this.pageLeague ?? ctx.league;
      if (s.kind === 'search') {
        const res = await ctx.api.search(league, s.body as unknown as SearchQuery);
        let cheapest: string | undefined;
        if (res.result[0]) {
          const [first] = await ctx.api.fetch(res.id, [res.result[0]]);
          if (first) {
            cheapest = listingPrice(first.listing);
            this.onListings([first]);
          }
        }
        s.check = nextCheck(s.check, res.result, res.total, Date.now(), cheapest);
      } else {
        const res = await ctx.api.exchange(league, s.body as unknown as ExchangeQuery);
        const ids = Object.keys(res.result ?? {});
        const offer = ids[0] ? res.result[ids[0]]?.listing.offers[0] : undefined;
        const cheapest = offer ? `${round(offer.exchange.amount / Math.max(offer.item.amount, 1))} ${offer.exchange.currency} each` : undefined;
        s.check = nextCheck(s.check, ids, res.total, Date.now(), cheapest);
      }
      this.persist();
    } catch (err) {
      log.warn(`Trade market: check of "${s.name}" failed`, err);
      this.checkErrors.set(s.id, message(err));
    } finally {
      this.checking.delete(s.id);
    }
    return this.state();
  }

  // ------------------------------------------------------------ the build

  private async localBuilds(): Promise<{ folder: string; builds: LocalBuild[] }> {
    const folder = await (this.options.buildsFolder ?? buildsFolder)();
    return { folder, builds: await listLocalBuilds(folder) };
  }

  /** The passive tree for the Path of Building page (TreeData version "1_0"). */
  private async tree(version: unknown): Promise<TreeResult> {
    if (typeof version !== 'string' || !/^\d+_\d+$/.test(version)) return { ok: false, message: 'That build has no passive tree.' };
    try {
      const { layout, atlas } = await this.trees.load(version);
      return atlas ? { ok: true, layout, atlas } : { ok: true, layout };
    } catch (err) {
      log.warn(`Passive tree ${version}: could not read it`, err);
      return { ok: false, message: `The passive tree couldn't be read (${message(err)}).` };
    }
  }

  private async loadBuild(source: unknown): Promise<TradeMarketState> {
    const src = buildSource(source);
    if (!src) return this.state();
    this.buildLoading = true;
    this.buildError = undefined;
    this.push();
    try {
      let loaded: LoadedBuild;
      if (src.kind === 'file') {
        const folder = await (this.options.buildsFolder ?? buildsFolder)();
        loaded = await readLocalBuild(folder, src.file);
      } else {
        const ua = await this.userAgent();
        loaded = await loadPastedBuild(src.text, { fetchImpl: this.fetchImpl, userAgent: ua, readNinja: this.options.readNinja ?? ((page) => this.askNinja(page)) });
      }
      // The player may have gone to another character's page than the one asked for.
      const from: BuildSource = loaded.page ? { kind: 'text', text: loaded.page } : src;
      const at = Date.now();
      this.useBuild(loaded, from, [], {}, at);
      this.storeBuild(loaded, from, at);
    } catch (err) {
      log.warn('Trade market: build did not load', err);
      this.buildError = message(err);
    } finally {
      this.buildLoading = false;
    }
    return this.state();
  }

  /** poe.ninja over the page the player is on, till they copy their build there or close it. */
  private async askNinja(page: string): Promise<NinjaCopy> {
    this.buildWaiting = true;
    this.push();
    try {
      const over = this.pages().find((w) => w.isVisible()) ?? this.pages()[0];
      return await readNinjaPage(page, windowOf(over), this.options.ninjaBuilds);
    } finally {
      this.buildWaiting = false;
      windowOf(this.pages().find((w) => w.isVisible()))?.focus();
    }
  }

  private async userAgent(): Promise<string> {
    try {
      return (await this.options.context()).api.userAgent;
    } catch {
      return `poe2-price-checker/${app.getVersion()}`;
    }
  }

  private clearBuild(): Promise<TradeMarketState> {
    this.loaded = undefined;
    this.buildError = undefined;
    this.compared = undefined;
    this.shown = undefined;
    this.storedBuild = undefined;
    void writeFile(this.buildFile, '{}\n', 'utf8').catch(() => undefined);
    return this.state();
  }

  /** Takes a build in, with the changes kept with it. Throws PobBuildError when it isn't one. */
  private useBuild(loaded: LoadedBuild, source?: BuildSource, picked: string[] = [], edits: BuildEdits = {}, at?: number): void {
    const icons = loaded.icons ?? new Map<string, string>();
    const xml = applyEdits(loaded.xml, edits);
    this.loaded = {
      xml,
      own: { xml: loaded.xml },
      edits,
      undo: { gems: [], items: [] },
      rev: 0,
      label: loaded.label,
      icons,
      picked,
      ...(source ? { source } : {}),
      ...(at ? { at } : {}),
      ...readBuild(xml, loaded.label, icons, source),
    };
    this.compared = undefined;
    this.shown = undefined;
    void this.warmEngine();
  }

  // ------------------------------------------------------------ Path of Building's own numbers

  /** Has Path of Building read the build now, so the first Compare doesn't wait for it. */
  private warmEngine(): Promise<void> {
    const pob = this.options.pob;
    const loaded = this.loaded;
    if (!pob || !loaded || pob.status().state === 'missing') return Promise.resolve();
    this.engineBusy = true;
    this.engineError = undefined;
    loaded.reading = true;
    const rev = loaded.rev;
    this.push();
    return pob.load(loaded.xml).then(
      async (info) => {
        if (this.loaded !== loaded || loaded.rev !== rev) return;
        this.engineBusy = false;
        delete loaded.reading;
        const before = loaded.skills && loaded.gems ? { skills: loaded.skills, groups: loaded.gems.groups } : undefined;
        loaded.skills = skillOptions(info, (gem) => this.gemIcon(gem, loaded.icons));
        loaded.gems = this.gemsView(info, loaded.icons);
        // The skills picked stay picked where a change moved them.
        if (before) loaded.picked = movedPicks(loaded.picked, before, { skills: loaded.skills, groups: loaded.gems.groups });
        // The totals saved in the file are the build's from before the changes, and poe.ninja's files have none.
        if ((hasEdits(loaded.edits) || !Object.keys(loaded.build.stats).length) && info.totals && Object.keys(info.totals).length) useTotals(loaded, info.totals);
        if (!hasEdits(loaded.edits)) loaded.own = { xml: loaded.own.xml, skills: loaded.skills, groups: loaded.gems.groups, ...(loaded.view.vitals ? { vitals: loaded.view.vitals } : {}) };
        const ids = new Set(loaded.skills.map((s) => s.id));
        loaded.picked = [...new Set(loaded.picked.map(skillIdOf))].filter((id) => ids.has(id)).slice(0, 6);
        // The skill that does the damage: the main one in the file can be a gem that only sets off another (Projected Mirage).
        loaded.damage = await this.buildDamage(loaded);
        if (this.loaded !== loaded || loaded.rev !== rev) return;
        if (!loaded.picked.length) {
          const main = loaded.skills.find((s) => s.id === loaded.damage?.id) ?? loaded.skills.find((s) => s.main) ?? loaded.skills[0];
          if (main) loaded.picked = [main.id];
        }
        this.push();
        // A compare that waited for the build gets its numbers now, and so do the tree's edits.
        if (this.shown?.slot && this.shown.sheet?.state !== 'done') this.runSheet(this.shown);
        if (loaded.tree?.sheet?.state === 'working') this.rerunTreeSheet();
        void this.runEditSheet(loaded);
      },
      (err: unknown) => {
        if (this.loaded !== loaded || loaded.rev !== rev) return;
        this.engineBusy = false;
        this.engineError = pobMessage(err);
        log.warn('Trade market: Path of Building could not read the build', err);
        this.push();
        if (this.shown) this.sendSheet(this.shown, { state: 'failed', message: this.engineError });
      },
    );
  }

  /** The main skill group's damage a second, its hardest hitting part. Nothing when it does none, or PoB can't say. */
  private async buildDamage(loaded: LoadedState): Promise<BuildDamage | undefined> {
    const main = loaded.skills?.find((s) => s.main) ?? loaded.skills?.[0];
    const group = main && parseSkillId(main.id)?.group;
    if (!group) return undefined;
    try {
      const { targets } = await this.options.pob!.gemFits(loaded.xml, { kind: 'support', group });
      const best = targets.reduce<GemTarget | undefined>((a, b) => (!a || b.dps > a.dps ? b : a), undefined);
      if (!best || !(best.dps > 0)) return undefined;
      const id = `${best.group}:${best.skill}`;
      return { id, name: loaded.skills?.find((s) => s.id === id)?.name ?? best.name, dps: best.dps, ...(best.part ? { part: best.part } : {}) };
    } catch (err) {
      log.warn("Trade market: Path of Building couldn't say the build's damage", err);
      return undefined;
    }
  }

  /**
   * A gem's picture, as the game's skill panel shows it: the skill's own gem
   * gets its round skill icon from PoB, a support its round skill icon from
   * the app's list. A support the list doesn't know (lineage ones) gets its
   * gem art, from poe.ninja when the build came from there, else from the
   * app's own list of gem art; whichever there is otherwise.
   */
  private gemIcon(gem: PobGem, icons: Map<string, string>): string | undefined {
    const dir = this.options.pob?.status().install?.dir;
    if (dir && this.skillIcons?.dir !== dir) this.skillIcons = new SkillIcons(dir);
    const fromPob = () => (dir ? this.skillIcons?.icon(gem.icon) : undefined);
    const fromNinja = () => icons.get(`gem|${gem.name.toLowerCase()}`);
    if (gem.active) return fromPob() ?? fromNinja();
    return supportIcon(gem.name) ?? fromNinja() ?? supportGemArt(gem.name) ?? fromPob();
  }

  private retryPob(): Promise<TradeMarketState> {
    this.options.pob?.refresh();
    this.engineError = undefined;
    void this.warmEngine();
    return this.state();
  }

  /** Picks the skills Compare shows sheet DPS for, and compares again. */
  private pickSkills(raw: unknown): CompareResult | undefined {
    const loaded = this.loaded;
    if (!loaded || !Array.isArray(raw)) return undefined;
    const known = new Set((loaded.skills ?? []).map((s) => s.id));
    const ids = raw.filter((id): id is string => typeof id === 'string').map(skillIdOf);
    loaded.picked = [...new Set(ids.filter((id) => known.has(id)))].slice(0, 6);
    if (this.storedBuild) {
      this.storedBuild.picked = loaded.picked;
      this.writeBuild(this.storedBuild);
    }
    this.push();
    this.rerunTreeSheet();
    void this.runEditSheet(loaded);
    if (!this.compared || !this.shown) return undefined;
    return { ok: true, view: this.compareView(this.shown.slot) };
  }

  /** What to show for Path of Building's numbers while (or instead of) asking it. */
  private sheetStart(slot: string | undefined): SheetState {
    const engine = this.engineView();
    if (engine.state === 'missing') return { state: 'unavailable', message: 'missing' };
    if (!slot) return { state: 'unavailable', message: 'Pick the slot it goes in.' };
    if (engine.state === 'failed') return { state: 'failed', message: engine.message ?? "Path of Building didn't work." };
    return { state: 'working' };
  }

  /** Asks Path of Building for the sheet before and after the swap on show. */
  private runSheet(view: CompareView): void {
    const pob = this.options.pob;
    const loaded = this.loaded;
    const compared = this.compared;
    if (!pob || !loaded || !compared || !view.slot) return;
    if (!loaded.skills || loaded.reading) return; // warmEngine runs it once PoB has read the build.
    const skills = loaded.skills;
    const byId = new Map(skills.map((o) => [o.id, o]));
    const picks = loaded.picked.flatMap((id) => sheetPicks(byId.get(id)));
    pob
      .compare<RawSheet>(loaded.xml, { slot: view.slot, item: compared.pobText, skills: picks })
      .then((raw) => this.sendSheet(view, { state: 'done', sheet: sheetCompare(raw, skills, usesBothSets(loaded.build)) }))
      .catch((err: unknown) => {
        log.warn('Trade market: Path of Building compare failed', err);
        this.sendSheet(view, { state: 'failed', message: pobMessage(err) });
      });
  }

  private sendSheet(view: CompareView, sheet: SheetState): void {
    if (this.shown?.key !== view.key) return;
    view.sheet = sheet;
    this.broadcast(TM_IPC.compareUpdate, view);
  }

  // ------------------------------------------------------------ the build's gems and items, changed

  /** The gems of a build Path of Building read, with their pictures. */
  private gemsView(info: LoadInfo, icons: Map<string, string>): GemsView {
    const g = info.groups;
    const groups = (Array.isArray(g?.groups) ? g.groups : []).map((group): EngineGroup => ({
      ...group,
      gems: (Array.isArray(group.gems) ? group.gems : []).map((gem) => {
        const { icon: art, ...rest } = gem;
        const url = this.gemIcon({ name: gem.name, support: gem.support, active: !gem.support, ...(art ? { icon: art } : {}) }, icons);
        return url ? { ...rest, icon: url } : rest;
      }),
    }));
    const view: GemsView = { key: ++this.gemReads, groups, slotsUsed: g?.slotsUsed ?? 0 };
    if (g?.slotsMax) view.slotsMax = g.slotsMax;
    if (g?.lineageMax !== undefined) view.lineageMax = g.lineageMax;
    return view;
  }

  private editsView(loaded: LoadedState): BuildEditsView | undefined {
    const undo = { gems: loaded.undo.gems.length, items: loaded.undo.items.length };
    if (!hasEdits(loaded.edits) && !undo.gems && !undo.items) return undefined;
    const view: BuildEditsView = {
      rev: loaded.rev,
      items: { ...loaded.edits.items },
      gems: loaded.edits.gems && loaded.own.groups && loaded.gems ? gemChanges(loaded.own.groups, loaded.gems.groups) : [],
      undo,
    };
    if (loaded.reading) view.working = true;
    if (loaded.own.vitals) view.own = loaded.own.vitals;
    if (loaded.editSheet && hasEdits(loaded.edits)) view.sheet = loaded.editSheet;
    return view;
  }

  /** Has Path of Building keep the imported build's numbers while it still has it loaded (else it's loaded again for them). */
  private keepOwnNumbers(loaded: LoadedState): void {
    const pob = this.options.pob;
    if (!pob || loaded.reading || !loaded.own.skills || loaded.xml !== loaded.own.xml) return;
    const byId = new Map(loaded.own.skills.map((o) => [o.id, o]));
    void pob.snapshot(
      loaded.own.xml,
      loaded.picked.flatMap((id) => sheetPicks(byId.get(id))),
    ).catch(() => undefined);
  }

  /** The build with these changes from here on: the page, Compare, the tree and Path of Building all follow. */
  private async changeBuild(loaded: LoadedState, edits: BuildEdits): Promise<void> {
    const xml = applyEdits(loaded.own.xml, edits);
    // Read first: changes that break the build leave it as it was.
    const read = readBuild(xml, loaded.label, loaded.icons, loaded.source);
    this.keepOwnNumbers(loaded);
    Object.assign(loaded, read, { xml, edits, rev: loaded.rev + 1 });
    if (!hasEdits(edits)) delete loaded.editSheet;
    // The tree keeps its edits: its points and numbers are worked out again on the build as it is now.
    const tree = loaded.tree;
    if (tree) {
      delete tree.basePoints;
      delete tree.hintsFor;
      if (this.treeEdited(tree)) tree.sheet = { state: 'working' };
    }
    await this.warmEngine();
    if (this.loaded !== loaded) return;
    this.storeEdits(loaded);
  }

  private storeEdits(loaded: LoadedState): void {
    if (!this.storedBuild) return;
    if (hasEdits(loaded.edits)) this.storedBuild.edits = loaded.edits;
    else delete this.storedBuild.edits;
    this.storedBuild.picked = loaded.picked;
    this.writeBuild(this.storedBuild);
  }

  /** Runs a change after the ones before it; its answer is the page's new state. */
  private changing(change: (loaded: LoadedState) => Promise<string | undefined>): Promise<BuildEditResult> {
    const run = async (): Promise<BuildEditResult> => {
      const loaded = this.loaded;
      if (!loaded) return { ok: false, message: 'Load a build first.' };
      try {
        const problem = await change(loaded);
        return problem ? { ok: false, message: problem } : { ok: true, state: await this.state() };
      } catch (err) {
        log.warn('Trade market: the change to the build failed', err);
        return { ok: false, message: pobMessage(err) };
      }
    };
    const next = this.editQueue.then(run, run);
    this.editQueue = next.catch(() => undefined);
    return next;
  }

  /** Changes what the build wears (BuildEditsInput). */
  private setBuildEdits(raw: unknown): Promise<BuildEditResult> {
    const items = raw && typeof raw === 'object' ? (raw as { items?: unknown }).items : undefined;
    const change = Object.entries(items && typeof items === 'object' ? items : {}).filter(
      (e): e is [string, string | null] => isEditSlot(e[0]) && (e[1] === null || (typeof e[1] === 'string' && e[1].length < 20_000)),
    );
    if (!change.length) return Promise.resolve({ ok: false, message: 'Nothing to change.' });
    return this.changing(async (loaded) => {
      const now = loaded.edits.items;
      const next = mergeItems(now, Object.fromEntries(change));
      if (JSON.stringify(next ?? {}) === JSON.stringify(now ?? {})) return undefined;
      // Text that isn't an item would leave its slot empty without a word.
      const { parsed } = readBuild(applyEdits(loaded.own.xml, { items: next ?? {} }), loaded.label, loaded.icons);
      const unread = change.find(([slot, text]) => text?.trim() && !parsed.has(slot));
      if (unread) return `That item couldn't be read, so your ${unread[0]} is as it was.`;
      await this.changeBuild(loaded, withPart(loaded.edits, 'items', next));
      pushUndo(loaded.undo.items, now);
      this.push();
      return undefined;
    });
  }

  private undoBuildEdit(part: unknown): Promise<BuildEditResult> {
    return this.changing(async (loaded) => {
      if (part !== 'gems' && part !== 'items') return 'Nothing to undo.';
      const steps = loaded.undo[part];
      if (!steps.length) return 'Nothing to undo.';
      const step = steps[steps.length - 1];
      await this.changeBuild(loaded, part === 'gems' ? withPart(loaded.edits, 'gems', step as GemEdits | undefined) : withPart(loaded.edits, 'items', step as BuildEdits['items']));
      steps.pop();
      this.push();
      return undefined;
    });
  }

  /** Puts the build's own gems or items back (Undo brings the changes back). */
  private resetBuildEdits(part: unknown): Promise<BuildEditResult> {
    return this.changing(async (loaded) => {
      const { gems, items } = loaded.edits;
      const dropGems = !!gems && (part === 'gems' || part === 'all');
      const dropItems = !!items && (part === 'items' || part === 'all');
      if (!dropGems && !dropItems) return undefined;
      let next = loaded.edits;
      if (dropGems) next = withPart(next, 'gems', undefined);
      if (dropItems) next = withPart(next, 'items', undefined);
      await this.changeBuild(loaded, next);
      if (dropGems) pushUndo(loaded.undo.gems, gems);
      if (dropItems) pushUndo(loaded.undo.items, items);
      this.push();
      return undefined;
    });
  }

  /** One change to the gems: Path of Building makes it by its own rules, and the build is read again with it. */
  private gemEdit(raw: unknown): Promise<BuildEditResult> {
    const edit = readGemEdit(raw);
    if (!edit) return Promise.resolve({ ok: false, message: 'Nothing to change.' });
    return this.changing(async (loaded) => {
      const pob = this.options.pob;
      if (!pob || pob.status().state === 'missing') return "Changing gems needs Path of Building (PoE2): it works out every change, and the app couldn't get its copy.";
      this.keepOwnNumbers(loaded);
      const answer = await pob.gemEdit(loaded.xml, edit);
      if (this.loaded !== loaded) return 'The build changed.';
      const now = loaded.edits.gems;
      await this.changeBuild(loaded, withPart(loaded.edits, 'gems', answer));
      pushUndo(loaded.undo.gems, now);
      this.push();
      return undefined;
    });
  }

  /** Works out what the changes do: the build as imported against the build as it is now. */
  private async runEditSheet(loaded: LoadedState): Promise<void> {
    const pob = this.options.pob;
    if (!pob || !hasEdits(loaded.edits) || !loaded.skills || !loaded.gems || loaded.reading) return;
    const seq = ++this.editSheetSeq;
    const stale = () => seq !== this.editSheetSeq || this.loaded !== loaded || !!loaded.reading;
    if (loaded.editSheet?.state !== 'done') {
      loaded.editSheet = { state: 'working' };
      this.push();
    }
    try {
      if (!loaded.own.skills || !loaded.own.groups) {
        // Changes kept from last time: the imported build hasn't been read yet.
        const info = await pob.load(loaded.own.xml);
        const vitals = info.totals && buildVitals(info.totals);
        loaded.own = { xml: loaded.own.xml, skills: skillOptions(info), groups: this.gemsView(info, loaded.icons).groups, ...(vitals ? { vitals } : {}) };
        if (stale()) return;
      }
      const skills = loaded.skills;
      const was = matchSkills({ groups: loaded.own.groups!, skills: loaded.own.skills! }, { groups: loaded.gems.groups, skills });
      const byId = new Map(skills.map((o) => [o.id, o]));
      const pairs = loaded.picked.flatMap((id): SkillPair[] => {
        const option = byId.get(id);
        const before = was.get(id);
        return sheetPicks(option).map((after) => {
          const part = `${after.group}:${after.skill}:${after.statSet ?? 0}`;
          const own = before && parseSkillId(matchPart(before, option!, part));
          return own ? { before: own, after } : { after };
        });
      });
      const raw = await pob.versus<RawSheet>(loaded.own.xml, loaded.xml, pairs);
      if (stale()) return;
      const sheet = sheetCompare(raw, skills, usesBothSets(loaded.build));
      for (const s of sheet.offence) {
        const before = was.get(s.id);
        if (!before) s.fresh = true;
        else if (before.name !== s.name) s.was = before.name;
      }
      loaded.editSheet = { state: 'done', sheet };
    } catch (err) {
      if (stale()) return;
      log.warn("Trade market: Path of Building could not work out the build's changes", err);
      loaded.editSheet = { state: 'failed', message: pobMessage(err) };
    }
    this.push();
  }

  // ------------------------------------------------------------ the gem picker

  private noPob(): string | undefined {
    const pob = this.options.pob;
    // A download that failed earlier is worth another go.
    if (pob?.status().state === 'missing') pob.refresh();
    return !pob || pob.status().state === 'missing' ? "The gems come from Path of Building (PoE2), and the app couldn't get its copy." : undefined;
  }

  /** Every gem that can be picked, with its picture. */
  private async gemData(): Promise<GemDataResult> {
    const missing = this.noPob();
    if (missing) return { ok: false, message: missing };
    const pob = this.options.pob!;
    const install = pob.status().install;
    const key = `${install?.dir}|${install?.version}`;
    if (this.gemOffer?.key !== key) {
      const icons = this.loaded?.icons ?? new Map<string, string>();
      const data = pob.gemData().then(({ gems }) =>
        gems.map((g): GemData => {
          const { icon: art, ...rest } = g;
          const url = this.gemIcon({ name: g.name, support: g.support, active: !g.support, ...(art ? { icon: art } : {}) }, icons);
          return url ? { ...rest, icon: url } : rest;
        }),
      );
      this.gemOffer = { key, data };
    }
    const offer = this.gemOffer;
    try {
      return { ok: true, gems: await offer.data };
    } catch (err) {
      if (this.gemOffer === offer) this.gemOffer = undefined;
      log.warn('Trade market: Path of Building could not list the gems', err);
      return { ok: false, message: pobMessage(err) };
    }
  }

  private async gemFits(raw: unknown): Promise<GemFitsResult> {
    const loaded = this.loaded;
    const place = raw as { kind?: unknown; group?: unknown } | undefined;
    const missing = this.noPob();
    if (missing || !loaded) return { ok: false, message: missing ?? 'Load a build first.' };
    if (place?.kind !== 'skill' && !Number.isInteger(place?.group)) return { ok: false, message: "That skill isn't in the build any more." };
    try {
      const answer = await this.options.pob!.gemFits(loaded.xml, place?.kind === 'skill' ? { kind: 'skill' } : { kind: 'support', group: place!.group as number });
      return { ok: true, ...answer };
    } catch (err) {
      return { ok: false, message: pobMessage(err) };
    }
  }

  private async gemRank(raw: unknown): Promise<GemRankResult> {
    const loaded = this.loaded;
    const missing = this.noPob();
    if (missing || !loaded) return { ok: false, message: missing ?? 'Load a build first.' };
    const r = (raw ?? {}) as { group?: unknown; gem?: unknown; ids?: unknown; target?: { group?: unknown; skill?: unknown; statSet?: unknown } };
    const ids = Array.isArray(r.ids) ? r.ids.filter((id): id is string => typeof id === 'string').slice(0, 60) : [];
    const n = (v: unknown): v is number => Number.isInteger(v);
    if (!n(r.group) || !n(r.gem) || !n(r.target?.group) || !n(r.target?.skill)) return { ok: false, message: "That skill isn't in the build any more." };
    const target = { group: r.target.group, skill: r.target.skill, ...(n(r.target.statSet) ? { statSet: r.target.statSet } : {}) };
    try {
      return { ok: true, ...(await this.options.pob!.gemRank(loaded.xml, { group: r.group, gem: r.gem, ids, target })) };
    } catch (err) {
      return { ok: false, message: pobMessage(err) };
    }
  }

  private async gemTip(raw: unknown): Promise<GemTipLine[]> {
    const loaded = this.loaded;
    if (this.noPob() || !loaded) return [];
    const g = (raw ?? {}) as { id?: unknown; group?: unknown; gem?: unknown };
    const gem = typeof g.id === 'string' ? { id: g.id } : Number.isInteger(g.group) && Number.isInteger(g.gem) ? { group: g.group as number, gem: g.gem as number } : undefined;
    if (!gem) return [];
    try {
      const { lines } = await this.options.pob!.gemTip(loaded.xml, gem);
      return Array.isArray(lines) ? lines : [];
    } catch {
      return [];
    }
  }

  // ------------------------------------------------------------ the passive tree, edited

  /** The tree's edits for the build, started from its own passives. */
  private treeState(loaded: LoadedState): TreeState | undefined {
    const base = loaded.build.passives;
    if (!base) return undefined;
    loaded.tree ??= { base, jewels: {}, history: [] };
    return loaded.tree;
  }

  /** Edits kept with the build from last time. */
  private restoreTree(stored: StoredBuild['tree']): void {
    const loaded = this.loaded;
    const tree = loaded && this.treeState(loaded);
    if (!tree || !stored) return;
    const p0 = stored.passives;
    if (p0 && Array.isArray(p0.nodes) && Array.isArray(p0.weaponSet1) && Array.isArray(p0.weaponSet2) && p0.attributes && p0.variants && p0.treeVersion === tree.base.treeVersion) {
      const p = fromEnginePassives(toEnginePassives(p0), tree.base.treeVersion);
      if (!samePassives(p, tree.base)) tree.passives = p;
    }
    for (const [socket, jewel] of Object.entries(stored.jewels ?? {})) {
      if (/^\d+$/.test(socket) && typeof jewel === 'string' && this.knownJewel(jewel)) tree.jewels[socket] = jewel;
    }
  }

  private storeTree(tree: TreeState): void {
    if (!this.storedBuild) return;
    const jewels = Object.keys(tree.jewels).length ? { jewels: { ...tree.jewels } } : {};
    if (tree.passives || jewels.jewels) this.storedBuild.tree = { ...(tree.passives ? { passives: tree.passives } : {}), ...jewels };
    else delete this.storedBuild.tree;
    this.writeBuild(this.storedBuild);
  }

  private treeEdited(tree: TreeState): boolean {
    return !!tree.passives || Object.keys(tree.jewels).length > 0;
  }

  /** Tree edits, one at a time and in order: each starts from the last one's passives. */
  private treeEdit(raw: unknown): Promise<TreeEditResult> {
    const input = treeEditInput(raw);
    if (!input) return Promise.resolve({ ok: false, message: 'Nothing to do.' });
    const run = () => this.runTreeEdit(input);
    const next = this.treeQueue.then(run, run);
    this.treeQueue = next.catch(() => undefined);
    return next;
  }

  private async runTreeEdit(input: TreeEditInput): Promise<TreeEditResult> {
    const loaded = this.loaded;
    const tree = loaded && this.treeState(loaded);
    if (!loaded || !tree) return { ok: false, message: 'Load a build with its passive tree first.' };
    const pob = this.options.pob;
    if (!pob || pob.status().state === 'missing') return { ok: false, message: "Changing passives needs Path of Building (PoE2): it works out every change, and the app couldn't get its copy." };
    const step = { ...(tree.passives ? { passives: tree.passives } : {}), jewels: { ...tree.jewels } };
    const stepKey = JSON.stringify(step);
    let edit: PassivesRequest['edit'];
    delete tree.message;
    switch (input.op) {
      case 'alloc':
        edit = { op: 'alloc', node: input.node, mode: input.mode, attribute: input.attribute };
        break;
      case 'dealloc':
        edit = { op: 'dealloc', node: input.node };
        break;
      case 'attribute':
        edit = { op: 'attribute', node: input.node, attribute: input.attribute };
        break;
      case 'jewel': {
        if (input.jewel !== null && !this.knownJewel(input.jewel)) return { ok: false, message: "That jewel isn't in the stash any more." };
        placeJewel(tree.jewels, input.socket, input.jewel);
        break;
      }
      case 'undo': {
        const last = tree.history.pop();
        if (last) {
          if (last.passives) tree.passives = last.passives;
          else delete tree.passives;
          tree.jewels = last.jewels;
        }
        break;
      }
      case 'reset':
        delete tree.passives;
        tree.jewels = {};
        tree.history = [];
        break;
      case 'open':
        break;
    }
    const draftKey = () => JSON.stringify(tree.passives ?? null);
    try {
      // The build's own passives as PoB has them: PoB drops what can't be reached (a socket on its own) and adds the class
      // start, so edits are compared with that, not with the saved list.
      const ownPassives = (answer: { state: unknown; points: TreePoints }) => {
        tree.basePoints = answer.points;
        const own = fromEnginePassives(answer.state, tree.base.treeVersion);
        if (own.nodes.length) tree.base = own;
        if (tree.passives && samePassives(tree.passives, tree.base)) delete tree.passives;
      };
      if (!tree.basePoints && (tree.passives || edit)) ownPassives(await pob.passives(loaded.xml, { hints: false }));
      if (edit || tree.hintsFor !== draftKey()) {
        const answer = await pob.passives(loaded.xml, { ...(tree.passives ? { draft: toEnginePassives(tree.passives) } : {}), ...(edit ? { edit } : {}) });
        if (this.loaded !== loaded) return { ok: false, message: 'The build changed.' };
        if (!tree.passives && !edit && !tree.basePoints) ownPassives(answer);
        else if (!tree.passives && !edit) tree.basePoints = answer.points;
        if (edit) {
          const after = fromEnginePassives(answer.state, tree.base.treeVersion);
          if (edit.op === 'alloc' && answer.taken === false) tree.message = "There's no way to that passive from yours.";
          if (samePassives(after, tree.base)) delete tree.passives;
          else tree.passives = after;
        }
        tree.points = answer.points;
        if (answer.next) tree.next = answer.next;
        if (answer.depends) tree.depends = answer.depends;
        tree.promotes = answer.promotes ?? {};
        tree.hintsFor = draftKey();
      }
    } catch (err) {
      log.warn('Trade market: Path of Building could not change the passives', err);
      return { ok: false, message: pobMessage(err) };
    }
    const moved = JSON.stringify({ ...(tree.passives ? { passives: tree.passives } : {}), jewels: tree.jewels }) !== stepKey;
    if (moved && input.op !== 'undo' && input.op !== 'reset') {
      tree.history.push(step);
      if (tree.history.length > TREE_UNDO_MAX) tree.history.shift();
    }
    if (moved) this.storeTree(tree);
    const seq = ++this.treeSeq;
    if (moved || (this.treeEdited(tree) && !tree.sheet)) this.startTreeSheet(loaded, tree, seq);
    if (!this.treeEdited(tree)) delete tree.sheet;
    return { ok: true, view: this.treeView(tree, seq) };
  }

  /** The tree's numbers again (the skills picked changed, or PoB has just read the build). */
  private rerunTreeSheet(): void {
    const loaded = this.loaded;
    const tree = loaded?.tree;
    if (!loaded || !tree || !this.treeEdited(tree)) return;
    const seq = ++this.treeSeq;
    this.startTreeSheet(loaded, tree, seq);
    this.broadcast(TM_IPC.treeUpdate, this.treeView(tree, seq));
  }

  /** Asks Path of Building what the edits do, after any edits still waiting (a newer edit asks again). */
  private startTreeSheet(loaded: LoadedState, tree: TreeState, seq: number): void {
    const pob = this.options.pob;
    if (!pob || !this.treeEdited(tree)) return;
    tree.sheet = { state: 'working' };
    const run = async () => {
      if (seq !== this.treeSeq || this.loaded !== loaded) return;
      if ((!loaded.skills || loaded.reading) && !this.engineError) return; // warmEngine runs it once PoB has read the build.
      const skills = loaded.skills ?? [];
      const byId = new Map(skills.map((o) => [o.id, o]));
      const picks = loaded.picked.flatMap((id) => sheetPicks(byId.get(id)));
      try {
        const answer = await pob.passives(loaded.xml, {
          ...(tree.passives ? { draft: toEnginePassives(tree.passives) } : {}),
          hints: false,
          calc: true,
          skills: picks,
          jewels: this.jewelTexts(tree),
        });
        if (seq !== this.treeSeq || this.loaded !== loaded) return;
        tree.sheet = { state: 'done', sheet: sheetCompare(answer.sheet as RawSheet, skills, usesBothSets(loaded.build)) };
      } catch (err) {
        if (seq !== this.treeSeq || this.loaded !== loaded) return;
        log.warn('Trade market: Path of Building could not work out the passive edits', err);
        tree.sheet = { state: 'failed', message: pobMessage(err) };
      }
      this.broadcast(TM_IPC.treeUpdate, this.treeView(tree, seq));
    };
    const next = this.treeQueue.then(run, run);
    this.treeQueue = next.catch(() => undefined);
  }

  /** The jewels placed, as text for Path of Building ('' leaves a socket empty). */
  private jewelTexts(tree: TreeState): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [socket, id] of Object.entries(tree.jewels)) {
      const from = buildJewelSocket(id);
      if (id === '') out[socket] = '';
      else if (from !== undefined) {
        const raw = this.buildJewelSlot(from)?.item.raw;
        if (raw) out[socket] = raw;
      } else {
        const j = this.data.jewels.find((x) => x.id === id);
        if (j) out[socket] = j.text;
      }
    }
    return out;
  }

  /** The build's jewel in socket N. */
  private buildJewelSlot(socket: number) {
    return this.loaded?.build.slots.find((s) => s.slot === `Jewel ${socket}`);
  }

  /** A jewel a socket can be given: '' (none), one in the stash, or one of the build's ("build:N"). */
  private knownJewel(ref: string): boolean {
    const from = buildJewelSocket(ref);
    if (from !== undefined) return !!this.buildJewelSlot(from);
    return ref === '' || this.data.jewels.some((j) => j.id === ref);
  }

  private treeView(tree: TreeState, seq: number): TreeEditView {
    const view: TreeEditView = {
      seq,
      base: tree.base,
      passives: tree.passives ?? tree.base,
      edited: this.treeEdited(tree),
      jewels: { ...tree.jewels },
      undo: tree.history.length,
    };
    if (tree.basePoints) view.basePoints = tree.basePoints;
    if (tree.points) view.points = tree.points;
    if (tree.next) view.next = tree.next;
    if (tree.depends) view.depends = tree.depends;
    if (tree.promotes) view.promotes = tree.promotes;
    if (tree.sheet && view.edited) view.sheet = tree.sheet;
    if (tree.message) view.message = tree.message;
    return view;
  }

  // ------------------------------------------------------------ the jewel stash

  /** Keeps a jewel to try in the tree's sockets: one of the build's, pasted, or the item in Compare. */
  private stashJewel(raw: unknown): Promise<StashResult> | StashResult {
    const input = stashInput(raw);
    if (!input) return { ok: false, message: 'Nothing to keep.' };
    let text: string;
    let item: ParsedItem;
    let icon: string | undefined;
    let from: StashJewel['from'];
    try {
      if (input.source === 'socket') {
        const slot = this.loaded?.build.slots.find((s) => s.slot === `Jewel ${input.socket}`);
        const parsed = slot && this.loaded?.parsed.get(slot.slot);
        if (!slot || !parsed) return { ok: false, message: 'There is no jewel in that socket.' };
        text = slot.item.raw;
        item = parsed;
        icon = slot.item.icon;
        from = 'build';
      } else if (input.source === 'compared') {
        if (!this.compared) return { ok: false, message: 'Pick an item to compare first.' };
        text = this.compared.pobText;
        item = this.compared.item;
        icon = this.compared.card.icon;
        from = this.compared.listingId || this.compared.fromPin ? 'trade' : 'paste';
      } else {
        text = input.text.trim();
        if (!text) return { ok: false, message: 'Copy a jewel first (Ctrl+C over it in game), then paste it.' };
        item = readItemText(text);
        from = input.source === 'made' ? 'made' : 'paste';
      }
    } catch (err) {
      return { ok: false, message: `That jewel couldn't be read (${message(err)}).` };
    }
    if (!/Jewels?$/.test(item.itemClass)) return { ok: false, message: `That's ${item.name ?? item.baseType}, not a jewel: only jewels go in the stash.` };
    const same = this.data.jewels.find((j) => j.text.trim() === text.trim());
    if (same) return this.state().then((state) => ({ ok: true, state, id: same.id }));
    const jewel: StashJewel = { id: randomUUID(), text, card: itemCard(item, icon), from, added: Date.now() };
    this.data.jewels = [jewel, ...this.data.jewels].slice(0, STASH_MAX);
    this.persist();
    this.push();
    return this.state().then((state) => ({ ok: true, state, id: jewel.id }));
  }

  // ------------------------------------------------------------ the jewel maker

  /** What the jewel maker offers, read from Path of Building once per copy of PoB. */
  private async jewelData(): Promise<JewelDataResult> {
    const pob = this.options.pob;
    // A download that failed earlier is worth another go.
    if (pob?.status().state === 'missing') pob.refresh();
    const status = pob?.status();
    if (!pob || !status || status.state === 'missing') return { ok: false, message: 'missing' };
    const key = status.install?.dir ?? '';
    if (this.jewelOffer?.key !== key) {
      const offer = { key, data: pob.jewelData().then(readJewelData) };
      this.jewelOffer = offer;
      offer.data.catch(() => {
        if (this.jewelOffer === offer) this.jewelOffer = undefined;
      });
    }
    try {
      return { ok: true, data: await this.jewelOffer!.data };
    } catch (err) {
      log.warn('Trade market: Path of Building could not give the jewel maker its data', err);
      return { ok: false, message: pobMessage(err) };
    }
  }

  /** A made jewel: its card, and Path of Building's reading of its lines (which ones count in its numbers). */
  private async jewelCheck(raw: unknown): Promise<JewelCheckResult> {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 50_000) return { ok: false, message: 'Nothing to check.' };
    let card: ItemCard;
    try {
      const item = readItemText(raw);
      if (!/Jewels?$/.test(item.itemClass)) return { ok: false, message: "That isn't a jewel." };
      card = itemCard(item);
    } catch (err) {
      return { ok: false, message: `That jewel couldn't be read (${message(err)}).` };
    }
    const pob = this.options.pob;
    if (!pob || pob.status().state === 'missing') return { ok: true, card };
    try {
      return { ok: true, card, check: await pob.jewelCheck(raw) };
    } catch (err) {
      return { ok: true, card, message: pobMessage(err) };
    }
  }

  // ------------------------------------------------------------ the item maker

  /** What the item maker offers (item-maker.lua's itemData), read from Path of Building once per copy of PoB. */
  private async itemData(): Promise<ItemDataResult> {
    const pob = this.options.pob;
    // A download that failed earlier is worth another go.
    if (pob?.status().state === 'missing') pob.refresh();
    if (!this.itemSource || !pob || pob.status().state === 'missing') return { ok: false, message: 'missing' };
    try {
      return { ok: true, data: await this.itemSource.data() };
    } catch (err) {
      log.warn('Trade market: Path of Building could not give the item maker its data', err);
      return { ok: false, message: pobMessage(err) };
    }
  }

  /** An item as Path of Building reads it, and its card. */
  private async itemCheck(raw: unknown): Promise<ItemCheckResult> {
    if (!this.itemSource) return { ok: false, message: 'missing' };
    if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_ITEM_TEXT) return { ok: false, message: 'Nothing to check.' };
    try {
      const check = await this.itemSource.check(raw);
      const itemClass = await this.itemSource.itemClass(check.baseId);
      // Like the build's own items: poe.ninja's say nothing about kinds of modifier.
      const tagged = !this.loaded || this.loaded.own.xml.includes('{tags:');
      return { ok: true, check, card: checkedCard(textCard(check.text), check, itemClass), wear: tagged ? check.text : untaggedText(check) };
    } catch (err) {
      return { ok: false, message: pobMessage(err) };
    }
  }

  private async itemKnown(raw: unknown): Promise<boolean[]> {
    const lines = Array.isArray(raw) ? raw.filter((l): l is string => typeof l === 'string').slice(0, 2000) : [];
    if (!lines.length || !this.options.pob) return [];
    return this.options.pob.itemKnown(lines).then((r) => r.known, () => []);
  }

  /** An item to edit: what's worn in a slot now, one from My items, or pasted text, as Path of Building writes it. */
  private async itemFrom(raw: unknown): Promise<ItemFromResult> {
    const from = raw as { source?: unknown; slot?: unknown; id?: unknown; text?: unknown } | undefined;
    let text: string | undefined;
    let slot: string | undefined;
    if (from?.source === 'slot') {
      const worn = this.loaded?.build.slots.find((s) => s.slot === from.slot);
      if (!worn) return { ok: false, message: 'There is no item in that slot.' };
      text = worn.item.raw;
      slot = worn.slot;
    } else if (from?.source === 'made') {
      text = this.data.items.find((i) => i.id === from.id)?.text;
      if (!text) return { ok: false, message: "That item isn't in My items any more." };
    } else if (from?.source === 'text' && typeof from.text === 'string') {
      text = from.text.trim();
      if (!text) return { ok: false, message: 'Copy an item first (Ctrl+C over it in game), then paste it.' };
    }
    if (!text || text.length > MAX_ITEM_TEXT || !this.itemSource) return { ok: false, message: this.itemSource ? 'Nothing to edit.' : 'missing' };
    try {
      if (/Jewels?$/.test(readItemText(text).itemClass)) return { ok: false, jewel: true, message: "That's a jewel: the jewel maker on the Passive tree tab makes those." };
    } catch {
      return { ok: false, message: "That doesn't look like an item. Copy one in game (Ctrl+C over it) or in Path of Building." };
    }
    try {
      const check = await this.itemSource.check(text);
      return { ok: true, text: check.text, baseId: check.baseId, ...(slot ? { slot } : {}) };
    } catch (err) {
      return { ok: false, message: pobMessage(err) };
    }
  }

  /** Path of Building's sheet for the build with an item in a slot (and the other hand emptied for it), against what it wears now. */
  private async itemSheet(text: unknown, slot: unknown, emptied?: unknown): Promise<SheetState> {
    const pob = this.options.pob;
    const loaded = this.loaded;
    const engine = this.engineView();
    if (!pob || engine.state === 'missing') return { state: 'unavailable', message: 'missing' };
    if (!loaded || typeof text !== 'string' || text.length > MAX_ITEM_TEXT || typeof slot !== 'string') return { state: 'unavailable', message: 'Load a build to see what it changes.' };
    if (engine.state === 'failed') return { state: 'failed', message: engine.message ?? "Path of Building didn't work." };
    // Still reading the build: the page asks again once it has its skills.
    if (!loaded.skills) return { state: 'working' };
    const skills = loaded.skills;
    const byId = new Map(skills.map((o) => [o.id, o]));
    try {
      const picks = loaded.picked.flatMap((id) => sheetPicks(byId.get(id)));
      const raw = await (typeof emptied === 'string' && isEditSlot(slot) && isEditSlot(emptied)
        ? pob.versus<RawSheet>(loaded.xml, applyEdits(loaded.xml, { items: { [slot]: text, [emptied]: '' } }), picks.map((p) => ({ before: p, after: p })))
        : pob.compare<RawSheet>(loaded.xml, { slot, item: text, skills: picks }));
      return { state: 'done', sheet: sheetCompare(raw, skills, usesBothSets(loaded.build)) };
    } catch (err) {
      log.warn('Trade market: Path of Building could not compare a made item', err);
      return { state: 'failed', message: pobMessage(err) };
    }
  }

  /** Keeps an item under My items, or saves over one kept before. */
  private async stashItem(raw: unknown): Promise<StashResult> {
    const input = raw as { text?: unknown; id?: unknown } | undefined;
    const checked = await this.itemCheck(input?.text);
    if (!checked.ok) return { ok: false, message: checked.message === 'missing' ? 'Path of Building is needed to keep an item.' : checked.message };
    const { text } = checked.check;
    const old = this.data.items.find((i) => i.id === input?.id) ?? this.data.items.find((i) => i.text === text);
    const item: MadeItemView = { id: old?.id ?? randomUUID(), card: checked.card, text, added: Date.now() };
    this.data.items = [item, ...this.data.items.filter((i) => i.id !== item.id)].slice(0, MADE_MAX);
    this.persist();
    this.push();
    return { ok: true, state: await this.state(), id: item.id };
  }

  private unstashItem(id: unknown): Promise<TradeMarketState> {
    const before = this.data.items.length;
    this.data.items = this.data.items.filter((i) => i.id !== id);
    if (this.data.items.length !== before) {
      this.persist();
      this.push();
    }
    return this.state();
  }

  private unstashJewel(id: unknown): Promise<TradeMarketState> {
    const before = this.data.jewels.length;
    this.data.jewels = this.data.jewels.filter((j) => j.id !== id);
    if (this.data.jewels.length !== before) {
      this.persist();
      // A socket that had it goes back to the build's own jewel.
      const tree = this.loaded?.tree;
      if (tree) {
        let moved = false;
        for (const [socket, j] of Object.entries(tree.jewels)) {
          if (j === id) {
            delete tree.jewels[socket];
            moved = true;
          }
        }
        if (moved) {
          this.storeTree(tree);
          if (this.treeEdited(tree)) this.rerunTreeSheet();
          else {
            delete tree.sheet;
            this.broadcast(TM_IPC.treeUpdate, this.treeView(tree, ++this.treeSeq));
          }
        }
      }
    }
    return this.state();
  }

  private get buildFile(): string {
    return join(this.dataDir, 'trade-market-build.json');
  }

  private storeBuild(loaded: LoadedBuild, source: BuildSource, at: number): void {
    // Pasted XML can be big and holds nothing a reload needs: keep links, codes and file paths only.
    const keep = source.kind === 'file' || source.text.length < 64 * 1024 ? source : undefined;
    const stored: StoredBuild = { xml: loaded.xml, label: loaded.label, at, ...(loaded.icons ? { icons: [...loaded.icons] } : {}), ...(keep ? { source: keep } : {}) };
    this.storedBuild = stored;
    this.writeBuild(stored);
  }

  private writeBuild(stored: StoredBuild): void {
    void writeFile(this.buildFile, JSON.stringify(stored), 'utf8').catch((err) => log.warn('Trade market: could not keep the build', err));
  }

  private restoreBuild(): void {
    try {
      const stored = JSON.parse(readFileSync(this.buildFile, 'utf8')) as Partial<StoredBuild>;
      if (typeof stored.xml !== 'string' || typeof stored.label !== 'string') return;
      const icons = new Map(Array.isArray(stored.icons) ? stored.icons.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') : []);
      const picked = Array.isArray(stored.picked) ? stored.picked.filter((id): id is string => typeof id === 'string') : [];
      this.storedBuild = stored as StoredBuild;
      const edits = readEdits(stored.edits);
      const at = typeof stored.at === 'number' ? stored.at : undefined;
      try {
        this.useBuild({ xml: stored.xml, label: stored.label, icons }, buildSource(stored.source), picked, edits, at);
      } catch (err) {
        if (!hasEdits(edits)) throw err;
        log.warn('Trade market: the changes kept with the build could not be used', err);
        this.useBuild({ xml: stored.xml, label: stored.label, icons }, buildSource(stored.source), picked, {}, at);
      }
      this.restoreTree(stored.tree);
    } catch {
      // No build kept yet.
    }
  }

  // ------------------------------------------------------------ items like this

  private async similar(slot: unknown, strictness: unknown): Promise<UrlResult> {
    const item = typeof slot === 'string' ? this.loaded?.parsed.get(slot) : undefined;
    if (!item) return { ok: false, message: 'That slot is empty.' };
    const level: Strictness = strictness === 'close' || strictness === 'better' ? strictness : 'same';
    try {
      const pricing = level === 'close' ? { statMinPercent: 80, exactMins: false } : { statMinPercent: 100, exactMins: true };
      const draft = await this.options.checker().draft(item, pricing);
      if (draft.kind !== 'search') return { ok: false, message: 'That item trades on the currency exchange, not as a listing.' };
      if (level === 'better') raiseMins(draft, 1.1);
      const query = buildSearchQuery(draft);
      const ctx = await this.options.context();
      return { ok: true, url: reopenUrl(this.baseUrl, this.realm, this.pageLeague ?? ctx.league, 'search', query as unknown as Record<string, unknown>) };
    } catch (err) {
      log.warn('Trade market: no search for that item', err);
      return { ok: false, message: `Couldn't make a search for it (${message(err)}).` };
    }
  }

  // ------------------------------------------------------------ compare

  private async compare(input: unknown): Promise<CompareResult> {
    const what = compareInput(input);
    if (!what) return { ok: false, message: 'Nothing to compare.' };
    let item: ParsedItem;
    let icon: string | undefined;
    let sockets: ItemSocket[] | undefined;
    let origin: string;
    let pobText: string;
    let from: Pick<Compared, 'listingId' | 'listing' | 'search' | 'league' | 'fromPin'> = {};
    try {
      if (what.source === 'listing') {
        const listing = await this.listing(what.id);
        if (!listing) return { ok: false, message: "That listing isn't loaded any more. Run the search again." };
        const text = listingText(listing.item);
        if (!text) return { ok: false, message: "That listing isn't an item that can be compared." };
        item = parseItem(text);
        pobText = text;
        icon = itemIcon(listing.item);
        sockets = listingSockets(listing.item);
        const price = listingPrice(listing.listing);
        origin = price ? `Listed for ${price}` : 'Listed item';
        from = { listingId: what.id, listing: listing.listing, ...this.searchOnShow() };
      } else if (what.source === 'pin') {
        const pin = this.data.pins.find((p) => p.id === what.id);
        if (!pin) return { ok: false, message: 'That pin is gone.' };
        item = readItemText(pin.text);
        pobText = pin.text;
        icon = pin.card.icon;
        sockets = pin.card.sockets;
        origin = pin.price ? `Pinned, listed for ${pin.price}` : 'Pinned item';
        from = { fromPin: pin.id };
      } else {
        const text = what.text.trim();
        if (!text) return { ok: false, message: 'Paste an item first (Ctrl+C over it in game, or Copy in Path of Building).' };
        item = readItemText(text);
        pobText = text;
        origin = 'Pasted item';
      }
    } catch (err) {
      return { ok: false, message: `That item couldn't be read (${message(err)}).` };
    }
    this.compared = { item, card: itemCard(item, icon, sockets ?? itemSockets(item, pobText)), origin, pobText, seq: ++this.compareSeq, ...from };
    if (!this.loaded) return { ok: false, needsBuild: true, message: 'Load your build to compare items with it.' };
    const slot = guessSlot(item, this.loaded.build);
    return { ok: true, view: this.compareView(slot) };
  }

  private compareSlot(slot: unknown): CompareResult {
    if (!this.compared) return { ok: false, message: 'Pick an item to compare first.' };
    if (!this.loaded) return { ok: false, needsBuild: true, message: 'Load your build to compare items with it.' };
    if (typeof slot !== 'string' || !this.slotChoices().includes(slot)) return { ok: false, message: "That item can't go in that slot." };
    return { ok: true, view: this.compareView(slot) };
  }

  /** Slots the last compared item can go in; any slot when its kind isn't known. */
  private slotChoices(): string[] {
    if (!this.compared || !this.loaded) return [];
    const fits = slotsFor(this.compared.item.itemClass, this.loaded.build);
    if (fits.length) return fits;
    return [...new Set([...this.loaded.build.slots.map((s) => s.slot), ...GEAR_SLOTS])];
  }

  private compareView(slot: string | undefined): CompareView {
    const compared = this.compared!;
    const loaded = this.loaded!;
    const slots = this.slotChoices();
    const view: CompareView = { key: `${compared.seq}:${slot ?? ''}:${loaded.picked.join(',')}:${loaded.rev}`, item: compared.card, origin: compared.origin, slots };
    const pin = this.comparedPin();
    if (pin) view.pinId = pin.id;
    this.shown = view;
    view.sheet = this.sheetStart(slot);
    if (!slot) return view;
    view.slot = slot;
    const before = loaded.parsed.get(slot);
    const shown = loaded.view.slots.find((s) => s.slot === slot);
    if (shown) view.replaces = shown.item;
    const diff = diffItems(before, compared.item);
    view.diff = diff;
    view.effect = buildEffect(loaded.build, diff);
    if (view.sheet.state === 'working') this.runSheet(view);
    return view;
  }

  /** A listing the trade view showed, or (when it scrolled out of memory) fetched again for the search on show. */
  private async listing(id: string): Promise<{ item: unknown; listing: unknown } | undefined> {
    const cached = this.listings.get(id) as { item?: unknown; listing?: unknown } | undefined;
    if (cached?.item) return { item: cached.item, listing: cached.listing };
    const searchId = this.current?.id;
    if (!searchId) return undefined;
    const ctx = await this.options.context();
    const [fetched] = await ctx.api.fetch(searchId, [id]);
    if (!fetched) return undefined;
    this.onListings([fetched]);
    return { item: fetched.item, listing: fetched.listing };
  }

  // ------------------------------------------------------------ pins

  /** The search on show and its league, for what's pinned from it. */
  private searchOnShow(): { search?: { kind: TradeKind; body: Record<string, unknown> }; league?: string } {
    const current = this.current;
    const record = current && this.data.history.find((r) => r.key === current.key && r.league === current.league);
    return {
      ...(record ? { search: { kind: record.kind, body: record.body } } : {}),
      ...(current?.league ?? this.pageLeague ? { league: current?.league ?? this.pageLeague } : {}),
    };
  }

  /** The pin of the item in Compare, if it's pinned. */
  private comparedPin(): Pin<ItemCard> | undefined {
    const c = this.compared;
    if (!c) return undefined;
    if (c.fromPin) return this.data.pins.find((p) => p.id === c.fromPin);
    return this.data.pins.find((p) => samePin(p, { text: c.pobText, ...(c.listingId ? { listingId: c.listingId } : {}) }));
  }

  private async pin(raw: unknown): Promise<PinResult> {
    const input = pinInput(raw);
    if (!input) return { ok: false, message: 'Nothing to pin.' };
    let pin: Pin<ItemCard>;
    try {
      if (input.source === 'listing') {
        const listing = await this.listing(input.id);
        if (!listing) return { ok: false, message: "That listing isn't loaded any more. Run the search again." };
        const made = this.listingPin({ id: input.id, item: listing.item, listing: listing.listing }, this.searchOnShow());
        if (typeof made === 'string') return { ok: false, message: made };
        pin = made;
      } else {
        const c = this.compared;
        if (!c) return { ok: false, message: 'Pick an item to compare first.' };
        const already = this.comparedPin();
        if (already) return { ok: true, state: await this.state(), pinned: already.id };
        if (c.listingId && c.listing !== undefined) {
          const made = this.listingPin(
            { id: c.listingId, item: undefined, listing: c.listing },
            { ...(c.search ? { search: c.search } : {}), ...(c.league ? { league: c.league } : {}) },
            { text: c.pobText, card: c.card, item: c.item },
          );
          if (typeof made === 'string') return { ok: false, message: made };
          pin = made;
        } else {
          pin = { id: randomUUID(), text: c.pobText, card: c.card, base: c.item.baseType, ...(c.item.name ? { name: c.item.name } : {}), pinnedAt: Date.now() };
        }
      }
    } catch (err) {
      return { ok: false, message: `That item couldn't be read (${message(err)}).` };
    }
    this.data.pins = addPin(this.data.pins, pin);
    this.persist();
    const pinned = this.data.pins[0]!.id;
    this.pushCompare();
    return { ok: true, state: await this.state(), pinned };
  }

  /**
   * A pin of a trade listing (a /fetch result). `known` is the item already
   * read (the item in Compare); a reason when the listing isn't an item.
   */
  private listingPin(
    fetched: { id: string; item: unknown; listing: unknown },
    where: { search?: { kind: TradeKind; body: Record<string, unknown> }; league?: string },
    known?: { text: string; card: ItemCard; item: ParsedItem },
  ): Pin<ItemCard> | string {
    let text = known?.text;
    let card = known?.card;
    let item = known?.item;
    if (!text || !card || !item) {
      text = listingText(fetched.item);
      if (!text) return "That listing isn't an item that can be pinned.";
      item = parseItem(text);
      card = itemCard(item, itemIcon(fetched.item), listingSockets(fetched.item));
    }
    return {
      id: randomUUID(),
      listingId: fetched.id,
      text,
      card,
      base: item.baseType,
      ...(item.name ? { name: item.name } : {}),
      ...listingFacts(fetched.listing),
      ...(where.league ? { league: where.league } : {}),
      ...(where.search ? { search: where.search } : {}),
      pinnedAt: Date.now(),
    };
  }

  private unpin(id: unknown): Promise<TradeMarketState> {
    const before = this.data.pins.length;
    this.data.pins = this.data.pins.filter((p) => p.id !== id);
    if (this.data.pins.length !== before) {
      this.persist();
      this.pushCompare();
    }
    return this.state();
  }

  private async openPin(id: unknown): Promise<UrlResult> {
    const pin = this.data.pins.find((p) => p.id === id);
    if (!pin) return { ok: false, message: 'That pin is gone.' };
    const search = pinSearch(pin);
    if (!search) return { ok: false, message: 'There is nothing to search the trade site for with this one.' };
    if (pin.unseen) {
      delete pin.unseen;
      this.persist();
    }
    await this.knowSite();
    let league = pin.league ?? this.pageLeague;
    if (!league) league = await this.options.context().then((c) => c.league, () => 'Standard');
    return { ok: true, url: reopenUrl(this.baseUrl, this.realm, league, search.kind, search.body) };
  }

  private seenPins(): Promise<TradeMarketState> {
    let changed = false;
    for (const p of this.data.pins) {
      if (p.unseen) {
        delete p.unseen;
        changed = true;
      }
    }
    if (changed) this.persist();
    return this.state();
  }

  /** The compare on show again, with its Pin button's state (nothing else changed). */
  private pushCompare(): void {
    const shown = this.shown;
    if (!shown) return;
    const pinId = this.comparedPin()?.id;
    if (shown.pinId === pinId) return;
    if (pinId) shown.pinId = pinId;
    else delete shown.pinId;
    this.broadcast(TM_IPC.compareUpdate, shown);
  }

  // ------------------------------------------------------------ the inbox

  /**
   * Takes in a drop from the inbox folder: its searches go at the top of the
   * history (marked with who sent them, and unseen until opened), its
   * listings and items are pinned.
   */
  private async takeDrop(raw: unknown, file: string): Promise<InboxResult> {
    await this.knowSite();
    const drop = readDrop(raw, this.baseUrl);
    const problems = [...drop.problems];
    const added: string[] = [];
    let tradeLeague: string | undefined;
    const leagueFor = async (league: string | undefined): Promise<string> =>
      league ?? (tradeLeague ??= await this.options.context().then((c) => c.league, () => this.pageLeague ?? 'Standard'));
    const lookups = drop.searches.length ? await this.lookups() : {};
    const now = Date.now();

    // Added last to first, so the drop's first search ends on top.
    const searchLines: string[] = [];
    for (const [i, s] of [...drop.searches.entries()].reverse()) {
      const league = await leagueFor(s.league);
      const described = describeSearch(s.kind, s.body, lookups);
      const title = s.title ?? described.title;
      const details = s.title && s.title !== described.title ? [described.title, ...described.details] : described.details;
      const key = searchKey(s.kind, s.body);
      this.data.history = addSent(this.data.history, { key, kind: s.kind, league, body: s.body, title, details, at: now - i, from: drop.from, ...(s.note ? { note: s.note } : {}) });
      let saved = '';
      if (s.save) {
        if (this.data.saved.some((x) => x.key === key)) saved = ', already saved';
        else if (this.data.saved.length >= SAVED_MAX) problems.push(`"${title}" wasn't saved: Saved is full (${SAVED_MAX}).`);
        else {
          this.data.saved = [
            { id: randomUUID(), name: uniqueName(title, this.data.saved), key, kind: s.kind, league, body: s.body, title, details, savedAt: now },
            ...this.data.saved,
          ];
          saved = ', saved';
        }
      }
      searchLines.unshift(`Search: ${title} (${league})${saved}`);
    }

    const pinLines: string[] = [];
    for (const [i, p] of [...drop.pins.entries()].reverse()) {
      const made = await this.sentPin(p, drop.from, now - i, leagueFor);
      if (typeof made === 'string') {
        problems.push(`Pin ${i + 1}: ${made}`);
        continue;
      }
      this.data.pins = addPin(this.data.pins, made);
      pinLines.unshift(`Pin: ${made.name ?? made.base}${made.price ? `, ${made.price}` : ''}`);
    }
    added.push(...searchLines, ...pinLines);

    if (added.length) {
      this.persist();
      this.push();
      this.pushCompare();
      const news: InboxNews = { from: drop.from, searches: searchLines.length, pins: pinLines.length };
      const shown = this.win && !this.win.isDestroyed() && this.win.isVisible() && this.win.isFocused();
      if (this.win && !this.win.isDestroyed()) this.win.webContents.send(TM_IPC.inbox, news);
      if (!shown) this.options.notify?.(`${drop.from} sent you ${newsText(news)}`, 'Open the Trade market to see them.', () => this.open());
    }
    log.info(`Trade market: inbox ${file} from ${drop.from}: ${added.length} added, ${problems.length} problem(s)`);
    return { ok: added.length > 0 && problems.length === 0, added, problems };
  }

  /** A pin from a drop; a reason when it can't be one. */
  private async sentPin(p: SentPin, from: string, at: number, leagueFor: (league: string | undefined) => Promise<string>): Promise<Pin<ItemCard> | string> {
    const league = await leagueFor(p.league);
    const where = { league, ...(p.search ? { search: { kind: p.search.kind, body: p.search.body } } : {}) };
    let pin: Pin<ItemCard>;
    try {
      if (p.listing) {
        const made = this.listingPin(p.listing, where);
        if (typeof made === 'string') return made;
        pin = made;
      } else {
        const text = p.text ?? '';
        const item = readItemText(text);
        pin = { id: randomUUID(), text, card: itemCard(item, undefined, itemSockets(item, text)), base: item.baseType, ...(item.name ? { name: item.name } : {}), ...(p.price ? { price: p.price } : {}), ...where, pinnedAt: at };
      }
    } catch (err) {
      return `the item couldn't be read (${message(err)}).`;
    }
    pin.pinnedAt = at;
    pin.from = from;
    pin.unseen = true;
    if (p.note) pin.note = p.note;
    return pin;
  }

  // ------------------------------------------------------------ storage

  private get storeFile(): string {
    return join(this.dataDir, 'trade-market.json');
  }

  private readStore(): Stored {
    try {
      const raw = JSON.parse(readFileSync(this.storeFile, 'utf8')) as Partial<Stored>;
      return {
        history: Array.isArray(raw.history) ? raw.history.filter(isRecord) : [],
        saved: Array.isArray(raw.saved) ? raw.saved.filter(isSaved) : [],
        pins: Array.isArray(raw.pins) ? raw.pins.filter(isPin).map(withSockets) : [],
        jewels: Array.isArray(raw.jewels) ? raw.jewels.filter(isStashJewel).slice(0, STASH_MAX) : [],
        items: Array.isArray(raw.items) ? raw.items.filter(isMadeItem).slice(0, MADE_MAX).map(withSockets) : [],
      };
    } catch {
      return { history: [], saved: [], pins: [], jewels: [], items: [] };
    }
  }

  /** Writes the store, one write after another. */
  private persist(): void {
    const text = JSON.stringify(this.data) + '\n';
    this.writing = this.writing.then(() => writeFile(this.storeFile, text, 'utf8')).catch((err) => log.warn('Trade market: could not save history', err));
  }
}

// ------------------------------------------------------------ helpers

/** An item copied from the game or from Path of Building. Text with no "Item Class:" line (typed, or from elsewhere) gets its class from its base. */
function readItemText(text: string): ParsedItem {
  const item = parseItem(isPobItemText(text) ? pobItemText(text) : text);
  if (!item.itemClass) item.itemClass = baseClass(item.baseType) ?? '';
  return item;
}

/** Pages the build wizard links to: poe.ninja's builds, pobb.in and Path of Building (PoE2)'s download page. */
function isHelpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    if (u.hostname === 'poe.ninja' || u.hostname === 'pobb.in') return true;
    return u.hostname === 'github.com' && u.pathname.startsWith('/PathOfBuildingCommunity/');
  } catch {
    return false;
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildSource(raw: unknown): BuildSource | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { kind?: unknown; file?: unknown; text?: unknown };
  if (r.kind === 'file' && typeof r.file === 'string' && r.file) return { kind: 'file', file: r.file };
  if (r.kind === 'text' && typeof r.text === 'string' && r.text.length < 2_000_000) return { kind: 'text', text: r.text };
  return undefined;
}

function compareInput(raw: unknown): CompareInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { source?: unknown; id?: unknown; text?: unknown };
  if (r.source === 'listing' && typeof r.id === 'string' && /^[\w-]{1,128}$/.test(r.id)) return { source: 'listing', id: r.id };
  if (r.source === 'text' && typeof r.text === 'string' && r.text.length < 50_000) return { source: 'text', text: r.text };
  if (r.source === 'pin' && typeof r.id === 'string' && r.id) return { source: 'pin', id: r.id };
  return undefined;
}

function treeEditInput(raw: unknown): TreeEditInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { op?: unknown; node?: unknown; mode?: unknown; attribute?: unknown; socket?: unknown; jewel?: unknown };
  const node = typeof r.node === 'number' && Number.isInteger(r.node) && r.node > 0 ? r.node : undefined;
  const attribute = r.attribute === 'dex' || r.attribute === 'int' ? r.attribute : 'str';
  switch (r.op) {
    case 'open':
    case 'undo':
    case 'reset':
      return { op: r.op };
    case 'alloc':
      return node ? { op: 'alloc', node, mode: r.mode === 1 || r.mode === 2 ? r.mode : 0, attribute } : undefined;
    case 'dealloc':
      return node ? { op: 'dealloc', node } : undefined;
    case 'attribute':
      return node ? { op: 'attribute', node, attribute } : undefined;
    case 'jewel': {
      const socket = typeof r.socket === 'number' && Number.isInteger(r.socket) && r.socket > 0 ? r.socket : undefined;
      const jewel = r.jewel === null || typeof r.jewel === 'string' ? r.jewel : undefined;
      return socket && jewel !== undefined ? { op: 'jewel', socket, jewel } : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Puts a jewel in a socket (null: the socket's own back; '': none; a stash id; "build:N"). One of the build's
 * jewels is in one socket at a time: moving it leaves the socket it was in empty, and a socket whose own jewel
 * comes back to it takes it from wherever it had gone. Stash jewels are copies, so any number of sockets can try one.
 */
export function placeJewel(jewels: Record<string, string>, socket: number, jewel: string | null): void {
  const key = String(socket);
  const from = jewel === null ? socket : buildJewelSocket(jewel);
  if (from !== undefined) {
    const ref = buildJewelRef(from);
    // Out of wherever it is now: another socket it was moved to, or its own.
    for (const [s, j] of Object.entries(jewels)) if (j === ref && s !== key) jewels[s] = '';
    if (from !== socket && jewels[String(from)] === undefined) jewels[String(from)] = '';
  }
  if (from === socket) delete jewels[key];
  else jewels[key] = jewel!;
}

function stashInput(raw: unknown): StashInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { source?: unknown; socket?: unknown; text?: unknown };
  if (r.source === 'socket' && typeof r.socket === 'number' && Number.isInteger(r.socket)) return { source: 'socket', socket: r.socket };
  if (r.source === 'text' && typeof r.text === 'string' && r.text.length < 50_000) return { source: 'text', text: r.text };
  if (r.source === 'compared') return { source: 'compared' };
  if (r.source === 'made' && typeof r.text === 'string' && r.text.length < 50_000) return { source: 'made', text: r.text };
  return undefined;
}

function isStashJewel(j: unknown): j is StashJewel {
  const x = j as StashJewel;
  return !!x && typeof x.id === 'string' && typeof x.text === 'string' && !!x.card && typeof x.card === 'object' && typeof x.added === 'number' && (x.from === 'build' || x.from === 'paste' || x.from === 'trade' || x.from === 'made');
}

function isMadeItem(i: unknown): i is MadeItemView {
  const x = i as MadeItemView;
  return !!x && typeof x.id === 'string' && typeof x.text === 'string' && !!x.card && typeof x.card === 'object' && Array.isArray(x.card.mods) && typeof x.added === 'number';
}

function isRecord(r: unknown): r is TradeRecord {
  const x = r as TradeRecord;
  return !!x && typeof x.key === 'string' && (x.kind === 'search' || x.kind === 'exchange') && typeof x.league === 'string' && !!x.body && typeof x.title === 'string';
}

function isPin(p: unknown): p is Pin<ItemCard> {
  const x = p as Pin<ItemCard>;
  return !!x && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.base === 'string' && !!x.card && typeof x.card === 'object' && typeof x.pinnedAt === 'number';
}

function pinInput(raw: unknown): PinInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as { source?: unknown; id?: unknown };
  if (r.source === 'listing' && typeof r.id === 'string' && r.id) return { source: 'listing', id: r.id };
  if (r.source === 'compared') return { source: 'compared' };
  return undefined;
}

function pinView(p: Pin<ItemCard>): PinView {
  const view: PinView = { id: p.id, card: p.card, base: p.base, pinnedAt: p.pinnedAt, listing: !!p.listingId, canOpen: !!pinSearch(p) };
  for (const k of ['name', 'price', 'seller', 'character', 'whisper', 'listedAt', 'league', 'from', 'note'] as const) {
    const v = p[k];
    if (v) view[k] = v;
  }
  if (p.instant) view.instant = true;
  if (p.unseen) view.unseen = true;
  return view;
}

/** "2 searches and a pin". */
export function newsText(news: InboxNews): string {
  const count = (n: number, one: string, many: string) => (n === 1 ? `a ${one}` : `${n} ${many}`);
  const parts = [...(news.searches ? [count(news.searches, 'search', 'searches')] : []), ...(news.pins ? [count(news.pins, 'pin', 'pins')] : [])];
  return parts.join(' and ');
}

/** A listing's item art, when it is an https address. */
function itemIcon(item: unknown): string | undefined {
  const art = (item as { icon?: unknown } | undefined)?.icon;
  return typeof art === 'string' && /^https:\/\//.test(art) ? art : undefined;
}

function isSaved(s: unknown): s is SavedSearch {
  const x = s as SavedSearch;
  return !!x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.key === 'string' && (x.kind === 'search' || x.kind === 'exchange') && !!x.body;
}

/** Item art for a build item: by the game's item id (PoB's "Unique ID"), else by name and base. */
function iconFor(raw: string, name: string | undefined, base: string, icons: Map<string, string>): string | undefined {
  if (!icons.size) return undefined;
  const id = /^Unique ID:\s*(\S+)/m.exec(raw)?.[1];
  return (id && icons.get(id)) || icons.get(`${name ?? ''}|${base}`) || icons.get(`|${base}`) || (name ? icons.get(`|${name} ${base}`) : undefined);
}

/** An item as the page draws it. */
export function itemCard(item: ParsedItem, icon?: string, sockets?: ItemSocket[]): ItemCard {
  const card: ItemCard = {
    rarity: item.rarity,
    base: item.baseType,
    properties: Object.entries(item.properties).map(([k, v]) => `${k}: ${v}`),
    mods: item.mods.map((m) => ({ text: m.text, source: m.source })),
    flags: [],
  };
  if (item.name) card.name = item.name;
  if (item.itemClass) card.itemClass = item.itemClass;
  // An item without a picture of its own (pasted, made, from a PoB file) gets the game's art for it.
  const art = icon ?? jewelArt(item.baseType, item.name, item.rarity) ?? itemArt(item.baseType, item.name, item.rarity);
  if (art) card.icon = art;
  if (sockets?.length) card.sockets = sockets;
  if (item.itemLevel !== undefined) card.itemLevel = item.itemLevel;
  const r = item.requirements;
  const req = [r.level ? `Level ${r.level}` : '', r.str ? `${r.str} Str` : '', r.dex ? `${r.dex} Dex` : '', r.int ? `${r.int} Int` : ''].filter(Boolean);
  if (req.length) card.requirements = req.join(', ');
  if (!item.identified) card.flags.push('Unidentified');
  if (item.corrupted) card.flags.push(item.twiceCorrupted ? 'Twice Corrupted' : 'Corrupted');
  if (item.mirrored) card.flags.push('Mirrored');
  if (item.sanctified) card.flags.push('Sanctified');
  return card;
}

/** An item's card from its text alone. */
function textCard(text: string): ItemCard {
  const item = readItemText(text);
  return itemCard(item, undefined, itemSockets(item, text));
}

/** A listing's sockets with the runes the trade site names. */
function listingSockets(raw: unknown): ItemSocket[] | undefined {
  const sockets = listedItem(raw)?.sockets;
  return sockets && namedSockets(sockets.count, sockets.filled);
}

/** Items kept before their cards had sockets. */
function withSockets<T extends { text: string; card: ItemCard }>(kept: T): T {
  if (kept.card.sockets || !/^\s*Sockets:/m.test(kept.text)) return kept;
  try {
    const { sockets } = textCard(kept.text);
    return sockets ? { ...kept, card: { ...kept.card, sockets } } : kept;
  } catch {
    return kept;
  }
}

/** Tests open the pages in a mode of their choosing; players' pages remember theirs (renderer/trade-market/mode.ts). */
function modeQuery(): { query: { mode: string } } | undefined {
  const mode = process.env.POE2PC_POB_MODE;
  return mode ? { query: { mode } } : undefined;
}

/** Reads a build's XML and draws its slots. Throws PobBuildError when it isn't one. */
function readBuild(xml: string, label: string, icons: Map<string, string>, source?: BuildSource): Pick<LoadedState, 'build' | 'parsed' | 'view'> {
  const build = parseBuild(xml);
  const parsed = new Map<string, ParsedItem>();
  const slots: BuildView['slots'] = [];
  for (const s of build.slots) {
    let item: ParsedItem;
    try {
      item = parseItem(pobItemText(s.item.raw, { ...(s.item.variant !== undefined ? { variant: s.item.variant } : {}), ...(s.item.itemClass ? { itemClass: s.item.itemClass } : {}) }));
    } catch (err) {
      log.warn(`Trade market: could not read the build's ${s.slot}`, err);
      continue;
    }
    parsed.set(s.slot, item);
    const icon = iconFor(s.item.raw, s.item.name, s.item.base, icons);
    if (icon) s.item.icon = icon;
    slots.push({ slot: s.slot, label: slotLabel(s.slot, build), group: s.group, item: itemCard(item, icon, itemSockets(item, s.item.raw)) });
  }
  const view: BuildView = {
    label,
    summary: buildSummary(build),
    className: build.className,
    level: build.level,
    weaponSet: build.weaponSet,
    slots,
    stats: headlineStats(build),
    sheet: buildStats(build),
  };
  if (build.ascendancy) view.ascendancy = build.ascendancy;
  if (build.passives) view.passives = build.passives;
  const vitals = buildVitals(build.stats);
  if (vitals) view.vitals = vitals;
  if (source) view.source = source;
  return { build, parsed, view };
}

/** The build's totals as Path of Building works them out now, in place of the ones saved with it. */
function useTotals(loaded: LoadedState, totals: Record<string, number>): void {
  loaded.build.stats = { ...totals };
  const vitals = buildVitals(totals);
  loaded.view = { ...loaded.view, stats: headlineStats(loaded.build), sheet: buildStats(loaded.build), ...(vitals ? { vitals } : {}) };
}

/** The skills picked for Compare, where they are after a change to the build. */
export function movedPicks(
  picked: string[],
  before: { groups: EngineGroup[]; skills: SkillOption[] },
  after: { groups: EngineGroup[]; skills: SkillOption[] },
): string[] {
  const was = matchSkills(before, after);
  const now = new Map([...was].map(([id, b]) => [b.id, id]));
  return picked.map(skillIdOf).flatMap((id) => now.get(id) ?? []);
}

function withPart<K extends BuildEditPart>(edits: BuildEdits, part: K, value: BuildEdits[K]): BuildEdits {
  const { [part]: _old, ...rest } = edits;
  return value === undefined ? rest : { ...rest, [part]: value };
}

/** The poe.ninja character page a build came from. */
function ninjaPageOf(source: BuildSource | undefined): string | undefined {
  if (source?.kind !== 'text') return undefined;
  const link = /(?:https?:\/\/)?(?:www\.)?(poe\.ninja\/\S+)/.exec(source.text.slice(0, 2000))?.[1];
  try {
    const url = link && new URL(`https://${link}`);
    return url && ninjaCharacter(url) ? ninjaPageUrl(url) : undefined;
  } catch {
    return undefined;
  }
}

function pushUndo<T>(steps: T[], step: T): void {
  steps.push(step);
  if (steps.length > EDIT_UNDO_MAX) steps.shift();
}

/** The build's headline totals for the equipment screen's header. */
function headlineStats(build: PobBuild): { label: string; value: string }[] {
  const s = build.stats;
  const out: { label: string; value: string }[] = [];
  const add = (label: string, stat: string, unit = '') => {
    if (s[stat] !== undefined && (s[stat] !== 0 || unit === '%')) out.push({ label, value: `${Math.round(s[stat]!).toLocaleString('en-GB')}${unit}` });
  };
  add('Life', 'Life');
  add('Energy Shield', 'EnergyShield');
  add('Mana', 'Mana');
  add('Spirit', 'Spirit');
  add('Fire', 'FireResist', '%');
  add('Cold', 'ColdResist', '%');
  add('Lightning', 'LightningResist', '%');
  add('Chaos', 'ChaosResist', '%');
  return out;
}

/** "Better than mine": every enabled min raised by `factor`, rounded up. */
function raiseMins(draft: SearchDraft, factor: number): void {
  const up = (v: number | undefined) => (v === undefined ? v : v > 0 ? Math.ceil(v * factor) : v);
  // A Timeless jewel's number has no better: it stays the number.
  for (const s of draft.stats) if (s.enabled && s.min !== undefined && !s.seed) s.min = up(s.min);
  for (const p of draft.properties ?? []) if (p.enabled && p.min !== undefined) p.min = up(p.min);
}

// ------------------------------------------------------------ Path of Building's sheet

/** What bridge.lua's compare answers. */
export interface RawSheet {
  /** The weapon set of the slot compared, for a weapon. */
  itemSet?: number;
  offence: { group: number; skill: number; statSet?: number; weaponSet?: number; name?: string; rows?: SheetRow[]; error?: string }[];
  defence: SheetRow[];
  other: SheetRow[];
}

/** The build's skills as Compare offers them, the main skill first; a skill with several stat sets ("Gas Arrow": Arrow, Gas Cloud, Explosion) lists them as its parts. */
export function skillOptions(info: LoadInfo, icon: (gem: PobGem) => string | undefined = () => undefined): SkillOption[] {
  const out: SkillOption[] = [];
  for (const s of info.skills) {
    const pobGems = Array.isArray(s.gems) ? s.gems.filter((g) => g && typeof g.name === 'string') : [];
    const gems = pobGems.map((g): GemView => {
      const view: GemView = { name: g.name, support: !!g.support };
      const url = icon(g);
      if (url) view.icon = url;
      if (g.colour === 'str' || g.colour === 'dex' || g.colour === 'int') view.colour = g.colour;
      if (typeof g.level === 'number' && !g.support) view.level = g.level;
      if (g.active) view.active = true;
      return view;
    });
    const level = pobGems.find((g) => g.active)?.level;
    const option: SkillOption = { id: `${s.group}:${s.skill}`, name: s.name, main: s.main };
    if (typeof level === 'number') option.level = level;
    // A skill that comes with another (Projected Mirage's Gas Arrow) says so: there's often a second chip of that name.
    const lead = info.skills.find((x) => x.group === s.group && x.skill === 1);
    if (s.skill > 1 && lead && lead.name !== s.name) option.via = lead.name;
    const sets = Array.isArray(s.weaponSets) ? s.weaponSets.filter((n) => Number.isInteger(n)) : [];
    if (sets.length) option.weaponSets = sets;
    if (gems.length) option.gems = gems;
    const statSets = Array.isArray(s.statSets) ? s.statSets : [];
    if (statSets.length > 1) {
      const chosen = statSets.some((set) => set.index === s.statSet) ? s.statSet : statSets[0]!.index;
      option.parts = statSets.map((set, i) => ({
        id: `${option.id}:${set.index}`,
        name: set.label && set.label !== s.name ? set.label : `Part ${i + 1}`,
        selected: set.index === chosen,
      }));
    }
    out.push(option);
  }
  return out.sort((a, b) => Number(b.main) - Number(a.main));
}

/** "group:skill" or "group:skill:statSet" (a part, or a pick saved before skills had parts). */
/** The build has a weapon in each weapon set, so which set a skill is fired from matters. */
export function usesBothSets(build: PobBuild): boolean {
  const has = (slots: string[]) => build.slots.some((s) => slots.includes(s.slot));
  return has(['Weapon 1', 'Weapon 2']) && has(['Weapon 1 Swap', 'Weapon 2 Swap']);
}

export function parseSkillId(id: string): { group: number; skill: number; statSet?: number } | undefined {
  const m = /^(\d+):(\d+)(?::(\d+))?$/.exec(id);
  if (!m) return undefined;
  return { group: Number(m[1]), skill: Number(m[2]), ...(m[3] ? { statSet: Number(m[3]) } : {}) };
}

/** The skill a pick names: picks saved before skills had parts named one stat set ("3:1:2" is skill "3:1"). */
export function skillIdOf(id: string): string {
  const p = parseSkillId(id);
  return p ? `${p.group}:${p.skill}` : id;
}

/** What to ask PoB for a picked skill: every part when it has several, else the skill as the build has it. */
export function sheetPicks(option: SkillOption | undefined): { group: number; skill: number; statSet?: number }[] {
  if (!option) return [];
  const ids = option.parts?.length ? option.parts.map((p) => p.id) : [option.id];
  return ids.map(parseSkillId).filter((p): p is NonNullable<typeof p> => !!p);
}

/**
 * PoB's answer as the page shows it: each picked skill with its parts' rows,
 * in the order asked. `twoSets`: the build has weapons in both sets, so each
 * skill says which set it was worked out with.
 */
export function sheetCompare(raw: RawSheet, skills: SkillOption[] = [], twoSets = false): SheetCompare {
  const list = (rows: unknown): SheetRow[] => (Array.isArray(rows) ? (rows as SheetRow[]) : []);
  const names = new Map(skills.map((o) => [o.id, o.name]));
  const partNames = new Map(skills.flatMap((o) => (o.parts ?? []).map((p) => [p.id, p.name] as const)));
  const offence: SheetSkill[] = [];
  const byId = new Map<string, SheetSkill>();
  for (const s of Array.isArray(raw.offence) ? raw.offence : []) {
    const id = `${s.group}:${s.skill}`;
    let skill = byId.get(id);
    if (!skill) {
      skill = { id, name: names.get(id) ?? s.name ?? 'Skill', parts: [] };
      if (typeof s.weaponSet === 'number') {
        if (twoSets) skill.weaponSet = s.weaponSet;
        if (typeof raw.itemSet === 'number' && s.weaponSet !== raw.itemSet) skill.otherSet = true;
      }
      byId.set(id, skill);
      offence.push(skill);
    }
    const part: SheetPart = { id: `${id}:${s.statSet ?? 0}`, rows: list(s.rows) };
    const name = s.statSet !== undefined ? partNames.get(part.id) : undefined;
    if (name) part.name = name;
    if (s.error) part.error = s.error;
    skill.parts.push(part);
  }
  const sheet: SheetCompare = { offence, defence: list(raw.defence), other: list(raw.other) };
  if (typeof raw.itemSet === 'number') sheet.itemSet = raw.itemSet;
  return sheet;
}

function pobMessage(err: unknown): string {
  const text = message(err);
  if (/tree version|treeVersion|Unknown .*version/i.test(text)) {
    return `${text} Your Path of Building may be older than the build: open it once so it updates.`;
  }
  return text;
}
