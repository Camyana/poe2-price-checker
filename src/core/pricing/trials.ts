import type { ParsedItem } from '../item/types';
import type { Range } from '../trade/types';

/**
 * Trial items (Djinn Barya for the Trial of the Sekhemas, Inscribed Ultimatum
 * for the Trial of Chaos) are bought for the ascendancy points their trial
 * awards, which their area level sets. A lower area level is an easier trial
 * for the same points, so a listing is a match from the lowest level that
 * still awards as many points up to the item's own. Their item level says
 * nothing. (Brackets from Exiled Exchange 2, Dec 2026.)
 */

/** The area level each ascendancy point count starts at, lowest first. */
const POINT_LEVELS: Record<string, number[]> = {
  'Djinn Barya': [1, 45, 60, 75],
  'Inscribed Ultimatum': [1, 60, 75],
};

export function isTrialItem(item: ParsedItem): boolean {
  return item.baseType in POINT_LEVELS;
}

/** The area levels that award as many ascendancy points as the item, up to its own. */
export function trialAreaLevels(item: ParsedItem): Range | undefined {
  const levels = POINT_LEVELS[item.baseType];
  if (!levels || item.areaLevel === undefined) return undefined;
  const own = item.areaLevel;
  const from = [...levels].reverse().find((level) => own >= level) ?? own;
  return { min: from, max: own };
}
