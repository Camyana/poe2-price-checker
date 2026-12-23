import { raiseValue } from '../item/parser';
import type { ParsedItem } from '../item/types';
import { bundledModDatabase } from '../mods/load';
import { lineRanges, type ModDatabase } from '../mods/mod-db';
import type { StatIndex } from '../trade/stat-index';
import type { ModValue } from './mod-value';
import type { StatGroupDraft } from './types';

/**
 * "Adds # to # X damage to Attacks" (rings, gloves, quivers...) of any
 * damage type, at the item's tier.
 *
 * Players price these by how high the roll is, not by element: a ring with
 * tier 3 cold damage sells like one with tier 3 fire. The trade site has no
 * such pseudo stat, so this builds one: a count group over the four added
 * damage stats, each with its own minimum, the bottom of the same tier in that
 * element (the ranges differ: lightning rolls 1 to 19 where cold rolls 20 to
 * 28). The trade site compares these stats by the average of the two numbers
 * (checked live on 2026-12-13: a min of 30 found "Adds 29 to 42").
 */
const DAMAGE_TYPES = [
  { group: 'PhysicalDamage', name: 'Physical', trade: 'Adds # to # Physical Damage to Attacks' },
  { group: 'FireDamage', name: 'Fire', trade: 'Adds # to # Fire damage to Attacks' },
  { group: 'ColdDamage', name: 'Cold', trade: 'Adds # to # Cold damage to Attacks' },
  { group: 'LightningDamage', name: 'Lightning', trade: 'Adds # to # Lightning damage to Attacks' },
];

export const ANY_ELEMENT_KEY = 'any_element_attack_damage';

export interface AnyElementDamage {
  draft: StatGroupDraft;
  /** Indexes into item.mods the group stands in for. */
  modIndexes: number[];
}

/**
 * The "added attack damage, any element" filter for an item, or undefined
 * when it has no added attack damage affixes. Counts the valuable damage
 * affixes (all of them when none is), at the lowest of their tiers.
 * `enable` switches it on when one of them is valuable.
 */
export function anyElementDamage(
  item: ParsedItem,
  values: (ModValue | undefined)[],
  index: StatIndex,
  enable: boolean,
  db: ModDatabase = bundledModDatabase(),
): AnyElementDamage | undefined {
  const damage = item.mods
    .map((_, i) => i)
    .filter((i) => {
      const v = values[i];
      return v?.modLevel !== undefined && DAMAGE_TYPES.some((d) => d.group === v.group);
    });
  if (damage.length === 0) return undefined;

  const valuable = damage.filter((i) => values[i]!.verdict === 'valuable');
  const picked = valuable.length ? valuable : damage;
  const floor = Math.min(...picked.map((i) => values[i]!.modLevel!));
  const tier = Math.max(...picked.map((i) => values[i]!.tier ?? 0));

  // Quality that raises the item's own damage raises what a like copy has.
  const raise = Math.min(...picked.map((i) => item.mods[i]!.raised?.percent ?? 0));

  const base = db.resolveBase(item.baseType, item.itemClass);
  const filters: StatGroupDraft['filters'] = [];
  for (const type of DAMAGE_TYPES) {
    const tiers = db.data.mods
      .filter((m) => m.group === type.group && !m.desecrated && db.spawnWeight(m, base.tags) > 0)
      .sort((a, b) => b.level - a.level);
    // The same tier in this element: the best one that needs no higher mod level.
    const same = tiers.find((m) => m.level <= floor) ?? tiers[tiers.length - 1];
    const stat = index.find('explicit', [type.trade]);
    if (!same || !stat) continue;
    const ranges = lineRanges(same.lines[0] ?? '');
    const lows = ranges.map(([min]) => raiseValue(min, raise));
    const min = lows.length ? Math.floor((lows.reduce((a, b) => a + b, 0) / lows.length) * 10) / 10 : undefined;
    filters.push({ id: stat.id, label: type.name, min });
  }
  if (filters.length === 0) return undefined;

  const count = Math.min(picked.length, filters.length);
  const on = enable && valuable.length > 0;
  const mins = filters.map((f) => `${f.label} ${f.min ?? 0}+`).join(', ');
  const need = count === 1 ? 'Any one' : `Any ${count}`;
  const why =
    `${need} of: ${mins} (average damage, the bottom of tier ${tier} for each). ` +
    (on ? 'Starts on, in place of the damage lines.' : valuable.length ? 'Starts off.' : 'Only low rolls feed it. Starts off.');
  return {
    draft: {
      key: ANY_ELEMENT_KEY,
      label: `Added attack damage, any element (tier ${tier}+)`,
      enabled: on,
      count,
      itemValue: picked.length,
      filters,
      why,
    },
    modIndexes: picked,
  };
}
