/**
 * The game's own picture for gear, flasks, charms and runes, hotlinked from
 * poe2db's copy of the game art (the app ships no item art). The file names
 * come from RePoE (scripts/build-item-art.mjs); jewels have their own list
 * (jewel-art.ts).
 */
import art from './item-art.json';

export const ITEM_ART_ROOT = 'https://cdn.poe2db.tw/image/Art/2DItems/';

type Files = Record<string, string[]>;

/** The list is kept by picture (many bases share one); this turns it round. */
function byName(files: Files): Map<string, string> {
  const out = new Map<string, string>();
  for (const [file, names] of Object.entries(files)) for (const name of names) out.set(name, file);
  return out;
}

let maps: { bases: Map<string, string>; uniques: Map<string, string> } | undefined;

function lists() {
  maps ??= { bases: byName((art as { bases: Files }).bases), uniques: byName((art as { uniques: Files }).uniques) };
  return maps;
}

const url = (file: string | undefined) => (file ? `${ITEM_ART_ROOT}${encodeURI(file)}.webp` : undefined);

/** A unique's own picture (by name), else its base's; a magic item's base is found inside its name. Undefined when there's none. */
export function itemArt(base: string, name?: string, rarity?: string): string | undefined {
  const { bases, uniques } = lists();
  if (name && (!rarity || /^unique$/i.test(rarity)) && uniques.has(name)) return url(uniques.get(name));
  const own = bases.get(base);
  if (own || !/^magic$/i.test(rarity ?? '')) return url(own);
  let inside = '';
  for (const b of bases.keys()) if (b.length > inside.length && base.includes(b)) inside = b;
  return url(bases.get(inside));
}

/** A rune's, soul core's or idol's picture. */
export function runeArt(name: string): string | undefined {
  return url(lists().bases.get(name));
}
