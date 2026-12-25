/** An item's picture from the game (core/pob/item-art.ts), or an outline of its kind when there's none or it can't load. */
import { itemArt } from '../../core/pob/item-art';
import { classGlyph, el, glyph } from '../trade-market/doll';

export function itemPicture(base: string, itemClass?: string, unique?: string): HTMLElement {
  return picture(itemArt(base, unique, unique ? 'Unique' : undefined), itemClass);
}

/** A picture by its address, with the same fallback. */
export function picture(url: string | undefined, itemClass?: string): HTMLElement {
  const box = el('span', 'im-pic');
  if (!url) {
    box.append(glyph(classGlyph(itemClass)));
    return box;
  }
  const img = el('img');
  img.src = url;
  img.alt = '';
  img.loading = 'lazy';
  img.draggable = false;
  img.addEventListener('error', () => img.replaceWith(glyph(classGlyph(itemClass))));
  box.append(img);
  return box;
}
