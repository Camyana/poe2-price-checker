import type { OcrLine } from '../mods/reveal';
import type { MarketPrice } from './currency-market';
import type { PricingContext } from './types';

/**
 * Reward lists read off the screen, such as the Runes of Aldur page: rows
 * like "2x Exalted Orb" or "Verisium Pile". Each row is matched to a trade
 * exchange item and priced with the Currency Exchange (poe.ninja) prices.
 */

export interface RewardRow {
  count: number;
  name: string;
  /** Trade exchange id, e.g. "exalted". Undefined: a row of the list that isn't on the exchange. */
  id?: string;
  group?: string;
  box: { x: number; y: number; width: number; height: number };
}

export interface PricedRow extends RewardRow {
  /** Price of one, in `currency`. Undefined when the exchange has no price. */
  each?: number;
  /** count x each. */
  total?: number;
}

export interface RewardPrices {
  rows: PricedRow[];
  /** What prices are shown in, e.g. "exalted". */
  currency: string;
  source: string;
  league: string;
  /** Index of the most valuable row, if any priced. */
  best?: number;
  warning?: string;
}

// OCR reads "1x" as "IX", "lx", "Ix" or "|x": a lone I, l, | or i counts as 1.
const COUNT = /^([\dlI|i!]{1,4})\s*[xX×]\s+(.+)$/;

/** "2x Exalted Orb" -> { count: 2, name: "Exalted Orb" }; "IX Chaos Orb" -> 1x. */
export function splitCount(text: string): { count: number; name: string } {
  const clean = text.replace(/\s+/g, ' ').trim();
  const m = COUNT.exec(clean);
  if (m) {
    const count = Number(m[1]!.replace(/[lI|i!]/g, '1'));
    if (count > 0) return { count, name: m[2]!.trim() };
  }
  return { count: 1, name: clean };
}

/** Lowercase letters and digits only: OCR splits and joins words ("Au mentation"). */
function squash(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function editDistance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Builds a name -> id lookup that forgives OCR slips: exact name first, then
 * the closest exchange name within a few letters, if one stands out.
 */
export function fuzzyNameLookup(
  idFor: (name: string) => string | undefined,
  names: readonly string[],
): (name: string) => string | undefined {
  const squashed = names.map((n) => ({ name: n, key: squash(n) })).filter((n) => n.key.length >= 4);
  const exact = new Map(squashed.map((n) => [n.key, n.name] as const));
  return (name) => {
    const direct = idFor(name);
    if (direct) return direct;
    const key = squash(name);
    if (key.length < 5) return undefined;
    const same = exact.get(key);
    if (same) return idFor(same);
    const cap = Math.max(1, Math.floor(key.length * 0.12));
    let best: string | undefined;
    let bestD = cap + 1;
    let tie = false;
    for (const n of squashed) {
      const d = editDistance(key, n.key, cap);
      if (d < bestD) {
        best = n.name;
        bestD = d;
        tie = false;
      } else if (d === bestD && d <= cap) tie = true;
    }
    return best && !tie ? idFor(best) : undefined;
  };
}

/**
 * Finds the OCR lines that name an exchange item. `idFor` maps an item name
 * to its trade id (StaticIndex.idFor), so anything else on screen is skipped.
 */
export function findRewardRows(
  lines: OcrLine[],
  idFor: (name: string) => string | undefined,
  groupFor: (id: string) => string | undefined = () => undefined,
): RewardRow[] {
  const rows: RewardRow[] = [];
  const rest: OcrLine[] = [];
  for (const line of lines) {
    const { count, name } = splitCount(line.text);
    // OCR sometimes adds a stray trailing dot or quote.
    const id = name.length < 3 ? undefined : idFor(name) ?? idFor(name.replace(/[^A-Za-z' -]+$/, '').trim());
    if (!id) {
      rest.push(line);
      continue;
    }
    rows.push({ count, name, id, group: groupFor(id), box: boxOf(line) });
  }
  // Lists are right- or left-aligned. Lines lined up with two or more known
  // rows and inside the list are rows too (items the exchange doesn't list).
  if (rows.length >= 2) {
    const height = median(rows.map((r) => r.box.height));
    const rights = rows.map((r) => r.box.x + r.box.width);
    const lefts = rows.map((r) => r.box.x);
    const aligned = (values: number[]) => Math.max(...values) - Math.min(...values) < height;
    const edge = aligned(rights) ? { side: 'right', at: median(rights) } : aligned(lefts) ? { side: 'left', at: median(lefts) } : null;
    if (edge) {
      // Rows of the list are evenly spaced; grow the list up and down one row at a time.
      const ys = rows.map((r) => r.box.y).sort((a, b) => a - b);
      const gaps = ys.slice(1).map((y, i) => y - ys[i]!).filter((g) => g > height);
      const pitch = gaps.length ? Math.min(...gaps) : height * 3;
      let top = ys[0]!;
      let bottom = ys[ys.length - 1]!;
      const candidates = rest.filter((line) => {
        const at = edge.side === 'right' ? line.x + line.width : line.x;
        // Same text size as the list: captions and tooltips are smaller.
        if (line.height < height * 0.7 || line.height > height * 1.6) return false;
        return Math.abs(at - edge.at) <= height && /[A-Za-z]{3}/.test(splitCount(line.text).name);
      });
      let added = true;
      while (added) {
        added = false;
        for (const line of candidates.splice(0)) {
          if (line.y >= top - pitch * 1.6 && line.y <= bottom + pitch * 1.6) {
            const { count, name } = splitCount(line.text);
            rows.push({ count, name, box: boxOf(line) });
            top = Math.min(top, line.y);
            bottom = Math.max(bottom, line.y);
            added = true;
          } else candidates.push(line);
        }
      }
    }
  }
  return rows.sort((a, b) => a.box.y - b.box.y);
}

function boxOf(line: OcrLine): RewardRow['box'] {
  return { x: line.x, y: line.y, width: line.width, height: line.height };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Prices reward rows with the Currency Exchange prices, in the configured currency. */
export async function priceRewardRows(rows: RewardRow[], ctx: PricingContext): Promise<RewardPrices> {
  const currency = ctx.config.pricing.exchangeCurrency || 'exalted';
  const out: RewardPrices = { rows: rows.map((r) => ({ ...r })), currency, source: ctx.market?.name ?? 'none', league: ctx.league };
  if (!ctx.market) {
    out.warning = 'No Currency Exchange price source is set up.';
    return out;
  }
  let failed = false;
  const [rates, prices] = await Promise.all([
    ctx.market.rates(ctx.league).catch(() => {
      failed = true;
      return undefined;
    }),
    Promise.all(
      rows.map((r) =>
        !r.id ? Promise.resolve(undefined) : ctx.market!.price(ctx.league, r.id, r.group).catch((): MarketPrice | undefined => {
          failed = true;
          return undefined;
        }),
      ),
    ),
  ]);
  out.rows.forEach((row, i) => {
    const p = prices[i];
    if (!p) return;
    const perPrimary = (c: string) => (c === p.primary ? 1 : (rates?.rates ?? p.rates)[c]);
    const rate = perPrimary(currency);
    if (!rate) return;
    row.each = p.value * rate;
    row.total = row.each * row.count;
  });
  let best = -1;
  out.rows.forEach((r, i) => {
    if (r.total !== undefined && (best < 0 || r.total > out.rows[best]!.total!)) best = i;
  });
  if (best >= 0) out.best = best;
  if (failed) out.warning = `Couldn't load some prices from ${ctx.market.name}.`;
  return out;
}
