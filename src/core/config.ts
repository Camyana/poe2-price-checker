/**
 * App settings. Pure data + merging so it can be unit tested; reading and
 * writing the file lives in src/main/config-store.ts.
 */
import { DEFAULT_APPEARANCE, type AppearanceSettings } from './appearance';

export interface AppConfig {
  /** League id, e.g. "Standard". Empty = pick the current challenge league. */
  league: string;
  hotkeys: {
    /** Electron accelerator. https://www.electronjs.org/docs/latest/api/accelerator */
    priceCheck: string;
    closeOverlay: string;
    /**
     * Opens (or hides) the loot filter designer window. Plain Ctrl+F is only
     * grabbed while the game or this app is in front, so Find keeps working in
     * other apps.
     */
    filterDesigner: string;
    /** Shows or hides the campaign guide overlay. */
    guideToggle: string;
    /** Moves the campaign guide one step forward / back. */
    guideNext: string;
    guidePrev: string;
    /** Copies the hovered item with Ctrl+Alt+C and shows its mod tiers. */
    tierCheck: string;
    /** Reads the Well of Souls reveal options off the screen and shows their tiers. */
    revealCheck: string;
    /**
     * Reads the screen: tier badges on a Well of Souls reveal, prices beside
     * a reward list such as the Runes of Aldur page, what a hovered map's
     * biomes do for it, or the best snake over the Temple Console.
     */
    screenCheck: string;
    /**
     * Opens (or hides) the money making guides window. While a price check is
     * on screen, Ctrl+O still opens its trade search instead.
     */
    moneyGuides: string;
    /**
     * Opens the crafting simulator on the hovered item. Plain Ctrl+T is only
     * grabbed while the game or this app is in front, so a browser keeps its
     * new tab key.
     */
    craftSim: string;
    /** Opens (or minimises) the currency exchange lookup window. */
    currencyExchange: string;
    /** Opens (or minimises) the dashboard: every feature, and this play session's stats. */
    dashboard: string;
  };
  trade: {
    /** Optional. Paste your POESESSID cookie for logged-in rate limits. */
    poesessid: string;
    /** Contact info added to the User-Agent, as GGG requests (email or URL). */
    contact: string;
    /**
     * Which listings to search: "securable" (instant buyout, the default:
     * every ask is a real price), "available" (instant buyout or sellers online
     * to trade in person), "online" (in person, seller online) or "any".
     */
    listingStatus: string;
  };
  pricing: {
    /**
     * Filter minimums start at this % of the item's own values (95 = 5%
     * under), so slightly weaker listings still count.
     */
    statMinPercent: number;
    /**
     * Mins are the item's exact values instead. The overlay's "Mins N% under
     * your rolls" switch sets it, and it's remembered.
     */
    exactMins: boolean;
    /** How many cheapest listings to fetch (max 20; fetched in batches of 10). */
    listingCount: number;
    /**
     * Search on pseudo totals (total life, total elemental resistance...)
     * instead of each mod line. Broader, more reliable prices.
     */
    preferPseudo: boolean;
    /**
     * Start only the valuable mods switched on: high tiers of stats that set
     * prices (life, resistances, skill levels, speed, damage...), judged
     * against the best tier the base can roll. Low rolls, filler and
     * implicits start off. false = every mod line starts on.
     */
    autoSelectMods: boolean;
    /**
     * With 4 or more stat filters on, how many may be missing from a listing
     * (a "count" search). 0, the default, = every filter must match. Only used
     * when autoSelectMods is false: the mods it picks must all match.
     */
    allowMissingFilters: number;
    /** Exchange currency id that prices are shown in. */
    exchangeCurrency: string;
  };
  overlay: {
    /**
     * "inventory": dock to the left of the in-game inventory panel at full
     * screen height. "cursor": float beside the mouse.
     */
    position: string;
    /** Overlay width in CSS pixels, before scaling. */
    width: number;
    /**
     * No longer used: the overlay now fits its content (capped at the screen
     * work area). Kept so existing config files still load.
     */
    height: number;
    /** Zoom for the whole overlay: 0.9 = 90%. */
    scale: number;
    /** Inventory panel width as a fraction of screen height (PoE2 UI scales with height). */
    inventoryWidthRatio: number;
    /**
     * Hide every overlay (price check, mod tiers, reveal badges, campaign
     * guide) while neither Path of Exile 2 nor this app is the focused
     * window; they come back when you return to the game. false = always on top.
     */
    hideWhenUnfocused: boolean;
  };
  /** The crafting simulator (Ctrl+T). */
  crafting: {
    /** Its zoom, from the slider in its title bar: 0.9 = 90%. */
    scale: number;
  };
  /**
   * How every overlay looks (price check, mod tiers, screen check tags,
   * campaign guide): set in the Appearance window (tray menu). theme: a
   * colour theme id, font: the item text font id (both listed in
   * src/core/appearance.ts), textScale: text size (0.8 to 1.4), opacity: how
   * solid the panels are (0.6 to 1).
   */
  appearance: AppearanceSettings;
  /** The Atlas passives the player has, for the biome panel (Ctrl+Q over a map; src/main/biome-panel.ts). */
  atlas: {
    /**
     * Those that depend on a map's biome, as the panel's picker marks them:
     * "Water Adept", or "Water Mastery: Gold" for one with options
     * (src/core/atlas/map-biomes.ts).
     */
    passives: string[];
    /** The picker has been through once; until then the panel opens on it. */
    setUp: boolean;
  };
  /** The sale tracker window (src/main/sales-tracker.ts). */
  sales: {
    /** The player's trade account as the trade site shows it ("Name#1234"). Empty = not set up. */
    account: string;
    /** Price check listings by itself. Off = only when a button asks for it. */
    autoCheck: boolean;
    /**
     * Make those checks only between nightStart and nightEnd, not as soon as
     * a listing is found, so they don't eat the trade site's rate limit
     * while the player is in game.
     */
    overnight: boolean;
    /** The hours for automatic checks, local time "HH:MM". They may cross midnight. */
    nightStart: string;
    nightEnd: string;
    /** Price check an item again once its last check is this old. 0 = never by itself. */
    recheckHours: number;
    /** Stash tabs left out of price checks, by name. A new tab is checked. */
    skipTabs: string[];
    /** Look for changes to the listings this often while the app runs. 0 = only by hand. */
    scanMinutes: number;
  };
  guide: {
    /** Show the guide when the app starts. */
    showOnStart: boolean;
    /** Full path to the game's logs/Client.txt. Empty = look in the usual install folders. */
    clientLog: string;
    /** Overlay position on screen; -1 = top right of the main display, left of the minimap. */
    x: number;
    y: number;
    width: number;
    /** 0.3 to 1. */
    opacity: number;
  };
  /**
   * The Map history (src/main/map-tracker.ts): each map run from Client.txt,
   * and the valuable drops whose labels Windows OCR reads off the screen while
   * you're in a map. Off until it is set up on the Map history page.
   */
  maps: {
    /** Reading runs and drops. */
    enabled: boolean;
    /** The setup has been through once (the page then shows the history, even when off). */
    setUp: boolean;
    /** Drops worth at least this much (Currency Exchange prices) are noted... */
    minValue: number;
    /** ...in this currency: "exalted", "chaos" or "divine". */
    minUnit: string;
    /** Also noted whatever they're worth: item names as the game writes them. */
    extraItems: string[];
    /**
     * Also note the S tier of the loot filter picked in the game's options:
     * the items its S tier rules name with no other condition, read again
     * whenever the filter is saved.
     */
    filterTier: boolean;
    /** Seconds between screen reads while you're in a map (1 to 10). */
    readSeconds: number;
    /** A run ends after this many minutes out of its map (hideout, town). */
    idleMinutes: number;
    /** Record each map (the game's window and sound) with ffmpeg, to cut clips of drops from. */
    record: boolean;
    /** Record the game's own sound (only the game: no voice chat or music). */
    gameSound: boolean;
    /** ffmpeg.exe (8 or newer). Empty: found on PATH or in the usual folders. */
    ffmpeg: string;
    /** Where map videos and clips go. Empty: Videos\PoE2 Buddy (see core/maps/folder.ts). */
    folder: string;
    /** Frames per second recorded (15 to 120). */
    fps: number;
    /** Video quality, 15 (best, big files) to 35 (small). */
    quality: number;
    /**
     * The most megabits a second a map video may take, which bounds its size
     * (NVIDIA and the CPU encoder; AMD and Windows' own go by quality alone).
     * 0: no cap.
     */
    maxMbps: number;
    /**
     * 'h264' plays anywhere; 'av1' takes about a quarter less room for the same
     * picture, on a graphics card that encodes AV1 (NVIDIA RTX 40 and newer).
     * Clips of an AV1 video are made H.264.
     */
    codec: string;
    /** Map videos older than this many days are deleted (0 keeps them). Clips are kept. */
    keepDays: number;
    /** The oldest map videos are deleted past this many GB in all (0: no limit). Clips are kept. */
    keepGb: number;
    /** A clip starts this many seconds before the drop... */
    clipLeadSeconds: number;
    /** ...and lasts this long. */
    clipSeconds: number;
    /**
     * How a clip is saved: 'original' (copied as recorded), '1080p60' or
     * '720p30' (encoded smaller, to share). The clip picker remembers the last one.
     */
    clipQuality: string;
    /** A montage of drops: seconds of each drop's snap (1, 1.5, 2 or 3). The montage panel remembers the last ones. */
    montageSeconds: number;
    /** ...its size: 'original' (the maps' own size), '1080p60' or '720p30'. */
    montageQuality: string;
    /** ...and each drop's name and worth written on its snap. */
    montageCaptions: boolean;
  };
}

export const DEFAULT_CONFIG: AppConfig = {
  league: '',
  hotkeys: {
    // Ctrl+E for new users since 2026-12-15. Saved settings keep their own
    // key (Ctrl+D before then), so it is not a retired default.
    priceCheck: 'CommandOrControl+E',
    closeOverlay: 'Escape',
    // Ctrl+F since 2026-12-17 (Ctrl+Shift+F before, retired below).
    filterDesigner: 'CommandOrControl+F',
    guideToggle: 'CommandOrControl+Shift+G',
    guideNext: 'CommandOrControl+Shift+Right',
    guidePrev: 'CommandOrControl+Shift+Left',
    // Not letters: the game reads WASD and other letters even with Ctrl+Alt held.
    tierCheck: 'F6',
    revealCheck: 'F7',
    screenCheck: 'CommandOrControl+Q',
    // Since 2026-12-14. Ctrl+O on the price overlay keeps opening the
    // trade search: main hands the key to the overlay while one is shown.
    moneyGuides: 'CommandOrControl+O',
    // Since 2026-12-22, the player's pick. A letter, so the game sees it too:
    // a skill in the T slot of its second skill bar fires as well.
    craftSim: 'CommandOrControl+T',
    // Since 2026-12-18. The game binds F1 (performance overlay) and F8 (screenshot) by default; F9 is free.
    currencyExchange: 'F9',
    // Since 2026-12-18, also free in the game's default keys.
    dashboard: 'F10',
  },
  trade: {
    poesessid: '',
    contact: '',
    listingStatus: 'securable',
  },
  pricing: {
    statMinPercent: 95,
    exactMins: false,
    listingCount: 10,
    preferPseudo: true,
    autoSelectMods: true,
    allowMissingFilters: 0,
    exchangeCurrency: 'exalted',
  },
  overlay: {
    position: 'inventory',
    width: 500,
    height: 760,
    scale: 1,
    inventoryWidthRatio: 0.6163,
    hideWhenUnfocused: true,
  },
  crafting: {
    scale: 1,
  },
  appearance: { ...DEFAULT_APPEARANCE },
  atlas: {
    passives: [],
    setUp: false,
  },
  sales: {
    account: '',
    autoCheck: true,
    overnight: true,
    nightStart: '01:00',
    nightEnd: '07:00',
    recheckHours: 0,
    skipTabs: [],
    scanMinutes: 30,
  },
  guide: {
    showOnStart: true,
    clientLog: '',
    x: -1,
    y: -1,
    width: 340,
    opacity: 0.95,
  },
  maps: {
    enabled: false,
    setUp: false,
    // The loot filter designer's top (S) tier starts at 1 divine too.
    minValue: 1,
    minUnit: 'divine',
    extraItems: [],
    filterTier: true,
    readSeconds: 2,
    idleMinutes: 10,
    record: false,
    gameSound: true,
    ffmpeg: '',
    folder: '',
    fps: 60,
    // NVENC's constant quality 23 looked right in the player's own recorder (Sep 2026).
    quality: 23,
    // 1440p at 60 fps hit the old 40 Mbps cap all the time, 17 GB an hour (Dec 19 2026).
    maxMbps: 20,
    codec: 'h264',
    keepDays: 14,
    keepGb: 50,
    clipLeadSeconds: 20,
    clipSeconds: 30,
    clipQuality: 'original',
    montageSeconds: 2,
    montageQuality: '1080p60',
    montageCaptions: true,
  },
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/**
 * Old defaults that turned out to clash with the game or were replaced. A
 * saved config still holding one gets the current default instead.
 */
const RETIRED_DEFAULTS: { path: [keyof AppConfig, string]; value: string | number }[] = [
  // D and W move the character, so these hotkeys never reached the app.
  { path: ['hotkeys', 'tierCheck'], value: 'CommandOrControl+Alt+D' },
  { path: ['hotkeys', 'revealCheck'], value: 'CommandOrControl+Alt+W' },
  // The designer moved to Ctrl+F on 2026-12-17, saved settings included.
  { path: ['hotkeys', 'filterDesigner'], value: 'CommandOrControl+Shift+F' },
  // Mins started 10% under; 5% since 2026-12-13. Saved configs
  // hold the old default because the app writes every key out.
  { path: ['pricing', 'statMinPercent'], value: 90 },
  // "online" is in-person trades only; most listings are instant buyout, a
  // separate set (a trap tool, 2026-12-14: 0 online, 47 instant buyout).
  { path: ['trade', 'listingStatus'], value: 'online' },
  // The price overlay opened at 85% zoom until 2026-12-15; its text was too
  // small to read beside the game's own tooltips, so it is full size now.
  { path: ['overlay', 'scale'], value: 0.85 },
];

/** Fills any missing or wrongly-typed keys from the defaults. */
export function mergeConfig(user: unknown, defaults: AppConfig = DEFAULT_CONFIG): AppConfig {
  const merged = mergeObject(defaults, (user ?? {}) as DeepPartial<AppConfig>) as AppConfig;
  for (const { path: [section, key], value } of RETIRED_DEFAULTS) {
    const group = merged[section] as unknown as Record<string, unknown>;
    const fallback = (defaults[section] as unknown as Record<string, unknown>)[key];
    if (group[key] === value) group[key] = fallback;
  }
  return merged;
}

function mergeObject(base: object, override: unknown): object {
  const out: Record<string, unknown> = {};
  const over = (override && typeof override === 'object' ? override : {}) as Record<string, unknown>;
  for (const [key, baseValue] of Object.entries(base)) {
    const value = over[key];
    if (baseValue && typeof baseValue === 'object' && !Array.isArray(baseValue)) {
      out[key] = mergeObject(baseValue, value);
    } else {
      out[key] = typeof value === typeof baseValue ? value : baseValue;
    }
  }
  return out;
}
