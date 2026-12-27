import type { PriceResult, PricingContext } from './types';

/**
 * The trade site's art for each currency a result shows (exalted, divine,
 * alchemy...), so the overlay can draw prices as "4 [orb]" like the game.
 * Missing art is left out and the overlay falls back to the short name.
 */
export async function currencyIcons(result: Pick<PriceResult, 'listings'> & Partial<PriceResult>, ctx: PricingContext): Promise<Record<string, string>> {
  const ids = new Set<string>();
  const add = (id?: string) => id && ids.add(id);
  for (const l of result.listings) {
    add(l.currency);
    add(l.asked?.currency);
  }
  const s = result.summary;
  if (s) {
    add(s.currency);
    add(s.alt?.currency);
    add(s.shown?.min.currency);
    add(s.shown?.median.currency);
  }
  const e = result.estimate;
  if (e) for (const p of [e.expected, e.low, e.high]) if (p) add(p.currency);
  add(result.market?.currency);
  add(result.market?.alt?.currency);
  add(result.rate?.per);
  add(result.rate?.currency);
  return iconsFor(ids, ctx);
}

/** The trade site's art for currency ids, as absolute URLs. Ids without art are left out. */
export async function iconsFor(ids: Iterable<string>, ctx: PricingContext): Promise<Record<string, string>> {
  const wanted = new Set(ids);
  if (!wanted.size) return {};

  try {
    const index = await ctx.data.static();
    const icons: Record<string, string> = {};
    for (const id of wanted) {
      const image = index.imageFor(id);
      if (image) icons[id] = /^(https?|data):/.test(image) ? image : ctx.api.baseUrl + image;
    }
    return icons;
  } catch {
    return {};
  }
}
