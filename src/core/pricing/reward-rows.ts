import type { OcrLine } from '../mods/reveal';
import { convert, type MarketPrice } from './currency-market';
import type { PricingContext } from './types';

/**
 * Reward lists read off the screen, such as the Runes of Aldur pages: rows
 * like "2x Exalted Orb" or "Verisium Pile", and on the Runeshape
 * Combinations list gems: "Skill Level 20: Conductive Runes", "Skill:
 * Repulsion", "Support: Concussive Runes". Currency rows are matched to a
 * trade exchange item and priced with the Currency Exchange (poe.ninja)
 * prices here; gems aren't on the exchange, so reward-trade.ts prices them
 * with trade searches afterwards.
 */

/** A gem a reward row gives. */
export interface GemReward {
  /** Its name as the trade site spells it, e.g. "Fragments Of The Past". */
  name: string;
  /** "Skill Level 20: ..." gives a level 20 gem. Without a level, listings of any level are compared. */
  level?: number;
  support: boolean;
}

export interface RewardRow {
  count: number;
  name: string;
  /** Trade exchange id, e.g. "exalted". Undefined: a row of the list that isn't on the exchange. */
  id?: string;
  group?: string;
  /** A gem: priced with a trade search (reward-trade.ts), not the exchange. */
  gem?: GemReward;
  /**
   * A stack of the exchange item `id` whose size the list doesn't show
   * ("Verisium Pile" is some Verisium): only the price of one is known.
   */
  pile?: boolean;
  box: { x: number; y: number; width: number; height: number };
}

export interface PricedRow extends RewardRow {
  /** Price of one, in `currency`. Undefined when there is no price. */
  each?: number;
  /** count x each. */
  total?: number;
  /** Gem rows: the trade search hasn't answered yet. */
  pending?: boolean;
  /** Gem rows: how many matching listings the trade site has. */
  listed?: number;
  /** Gem rows: why there is no price, e.g. "None on trade". */
  note?: string;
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
  /**
   * How much of `currency` one exalted is worth, to show trade prices
   * (counted in exalted) in it. Undefined when the rates didn't load.
   */
  perExalted?: number;
}

/** Whether a row was recognised: an exchange item (a pile too) or a gem. */
export function isKnownRow(row: RewardRow): boolean {
  return !!row.id || !!row.gem;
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

/**
 * A gem row of the Runeshape Combinations list (Dec 15 2026): "Skill Level
 * 20: Conductive Runes", "Skill: Repulsion", "Support: Concussive Runes".
 * OCR can drop or misread the colon, and read "Skill" with a 1 or | for an l.
 */
const GEM_REWARD = /^(sk[il1|]{3}|supp?ort|spirit|meta)(?:\s+gem)?(?:\s+level\s*([\dOoIl|]{1,2}))?\s*[:;.,]?\s*(.+)$/i;

/** "Skill Level 20: Conductive Runes" -> a level 20 Conductive Runes; undefined unless the rest names a gem. */
export function parseGemReward(name: string, gemFor: (name: string) => string | undefined): GemReward | undefined {
  const m = GEM_REWARD.exec(name.replace(/\s+/g, ' ').trim());
  if (!m) return undefined;
  const rest = m[3]!.trim();
  const gem = gemFor(rest) ?? gemFor(trimJunk(rest));
  if (!gem) return undefined;
  const level = m[2] ? Number(m[2].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1')) : 0;
  const reward: GemReward = { name: gem, support: /^su/i.test(m[1]!) };
  if (level > 0) reward.level = level;
  return reward;
}

/** "Verisium Pile": some Verisium, how much the list doesn't say. */
const PILE = /^(.+?)\s+pile$/i;

/** OCR sometimes adds a stray trailing dot or quote. */
function trimJunk(name: string): string {
  return name.replace(/[^A-Za-z' -]+$/, '').trim();
}

/** The reward one OCR line names, or undefined when it names nothing known. */
function matchRow(
  line: OcrLine,
  idFor: (name: string) => string | undefined,
  groupFor: (id: string) => string | undefined,
  gemFor: ((name: string) => string | undefined) | undefined,
): RewardRow | undefined {
  const { count, name } = splitCount(line.text);
  if (name.length < 3) return undefined;
  const box = boxOf(line);
  const id = idFor(name) ?? idFor(trimJunk(name));
  if (id) return { count, name, id, group: groupFor(id), box };
  const gem = gemFor && parseGemReward(name, gemFor);
  if (gem) return { count, name, gem, box };
  const pile = PILE.exec(trimJunk(name));
  const of = pile ? idFor(pile[1]!) : undefined;
  if (of) return { count: 1, name, id: of, group: groupFor(of), pile: true, box };
  return undefined;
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
 * Finds the OCR lines that name a reward: an exchange item, a pile of one,
 * or with `gemFor` a gem ("Skill Level 20: Conductive Runes"). `idFor` maps
 * an item name to its trade id (StaticIndex.idFor) and `gemFor` a gem name
 * to the trade site's spelling (BaseTypeIndex.gemFor), so anything else on
 * screen is skipped.
 */
export function findRewardRows(
  lines: OcrLine[],
  idFor: (name: string) => string | undefined,
  groupFor: (id: string) => string | undefined = () => undefined,
  gemFor?: (name: string) => string | undefined,
): RewardRow[] {
  const rows: RewardRow[] = [];
  const rest: OcrLine[] = [];
  for (const line of lines) {
    const row = matchRow(line, idFor, groupFor, gemFor);
    if (row) rows.push(row);
    else rest.push(line);
  }
  // Lists are right- or left-aligned. Lines lined up with two or more known
  // rows and inside the list are rows too (items with no price).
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

/**
 * Prices reward rows with the Currency Exchange prices, in the configured
 * currency. Gem rows come back `pending`: reward-trade.ts prices them.
 */
export async function priceRewardRows(rows: RewardRow[], ctx: PricingContext): Promise<RewardPrices> {
  const currency = ctx.config.pricing.exchangeCurrency || 'exalted';
  const out: RewardPrices = {
    rows: rows.map((r) => (r.gem ? { ...r, pending: true } : { ...r })),
    currency,
    source: ctx.market?.name ?? 'none',
    league: ctx.league,
  };
  if (currency === 'exalted') out.perExalted = 1;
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
    // A pile's size isn't shown: only one is priced, and it can't be the best.
    if (!row.pile) row.total = row.each * row.count;
  });
  if (rates && currency !== 'exalted') {
    const one = convert(1, 'exalted', currency, rates);
    if (one) out.perExalted = one;
  }
  out.best = bestRow(out.rows);
  if (failed) out.warning = `Couldn't load some prices from ${ctx.market.name}.`;
  return out;
}

/** Index of the row worth the most in all, or undefined when none is priced. */
export function bestRow(rows: PricedRow[]): number | undefined {
  let best = -1;
  rows.forEach((r, i) => {
    if (r.total !== undefined && (best < 0 || r.total > rows[best]!.total!)) best = i;
  });
  return best >= 0 ? best : undefined;
}
