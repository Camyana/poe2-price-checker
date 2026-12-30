import type { ParsedItem } from '../item/types';
import type { StatIndex } from '../trade/stat-index';
import type { StatFilterDraft } from './types';

/*
 * Timeless jewels (Heroic Tragedy, Undying Hate): "Remembrancing 4321
 * songworthy deeds by the line of Vorana". The number is a seed, not a roll:
 * with the socket it decides which notables the passives in the radius
 * become, so 4322 is another jewel, not a slightly better one. A price check
 * searched it like a roll, "4105 or more", which found 2189 Vorana jewels and
 * said nothing about this one (Dec 30 2026).
 *
 * So it is searched exactly (StatFilterDraft.seed: min and max are the
 * number), under any of the names: a name only decides what a Keystone in the
 * radius becomes (Path of Building's PassiveSpec.lua reads it for Keystones
 * alone). Dec 30 2026, number 7367: two of Vorana at 13 and 77 div, one of
 * Medved at 20. There are about 8000 numbers, so often nobody is selling yours: a
 * check then shows the cheapest copies of any number as a floor price
 * (closest.ts).
 */

/** The hash every Timeless jewel's number shares on the trade site; what follows the "|" is the name. */
const SEED_STAT = /\.stat_3418580811\|\d+$/;
/** The line on the item: "... by the line of Vorana", "... in tribute to Kurgal". */
const SEED_LINE = /\b(?:by the line of|in tribute to)\s+\p{L}/iu;

/** Whether a trade stat id is a Timeless jewel's number. */
export function isSeedStat(id: string): boolean {
  return SEED_STAT.test(id);
}

/** A Timeless jewel's number, from its text; undefined for any other item. */
export function seedOf(item: ParsedItem): number | undefined {
  if (!/^Timeless Jewel$/i.test(item.baseType)) return undefined;
  return item.mods.find((m) => SEED_LINE.test(m.text))?.values[0];
}

/** "Remembrancing # songworthy deeds by the line of Vorana\nPassives ..." -> the words before the name, and the name. */
function nameIn(text: string): { words: string; name: string } {
  const line = text.split('\n', 1)[0]!.trim();
  const at = line.lastIndexOf(' ') + 1;
  return { words: line.slice(0, at), name: line.slice(at) };
}

/**
 * Makes a stat filter the jewel's number, exactly, under any of its unique's
 * names, and returns the filter that keeps to its own name (off).
 */
export function searchSeed(draft: StatFilterDraft, index: StatIndex): StatFilterDraft | undefined {
  draft.seed = true;
  draft.enabled = true;
  draft.why =
    'Its number decides which notables the passives in its radius become, so only copies with the same number compare. Starts on.';
  const { words, name } = nameIn(index.text(draft.id) ?? '');
  // The other names of this unique, not the other Timeless jewel's.
  const others = index.options(draft.id).filter((e) => e.id !== draft.id && nameIn(e.text).words === words);
  if (!others.length) return undefined;
  draft.anyOf = others.map((e) => e.id);
  draft.why += ` Any name is searched: ${[name, ...others.map((e) => nameIn(e.text).name)].join(', ')}.`;
  return {
    id: draft.id,
    label: `Only ${name}`,
    source: draft.source,
    enabled: false,
    why: `Copies of ${name} only. The name decides what a Keystone in the radius becomes, and nothing else. Starts off.`,
  };
}
