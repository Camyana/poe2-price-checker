/**
 * The dashboard's feature tiles: every tool the app has, with its hotkey.
 * Pure so it can be unit tested; src/main/dashboard.ts opens what a tile
 * names through the launchers src/main/index.ts gives it.
 */
import type { AppConfig } from './config';
import { keyLabel } from './hotkey-menu';

export type FeatureId =
  | 'priceCheck'
  | 'currencyExchange'
  | 'filterDesigner'
  | 'moneyGuides'
  | 'sales'
  | 'guide'
  | 'screenCheck'
  | 'appearance';

/** The apps that open as pages inside the main window (the dashboard's window). */
export type PageId = Extract<FeatureId, 'currencyExchange' | 'filterDesigner' | 'moneyGuides' | 'sales' | 'appearance'>;

/** 'overlay': shows over the game. 'app': opens in the main window. */
export type FeatureGroup = 'overlay' | 'app';

/** The rail's sections, in order, with their headings. */
export const FEATURE_GROUPS: { id: FeatureGroup; name: string; note: string }[] = [
  { id: 'overlay', name: 'Overlays', note: 'Over the game' },
  { id: 'app', name: 'Apps', note: 'In this window' },
];

export interface FeatureTile {
  id: FeatureId;
  group: FeatureGroup;
  name: string;
  blurb: string;
  /**
   * The game art the tile shows: a Currency Exchange item id ("divine"),
   * drawn from the trade site's item list, or "atlas:" and an Atlas passive
   * tree painting ("atlas:KiracNotable4").
   */
  art: string;
  /** Hotkey as the player reads it ("Ctrl+D"); empty when it has none. */
  key: string;
  /** 'open': the tile opens it. 'key': it works over the game with its key, so the tile says how. */
  kind: 'open' | 'key';
  /** Shown on the tile, e.g. whether the campaign guide is on screen. */
  state?: string;
  /** No launcher for it in this build: the tile is greyed. */
  unavailable?: boolean;
}

interface TileOptions {
  guideVisible: boolean;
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
  const ids = new Set(tiles.map((t) => t.art).filter((art) => !art.startsWith(ATLAS_ART)));
  for (let tier = 1; tier <= 16; tier++) ids.add(`waystone-${tier}`);
  return [...ids];
}

const first = (...keys: string[]) => keyLabel(keys.find(Boolean) ?? '');

export function featureTiles(hotkeys: AppConfig['hotkeys'], opts: TileOptions): FeatureTile[] {
  const tiles: FeatureTile[] = [
    {
      id: 'priceCheck',
      group: 'overlay',
      art: 'wisdom',
      name: 'Price check',
      blurb: 'Hover an item in game, press the key.',
      key: first(hotkeys.priceCheck),
      kind: 'key',
    },
    {
      id: 'screenCheck',
      group: 'overlay',
      art: 'expedition-logbook',
      name: 'Screen check',
      blurb: 'Prices on reward lists, reveal tiers.',
      key: first(hotkeys.screenCheck, hotkeys.revealCheck),
      kind: 'key',
    },
    {
      id: 'guide',
      group: 'overlay',
      art: 'atlas:KiracNotable4',
      name: 'Campaign guide',
      blurb: 'Zone by zone steps by the minimap.',
      key: first(hotkeys.guideToggle),
      kind: 'open',
      state: opts.guideVisible ? 'On screen' : 'Hidden',
    },
    {
      id: 'currencyExchange',
      group: 'app',
      art: 'divine',
      name: 'Currency exchange',
      blurb: 'What any currency is worth right now.',
      key: first(hotkeys.currencyExchange),
      kind: 'open',
    },
    {
      id: 'filterDesigner',
      group: 'app',
      art: 'atlas:StrongboxNotable1',
      name: 'Loot filter designer',
      blurb: 'Tiers, colours and sounds for drops.',
      key: first(hotkeys.filterDesigner),
      kind: 'open',
    },
    {
      id: 'moneyGuides',
      group: 'app',
      art: 'atlas:BossMapDrops',
      name: 'Money making guides',
      blurb: 'Farming strategies with live prices.',
      key: first(hotkeys.moneyGuides),
      kind: 'open',
    },
    {
      id: 'sales',
      group: 'app',
      art: 'exalted',
      name: 'My sales',
      blurb: 'Your trade listings, priced now.',
      key: '',
      kind: 'open',
    },
    {
      id: 'appearance',
      group: 'app',
      art: 'bauble',
      name: 'Overlay appearance',
      blurb: 'Theme, font and text size.',
      key: '',
      kind: 'open',
    },
  ];
  for (const t of tiles) if (t.kind === 'open' && !opts.launchable.has(t.id)) t.unavailable = true;
  return tiles;
}
