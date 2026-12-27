import { blocks, findLine, setLine, type FilterBlock, type FilterDocument } from './document';
import { readStyle, type FilterStyle, type Rgba } from './style';

/**
 * Filter styles: whole-filter colour themes, like the styles FilterBlade
 * offers for NeverSink's filter. NeverSink's own styles (Nebula, Cobalt…)
 * only change label colours (text, border, background) and font sizes;
 * beams, minimap icons and sounds stay the same, so tiers still read the
 * same way. These themes do the same with colours only: font sizes stay.
 *
 * Every look NeverSink's filter uses is one "slot" here, written as
 * "text border background" (hex, "-" when the rule does not set it). A theme
 * gives each slot its own look. To switch, each rule's current look is looked
 * up in the current theme to find its slot, then given the new theme's look
 * for that slot. So switching works from any theme to any other and back
 * (to NeverSink's look, byte for byte), and leaves alone every rule whose
 * look is not a theme's: chase bases, the user's own colours, other filters.
 *
 * A player's own style (custom-styles.ts) is a theme too, but its file can
 * change or go missing, and a friend who gets the filter never had it. So a
 * filter in one carries the style's looks as "# @look" lines under its
 * "# STYLE:" line, and those are what switching away reads.
 */

/** NeverSink's looks (1.0, all strictness levels), with the rules that use them. */
export const NEVERSINK_LOOKS = {
  jackpot: '#ff0000ff #ff0000ff #ffffffff', // apex_stier: the S tier
  currencyA: '#ffffffff #ffffffff #f5695aff',
  currencyB: '#000000ff #000000ff #f5695aff',
  currencyC: '#000000ff #000000ff #f58b57ff',
  currencyD: '#000000ff #000000ff #f0b464ff',
  currencyE: '#f0cf84 #f0cf84 -',
  currencySupply: '#dcaf84 #dcaf84 -',
  currencyPlain: '#aa9e82 - -',
  currencyWisdom: '#aa9e82 #aa9e82 -',
  artifact: '#f00000ff #f00000ff #141400ff',
  artifactHigh: '#f00000ff #f00000ff #460014ff',
  exoticB: '#00f0beff #00f0beff #004b1eff',
  exoticC: '#00f0beff - -',
  exoticMod: '#00f0beff #00f0beff #2f004aff',
  corrupt: '- #780000f0 -',
  corruptHigh: '- #fa0000ff -',
  fragmentA: '#ffffffff #ffffffff #dc00ffff',
  fragmentB: '#000000ff #000000ff #dc00ffff',
  fragmentC: '#000000ff #000000ff #b44be1ff',
  fragmentD: '#c84bc8ff #c84bc8ff #32004b',
  fragmentE: '#b44be1ff - -',
  splinterLow: '#c84bc8ff #c84bc8ff -',
  xenoA: '#ffffffff #ffffffff #1c3787ff',
  xenoB: '#000000ff #000000ff #4682e1ff',
  xenoC: '#000000ff #000000ff #7db4f0ff',
  xenoD: '#b4d7f8ff #b4d7f8ff -',
  xenoE: '#b4d7f8ff - -',
  uniqueA: '#ffffffff #ffffffff #bc6025ff',
  uniqueB: '#bc6025ff #bc6025ff #350d0dff',
  uniqueC: '#bc6025ff - -',
  uniqueExceptional: '#000000ff #00f0beff #bc6025ff',
  uniqueX: '#000000ff #000000ff #bc6025ff',
  gemTop: '#14f0f0 #14f0f0 #06003c',
  gem: '#14f0f0 #14f0f0 -',
  jewelleryDeco: '- #dcdc00 -',
  jewelleryBg: '- - #4b4b00',
  jewelRare: '#dcdc00 #dcdc00 #4b4b00',
  jewelleryTiered: '#ffff00ff #dcdc00 #4b4b00',
  jewelMagic: '#0046ffff #0046ffff #1e0046ff',
  jewelMagicLow: '#0046ffff #0046ffff -',
  magicDrop: '- - #1e0046ff',
  rareDark: '- - #141400ff',
  vendor: '- #00000000 #141400b4',
  weakRare: '- - #232323f0',
  weakRareLow: '- - #505050be',
  goldHuge: '#ffffffff #ffffffff #141400ff',
  goldLarge: '#ffffffff #ffffffff -',
  goldSmall: '#b4b4b4 #000000ff #141400b4',
  chanceA: '#7dff59ff #7dff59ff #003200',
  chanceB: '- #00c85f -',
  ecoCraftA: '#ffffffff #ff7f7fff #410000',
  ecoCraftB: '- #ff7f7f #141400ff',
  ilvl82: '#f5af00 - -',
  salvage: '- #b4b4b4 -',
  salvageLow: '- #7f7f7f -',
  topBase: '- #7a5700 -',
  decoBlack: '- #000000ff -',
  decoGrey: '- #c8c8c8ff -',
  mapUpgrade: '- #dc3200ff -',
  mapHigh: '#000000ff - #c8c8c8ff',
  mapHighest: '#000000ff - #ebebebff',
  mapLow: '#ffffffff - #141400ff',
  mapSpecialB: '#911edcff #911edcff #ebdcf5ff',
  mapSpecialC: '#911edcff #911edcff #c8c8c8ff',
  flask: '- #646464 #0a3c28',
  flaskHigh: '- #f5af00 #0a3c28',
  quest: '#4ae63aff - -',
  removerMagic: '#8888ff #000000ff #141400f0',
  removerNormal: '#c8c8c8 #000000ff #141400f0',
  minimize: '- - #14140000',
  unknown: '#00ffffff #00ffffff #ff00ffff',
  unremarkable: '- #00000000 #1414008c',
  hideLayer: '- #00000000 #14140000',
} as const;

export type ThemeSlot = keyof typeof NEVERSINK_LOOKS;
export const THEME_SLOTS = Object.keys(NEVERSINK_LOOKS) as ThemeSlot[];

export interface FilterTheme {
  id: string;
  name: string;
  /** Written into the filter's "# STYLE:" header line. */
  header: string;
  blurb: string;
  /** A few colours that sum the theme up, for pickers. */
  swatches: string[];
  /** Looks that differ from NeverSink's (a theme never drops a colour NeverSink sets). */
  looks: Partial<Record<ThemeSlot, string>>;
  /** A player's own style: filters in it carry its looks. */
  custom?: boolean;
}

/** Shorthand: the same colour for text and border, on a background. */
const tb = (text: string, bg = '-') => `${text} ${text} ${bg}`;

export const FILTER_THEMES: FilterTheme[] = [
  {
    id: 'neversink',
    name: 'NeverSink',
    header: 'DEFAULT',
    blurb: 'The classic FilterBlade look',
    swatches: ['#ff0000', '#f5695a', '#bc6025', '#dc00ff'],
    looks: {},
  },
  {
    id: 'blossom',
    name: 'Blossom',
    header: 'BLOSSOM',
    blurb: 'Pinks, rose gold and lavender',
    swatches: ['#e6007a', '#ff7eb6', '#d4706a', '#b77ce8'],
    looks: {
      jackpot: '#e6007aff #e6007aff #fff0f7ff',
      currencyA: tb('#ffffffff', '#e0307eff'),
      currencyB: tb('#3a0028ff', '#ff7eb6ff'),
      currencyC: tb('#3a0028ff', '#ffaad0ff'),
      currencyD: tb('#3a0028ff', '#ffd6e8ff'),
      currencyE: tb('#ffb3d4'),
      currencySupply: tb('#f0bcd2'),
      currencyPlain: '#c9a9b8ff - -',
      currencyWisdom: tb('#c9a9b8'),
      artifact: tb('#ff5c8aff', '#24101aff'),
      artifactHigh: tb('#ff5c8aff', '#5c0f2eff'),
      exoticB: tb('#8ff0d0ff', '#0f3b33ff'),
      exoticC: '#8ff0d0ff - -',
      exoticMod: tb('#8ff0d0ff', '#3a1440ff'),
      fragmentA: tb('#ffffffff', '#9b4ddeff'),
      fragmentB: tb('#3a0028ff', '#c59bffff'),
      fragmentC: tb('#3a0028ff', '#ddc6ffff'),
      fragmentD: tb('#d7a6ffff', '#2a0f3d'),
      fragmentE: '#c79cf0ff - -',
      splinterLow: tb('#d7a6ffff'),
      xenoA: tb('#ffffffff', '#5b5fc7ff'),
      xenoB: tb('#3a0028ff', '#9aa3f5ff'),
      xenoC: tb('#3a0028ff', '#c6cbffff'),
      xenoD: tb('#cdd2ffff'),
      xenoE: '#cdd2ffff - -',
      uniqueA: tb('#ffffffff', '#d4706aff'),
      uniqueB: tb('#f5a493ff', '#3d1418ff'),
      uniqueC: '#f5a493ff - -',
      uniqueExceptional: '#3a0028ff #8ff0d0ff #d4706aff',
      uniqueX: tb('#3a0028ff', '#d4706aff'),
      gemTop: tb('#9ff3ef', '#0c2a3c'),
      gem: tb('#9ff3ef'),
      jewelleryDeco: '- #f3d6a4 -',
      jewelleryBg: '- - #4a2a35',
      jewelRare: tb('#f3d6a4', '#4a2a35'),
      jewelleryTiered: '#fff0c8ff #f3d6a4 #4a2a35',
      jewelMagic: tb('#8ea2ffff', '#2c1446ff'),
      jewelMagicLow: tb('#8ea2ffff'),
      magicDrop: '- - #2c1446ff',
      rareDark: '- - #2a1020ff',
      vendor: '- #00000000 #2a1020b4',
      weakRare: '- - #3a2a33f0',
      weakRareLow: '- - #6e5864be',
      goldHuge: tb('#ffffffff', '#2a1020ff'),
      goldLarge: tb('#fff2f8ff'),
      goldSmall: '#d8c4cc #000000ff #2a1020b4',
      chanceA: tb('#ff8fd0ff', '#4a0a36'),
      chanceB: '- #ff8fd0 -',
      ecoCraftA: '#ffffffff #ffa3c8ff #5a0f30',
      ecoCraftB: '- #ffa3c8 #2a1020ff',
      ilvl82: '#f7b0a0 - -',
      salvage: '- #d9b8c9 -',
      salvageLow: '- #9c7f8e -',
      topBase: '- #b07a8c -',
      decoGrey: '- #e8cfe0ff -',
      mapUpgrade: '- #ff4fa0ff -',
      mapHigh: '#3a0028ff - #f2d3e4ff',
      mapHighest: '#3a0028ff - #fde8f2ff',
      mapLow: '#ffffffff - #2a1020ff',
      mapSpecialB: tb('#a02cc8ff', '#f6e6fbff'),
      mapSpecialC: tb('#a02cc8ff', '#e5cbe9ff'),
      flask: '- #a88799 #3b1430',
      flaskHigh: '- #ffb3d4 #3b1430',
    },
  },
  {
    id: 'verdant',
    name: 'Verdant',
    header: 'VERDANT',
    blurb: 'Emerald, jade and gold leaf',
    swatches: ['#00a050', '#4fd97a', '#b8860b', '#0f8f86'],
    looks: {
      jackpot: '#002a10ff #ffffffff #b6ff3aff',
      currencyA: tb('#ffffffff', '#12a150ff'),
      currencyB: tb('#00260fff', '#4fd97aff'),
      currencyC: tb('#00260fff', '#9ae8a6ff'),
      currencyD: tb('#00260fff', '#cff5c9ff'),
      currencyE: tb('#9fe6a8'),
      currencySupply: tb('#b8dcb0'),
      currencyPlain: '#a9bfa0ff - -',
      currencyWisdom: tb('#a9bfa0'),
      artifact: tb('#ff7043ff', '#1a1a05ff'),
      artifactHigh: tb('#ff7043ff', '#4a1a05ff'),
      exoticB: tb('#7dffd4ff', '#003b2aff'),
      exoticC: '#7dffd4ff - -',
      exoticMod: tb('#7dffd4ff', '#14303dff'),
      fragmentA: tb('#ffffffff', '#0f8f86ff'),
      fragmentB: tb('#00260fff', '#45d4c4ff'),
      fragmentC: tb('#00260fff', '#9becdfff'),
      fragmentD: tb('#6fe3d3ff', '#032e2a'),
      fragmentE: '#5fd0c2ff - -',
      splinterLow: tb('#6fe3d3ff'),
      xenoA: tb('#ffffffff', '#5a7a00ff'),
      xenoB: tb('#00260fff', '#b5d935ff'),
      xenoC: tb('#00260fff', '#dcf08aff'),
      xenoD: tb('#dcf08aff'),
      xenoE: '#dcf08aff - -',
      uniqueA: tb('#ffffffff', '#b8860bff'),
      uniqueB: tb('#e8c25aff', '#2e2405ff'),
      uniqueC: '#e8c25aff - -',
      uniqueExceptional: '#00260fff #7dffd4ff #b8860bff',
      uniqueX: tb('#00260fff', '#b8860bff'),
      gemTop: tb('#3ff0c8', '#00302a'),
      gem: tb('#3ff0c8'),
      jewelleryDeco: '- #d4f060 -',
      jewelleryBg: '- - #263a08',
      jewelRare: tb('#d4f060', '#263a08'),
      jewelleryTiered: '#f0ff90ff #d4f060 #263a08',
      jewelMagic: tb('#5fa8ffff', '#0a2a3aff'),
      jewelMagicLow: tb('#5fa8ffff'),
      magicDrop: '- - #0a2a3aff',
      rareDark: '- - #0a1f10ff',
      vendor: '- #00000000 #0a1f10b4',
      weakRare: '- - #1f2d22f0',
      weakRareLow: '- - #4a5e4ebe',
      goldHuge: tb('#ffffffff', '#0a1f10ff'),
      goldLarge: tb('#f2fff2ff'),
      goldSmall: '#c0d0c0 #000000ff #0a1f10b4',
      chanceA: tb('#e6ff4dff', '#304000'),
      chanceB: '- #e6ff4d -',
      ecoCraftA: '#ffffffff #ffd27fff #4a3000',
      ecoCraftB: '- #ffd27f #0a1f10ff',
      ilvl82: '#f2d675 - -',
      salvage: '- #a8c8a8 -',
      salvageLow: '- #6f8a6f -',
      topBase: '- #8a7a20 -',
      decoGrey: '- #cfe8cfff -',
      mapUpgrade: '- #ff8c1aff -',
      mapHigh: '#00260fff - #cde8cdff',
      mapHighest: '#00260fff - #eefaeeff',
      mapLow: '#ffffffff - #0a1f10ff',
      mapSpecialB: tb('#0f7a5aff', '#e0f5eaff'),
      mapSpecialC: tb('#0f7a5aff', '#c2dccbff'),
      flask: '- #7a9a80 #0c3a1a',
      flaskHigh: '- #e8c25a #0c3a1a',
    },
  },
  {
    id: 'frost',
    name: 'Frost',
    header: 'FROST',
    blurb: 'Ice blue, silver and violet',
    swatches: ['#0066ff', '#5aa9ff', '#6b5bd6', '#4fe0f0'],
    looks: {
      jackpot: '#0060f0ff #0060f0ff #ffffffff',
      currencyA: tb('#ffffffff', '#1f6fd1ff'),
      currencyB: tb('#04182eff', '#5aa9ffff'),
      currencyC: tb('#04182eff', '#9fd0ffff'),
      currencyD: tb('#04182eff', '#d3ecffff'),
      currencyE: tb('#a8d8ff'),
      currencySupply: tb('#b9d4ea'),
      currencyPlain: '#a3b5c6ff - -',
      currencyWisdom: tb('#a3b5c6'),
      artifact: tb('#ff5a5aff', '#101820ff'),
      artifactHigh: tb('#ff5a5aff', '#3a0a18ff'),
      exoticB: tb('#8ffff0ff', '#053238ff'),
      exoticC: '#8ffff0ff - -',
      exoticMod: tb('#8ffff0ff', '#1a1a40ff'),
      fragmentA: tb('#ffffffff', '#0f8fb0ff'),
      fragmentB: tb('#04182eff', '#4fe0f0ff'),
      fragmentC: tb('#04182eff', '#a6f2faff'),
      fragmentD: tb('#7ae8f5ff', '#042a33'),
      fragmentE: '#6cd6e6ff - -',
      splinterLow: tb('#7ae8f5ff'),
      xenoA: tb('#ffffffff', '#4c5f78ff'),
      xenoB: tb('#04182eff', '#9fb3ccff'),
      xenoC: tb('#04182eff', '#cfdbe8ff'),
      xenoD: tb('#dfe8f2ff'),
      xenoE: '#dfe8f2ff - -',
      uniqueA: tb('#ffffffff', '#6b5bd6ff'),
      uniqueB: tb('#b9adffff', '#1c1640ff'),
      uniqueC: '#b9adffff - -',
      uniqueExceptional: '#04182eff #8ffff0ff #6b5bd6ff',
      uniqueX: tb('#04182eff', '#6b5bd6ff'),
      gemTop: tb('#b8f8ff', '#08204a'),
      gem: tb('#b8f8ff'),
      jewelleryDeco: '- #cfe0ff -',
      jewelleryBg: '- - #1c2c44',
      jewelRare: tb('#cfe0ff', '#1c2c44'),
      jewelleryTiered: '#ffffffff #cfe0ff #1c2c44',
      jewelMagic: tb('#5c8cffff', '#0e1a3aff'),
      jewelMagicLow: tb('#5c8cffff'),
      magicDrop: '- - #0e1a3aff',
      rareDark: '- - #08121eff',
      vendor: '- #00000000 #08121eb4',
      weakRare: '- - #1e2630f0',
      weakRareLow: '- - #4c5866be',
      goldHuge: tb('#ffffffff', '#08121eff'),
      goldLarge: tb('#f0f8ffff'),
      goldSmall: '#c0ccd8 #000000ff #08121eb4',
      chanceA: tb('#7dfff0ff', '#00323a'),
      chanceB: '- #7dfff0 -',
      ecoCraftA: '#ffffffff #9fc6ffff #0a2350',
      ecoCraftB: '- #9fc6ff #08121eff',
      ilvl82: '#ffe08a - -',
      salvage: '- #b8c8d8 -',
      salvageLow: '- #7a8898 -',
      topBase: '- #6a7f99 -',
      decoGrey: '- #d8e6f5ff -',
      mapUpgrade: '- #ff6a3dff -',
      mapHigh: '#04182eff - #c9dcf0ff',
      mapHighest: '#04182eff - #eef6ffff',
      mapLow: '#ffffffff - #08121eff',
      mapSpecialB: tb('#3a4fd0ff', '#e6ecffff'),
      mapSpecialC: tb('#3a4fd0ff', '#c6d0eaff'),
      flask: '- #6f8aa6 #0a2a40',
      flaskHigh: '- #a8d8ff #0a2a40',
    },
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    header: 'OBSIDIAN',
    blurb: 'Dark mode: gold on black',
    swatches: ['#ffc933', '#2a1c00', '#ff9a4d', '#e08aff'],
    looks: {
      jackpot: '#000000ff #fff6d8ff #ffc933ff',
      currencyA: tb('#ffd54aff', '#3d2800ff'),
      currencyB: tb('#f2c14eff', '#1a1200ff'),
      currencyC: tb('#d9b36aff', '#0d0b06ff'),
      currencyD: '#c9a978ff #6e5a3aff #0d0b06ff',
      currencyE: tb('#b8a07a'),
      currencySupply: tb('#a89878'),
      currencyPlain: '#9a8f78ff - -',
      currencyWisdom: tb('#9a8f78'),
      artifact: tb('#ff4040ff', '#140a0aff'),
      artifactHigh: tb('#ff4040ff', '#3a0606ff'),
      exoticB: tb('#3fe0b0ff', '#06221aff'),
      exoticC: '#3fe0b0ff - -',
      exoticMod: tb('#3fe0b0ff', '#1a0a26ff'),
      fragmentA: tb('#e08affff', '#2e0a40ff'),
      fragmentB: tb('#c879f0ff', '#1a0626ff'),
      fragmentC: tb('#b070d8ff', '#0e0614ff'),
      fragmentD: tb('#a06ac0ff', '#0e0614'),
      fragmentE: '#9a6ab8ff - -',
      splinterLow: tb('#a06ac0ff'),
      xenoA: tb('#f0f0ffff', '#2a2a38ff'),
      xenoB: tb('#cfd2e0ff', '#16161eff'),
      xenoC: tb('#aeb2c4ff', '#0c0c12ff'),
      xenoD: tb('#9da2b5ff'),
      xenoE: '#9da2b5ff - -',
      uniqueA: tb('#ff9a4dff', '#3d1a00ff'),
      uniqueB: tb('#d9824aff', '#1a0c02ff'),
      uniqueC: '#c87a45ff - -',
      uniqueExceptional: '#ffb070ff #3fe0b0ff #3d1a00ff',
      uniqueX: tb('#ffb070ff', '#3d1a00ff'),
      gemTop: tb('#14f0f0', '#001c24'),
      jewelleryDeco: '- #e8d070 -',
      jewelleryBg: '- - #1e1a08',
      jewelRare: tb('#e8d070', '#1e1a08'),
      jewelleryTiered: '#fff2a8ff #e8d070 #1e1a08',
      jewelMagic: tb('#6a8cffff', '#0a0a1eff'),
      jewelMagicLow: tb('#6a8cffff'),
      magicDrop: '- - #0a0a1eff',
      rareDark: '- - #000000ff',
      vendor: '- #00000000 #000000b4',
      weakRare: '- - #141414f0',
      weakRareLow: '- - #2e2e2ebe',
      goldHuge: tb('#ffe9a8ff', '#000000ff'),
      goldLarge: tb('#ffe9a8ff'),
      goldSmall: '#b8a888 #000000ff #000000b4',
      chanceA: tb('#9dff6bff', '#0c1a04'),
      chanceB: '- #9dff6b -',
      ecoCraftA: '#ffffffff #ff8f8fff #2a0606',
      ecoCraftB: '- #ff8f8f #000000ff',
      ilvl82: '#ffc233 - -',
      salvage: '- #a8a8a8 -',
      salvageLow: '- #707070 -',
      topBase: '- #8a6a1a -',
      decoGrey: '- #d8d0c0ff -',
      mapUpgrade: '- #ff7a1aff -',
      mapHigh: '#000000ff - #d8cfb8ff',
      mapHighest: '#000000ff - #f5efe0ff',
      mapLow: '#f0e6ccff - #000000ff',
      mapSpecialB: tb('#c27affff', '#1a0a26ff'),
      mapSpecialC: tb('#a868e0ff', '#0e0614ff'),
      flask: '- #707070 #06140c',
      flaskHigh: '- #ffc233 #06140c',
    },
  },
];

export const DEFAULT_THEME = FILTER_THEMES[0]!;

export function themeById(id: string | undefined): FilterTheme | undefined {
  return FILTER_THEMES.find((t) => t.id === id);
}

// ---------------------------------------------------------------------------
// Looks

/** One colour as a theme writes it: whether the filter line carries the alpha. */
export interface ThemeColor {
  rgba: Rgba;
  alpha: boolean;
}

export interface ThemeLook {
  text?: ThemeColor;
  border?: ThemeColor;
  background?: ThemeColor;
}

/** The parts of a look, in the order a look's text has them. */
export const LOOK_PARTS = ['text', 'border', 'background'] as const;
export type LookPart = (typeof LOOK_PARTS)[number];

function parseHex(hex: string): ThemeColor | undefined {
  if (hex === '-') return undefined;
  const n = hex.replace('#', '');
  const v = (i: number) => parseInt(n.slice(i, i + 2), 16);
  return { rgba: { r: v(0), g: v(2), b: v(4), a: n.length === 8 ? v(6) : 255 }, alpha: n.length === 8 };
}

function parseLook(text: string): ThemeLook {
  const [t, b, g] = text.split(/\s+/);
  return { text: parseHex(t ?? '-'), border: parseHex(b ?? '-'), background: parseHex(g ?? '-') };
}

const lookCache = new Map<string, ThemeLook>();

/** The look a theme gives a slot. */
export function themeLook(theme: FilterTheme, slot: ThemeSlot): ThemeLook {
  const text = theme.looks[slot] ?? NEVERSINK_LOOKS[slot];
  let look = lookCache.get(text);
  if (!look) lookCache.set(text, (look = parseLook(text)));
  return look;
}

/** A slot's colours as a style, for previews. */
export function themeStyle(theme: FilterTheme, slot: ThemeSlot): FilterStyle {
  const look = themeLook(theme, slot);
  return { textColor: look.text?.rgba, borderColor: look.border?.rgba, backgroundColor: look.background?.rgba };
}

const colorKey = (c: Rgba | undefined) => (c ? `${c.r} ${c.g} ${c.b} ${c.a}` : '-');

/** A rule's colours as one comparable key (alpha written or not makes no difference). */
export function lookKey(block: FilterBlock): string {
  const s = readStyle(block);
  return `${colorKey(s.textColor)}|${colorKey(s.borderColor)}|${colorKey(s.backgroundColor)}`;
}

function themeLookKey(look: ThemeLook): string {
  return `${colorKey(look.text?.rgba)}|${colorKey(look.border?.rgba)}|${colorKey(look.background?.rgba)}`;
}

/** By theme object, not id: a player's style keeps its id when its file changes. */
const indexes = new WeakMap<FilterTheme, Map<string, ThemeSlot>>();

/**
 * Look key -> slot for one theme. A look two slots share would be ambiguous;
 * tests keep the built-in themes' apart, and distinctLooks a player's own.
 */
export function themeIndex(theme: FilterTheme): Map<string, ThemeSlot> {
  let index = indexes.get(theme);
  if (!index) {
    index = new Map();
    for (const slot of THEME_SLOTS) {
      const key = themeLookKey(themeLook(theme, slot));
      if (!index.has(key)) index.set(key, slot);
    }
    indexes.set(theme, index);
  }
  return index;
}

/** Whether two themes give every slot the same look. */
export function sameLooks(a: FilterTheme, b: FilterTheme): boolean {
  return a === b || THEME_SLOTS.every((slot) => themeLookKey(themeLook(a, slot)) === themeLookKey(themeLook(b, slot)));
}

/** The slot a rule's look fills in a theme, if any. */
export function slotOf(block: FilterBlock, theme: FilterTheme): ThemeSlot | undefined {
  return themeIndex(theme).get(lookKey(block));
}

const hasColor = (block: FilterBlock) =>
  block.lines.some((l) => l.keyword === 'SetTextColor' || l.keyword === 'SetBorderColor' || l.keyword === 'SetBackgroundColor');

// ---------------------------------------------------------------------------
// The "# STYLE:" header line

const STYLE_LINE = /^(#\s*STYLE:\s*)(\S.*?)\s*$/;

export function readStyleHeader(doc: FilterDocument): string | undefined {
  const first = doc.nodes[0];
  if (first?.kind !== 'raw') return undefined;
  for (const line of first.lines) {
    const m = STYLE_LINE.exec(line);
    if (m) return m[2];
  }
  return undefined;
}

/** Writes the style's name into "# STYLE:", adding the line (after "# TYPE:") when missing. */
export function writeStyleHeader(doc: FilterDocument, value: string): void {
  let first = doc.nodes[0];
  if (first?.kind !== 'raw') {
    first = { kind: 'raw', lines: [] };
    doc.nodes.unshift(first);
  }
  const lines = first.lines;
  const at = lines.findIndex((l) => STYLE_LINE.test(l) || /^#\s*STYLE:\s*$/.test(l));
  if (at !== -1) {
    const m = /^(#\s*STYLE:\s*)/.exec(lines[at]!)!;
    lines[at] = m[1] + value;
    return;
  }
  const type = lines.findIndex((l) => /^#\s*TYPE:/.test(l));
  lines.splice(type === -1 ? 0 : type + 1, 0, `# STYLE:    ${value}`);
}

// ---------------------------------------------------------------------------
// A player's own looks, as a filter carries them

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');

function hexText(c: ThemeColor | undefined): string {
  if (!c) return '-';
  const { r, g, b, a } = c.rgba;
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${c.alpha || a !== 255 ? hex2(a) : ''}`;
}

/** A look as NEVERSINK_LOOKS writes it. */
export function lookText(look: ThemeLook): string {
  return LOOK_PARTS.map((part) => hexText(look[part])).join(' ');
}

/**
 * Looks from outside the app, made safe to switch to and back from: a colour
 * NeverSink sets is never missing (his stands in), and it is written with an
 * alpha where his is, so his lines come back as they were.
 */
export function settleLook(slot: ThemeSlot, look: Partial<Record<LookPart, Rgba>>): ThemeLook {
  const base = themeLook(DEFAULT_THEME, slot);
  const part = (p: LookPart): ThemeColor | undefined => {
    const rgba = look[p];
    return rgba ? { rgba, alpha: base[p]?.alpha ?? true } : base[p];
  };
  return { text: part('text'), border: part('border'), background: part('background') };
}

/**
 * Moves looks that more than one slot has apart, by a step of blue nobody
 * can see: each rule's slot is found by its look, so no two may be the same.
 * The first slot with a look keeps it. Same looks in, same looks out.
 */
export function distinctLooks(looks: Record<ThemeSlot, ThemeLook>): Record<ThemeSlot, ThemeLook> {
  const wanted = new Set(THEME_SLOTS.map((slot) => themeLookKey(looks[slot])));
  const taken = new Set<string>();
  const out = {} as Record<ThemeSlot, ThemeLook>;
  for (const slot of THEME_SLOTS) {
    let look = looks[slot];
    let key = themeLookKey(look);
    if (taken.has(key)) {
      const part = LOOK_PARTS.find((p) => look[p])!;
      const { rgba, alpha } = look[part]!;
      const step = rgba.b < 128 ? 1 : -1;
      for (let b = rgba.b + step; taken.has(key) || wanted.has(key); b += step) {
        look = { ...look, [part]: { rgba: { ...rgba, b }, alpha } };
        key = themeLookKey(look);
      }
    }
    taken.add(key);
    out[slot] = look;
  }
  return out;
}

/** The looks of a theme that differ from NeverSink's, as `FilterTheme.looks` wants them. */
export function looksRecord(looks: Record<ThemeSlot, ThemeLook>): Partial<Record<ThemeSlot, string>> {
  const out: Partial<Record<ThemeSlot, string>> = {};
  for (const slot of THEME_SLOTS) {
    if (themeLookKey(looks[slot]) !== themeLookKey(themeLook(DEFAULT_THEME, slot))) out[slot] = lookText(looks[slot]);
  }
  return out;
}

const LOOK_LINE = /^#\s*@look\s+(\w+)\s+(#[0-9a-f]{6}(?:[0-9a-f]{2})?|-)\s+(#[0-9a-f]{6}(?:[0-9a-f]{2})?|-)\s+(#[0-9a-f]{6}(?:[0-9a-f]{2})?|-)\s*$/i;
const ANY_LOOK_LINE = /^#\s*@look\b/;

/** The player's own style a filter carries, if it is in one. */
export function carriedTheme(doc: FilterDocument): FilterTheme | undefined {
  const first = doc.nodes[0];
  if (first?.kind !== 'raw') return undefined;
  const looks = Object.fromEntries(THEME_SLOTS.map((slot) => [slot, themeLook(DEFAULT_THEME, slot)])) as Record<ThemeSlot, ThemeLook>;
  let any = false;
  for (const line of first.lines) {
    const m = LOOK_LINE.exec(line);
    if (!m || !Object.hasOwn(NEVERSINK_LOOKS, m[1]!)) continue;
    const look = parseLook(`${m[2]} ${m[3]} ${m[4]}`);
    looks[m[1] as ThemeSlot] = settleLook(m[1] as ThemeSlot, { text: look.text?.rgba, border: look.border?.rgba, background: look.background?.rgba });
    any = true;
  }
  if (!any) return undefined;
  const name = readStyleHeader(doc) ?? 'Custom style';
  return { id: 'custom:', name, header: name, blurb: '', swatches: [], looks: looksRecord(looks), custom: true };
}

/** Writes a player's style into the filter, or takes the last one out (`theme` is a built-in). */
function carryTheme(doc: FilterDocument, theme: FilterTheme): void {
  const first = doc.nodes[0];
  if (first?.kind !== 'raw') return;
  const kept = first.lines.filter((l) => !ANY_LOOK_LINE.test(l));
  if (theme.custom) {
    const at = kept.findIndex((l) => STYLE_LINE.test(l));
    kept.splice(at + 1, 0, ...THEME_SLOTS.flatMap((slot) => (theme.looks[slot] ? [`# @look ${slot} ${theme.looks[slot]}`] : [])));
  }
  first.lines = kept;
}

// ---------------------------------------------------------------------------
// Which theme a filter has, and switching

export interface ThemeState {
  theme: FilterTheme;
  /** Rules that set a colour. */
  styled: number;
  /** Of those, rules whose look is one of the theme's. */
  matched: number;
  /** The theme came from the "# STYLE:" line (else from the rules' looks). */
  fromHeader: boolean;
}

/**
 * The filter's theme: the one its "# STYLE:" line names, else the player's
 * own style it carries, else the one whose looks most of its rules have
 * (NeverSink's when it's a tie).
 */
export function detectTheme(doc: FilterDocument): ThemeState {
  const styledBlocks = blocks(doc).filter(hasColor);
  const count = (theme: FilterTheme) => {
    const index = themeIndex(theme);
    return styledBlocks.filter((b) => index.has(lookKey(b))).length;
  };
  const header = readStyleHeader(doc)?.toUpperCase();
  const named = FILTER_THEMES.find((t) => t.header === header);
  if (named) return { theme: named, styled: styledBlocks.length, matched: count(named), fromHeader: true };
  const carried = carriedTheme(doc);
  if (carried) return { theme: carried, styled: styledBlocks.length, matched: count(carried), fromHeader: true };
  let best: ThemeState = { theme: DEFAULT_THEME, styled: styledBlocks.length, matched: count(DEFAULT_THEME), fromHeader: false };
  for (const theme of FILTER_THEMES.slice(1)) {
    const matched = count(theme);
    // Only looks that differ from NeverSink's say anything about a theme.
    if (matched > best.matched) best = { theme, styled: styledBlocks.length, matched, fromHeader: false };
  }
  return best;
}

const KEYWORDS = { text: 'SetTextColor', border: 'SetBorderColor', background: 'SetBackgroundColor' } as const;

function colorValues(c: Rgba, alpha: boolean): string[] {
  const { r, g, b, a } = c;
  return (alpha || a !== 255 ? [r, g, b, a] : [r, g, b]).map(String);
}

const sameColor = (a: ThemeColor | undefined, b: ThemeColor | undefined) =>
  !!a && !!b && colorKey(a.rgba) === colorKey(b.rgba) && a.alpha === b.alpha;

/** Gives one rule a slot's look; lines that already match are left as written. */
function restyle(block: FilterBlock, from: ThemeLook, to: ThemeLook): boolean {
  let changed = false;
  for (const part of LOOK_PARTS) {
    const before = from[part];
    const after = to[part];
    if (sameColor(before, after) || (!before && !after)) continue;
    // A line written the other way from the theme's (alpha or not) keeps that
    // difference, so switching back gives the same text.
    const written = findLine(block, KEYWORDS[part]);
    const odd = !!before && !!written && written.values.length >= 4 !== before.alpha;
    setLine(block, KEYWORDS[part], after ? colorValues(after.rgba, after.alpha !== odd) : null);
    changed = true;
  }
  return changed;
}

export interface ThemeResult {
  /** Rules that changed colour. */
  restyled: number;
  /** Rules with colours no theme knows (left as they are). */
  kept: number;
}

/**
 * Switches the filter to a theme: every rule whose look is one of the
 * current theme's gets the new theme's look for it; other rules keep theirs.
 * Writes the theme into the "# STYLE:" header line, with its looks when it is
 * a player's own. `to` is a built-in's id, or the theme itself.
 */
export function applyTheme(doc: FilterDocument, to: string | FilterTheme): ThemeResult {
  const target = typeof to === 'string' ? (themeById(to) ?? DEFAULT_THEME) : to;
  const from = detectTheme(doc).theme;
  const index = themeIndex(from);
  let restyled = 0;
  let kept = 0;
  for (const block of blocks(doc)) {
    if (!hasColor(block)) continue;
    const slot = index.get(lookKey(block));
    if (!slot) {
      kept++;
      continue;
    }
    if (restyle(block, themeLook(from, slot), themeLook(target, slot))) restyled++;
  }
  writeStyleHeader(doc, target.header);
  carryTheme(doc, target);
  return { restyled, kept };
}
