import data from './support-gem-art.json';
import iconData from './support-icons.json';

/**
 * Support gem pictures for Compare's skill panels.
 *
 * Path of Building ships the round skill icons the game's skill panel shows
 * for skills, but none for supports. The panel shows a support by its own
 * round skill icon (Art/2DArt/SkillIcons/Support/4K): supportIcon() gives
 * that, from the list in support-icons.json (served by poe2db.tw). Lineage
 * supports aren't in it; for those there's the gem's item art, which lives on
 * GGG's image CDN (web.poecdn.com) at addresses that carry a short check the
 * CDN validates, so they can't be made from the art's file name alone.
 * support-gem-art.json holds, for every support gem, the art's file and that
 * check (read from poe.ninja's PoE2 builds gem dictionary), and
 * supportGemArt() puts the address together.
 */

const FOLDERS: Record<string, string> = {
  s: '2DItems/Gems/New/NewSupport',
  l: '2DItems/Gems/New/NewSupport/Lineage',
};

type Row = [name: string, folder: string, file: string, check: string];

let byName: Map<string, Row> | undefined;
let byFamily: Map<string, Row> | undefined;
let iconByName: Map<string, string> | undefined;
let iconByFamily: Map<string, string> | undefined;

/** "Barbs III" and "Barbs I" are one gem at different strengths, with the same art. */
const family = (key: string) => key.replace(/ (i|ii|iii|iv|v)$/, '');

/**
 * A support gem's round skill icon, as the game's skill panel shows it, or
 * undefined for a name the list doesn't know (lineage supports, new ones).
 */
export function supportIcon(name: string): string | undefined {
  if (!iconByName || !iconByFamily) {
    iconByName = new Map();
    iconByFamily = new Map();
    for (const [gem, file] of Object.entries(iconData.icons as Record<string, string>)) {
      const key = gemArtKey(gem);
      iconByName.set(key, file);
      if (!iconByFamily.has(family(key))) iconByFamily.set(family(key), file);
    }
  }
  const key = gemArtKey(name);
  const file = iconByName.get(key) ?? iconByFamily.get(family(key));
  return file && /^[a-z0-9_]+$/.test(file) ? `${iconData.base}${file}.webp` : undefined;
}

/** How gem names are matched: case, accents and curly apostrophes don't count ("Cloud Of Vipers", "Morrigan's"). */
export function gemArtKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function base64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The web.poecdn.com address of a gem's art, from its folder, file and the CDN's check. */
export function poecdnGemUrl(folder: string, file: string, check: string): string {
  const spec = JSON.stringify([25, 14, { f: `${folder}/${file}`, w: 1, h: 1, scale: 1, realm: 'poe2' }]);
  return `https://web.poecdn.com/gen/image/${base64Url(spec)}/${check}/${file}.png`;
}

/**
 * A support gem's art on web.poecdn.com, or undefined for a name the list
 * doesn't know. A strength the list lacks ("Barbs III") borrows another
 * strength's art.
 */
export function supportGemArt(name: string): string | undefined {
  if (!byName || !byFamily) {
    const rows = data.gems as Row[];
    byName = new Map(rows.map((row) => [gemArtKey(row[0]), row]));
    byFamily = new Map();
    for (const row of rows) {
      const key = family(gemArtKey(row[0]));
      if (!byFamily.has(key)) byFamily.set(key, row);
    }
  }
  const key = gemArtKey(name);
  const row = byName.get(key) ?? byFamily.get(family(key));
  const folder = row && FOLDERS[row[1]];
  return row && folder ? poecdnGemUrl(folder, row[2], row[3]) : undefined;
}
