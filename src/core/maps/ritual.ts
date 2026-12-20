/**
 * Items bought from a Ritual altar's Favours window, read off the screen.
 *
 * What the window shows, checked against the player's own recordings
 * (Dec 20 2026: Greenhouse, Necropolis and three more maps):
 * - A bought item goes straight to the inventory: no label on the ground, and
 *   nothing in Client.txt (only the King's line when the rest of the tribute
 *   is offered at the end). So the window is the only place it shows.
 * - The tribute count ("4,603 TRIBUTE") sits under the title. It counts down
 *   over about a second after a change, so a value only counts once it reads
 *   the same twice in a row.
 * - The button at the bottom says the mode: "OFFER TRIBUTE TO THE KING" while
 *   clicking an item buys it, "DEFER ITEM" while clicking picks it to defer,
 *   and "Confirm Deferred items" pays for the picked ones. While picking, the
 *   count shows the total to pay instead: "( -1,287 ) TRIBUTE".
 * - Hovering an item shows its tooltip: in buy mode its price ("COST:" over
 *   "32x TRIBUTE"), in defer mode what deferring costs ("TOTAL DEFERRAL COST:
 *   56X TRIBUTE"). The reroll button's tooltip gives its price too.
 * - A "Deferring Failed: Item is too cheap to defer again" banner covers the
 *   count for about two seconds: buying that cheap item straight after is
 *   the usual way an item is bought, so a deferral's total can be out of date.
 *
 * So a purchase is a drop in the settled count that the costs seen since add
 * up to exactly: a reroll, the deferral picked (plus up to two items hovered
 * in defer mode after the total was last read), and one or two prices
 * hovered in buy mode. A drop explained without a purchase is none, and one
 * explained by two different purchases is left out: a wrong line in the
 * history is worse than a missing one. OCR often misreads or drops the price
 * line, so a drop with nothing else spent goes to the watched item hovered
 * just before it fell, if its price was never read.
 *
 * Read twice a second while the window is open (map-tracker.ts): at one read
 * every two seconds most purchases were missed in the recordings.
 *
 * Pure: src/main/map-tracker.ts feeds it the screen reads.
 */

import type { OcrLine } from '../mods/reveal';
import { normName } from './drop-matcher';

/** An item bought from the Favours window. */
export interface RitualBuy {
  name: string;
  /** Tribute paid. */
  cost: number;
  /** The read that showed the count after it (ms). */
  time: number;
}

/** A price hovered in buy mode: the name is set when the item is watched. */
interface Price {
  cost: number;
  name?: string;
  time: number;
}

/** What one screen read shows of the Favours window. */
interface Reading {
  open: boolean;
  tribute?: number;
  /** The total of the items picked to defer, shown in place of the count. */
  selection?: number;
  buyMode: boolean;
  confirm: boolean;
  reroll?: number;
  offerAll: boolean;
  price?: Price;
  /** A watched item's tooltip in buy mode, its price read or not. */
  hover?: { name: string; cost?: number };
  deferCost?: number;
}

/** Prices hovered this long before the count last settled still count: the click comes after the hover. */
const HOVER_MS = 4000;

export class RitualReader {
  private readonly watched: { name: string; norm: string; allowance: number }[];
  /** The last tribute count read twice running, and when. */
  private settled: { value: number; time: number } | undefined;
  /** The count in the read before. */
  private last: number | undefined;
  /** Buy-mode prices seen; a bought item leaves the window, so each is used once. */
  private prices: Price[] = [];
  /** Since the count last settled. */
  private sinceSettled = blankEvents();
  private wasOpen = false;
  /** The watched item hovered in buy mode in the read before, and in the read before the count first fell. */
  private prevHover: Reading['hover'];
  private hoverBeforeDrop: Reading['hover'];
  private dropping = false;

  constructor(items: readonly string[]) {
    this.watched = [...new Set(items)].map((name) => {
      const norm = normName(name);
      const allowance = norm.length >= 10 ? Math.floor(norm.length / 10) : 0;
      return { name, norm, allowance };
    });
  }

  /** The window was up in the last read: worth reading the screen more often. */
  get open(): boolean {
    return this.wasOpen;
  }

  /** One screen read: its time (ms) and OCR's lines. Returns what was bought, once the count settles. */
  add(time: number, lines: readonly OcrLine[]): RitualBuy[] {
    const r = this.read(time, lines);
    this.wasOpen = r.open;
    const prevHover = this.prevHover;
    this.prevHover = r.hover;
    if (!r.open) {
      this.last = undefined;
      return [];
    }
    const e = this.sinceSettled;
    if (r.confirm) e.confirm = true;
    if (r.selection !== undefined) {
      e.selection = r.selection;
      e.deferHovers = [];
    }
    if (r.deferCost !== undefined && !e.deferHovers.includes(r.deferCost)) e.deferHovers.push(r.deferCost);
    if (r.reroll !== undefined) e.reroll = r.reroll;
    if (r.offerAll) e.offerAll = true;
    if (r.price) {
      const price = r.price;
      this.prices = this.prices.filter((p) => !(p.cost === price.cost && p.name === price.name));
      this.prices.push(price);
    }
    const value = r.tribute;
    // The click that bought it came after the read before the count first fell.
    if (value !== undefined && this.settled && value < this.settled.value && !this.dropping) {
      this.dropping = true;
      this.hoverBeforeDrop = prevHover;
    }
    // A read the count can't be made out in (a banner over it, OCR) doesn't break the pair.
    const steady = value !== undefined && value === this.last;
    if (value !== undefined) this.last = value;
    if (!steady || value === undefined) return [];
    const before = this.settled;
    if (before && value === before.value) return [];
    this.settled = { value, time };
    const events = this.sinceSettled;
    const hover = this.hoverBeforeDrop;
    this.sinceSettled = blankEvents();
    this.dropping = false;
    this.hoverBeforeDrop = undefined;
    if (!before || value > before.value) return [];
    return this.explain(before.value - value, value, before.time, events, time, hover);
  }

  /** Which purchases, if any, account for `spent`. */
  private explain(spent: number, now: number, since: number, e: Events, time: number, hover: Reading['hover']): RitualBuy[] {
    // Offering the rest to the King at the end.
    if (now === 0 && e.offerAll) return [];
    const rerolls = e.reroll !== undefined ? [0, e.reroll] : [0];
    let defers: number[] = [0];
    if (e.confirm || e.selection !== undefined) {
      // A deferral confirmed (its button can go unread): the total read last, plus
      // what was hovered after it, which may have been picked too.
      if (e.selection === undefined) return [];
      const extra = e.deferHovers;
      defers = e.confirm ? [e.selection] : [0, e.selection];
      for (let i = 0; i < extra.length; i++) {
        defers.push(e.selection + extra[i]!);
        for (let j = i + 1; j < extra.length; j++) defers.push(e.selection + extra[i]! + extra[j]!);
      }
    }
    const candidates = this.prices.filter((p) => p.time >= since - HOVER_MS);
    const answers = new Map<string, Price[]>();
    for (const r of rerolls) {
      for (const d of defers) {
        const rest = spent - r - d;
        if (rest === 0) return []; // no purchase needed to explain it
        if (rest < 0) continue;
        for (let i = 0; i < candidates.length; i++) {
          const a = candidates[i]!;
          if (a.cost === rest) answers.set(key([a]), [a]);
          for (let j = i + 1; j < candidates.length; j++) {
            const b = candidates[j]!;
            if (a.cost + b.cost === rest) answers.set(key([a, b]), [a, b]);
          }
        }
      }
    }
    // Nothing else spent and no price adds up: the item hovered just before, when
    // its price went unread (OCR often drops the price line: Wayward Isle, Dec 20
    // 2026, an Omen of Whittling for 1,479). A price read that doesn't match rules it out.
    if (!answers.size && !e.confirm && e.selection === undefined && e.reroll === undefined) {
      return hover && hover.cost === undefined ? [{ name: hover.name, cost: spent, time }] : [];
    }
    if (answers.size !== 1) return [];
    const [bought] = [...answers.values()];
    this.prices = this.prices.filter((p) => !bought!.includes(p));
    return bought!.filter((p) => p.name).map((p) => ({ name: p.name!, cost: p.cost, time }));
  }

  /** Pass 1: what this read shows of the window. */
  private read(time: number, lines: readonly OcrLine[]): Reading {
    const r: Reading = { open: false, buyMode: false, confirm: false, offerAll: false };
    for (const line of lines) {
      const text = line.text.trim();
      const norm = normName(text);
      const count = COUNT.exec(text);
      if (count) r.tribute = parseCount(count[1]!);
      const picked = SELECTION.exec(text);
      if (picked) r.selection = parseCount(picked[1]!);
      if (norm.includes('OFFER TRIBUTE') && !/offer all/i.test(text)) r.buyMode = true;
      if (/^(DEFER (ITEM|\d)|\w{0,3}ER ITEM)$/.test(norm)) r.open = true;
      if (norm.includes('CONFIRM DEFERRED')) r.confirm = true;
      if (/offer all of your remaining tribute/i.test(text)) r.offerAll = true;
      const deferral = DEFERRAL.exec(text);
      if (deferral) r.deferCost = parseCount(deferral[1]!);
    }
    const reroll = lines.some((l) => /reroll to receive new favours/i.test(l.text));
    if (reroll) {
      for (const l of lines) {
        const m = /^cost:\s*([\d,.]+)\s*tribute/i.exec(l.text.trim());
        if (m) r.reroll = parseCount(m[1]!);
      }
    }
    r.open ||= r.tribute !== undefined || r.selection !== undefined || r.buyMode || r.confirm;
    if (!r.open || !r.buyMode) return r;
    r.price = this.price(lines, time);
    if (r.price?.name) r.hover = { name: r.price.name, cost: r.price.cost };
    else if (!r.price) {
      // A tooltip whose price went unread: its heading over "Stack Size" or a bare "COST:".
      const anchor = lines.find((l) => /^stac/i.test(normName(l.text)) || /^cost\W*$/i.test(l.text.trim()));
      const name = anchor && this.heading(lines, anchor).name;
      if (name) r.hover = { name };
    }
    return r;
  }

  /** The hovered item's price ("COST:" over "32x TRIBUTE"), with its name when it's watched. */
  private price(lines: readonly OcrLine[], time: number): Price | undefined {
    for (const [i, line] of lines.entries()) {
      const text = line.text.trim();
      if (/deferral/i.test(text) || !/^cost\b/i.test(normName(text))) continue;
      // "COST: 196x TRIBUTE" on one line, or "COST:" with "196x TRIBUTE" under it.
      let m = /^cost\W*([\d,.]+)\s*x\b/i.exec(text);
      if (!m) {
        const below = lines.find((l, j) => j !== i && l.y > line.y && l.y - line.y < line.height * 3 && overlaps(l, line));
        m = below ? /^\W*([\d,.]+)\s*x\b/i.exec(below.text.trim()) : null;
      }
      if (!m) continue;
      const cost = parseCount(m[1]!);
      if (cost === undefined) continue;
      return { cost, time, ...this.heading(lines, line) };
    }
    return undefined;
  }

  /** The watched name heading the tooltip a COST line is in: the nearest above it, in its column. */
  private heading(lines: readonly OcrLine[], cost: OcrLine): { name?: string } {
    let best: { name: string; gap: number } | undefined;
    for (const line of lines) {
      const gap = cost.y - line.y;
      if (gap <= 0 || gap > cost.height * 40 || Math.abs(center(line) - center(cost)) > cost.height * 12) continue;
      const norm = normName(line.text);
      const item = this.watched.find((w) => norm === w.norm || (w.allowance > 0 && near(norm, w.norm, w.allowance)));
      if (item && (!best || gap < best.gap)) best = { name: item.name, gap };
    }
    return best ? { name: best.name } : {};
  }
}

interface Events {
  confirm: boolean;
  selection?: number;
  /** Deferral costs hovered since the picked total was last read. */
  deferHovers: number[];
  reroll?: number;
  offerAll: boolean;
}

function blankEvents(): Events {
  return { confirm: false, deferHovers: [], offerAll: false };
}

/**
 * The count: "4,603 TRIBUTE", "( '2,140 TRIBUTE". Item prices carry an "x" before TRIBUTE and are left
 * out, and so is a count read in part ("Ä,015", "pu,603": the icon before it taken for letters).
 */
const COUNT = /^[^\p{L}\d,.-]{0,4}([1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{0,3}|0)\s+TRIBUTE$/u;
/** The total picked to defer: "( -1,287 ) TRIBUTE", "16( -854 ) TRIBUTE". */
const SELECTION = /-\s*(\d{1,3}(?:,\d{3})+|\d{1,4})\s*\)\s*TRIBUTE$/;
/** "TOTAL DEFERRAL COST: 56X TRIBUTE" (OCR runs the colon in: "COSE43X"). */
const DEFERRAL = /TOTAL\s*DEFERRAL\W*COS\w?\W*?(\d{1,3}(?:,\d{3})+|\d{1,4})\s*X/i;

function parseCount(text: string): number | undefined {
  const n = Number(text.replace(/[,.]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

function key(prices: readonly Price[]): string {
  return prices.map((p) => `${p.name ?? '?'}@${p.cost}`).sort().join('+');
}

function center(l: OcrLine): number {
  return l.x + l.width / 2;
}

function overlaps(a: OcrLine, b: OcrLine): boolean {
  return a.x < b.x + b.width + b.height * 2 && b.x < a.x + a.width + b.height * 2;
}

/** Within `allowance` letters of each other. */
function near(a: string, b: string, allowance: number): boolean {
  if (Math.abs(a.length - b.length) > allowance) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(cur[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]! <= allowance;
}
