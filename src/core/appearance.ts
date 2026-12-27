/**
 * How the overlays look: colour theme, item text font, text size and panel
 * opacity (config `appearance`). Pure data so it can be unit tested; main
 * injects appearanceCss() into every overlay window (src/main/appearance.ts)
 * and the Appearance window draws its preview from the same values.
 *
 * Every overlay (price check, mod tiers, screen check tags, campaign guide)
 * takes its colours from the CSS variables in src/renderer/styles.css. A
 * theme overrides those variables; a key it leaves out keeps that file's
 * value, which is the default "Game tooltip" look.
 */

export interface AppearanceSettings {
  /** Colour theme id: a built-in (OVERLAY_THEMES), or "custom:ocean" for the player's own ocean.json (custom-themes.ts). */
  theme: string;
  /** Item text font id (OVERLAY_FONTS). */
  font: string;
  /** Text size for every overlay: 1 = 100%. */
  textScale: number;
  /** How solid the overlay panels are: 1 = opaque, 0.6 = the game shows through. */
  opacity: number;
}

export interface OverlayTheme {
  id: string;
  name: string;
  /** One line for the theme picker. */
  blurb: string;
  /** Panel colour as r, g, b: the opacity setting adds the alpha. */
  panel: [number, number, number];
  /** CSS variables (without the leading --) that differ from styles.css. */
  vars: Record<string, string>;
  /**
   * A picture drawn over the panel colour, in src/renderer/themes/: a seamless
   * tile, see-through apart from its glow, so panel opacity still works.
   */
  art?: ThemeArt;
}

export interface ThemeArt {
  file: string;
  /** Width of one tile in CSS pixels. */
  width: number;
  /** How strongly it is drawn over the panel colour, 0 to 1 (1 without it). */
  strength?: number;
  /** Where the file is, for a picture that isn't in src/renderer/themes/. */
  url?: string;
}

export interface OverlayFont {
  id: string;
  name: string;
  blurb: string;
  /** Headings and the item name plate. */
  serif: string;
  /** The item's tooltip lines. */
  serifText: string;
}

/** Limits for the sliders, and for hand-edited config.json values. */
export const TEXT_SCALE = { min: 0.8, max: 1.4, step: 0.05 } as const;
export const OPACITY = { min: 0.6, max: 1, step: 0.01 } as const;
/** The zoom of the price check (config overlay.scale) and of the crafting simulator (crafting.scale); 1 is DEFAULT_CONFIG's. */
export const OVERLAY_SCALE = { min: 0.6, max: 1.5, step: 0.05, default: 1 } as const;

/**
 * The themes. "tooltip" is styles.css itself, so it sets nothing but the
 * panel colour. The others are dark too: the overlays sit on the game, and
 * the item rarity, mod, prefix and suffix colours stay the game's own.
 */
export const OVERLAY_THEMES: OverlayTheme[] = [
  {
    id: 'tooltip',
    name: 'Game tooltip',
    blurb: 'Near-black with bronze frames, like the in-game item tooltip.',
    panel: [11, 10, 9],
    vars: {},
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    blurb: 'Neutral charcoal with silver frames.',
    panel: [14, 15, 17],
    vars: {
      frame: '#3d4048',
      'frame-hi': '#8a909c',
      'gold-1': '#e3e6ec',
      'gold-2': '#8c929e',
      accent: '#b8c4d6',
      'accent-strong': '#e1e8f2',
      'accent-ink': '#10141a',
      text: '#eceef2',
      label: '#a2a7b1',
      muted: '#9ba0aa',
      edge: '#2a2c31',
      'edge-soft': '#24262b',
      'tooltip-edge': '#2c2f35',
      'control-edge': '#383b42',
      'bar-1': '#1a1b1f',
      'bar-2': '#121316',
      'title-text': '#c9ccd3',
      'button-1': '#1d1f24',
      'button-2': '#111216',
      'button-hover-1': '#262931',
      'button-hover-2': '#16171b',
      'tag-bg': '#0f1013',
      'tag-edge': '#6b707b',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    blurb: 'Deep navy with steel-blue frames.',
    panel: [9, 13, 22],
    vars: {
      frame: '#263650',
      'frame-hi': '#5b7fae',
      'gold-1': '#9cc8ff',
      'gold-2': '#3f6ea8',
      accent: '#5fa8f0',
      'accent-strong': '#8cc4ff',
      'accent-ink': '#06101d',
      text: '#e4ecf7',
      label: '#94a2b7',
      muted: '#8b9aaf',
      edge: '#1c2638',
      'edge-soft': '#19212f',
      'tooltip-edge': '#1f2a3d',
      'control-edge': '#2a3850',
      'bar-1': '#131b2a',
      'bar-2': '#0c121d',
      'title-text': '#c2cee0',
      'button-1': '#152033',
      'button-2': '#0b111c',
      'button-hover-1': '#1c2a42',
      'button-hover-2': '#0f1726',
      'tag-bg': '#0a0f19',
      'tag-edge': '#3f6ea8',
    },
  },
  {
    id: 'ember',
    name: 'Ember',
    blurb: 'Smouldering red-brown with crimson frames.',
    panel: [18, 9, 8],
    vars: {
      frame: '#4f2620',
      'frame-hi': '#a5483a',
      'gold-1': '#ffb37a',
      'gold-2': '#b5542f',
      accent: '#ef7a45',
      'accent-strong': '#ff9d66',
      'accent-ink': '#1f0904',
      text: '#f2e3dc',
      label: '#b29a90',
      muted: '#aa938a',
      edge: '#351b17',
      'edge-soft': '#2e1814',
      'tooltip-edge': '#3a1d18',
      'control-edge': '#4a2620',
      'bar-1': '#24110e',
      'bar-2': '#170a08',
      'title-text': '#dcc3b8',
      'button-1': '#2a130f',
      'button-2': '#160907',
      'button-hover-1': '#371a14',
      'button-hover-2': '#1d0d0a',
      'tag-bg': '#140807',
      'tag-edge': '#a5483a',
    },
  },
  {
    id: 'verdant',
    name: 'Verdant',
    blurb: 'Deep forest green with jade frames.',
    panel: [8, 15, 12],
    vars: {
      frame: '#24402f',
      'frame-hi': '#4f8f66',
      'gold-1': '#a8e6b9',
      'gold-2': '#3d8a5a',
      accent: '#4fc27d',
      'accent-strong': '#7fe0a3',
      'accent-ink': '#04140b',
      text: '#e2efe6',
      label: '#93a99a',
      muted: '#8ba192',
      edge: '#1a2c21',
      'edge-soft': '#17261d',
      'tooltip-edge': '#1d3125',
      'control-edge': '#284433',
      'bar-1': '#11201a',
      'bar-2': '#0a1510',
      'title-text': '#c0d6c7',
      'button-1': '#13261b',
      'button-2': '#09140e',
      'button-hover-1': '#1a3324',
      'button-hover-2': '#0d1b13',
      'tag-bg': '#08110c',
      'tag-edge': '#4f8f66',
    },
  },
  {
    id: 'amethyst',
    name: 'Amethyst',
    blurb: 'Dark violet with purple frames.',
    panel: [14, 10, 20],
    vars: {
      frame: '#3b2a52',
      'frame-hi': '#7d5ea8',
      'gold-1': '#d9b8ff',
      'gold-2': '#7a52b3',
      accent: '#b083f0',
      'accent-strong': '#cfa8ff',
      'accent-ink': '#12081d',
      text: '#ece4f5',
      label: '#a69ab4',
      muted: '#9d92ac',
      edge: '#2a2038',
      'edge-soft': '#241b30',
      'tooltip-edge': '#2d223c',
      'control-edge': '#3a2c4d',
      'bar-1': '#1c1427',
      'bar-2': '#120c19',
      'title-text': '#d0c4de',
      'button-1': '#21172e',
      'button-2': '#120c19',
      'button-hover-1': '#2c1f3e',
      'button-hover-2': '#170f20',
      'tag-bg': '#0f0a15',
      'tag-edge': '#7d5ea8',
    },
  },
  {
    id: 'galaxy',
    name: 'Galaxy',
    blurb: 'Pink and purple nebula with stars behind the panels.',
    panel: [13, 7, 26],
    art: { file: 'galaxy.webp', width: 720 },
    vars: {
      // Dark glass, so no star beside a number reads as a decimal point.
      'bg-raised': 'rgba(16, 7, 32, 0.6)',
      'number-shade': 'linear-gradient(rgba(16, 7, 32, 0.6), rgba(16, 7, 32, 0.6))',
      'bar-art': 'linear-gradient(90deg, rgba(255, 79, 184, 0.34), rgba(138, 53, 255, 0.24) 50%, rgba(255, 79, 184, 0.1))',
      frame: '#4d2b75',
      'frame-hi': '#c06be0',
      'gold-1': '#ffb8ee',
      'gold-2': '#a844cc',
      accent: '#ff6fd6',
      'accent-strong': '#ffa3e6',
      'accent-ink': '#22041c',
      text: '#f5ebfc',
      label: '#cfc0e2',
      muted: '#bdaed2',
      mod: '#a6a4ff',
      'mod-on': '#cdccff',
      edge: '#432666',
      'edge-soft': '#352052',
      'tooltip-edge': '#432868',
      'control-edge': '#52327c',
      'bar-1': '#291243',
      'bar-2': '#170a2a',
      'title-text': '#ecdcf9',
      'soft-text': '#ecdff7',
      'button-1': '#371752',
      'button-2': '#1a0b2d',
      'button-hover-1': '#4c206c',
      'button-hover-2': '#240f3d',
      'tag-bg': '#13081f',
      'tag-edge': '#d066dc',
    },
  },
  {
    id: 'contrast',
    name: 'High contrast',
    blurb: 'Black panels, white text and bright yellow highlights.',
    panel: [0, 0, 0],
    vars: {
      'bg-raised': 'rgba(255, 255, 255, 0.04)',
      line: 'rgba(255, 255, 255, 0.18)',
      'line-strong': 'rgba(255, 255, 255, 0.34)',
      frame: '#8a8a8a',
      'frame-hi': '#ffffff',
      'gold-1': '#ffe14d',
      'gold-2': '#c9a300',
      accent: '#ffd21f',
      'accent-strong': '#ffe760',
      'accent-ink': '#000000',
      text: '#ffffff',
      label: '#d8d8d8',
      muted: '#d0d0d0',
      mod: '#a8a8ff',
      'mod-on': '#d0d0ff',
      edge: '#6b6b6b',
      'edge-soft': '#555555',
      'tooltip-edge': '#6b6b6b',
      'control-edge': '#8a8a8a',
      'bar-1': '#141414',
      'bar-2': '#000000',
      'title-text': '#ffffff',
      'soft-text': '#f0f0f0',
      'button-1': '#1a1a1a',
      'button-2': '#000000',
      'button-hover-1': '#2a2a2a',
      'button-hover-2': '#0a0a0a',
      'tag-bg': '#000000',
      'tag-edge': '#ffd21f',
    },
  },
];

const SANS = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";

/**
 * Item text fonts. "game" is styles.css's own: the player's Fontin SmallCaps
 * file when there is one (gameFontCss below), else the bundled Marcellus SC
 * ('Item Lines' there).
 */
export const OVERLAY_FONTS: OverlayFont[] = [
  {
    id: 'game',
    name: 'Game style',
    blurb: 'Small capitals like the game (your own Fontin SmallCaps file, else Marcellus SC).',
    serif: "'Game Font', 'Item Lines', 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif",
    serifText: "'Game Font', 'Item Lines', Constantia, 'Palatino Linotype', Georgia, serif",
  },
  {
    id: 'classic',
    name: 'Book serif',
    blurb: 'A plain book serif (Constantia, Palatino).',
    serif: "Constantia, 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif",
    serifText: "Constantia, 'Palatino Linotype', Georgia, serif",
  },
  {
    id: 'clean',
    name: 'Clean sans',
    blurb: 'Segoe UI everywhere: the easiest to read at small sizes.',
    serif: SANS,
    serifText: SANS,
  },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'tooltip',
  font: 'game',
  textScale: 1,
  // styles.css's own panel alpha.
  opacity: 0.97,
};

/** The theme with this id, built in or one of the player's own; the default when there is none. */
export function themeById(id: string, own: readonly OverlayTheme[] = []): OverlayTheme {
  return OVERLAY_THEMES.find((t) => t.id === id) ?? own.find((t) => t.id === id) ?? OVERLAY_THEMES[0]!;
}

/** Ids of the player's own themes start with this, so none can clash with a built-in. */
export const CUSTOM_THEME = 'custom:';

export function fontById(id: string): OverlayFont {
  return OVERLAY_FONTS.find((f) => f.id === id) ?? OVERLAY_FONTS[0]!;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Rounds to the slider's step, so 1.1500000001 is saved as 1.15. */
function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/**
 * Known theme and font, numbers inside their limits. Anything else falls back
 * to the default. A theme of the player's own is kept even when its file isn't
 * there now: the overlays have the default until it is back.
 */
export function normalizeAppearance(input: Partial<AppearanceSettings> | undefined): AppearanceSettings {
  const a = input ?? {};
  const theme = typeof a.theme === 'string' ? a.theme : '';
  return {
    theme: theme.startsWith(CUSTOM_THEME) ? theme : themeById(theme).id,
    font: fontById(typeof a.font === 'string' ? a.font : '').id,
    textScale: Number(snap(clamp(a.textScale, TEXT_SCALE.min, TEXT_SCALE.max, DEFAULT_APPEARANCE.textScale), TEXT_SCALE.step).toFixed(2)),
    opacity: Number(snap(clamp(a.opacity, OPACITY.min, OPACITY.max, DEFAULT_APPEARANCE.opacity), OPACITY.step).toFixed(2)),
  };
}

/** overlay.scale or crafting.scale, for their sliders: inside the limits, on a step. */
export function normalizeOverlayScale(value: unknown): number {
  return Number(snap(clamp(value, OVERLAY_SCALE.min, OVERLAY_SCALE.max, OVERLAY_SCALE.default), OVERLAY_SCALE.step).toFixed(2));
}

/**
 * Every CSS variable the settings set, names without the leading --.
 * artUrl gives the address of a file in renderer/themes/. It has to be a whole
 * one: the overlay pages sit in different folders, so a relative one would not
 * mean the same file in each. `own` are the player's own themes.
 */
export function appearanceVars(
  input: Partial<AppearanceSettings> | undefined,
  artUrl: (file: string) => string,
  own: readonly OverlayTheme[] = [],
): Record<string, string> {
  const a = normalizeAppearance(input);
  const theme = themeById(a.theme, own);
  const font = fontById(a.font);
  const [r, g, b] = theme.panel;
  return {
    ...theme.vars,
    ...(theme.art && { 'panel-art': panelArt(theme.art, artUrl) }),
    bg: `rgba(${r}, ${g}, ${b}, ${a.opacity})`,
    serif: font.serif,
    'serif-text': font.serifText,
    'text-scale': String(a.textScale),
  };
}

/** The picture as a background layer. Fading it into nothing, not into the panel colour, keeps the panel opacity working. */
function panelArt(art: ThemeArt, artUrl: (file: string) => string): string {
  const picture = `url("${art.url ?? artUrl(art.file)}")`;
  const strength = art.strength ?? 1;
  const image = strength < 1 ? `-webkit-cross-fade(linear-gradient(transparent, transparent), ${picture}, ${Math.round(strength * 100)}%)` : picture;
  return `${image} center top / ${art.width}px auto`;
}

/**
 * The style sheet main adds to each overlay. `html:root` outranks the
 * `:root` blocks in the overlays' own CSS whatever order they load in.
 */
export function appearanceCss(
  input: Partial<AppearanceSettings> | undefined,
  artUrl: (file: string) => string,
  own: readonly OverlayTheme[] = [],
): string {
  const lines = Object.entries(appearanceVars(input, artUrl, own)).map(([name, value]) => `  --${name}: ${value};`);
  return `html:root {\n${lines.join('\n')}\n}\n`;
}

/** The player's own copy of the game's font, in the app's data folder (fonts/). */
export const GAME_FONT_FILE = 'Fontin-SmallCaps.ttf';

/**
 * The 'Game Font' face the font lists start with, from the player's own file.
 * Without the file the face doesn't exist and the next font is used. The font's
 * "ffi" ligature is an empty glyph ("Affinity" reads "A nity"), so ligatures
 * are off.
 */
export function gameFontCss(fileUrl: string): string {
  return `@font-face { font-family: 'Game Font'; src: url('${fileUrl}') format('truetype'); font-feature-settings: 'liga' 0; }`;
}

/**
 * The overlay pages (dist/renderer/...): the price check and its listings, mod tiers, screen
 * check, biome panel, crafting simulator and campaign guide. The ordinary windows (designer, guides, sales,
 * Appearance) have their own look and are left alone.
 */
const OVERLAY_PAGE = /\/renderer\/(?:(?:tiers|listings|reveal|biomes|crafting|guide)\/)?index\.html(?:[?#].*)?$/;

export function isOverlayPage(url: string): boolean {
  return url.startsWith('file:') && OVERLAY_PAGE.test(url.replace(/\\/g, '/'));
}
