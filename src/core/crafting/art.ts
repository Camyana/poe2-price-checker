import files from './currency-art.json';

/**
 * The game's own picture of every currency the simulator uses, hotlinked from
 * poe2db's copy of the game art (the app ships no item art). The trade site
 * and poe.ninja have most of them too, but need a lookup first and leave out
 * some Forgemarks and Bloodvials. currency-art.json is written by
 * scripts/build-craft-data.mjs.
 */
export const CURRENCY_ART_ROOT = 'https://cdn.poe2db.tw/image/Art/2DItems/Currency/';

export function currencyArt(name: string): string | undefined {
  const file = Object.hasOwn(files, name) ? (files as Record<string, string>)[name] : undefined;
  return file && `${CURRENCY_ART_ROOT}${file}.webp`;
}
