/**
 * IPC contract of the loot filter designer: channel names and payload types shared by
 * src/main/filter-designer.ts, src/preload/filter-designer.ts and src/renderer/filter-designer/.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { CatalogItem } from '../core/filter/catalog';
import type { CustomStyle } from '../core/filter/custom-styles';
import type { TtsSettings } from '../core/filter/filter-voice';
import type { PriceUpdateRun, TierPicks } from '../core/filter/price-updates';
import type { SharedFilter } from '../core/filter/share-code';
import type { UniqueBase, UniquePrice } from '../core/filter/unlisted-uniques';
import type { VoicePackInfo, VoiceScale } from '../core/filter/voices';

export type { TtsSettings };

/** IPC channels of the loot filter designer window (invoke/handle, but for stylesChanged and priceUpdate). */
export const FD_IPC = {
  listFilters: 'filter-designer:list',
  readFilter: 'filter-designer:read',
  openDialog: 'filter-designer:open-dialog',
  saveFilter: 'filter-designer:save',
  saveAs: 'filter-designer:save-as',
  renameFilter: 'filter-designer:rename',
  catalog: 'filter-designer:catalog',
  uniques: 'filter-designer:uniques',
  openFolder: 'filter-designer:open-folder',
  alertSounds: 'filter-designer:alert-sounds',
  locateGame: 'filter-designer:locate-game',
  ttsClips: 'filter-designer:tts-clips',
  ttsClip: 'filter-designer:tts-clip',
  ttsSettings: 'filter-designer:tts-settings',
  saveTtsSettings: 'filter-designer:save-tts-settings',
  // Voice packs
  voicePacks: 'filter-designer:voice-packs',
  voiceClip: 'filter-designer:voice-clip',
  installVoice: 'filter-designer:install-voice',
  // Your own drop sounds
  soundFiles: 'filter-designer:sound-files',
  soundFile: 'filter-designer:sound-file',
  addSound: 'filter-designer:add-sound',
  // Currency tab
  market: 'filter-designer:market',
  // Automatic price updates
  priceUpdates: 'filter-designer:price-updates',
  setPriceUpdates: 'filter-designer:set-price-updates',
  /** Sent to the page when an update starts or ends. */
  priceUpdate: 'filter-designer:price-update',
  // Simple mode: a first filter for players who have none
  starterFilter: 'filter-designer:starter-filter',
  // Share codes
  shareCode: 'filter-designer:share-code',
  readShareCode: 'filter-designer:read-share-code',
  addFilter: 'filter-designer:add-filter',
  // The player's own filter styles
  styles: 'filter-designer:styles',
  saveStyle: 'filter-designer:save-style',
  removeStyle: 'filter-designer:remove-style',
  openStyles: 'filter-designer:open-styles',
  /** Sent to the page when a style file was added, changed or removed. */
  stylesChanged: 'filter-designer:styles-changed',
  // Types /reloaditemfilter in the game's chat
  reloadInGame: 'filter-designer:reload-in-game',
} as const;

/** The game's own alert sounds (as .ogg files keyed "1"…"16"), or why they're missing. */
export type AlertSoundsResult =
  | { source: 'game'; gameFolder: string; sounds: Record<string, Uint8Array> }
  | { source: 'none'; reason: string };

export interface FilterFileInfo {
  name: string;
  path: string;
  modified: number;
  size: number;
}

export interface FilterListing {
  /** The game's filter folder, e.g. Documents\My Games\Path of Exile 2. */
  folder: string;
  files: FilterFileInfo[];
}

export interface LoadedFilter {
  name: string;
  path: string;
  text: string;
}

export interface SaveResult {
  path: string;
  /** Set the first time a file is overwritten: where its original was copied. */
  backup?: string;
}

/** Sound clips (.mp3/.wav) sitting next to the filters, where CustomAlertSound looks for them. */
export interface TtsClipListing {
  folder: string;
  files: string[];
}

/** Every sound file a filter can play: the .mp3 and .wav files in the filter folder and the folders in it. */
export interface SoundFileListing {
  folder: string;
  /** Paths from the filter folder, with "/" ("sounds/air horn.mp3"), as a filter names them. */
  files: string[];
}

/** The player's own filter styles (core/filter/custom-styles.ts). */
export interface StyleListing {
  /** The folder their files are in. */
  folder: string;
  styles: CustomStyle[];
}

/** The voice packs the app ships (see core/filter/voices.ts). */
export interface VoicePackListing {
  /** Where the packs were read from (empty when there is no voices folder). */
  folder: string;
  packs: VoicePackInfo[];
}

/** After copying a pack into the game's filter folder. */
export interface InstallVoiceResult {
  /** Files copied (missing or changed); the rest were already there. */
  copied: number;
  total: number;
  /** The pack's folder in the game's filter folder. */
  folder: string;
}

/** What "Reload in game" did (src/main/game-chat.ts). */
export interface ReloadInGameResult {
  /**
   * sent: /reloaditemfilter went to the game's chat. not-running: no game
   * window (the game reads the filter when it starts). no-focus: Windows kept
   * another window in front. chat-key: chat is not on Enter in the game's
   * keys, so nothing was typed. busy: the last reload is still going.
   * failed: the helper that brings the game to the front did not run.
   */
  outcome: 'sent' | 'not-running' | 'no-focus' | 'chat-key' | 'busy' | 'failed';
  /** The filter the game is set to use, when it is not the one asked about. */
  gameFilter?: string;
  /** The command is on the clipboard, for the player to paste in chat themselves. */
  copied?: boolean;
}

// --- Currency tab ----------------------------------------------------------

/** One Currency Exchange item with its price, for the Currency tab. */
export interface MarketItem {
  name: string;
  /** Exchange category (poe.ninja overview type), e.g. "Ritual". */
  type: string;
  /** Price of one, in exalted orbs. */
  exalted: number;
  /** Art URL. */
  icon?: string;
  /** Exalted orbs' worth traded recently. */
  volume?: number;
  /** Price change over the last week, in percent. */
  change?: number;
}

/** Currency Exchange prices for the Currency tab. */
/** What the designer needs to tier uniques a filter doesn't name (unlisted-uniques.ts). */
export interface UniqueData {
  /** Every base type with a unique, from the trade site (empty when it can't be reached). */
  bases: UniqueBase[];
  /** poe.ninja's unique prices in the trade league (empty when it can't be reached). */
  prices: UniquePrice[];
  league?: string;
}

export interface MarketData {
  items: MarketItem[];
  /** Where the prices come from, e.g. "poe.ninja". */
  source: string;
  league?: string;
  exaltedPerDivine?: number;
  chaosPerDivine?: number;
  /** When the prices were loaded (ms since 1970). */
  pricedAt?: number;
  warning?: string;
}

// --- Automatic price updates -------------------------------------------------

/** Which filters update their price tiers by themselves, how often, and how it went (main/price-updates.ts). */
export interface PriceUpdateState {
  hours: number;
  /** Paths of the filters that do. */
  filters: string[];
  /** The last update of each, by path. */
  last: Record<string, PriceUpdateRun>;
  /** The filter being updated now. */
  running?: string;
}

/** What the page can change; anything left out stays. */
export interface PriceUpdateChange {
  /** Switches the updates on (and runs the first at once) or off for one filter. */
  filter?: { path: string; on: boolean };
  hours?: number;
  /** The tier prices and locks the updates go by. */
  picks?: TierPicks;
}

/** An update started or ended. `saved` is set when it wrote a filter. */
export interface PriceUpdateEvent {
  state: PriceUpdateState;
  saved?: LoadedFilter;
}

/** What the designer's preload exposes as `window.filterDesigner`. */
export interface FilterDesignerBridge {
  listFilters(): Promise<FilterListing>;
  readFilter(path: string): Promise<LoadedFilter>;
  openDialog(): Promise<LoadedFilter | null>;
  saveFilter(path: string, text: string): Promise<SaveResult>;
  saveAs(text: string, suggestedName: string): Promise<SaveResult | null>;
  /** Renames a filter file in its folder (its .bak goes along); `name` is what the player typed. */
  renameFilter(path: string, name: string): Promise<{ name: string; path: string }>;
  catalog(): Promise<CatalogItem[]>;
  /** Unique bases and prices, for uniques the filter has no tier for. */
  uniques(): Promise<UniqueData>;
  openFolder(): Promise<void>;
  /** Loads the 16 alert sounds from the PoE2 install (cached after the first time). */
  alertSounds(): Promise<AlertSoundsResult>;
  /** Asks where PoE2 is installed, remembers it, then loads the sounds. */
  locateGame(): Promise<AlertSoundsResult | null>;
  /** Lists the sound clips in the filter folder. */
  ttsClips(): Promise<TtsClipListing>;
  /** Reads one clip from the filter folder, for a preview. */
  ttsClip(file: string): Promise<Uint8Array>;
  ttsSettings(): Promise<TtsSettings>;
  saveTtsSettings(settings: TtsSettings): Promise<void>;
  /** The voice packs the app ships. */
  voicePacks(): Promise<VoicePackListing>;
  /** Reads one clip of a pack, for a preview. */
  voiceClip(pack: string, file: string): Promise<Uint8Array>;
  /** Copies a pack into the game's filter folder (only missing or changed files; never deletes). */
  /** With scale "sample", only the pack's sample clips (and reactions) are copied. */
  installVoice(pack: string, scale?: VoiceScale): Promise<InstallVoiceResult>;
  /** Finds the sound files in the filter folder and the folders in it. */
  soundFiles(): Promise<SoundFileListing>;
  /** Reads one of them, for a preview. */
  soundFile(path: string): Promise<Uint8Array>;
  /** Copies a sound into the filter folder's sounds folder and returns its path there. */
  addSound(name: string, bytes: Uint8Array): Promise<string>;
  /** Currency Exchange prices (cached for a few minutes unless `refresh`). */
  market(refresh?: boolean): Promise<MarketData>;
  priceUpdates(): Promise<PriceUpdateState>;
  setPriceUpdates(change: PriceUpdateChange): Promise<PriceUpdateState>;
  /** Calls back when an automatic price update starts or ends. */
  onPriceUpdate(update: (event: PriceUpdateEvent) => void): void;
  /** Downloads NeverSink's filter into the game's filter folder and returns it. */
  starterFilter(): Promise<LoadedFilter>;
  /** The code that holds a filter (core/filter/share-code.ts). */
  shareCode(shared: SharedFilter): Promise<string>;
  /** The filter a pasted code holds. */
  readShareCode(pasted: string): Promise<SharedFilter>;
  /** Saves a new filter in the game's filter folder, under `name` or that with a number, and returns it. */
  addFilter(name: string, text: string): Promise<LoadedFilter>;
  /** The player's own styles, good and bad. Makes their folder and its guide when missing. */
  styles(): Promise<StyleListing>;
  /** Writes one style file ("Cherry.json"), new or over the old one. */
  saveStyle(file: string, text: string): Promise<void>;
  /** Moves one to the recycle bin. */
  removeStyle(file: string): Promise<void>;
  openStyles(): Promise<void>;
  /** Calls back when a style file was added, changed or removed, by anyone. */
  onStylesChanged(changed: () => void): void;
  /** Brings the game to the front and types /reloaditemfilter in its chat. `fileName` is the open filter. */
  reloadInGame(fileName: string): Promise<ReloadInGameResult>;
}
