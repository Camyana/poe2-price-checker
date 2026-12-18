/**
 * Experience per level, and the campaign's experience penalty.
 *
 * The table is the game's ExperienceLevels data: the total experience a
 * character has on reaching each level. PoE2 uses the same table as PoE1
 * as far as we know (Dec 18 2026: a published API answer for a level 99
 * character on realm poe2 shows 3,958,623,115 experience, inside level
 * 99's range here). Copies of this table online often have a typo at level
 * 34 (8,384,398); the client's own data says 8,348,398.
 */
const TOTAL_XP = [
  0, 525, 1760, 3781, 7184, 12186, 19324, 29377, 43181, 61693,
  85990, 117506, 157384, 207736, 269997, 346462, 439268, 551295, 685171, 843709,
  1030734, 1249629, 1504995, 1800847, 2142652, 2535122, 2984677, 3496798, 4080655, 4742836,
  5490247, 6334393, 7283446, 8348398, 9541110, 10874351, 12361842, 14018289, 15859432, 17905634,
  20171471, 22679999, 25456123, 28517857, 31897771, 35621447, 39721017, 44225461, 49176560, 54607467,
  60565335, 67094245, 74247659, 82075627, 90631041, 99984974, 110197515, 121340161, 133497202, 146749362,
  161191120, 176922628, 194049893, 212684946, 232956711, 255001620, 278952403, 304972236, 333233648, 363906163,
  397194041, 433312945, 472476370, 514937180, 560961898, 610815862, 664824416, 723298169, 786612664, 855129128,
  929261318, 1009443795, 1096169525, 1189918242, 1291270350, 1400795257, 1519130326, 1646943474, 1784977296, 1934009687,
  2094900291, 2268549086, 2455921256, 2658074992, 2876116901, 3111280300, 3364828162, 3638186694, 3932818530, 4250334444,
];

export const MAX_LEVEL = 100;

/** Total experience at the start of `level` (1 to 100). */
export function xpAtLevel(level: number): number {
  const i = Math.min(Math.max(Math.round(level), 1), MAX_LEVEL) - 1;
  return TOTAL_XP[i] ?? 0;
}

/** Experience needed to go from `level` to the next one. 0 at level 100. */
export function xpToNext(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  return xpAtLevel(level + 1) - xpAtLevel(level);
}

/** How far an area's level may be from the character's before experience drops: 3, and one more every 16 levels. */
export function safeZone(charLevel: number): number {
  return 3 + Math.floor(charLevel / 16);
}

/**
 * The share (0.01 to 1) of an area's experience a character gets, by the
 * campaign formula both games share. Endgame areas have rules of their own,
 * so the dashboard only shows this outside maps.
 */
export function xpMultiplier(charLevel: number, areaLevel: number): number {
  const over = Math.max(Math.abs(charLevel - areaLevel) - safeZone(charLevel), 0);
  const m = Math.pow((charLevel + 5) / (charLevel + 5 + Math.pow(over, 2.5)), 1.5);
  return Math.max(0.01, Math.min(1, m));
}
