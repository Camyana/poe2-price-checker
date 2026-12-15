/**
 * Looks up the art, Currency Exchange price and trade id of every item the
 * guides name. Prices and art come from poe.ninja's exchange catalog; trade
 * ids and fallback art from the trade site's static list.
 */
import type { MarketCatalog } from '../pricing/currency-market';
import type { StaticIndex } from '../trade/static-index';

export interface PricedItem {
  name: string;
  /** Art URL. */
  icon?: string;
  /** Price of one, in divine. Missing when the exchange doesn't list it. */
  value?: number;
  /** Price change over the last week, in percent. */
  change?: number;
  /** Value traded recently, in divine. */
  volume?: number;
  /** Trade static id: the item trades on the bulk exchange. */
  tradeId?: string;
  /** A Lineage support gem: no bulk id, searched by name instead. */
  gem?: boolean;
}

/**
 * `names` with whatever is known about them. `baseUrl` turns the trade
 * site's relative art paths into full URLs.
 */
export function priceGuideItems(
  names: string[],
  catalog: MarketCatalog | undefined,
  statics: StaticIndex | undefined,
  baseUrl: string,
): Record<string, PricedItem> {
  const byName = new Map((catalog?.items ?? []).map((i) => [i.name.toLowerCase(), i]));
  const out: Record<string, PricedItem> = {};
  for (const name of names) {
    const item: PricedItem = { name };
    const entry = byName.get(name.toLowerCase());
    const tradeId = statics?.idFor(name) ?? (entry && entry.type !== 'LineageSupportGems' ? entry.id : undefined);
    if (tradeId) item.tradeId = tradeId;
    else if (entry?.type === 'LineageSupportGems') item.gem = true;
    if (entry) {
      item.value = entry.value;
      if (entry.change !== undefined) item.change = entry.change;
      if (entry.volume !== undefined) item.volume = entry.volume;
      if (entry.image) item.icon = entry.image;
    }
    if (!item.icon && tradeId) {
      const image = statics?.imageFor(tradeId);
      if (image) item.icon = /^(https?|data):/.test(image) ? image : baseUrl + image;
    }
    out[name] = item;
  }
  return out;
}
