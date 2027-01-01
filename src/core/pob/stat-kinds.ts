/**
 * What the item editor's Simple mode sorts stats into, and the few steps it
 * offers in place of tiers and rolls: "Low", "Okay", "Good" and "Best".
 */
export type StatKind = 'life' | 'res' | 'damage' | 'crit' | 'speed' | 'defence' | 'attributes' | 'mana' | 'skills' | 'loot' | 'other';

export const STAT_KINDS: { id: StatKind; label: string }[] = [
  { id: 'life', label: 'Life' },
  { id: 'res', label: 'Resistances' },
  { id: 'defence', label: 'Defence' },
  { id: 'damage', label: 'Damage' },
  { id: 'crit', label: 'Critical hits' },
  { id: 'speed', label: 'Speed' },
  { id: 'skills', label: 'Skill levels' },
  { id: 'attributes', label: 'Attributes' },
  { id: 'mana', label: 'Mana and Spirit' },
  { id: 'loot', label: 'Loot' },
  { id: 'other', label: 'Other' },
];

/** The first that fits, so the narrow ones come before "damage". */
const RULES: [StatKind, RegExp][] = [
  ['loot', /\bRarity of Items\b/],
  ['skills', /\bLevel of\b/],
  ['crit', /\bCritical\b/],
  ['res', /\bResistances?\b/],
  ['speed', /\bSpeed\b/],
  ['damage', /\bDamage\b/i],
  ['defence', /\b(Armour|Evasion|Energy Shield|Block|Ward|Deflection|Thorns|Stun Threshold|Ailment Threshold)\b/],
  ['life', /\bLife\b/],
  ['mana', /\b(Mana|Spirit)\b/],
  ['attributes', /\b(Strength|Dexterity|Intelligence|Attributes?)\b/],
];

export function statKind(lines: readonly string[]): StatKind {
  // A stat with two lines is known by its first one.
  const first = lines[0] ?? '';
  return RULES.find(([, rule]) => rule.test(first))?.[0] ?? 'other';
}

export type Strength = 'Low' | 'Okay' | 'Good' | 'Best';

export interface StrengthStep {
  label: Strength;
  /** Which tier, 0 the best. */
  tier: number;
  /** Where in the tier's range: 0 its lowest, 1 its highest. */
  part: number;
}

/** The steps for a stat with so many tiers, the weakest first. */
export function strengthSteps(tiers: number): StrengthStep[] {
  if (tiers <= 1) return [{ label: 'Low', tier: 0, part: 0 }, { label: 'Okay', tier: 0, part: 0.5 }, { label: 'Best', tier: 0, part: 1 }];
  const last = tiers - 1;
  const steps: StrengthStep[] = [{ label: 'Low', tier: last, part: 0.5 }];
  if (tiers > 3) steps.push({ label: 'Okay', tier: Math.round((last * 2) / 3), part: 0.5 });
  steps.push({ label: 'Good', tier: tiers > 3 ? Math.round(last / 3) : tiers - 2, part: 0.5 }, { label: 'Best', tier: 0, part: 1 });
  return steps;
}

/** The step a stat at this tier and roll is nearest to. */
export function strengthOf(steps: readonly StrengthStep[], tier: number, part: number): StrengthStep {
  const at = (s: { tier: number; part: number }) => s.tier + 1 - s.part;
  return steps.reduce((best, s) => (Math.abs(at(s) - at({ tier, part })) < Math.abs(at(best) - at({ tier, part })) ? s : best));
}
