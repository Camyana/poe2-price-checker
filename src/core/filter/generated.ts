import { parseFilter, serializeFilter, type FilterBlock, type FilterDocument, type FilterNode } from './document';

/**
 * Rules the designer writes fresh on every save, from the rules around them:
 * "[SAY]" rules for spoken item names (tts.ts), "[SOUND]" rules for sounds
 * picked for one item (item-sounds.ts) and "[BORDER]" rules for borders in
 * the item's rarity colour (rarity-borders.ts). They come off when a filter is
 * opened, so nothing edits them and no list or tier counts them.
 */

/** Header tag of spoken-name rules. Matches the spoken filters made before the designer wrote them, so those are recognised too. */
export const TTS_TAG = '[SAY]';
/** Header tag of the rules that play a sound picked for one item. */
export const SOUND_TAG = '[SOUND]';
/** Header tag of a rule's copies for one rarity each, with that rarity's border. */
export const BORDER_TAG = '[BORDER]';

const TTS_HEADER = /^\s*\[SAY\]\s/;
const SOUND_HEADER = /^\s*\[SOUND\]\s/;
const BORDER_HEADER = /^\s*\[BORDER\]\s/;

export function isTtsBlock(block: FilterBlock): boolean {
  return TTS_HEADER.test(block.headerComment ?? '');
}

export function isItemSoundBlock(block: FilterBlock): boolean {
  return SOUND_HEADER.test(block.headerComment ?? '');
}

export function isBorderBlock(block: FilterBlock): boolean {
  return BORDER_HEADER.test(block.headerComment ?? '');
}

/** Takes every rule `which` picks out (with the blank line written after it). Returns how many. */
export function stripRules(doc: FilterDocument, which: (block: FilterBlock) => boolean): number {
  const out: FilterNode[] = [];
  let removed = 0;
  let dropBlank = false;
  for (const node of doc.nodes) {
    if (node.kind === 'block' && which(node)) {
      removed++;
      dropBlank = true;
      continue;
    }
    if (dropBlank && node.kind === 'raw' && node.lines[0]?.trim() === '') {
      const rest = node.lines.slice(1);
      if (rest.length) out.push({ kind: 'raw', lines: rest });
    } else {
      out.push(node);
    }
    dropBlank = false;
  }
  doc.nodes = out;
  return removed;
}

/** The filter as the player edits it: no [SAY], [SOUND] or [BORDER] rules. */
export function withoutGenerated(text: string): string {
  const doc = parseFilter(text);
  return stripRules(doc, (b) => isTtsBlock(b) || isItemSoundBlock(b) || isBorderBlock(b)) ? serializeFilter(doc) : text;
}
