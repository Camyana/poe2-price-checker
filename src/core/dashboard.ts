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

/** What a tile is for: drops and farming, buying and selling, the player's build, or the app itself. */
export type FeatureGroup = 'loot' | 'trade' | 'build' | 'settings';

/** The rail's sections, in order, with their headings. */
export const FEATURE_GROUPS: { id: FeatureGroup; name: string }[] = [
  { id: 'loot', name: 'Loot' },
  { id: 'trade', name: 'Trade' },
  { id: 'build', name: 'Build' },
  { id: 'settings', name: 'Settings' },
];

export interface FeatureTile {
  id: FeatureId;
  group: FeatureGroup;
  name: string;
  /** What it is for, in a few plain words: the tile's tooltip, and its line in the welcome. */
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

/** A tile's picture, bundled beside the dashboard page (src/renderer/dashboard/icons; one per feature, and the Dashboard button's). */
export function tileIcon(id: FeatureId | 'home'): string {
  return `icons/${id}.png`;
}

export function featureTiles(hotkeys: AppConfig['hotkeys'], opts: TileOptions): FeatureTile[] {
  const tiles: FeatureTile[] = [
    {
      id: 'filterDesigner',
      group: 'loot',
      name: 'Loot filter designer',
      blurb: 'Choose which drops you see, and how they look.',
      key: keyLabel(hotkeys.filterDesigner),
    },
    {
      id: 'moneyGuides',
      group: 'loot',
      name: 'Money making guides',
      blurb: 'Farms that pay well, step by step.',
      key: keyLabel(hotkeys.moneyGuides),
    },
    {
      id: 'maps',
      group: 'loot',
      name: 'Map history',
      blurb: 'Every map you ran and what dropped.',
      key: '',
    },
    {
      id: 'currencyExchange',
      group: 'trade',
      name: 'Currency exchange',
      blurb: 'What any currency is worth right now.',
      key: keyLabel(hotkeys.currencyExchange),
    },
    {
      // 2026-12-21: work in progress (the player asked for it to say so).
      id: 'tradeMarket',
      group: 'trade',
      name: 'Trade market',
      blurb: 'Search the trade site, and find past searches.',
      key: '',
      wip: true,
    },
    {
      id: 'sales',
      group: 'trade',
      name: 'My sales',
      blurb: 'Your items for sale, and if the price is right.',
      key: '',
    },
    {
      id: 'baseValues',
      group: 'trade',
      name: 'Valuable bases',
      blurb: 'White items that sell for a lot.',
      key: '',
    },
    {
      // 2026-12-21: the player asked for a Path of Building section of its own (work in progress too).
      id: 'pathOfBuilding',
      group: 'build',
      name: 'Path of Building',
      blurb: 'Your build in pictures, and what an item would change.',
      key: '',
      wip: true,
    },
    {
      id: 'keybinds',
      group: 'settings',
      name: 'Keybinds',
      blurb: 'See and change your keys.',
      key: '',
    },
    {
      id: 'appearance',
      group: 'settings',
      name: 'Overlay appearance',
      blurb: 'Colours and text size.',
      key: '',
    },
    {
      id: 'general',
      group: 'settings',
      name: 'General',
      blurb: 'Game link, account and tour.',
      key: '',
    },
  ];
  return tiles.map((t) => ({
    ...t,
    ...(!isViewId(t.id) && !opts.launchable.has(t.id) ? { unavailable: true } : {}),
  }));
}
