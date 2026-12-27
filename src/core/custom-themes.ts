/**
 * The player's own overlay themes: one JSON file each in styles/overlay/ in
 * the app's data folder, made with the Appearance page's editor, by hand or by
 * the player's AI agent. This reads and writes the file, works out the shades
 * that go with a colour, checks that text can be read, and holds the guide
 * that is put beside the files (AGENTS.md there). src/main/overlay-themes.ts
 * watches the folder; src/core/style-file.ts has what the loot filter
 * designer's styles share with this.
 */
import { CUSTOM_THEME, OVERLAY_THEMES, themeById, type OverlayTheme } from './appearance';
import { didYouMean, parseStyleColor, readStyleHeader, readStyleJson, type StyleHeader } from './style-file';

/** A colour a theme file can set. */
export interface ThemeColor {
  key: string;
  /** The CSS variable it sets (without the leading --). */
  css: string;
  /** Its name in the editor. */
  label: string;
  /** What it paints: a hint in the editor, a table row in the guide. */
  paints: string;
  /** The Game tooltip theme's colour, which is styles.css's (test/custom-themes.test.ts compares them). */
  standard: string;
}

export interface ThemeColorGroup {
  id: string;
  name: string;
  colors: ThemeColor[];
}

const color = (key: string, css: string, label: string, standard: string, paints: string): ThemeColor => ({ key, css, label, paints, standard });

export const THEME_COLOR_GROUPS: ThemeColorGroup[] = [
  {
    id: 'panels',
    name: 'Panels and frames',
    colors: [
      color('panel', 'bg', 'Panel', '#0b0a09', 'Every panel\'s background. No opacity: the Panel opacity slider sets that.'),
      color('card', 'bg-raised', 'Card tint', '#ffffff06', 'Laid over the panel inside each card, so usually see-through.'),
      color('sunken', 'bg-sunken', 'Inset tint', '#00000059', 'Laid over the panel in insets such as biome options, so usually see-through.'),
      color('titleBarTop', 'bar-1', 'Title bar, top', '#1b1915', 'Top of the title bar\'s shading.'),
      color('titleBarBottom', 'bar-2', 'Title bar, bottom', '#13110e', 'Bottom of the title bar\'s shading.'),
      color('edge', 'edge', 'Panel edge', '#2c2720', 'The line around a panel and under its title bar.'),
      color('cardEdge', 'edge-soft', 'Card edge', '#27231d', 'The line around each card and the listings.'),
      color('itemEdge', 'tooltip-edge', 'Item edge', '#2e2920', 'The line around the item\'s own lines.'),
      color('controlEdge', 'control-edge', 'Control edge', '#3a342a', 'The line around number fields and switches.'),
      color('divider', 'line', 'Divider', '#ffffff12', 'Thin lines between rows, so usually see-through.'),
      color('dividerStrong', 'line-strong', 'Strong divider', '#ffffff24', 'Lines around small tags and pills, so usually see-through.'),
    ],
  },
  {
    id: 'buttons',
    name: 'Buttons',
    colors: [
      color('frame', 'frame', 'Frame', '#4b3f2b', 'The line around buttons.'),
      color('frameBright', 'frame-hi', 'Bright frame', '#9a7f4b', 'Button frames under the pointer, a button\'s inner line, ornaments and separators.'),
      color('buttonTop', 'button-1', 'Button, top', '#221d15', 'Top of a button\'s shading.'),
      color('buttonBottom', 'button-2', 'Button, bottom', '#13100c', 'Bottom of a button\'s shading.'),
      color('buttonHoverTop', 'button-hover-1', 'Button under pointer, top', '#2b2419', 'Top of a button\'s shading under the pointer.'),
      color('buttonHoverBottom', 'button-hover-2', 'Button under pointer, bottom', '#16120d', 'Bottom of a button\'s shading under the pointer.'),
    ],
  },
  {
    id: 'highlights',
    name: 'Highlights',
    colors: [
      color('accent', 'accent', 'Accent', '#d9a74a', 'Picked options, focus, the price chart and other highlights.'),
      color('accentBright', 'accent-strong', 'Bright accent', '#f0c062', 'The cheapest price, picked options\' text and big prices.'),
      color('onAccent', 'accent-ink', 'Text on accent', '#1d1406', 'Text on top of a bright accent fill.'),
      color('highlight', 'gold-1', 'Highlight', '#e9c779', 'League name, best mod tier, roll bars and the best value tag.'),
      color('highlightDim', 'gold-2', 'Dim highlight', '#a8782f', 'The dark end of roll bars, and small marks in the campaign guide.'),
    ],
  },
  {
    id: 'text',
    name: 'Text',
    colors: [
      color('text', 'text', 'Text', '#ece6da', 'Main text and values.'),
      color('softText', 'soft-text', 'Soft text', '#d9d3c6', 'Totals, item flags and tool names.'),
      color('titleText', 'title-text', 'Title', '#cfc8ba', 'The overlay\'s name in its title bar.'),
      color('label', 'label', 'Labels', '#a39d91', 'Labels in front of values, such as "Item Level:".'),
      color('muted', 'muted', 'Quiet text', '#a09a8d', 'Column heads, ages, notes and other quiet text.'),
    ],
  },
  {
    id: 'tags',
    name: 'Screen check tags',
    colors: [
      color('tagPanel', 'tag-bg', 'Tag', '#100e0b', 'The tags beside a reward list. Always solid: they sit on bright parchment.'),
      color('tagEdge', 'tag-edge', 'Tag edge', '#8a7044', 'The line around a tag.'),
    ],
  },
  {
    id: 'item',
    name: 'Item colours',
    colors: [
      color('mod', 'mod', 'Modifier', '#8888ff', 'The item\'s modifier lines.'),
      color('modPicked', 'mod-on', 'Picked modifier', '#b9b9ff', 'A modifier line that is in the search.'),
      color('pickedLine', 'chip-on', 'Picked line', '#5c5ca86b', 'Behind a picked line, so usually see-through.'),
      color('pickedLineEdge', 'chip-on-edge', 'Picked line edge', '#9696f059', 'Around a picked line, so usually see-through.'),
      color('prefix', 'prefix', 'Prefix', '#e2765f', 'Prefix marks (P1, P2...).'),
      color('suffix', 'suffix', 'Suffix', '#6fb0ee', 'Suffix marks (S1, S2...).'),
      color('roll', 'roll', 'Special mark', '#b98be8', 'Marks of modifiers that are neither prefix nor suffix.'),
      color('normal', 'normal', 'Normal item', '#d8d4cc', 'Names of normal items.'),
      color('magic', 'magic', 'Magic item', '#8888ff', 'Names of magic items.'),
      color('rare', 'rare', 'Rare item', '#f2dc64', 'Names of rare items.'),
      color('unique', 'unique', 'Unique item', '#d9894a', 'Names of unique items.'),
      color('gem', 'gem', 'Gem', '#2fc0b5', 'Names of gems.'),
      color('currency', 'currency', 'Currency', '#c9b98f', 'Names of currency items.'),
      color('corrupted', 'corrupted', 'Corrupted', '#e03a2a', 'The word Corrupted.'),
    ],
  },
  {
    id: 'signals',
    name: 'Signals',
    colors: [
      color('online', 'online', 'Online, rising', '#4fd16b', 'A seller who is online, and prices going up.'),
      color('offline', 'offline', 'Offline', '#6b6660', 'A seller who is offline.'),
      color('danger', 'danger', 'Error, falling', '#ff6e5a', 'Errors, and prices going down.'),
      color('warning', 'warning', 'Warning', '#f1c76b', 'Warnings.'),
      color('reliabilityVeryHigh', 'rel-very-high', 'Reliability: very high', '#4fe08a', 'How sure the price estimate is.'),
      color('reliabilityHigh', 'rel-high', 'Reliability: high', '#5fd06f', 'How sure the price estimate is.'),
      color('reliabilityModerate', 'rel-moderate', 'Reliability: moderate', '#e8bd4f', 'How sure the price estimate is.'),
      color('reliabilityLow', 'rel-low', 'Reliability: low', '#ef8f4c', 'How sure the price estimate is.'),
      color('reliabilityVeryLow', 'rel-very-low', 'Reliability: very low', '#ff5f4f', 'How sure the price estimate is.'),
    ],
  },
];

export const THEME_COLORS: ThemeColor[] = THEME_COLOR_GROUPS.flatMap((g) => g.colors);
const COLOR_KEYS = THEME_COLORS.map((c) => c.key);
const COLOR_BY_KEY = new Map(THEME_COLORS.map((c) => [c.key, c]));

/** The four colours that make a theme: the editor works out the shades of each from it. */
export const MAIN_COLORS = ['panel', 'frameBright', 'accent', 'text'] as const;
export type MainColor = (typeof MAIN_COLORS)[number];

/** Pictures a theme can use, as files in the same folder. */
export const THEME_PICTURE = /\.(?:png|jpe?g|webp)$/i;
export const PICTURE_MAX = 10 * 1024 * 1024;
export const PICTURE_WIDTH = { min: 40, max: 4000, step: 20, default: 720 } as const;
export const PICTURE_STRENGTH = { min: 0.05, max: 1, step: 0.05, default: 1 } as const;

/** What a theme file says, checked: known keys and good colours only. */
export interface ThemeFile extends StyleHeader {
  /** Only the colours that differ from the theme it is based on. */
  colors: Record<string, string>;
  /** A picture in the same folder, drawn over the panel colour; null takes the base theme's away. */
  picture?: string | null;
  pictureWidth?: number;
  pictureStrength?: number;
}

export interface ThemeReading {
  /** Null when the file isn't JSON. */
  content: ThemeFile | null;
  problems: string[];
}

const FILE_KEYS = ['name', 'author', 'description', 'basedOn', 'colors', 'picture', 'pictureWidth', 'pictureStrength'];

/** A theme file's text (or an AI's answer with one in it). Whatever is wrong is left out and named in problems. */
export function readThemeFile(text: string, file: string): ThemeReading {
  const json = readStyleJson(text);
  if ('error' in json) return { content: null, problems: [json.error] };
  const { raw } = json;
  const problems: string[] = [];
  const content: ThemeFile = { ...readStyleHeader(raw, file, OVERLAY_THEMES.map((t) => t.id), problems), colors: {} };

  if (raw.colors !== undefined && (!raw.colors || typeof raw.colors !== 'object' || Array.isArray(raw.colors))) {
    problems.push('"colors" has to be an object: { "panel": "#0b0a09", ... }.');
  } else {
    for (const [key, value] of Object.entries((raw.colors ?? {}) as Record<string, unknown>)) {
      if (!COLOR_BY_KEY.has(key)) {
        problems.push(`"colors.${key}" is not a colour the overlays have${didYouMean(key, COLOR_KEYS)}.`);
        continue;
      }
      const hex = parseStyleColor(value);
      if (!hex) problems.push(`"colors.${key}" has to be a colour like "#5fa8f0", or "#5fa8f080" for a see-through one.`);
      else if (key === 'panel' && hex.length > 7) {
        problems.push('"colors.panel" can\'t be see-through: the Panel opacity slider sets that. Its colour is used.');
        content.colors.panel = hex.slice(0, 7);
      } else content.colors[key] = hex;
    }
  }

  if (raw.picture === null || raw.picture === '') content.picture = null;
  else if (raw.picture !== undefined) {
    if (typeof raw.picture !== 'string' || /[\\/:]/.test(raw.picture)) {
      problems.push('"picture" has to be the name of a file in this folder, such as "stars.png", without a path.');
    } else if (!THEME_PICTURE.test(raw.picture)) problems.push(`"picture": "${raw.picture}" has to be a PNG, JPG or WebP file.`);
    else content.picture = raw.picture;
  }
  const number = (key: 'pictureWidth' | 'pictureStrength', limits: { min: number; max: number }): void => {
    const value = raw[key];
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isFinite(value)) problems.push(`"${key}" has to be a number from ${limits.min} to ${limits.max}.`);
    else {
      content[key] = Math.min(limits.max, Math.max(limits.min, value));
      if (content[key] !== value) problems.push(`"${key}" goes from ${limits.min} to ${limits.max}: ${content[key]} is used.`);
    }
  };
  number('pictureWidth', PICTURE_WIDTH);
  number('pictureStrength', PICTURE_STRENGTH);

  for (const key of Object.keys(raw)) {
    if (FILE_KEYS.includes(key) || key === '$schema') continue;
    problems.push(
      COLOR_BY_KEY.has(key) ? `"${key}" belongs inside "colors".` : `"${key}" is not a key of a theme file${didYouMean(key, FILE_KEYS)}.`,
    );
  }
  return { content, problems };
}

/** The file's text for a theme, its keys in the guide's order. */
export function writeThemeFile(content: ThemeFile): string {
  const colors = Object.fromEntries(COLOR_KEYS.filter((k) => content.colors[k]).map((k) => [k, content.colors[k]]));
  const ordered = Object.fromEntries(FILE_KEYS.map((k) => [k, k === 'colors' ? colors : content[k as keyof ThemeFile]]).filter(([, v]) => v !== undefined));
  return JSON.stringify(ordered, null, 2) + '\n';
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (parts: readonly number[]): string => '#' + parts.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('');
/** `share` of b in a. */
const mix = (a: string, b: string, share: number): string => {
  const [x, y] = [rgb(a), rgb(b)];
  return toHex(x.map((n, i) => n + (y[i]! - n) * share));
};

/** Panels' dark glass: under cards and number columns, so no speck of a picture beside a number reads as a decimal point. */
const glass = ([r, g, b]: readonly number[]): string => `rgba(${r}, ${g}, ${b}, 0.6)`;

/**
 * The theme a file describes. pictureUrl gives the address of a picture in the
 * folder, or null when it isn't there (themeProblems says so).
 */
export function themeFromFile(id: string, content: ThemeFile, pictureUrl: (file: string) => string | null): OverlayTheme {
  const base = themeById(content.basedOn ?? '');
  const { colors } = content;
  const panel = colors.panel ? rgb(colors.panel) : base.panel;
  const vars = { ...base.vars };

  const url = content.picture ? pictureUrl(content.picture) : null;
  let art = content.picture === undefined ? base.art : undefined;
  if (content.picture && url) art = { file: content.picture, width: PICTURE_WIDTH.default, url };
  if (art) {
    art = { ...art, ...(content.pictureWidth && { width: content.pictureWidth }), ...(content.pictureStrength && { strength: content.pictureStrength }) };
  }
  // Galaxy's glass and title bar tint are for its own picture and panel.
  const ownLook = content.picture !== undefined || !!colors.panel;
  if (base.art && ownLook) for (const name of ['bg-raised', 'number-shade']) delete vars[name];
  if (art && ownLook) {
    vars['bg-raised'] = glass(panel);
    vars['number-shade'] = `linear-gradient(${glass(panel)}, ${glass(panel)})`;
  }
  if (ownLook || colors.titleBarTop || colors.titleBarBottom) delete vars['bar-art'];

  for (const [key, hex] of Object.entries(colors)) {
    const entry = COLOR_BY_KEY.get(key);
    if (entry && key !== 'panel') vars[entry.css] = hex;
  }
  return { id, name: content.name, blurb: content.description ?? `Based on ${base.name}.`, panel, vars, ...(art && { art }) };
}

/** Every colour of a theme as a file would write it, the ones it leaves to styles.css too. */
export function themeColors(theme: OverlayTheme): Record<string, string> {
  return Object.fromEntries(
    THEME_COLORS.map(({ key, css, standard }) => [key, key === 'panel' ? toHex(theme.panel) : cssHex(theme.vars[css]) ?? standard]),
  );
}

/** "rgba(16, 7, 32, 0.6)" or a hex colour as hex. */
function cssHex(value: string | undefined): string | null {
  const parts = /^rgba?\(([\d., ]+)\)$/.exec(value ?? '')?.[1]?.split(',').map(Number);
  if (!parts) return parseStyleColor(value);
  const alpha = parts[3] ?? 1;
  return toHex(parts.slice(0, 3)) + (alpha < 1 ? Math.round(alpha * 255).toString(16).padStart(2, '0') : '');
}

/**
 * The shades that go with a main colour, for the editor: `all` is every colour
 * of the theme with the new main one already in it. The shares are the
 * built-in themes' own, roughly.
 */
export function shadesFor(main: MainColor, all: Record<string, string>): Record<string, string> {
  const panel = all.panel!;
  const bright = all.frameBright!.slice(0, 7);
  const accent = all.accent!.slice(0, 7);
  const text = all.text!.slice(0, 7);
  const frames = {
    titleBarTop: mix(panel, bright, 0.12),
    titleBarBottom: mix(panel, bright, 0.04),
    edge: mix(panel, bright, 0.24),
    cardEdge: mix(panel, bright, 0.19),
    itemEdge: mix(panel, bright, 0.26),
    controlEdge: mix(panel, bright, 0.36),
    frame: mix(panel, bright, 0.38),
    buttonTop: mix(panel, bright, 0.15),
    buttonBottom: mix(panel, bright, 0.03),
    buttonHoverTop: mix(panel, bright, 0.24),
    buttonHoverBottom: mix(panel, bright, 0.07),
    tagPanel: mix(panel, '#000000', 0.1),
    tagEdge: bright,
  };
  const highlights = {
    accentBright: mix(accent, '#ffffff', 0.32),
    onAccent: mix(accent, '#000000', 0.9),
    highlight: mix(accent, '#ffffff', 0.45),
    highlightDim: mix(accent, panel, 0.35),
  };
  const texts = {
    softText: mix(text, panel, 0.07),
    titleText: mix(text, panel, 0.14),
    label: mix(text, panel, 0.32),
    muted: mix(text, panel, 0.35),
  };
  if (main === 'panel') return { ...frames, highlightDim: highlights.highlightDim, ...texts };
  return main === 'frameBright' ? frames : main === 'accent' ? highlights : texts;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast of two solid colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Text that small needs this much contrast to be read (WCAG AA). */
const READABLE = 4.5;
/** Text colours and what they are drawn on. */
const TEXT_ON: [string, string][] = [
  ...['text', 'softText', 'label', 'muted', 'accentBright', 'highlight', 'mod', 'modPicked', 'rare', 'unique', 'danger', 'warning'].map(
    (key): [string, string] => [key, 'panel'],
  ),
  ['titleText', 'titleBarTop'],
  ['text', 'buttonTop'],
  ['onAccent', 'accentBright'],
  ['text', 'tagPanel'],
  ['highlight', 'tagPanel'],
];

/** What works but may not be meant: text that is hard to read, a light panel. An AI agent can't see the result, so this is told to it as well. */
export function themeNotes(theme: OverlayTheme): string[] {
  const all = themeColors(theme);
  const notes: string[] = [];
  if (luminance(all.panel!) > 0.12) {
    notes.push('"panel" is light. The overlays are drawn for dark panels: some shadows and tints will look wrong on it.');
  }
  for (const [ink, paper] of TEXT_ON) {
    const ratio = contrast(all[ink]!, all[paper]!);
    if (ratio < READABLE) notes.push(`"${ink}" (${all[ink]}) is hard to read on "${paper}" (${all[paper]}): contrast ${ratio.toFixed(1)}, aim for ${READABLE} or more.`);
  }
  return notes;
}

/** The mistake readThemeFile can't see: a picture that isn't in the folder. */
export function pictureProblem(content: ThemeFile, pictureUrl: (file: string) => string | null): string[] {
  if (!content.picture || pictureUrl(content.picture)) return [];
  return [`"picture": there is no "${content.picture}" in this folder, or it is over ${PICTURE_MAX / 1024 / 1024} MB.`];
}

/** "custom:ocean" for ocean.json. */
export const themeIdOf = (file: string): string => CUSTOM_THEME + file.replace(/\.json$/i, '');

/** One of the player's theme files, as the Appearance page and the overlays use it. */
export interface CustomTheme {
  id: string;
  file: string;
  content: ThemeFile;
  theme: OverlayTheme;
  problems: string[];
  notes: string[];
  /** The file can't be read right now, so this is how it was before (or, never read, its base). */
  stale?: boolean;
}

/** A file's theme. `before` is what it was at the last look: it stays in use while the file isn't valid JSON. */
export function customTheme(file: string, text: string, pictureUrl: (file: string) => string | null, before?: CustomTheme): CustomTheme {
  const id = themeIdOf(file);
  const { content, problems } = readThemeFile(text, file);
  if (!content) {
    if (before) return { ...before, problems, notes: [], stale: true };
    const empty: ThemeFile = { name: file.replace(/\.json$/i, ''), colors: {} };
    return { id, file, content: empty, theme: themeFromFile(id, empty, pictureUrl), problems, notes: [], stale: true };
  }
  const theme = themeFromFile(id, content, pictureUrl);
  return { id, file, content, theme, problems: [...problems, ...pictureProblem(content, pictureUrl)], notes: themeNotes(theme) };
}

// ---------------------------------------------------------------- The guide

/** A whole theme file for the guide: a real one, so test/custom-themes.test.ts can check that it is right. */
export const EXAMPLE_THEME: ThemeFile = {
  name: 'Deep Sea',
  author: 'You',
  description: 'Blue-black water with teal light.',
  basedOn: 'midnight',
  colors: {
    panel: '#071318',
    titleBarTop: '#10262e',
    titleBarBottom: '#0a181e',
    edge: '#17323b',
    cardEdge: '#142b33',
    itemEdge: '#193640',
    controlEdge: '#224751',
    frame: '#234a55',
    frameBright: '#4d9aa8',
    buttonTop: '#122b33',
    buttonBottom: '#08171c',
    buttonHoverTop: '#183843',
    buttonHoverBottom: '#0c2027',
    accent: '#35c6c0',
    accentBright: '#7ce6df',
    onAccent: '#031413',
    highlight: '#a5f0e6',
    highlightDim: '#268f8f',
    text: '#e0f0f2',
    softText: '#cfe3e6',
    titleText: '#bcd5d9',
    label: '#92aeb3',
    muted: '#8aa6ab',
    tagPanel: '#061014',
    tagEdge: '#4d9aa8',
  },
};

/** AGENTS.md in the themes folder: everything a person or an AI agent needs to write a theme. */
export function themeGuide(): string {
  const cell = (text: string): string => text.replace(/\|/g, '\\|');
  const tables = THEME_COLOR_GROUPS.map(
    (g) =>
      `### ${g.name}\n\n| Key | Game tooltip's | What it paints |\n| --- | --- | --- |\n${g.colors.map((c) => `| \`${c.key}\` | \`${c.standard}\` | ${cell(c.paints)} |`).join('\n')}`,
  ).join('\n\n');
  const builtIns = OVERLAY_THEMES.map((t) => {
    const all = themeColors(t);
    return `| \`${t.id}\` | ${cell(t.blurb)} | ${MAIN_COLORS.map((k) => `\`${all[k]}\``).join(' | ')} |`;
  }).join('\n');
  return `# PoE2 Buddy overlay themes

Every \`.json\` file in this folder is a colour theme for PoE2 Buddy's
overlays: the price check and its listings, mod tiers, screen check tags, map
biomes, the crafting simulator and the campaign guide. They sit on top of Path
of Exile 2, a dark game, and are styled like its item tooltips.

PoE2 Buddy writes this file and replaces it when it updates, so don't keep
notes in it.

## Making a theme

1. Write one file here, such as \`deep-sea.json\` (UTF-8, plain JSON: no
   comments, no trailing commas). Its file name is the theme's id.
2. While PoE2 Buddy runs it picks the file up within a second. The theme shows
   under **Overlay appearance > Your themes**; the player clicks it to use it.
   When it is the one in use, every save restyles the open overlays at once.
3. Read \`_check.json\` in this folder. The app writes it after each look:
   \`problems\` are mistakes (that part of the file is left out) and \`notes\`
   are things to think about, such as text that is hard to read. Fix both.
   If its \`checkedAt\` is older than your file, the app isn't running.

Change a theme by saving its file again. Don't edit files the player didn't
ask you to change, and leave \`config.json\` in the settings folder alone: the
player picks the theme in the app.

## The file

\`\`\`json
${writeThemeFile(EXAMPLE_THEME).trim()}
\`\`\`

- \`name\` (needed): shown in the app, up to 60 characters.
- \`author\`, \`description\`: optional. The description is the line under the name.
- \`basedOn\`: a built-in theme's id. Every colour you leave out comes from it.
  Without it that is \`tooltip\`.
- \`colors\`: any of the keys below. A colour is \`"#rrggbb"\`, or \`"#rrggbbaa"\`
  for a see-through one.
- \`picture\`: optional. A PNG, JPG or WebP file in this folder (the name only,
  up to ${PICTURE_MAX / 1024 / 1024} MB), drawn over the panel colour from the top middle and repeated.
  Best is a seamless, mostly see-through tile. \`null\` takes away the picture
  of the theme it is based on (\`galaxy\` has one).
- \`pictureWidth\`: how wide the picture is drawn, in pixels (${PICTURE_WIDTH.min} to ${PICTURE_WIDTH.max};
  ${PICTURE_WIDTH.default} without it). The panels are 400 to 700 wide.
- \`pictureStrength\`: ${PICTURE_STRENGTH.min} to 1. Start near 0.3 for a photo or a busy picture.

Fonts, text size and panel opacity are the player's own settings, not the
theme's.

## Making it look good

- Keep \`panel\` very dark and nearly neutral, with a hint of the theme's hue.
  The overlays have dark shadows and tints that a light panel breaks.
- Four colours carry the theme: \`panel\`, \`frameBright\`, \`accent\` and
  \`text\`. The rest are shades of them. Edges, bars and buttons are steps
  between \`panel\` and \`frameBright\`; \`accentBright\` and \`highlight\` are
  lighter than \`accent\`; \`label\` and \`muted\` are \`text\` dimmed by a third.
- Set all of the panel, button, highlight, text and tag colours. A few left
  over from the base theme look like mistakes.
- Text needs a contrast of ${READABLE} or more against what it sits on.
- Players know the item colours from the game (blue mods, yellow rares, orange
  uniques), so leave them out unless asked, or keep the hue and only shift it.
  The plate behind an item's name always has its rarity's colour.
- Prefix and suffix, and the reliability colours, must stay easy to tell apart.

## Colours

${tables}

## Built-in themes

| Id | Look | \`panel\` | \`frameBright\` | \`accent\` | \`text\` |
| --- | --- | --- | --- | --- | --- |
${builtIns}
`;
}

/** What "Copy AI instructions" copies: works for an agent that can write files and for a chat that can't. */
export function aiInstructions(dir: string): string {
  return `Make me a colour theme for the overlays of PoE2 Buddy, a Path of Exile 2 app. If I haven't said how it should look, ask me first.

If you can write files on this PC, save the theme as a new .json file in this folder, then read _check.json there and fix what it says:
${dir}

If you can't, answer with the whole JSON file in one code block. I'll copy it and press "Paste theme" in the app.

The guide to the file follows.

${themeGuide()}`;
}
