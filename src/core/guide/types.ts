/**
 * Campaign guide data. A guide is a list of acts; each act is an ordered
 * list of steps, one per zone visit, with what to do there.
 */
/**
 * One thing to do. Plain text, or text with more detail that the overlay
 * shows when you rest the mouse on it.
 */
export type GuideObjective = string | { text: string; info?: string };

export interface GuideStep {
  /** Zone name exactly as the game shows it, e.g. "The Grelwood". */
  zone: string;
  /**
   * The zone's area level as Client.txt reports it ("Generating level N
   * area"). When set, a zone only matches this step at about this level, so
   * same-named places elsewhere in the game don't. When missing, the act's
   * level range is used instead.
   */
  level?: number;
  /** What to do in this zone, in order. */
  objectives: GuideObjective[];
  /**
   * Optional things to do in this zone (side bosses, chests, shrines). Shown
   * in the overlay's Optional section, apart from the objectives.
   */
  side?: GuideObjective[];
  /** Permanent rewards worth not missing (resistances, spirit, passives...). */
  rewards?: string[];
  /** A town or hub. Going back to town never skips the guide ahead. */
  town?: boolean;
  /** A side zone: can be skipped without blocking the story. Listed under Optional. */
  optional?: boolean;
  /** One short extra tip shown under the objectives. */
  tip?: string;
}

export interface GuideAct {
  id: string;
  name: string;
  /** Rough character level range, e.g. "1-15". */
  levels: string;
  /** Zones can be done in any order (e.g. the Act 4 islands). */
  freeOrder?: boolean;
  /** Shown under the act title. */
  note?: string;
  steps: GuideStep[];
}

export interface CampaignGuide {
  /** Free text, shown in the footer. */
  title: string;
  /** Game version the content was written for, e.g. "0.5". */
  gameVersion: string;
  acts: GuideAct[];
}
