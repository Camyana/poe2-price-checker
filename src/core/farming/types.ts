import type { AtlasTreeId } from './atlas';

/**
 * Money making guides: farming strategies sorted into tiers by cost,
 * difficulty and output. Pure data types, no Electron.
 */

/** 1 = Starter, 2 = Budget mapper, 3 = Invested, 4 = Endgame chase. */
export type TierId = 1 | 2 | 3 | 4;

export interface TierInfo {
  id: TierId;
  name: string;
  /** One line under the tier's name. */
  blurb: string;
  /** What "cost", "difficulty" and "output" mean at this tier, in a sentence each. */
  cost: string;
  difficulty: string;
  output: string;
}

/** 1 (lowest) to 5 (highest). */
export type Score = 1 | 2 | 3 | 4 | 5;

export interface Ratings {
  /** What you spend per map or session (5 = divines per map). */
  cost: Score;
  /** Build strength and game knowledge needed (5 = pinnacle-ready). */
  difficulty: Score;
  /** What it earns per hour when it goes right (5 = the best farms). */
  output: Score;
}

/**
 * An item the guide refers to, by its exact in-game name. The window looks
 * up its art, Currency Exchange price and trade id by that name.
 */
export interface GuideItem {
  name: string;
  /** Short note shown under the name, e.g. "from Abyssal Depths". */
  note?: string;
}

/** A trade site item search (instant buyout listings, cheapest first). */
export interface SearchSpec {
  /** Unique name, e.g. "Headhunter". */
  name?: string;
  /** Base type, e.g. "Breach Tablet". */
  type?: string;
  /** Trade category id, e.g. "map.tablet". */
  category?: string;
  /** Explicit stat filters, all required. */
  stats?: { id: string; min?: number; max?: number }[];
  /** Only unique items. */
  unique?: boolean;
}

/** A Currency Exchange search: offers that sell `want` for `have`. */
export interface ExchangeSpec {
  /** Item names to buy. */
  want: string[];
  /** Currency names to pay with. Default: Exalted Orb and Divine Orb. */
  have?: string[];
}

export interface TradeLinkSpec {
  label: string;
  /** Why you'd open it. */
  note?: string;
  /** Item shown beside the button. */
  icon?: string;
  search?: SearchSpec;
  exchange?: ExchangeSpec;
}

/** `count` of `from` make one `to`, e.g. 300 Simulacrum Splinters make a Simulacrum. */
export interface Combine {
  from: string;
  count: number;
  to: string;
  /** How, in a sentence. */
  how: string;
}

/** One budget level of a setup, e.g. "Low budget". */
export interface Setup {
  label: string;
  lines: string[];
}

/** Atlas or league tree nodes, in the order to take them. */
export interface AtlasPlan {
  /** Heading, e.g. "Ritual tree". */
  tree: string;
  /** Which Atlas tree the nodes are on (see atlas-tree.json). */
  subtree: AtlasTreeId;
  /** Where the picks come from. */
  note?: string;
  /** In the order to take them. "Name: Choice" picks a bonus on a choice keystone. */
  nodes: { name: string; why?: string }[];
}

export interface GuideStep {
  text: string;
  /** Smaller text under the step. */
  detail?: string;
  /** A button on the step that does something in the app. */
  action?: 'open-filter-designer';
}

export interface GuideSource {
  label: string;
  url: string;
}

export interface FarmGuide {
  id: string;
  title: string;
  tier: TierId;
  /** Mechanic or kind of farm, e.g. "Breach". */
  mechanic: string;
  /** Item whose art stands for the guide. */
  icon: string;
  ratings: Ratings;
  summary: string;
  /** Requirements. */
  needs: string[];
  /** What it costs, in a sentence. */
  cost: string;
  /** What it earns, in a sentence. */
  output: string;
  steps: GuideStep[];
  /** Budget levels of the same farm. */
  setups?: Setup[];
  atlas?: AtlasPlan[];
  /** What the farm drops that's worth selling. */
  sell: GuideItem[];
  /** What you buy to run it. */
  buy?: GuideItem[];
  /** Trade searches beyond the item tiles (tablets, uniques). */
  links: TradeLinkSpec[];
  combines?: Combine[];
  tips: string[];
  pitfalls: string[];
  /** What changed in PoE2 1.0, or how sure the guide is. */
  changes?: string[];
  sources: GuideSource[];
}
