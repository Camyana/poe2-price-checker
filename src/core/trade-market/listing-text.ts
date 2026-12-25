/**
 * A trade listing's item (the site's /fetch result) written out the way the
 * game copies an item, so the app's item parser reads it like any other:
 * the Trade market compares listings with a build's items this way.
 */
import { baseClass } from '../pob/item';
import { listedItem, type ListedItem, type ListedMod } from '../pricing/listed-item';

const SUFFIX: Partial<Record<ListedMod['kind'], string>> = {
  enchant: ' (enchant)',
  rune: ' (rune)',
  implicit: ' (implicit)',
  fractured: ' (fractured)',
  desecrated: ' (desecrated)',
  crafted: ' (crafted)',
};

/** Implicit-side lines (above the explicit mods in game). */
const IMPLICIT_SIDE = new Set<ListedMod['kind']>(['enchant', 'rune', 'implicit', 'skill']);

/** The listed item as game text, or undefined when the listing isn't an item. */
export function listingText(raw: unknown): string | undefined {
  const item = listedItem(raw);
  return item && listedItemText(item);
}

/** The same for an item already read from its listing (the listings panel's Copy). */
export function listedItemText(item: ListedItem): string {
  const itemClass = baseClass(item.baseType);
  const sections: string[][] = [];
  const head = [...(itemClass ? [`Item Class: ${itemClass}`] : []), `Rarity: ${item.rarity}`];
  if (item.name && item.rarity !== 'Magic') head.push(item.name, item.baseType);
  else head.push(item.name ?? item.baseType);
  sections.push(head);
  const props = item.properties
    .filter((p) => p.values.length)
    .map((p) => `${p.label}: ${p.values.map((v) => v.text).join(', ')}${p.values.some((v) => v.tone === 'augmented') ? ' (augmented)' : ''}`);
  if (props.length) sections.push(props);
  if (item.requirements) sections.push([`Requires: ${item.requirements}`]);
  if (item.sockets?.count) sections.push([`Sockets: ${Array.from({ length: item.sockets.count }, () => 'S').join(' ')} `]);
  sections.push([`Item Level: ${item.itemLevel ?? 1}`]);
  const mods = item.mods.filter((m) => !m.unrevealed);
  const implicit = mods.filter((m) => IMPLICIT_SIDE.has(m.kind)).map((m) => m.text + (SUFFIX[m.kind] ?? ''));
  const explicit = mods.filter((m) => !IMPLICIT_SIDE.has(m.kind)).map((m) => m.text + (SUFFIX[m.kind] ?? ''));
  if (implicit.length) sections.push(implicit);
  if (explicit.length) sections.push(explicit);
  const flags = item.flags.map((f) => f.text).filter((t) => t !== 'Unidentified');
  if (!item.identified) flags.unshift('Unidentified');
  if (flags.length) sections.push(flags);
  return sections.map((s) => s.join('\n')).join('\n--------\n');
}

/** The listing's asking price as the site shows it, "12 exalted"; undefined when it has none. */
export function listingPrice(listing: unknown): string | undefined {
  if (!listing || typeof listing !== 'object') return undefined;
  const price = (listing as { price?: { amount?: unknown; currency?: unknown } }).price;
  if (!price || typeof price.amount !== 'number' || typeof price.currency !== 'string') return undefined;
  return `${price.amount} ${price.currency}`;
}
