/**
 * The dashboard's feature tiles: every tool the app has, with its hotkey.
 * Pure so it can be unit tested; src/main/dashboard.ts opens what a tile
 * names through the launchers src/main/index.ts gives it.
 */
import type { AppConfig } from './config';
import { keyLabel } from './hotkey-menu';

export type FeatureId =
  | 'currencyExchange'
  | 'filterDesigner'
  | 'moneyGuides'
  | 'sales'
  | 'appearance'
  | 'maps'
  | 'keybinds'
  | 'general';

/** The apps that open as pages inside the main window (the dashboard's window). */
export type PageId = Extract<FeatureId, 'currencyExchange' | 'filterDesigner' | 'moneyGuides' | 'sales' | 'appearance'>;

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
  /** What it is for, in a few words: the tile's tooltip. */
  blurb: string;
  /**
   * The game art the tile shows: a Currency Exchange item id ("divine"),
   * drawn from the trade site's item list, or "atlas:" and an Atlas passive
   * tree painting ("atlas:KiracNotable4"). '' draws the tile's line icon.
   */
  art: string;
  /** Hotkey as the player reads it ("Ctrl+D"); empty when it has none. */
  key: string;
  /** No launcher for it in this build: the tile is greyed. */
  unavailable?: boolean;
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

const ATLAS_ART = 'atlas:';

/**
 * Atlas passive tree paintings the tiles use, as poe2db serves the game's
 * art (the money making guides' atlas view draws its nodes from there too).
 */
export function atlasArt(tiles: readonly FeatureTile[]): Record<string, string> {
  const art: Record<string, string> = {};
  for (const t of tiles) {
    if (t.art.startsWith(ATLAS_ART)) {
      art[t.art] = `https://cdn.poe2db.tw/image/Art/2DArt/SkillIcons/passives/AtlasTrees/${t.art.slice(ATLAS_ART.length)}.webp`;
    }
  }
  return art;
}

/** Every trade-site item art the dashboard draws: the tiles' and the waystones. */
export function dashboardArtIds(tiles: readonly FeatureTile[]): string[] {
  const ids = new Set(tiles.map((t) => t.art).filter((art) => art && !art.startsWith(ATLAS_ART)));
  for (let tier = 1; tier <= 16; tier++) ids.add(`waystone-${tier}`);
  return [...ids];
}

export function featureTiles(hotkeys: AppConfig['hotkeys'], opts: TileOptions): FeatureTile[] {
  const tiles: FeatureTile[] = [
    {
      id: 'currencyExchange',
      group: 'app',
      art: 'divine',
      name: 'Currency exchange',
      blurb: 'What any currency is worth right now.',
      key: keyLabel(hotkeys.currencyExchange),
    },
    {
      id: 'filterDesigner',
      group: 'app',
      art: 'atlas:StrongboxNotable1',
      name: 'Loot filter designer',
      blurb: 'Tiers, colours and sounds for drops.',
      key: keyLabel(hotkeys.filterDesigner),
    },
    {
      id: 'moneyGuides',
      group: 'app',
      art: 'atlas:BossMapDrops',
      name: 'Money making guides',
      blurb: 'Farming strategies with live prices.',
      key: keyLabel(hotkeys.moneyGuides),
    },
    {
      id: 'sales',
      group: 'app',
      art: 'exalted',
      name: 'My sales',
      blurb: 'Your trade listings, priced now.',
      key: '',
    },
    {
      id: 'maps',
      group: 'app',
      // The Atlas tree's item quantity and rarity painting ("Divine Power"): a map's drops.
      art: 'atlas:ItemQuantityandRarity',
      name: 'Map history',
      blurb: 'Every map, its valuable drops and clips of them.',
      key: '',
    },
    {
      id: 'keybinds',
      group: 'settings',
      art: '',
      name: 'Keybinds',
      blurb: 'Every hotkey, and changing them.',
      key: '',
    },
    {
      id: 'appearance',
      group: 'settings',
      art: '',
      name: 'Overlay appearance',
      blurb: 'Theme, font and text size.',
      key: '',
    },
    {
      id: 'general',
      group: 'settings',
      art: '',
      name: 'General',
      blurb: 'Game log, account and settings file.',
      key: '',
    },
  ];
  for (const t of tiles) if (!isViewId(t.id) && !opts.launchable.has(t.id)) t.unavailable = true;
  return tiles;
}
