import data from './gamble-data.json';
import { exaltedPer, isPriceUnit, type ExchangeRates, type TierPrice } from './currency-tiers';
import { blocks, type BlockLine, type FilterBlock, type FilterDocument } from './document';
import { applyStyle, readStyle, type FilterStyle } from './style';
import { baseTypes } from './tiers';
import { FEW_LISTINGS, type UniquePrice } from './unlisted-uniques';

/**
 * Gambles: plain bases worth an Orb of Chance. The orb turns a normal item
 * into a unique of the same base or destroys it, so what a Heavy Belt is
 * worth picking up for is Headhunter. This file says what each base can
 * become, what that is worth today, how often it has been seen to work, and
 * keeps the filter rule that shows the bases worth it:
 *
 *   Show # $type->chancing $tier->gamble !itemproperty_achancing Gamble bases
 *   	Mirrored False
 *   	Corrupted False
 *   	Rarity Normal
 *   	BaseType == "Heavy Belt" "Tribal Mask"
 *   	...look...
 *   	# @gamble from 1 divine
 *   	# @gamble never "Leather Vest"
 *
 * The player's threshold and picks sit in the rule as comments, so they
 * travel with the filter and the automatic price updates can go by them.
 * NeverSink's own chancing rules are left alone.
 */

// ---------------------------------------------------------------------------
// What an orb can make

interface BaseData {
  can: string[];
  /** Uniques only one boss or mechanic drops, which an orb never makes, and what that is. */
  not?: Record<string, string>;
}
const BASES = data.bases as Record<string, BaseData>;
export const GAMBLE_DATA_DATE: string = data.generated;

/** Orbs players used on one base, and how many made the unique. */
export interface ChanceCount {
  hits: number;
  orbs: number;
  /** When, for the tooltip. */
  when: string;
}

/**
 * GGG publishes no odds, so the only real ones are players' counts. These
 * are the videos and posts with a full count that timesaver.gg collected
 * (its Orb of Chance guide, read Dec 30 2026). Headhunter leaves out a count
 * from patch 0.3 (6 in 1,152 orbs): 0.5 and later came out far lower.
 */
export const CHANCE_COUNTS: Readonly<Record<string, ChanceCount>> = {
  Mageblood: { hits: 0, orbs: 3207, when: 'six counts, patches 0.5 to 1.0' },
  Headhunter: { hits: 1, orbs: 3492, when: 'three counts, patches 0.5 and 0.5.5' },
  'The Vertex': { hits: 2, orbs: 250, when: 'one count, March 2026' },
  "Cat O' Nine Tails": { hits: 42, orbs: 908, when: 'three counts, patch 1.0' },
};

/** The "1 in N" a count comes to. Without a hit it is the best it could still be: with 95% certainty no better than 1 in orbs / 3. */
export function countedOdds(count: ChanceCount): { oneIn: number; atBest: boolean } {
  return count.hits ? { oneIn: count.orbs / count.hits, atBest: false } : { oneIn: count.orbs / 3, atBest: true };
}

/** A unique an orb can make from a base. */
export interface GamblePrize {
  name: string;
  /** In divine orbs; undefined when nobody lists one. */
  value?: number;
  listings: number;
  icon?: string;
  /** Too few are listed to trust the price. */
  thin: boolean;
  count?: ChanceCount;
}

export interface Gamble {
  base: string;
  /** What the orb is used for: the priciest unique with a price to trust, else the priciest. */
  target: GamblePrize & { value: number };
  /** The other uniques the orb can make, priciest first. */
  others: GamblePrize[];
  /** Uniques of this base it can't make, and what drops them. */
  never: { name: string; from: string }[];
}

/** Every base with a priced unique an orb can make, most valuable first. */
export function gambles(prices: UniquePrice[]): Gamble[] {
  const priced = new Map(prices.map((p) => [`${p.name}|${p.base}`, p]));
  const out: Gamble[] = [];
  for (const [base, { can, not }] of Object.entries(BASES)) {
    const prizes = can.map((name): GamblePrize => {
      const p = priced.get(`${name}|${base}`);
      const count = CHANCE_COUNTS[name];
      return {
        name,
        listings: p?.listings ?? 0,
        thin: !!p && p.listings < FEW_LISTINGS,
        ...(p ? { value: p.value } : {}),
        ...(p?.icon ? { icon: p.icon } : {}),
        ...(count ? { count } : {}),
      };
    });
    prizes.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name));
    const target = prizes.find((p) => p.value !== undefined && !p.thin) ?? prizes.find((p) => p.value !== undefined);
    if (!target) continue;
    out.push({
      base,
      target: { ...target, value: target.value! },
      others: prizes.filter((p) => p !== target),
      never: Object.entries(not ?? {}).map(([name, from]) => ({ name, from })),
    });
  }
  return out.sort((a, b) => b.target.value - a.target.value || a.base.localeCompare(b.base));
}

/** The odds a gamble needs to pay for its orbs: better than 1 in this many. Bases are picked up, so they cost nothing. */
export const breakEven = (value: number, orbInDivine: number): number => value / orbInDivine;

// ---------------------------------------------------------------------------
// The filter rule

export const GAMBLE_TYPE = 'chancing';
const GAMBLE_TIER = 'gamble';
export const DEFAULT_GAMBLE_MIN: Readonly<TierPrice> = { amount: 1, unit: 'divine' };

/** What the player set for the rule. */
export interface GambleSettings {
  /** Lowest value of the target unique for a base to show. */
  min: TierPrice;
  /** Bases shown whatever their unique is worth. */
  always: string[];
  /** Bases never shown by this rule. */
  never: string[];
}

export const isGambleRule = (block: FilterBlock): boolean => block.type === GAMBLE_TYPE && block.tier === GAMBLE_TIER;
export const gambleRule = (doc: FilterDocument): FilterBlock | undefined => blocks(doc).find(isGambleRule);

const NOTE = /^#\s*@gamble\s+(from|always|never)\s+(.+?)\s*$/;
const noteOf = (line: BlockLine) => (line.keyword ? null : NOTE.exec(line.raw?.trim() ?? ''));

export function gambleSettings(rule: FilterBlock): GambleSettings {
  const out: GambleSettings = { min: { ...DEFAULT_GAMBLE_MIN }, always: [], never: [] };
  for (const line of rule.lines) {
    const note = noteOf(line);
    if (!note) continue;
    if (note[1] === 'from') {
      const [amount, unit] = note[2]!.split(/\s+/);
      if (Number(amount) >= 0 && isPriceUnit(unit)) out.min = { amount: Number(amount), unit };
    } else out[note[1] as 'always' | 'never'].push(note[2]!.replace(/^"(.*)"$/, '$1'));
  }
  return out;
}

const line = (keyword: string, values: string[], operator?: string): BlockLine => ({
  keyword, operator, values, quoted: values.map(() => keyword === 'BaseType'), indent: '\t',
});
const note = (text: string): BlockLine => ({ keyword: '', values: [], quoted: [], indent: '', raw: `\t# @gamble ${text}` });

/** The look NeverSink gives his chancing bases, for a filter without them. */
export const GAMBLE_STYLE: FilterStyle = {
  fontSize: 45,
  textColor: { r: 125, g: 255, b: 89, a: 255 },
  borderColor: { r: 125, g: 255, b: 89, a: 255 },
  backgroundColor: { r: 0, g: 50, b: 0, a: 255 },
  alertSound: { id: '2', volume: 300 },
  effect: { color: 'Red', temp: false },
  minimapIcon: { size: 0, color: 'Red', shape: 'Diamond' },
};

const renumber = (doc: FilterDocument) => blocks(doc).forEach((b, i) => (b.id = i));

/** The filter's own chancing rules: the player's rule goes above the first and looks like the best that shows. */
const ownRules = (doc: FilterDocument) => blocks(doc).filter((b) => b.type === GAMBLE_TYPE && !isGambleRule(b));

/** The bases the filter's own chancing rules show already. */
export function ownGambleBases(doc: FilterDocument): Set<string> {
  return new Set(ownRules(doc).filter((b) => b.enabled && b.visibility !== 'Hide').flatMap(baseTypes));
}

function addRule(doc: FilterDocument): FilterBlock {
  const own = ownRules(doc);
  const model = own.find((b) => b.enabled && b.visibility === 'Show' && baseTypes(b).length);
  // Its style tag too ("!itemproperty_achancing"), so whole-tier looks and sounds take the rule along.
  const tag = /!\w+/.exec(model?.headerComment ?? '')?.[0];
  const rule: FilterBlock = {
    kind: 'block',
    id: -1,
    visibility: 'Show',
    enabled: false,
    headerComment: ` $type->${GAMBLE_TYPE} $tier->${GAMBLE_TIER}${tag ? ` ${tag}` : ''} Gamble bases (picked in the loot filter designer)`,
    type: GAMBLE_TYPE,
    tier: GAMBLE_TIER,
    lines: [line('Mirrored', ['False']), line('Corrupted', ['False']), line('Rarity', ['Normal'])],
    line: 0,
  };
  applyStyle(rule, model ? readStyle(model) : GAMBLE_STYLE);
  // Without chancing rules: above the first rule that isn't the player's own.
  const next = own[0] ?? blocks(doc).find((b) => b.type !== 'chase' && b.type !== 'overrides' && !b.tier?.startsWith('custom'));
  const at = next ? doc.nodes.indexOf(next) : doc.nodes.length;
  doc.nodes.splice(at, 0, rule, { kind: 'raw', lines: [''] });
  renumber(doc);
  return rule;
}

/** Takes the rule out, with the blank line written after it. */
export function removeGambleRule(doc: FilterDocument): void {
  const rule = gambleRule(doc);
  if (!rule) return;
  const at = doc.nodes.indexOf(rule);
  const next = doc.nodes[at + 1];
  if (next?.kind === 'raw' && next.lines[0] === '') {
    next.lines.shift();
    if (!next.lines.length) doc.nodes.splice(at + 1, 1);
  }
  doc.nodes.splice(at, 1);
  renumber(doc);
}

/** The threshold in divine orbs; undefined when today's prices lack its rate. */
export function gambleMinimum(min: TierPrice, rates: ExchangeRates): number | undefined {
  if (min.unit === 'divine') return min.amount;
  const unit = exaltedPer(min.unit, rates);
  const divine = exaltedPer('divine', rates);
  return unit === undefined || !divine ? undefined : (min.amount * unit) / divine;
}

/** Whether the threshold alone shows a base. A price from a handful of listings doesn't count: one seller can ask anything. */
export const worthGambling = (g: Gamble, minimum: number): boolean => !g.target.thin && g.target.value >= minimum;

/** The bases the rule should name today. A base with no price now stays as it is. */
export function gambleBases(list: Gamble[], settings: GambleSettings, minimum: number, now: string[] = []): string[] {
  const priced = new Set(list.map((g) => g.base));
  const out = new Set([
    ...list.filter((g) => worthGambling(g, minimum)).map((g) => g.base),
    ...settings.always,
    ...now.filter((base) => !priced.has(base) && BASES[base]),
  ]);
  for (const base of settings.never) out.delete(base);
  return [...out].sort((a, b) => a.localeCompare(b));
}

/** Writes the settings and the bases they give into the rule, adding it when the filter has none. */
export function setGambles(doc: FilterDocument, list: Gamble[], settings: GambleSettings, rates: ExchangeRates): FilterBlock | undefined {
  const minimum = gambleMinimum(settings.min, rates);
  if (minimum === undefined) return undefined;
  const rule = gambleRule(doc) ?? addRule(doc);
  const bases = gambleBases(list, settings, minimum, baseTypes(rule));
  const rest = rule.lines.filter((l) => l.keyword !== 'BaseType' && !noteOf(l));
  if (bases.length) {
    const at = rest.findIndex((l) => l.keyword === 'Rarity') + 1;
    rest.splice(at, 0, line('BaseType', bases, '=='));
  }
  rule.lines = [
    ...rest,
    note(`from ${settings.min.amount} ${settings.min.unit}`),
    ...settings.always.map((b) => note(`always "${b}"`)),
    ...settings.never.map((b) => note(`never "${b}"`)),
  ];
  // A rule that names no base would show every normal item.
  rule.enabled = bases.length > 0;
  return rule;
}

/** Shows or hides one base by hand: a pick only where the threshold says otherwise. */
export function pickGamble(settings: GambleSettings, g: Gamble, minimum: number, show: boolean): GambleSettings {
  const without = (names: string[]) => names.filter((n) => n !== g.base);
  const next = { ...settings, always: without(settings.always), never: without(settings.never) };
  if (show !== worthGambling(g, minimum)) next[show ? 'always' : 'never'].push(g.base);
  return next;
}

export interface GambleChange {
  added: string[];
  removed: string[];
}

/** How today's prices would change the rule's bases; undefined without a rule, prices or a rate. */
export function gambleChange(doc: FilterDocument, list: Gamble[], rates: ExchangeRates): GambleChange | undefined {
  const rule = gambleRule(doc);
  if (!rule || !list.length) return undefined;
  const settings = gambleSettings(rule);
  const minimum = gambleMinimum(settings.min, rates);
  if (minimum === undefined) return undefined;
  const now = baseTypes(rule);
  const next = gambleBases(list, settings, minimum, now);
  return { added: next.filter((b) => !now.includes(b)), removed: now.filter((b) => !next.includes(b)) };
}

/** Brings the rule's bases up to date with the prices. Returns how many came or went; 0 leaves the filter as it is. */
export function updateGambles(doc: FilterDocument, prices: UniquePrice[], rates: ExchangeRates): number {
  const rule = gambleRule(doc);
  if (!rule) return 0;
  const list = gambles(prices);
  const change = gambleChange(doc, list, rates);
  if (!change || !(change.added.length + change.removed.length)) return 0;
  setGambles(doc, list, gambleSettings(rule), rates);
  return change.added.length + change.removed.length;
}
