import { didYouMean, parseStyleColor, readStyleHeader, readStyleJson, type StyleHeader } from '../style-file';
import type { Rgba } from './style';
import {
  DEFAULT_THEME,
  distinctLooks,
  FILTER_THEMES,
  LOOK_PARTS,
  looksRecord,
  NEVERSINK_LOOKS,
  settleLook,
  THEME_SLOTS,
  themeById,
  themeLook,
  type FilterTheme,
  type LookPart,
  type ThemeLook,
  type ThemeSlot,
} from './themes';

/**
 * A player's own filter styles: one JSON file each in the app's
 * styles/loot-filter folder, made with the designer's editor, by hand, or by
 * the player's AI, which reads styleGuide() there first (AGENTS.md).
 *
 *   { "name": "Cherry Cola", "basedOn": "neversink",
 *     "colors": { "currencyA": { "text": "#ffffff", "border": "#ffffff", "background": "#a01030" } } }
 *
 * Nothing in a file can break the app or a filter: what it gets wrong is
 * left as in the style it is based on, and said in `problems`. Overlay themes
 * are files of the same shape (../style-file.ts has what the two share).
 */

export interface LookInfo {
  group: string;
  /** What drops in this look, for people. */
  label: string;
  /** A drop to show it on when the open filter has none, with NeverSink's font size. */
  sample: string;
  size: number;
}

/** Every look, group by group, strongest first. */
export const LOOK_INFO: Record<ThemeSlot, LookInfo> = {
  jackpot: { group: 'Currency', label: 'Jackpot: the best drops of every kind', sample: 'Mirror of Kalandra', size: 45 },
  currencyA: { group: 'Currency', label: 'Currency, runes and essences, tier A', sample: 'Divine Orb', size: 45 },
  currencyB: { group: 'Currency', label: 'Currency, runes and essences, tier B', sample: 'Orb of Annulment', size: 42 },
  currencyC: { group: 'Currency', label: 'Currency, runes and essences, tier C', sample: 'Exalted Orb', size: 42 },
  currencyD: { group: 'Currency', label: 'Currency, runes and essences, tier D', sample: 'Regal Orb', size: 40 },
  currencyE: { group: 'Currency', label: 'Currency, runes and essences, tier E', sample: 'Orb of Augmentation', size: 40 },
  currencySupply: { group: 'Currency', label: 'Cheap supplies', sample: 'Orb of Transmutation', size: 38 },
  currencyPlain: { group: 'Currency', label: 'Shards and scrolls', sample: 'Alchemy Shard', size: 35 },
  currencyWisdom: { group: 'Currency', label: 'Wisdom scrolls early in the campaign', sample: 'Scroll of Wisdom', size: 40 },
  goldHuge: { group: 'Currency', label: 'Gold, huge piles', sample: '5,000 Gold', size: 40 },
  goldLarge: { group: 'Currency', label: 'Gold, big piles', sample: '650 Gold', size: 36 },
  goldSmall: { group: 'Currency', label: 'Gold, small piles', sample: '40 Gold', size: 32 },
  uniqueA: { group: 'Uniques', label: 'Uniques and lineage gems, valuable', sample: 'Heavy Belt', size: 45 },
  uniqueX: { group: 'Uniques', label: 'Uniques that may be valuable, by base', sample: 'Diamond', size: 42 },
  uniqueExceptional: { group: 'Uniques', label: 'Uniques with extra sockets or quality', sample: 'Knight Armour', size: 42 },
  uniqueB: { group: 'Uniques', label: 'Uniques, middling', sample: 'Amber Amulet', size: 42 },
  uniqueC: { group: 'Uniques', label: 'Uniques, cheap', sample: 'Altar Robe', size: 40 },
  fragmentA: { group: 'Fragments', label: 'Fragments, keys and tablets, tier A', sample: 'Breachstone', size: 45 },
  fragmentB: { group: 'Fragments', label: 'Fragments, keys and tablets, tier B', sample: 'Breach Tablet', size: 42 },
  fragmentC: { group: 'Fragments', label: 'Fragments, keys and tablets, tier C', sample: 'Djinn Barya', size: 42 },
  fragmentD: { group: 'Fragments', label: 'Fragments, keys and tablets, tier D', sample: 'Inscribed Ultimatum', size: 40 },
  fragmentE: { group: 'Fragments', label: 'Fragments, tier E', sample: 'Fragment', size: 38 },
  splinterLow: { group: 'Fragments', label: 'Single splinters', sample: 'Breach Splinter', size: 38 },
  xenoA: { group: 'Bloodvials and Verisium', label: 'Bloodvials and their materials, tier A', sample: 'Bloodvial of Komaki', size: 45 },
  xenoB: { group: 'Bloodvials and Verisium', label: 'The same, tier B, and 1,000 Verisium', sample: 'Bloodvial of Eldra', size: 42 },
  xenoC: { group: 'Bloodvials and Verisium', label: 'The same, tier C, and 150 Verisium', sample: 'Sanguar Oil', size: 42 },
  xenoD: { group: 'Bloodvials and Verisium', label: 'The same, tier D, and any Verisium', sample: 'Verisium', size: 40 },
  xenoE: { group: 'Bloodvials and Verisium', label: 'The same, tier E', sample: 'Bloodvial material', size: 38 },
  mapHighest: { group: 'Waystones', label: 'Tier 15', sample: 'Waystone (Tier 15)', size: 42 },
  mapHigh: { group: 'Waystones', label: 'Tier 12 to 14', sample: 'Waystone (Tier 14)', size: 42 },
  mapLow: { group: 'Waystones', label: 'Tier 1 to 11', sample: 'Waystone (Tier 8)', size: 40 },
  mapSpecialB: { group: 'Waystones', label: 'Tier 16, and tier 14 and up with an enchant or 8 modifiers', sample: 'Waystone (Tier 16)', size: 42 },
  mapSpecialC: { group: 'Waystones', label: 'Lower ones with an enchant or 8 modifiers', sample: 'Enchanted Waystone', size: 42 },
  mapUpgrade: { group: 'Waystones', label: 'A tier above the maps you run (border only)', sample: 'Waystone upgrade', size: 42 },
  decoBlack: { group: 'Waystones', label: 'Plain border on tier 12 and up, and on rare gear', sample: 'Waystone border', size: 42 },
  decoGrey: { group: 'Waystones', label: 'Plain border on tier 1 to 11', sample: 'Waystone border', size: 40 },
  exoticB: { group: 'Special gear', label: 'Rarest bases, and extra sockets or quality', sample: 'Dusk Ring', size: 42 },
  exoticC: { group: 'Special gear', label: 'Special bases, a step down, and top white gear', sample: 'Biostatic Ring', size: 40 },
  exoticMod: { group: 'Special gear', label: 'Gear with a sought-after modifier', sample: 'Rare Sceptre', size: 42 },
  artifactHigh: { group: 'Special gear', label: 'Gear with exceptional sockets or quality', sample: 'Alpha Talisman', size: 42 },
  artifact: { group: 'Special gear', label: 'Fishing rods', sample: 'Fishing Rod', size: 40 },
  chanceA: { group: 'Special gear', label: 'White bases to chance into a unique, best', sample: 'Heavy Belt', size: 45 },
  chanceB: { group: 'Special gear', label: 'White bases to chance into a unique, others', sample: 'Silver Charm', size: 40 },
  ecoCraftA: { group: 'Special gear', label: 'White bases that sell, best', sample: 'White crafting base', size: 45 },
  ecoCraftB: { group: 'Special gear', label: 'White bases that sell, others', sample: 'White crafting base', size: 40 },
  jewelleryTiered: { group: 'Jewellery and jewels', label: 'Unidentified rare rings, amulets and belts, best', sample: 'Gold Amulet', size: 42 },
  jewelleryBg: { group: 'Jewellery and jewels', label: 'Rare rings, amulets and belts', sample: 'Amethyst Ring', size: 42 },
  jewelRare: { group: 'Jewellery and jewels', label: 'Rare jewels', sample: 'Rare Ruby', size: 42 },
  jewelMagic: { group: 'Jewellery and jewels', label: 'Magic jewels', sample: 'Emerald', size: 42 },
  jewelMagicLow: { group: 'Jewellery and jewels', label: 'Common special rings', sample: 'Breach Ring', size: 38 },
  jewelleryDeco: { group: 'Jewellery and jewels', label: 'Rares that take one or two slots (border only)', sample: 'Small rare', size: 40 },
  gemTop: { group: 'Gems', label: 'Uncut gems, highest levels', sample: 'Uncut Skill Gem (Level 19)', size: 42 },
  gem: { group: 'Gems', label: 'Uncut gems, and gems with extra levels or quality', sample: 'Uncut Spirit Gem', size: 42 },
  magicDrop: { group: 'Everyday gear', label: 'Good magic gear', sample: 'Magic Quarterstaff', size: 42 },
  rareDark: { group: 'Everyday gear', label: 'Good rare gear', sample: 'Rare Quarterstaff', size: 40 },
  weakRare: { group: 'Everyday gear', label: 'Weaker rare gear', sample: 'Rare Focus', size: 38 },
  weakRareLow: { group: 'Everyday gear', label: 'Weakest rare gear', sample: 'Rare Quiver', size: 32 },
  ilvl82: { group: 'Everyday gear', label: 'Rares at the highest item level (text only)', sample: 'Item level 82 rare', size: 40 },
  corruptHigh: { group: 'Everyday gear', label: 'Corrupted, with something extra (border only)', sample: 'Corrupted rare, enchanted', size: 40 },
  corrupt: { group: 'Everyday gear', label: 'Corrupted rares (border only)', sample: 'Corrupted rare', size: 40 },
  topBase: { group: 'Everyday gear', label: 'White and magic bases at item level 82 (border only)', sample: 'Item level 82 base', size: 38 },
  salvage: { group: 'Everyday gear', label: 'Quality or sockets worth salvaging (border only)', sample: 'Gear to salvage', size: 38 },
  salvageLow: { group: 'Everyday gear', label: 'A little to salvage (border only)', sample: 'Gear to salvage', size: 35 },
  vendor: { group: 'Everyday gear', label: 'Leftover gear early in the campaign', sample: 'Leftover gear', size: 32 },
  removerMagic: { group: 'Everyday gear', label: 'Magic gear with nothing special', sample: 'Magic gear', size: 32 },
  removerNormal: { group: 'Everyday gear', label: 'White gear with nothing special', sample: 'White gear', size: 32 },
  flaskHigh: { group: 'Flasks and charms', label: 'Best ones, for endgame', sample: 'Ultimate Life Flask', size: 40 },
  flask: { group: 'Flasks and charms', label: 'All others', sample: 'Golden Charm', size: 40 },
  quest: { group: 'Everything else', label: 'Quest items and strongbox keys', sample: 'Bronze Key', size: 42 },
  unknown: { group: 'Everything else', label: 'New items the filter does not know: keep it loud', sample: 'New item', size: 45 },
  unremarkable: { group: 'Everything else', label: 'Junk that still shows on a low loot level', sample: 'Plain gear', size: 26 },
  minimize: { group: 'Everything else', label: 'Hidden gear (background only)', sample: 'Hidden gear', size: 18 },
  hideLayer: { group: 'Everything else', label: 'Hidden junk', sample: 'Hidden gear', size: 18 },
};

/** The looks in the order people read them, by group. */
export const LOOK_GROUPS: { name: string; slots: ThemeSlot[] }[] = (() => {
  const groups = new Map<string, ThemeSlot[]>();
  for (const slot of Object.keys(LOOK_INFO) as ThemeSlot[]) {
    const { group } = LOOK_INFO[slot];
    groups.set(group, [...(groups.get(group) ?? []), slot]);
  }
  return [...groups].map(([name, slots]) => ({ name, slots }));
})();

/** Whether NeverSink sets this colour of a look: if so every style has it. */
export function lookNeeds(slot: ThemeSlot, part: LookPart): boolean {
  return !!themeLook(DEFAULT_THEME, slot)[part];
}

// ---------------------------------------------------------------------------
// Colours

/** A colour as a style file writes it. */
export function readColor(value: unknown): Rgba | undefined {
  const hex = parseStyleColor(value);
  if (!hex) return undefined;
  const v = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return { r: v(1), g: v(3), b: v(5), a: hex.length === 9 ? v(7) : 255 };
}

/** The shortest way to write it: no alpha when it is solid. */
export function writeColor({ r, g, b, a }: Rgba): string {
  return `#${(a === 255 ? [r, g, b] : [r, g, b, a]).map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
}

/** WCAG contrast of two colours laid over the game's dark ground: 1 is the same colour, 21 black on white. */
export function contrast(text: Rgba, background: Rgba): number {
  // Labels with no background of their own sit on near-black.
  const over = (c: Rgba, under: number[]) => [c.r, c.g, c.b].map((v, i) => (v * c.a + under[i]! * (255 - c.a)) / 255);
  const ground = over(background, [12, 12, 12]);
  const light = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [a, b] = [light(over(text, ground)), light(ground)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Under this a label is a chore to read; the built-in styles all stay above it. */
export const MIN_CONTRAST = 2;
const NO_BACKGROUND: Rgba = { r: 0, g: 0, b: 0, a: 240 };

// ---------------------------------------------------------------------------
// Files

export interface StyleSource extends StyleHeader {
  /** The built-in style anything left out comes from. */
  basedOn: string;
  looks: Record<ThemeSlot, ThemeLook>;
}

/** A style file as the app read it. */
export interface CustomStyle {
  file: string;
  name: string;
  /** Unset when the file can't be used; `problems` says why. */
  theme?: FilterTheme;
  source?: StyleSource;
  /** What was wrong and so left out, in words for the player and their AI. */
  problems: string[];
  /** What works but may not be meant, such as text that is hard to read. */
  notes: string[];
}

export const MAX_STYLE_NAME = 40;
const BASE_IDS = FILTER_THEMES.map((t) => t.id);
const BUILT_IN_NAMES = new Set(FILTER_THEMES.flatMap((t) => [t.name.toLowerCase(), t.header.toLowerCase()]));
const SLOT_BY_KEY = new Map(THEME_SLOTS.map((slot) => [slot.toLowerCase(), slot]));

/** Why a name can't be used, or undefined when it can. */
export function styleNameProblem(name: string): string | undefined {
  if (!name) return 'Give the style a name.';
  if (name.length > MAX_STYLE_NAME) return `The name is too long: keep it to ${MAX_STYLE_NAME} characters.`;
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(name)) return 'The name has line breaks or control characters in it.';
  if (BUILT_IN_NAMES.has(name.toLowerCase())) return `${name} is one of the app's own styles. Pick another name.`;
  return undefined;
}

/** Whether two names are the same style's: case makes no difference. */
export function sameStyleName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Every look of a style. */
export function looksOf(theme: FilterTheme): Record<ThemeSlot, ThemeLook> {
  return Object.fromEntries(THEME_SLOTS.map((slot) => [slot, themeLook(theme, slot)])) as Record<ThemeSlot, ThemeLook>;
}

/** The theme a style's looks make. `file` keeps styles apart. */
export function customTheme(file: string, source: StyleSource): FilterTheme {
  const looks = distinctLooks(source.looks);
  const color = (slot: ThemeSlot, part: LookPart) => {
    const c = looks[slot][part]?.rgba;
    return c ? writeColor({ ...c, a: 255 }) : '#888888';
  };
  return {
    id: `custom:${file}`,
    name: source.name,
    header: source.name,
    blurb: source.description ?? (source.author ? `By ${source.author}` : ''),
    swatches: [color('jackpot', 'background'), color('currencyA', 'background'), color('uniqueA', 'background'), color('fragmentA', 'background')],
    looks: looksRecord(looks),
    custom: true,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const shown = (v: unknown) => (JSON.stringify(v) ?? String(v)).slice(0, 40);

/** Reads a style file, or an AI's answer with one in it. Never throws. */
export function readFilterStyle(file: string, text: string): CustomStyle {
  const fileName = file.replace(/\.json$/i, '');
  const failed = (name: string, ...problems: string[]): CustomStyle => ({ file, name, problems, notes: [] });
  const json = readStyleJson(text);
  if ('error' in json) return failed(fileName, json.error);

  const problems: string[] = [];
  const { basedOn = DEFAULT_THEME.id, ...header } = readStyleHeader(json.raw, file, BASE_IDS, problems);
  const badName = styleNameProblem(header.name);
  if (badName) return failed(header.name.slice(0, MAX_STYLE_NAME) || fileName, badName);
  const { colors } = json.raw;
  if (!isObject(colors)) return failed(header.name, 'It has no "colors": { ... } with looks in it.');

  const looks = looksOf(themeById(basedOn) ?? DEFAULT_THEME);
  let used = 0;
  for (const [key, value] of Object.entries(colors)) {
    const slot = SLOT_BY_KEY.get(key.toLowerCase());
    if (!slot) {
      problems.push(`"${key.slice(0, 40)}": there is no look with this name${didYouMean(key.slice(0, 40), THEME_SLOTS)}.`);
      continue;
    }
    if (!isObject(value)) {
      problems.push(`"${slot}" has to be an object: { "text": "#ffffff", "border": "#ffffff", "background": "#a01030" }.`);
      continue;
    }
    const look: Partial<Record<LookPart, Rgba>> = Object.fromEntries(LOOK_PARTS.flatMap((p) => (looks[slot][p] ? [[p, looks[slot][p]!.rgba]] : [])));
    for (const [part, color] of Object.entries(value)) {
      const p = LOOK_PARTS.find((known) => known === part);
      if (!p) {
        problems.push(`"${slot}": a look has text, border and background, not "${part.slice(0, 40)}".`);
        continue;
      }
      if (color === null || color === 'none') {
        if (lookNeeds(slot, p)) problems.push(`"${slot}": it needs a ${p} colour. For a see-through one, write "#00000000".`);
        else {
          delete look[p];
          used++;
        }
        continue;
      }
      const rgba = readColor(color);
      if (!rgba) {
        problems.push(`"${slot}": ${shown(color)} is not a colour for its ${p}. Write it as "#rrggbb" or "#rrggbbaa".`);
        continue;
      }
      look[p] = rgba;
      used++;
    }
    looks[slot] = settleLook(slot, look);
  }
  if (!used) return failed(header.name, 'It has no colours the app can use.', ...problems);

  const source: StyleSource = { ...header, basedOn, looks };
  return { file, name: header.name, theme: customTheme(file, source), source, problems, notes: hardToRead(looks).map((slot) => `"${slot}": the text is hard to read on its background. Make one lighter or darker.`) };
}

/** Looks whose text is a chore to read on their background. */
export function hardToRead(looks: Record<ThemeSlot, ThemeLook>): ThemeSlot[] {
  return THEME_SLOTS.filter((slot) => {
    const { text, background } = looks[slot];
    return !!text && text.rgba.a > 0 && contrast(text.rgba, background?.rgba ?? NO_BACKGROUND) < MIN_CONTRAST;
  });
}

/** Reads a folder's files. A name two files share counts for the first one only: filters know a style by its name. */
export function readFilterStyles(files: { file: string; text: string }[]): CustomStyle[] {
  const byName = new Map<string, string>();
  return files.map(({ file, text }) => {
    const style = readFilterStyle(file, text);
    if (!style.theme) return style;
    const other = byName.get(style.name.toLowerCase());
    if (other) return { file, name: style.name, problems: [`${other} already has the name ${style.name}. Give this one its own.`], notes: [] };
    byName.set(style.name.toLowerCase(), file);
    return style;
  });
}

/** A style as a file, every look on a line of its own. */
export function writeStyleFile(source: StyleSource): string {
  const looks = Object.keys(LOOK_INFO).map((key) => {
    const slot = key as ThemeSlot;
    const parts = LOOK_PARTS.flatMap((p) => {
      const c = source.looks[slot][p];
      return c ? [`"${p}": "${writeColor(c.rgba)}"`] : [];
    });
    return `    "${slot}": { ${parts.join(', ')} }`;
  });
  const head = [
    `  "name": ${JSON.stringify(source.name)},`,
    ...(source.author ? [`  "author": ${JSON.stringify(source.author)},`] : []),
    ...(source.description ? [`  "description": ${JSON.stringify(source.description)},`] : []),
    `  "basedOn": ${JSON.stringify(source.basedOn)},`,
  ];
  return `{\n${head.join('\n')}\n  "colors": {\n${looks.join(',\n')}\n  }\n}\n`;
}

// ---------------------------------------------------------------------------
// Instructions for the player's AI

/** AGENTS.md of the style folder. */
export function styleGuide(): string {
  const parts = (slot: ThemeSlot) => {
    const [text, border, background] = NEVERSINK_LOOKS[slot].split(' ').map((c) => (c === '-' ? 'none' : c.replace(/^(#\w{6})ff$/, '$1')));
    return `| \`${slot}\` | ${LOOK_INFO[slot].label} | ${text} | ${border} | ${background} |`;
  };
  const table = LOOK_GROUPS.map(
    ({ name, slots }) => `### ${name}\n\n| Look | What drops in it | text | border | background |\n| --- | --- | --- | --- | --- |\n${slots.map(parts).join('\n')}`,
  );
  return `# Loot filter styles for PoE2 Buddy

PoE2 Buddy writes this file and replaces it when it updates. Your own files here are never touched.

This folder holds loot filter styles for Path of Exile 2: one JSON file per style. A style recolours the labels of
every drop in a NeverSink or FilterBlade filter. It changes colours only: which drops show, font sizes, light beams,
map icons and sounds stay as they are.

## Making a style

1. Write a new file here, such as \`Cherry Cola.json\` (UTF-8). A name starting with \`_\` is ignored.
2. PoE2 Buddy picks it up as soon as it is saved, no restart needed.
3. Read \`_check.json\` here a second later. While the app is running, it says for every file whether it works
   (\`ok\`), what was left out (\`problems\`) and what may not be meant (\`notes\`). Fix them and save again.
4. The player finds it in the app: Loot Filter Designer, Style page, Your styles. They click it to put it on their
   filter, then press Save. After a change to a style they already use, they click it once more.

Do not edit the player's \`.filter\` files for this: the app recolours them itself and can switch them back.

## The file

\`\`\`json
{
  "name": "Cherry Cola",
  "author": "optional",
  "description": "A few words, shown on its card",
  "basedOn": "neversink",
  "colors": {
    "jackpot": { "text": "#ffffff", "border": "#ffffff", "background": "#d0103a" },
    "currencyA": { "text": "#ffffff", "border": "#ffffff", "background": "#a01030" },
    "currencyB": { "text": "#2a0008", "border": "#2a0008", "background": "#e8607c" }
  }
}
\`\`\`

- \`name\`: up to ${MAX_STYLE_NAME} characters, different from the other styles here and from the app's own
  (${FILTER_THEMES.map((t) => t.name).join(', ')}).
- \`basedOn\`: ${FILTER_THEMES.map((t) => `\`${t.id}\``).join(', ')}. Every look or colour you leave out comes from this
  style, so a full restyle should set all ${THEME_SLOTS.length} looks below.
- \`colors\`: one entry per look, each with \`text\`, \`border\` and \`background\`.
- Colours are \`#rrggbb\`, or \`#rrggbbaa\` for see-through ones (\`00\` clear, \`ff\` solid). No colour names, no \`rgb()\`.
- \`"none"\` leaves a colour unset, which only works where NeverSink's is none too. There, leave it unset unless you
  have a reason: many of those looks are borders laid over another look, and a text colour would paint over it.

## What makes a good one

- Drops flash by in a crowded fight. Text needs strong contrast with its background: aim for 4.5 to 1. The app
  warns under ${MIN_CONTRAST} to 1.
- Labels without a background sit on near-black, so their text should be light.
- Keep the ladder: within a group, tier A should catch the eye most and each step down should be calmer. NeverSink
  goes from white text on a strong colour (A), to black text on that colour (B), to paler ones (C, D), to coloured text
  with no background (E).
- \`jackpot\` should stand out from everything else in the style.
- Keep the groups apart, so currency, uniques, fragments and waystones can be told by colour alone.
- Hidden and worthless looks (\`minimize\`, \`hideLayer\`, \`unremarkable\`, \`vendor\`) should stay faint and mostly
  see-through.
- Two looks may share the same colours. The app then moves one by a step nobody can see, to tell them apart.

## Every look, with NeverSink's colours

${table.join('\n\n')}
`;
}

/** What "Copy AI instructions" hands the player to paste into their AI. */
export function stylePrompt(wish: string, folder: string): string {
  return `Make a loot filter style for PoE2 Buddy, an app for Path of Exile 2.

The look I want: ${wish.trim() || '(ask me first)'}

If you can write files on this PC, save the style as a .json file in this folder:
${folder}
Then check _check.json there, as the guide below says.
If you can't, answer with only the JSON, all of it, in one code block. I'll paste it into the app.

The guide (AGENTS.md in that folder):

${styleGuide()}`;
}
