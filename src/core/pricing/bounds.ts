/**
 * Where a filter's bounds start: `percent` of the item's own value, so
 * slightly weaker listings still count (100 = the exact value). Kept free of
 * heavy imports: the overlay recomputes these when the "under your rolls"
 * switch changes.
 */

/**
 * A mod or pseudo filter: a min, or for negative values ("reduced") a max.
 * A whole number keeps to whole numbers at or past `percent` of it: 95% of
 * +3 skill levels is 2.85, and the only whole numbers that far up are 3 and
 * more. Rounding the other way searched +3 as 2 or more, so every whole
 * number under 20 lost a full step and +1 asked for nothing at all.
 */
export function statBounds(value: number, percent: number): { min?: number; max?: number } {
  const scaled = (value * percent) / 100;
  const whole = Number.isInteger(value);
  // Float noise (57.00000001) must not push a whole number one past.
  const nudge = 1e-9;
  // For negative values, a looser filter is a higher max.
  if (value >= 0) return { min: whole ? Math.ceil(scaled - nudge) : Math.floor(scaled * 10) / 10 };
  return { max: whole ? Math.floor(scaled + nudge) : Math.ceil(scaled * 10) / 10 };
}

/**
 * A stat filter's bounds for its item's value. A Timeless jewel's number
 * (timeless.ts) is that number exactly: under or over it is another jewel.
 */
export function filterBounds(stat: { itemValue?: number; seed?: boolean }, percent: number): { min?: number; max?: number } {
  if (stat.itemValue === undefined) return {};
  return stat.seed ? { min: stat.itemValue, max: stat.itemValue } : statBounds(stat.itemValue, percent);
}

/**
 * A property filter (armour, DPS...): whole numbers for big values, two
 * decimals for small ones (1.65 attacks per second). `whole`: always a whole
 * number (a waystone's +4% pack size starts at 3, not 3.8).
 */
export function propertyMin(value: number, percent: number, whole = false): number {
  const scaled = (value * percent) / 100;
  return whole || value >= 10 ? Math.floor(scaled) : Math.floor(scaled * 100) / 100;
}

/** The percent a draft's mins start at: its configured margin, or 100 for exact values. */
export function minPercentFor(draft: { minPercent?: number; exactMins?: boolean }): number {
  return draft.exactMins ? 100 : (draft.minPercent ?? 100);
}
