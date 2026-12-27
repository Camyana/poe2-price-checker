import { findBase } from './chase-bases';
import { blocks, findLine, type BlockLine, type FilterBlock, type FilterDocument } from './document';
import { stripRules } from './generated';
import type { ItemRarity } from './item-rules';
import { ruleRarities, takesRarityBorder } from './rarity-borders';

/**
 * Tiered gear: unidentified items the game marks "Tier 2" to "Tier 5", and
 * switching a tier off. The filter's own rules can't just be switched off for
 * that: they ask for a tier or better ("UnidentifiedItemTier >= 3"), so a
 * Tier 4 drop would land in the Tier 3 rule instead. A switched-off tier is a
 * Hide rule of its own, right above the first rule for tiered gear:
 *
 *   Hide # $type->gear-tier-off $tier->tier3 Tier 3 gear switched off
 *     UnidentifiedItemTier 3
 *     Rarity Magic Rare
 *     Class == "Amulets" "Belts" ...
 *     AreaLevel >= 65
 *
 * The filter's rules stay as they are, so switching the tier on again leaves
 * no trace. The rule has no strictness mark, so the loot level doesn't move
 * it. What sits higher still shows: overrides, chase bases, exceptional bases.
 */

export const GEAR_TIER_OFF_TYPE = 'gear-tier-off';

export const isGearTierOff = (block: FilterBlock): boolean => block.type === GEAR_TIER_OFF_TYPE;

/** The lowest tier a rule for tiered gear asks for; undefined for any other rule. */
function askedTier(block: FilterBlock): number | undefined {
  const line = findLine(block, 'UnidentifiedItemTier');
  if (!line || isGearTierOff(block) || !takesRarityBorder(block) || !['>=', '==', '=', undefined].includes(line.operator)) return undefined;
  const tier = Number(line.values[0]);
  return tier > 1 ? tier : undefined;
}

export interface GearTier {
  tier: number;
  /** Its rules, in filter order (hidden and switched-off ones too, for when the loot level shows them). */
  rules: FilterBlock[];
}

/** The filter's rules for tiered gear by the lowest tier each asks for, best first. */
export function gearTiers(doc: FilterDocument): GearTier[] {
  const out = new Map<number, FilterBlock[]>();
  for (const block of blocks(doc)) {
    const tier = askedTier(block);
    if (tier !== undefined) out.set(tier, [...(out.get(tier) ?? []), block]);
  }
  return [...out].map(([tier, rules]) => ({ tier, rules })).sort((a, b) => b.tier - a.tier);
}

// ---------------------------------------------------------------------------
// Switching a tier off

/** Only magic and rare gear drops with a tier. */
const TIERED: ItemRarity[] = ['Magic', 'Rare'];

/** The rarities a tier's rules are about. */
export const gearTierRarities = ({ rules }: GearTier): ItemRarity[] => TIERED.filter((r) => rules.some((b) => ruleRarities(b).includes(r)));

const tierTagOf = (tier: number) => `tier${tier}`;

/** The rarities of a tier that are switched off. */
export function hiddenGearRarities(doc: FilterDocument, tier: number): ItemRarity[] {
  const rules = blocks(doc).filter((b) => isGearTierOff(b) && b.tier === tierTagOf(tier) && b.enabled && b.visibility === 'Hide');
  return TIERED.filter((r) => rules.some((b) => ruleRarities(b).includes(r)));
}

const lineOf = (keyword: string, values: (string | number)[], operator?: string, quoted = false): BlockLine => {
  const vals = values.map(String);
  return { keyword, operator, values: vals, quoted: vals.map(() => quoted), indent: '\t' };
};

const areaLines = (block: FilterBlock) => block.lines.filter((l) => l.keyword === 'AreaLevel');
const areaKey = (block: FilterBlock) => areaLines(block).map((l) => `${l.operator ?? ''}${l.values.join(' ')}`).join(',');

/** The item classes some rules are about, by class or by base; undefined when one of them takes any class. */
function classesOf(rules: FilterBlock[]): string[] | undefined {
  const out = new Set<string>();
  for (const rule of rules) {
    const classes = findLine(rule, 'Class')?.values ?? findLine(rule, 'BaseType')?.values.flatMap((v) => findBase(v)?.itemClass ?? []);
    if (!classes) return undefined;
    classes.forEach((c) => out.add(c));
  }
  return out.size ? [...out].sort() : undefined;
}

function offRule(tier: number, rarities: ItemRarity[], tiers: GearTier[], first: FilterBlock): FilterBlock {
  // Up to the next tier the filter has rules for; the best one takes everything above it too.
  const better = tiers.filter((t) => t.tier > tier).map((t) => t.tier);
  const top = better.length ? Math.min(...better) - 1 : undefined;
  // Where the first tiered gear rule counts (maps, in NeverSink's filter), and the gear its neighbours there cover.
  const classes = classesOf(tiers.flatMap((t) => t.rules).filter((b) => areaKey(b) === areaKey(first)));
  return {
    kind: 'block',
    id: -1,
    visibility: 'Hide',
    enabled: true,
    headerComment: ` $type->${GEAR_TIER_OFF_TYPE} $tier->${tierTagOf(tier)} Tier ${tier} gear switched off`,
    type: GEAR_TIER_OFF_TYPE,
    tier: tierTagOf(tier),
    lines: [
      ...(top === tier
        ? [lineOf('UnidentifiedItemTier', [tier])]
        : [lineOf('UnidentifiedItemTier', [tier], '>='), ...(top ? [lineOf('UnidentifiedItemTier', [top], '<=')] : [])]),
      lineOf('Rarity', rarities),
      ...(classes ? [lineOf('Class', classes, '==', true)] : []),
      ...areaLines(first).map((l) => lineOf('AreaLevel', l.values, l.operator)),
      // As NeverSink's hidden gear looks when the game shows hidden items.
      lineOf('SetFontSize', [18]),
      lineOf('SetBorderColor', [0, 0, 0, 0]),
      lineOf('SetBackgroundColor', [20, 20, 0, 0]),
      lineOf('DisableDropSound', ['True']),
    ],
    line: 0,
  };
}

/** Switches off these rarities of a tier (none: the whole tier is on again). */
export function setHiddenGearRarities(doc: FilterDocument, tier: number, rarities: ItemRarity[]): void {
  stripRules(doc, (b) => isGearTierOff(b) && b.tier === tierTagOf(tier));
  const hide = TIERED.filter((r) => rarities.includes(r));
  const tiers = gearTiers(doc);
  const first = blocks(doc).find((b) => askedTier(b) !== undefined);
  if (hide.length && first && tiers.some((t) => t.tier === tier)) {
    // Best tier first, like the rules below them.
    const lower = blocks(doc).find((b) => isGearTierOff(b) && Number(b.tier?.slice(4)) < tier);
    doc.nodes.splice(doc.nodes.indexOf(lower ?? first), 0, offRule(tier, hide, tiers, first), { kind: 'raw', lines: [''] });
  }
  blocks(doc).forEach((b, i) => (b.id = i));
}
