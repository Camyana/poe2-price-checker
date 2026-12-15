/** Fixed vocabularies of the PoE2 item filter language. */

export const VISIBILITIES = ['Show', 'Hide', 'Minimal'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** Colours accepted by PlayEffect and MinimapIcon. */
export const EFFECT_COLORS = [
  'Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple',
] as const;

export const MINIMAP_SHAPES = [
  'Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite',
  'Pentagon', 'UpsideDownHouse',
] as const;

/** MinimapIcon sizes: 0 is the largest. */
export const MINIMAP_SIZES = [0, 1, 2] as const;

/** Built-in alert sounds are numbered 1 to 16. */
export const ALERT_SOUND_IDS = Array.from({ length: 16 }, (_, i) => i + 1);
export const MAX_SOUND_VOLUME = 300;

export const FONT_SIZE_MIN = 1;
export const FONT_SIZE_MAX = 45;
/** What the game uses when a rule sets no font size. */
export const DEFAULT_FONT_SIZE = 32;

/** Approximate RGB for the named beam and minimap colours, for previews only. */
export const NAMED_COLOR_HEX: Record<string, string> = {
  Red: '#ff3b30',
  Green: '#4cd964',
  Blue: '#3b8bff',
  Brown: '#a0683a',
  White: '#f2f2f2',
  Yellow: '#ffd60a',
  Cyan: '#32d6e6',
  Grey: '#8e8e93',
  Orange: '#ff9500',
  Pink: '#ff6fb5',
  Purple: '#b15cff',
};

/** Block lines that change how an item looks or sounds. */
export const ACTION_KEYWORDS = new Set([
  'SetFontSize', 'SetTextColor', 'SetBorderColor', 'SetBackgroundColor', 'PlayAlertSound',
  'PlayAlertSoundPositional', 'CustomAlertSound', 'CustomAlertSoundOptional', 'DisableDropSound',
  'EnableDropSound', 'DisableDropSoundIfAlertSound', 'EnableDropSoundIfAlertSound', 'PlayEffect',
  'MinimapIcon', 'Continue',
]);

/** Block lines that decide which items a block matches. */
export const CONDITION_KEYWORDS = new Set([
  'AlternateQuality', 'AnyEnchantment', 'AreaLevel', 'ArchnemesisMod', 'BaseArmour', 'BaseDefencePercentile',
  'BaseEnergyShield', 'BaseEvasion', 'BaseType', 'BaseWard', 'BlightedMap', 'Class', 'Corrupted',
  'CorruptedMods', 'DropLevel', 'ElderItem', 'ElderMap', 'EnchantmentPassiveNode', 'EnchantmentPassiveNum',
  'FracturedItem', 'GemLevel', 'GemQualityType', 'HasCruciblePassiveTree', 'HasEaterOfWorldsImplicit',
  'HasEnchantment', 'HasExplicitMod', 'HasImplicitMod', 'HasInfluence', 'HasSearingExarchImplicit',
  'HasVaalUniqueMod', 'Height', 'Identified', 'IsVaalUnique', 'ItemLevel', 'LinkedSockets', 'MapTier',
  'Mirrored', 'Quality', 'Rarity', 'Replica', 'Scourged', 'ShapedMap', 'ShaperItem', 'SocketGroup',
  'Sockets', 'StackSize', 'SynthesisedItem', 'TransfiguredGem', 'TwiceCorrupted', 'UberBlightedMap',
  'UnidentifiedItemTier', 'WaystoneTier', 'Width', 'ZanaMemory', 'AlwaysShow', 'Import',
]);

export function isKnownKeyword(word: string): boolean {
  return ACTION_KEYWORDS.has(word) || CONDITION_KEYWORDS.has(word);
}
