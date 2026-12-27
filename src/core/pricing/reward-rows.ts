import type { OcrLine, OcrWord } from '../mods/reveal';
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
  /** How much of `currency` one divine is worth (see tagPrice). Undefined when the rates didn't load. */
  perDivine?: number;
}

/** From this many divines up, a reward's price shows in divines. */
const DIVINE_FROM = 0.5;

/** A price in `currency` the way its tag shows it: in divines once it's worth DIVINE_FROM of one. */
export function tagPrice(amount: number, currency: string, perDivine: number | undefined): { amount: number; currency: string } {
  const divines = perDivine ? amount / perDivine : 0;
  return divines >= DIVINE_FROM ? { amount: divines, currency: 'divine' } : { amount, currency };
}

/** Whether a row was recognised: an exchange item (a pile too) or a gem. */
export function isKnownRow(row: RewardRow): boolean {
  return !!row.id || !!row.gem;
}

// OCR reads "1x" as "IX", "lx", "Ix" or "|x": a lone I, l, | or i counts as 1.
// It also reads a 0 as the letter O: "10x Chaos Orb" came back as "IOX Chaos Orb".
const COUNT = /^([\dlI|i!Oo]{1,4})\s*[xX×]\s+(.+)$/;

/** The count OCR read: "IO" is 10. 0 when it isn't one. */
function countOf(digits: string): number {
  return Number(digits.replace(/[lI|i!]/g, '1').replace(/[Oo]/g, '0'));
}

/** "2x Exalted Orb" -> { count: 2, name: "Exalted Orb" }; "IX Chaos Orb" -> 1x; "IOX Chaos Orb" -> 10x. */
export function splitCount(text: string): { count: number; name: string } {
  const clean = text.replace(/\s+/g, ' ').trim();
  const m = COUNT.exec(clean);
  if (m) {
    const count = countOf(m[1]!);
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
  return matchGem(name, gemFor)?.reward;
}

/** The gem a row names, and the part of `name` that named it (trailing junk left off). */
function matchGem(name: string, gemFor: (name: string) => string | undefined): { reward: GemReward; used: string } | undefined {
  const clean = name.replace(/\s+/g, ' ').trim();
  const m = GEM_REWARD.exec(clean);
  if (!m) return undefined;
  const rest = m[3]!.trim();
  const direct = gemFor(rest);
  const gem = direct ?? gemFor(trimJunk(rest));
  if (!gem) return undefined;
  const level = m[2] ? Number(m[2].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1')) : 0;
  const reward: GemReward = { name: gem, support: /^su/i.test(m[1]!) };
  if (level > 0) reward.level = level;
  return { reward, used: direct ? clean : trimJunk(clean) };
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
  // `name` of the row is the part that named it: trailing junk the OCR read along with it is left off.
  const trimmed = trimJunk(name);
  const direct = idFor(name);
  const id = direct ?? idFor(trimmed);
  if (id) {
    const used = direct ? name : trimmed;
    return { count, name: used, id, group: groupFor(id), box: nameBox(line, name, used) };
  }
  const gem = gemFor && matchGem(name, gemFor);
  if (gem) return { count, name: gem.used, gem: gem.reward, box: nameBox(line, name, gem.used) };
  const pile = PILE.exec(trimmed);
  const of = pile ? idFor(pile[1]!) : undefined;
  if (of) return { count: 1, name: trimmed, id: of, group: groupFor(of), pile: true, box: nameBox(line, name, trimmed) };
  return undefined;
}

/**
 * The box of a row's count and item name only. OCR can read a row together
 * with more text further along the same line (a number, another column), so
 * the line's box reaches past the name and a tag lined up with it would sit
 * too far over. `used` is the start of `name` that named the item; the words
 * that spell the count and it make the box. Lines without word boxes (older
 * fixtures), or where the whole name was used, keep the line's box.
 */
function nameBox(line: OcrLine, name: string, used: string): RewardRow['box'] {
  const words = line.words;
  const extra = squash(name).length - squash(used).length;
  if (!words?.length || extra <= 0) return boxOf(line);
  const want = squash(line.text).length - extra;
  const taken: OcrWord[] = [];
  let have = 0;
  for (const word of words) {
    if (have >= want) break;
    taken.push(word);
    have += squash(word.text).length;
  }
  if (!taken.length || taken.length === words.length) return boxOf(line);
  const x = Math.min(...taken.map((w) => w.x));
  const y = Math.min(...taken.map((w) => w.y));
  const right = Math.max(...taken.map((w) => w.x + w.width));
  const bottom = Math.max(...taken.map((w) => w.y + w.height));
  return { x, y, width: right - x, height: bottom - y };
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

/** The reward list found on screen, and what was left out of it. */
export interface RewardList {
  /** The list's rows, top to bottom. */
  rows: RewardRow[];
  /** Lines that named a reward but aren't part of the list (a tooltip, a ground label, chat), and why. */
  dropped: { row: RewardRow; reason: string }[];
  /** The edge the list's rows line up on; undefined when there is no list. */
  side?: 'left' | 'right';
  /** Where the price tags start (see rewardColumnX); undefined when there is no list. */
  columnX?: number;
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
  return findRewardList(lines, idFor, groupFor, gemFor).rows;
}

/**
 * Rows of a list are evenly spaced. One row the OCR missed leaves a gap of
 * two pitches; a list still counts as one piece across such a gap.
 */
const MAX_ROW_GAP = 2.6;

/**
 * findRewardRows, with the rows it left out. The whole screen is read, so an
 * item name can turn up anywhere: in a tooltip, a ground label, chat or the
 * stash. Only the list counts: the largest group of matched rows that line
 * up on one edge (right on a tie) and follow each other down the screen.
 * From there the list grows up and down to lines lined up with it (items the
 * exchange lacks).
 *
 * A list of one row (a Runeshape Combinations list with a single
 * combination, "1x Olroth's Saga") has nothing to line up with, so a lone
 * row counts when it sits under a list heading, or when it can only be a
 * reward row: it gives a count ("1x ...") or a gem ("Skill Level 20: ...").
 * A bare item name (a tooltip title, a ground label) never makes a list on
 * its own. With neither there is no list, and every match is dropped.
 */
export function findRewardList(
  lines: OcrLine[],
  idFor: (name: string) => string | undefined,
  groupFor: (id: string) => string | undefined = () => undefined,
  gemFor?: (name: string) => string | undefined,
): RewardList {
  const matched: RewardRow[] = [];
  const rest: OcrLine[] = [];
  /** Rows whose line gave a count ("1x Olroth's Saga"). */
  const counted = new Set<RewardRow>();
  for (const line of lines.flatMap(splitAtGaps)) {
    const row = matchRow(line, idFor, groupFor, gemFor);
    if (!row) {
      rest.push(line);
      continue;
    }
    matched.push(row);
    if (hasCount(line.text)) counted.add(row);
  }
  if (!matched.length) return { rows: [], dropped: [] };

  const rightOf = (b: RewardRow['box']) => b.x + b.width;
  let height = median(matched.map((r) => r.box.height));
  let side: 'left' | 'right' = 'right';
  let core: RewardRow[] = [];
  if (matched.length >= 2) {
    const byRight = largestAligned(matched, (r) => rightOf(r.box), height);
    const byLeft = largestAligned(matched, (r) => r.box.x, height);
    side = byRight.length >= byLeft.length ? 'right' : 'left';
    core = longestRun(side === 'right' ? byRight : byLeft, height);
  }
  if (core.length < 2) {
    const lone = loneRow(matched, rest.filter(isListHeading), counted);
    if (!lone) {
      const reason = matched.length < 2 ? 'a lone match with no count or list heading' : 'no two rows line up';
      return { rows: [], dropped: matched.map((row) => ({ row, reason })) };
    }
    // The reward lists seen so far are right-aligned; the row's own size sets the scale.
    core = [lone];
    side = 'right';
    height = lone.box.height;
  }

  const edgeOf = (b: RewardRow['box']) => (side === 'right' ? rightOf(b) : b.x);
  const edge = median(core.map((r) => edgeOf(r.box)));
  const lined = (b: RewardRow['box']) => Math.abs(edgeOf(b) - edge) <= height;
  // Same text size as the list: captions and tooltips are smaller.
  const sameSize = (b: RewardRow['box']) => b.height >= height * 0.7 && b.height <= height * 1.6;

  const rows = [...core];
  const ys = core.map((r) => r.box.y).sort((a, b) => a - b);
  const pitch = rowPitch(ys, height);
  let top = ys[0]!;
  let bottom = ys[ys.length - 1]!;
  // Grow the list up and down one row at a time: lines lined up with it (items
  // with no price) and matches the run above left out across a wider gap.
  const candidates: RewardRow[] = [
    ...matched.filter((r) => !core.includes(r) && lined(r.box) && sameSize(r.box)),
    ...rest
      .filter((line) => lined(line) && sameSize(line) && /[A-Za-z]{3}/.test(splitCount(line.text).name))
      .map((line) => ({ ...splitCount(line.text), box: boxOf(line) })),
  ];
  let added = true;
  while (added) {
    added = false;
    for (const row of candidates.splice(0)) {
      if (row.box.y >= top - pitch * 1.6 && row.box.y <= bottom + pitch * 1.6) {
        rows.push(row);
        top = Math.min(top, row.box.y);
        bottom = Math.max(bottom, row.box.y);
        added = true;
      } else candidates.push(row);
    }
  }
  rows.sort((a, b) => a.box.y - b.box.y);
  const dropped = matched
    .filter((r) => !rows.includes(r))
    .map((row) => ({ row, reason: lined(row.box) ? 'too far from the list' : 'not lined up with the list' }));
  return { rows, dropped, side, columnX: rewardColumnX(rows, side) };
}

/**
 * Where the price tags of a list start, in the rows' pixels: just right of
 * the list. A right-aligned list ends at one edge, so the middle of its right
 * edges is used, and one row read a little long can't push every tag over;
 * a left-aligned list ends where its longest row does. The renderer adds a
 * small gap.
 */
export function rewardColumnX(rows: readonly RewardRow[], side: 'left' | 'right' = 'right'): number | undefined {
  if (!rows.length) return undefined;
  const rights = rows.map((r) => r.box.x + r.box.width);
  return side === 'right' ? median(rights) : Math.max(...rights);
}

/** A gap between words wider than this many word heights parts a line (word gaps are about 0.4). */
const WIDE_GAP = 1.2;

/**
 * Windows OCR joins text at one height into one line even across a wide
 * gap: a row with a number further along, or a scrap of the panel's frame
 * where a closer read's crop ends ("lx Orb of Transmutation x."). Such a line
 * is split at each wide gap, so every piece is matched and boxed alone and
 * the row lines up with the list again. Lines without words are kept whole.
 */
export function splitAtGaps(line: OcrLine): OcrLine[] {
  const words = line.words;
  if (!words || words.length < 2) return [line];
  const size = median(words.map((w) => w.height));
  const pieces: OcrWord[][] = [[words[0]!]];
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1]!;
    const word = words[i]!;
    if (word.x - (prev.x + prev.width) > size * WIDE_GAP) pieces.push([word]);
    else pieces[pieces.length - 1]!.push(word);
  }
  if (pieces.length === 1) return [line];
  return pieces.map((ws) => {
    const x = Math.min(...ws.map((w) => w.x));
    const y = Math.min(...ws.map((w) => w.y));
    const right = Math.max(...ws.map((w) => w.x + w.width));
    const bottom = Math.max(...ws.map((w) => w.y + w.height));
    return { text: ws.map((w) => w.text).join(' '), x, y, width: right - x, height: bottom - y, words: ws };
  });
}

/** Whether an OCR line starts with a count: "1x Olroth's Saga", "IX Chaos Orb". */
function hasCount(text: string): boolean {
  const m = COUNT.exec(text.replace(/\s+/g, ' ').trim());
  return !!m && countOf(m[1]!) > 0;
}

/**
 * The heading of a reward list. The title font reads badly: "Runeshape
 * Combinations" comes back as "Ruweshape Combimüou", so any of a few
 * fragments will do.
 */
const LIST_HEADING = /runeshape|shapecomb|combinations/;

function isListHeading(line: OcrLine): boolean {
  return LIST_HEADING.test(squash(line.text));
}

/**
 * The first row of a list under `heading`: below it, a few rows down at
 * most, and roughly under it (the heading is centred over the panel, the
 * rows are right-aligned in it).
 */
function underHeading(box: RewardRow['box'], heading: OcrLine): boolean {
  const size = Math.max(box.height, heading.height);
  const gap = box.y - (heading.y + heading.height);
  const centre = (b: { x: number; width: number }) => b.x + b.width / 2;
  return gap > -size / 2 && gap <= size * 6 && Math.abs(centre(box) - centre(heading)) <= Math.max(heading.width * 2, size * 8);
}

/**
 * The row a one-row list is made of, when no two rows line up: the topmost
 * match under a list heading, else the only match that gives a count or a
 * gem. Undefined when there's no such row, or more than one could be it.
 */
function loneRow(matched: readonly RewardRow[], headings: readonly OcrLine[], counted: ReadonlySet<RewardRow>): RewardRow | undefined {
  const byY = [...matched].sort((a, b) => a.box.y - b.box.y);
  const headed = byY.find((r) => headings.some((h) => underHeading(r.box, h)));
  if (headed) return headed;
  const sure = byY.filter((r) => counted.has(r) || r.gem);
  return sure.length === 1 ? sure[0] : undefined;
}

/** The most rows whose `edge` values lie within `tolerance` of each other. */
function largestAligned(rows: readonly RewardRow[], edge: (row: RewardRow) => number, tolerance: number): RewardRow[] {
  const sorted = [...rows].sort((a, b) => edge(a) - edge(b));
  let best: RewardRow[] = [];
  let start = 0;
  for (let end = 0; end < sorted.length; end++) {
    while (start < end && edge(sorted[end]!) - edge(sorted[start]!) >= tolerance) start++;
    if (end - start + 1 > best.length) best = sorted.slice(start, end + 1);
  }
  return best;
}

/** The longest stretch of rows that follow each other down the screen (see MAX_ROW_GAP). */
function longestRun(rows: readonly RewardRow[], height: number): RewardRow[] {
  const sorted = [...rows].sort((a, b) => a.box.y - b.box.y);
  const pitch = rowPitch(sorted.map((r) => r.box.y), height);
  let best: RewardRow[] = [];
  let run: RewardRow[] = [];
  for (const row of sorted) {
    const last = run[run.length - 1];
    if (last && row.box.y - last.box.y > pitch * MAX_ROW_GAP) {
      if (run.length > best.length) best = run;
      run = [];
    }
    run.push(row);
  }
  return run.length > best.length ? run : best;
}

/** The distance between rows: the smallest gap between rows (sorted `ys`) that aren't one line read twice. */
function rowPitch(ys: readonly number[], height: number): number {
  const gaps = ys.slice(1).map((y, i) => y - ys[i]!).filter((g) => g > height);
  return gaps.length ? Math.min(...gaps) : height * 3;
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
  if (rates) {
    out.perExalted ??= convert(1, 'exalted', currency, rates);
    out.perDivine = convert(1, 'divine', currency, rates);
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
