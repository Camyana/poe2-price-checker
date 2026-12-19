/**
 * Where a filter's bounds start: `percent` of the item's own value, so
 * slightly weaker listings still count (100 = the exact value). Kept free of
 * heavy imports: the overlay recomputes these when the "under your rolls"
 * switch changes.
 */

/** A mod or pseudo filter: a min, or for negative values ("reduced") a max. */
export function statBounds(value: number, percent: number): { min?: number; max?: number } {
  const scaled = (value * percent) / 100;
  const whole = Number.isInteger(value);
  // For negative values, a looser filter is a lower max.
  if (value >= 0) return { min: whole ? Math.floor(scaled) : Math.floor(scaled * 10) / 10 };
  return { max: whole ? Math.ceil(scaled) : Math.ceil(scaled * 10) / 10 };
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
