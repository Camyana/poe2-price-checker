/**
 * The game's own picture for a jewel, hotlinked from poe2db's copy of the
 * game art (the app ships no item art). Magic and rare jewels look like their
 * base; most unique jewels have a picture of their own (Grand Spectrum one per
 * base). Checked against poe2db's jewel pages on 2026-12-21.
 */

export const JEWEL_ART_ROOT = 'https://cdn.poe2db.tw/image/Art/2DItems/Jewels/';

const BASE_ART: Record<string, string> = {
  Ruby: 'RubyJewel',
  Emerald: 'EmeraldJewel',
  Sapphire: 'SapphireJewel',
  Diamond: 'DiamondJewel',
  'Time-Lost Ruby': 'SpecialRubyJewel',
  'Time-Lost Emerald': 'SpecialEmeraldJewel',
  'Time-Lost Sapphire': 'SpecialSapphireJewel',
  'Time-Lost Diamond': 'TimelostDiamondJewel',
  'Timeless Jewel': 'Timeless',
};

/** By name, or "name|base" where one unique comes on several bases. */
const UNIQUE_ART: Record<string, string> = {
  'The Adorned': 'TrialmasterJewel',
  'Controlled Metamorphosis': 'BreachJewel',
  'Grand Spectrum|Ruby': 'Uniques/GrandSpectrum_Ruby',
  'Grand Spectrum|Emerald': 'Uniques/GrandSpectrum_Emerald',
  'Grand Spectrum|Sapphire': 'Uniques/GrandSpectrum_Sapphire',
  'Split Personality': 'Uniques/SplitPersonality',
  Voices: 'Uniques/Voices',
  "Pale Sovereign's Demand": 'Uniques/ConquerorsDemand',
  'Heroic Tragedy': 'ExpeditionJewel',
  'Undying Hate': 'Uniques/UndyingHatred',
  'Against the Darkness': 'SanctumJewel',
  'From Nothing': 'RitualJewel',
  'Prism of Belief': 'SacredFlameJewel',
  Megalomaniac: 'DeliriumJewel',
  'Flesh Crucible': 'Uniques/Vivisection',
  'Heart of the Well': 'Uniques/ApostatesHeart',
};

/** Whether a base is a jewel the art knows. */
export function isJewelBase(base: string): boolean {
  return base in BASE_ART;
}

/**
 * The picture for a jewel: a unique's own (by name, the base telling Grand
 * Spectrums apart), else its base's. Undefined for anything that isn't a jewel.
 */
export function jewelArt(base: string, name?: string, rarity?: string): string | undefined {
  const own = name && (!rarity || /^unique$/i.test(rarity)) ? (UNIQUE_ART[`${name}|${base}`] ?? UNIQUE_ART[name]) : undefined;
  const file = own ?? BASE_ART[base];
  return file ? `${JEWEL_ART_ROOT}${file}.webp` : undefined;
}
