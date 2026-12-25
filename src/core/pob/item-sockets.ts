/**
 * An item's rune sockets and what's in them. Path of Building's text and a
 * trade listing name each rune; an item copied in game only says how many
 * sockets it has and what its runes give together.
 */
import type { ParsedItem } from '../item/types';
import { isPobItemText } from './item';
import { runeArt } from './item-art';

export interface ItemSocket {
  /** The rune, soul core or idol in it; '' when the text doesn't say which, or whether there is one. Not there: empty. */
  rune?: string;
  /** The rune's picture. */
  icon?: string;
}

const socket = (rune?: string): ItemSocket => {
  if (rune === undefined) return {};
  const icon = runeArt(rune);
  return { rune, ...(icon ? { icon } : {}) };
};

/** So many sockets, the first ones holding these runes. */
export function namedSockets(count: number, runes: readonly (string | undefined)[]): ItemSocket[] {
  return Array.from({ length: count }, (_, i) => socket(runes[i]));
}

/** The sockets of an item read from this text. */
export function itemSockets(item: Pick<ParsedItem, 'sockets' | 'mods'>, text: string): ItemSocket[] {
  const count = item.sockets ?? 0;
  if (isPobItemText(text)) {
    const runes = [...text.matchAll(/^[ \t]*Rune:[ \t]*(.*?)[ \t]*$/gm)].map((m) => (m[1] && m[1] !== 'None' ? m[1] : undefined));
    return namedSockets(count, runes);
  }
  return namedSockets(count, item.mods.some((m) => m.source === 'rune') ? Array.from({ length: count }, () => '') : []);
}
