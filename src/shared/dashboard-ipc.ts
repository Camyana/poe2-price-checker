/**
 * IPC contract of the dashboard window: channel names and payload types shared by
 * src/main/dashboard.ts, src/preload/dashboard.ts and src/renderer/dashboard/dashboard.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { FeatureId, FeatureTile, PageId, ViewId } from '../core/dashboard';
import type { HotkeyId, KeybindRow, KeyPress } from '../core/keybinds';
import type { ClipQuality, MapRunRecord, MapTotals, ValueUnit, VideoCodec } from '../core/maps';
import type { MarketRates } from '../core/pricing/currency-market';
import type { SessionSnapshot } from '../core/session';
import type { UpdateBanner } from '../core/update-status';

export const DASHBOARD_IPC = {
  /** invoke: the whole dashboard state. */
  load: 'dashboard:load',
  /** invoke(id): opens a feature. */
  launch: 'dashboard:launch',
  /** invoke(name): follows a character ('' = automatic). */
  setCharacter: 'dashboard:set-character',
  /** invoke(on): restarts the session counters now (true) or goes back to the game's launch (false). */
  newSession: 'dashboard:new-session',
  /** invoke: asks for the game's Client.txt with a file dialog. */
  chooseLog: 'dashboard:choose-log',
  /** invoke: shows the dashboard itself (the session stats) instead of an app's page. */
  home: 'dashboard:home',
  /** send(rect): where an app's page goes in the window (the content area, in window pixels). */
  area: 'dashboard:area',
  /** invoke(id | null): waits for the next key pressed in the window and makes it that hotkey's key (null stops waiting). */
  captureKey: 'dashboard:capture-key',
  /** invoke(press): a key pressed while a hotkey waits for its new key. */
  pressKey: 'dashboard:press-key',
  /** invoke(id, 'reset' | 'clear'): puts a hotkey back to its default key, or turns it off. */
  editKey: 'dashboard:edit-key',
  /** invoke: shows or hides the campaign guide. */
  toggleGuide: 'dashboard:toggle-guide',
  /** invoke: signs in to pathofexile.com, or out. */
  account: 'dashboard:account',
  /** invoke('open' | 'reload'): opens the settings file (config.json), or reads it again. */
  settingsFile: 'dashboard:settings-file',
  /** invoke(settings): what the Map history would watch for with these settings (the setup's preview). */
  mapsPreview: 'dashboard:maps-preview',
  /** invoke(settings): saves the setup and turns the Map history on. */
  mapsSetup: 'dashboard:maps-setup',
  /** invoke(on): turns the Map history on or off. */
  mapsEnable: 'dashboard:maps-enable',
  /** invoke(settings): saves only the recording settings (quality, frame rate, sound, keeping, clips); from the next map on. */
  mapsRecording: 'dashboard:maps-recording',
  /** invoke('find' | 'choose'): looks for ffmpeg again, or asks for ffmpeg.exe with a file dialog. */
  mapsFfmpeg: 'dashboard:maps-ffmpeg',
  /** invoke('choose' | 'open'): picks the videos folder with a dialog, or opens it. */
  mapsFolder: 'dashboard:maps-folder',
  /** invoke(runId, drop, pick?): cuts a clip of a drop from its map's video (ClipPick: as picked on the timeline). */
  mapsClip: 'dashboard:maps-clip',
  /** invoke(runId, drop | 'video' | 'c<n>', 'open' | 'folder'): opens a drop's clip, a map's video or one of its own clips, or shows it in its folder. */
  mapsOpen: 'dashboard:maps-open',
  /** invoke(runId, on): stars a map in the player, or takes the star off. */
  mapsStar: 'dashboard:maps-star',
  /** invoke(runId, pick): cuts the clip picked on a finished map's timeline (ClipPick). */
  mapsClipAt: 'dashboard:maps-clip-at',
  /** invoke(runId): asks, then moves a finished map's video to the Recycle Bin. */
  mapsDeleteVideo: 'dashboard:maps-delete-video',
  /** invoke(runId): ends the map being run now (its video stops and is joined). */
  mapsEnd: 'dashboard:maps-end',
  /** invoke(MontageRequest): makes a montage of drops, stops it, or opens the last one. */
  mapsMontage: 'dashboard:maps-montage',
  /** invoke('restart' | 'later'): restarts into the downloaded update, or closes the update banner for that version. */
  appUpdate: 'dashboard:app-update',
  /** main -> renderer: fresh state (new log lines, every few seconds while open). */
  update: 'dashboard:update',
} as const;

export interface DashboardState {
  version: string;
  tiles: FeatureTile[];
  snapshot: SessionSnapshot;
  /** The Client.txt being read, or null when none was found. */
  logPath: string | null;
  /** The character picked on the dashboard ('' = automatic). */
  picked: string;
  /** True while the log's history is still being read. */
  loading: boolean;
  /**
   * Waystone art from the trade site by Currency Exchange id
   * ("waystone-16"): absolute image URLs. Empty until it has loaded, or when
   * the trade site can't be reached (the maps then show no waystone).
   */
  art: Record<string, string>;
  /** What the window shows: the dashboard ('home'), an app's page, or a settings page. */
  page: PageId | ViewId | 'home';
  /** Every hotkey with its key (the Keybinds page). */
  keybinds: KeybindRow[];
  /** The hotkey waiting for a key press, if any. */
  capturing: HotkeyId | null;
  /** What became of the last key change: shown on its row. */
  keyNote: { id: HotkeyId; text: string; ok: boolean } | null;
  guideVisible: boolean;
  signedIn: boolean;
  /** The settings file (config.json). */
  settingsPath: string;
  /** The Map history page's state; only filled while that page shows. */
  maps: MapsState | null;
  /** The strip along the bottom while an app update downloads or waits to install; null hides it. */
  update: UpdateBanner | null;
}

/** What the Map history's setup asks. */
export interface MapsSettings {
  minValue: number;
  minUnit: ValueUnit;
  extraItems: string[];
  /** Also note the loot filter's S tier. */
  filterTier: boolean;
  /** Record each map (needs ffmpeg). */
  record: boolean;
  /** With the game's own sound. */
  gameSound: boolean;
  /** Frames a second. */
  fps: number;
  /** The encoder's constant quality (lower is better) and the bitrate cap: RECORD_PRESETS in core/maps. */
  quality: number;
  maxMbps: number;
  /** 'av1' where the graphics card can encode it (FfmpegStatus.av1): smaller files, clips still H.264. */
  codec: VideoCodec;
  keepDays: number;
  keepGb: number;
  /** A clip starts this many seconds before the moment, and lasts clipSeconds. */
  clipLeadSeconds: number;
  clipSeconds: number;
  /** How the last clip was saved (CLIP_QUALITIES in core/maps): the picker starts on it. */
  clipQuality: ClipQuality;
  /** The montage panel starts on the last montage's choices. */
  montageSeconds: number;
  montageQuality: ClipQuality;
  montageCaptions: boolean;
}

/** A montage of drops, as picked in its panel (core/maps/montage.ts). */
export interface MontagePick {
  /** The maps whose drops it shows. */
  runIds: string[];
  /** Seconds of each drop (MONTAGE_SECONDS). */
  seconds: number;
  quality: ClipQuality;
  /** Only drops worth this much or more (divine); 0 for every drop noted. */
  minValue: number;
  /** Each drop's name and worth written on it. */
  captions: boolean;
}

/** What the montage panel asks: make one, stop the one being made, or open the last one made. */
export type MontageRequest = { make: MontagePick } | { act: 'cancel' | 'open' | 'folder' };

/** A clip picked on the player's timeline: seconds into the map's video, and how to save it. */
export interface ClipPick {
  from: number;
  to: number;
  quality: ClipQuality;
}

/** The setup's preview of what would be watched for. */
export interface MapsPreview {
  count: number;
  /** The most valuable few. */
  sample: string[];
  /** Why there are no prices to go by (offline, no league). */
  error?: string;
  /** The loot filter's S tier, whether or not it's picked. */
  filter: FilterTierInfo;
}

/** The S tier of the loot filter the game uses. */
export interface FilterTierInfo {
  /** The filter's name; missing when there is none to read. */
  name?: string;
  count: number;
  /** The first few, in filter order. */
  sample: string[];
  /** Why it can't be read. */
  problem?: string;
}

/** Whether the recordings can be made. */
export interface FfmpegStatus {
  path: string | null;
  checking: boolean;
  version?: string;
  /** What it encodes with ("NVIDIA graphics card"). */
  encoder?: string;
  /** It can also record in AV1. */
  av1?: boolean;
  /** It's the ffmpeg that comes with the app. */
  bundled?: boolean;
  /** Why it can't record. */
  problem?: string;
}

export interface MapsState {
  enabled: boolean;
  setUp: boolean;
  settings: MapsSettings;
  /** Where the videos and clips go. */
  folder: string;
  /** Items watched for now. */
  watching: number;
  /** The loot filter's S tier, when it's noted too. */
  filter: FilterTierInfo | null;
  /** One line on what it's doing. */
  status: string;
  /** Recording the map now. */
  recording: boolean;
  /** Runs, newest first, the open one (if any) first. */
  runs: MapRunRecord[];
  totals: { today: MapTotals; week: MapTotals; all: MapTotals };
  /** To show values in exalted or divine. */
  rates?: MarketRates;
  ffmpeg: FfmpegStatus;
  /** The clip being cut: `${runId}#${drop}`. */
  clipping: string | null;
  /** The montage being made: snaps cut so far, of how many. */
  montage: { done: number; total: number } | null;
  /** The last clip's outcome; `clip`: the clip just saved, for its Open and Show in folder buttons (target as mapsOpen takes it). */
  /** `montage`: the montage just made, for the same buttons (mapsMontage open and folder). */
  note: { text: string; ok: boolean; clip?: { runId: string; target: number | string }; montage?: true } | null;
}

/** The content area an app's page fills, in window pixels. */
export interface PageArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the window's preload exposes as `window.dashboard`. */
export interface DashboardBridge {
  load(): Promise<DashboardState>;
  launch(id: FeatureId): Promise<DashboardState>;
  setCharacter(name: string): Promise<DashboardState>;
  newSession(on: boolean): Promise<DashboardState>;
  chooseLog(): Promise<DashboardState>;
  home(): Promise<DashboardState>;
  captureKey(id: HotkeyId | null): Promise<DashboardState>;
  pressKey(press: KeyPress): Promise<DashboardState>;
  editKey(id: HotkeyId, action: 'reset' | 'clear'): Promise<DashboardState>;
  toggleGuide(): Promise<DashboardState>;
  account(): Promise<DashboardState>;
  settingsFile(action: 'open' | 'reload'): Promise<DashboardState>;
  mapsPreview(settings: MapsSettings): Promise<MapsPreview>;
  mapsSetup(settings: MapsSettings): Promise<DashboardState>;
  mapsEnable(on: boolean): Promise<DashboardState>;
  mapsRecording(settings: Partial<MapsSettings>): Promise<DashboardState>;
  mapsFfmpeg(action: 'find' | 'choose'): Promise<DashboardState>;
  mapsFolder(action: 'choose' | 'open'): Promise<DashboardState>;
  /** A clip of a drop: around it (the settings' length), or as picked on the timeline. */
  mapsClip(runId: string, drop: number, pick?: ClipPick): Promise<DashboardState>;
  mapsOpen(runId: string, target: number | 'video' | `c${number}`, how: 'open' | 'folder'): Promise<DashboardState>;
  mapsStar(runId: string, on: boolean): Promise<DashboardState>;
  mapsClipAt(runId: string, pick: ClipPick): Promise<DashboardState>;
  mapsDeleteVideo(runId: string): Promise<DashboardState>;
  mapsEnd(runId: string): Promise<DashboardState>;
  mapsMontage(request: MontageRequest): Promise<DashboardState>;
  appUpdate(action: 'restart' | 'later'): Promise<DashboardState>;
  setArea(area: PageArea): void;
  onUpdate(listener: (state: DashboardState) => void): void;
}
