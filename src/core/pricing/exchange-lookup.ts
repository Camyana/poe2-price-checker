/**
 * The currency exchange lookup window's logic: finding an item by what the
 * player types ("div", "perf jew", "omen of light"), and showing its
 * Currency Exchange price in exalted, chaos or divine orbs. Pure, so the
 * renderer (src/renderer/currency-exchange/) bundles it and tests cover it.
 *
 * Prices are poe.ninja's (src/core/pricing/currency-market.ts catalog()),
 * in its primary currency, divine orbs.
 */
import { convert, type MarketRates } from './currency-market';

/** One Currency Exchange item, as the lookup window shows it. */
export interface LookupItem {
  /** poe.ninja / trade static id, e.g. "chaos". */
  id: string;
  name: string;
  /** poe.ninja overview type, e.g. "Ritual" (CATEGORIES). */
  type: string;
  /** Art URL. */
  icon?: string;
  /** Price of one, in divine orbs. */
  value: number;
  /** Value traded recently, in divine orbs. */
  volume?: number;
  /** Price change over the last 7 days, in percent. */
  change?: number;
  /** The last 7 days as percent change from the first day, oldest first (null: no trades). */
  trend?: (number | null)[];
  /** The currency it trades against most, and how many of the item one of it buys. */
  pair?: { currency: string; rate: number };
}

/** Units a price can be shown in. Auto: divine from one divine up, else exalted. */
export type Unit = 'auto' | 'exalted' | 'chaos' | 'divine';
export const UNITS: Unit[] = ['auto', 'exalted', 'chaos', 'divine'];
export const UNIT_SHORT: Record<Exclude<Unit, 'auto'>, string> = { exalted: 'ex', chaos: 'chaos', divine: 'div' };
export const UNIT_NAMES: Record<Exclude<Unit, 'auto'>, string> = { exalted: 'Exalted Orb', chaos: 'Chaos Orb', divine: 'Divine Orb' };

/** The poe.ninja Currency Exchange categories (overview types), in the order the window lists them. */
export const CATEGORIES: { type: string; label: string }[] = [
  { type: 'Currency', label: 'Currency' },
  { type: 'Fragments', label: 'Fragments' },
  { type: 'Ritual', label: 'Omens' },
  { type: 'Essences', label: 'Essences' },
  { type: 'Runes', label: 'Runes' },
  { type: 'SoulCores', label: 'Soul cores' },
  { type: 'Idols', label: 'Idols' },
  { type: 'Abyss', label: 'Abyss' },
  { type: 'Breach', label: 'Breach' },
  { type: 'Delirium', label: 'Delirium' },
  { type: 'Expedition', label: 'Expedition' },
  { type: 'Verisium', label: 'Verisium' },
  { type: 'Forgemarks', label: 'Forgemarks' },
  { type: 'UncutGems', label: 'Uncut gems' },
  { type: 'LineageSupportGems', label: 'Lineage gems' },
];

export function categoryLabel(type: string): string {
  return CATEGORIES.find((c) => c.type === type)?.label ?? type.replace(/([a-z])([A-Z])/g, '$1 $2');
}

/**
 * Short names players type for currency (trade chat and the exchange's own
 * shorthand). Most others ("alch", "annul", "regal", "bauble") already match
 * as the start of a word in the name.
 */
const ALIASES: Record<string, string> = {
  ex: 'exalted orb',
  exa: 'exalted orb',
  exalt: 'exalted orb',
  exalts: 'exalted orb',
  div: 'divine orb',
  divs: 'divine orb',
  c: 'chaos orb',
  gcp: "gemcutter's prism",
  mirror: 'mirror of kalandra',
};

/** A match on letters in order only: shown when nothing matches better. */
const LOOSE = 100;

/** Lower case, no apostrophes, single spaces: "Jeweller's" and "jewellers" match. */
function normal(text: string): string {
  return text
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * How well `name` fits what was typed: 0 for no match, higher is better.
 * An exact name or shorthand beats the start of the name, which beats the
 * start of a word, every word typed starting a word, a plain substring, the
 * initials ("pjo") and last letters in order ("prfjwl").
 */
export function matchScore(name: string, query: string): number {
  const q = normal(query);
  if (!q) return 1;
  const n = normal(name);
  if (ALIASES[q] === n) return 1000;
  if (n === q) return 900;
  if (n.startsWith(q)) return 800;
  const words = n.split(' ');
  if (words.some((w) => w.startsWith(q))) return 700;
  const typed = q.split(' ');
  if (typed.length > 1 && typed.every((t) => words.some((w) => w.startsWith(t)))) return 600;
  if (n.includes(q)) return 500;
  const compact = q.replace(/ /g, '');
  if (compact.length >= 2 && words.map((w) => w[0]).join('') === compact) return 400;
  if (compact.length >= 3 && inOrder(n.replace(/ /g, ''), compact)) return LOOSE;
  return 0;
}

function inOrder(text: string, letters: string): boolean {
  let at = 0;
  for (const ch of letters) {
    at = text.indexOf(ch, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/**
 * Items matching `query`, best first; ties go to the most traded. Loose
 * matches (letters in order) only show when nothing matches better. An
 * empty query keeps every item, most traded first.
 */
export function findItems<T extends Pick<LookupItem, 'name' | 'volume'>>(items: T[], query: string): T[] {
  let scored = items.map((item) => ({ item, score: matchScore(item.name, query) })).filter((s) => s.score > 0);
  if (scored.some((s) => s.score > LOOSE)) scored = scored.filter((s) => s.score > LOOSE);
  scored.sort((a, b) => b.score - a.score || (b.item.volume ?? 0) - (a.item.volume ?? 0) || a.item.name.localeCompare(b.item.name));
  return scored.map((s) => s.item);
}

export type SortKey = 'match' | 'name' | 'value' | 'change' | 'volume';

/** Sorted copy. 'match' keeps the order given (findItems' ranking). */
export function sortItems<T extends LookupItem>(items: T[], key: SortKey, descending: boolean): T[] {
  if (key === 'match') return [...items];
  const value = (i: T): number | string => (key === 'name' ? i.name : key === 'change' ? (i.change ?? -Infinity) : (i[key] ?? 0));
  const sorted = [...items].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (typeof x === 'string' && typeof y === 'string') return x.localeCompare(y);
    return (x as number) - (y as number);
  });
  return descending ? sorted.reverse() : sorted;
}

/** The unit a price shows in: the one picked, or for auto, divine from one divine up and exalted below. */
export function unitFor(valueInDivine: number, unit: Unit): Exclude<Unit, 'auto'> {
  if (unit !== 'auto') return unit;
  return valueInDivine >= 1 ? 'divine' : 'exalted';
}

export interface Price {
  amount: number;
  currency: Exclude<Unit, 'auto'>;
}

/** A price in divine shown in a unit, through the market's rates. Undefined when a rate is missing. */
export function priceIn(valueInDivine: number, unit: Unit, market: MarketRates): Price | undefined {
  const currency = unitFor(valueInDivine, unit);
  const amount = convert(valueInDivine, market.primary, currency, market);
  return amount === undefined ? undefined : { amount, currency };
}

/** How many of an item one unit buys: "1 ex buys 4.3 Orbs of Augmentation". Undefined when a rate is missing. */
export function perUnit(valueInDivine: number, unit: Exclude<Unit, 'auto'>, market: MarketRates): number | undefined {
  const unitInDivine = convert(1, unit, market.primary, market);
  return unitInDivine === undefined || !(valueInDivine > 0) ? undefined : unitInDivine / valueInDivine;
}

/** `amount` of one item in another, by their prices in divine. */
export function convertItems(amount: number, from: Pick<LookupItem, 'value'>, to: Pick<LookupItem, 'value'>): number | undefined {
  return to.value > 0 && Number.isFinite(amount) ? (amount * from.value) / to.value : undefined;
}

/**
 * A price for people: whole numbers from 100 up, one decimal from 10, two
 * from 1, and two significant digits below that (0.54, 0.014, 0.0042).
 */
export function formatAmount(n: number): string {
  const abs = Math.abs(n);
  if (abs === 0) return '0';
  if (abs >= 100) return Math.round(n).toLocaleString('en-US');
  if (abs >= 10) return trim(n.toFixed(1));
  if (abs >= 1) return trim(n.toFixed(2));
  return trim(Number(n.toPrecision(2)).toFixed(10));
}

function trim(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** "5.2k", "1.3M": traded volume, kept short. */
export function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${trim((n / 1e6).toFixed(1))}M`;
  if (abs >= 1e4) return `${Math.round(n / 1e3)}k`;
  if (abs >= 1e3) return `${trim((n / 1e3).toFixed(1))}k`;
  return formatAmount(n);
}

/** "Chaos Orb: 14.4 ex": a price to paste into chat or a note. */
export function priceLine(item: Pick<LookupItem, 'name' | 'value'>, unit: Unit, market: MarketRates): string | undefined {
  const price = priceIn(item.value, unit, market);
  return price && `${item.name}: ${formatAmount(price.amount)} ${UNIT_SHORT[price.currency]}`;
}
