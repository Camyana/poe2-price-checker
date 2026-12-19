import type { TradeStaticGroup } from '../trade/types';

/** Something you can search for and tier: a currency, rune, omen, fragment… */
export interface CatalogItem {
  name: string;
  /** Human category, e.g. "Currency", "Omens". */
  category: string;
  /** Absolute icon URL, when the trade API provided one. */
  icon?: string;
}

const ICON_HOST = 'https://web.poecdn.com';

/** Trade static groups that aren't loot (or aren't base types a filter can name). */
const SKIPPED_GROUPS = new Set(['Misc', 'Cards', 'Waystones', 'MapsUnique', 'Ultimatum', 'Sanctum']);

export function catalogFromTradeStatic(groups: TradeStaticGroup[]): CatalogItem[] {
  const items: CatalogItem[] = [];
  for (const group of groups) {
    if (SKIPPED_GROUPS.has(group.id)) continue;
    const category = group.label ?? group.id;
    for (const entry of group.entries) {
      if (!entry.text || entry.id === 'sep') continue;
      items.push({
        name: entry.text,
        category,
        icon: entry.image ? (entry.image.startsWith('http') ? entry.image : ICON_HOST + entry.image) : undefined,
      });
    }
  }
  return items;
}

/**
 * Merges item lists, keeping the first category seen for a name but filling
 * in an icon from any source that has one.
 */
export function mergeCatalogs(...lists: CatalogItem[][]): CatalogItem[] {
  const byName = new Map<string, CatalogItem>();
  for (const list of lists) {
    for (const item of list) {
      const existing = byName.get(item.name);
      if (!existing) byName.set(item.name, { ...item });
      else if (!existing.icon && item.icon) existing.icon = item.icon;
    }
  }
  return [...byName.values()];
}

/**
 * How well a name matches what was typed (lower case, trimmed): 0 the whole
 * name, 1 its start, 2 the start of a later word, 3 anywhere, 4 every typed
 * word somewhere; -1 no match.
 */
export function matchScore(text: string, q: string): number {
  const name = text.toLowerCase();
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(' ' + q)) return 2;
  if (name.includes(q)) return 3;
  return q.split(/\s+/).every((w) => name.includes(w)) ? 4 : -1;
}

/**
 * Ranks catalog items for a search box: whole-word prefix matches first,
 * then substring matches, then items containing every typed word.
 */
export function searchCatalog(items: CatalogItem[], query: string, limit = 50): CatalogItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: [number, CatalogItem][] = [];
  for (const item of items) {
    const score = matchScore(item.name, q);
    if (score >= 0) scored.push([score, item]);
  }
  // Ties: items the trade site knows (they have icons) first, then A to Z.
  scored.sort(
    (a, b) => a[0] - b[0] || Number(!a[1].icon) - Number(!b[1].icon) || a[1].name.localeCompare(b[1].name),
  );
  return scored.slice(0, limit).map((s) => s[1]);
}
