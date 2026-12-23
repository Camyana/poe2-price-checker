/**
 * The dashboard's feature tiles: every tool the app has, with its hotkey.
 * Pure so it can be unit tested; src/main/dashboard.ts opens what a tile
 * names through the launchers src/main/index.ts gives it.
 */
import type { AppConfig } from './config';
import { keyLabel } from './hotkey-menu';

export type FeatureId =
  | 'tradeMarket'
  | 'pathOfBuilding'
  | 'currencyExchange'
  | 'baseValues'
  | 'filterDesigner'
  | 'moneyGuides'
  | 'sales'
  | 'appearance'
  | 'maps'
  | 'keybinds'
  | 'general';

/** The apps that open as pages inside the main window (the dashboard's window). */
export type PageId = Extract<FeatureId, 'tradeMarket' | 'pathOfBuilding' | 'currencyExchange' | 'baseValues' | 'filterDesigner' | 'moneyGuides' | 'sales' | 'appearance'>;

/** Pages the dashboard draws itself, in place of the session stats (the Map history and the settings pages). */
export type ViewId = Extract<FeatureId, 'maps' | 'keybinds' | 'general'>;

export const VIEW_IDS: readonly ViewId[] = ['maps', 'keybinds', 'general'];

export function isViewId(value: unknown): value is ViewId {
  return VIEW_IDS.includes(value as ViewId);
}

/** 'app': opens in the main window. 'settings': keys and settings. */
export type FeatureGroup = 'app' | 'settings';

/** The rail's sections, in order, with their headings. */
export const FEATURE_GROUPS: { id: FeatureGroup; name: string }[] = [
  { id: 'app', name: 'Apps' },
  { id: 'settings', name: 'Settings' },
];

export interface FeatureTile {
  id: FeatureId;
  group: FeatureGroup;
  name: string;
  /** The name's initials ("CE"): what the tile shows while the rail is narrow. */
  short: string;
  /** What it is for, in a few words: the tile's tooltip. */
  blurb: string;
  /** Hotkey as the player reads it ("Ctrl+D"); empty when it has none. */
  key: string;
  /** No launcher for it in this build: the tile is greyed. */
  unavailable?: boolean;
  /** Still being built: the rail tags it WIP. */
  wip?: boolean;
}

interface TileOptions {
  /** Features the dashboard can open. */
  launchable: ReadonlySet<FeatureId>;
}

/**
 * The waystone art for a map of this area level: tier N runs at area level
 * 64 + N, so a level 80 map shows the tier 16 waystone.
 */
export function waystoneArt(areaLevel: number): string {
  const tier = Math.min(16, Math.max(1, Math.round(areaLevel) - 64));
  return `waystone-${tier}`;
}

/** The waystone art the dashboard draws by its maps: trade-site item ids, tiers 1 to 16. */
export function dashboardArtIds(): string[] {
  const ids: string[] = [];
  for (let tier = 1; tier <= 16; tier++) ids.push(`waystone-${tier}`);
  return ids;
}

/**
 * A name's initials, for the narrow rail: the first letter of each word, up
 * to three ("Loot filter designer" is "LFD", "Keybinds" is "K").
 */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

export function featureTiles(hotkeys: AppConfig['hotkeys'], opts: TileOptions): FeatureTile[] {
  const tiles: Omit<FeatureTile, 'short'>[] = [
    {
      // 2026-12-21: work in progress (the player asked for it to say so).
      id: 'tradeMarket',
      group: 'app',
      name: 'Trade market',
      blurb: 'The trade site in the app, with search history, saved searches and Path of Building compare.',
      key: '',
      wip: true,
    },
    {
      // 2026-12-21: the player asked for a Path of Building section of its own (work in progress too).
      id: 'pathOfBuilding',
      group: 'app',
      name: 'Path of Building',
      blurb: 'Your build as an equipment screen, its skills and numbers; paste an item to see what it changes.',
      key: '',
      wip: true,
    },
    {
      id: 'currencyExchange',
      group: 'app',
      name: 'Currency exchange',
      blurb: 'What any currency is worth right now.',
      key: keyLabel(hotkeys.currencyExchange),
    },
    {
      id: 'baseValues',
      group: 'app',
      name: 'Valuable bases',
      blurb: 'What white bases sell for: exceptional ones and plain ones worth crafting on.',
      key: '',
    },
    {
      id: 'filterDesigner',
      group: 'app',
      name: 'Loot filter designer',
      blurb: 'Tiers, colours and sounds for drops.',
      key: keyLabel(hotkeys.filterDesigner),
    },
    {
      id: 'moneyGuides',
      group: 'app',
      name: 'Money making guides',
      blurb: 'Farming strategies with live prices.',
      key: keyLabel(hotkeys.moneyGuides),
    },
    {
      id: 'sales',
      group: 'app',
      name: 'My sales',
      blurb: 'Your trade listings, priced now.',
      key: '',
    },
    {
      id: 'maps',
      group: 'app',
      name: 'Map history',
      blurb: 'Every map, its valuable drops and clips of them.',
      key: '',
    },
    {
      id: 'keybinds',
      group: 'settings',
      name: 'Keybinds',
      blurb: 'Every hotkey, and changing them.',
      key: '',
    },
    {
      id: 'appearance',
      group: 'settings',
      name: 'Overlay appearance',
      blurb: 'Theme, font and text size.',
      key: '',
    },
    {
      id: 'general',
      group: 'settings',
      name: 'General',
      blurb: 'Game log, account and settings file.',
      key: '',
    },
  ];
  return tiles.map((t) => ({
    ...t,
    short: initials(t.name),
    ...(!isViewId(t.id) && !opts.launchable.has(t.id) ? { unavailable: true } : {}),
  }));
}
