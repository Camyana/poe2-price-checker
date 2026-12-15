import type { ItemMod } from '../item/types';
import { toTemplate } from '../trade/stat-index';
import type { StatIndex } from '../trade/stat-index';

/**
 * Pseudo stats are the trade site's computed totals ("+#% total Elemental
 * Resistance", "+# total maximum Life"). Searching on them is broader than
 * matching each mod line, because it doesn't care whether the life came from
 * a prefix, an implicit or a rune.
 *
 * Each rule says which item lines feed a total and how much each counts
 * ("+#% to all Elemental Resistances" counts three times toward the
 * elemental total). The trade stat itself is looked up by its wording in the
 * site's own stat list, so a rule whose wording the site doesn't have is
 * simply skipped.
 */
export interface PseudoRule {
  key: string;
  /** Shown in the overlay. */
  label: string;
  /** Possible wordings of the pseudo stat on the trade site. */
  tradeTexts: string[];
  /** Item line templates (numbers as #, lower case) and their weight. */
  sources: Record<string, number>;
  /** Switched on by default when the item has it. */
  preferred: boolean;
  /**
   * A stat that rarely moves a price (one attribute, mana). With the value
   * rules on (pricing.autoSelectMods) it starts off, however high the roll.
   */
  filler?: boolean;
  /**
   * Narrower rules this one already covers. When this rule is on, those
   * are created switched off so the search doesn't double count.
   */
  supersedes?: string[];
  /**
   * Rules this one switches off when every line feeding them also feeds
   * this one (their total adds nothing to the search).
   */
  coversIfOnlySource?: string[];
}

const res = (element: string): Record<string, number> => ({
  [`+#% to ${element} resistance`]: 1,
  '+#% to all elemental resistances': 1,
  ...Object.fromEntries(
    ['fire', 'cold', 'lightning']
      .filter((other) => other !== element)
      .flatMap((other) => [
        [`+#% to ${element} and ${other} resistances`, 1],
        [`+#% to ${other} and ${element} resistances`, 1],
      ]),
  ),
});

const attribute = (name: string): Record<string, number> => ({
  [`+# to ${name}`]: 1,
  '+# to all attributes': 1,
  ...Object.fromEntries(
    ['strength', 'dexterity', 'intelligence']
      .filter((other) => other !== name)
      .flatMap((other) => [
        [`+# to ${name} and ${other}`, 1],
        [`+# to ${other} and ${name}`, 1],
      ]),
  ),
});

export const PSEUDO_RULES: PseudoRule[] = [
  {
    key: 'total_resistance',
    label: 'Total Resistance',
    tradeTexts: ['+#% total Resistance'],
    sources: {},
    // Only preferred when the item also has chaos resistance (see statDrafts):
    // then one "total resistance" filter replaces the elemental and chaos ones.
    preferred: false,
    supersedes: ['total_elemental_resistance', 'chaos_resistance', 'fire_resistance', 'cold_resistance', 'lightning_resistance'],
  },
  {
    key: 'total_elemental_resistance',
    label: 'Total Elemental Resistance',
    tradeTexts: ['+#% total Elemental Resistance'],
    sources: {
      '+#% to fire resistance': 1,
      '+#% to cold resistance': 1,
      '+#% to lightning resistance': 1,
      '+#% to all elemental resistances': 3,
      '+#% to fire and cold resistances': 2,
      '+#% to fire and lightning resistances': 2,
      '+#% to cold and lightning resistances': 2,
    },
    preferred: true,
    supersedes: ['fire_resistance', 'cold_resistance', 'lightning_resistance'],
  },
  {
    key: 'fire_resistance',
    label: 'Total Fire Resistance',
    tradeTexts: ['+#% total to Fire Resistance', '+#% total Fire Resistance'],
    sources: res('fire'),
    preferred: true,
  },
  {
    key: 'cold_resistance',
    label: 'Total Cold Resistance',
    tradeTexts: ['+#% total to Cold Resistance', '+#% total Cold Resistance'],
    sources: res('cold'),
    preferred: true,
  },
  {
    key: 'lightning_resistance',
    label: 'Total Lightning Resistance',
    tradeTexts: ['+#% total to Lightning Resistance', '+#% total Lightning Resistance'],
    sources: res('lightning'),
    preferred: true,
  },
  {
    key: 'chaos_resistance',
    label: 'Total Chaos Resistance',
    tradeTexts: ['+#% total to Chaos Resistance', '+#% total Chaos Resistance'],
    sources: { '+#% to chaos resistance': 1 },
    preferred: true,
  },
  {
    key: 'life',
    label: 'Total maximum Life',
    tradeTexts: ['+# total maximum Life'],
    sources: { '+# to maximum life': 1 },
    preferred: true,
  },
  {
    key: 'mana',
    label: 'Total maximum Mana',
    tradeTexts: ['+# total maximum Mana'],
    sources: { '+# to maximum mana': 1 },
    preferred: true,
    filler: true,
  },
  {
    key: 'total_attributes',
    label: 'Total Attributes',
    tradeTexts: ['+# total to Attributes'],
    // Every attribute point: "all Attributes" counts three times, a
    // two-attribute line twice (checked against live searches).
    sources: {
      '+# to strength': 1,
      '+# to dexterity': 1,
      '+# to intelligence': 1,
      '+# to all attributes': 3,
      '+# to strength and dexterity': 2,
      '+# to strength and intelligence': 2,
      '+# to dexterity and intelligence': 2,
    },
    preferred: false,
  },
  {
    key: 'all_attributes',
    label: 'Total to all Attributes',
    tradeTexts: ['+# total to all Attributes'],
    sources: { '+# to all attributes': 1 },
    preferred: true,
    coversIfOnlySource: ['strength', 'dexterity', 'intelligence'],
  },
  {
    key: 'strength',
    label: 'Total Strength',
    tradeTexts: ['+# total to Strength', '+# total Strength'],
    sources: attribute('strength'),
    preferred: true,
  },
  {
    key: 'dexterity',
    label: 'Total Dexterity',
    tradeTexts: ['+# total to Dexterity', '+# total Dexterity'],
    sources: attribute('dexterity'),
    preferred: true,
  },
  {
    key: 'intelligence',
    label: 'Total Intelligence',
    tradeTexts: ['+# total to Intelligence', '+# total Intelligence'],
    sources: attribute('intelligence'),
    preferred: true,
  },
  {
    key: 'movement_speed',
    label: 'Total Movement Speed',
    tradeTexts: ['#% increased Movement Speed', '#% total increased Movement Speed'],
    sources: { '#% increased movement speed': 1 },
    preferred: true,
  },
];

// Total resistance = elemental sources + chaos.
PSEUDO_RULES[0]!.sources = {
  ...PSEUDO_RULES.find((r) => r.key === 'total_elemental_resistance')!.sources,
  '+#% to chaos resistance': 1,
};

/** Mod sources that count toward pseudo totals (not granted skills). */
const COUNTED_SOURCES = new Set(['explicit', 'implicit', 'rune', 'enchant', 'fractured', 'desecrated', 'crafted']);

export interface PseudoTotal {
  rule: PseudoRule;
  stat: { id: string; text: string };
  total: number;
  /** Indexes into the item's mods that fed this total. */
  modIndexes: number[];
}

/** Totals for every rule the item has at least one matching line for. */
export function computePseudoTotals(mods: ItemMod[], index: StatIndex, rules = PSEUDO_RULES): PseudoTotal[] {
  const templates = mods.map((m) => toTemplate(m.text));
  const out: PseudoTotal[] = [];
  for (const rule of rules) {
    let total = 0;
    const modIndexes: number[] = [];
    mods.forEach((mod, i) => {
      if (!COUNTED_SOURCES.has(mod.source)) return;
      const weight = rule.sources[templates[i]!];
      const value = mod.values[0];
      if (weight === undefined || value === undefined) return;
      total += value * weight;
      modIndexes.push(i);
    });
    if (modIndexes.length === 0) continue;
    const stat = index.find('pseudo', rule.tradeTexts);
    if (!stat) continue;
    out.push({ rule, stat, total: Math.round(total * 100) / 100, modIndexes });
  }
  return out;
}
