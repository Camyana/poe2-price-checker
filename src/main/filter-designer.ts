import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { openAppWindow, type AppWindow, type PageHost, windowOf } from './hosted-page';
import { copyFile, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { catalogFromTradeStatic, type CatalogItem } from '../core/filter/catalog';
import { readFilterStyles, styleGuide, type CustomStyle } from '../core/filter/custom-styles';
import { cleanFilterName, filterDisplayName, filterFileName } from '../core/filter/file-names';
import type { SharedFilter } from '../core/filter/share-code';
import { isSoundPath, MAX_SOUND_BYTES, soundFileName, SOUNDS_FOLDER } from '../core/filter/sound-files';
import { clampVolume, isTtsClipFile } from '../core/filter/tts';
import { uniqueBasesFromTrade, type UniqueBase } from '../core/filter/unlisted-uniques';
import { isVoiceId, isVoiceScale, scaledFiles, voiceClipPath, type VoicePackInfo, type VoiceScale } from '../core/filter/voices';
import type { TradeItemGroup, TradeStaticGroup } from '../core/trade/types';
import {
  FD_IPC,
  type AlertSoundsResult,
  type FilterListing,
  type InstallVoiceResult,
  type LoadedFilter,
  type MarketData,
  type PriceUpdateChange,
  type ReloadInGameResult,
  type SaveResult,
  type SoundFileListing,
  type StyleListing,
  type TtsClipListing,
  type TtsSettings,
  type UniqueData,
  type VoicePackListing,
} from '../shared/filter-designer-ipc';
import { FilterShare } from './filter-share';
import { PriceUpdates } from './price-updates';
import { findGameFolder, loadAlertSounds, rememberGameFolder } from './game-sounds';
import { log } from './logger';
import { StyleFolder } from './style-folder';
import { PACKAGE_NAME, resolveVoicesDir } from './voices-dir';

/** Where PoE2 looks for .filter files. Tests point this elsewhere with POE2PC_FILTER_DIR. */
export function gameFilterFolder(): string {
  return process.env.POE2PC_FILTER_DIR || join(app.getPath('documents'), 'My Games', 'Path of Exile 2');
}

/**
 * Where the voice packs are (core/filter/voices.ts): POE2PC_VOICES_DIR, else
 * the installed app's resources\voices, else (running from source) the
 * voice-packs project's packs folder next to the repo. Tests get none unless
 * they set POE2PC_VOICES_DIR. Decided once, by resolveVoicesDir (voices-dir.ts), and logged.
 */
export function voicesFolder(): string {
  if (voicesDir === undefined) {
    const found = resolveVoicesDir({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      moduleDir: __dirname,
      env: process.env,
      exists: existsSync,
      isRepoRoot,
    });
    voicesDir = found.dir;
    log.info(`Voice packs: ${found.dir || '(none)'} (${found.why})`);
  }
  return voicesDir;
}

let voicesDir: string | undefined;

/** Whether `dir` is this app's repo: its package.json has our name. */
function isRepoRoot(dir: string): boolean {
  try {
    return (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: unknown }).name === PACKAGE_NAME;
  } catch {
    return false;
  }
}

/** How deep the search for sound files goes below the filter folder, and how many it lists at most. */
const SOUND_FOLDER_DEPTH = 4;
const MAX_SOUND_FILES = 20_000;
/** How long the trade site's unique list is used before asking again. */
const UNIQUE_LIST_MS = 60 * 60 * 1000;

/** Clips a pack folder holds besides its spoken names: the card previews. */
const isPreviewFile = (name: string) => name.toLowerCase().startsWith('preview-');

/**
 * NeverSink's PoE2 filter on GitHub, for players with no filter yet (the
 * simple mode's setup offers it). Tests point this at a mock with POE2PC_STARTER_URL.
 */
const STARTER_URL =
  "https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main/NeverSink's%20filter%202%20-%202-SEMI-STRICT.filter";

/**
 * The loot filter designer: an ordinary desktop window (not an overlay) for
 * editing .filter files. File access and item data live here; all parsing
 * and editing happens in the renderer with src/core/filter.
 */
export class FilterDesigner {
  private win: AppWindow | null = null;
  /** The main window its page opens in (set at startup); without one it gets a window of its own. */
  host?: PageHost;
  /** Files already backed up this session, so a backup always holds the pre-edit file. */
  private readonly backedUp = new Set<string>();
  /** The trade site's unique list and when it was asked for; a failed fetch is retried next time. */
  private uniques?: { at: number; list: Promise<UniqueBase[]> };
  /** The last list that arrived, for when the site can't be reached. */
  private lastUniques: UniqueBase[] = [];
  private readonly share = new FilterShare(join(app.getAppPath(), 'assets', 'filter-share'));
  /** The player's own filter styles. Watched from the app's start, so an AI writing one gets its answer without the designer open. */
  private readonly styles = new StyleFolder({
    dir: join(app.getPath('userData'), 'styles', 'loot-filter'),
    guide: styleGuide(),
    changed: () => void this.checkStyles().then(() => this.win && !this.win.isDestroyed() && this.win.webContents.send(FD_IPC.stylesChanged)),
  });

  /** Filters that follow the prices by themselves, with or without the designer open. */
  readonly priceUpdates = new PriceUpdates(join(app.getPath('userData'), 'filter-designer', 'price-updates.json'), {
    prices: async () => {
      const [market, uniques] = await Promise.all([this.loadMarket?.(true), this.uniqueData()]);
      // A warning (logged by designerMarket) means these are old prices, kept because new ones didn't load.
      if (!market?.items.length || market.warning) throw new Error("prices didn't load");
      const { items, exaltedPerDivine, chaosPerDivine } = market;
      return {
        items: items.map(({ name, type, exalted }) => ({ name, type, exalted })),
        exaltedPerDivine,
        chaosPerDivine,
        bases: uniques.bases,
        uniquePrices: uniques.prices,
      };
    },
    catalog: () => this.catalog(),
    tts: async () => {
      const [settings, clips, voices] = await Promise.all([this.ttsSettings(), this.ttsClips(), this.voicePacks()]);
      return { settings, files: clips.files, packs: voices.packs };
    },
    installVoice: (id, scale) => this.installVoice(id, scale),
    save: (path, text) => this.save(path, text),
    changed: (event) => {
      if (this.win && !this.win.isDestroyed()) this.win.webContents.send(FD_IPC.priceUpdate, event);
    },
  });

  constructor(
    private readonly loadStatic: () => Promise<TradeStaticGroup[]>,
    /** Currency Exchange prices for the Currency tab (designer-market.ts). */
    private readonly loadMarket?: (refresh: boolean) => Promise<MarketData>,
    /** Types /reloaditemfilter in the game's chat (reloadFilterInGame in game-chat.ts). */
    private readonly reloadInGame?: (fileName: string) => Promise<ReloadInGameResult>,
    /** The trade site's /data/items: every base type and unique, for uniques the filter has no tier for. */
    private readonly loadItems?: () => Promise<TradeItemGroup[]>,
    /** poe.ninja's unique prices in the trade league (designerUniquePrices in designer-market.ts). */
    private readonly loadUniquePrices?: () => Promise<Pick<UniqueData, 'prices' | 'league'>>,
  ) {
    ipcMain.handle(FD_IPC.listFilters, () => this.list());
    ipcMain.handle(FD_IPC.readFilter, (_e, path: string) => this.read(path));
    ipcMain.handle(FD_IPC.openDialog, () => this.openDialog());
    ipcMain.handle(FD_IPC.saveFilter, (_e, path: string, text: string) => this.save(path, text));
    ipcMain.handle(FD_IPC.saveAs, (_e, text: string, name: string) => this.saveAs(text, name));
    ipcMain.handle(FD_IPC.renameFilter, (_e, path: string, name: string) => this.rename(path, name));
    ipcMain.handle(FD_IPC.catalog, () => this.catalog());
    ipcMain.handle(FD_IPC.uniques, () => this.uniqueData());
    ipcMain.handle(FD_IPC.alertSounds, () => loadAlertSounds());
    ipcMain.handle(FD_IPC.locateGame, () => this.locateGame());
    ipcMain.handle(FD_IPC.ttsClips, () => this.ttsClips());
    ipcMain.handle(FD_IPC.ttsClip, (_e, file: string) => this.ttsClip(file));
    ipcMain.handle(FD_IPC.ttsSettings, () => this.ttsSettings());
    ipcMain.handle(FD_IPC.saveTtsSettings, (_e, settings: TtsSettings) => this.saveTtsSettings(settings));
    ipcMain.handle(FD_IPC.voicePacks, () => this.voicePacks());
    ipcMain.handle(FD_IPC.voiceClip, (_e, pack: string, file: string) => this.voiceClip(pack, file));
    ipcMain.handle(FD_IPC.installVoice, (_e, pack: string, scale?: unknown) => this.installVoice(pack, isVoiceScale(scale) ? scale : 'full'));
    ipcMain.handle(FD_IPC.soundFiles, () => this.soundFiles());
    ipcMain.handle(FD_IPC.soundFile, (_e, path: unknown) => this.soundFile(path));
    ipcMain.handle(FD_IPC.addSound, (_e, name: unknown, bytes: unknown) => this.addSound(name, bytes));
    ipcMain.handle(FD_IPC.market, (_e, refresh?: boolean) =>
      this.loadMarket ? this.loadMarket(refresh === true) : { items: [], source: 'none', warning: 'No price source is set up.' },
    );
    ipcMain.handle(FD_IPC.priceUpdates, () => this.priceUpdates.state());
    ipcMain.handle(FD_IPC.setPriceUpdates, (_e, change: PriceUpdateChange) => this.priceUpdates.change(change));
    ipcMain.handle(FD_IPC.starterFilter, () => this.starterFilter());
    ipcMain.handle(FD_IPC.shareCode, (_e, shared: SharedFilter) => {
      if (typeof shared?.name !== 'string' || typeof shared.text !== 'string') throw new Error('No filter to share.');
      return this.share.encode(shared);
    });
    ipcMain.handle(FD_IPC.readShareCode, (_e, pasted: unknown) => this.share.decode(String(pasted ?? '')));
    ipcMain.handle(FD_IPC.addFilter, (_e, name: unknown, text: unknown) => {
      if (typeof name !== 'string' || typeof text !== 'string') throw new Error('No filter to add.');
      return this.addFilter(cleanFilterName(name), text);
    });
    ipcMain.handle(FD_IPC.styles, async (): Promise<StyleListing> => {
      await this.styles.ready();
      return { folder: this.styles.dir, styles: await this.checkStyles() };
    });
    ipcMain.handle(FD_IPC.saveStyle, (_e, file: unknown, text: unknown) => this.styles.save(String(file), String(text)));
    ipcMain.handle(FD_IPC.removeStyle, (_e, file: unknown) => this.styles.remove(String(file)));
    ipcMain.handle(FD_IPC.openStyles, () => this.styles.open());
    ipcMain.handle(FD_IPC.reloadInGame, (_e, fileName: unknown) =>
      this.reloadInGame && typeof fileName === 'string' ? this.reloadInGame(fileName) : { outcome: 'failed' },
    );
    ipcMain.handle(FD_IPC.openFolder, async () => {
      await mkdir(gameFilterFolder(), { recursive: true });
      await shell.openPath(gameFilterFolder());
    });
  }

  open(): AppWindow {
    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.show();
      this.win.focus();
      return this.win;
    }
    const win = openAppWindow(this.host, 'filterDesigner', {
      width: 1360,
      height: 860,
      minWidth: 1000,
      minHeight: 620,
      title: 'Loot Filter Designer',
      backgroundColor: '#0d0d10',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/filter-designer.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.on('closed', () => (this.win = null));
    // Tests pick simple or advanced mode up front; people switch with the button in the window.
    const mode = process.env.POE2PC_DESIGNER_MODE;
    void win.loadFile(join(__dirname, '../renderer/filter-designer/index.html'), mode ? { query: { mode } } : undefined);
    this.win = win;
    return win;
  }

  /** Hotkey behaviour: bring the window up, or minimise it if it is already in front. */
  toggle(): void {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible() && this.win.isFocused()) {
      this.win.minimize();
      return;
    }
    this.open();
  }

  /** Whether the designer is what this window shows (its own window, or its page in the main window). */
  owns(win: BrowserWindow): boolean {
    return !!this.win && !this.win.isDestroyed() && windowOf(this.win) === win && (this.win === win || this.win.isVisible());
  }

  openDevTools(): void {
    this.open().webContents.openDevTools({ mode: 'detach' });
  }

  private async list(): Promise<FilterListing> {
    const folder = gameFilterFolder();
    if (!existsSync(folder)) return { folder, files: [] };
    const names = (await readdir(folder)).filter((n) => extname(n).toLowerCase() === '.filter');
    const files = await Promise.all(
      names.map(async (name) => {
        const path = join(folder, name);
        const s = await stat(path);
        return { name, path, modified: s.mtimeMs, size: s.size };
      }),
    );
    files.sort((a, b) => b.modified - a.modified);
    return { folder, files };
  }

  private async read(path: string): Promise<LoadedFilter> {
    assertFilterPath(path);
    return { name: basename(path), path, text: await readFile(path, 'utf8') };
  }

  /** Downloads NeverSink's filter into the game's filter folder, under a name no file has yet. */
  private async starterFilter(): Promise<LoadedFilter> {
    const res = await fetch(process.env.POE2PC_STARTER_URL || STARTER_URL);
    if (!res.ok) throw new Error(`the download failed (HTTP ${res.status})`);
    const text = await res.text();
    if (!/^\s*(Show|Hide)\b/m.test(text)) throw new Error('the download is not a loot filter');
    return this.addFilter('NeverSink', text);
  }

  /** Writes a new filter into the game's filter folder, under a name no file has yet. */
  private async addFilter(base: string, text: string): Promise<LoadedFilter> {
    const folder = gameFilterFolder();
    await mkdir(folder, { recursive: true });
    let name = `${base}.filter`;
    for (let i = 2; existsSync(join(folder, name)); i++) name = `${base} (${i}).filter`;
    const path = join(folder, name);
    await writeFile(path, text, { encoding: 'utf8', flag: 'wx' });
    log.info(`Filter designer: added ${path}`);
    return { name, path, text };
  }

  /** Reads the player's styles, and leaves what is wrong with them where the AI that wrote one can read it. */
  private async checkStyles(): Promise<CustomStyle[]> {
    const styles = readFilterStyles(await this.styles.list());
    await this.styles.report(styles.map(({ file, theme, problems, notes }) => ({ file, ok: !!theme, problems, notes })));
    return styles;
  }

  private async openDialog(): Promise<LoadedFilter | null> {
    const result = await dialog.showOpenDialog(windowOf(this.win) ?? undefined!, {
      title: 'Open loot filter',
      defaultPath: gameFilterFolder(),
      filters: [{ name: 'Loot filters', extensions: ['filter'] }],
      properties: ['openFile'],
    });
    const path = result.filePaths[0];
    return result.canceled || !path ? null : this.read(path);
  }

  private async save(path: string, text: string): Promise<SaveResult> {
    assertFilterPath(path);
    let backup: string | undefined;
    if (!this.backedUp.has(path) && existsSync(path)) {
      backup = `${path}.bak`;
      await copyFile(path, backup);
      this.backedUp.add(path);
    }
    await writeFile(path, text, 'utf8');
    log.info(`Saved loot filter ${path}`);
    return { path, backup };
  }

  private async saveAs(text: string, suggestedName: string): Promise<SaveResult | null> {
    const result = await dialog.showSaveDialog(windowOf(this.win) ?? undefined!, {
      title: 'Save loot filter as',
      defaultPath: join(gameFilterFolder(), suggestedName),
      filters: [{ name: 'Loot filters', extensions: ['filter'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const path = result.filePath.toLowerCase().endsWith('.filter') ? result.filePath : `${result.filePath}.filter`;
    await writeFile(path, text, 'utf8');
    this.backedUp.add(path);
    return { path };
  }

  /** Renames a filter in its own folder; its backup goes along. Never replaces another file. */
  private async rename(path: string, typed: string): Promise<{ name: string; path: string }> {
    assertFilterPath(path);
    const checked = filterFileName(String(typed ?? ''));
    if ('error' in checked) throw new Error(checked.error);
    const target = join(dirname(path), checked.name);
    if (target === path) return { name: basename(path), path };
    // Windows names ignore case: "my filter" -> "My filter" is the same file, so let it through,
    // but never onto another filter, whatever its case.
    const sameFile = target.toLowerCase() === path.toLowerCase();
    const taken = (await readdir(dirname(path))).find((n) => n.toLowerCase() === checked.name.toLowerCase() && n.toLowerCase() !== basename(path).toLowerCase());
    if (taken || (!sameFile && existsSync(target))) {
      throw new Error(`There is already a filter called ${filterDisplayName(taken ?? checked.name)}. Pick another name.`);
    }
    await rename(path, target);
    const bak = `${path}.bak`;
    if (existsSync(bak) && (sameFile || !existsSync(`${target}.bak`))) {
      await rename(bak, `${target}.bak`).catch((err: Error) => log.warn(`Filter designer: kept ${bak}: ${err.message}`));
    }
    if (this.backedUp.delete(path)) this.backedUp.add(target);
    await this.priceUpdates.renamed(path, target);
    log.info(`Renamed loot filter ${path} to ${target}`);
    return { name: checked.name, path: target };
  }

  private async locateGame(): Promise<AlertSoundsResult | null> {
    const result = await dialog.showOpenDialog(windowOf(this.win) ?? undefined!, {
      title: 'Find your Path of Exile 2 install folder',
      defaultPath: (await findGameFolder()) ?? undefined,
      properties: ['openDirectory'],
    });
    const folder = result.filePaths[0];
    if (result.canceled || !folder) return null;
    if (!(await rememberGameFolder(folder))) {
      return { source: 'none', reason: `No FMOD\\Desktop\\Four_ItemFilter.bank in ${folder}. Pick the folder that has PathOfExile.exe in it.` };
    }
    return loadAlertSounds();
  }

  private async ttsClips(): Promise<TtsClipListing> {
    const folder = gameFilterFolder();
    if (!existsSync(folder)) return { folder, files: [] };
    const files = (await readdir(folder, { withFileTypes: true }))
      .filter((e) => e.isFile() && isTtsClipFile(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
    return { folder, files };
  }

  private async ttsClip(file: string): Promise<Uint8Array> {
    // Only a bare clip name: nothing outside the filter folder.
    if (typeof file !== 'string' || basename(file) !== file || !isTtsClipFile(file)) {
      throw new Error('Not a sound clip in the filter folder.');
    }
    return new Uint8Array(await readFile(join(gameFilterFolder(), file)));
  }

  private ttsSettingsPath(): string {
    return join(app.getPath('userData'), 'filter-designer', 'tts-settings.json');
  }

  private async ttsSettings(): Promise<TtsSettings> {
    try {
      const raw = JSON.parse(await readFile(this.ttsSettingsPath(), 'utf8')) as Partial<TtsSettings>;
      const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
      const tiersByFile = (v: unknown): Record<string, string[]> =>
        v && typeof v === 'object' && !Array.isArray(v)
          ? Object.fromEntries(Object.entries(v).map(([file, tiers]) => [file, strings(tiers)] as const).filter(([, tiers]) => tiers.length))
          : {};
      const voiceFor: Record<string, string> = {};
      if (raw.voiceFor && typeof raw.voiceFor === 'object' && !Array.isArray(raw.voiceFor)) {
        for (const [file, voice] of Object.entries(raw.voiceFor)) if (typeof voice === 'string') voiceFor[file] = voice;
      }
      const voice = typeof raw.voice === 'string' ? raw.voice : undefined;
      const scaleFor: Record<string, VoiceScale> = {};
      if (raw.scaleFor && typeof raw.scaleFor === 'object' && !Array.isArray(raw.scaleFor)) {
        for (const [file, scale] of Object.entries(raw.scaleFor)) if (isVoiceScale(scale)) scaleFor[file] = scale;
      }
      const scale = isVoiceScale(raw.scale) ? raw.scale : undefined;
      const isVolume = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
      const voiceVolumeFor: Record<string, number> = {};
      if (raw.voiceVolumeFor && typeof raw.voiceVolumeFor === 'object' && !Array.isArray(raw.voiceVolumeFor)) {
        for (const [file, v] of Object.entries(raw.voiceVolumeFor)) if (isVolume(v)) voiceVolumeFor[file] = clampVolume(v);
      }
      const voiceVolume = isVolume(raw.voiceVolume) ? clampVolume(raw.voiceVolume) : undefined;
      return {
        offFor: strings(raw.offFor),
        muted: strings(raw.muted),
        offTiers: tiersByFile(raw.offTiers),
        namesReplaced: tiersByFile(raw.namesReplaced),
        ...(voice ? { voice } : {}),
        voiceFor,
        ...(scale ? { scale } : {}),
        scaleFor,
        ...(voiceVolume !== undefined ? { voiceVolume } : {}),
        voiceVolumeFor,
      };
    } catch {
      return { offFor: [], muted: [], offTiers: {}, voiceFor: {}, scaleFor: {}, voiceVolumeFor: {} };
    }
  }

  private async saveTtsSettings(settings: TtsSettings): Promise<void> {
    const path = this.ttsSettingsPath();
    const volumeFor = Object.entries(settings.voiceVolumeFor ?? {})
      .filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]))
      .map(([file, v]) => [file, clampVolume(v)] as const);
    await mkdir(dirname(path), { recursive: true });
    const out = {
      offFor: settings.offFor,
      muted: settings.muted,
      offTiers: settings.offTiers ?? {},
      ...(settings.namesReplaced && Object.keys(settings.namesReplaced).length ? { namesReplaced: settings.namesReplaced } : {}),
      ...(settings.voice ? { voice: settings.voice } : {}),
      ...(settings.voiceFor && Object.keys(settings.voiceFor).length ? { voiceFor: settings.voiceFor } : {}),
      ...(isVoiceScale(settings.scale) ? { scale: settings.scale } : {}),
      ...(settings.scaleFor && Object.keys(settings.scaleFor).length ? { scaleFor: settings.scaleFor } : {}),
      ...(typeof settings.voiceVolume === 'number' && Number.isFinite(settings.voiceVolume) ? { voiceVolume: clampVolume(settings.voiceVolume) } : {}),
      ...(volumeFor.length ? { voiceVolumeFor: Object.fromEntries(volumeFor) } : {}),
    };
    await writeFile(path, JSON.stringify(out, null, 2) + '\n', 'utf8');
  }

  // --- Voice packs ----------------------------------------------------------

  /** Every pack folder with a readable pack.json whose id is its folder name. */
  private async voicePacks(): Promise<VoicePackListing> {
    const folder = voicesFolder();
    if (!folder || !existsSync(folder)) return { folder, packs: [] };
    const packs: VoicePackInfo[] = [];
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isVoiceId(entry.name)) continue;
      const dir = join(folder, entry.name);
      try {
        const meta = JSON.parse(await readFile(join(dir, 'pack.json'), 'utf8')) as Partial<VoicePackInfo>;
        if (meta.id !== entry.name || typeof meta.name !== 'string') continue;
        const all = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile() && isTtsClipFile(e.name)).map((e) => e.name);
        const files = all.filter((f) => !isPreviewFile(f)).sort((a, b) => a.localeCompare(b));
        if (!files.length) continue;
        const has = (f: unknown): f is string => typeof f === 'string' && all.includes(f);
        // The sample: clips the pack has, in its own order; none listed (or none there) means no sample.
        const sample = Array.isArray(meta.sample) ? [...new Set(meta.sample.filter((f): f is string => typeof f === 'string' && files.includes(f)))] : [];
        packs.push({
          id: meta.id,
          name: meta.name,
          blurb: typeof meta.blurb === 'string' ? meta.blurb : '',
          order: typeof meta.order === 'number' ? meta.order : 1000,
          files,
          preview: { intro: has(meta.preview?.intro) ? meta.preview!.intro : undefined, item: has(meta.preview?.item) ? meta.preview!.item : undefined },
          ...(sample.length ? { sample } : {}),
        });
      } catch (err) {
        log.warn(`Skipping voice pack ${entry.name}`, err);
      }
    }
    packs.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    return { folder, packs };
  }

  private async pack(id: string): Promise<{ pack: VoicePackInfo; dir: string }> {
    const listing = typeof id === 'string' && isVoiceId(id) ? await this.voicePacks() : undefined;
    const pack = listing?.packs.find((p) => p.id === id);
    if (!listing || !pack) throw new Error(`No voice pack "${String(id)}".`);
    return { pack, dir: join(listing.folder, id) };
  }

  private async voiceClip(id: string, file: string): Promise<Uint8Array> {
    const { pack, dir } = await this.pack(id);
    // Only a clip the pack lists (or one of its previews): nothing outside its folder.
    if (typeof file !== 'string' || (!pack.files.includes(file) && file !== pack.preview.intro && file !== pack.preview.item)) {
      throw new Error('Not a clip of this voice pack.');
    }
    return new Uint8Array(await readFile(join(dir, file)));
  }

  /**
   * Copies the pack's clips to where its filter lines point (core
   * voiceClipPath): all of them, or at scale "sample" its sample and
   * reactions. Never deletes.
   */
  private async installVoice(id: string, scale: VoiceScale): Promise<InstallVoiceResult> {
    const { pack, dir } = await this.pack(id);
    const root = gameFilterFolder();
    const files = scaledFiles(pack.files, pack.sample, scale);
    let copied = 0;
    for (const file of files) {
      const from = join(dir, file);
      const to = join(root, ...voiceClipPath(id, file).split('/'));
      if (await sameFile(from, to)) continue;
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
      copied++;
    }
    if (copied) log.info(`Voice pack ${id}: copied ${copied} of ${files.length} clips into ${root}`);
    return { copied, total: files.length, folder: dirname(join(root, ...voiceClipPath(id, files[0]!).split('/'))) };
  }

  // --- Your own drop sounds ---------------------------------------------------

  private async soundFiles(): Promise<SoundFileListing> {
    const folder = gameFilterFolder();
    const files: string[] = [];
    const walk = async (dir: string, prefix: string, depth: number): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (files.length >= MAX_SOUND_FILES) return;
        const path = prefix + e.name;
        if (e.isFile() && isSoundPath(path)) files.push(path);
        else if (e.isDirectory() && depth < SOUND_FOLDER_DEPTH && !e.name.startsWith('.')) await walk(join(dir, e.name), `${path}/`, depth + 1);
      }
    };
    await walk(folder, '', 0);
    return { folder, files: files.sort((a, b) => a.localeCompare(b)) };
  }

  private async soundFile(path: unknown): Promise<Uint8Array> {
    if (!isSoundPath(path)) throw new Error('Not a sound file in the filter folder.');
    const full = join(gameFilterFolder(), ...path.split('/'));
    if ((await stat(full)).size > MAX_SOUND_BYTES) throw new Error('That file is too long to preview.');
    return new Uint8Array(await readFile(full));
  }

  /** Never replaces a sound: the same file twice is the one already there, another one by that name gets a number. */
  private async addSound(name: unknown, bytes: unknown): Promise<string> {
    const wanted = typeof name === 'string' ? soundFileName(name) : undefined;
    if (!wanted || !(bytes instanceof Uint8Array)) throw new Error('Only .mp3 and .wav files work as drop sounds.');
    if (!bytes.length || bytes.length > MAX_SOUND_BYTES) throw new Error(bytes.length ? 'That file is over 20 MB.' : 'That file is empty.');
    const dir = join(gameFilterFolder(), SOUNDS_FOLDER);
    await mkdir(dir, { recursive: true });
    const ext = extname(wanted);
    const base = basename(wanted, ext);
    for (let i = 1; ; i++) {
      const file = i === 1 ? wanted : `${base} (${i})${ext}`;
      const to = join(dir, file);
      if (existsSync(to)) {
        if ((await readFile(to)).equals(bytes)) return `${SOUNDS_FOLDER}/${file}`;
        continue;
      }
      await writeFile(to, bytes, { flag: 'wx' });
      log.info(`Added drop sound ${to}`);
      return `${SOUNDS_FOLDER}/${file}`;
    }
  }

  private async catalog(): Promise<CatalogItem[]> {
    try {
      return catalogFromTradeStatic(await this.loadStatic());
    } catch (err) {
      // Offline or rate limited: the designer still knows every item the filter names.
      log.warn('Could not load the item list from the trade site', err);
      return [];
    }
  }

  /**
   * Bases with uniques (unlisted-uniques.ts); the last list, or none, when the
   * trade site can't be reached. Asked again once it is an hour old: the app
   * can stay open over a patch, and an old list would put back names the game
   * no longer has.
   */
  private uniqueBases(): Promise<UniqueBase[]> {
    if (!this.loadItems) return Promise.resolve([]);
    if (!this.uniques || Date.now() - this.uniques.at > UNIQUE_LIST_MS) {
      this.uniques = { at: Date.now(), list: this.loadItems().then((groups) => (this.lastUniques = uniqueBasesFromTrade(groups))) };
    }
    return this.uniques.list.catch((err: unknown) => {
      log.warn('Could not load the unique list from the trade site', err);
      this.uniques = undefined;
      return this.lastUniques;
    });
  }

  /** Unique bases and their prices, fetched side by side; each is empty when its site can't be reached. */
  private async uniqueData(): Promise<UniqueData> {
    const [bases, priced] = await Promise.all([this.uniqueBases(), this.loadUniquePrices?.() ?? { prices: [] }]);
    return { bases, ...priced };
  }
}

/** Whether `to` already holds exactly the bytes of `from`. */
async function sameFile(from: string, to: string): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([stat(from), stat(to)]);
    if (a.size !== b.size) return false;
    const [x, y] = await Promise.all([readFile(from), readFile(to)]);
    return x.equals(y);
  } catch {
    return false;
  }
}

function assertFilterPath(path: string): void {
  if (typeof path !== 'string' || extname(path).toLowerCase() !== '.filter') {
    throw new Error('Only .filter files can be opened or saved.');
  }
}
