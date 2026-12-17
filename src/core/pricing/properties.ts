import type { EquipmentNumber, EquipmentStats, ParsedItem } from '../item/types';
import { propertyMin } from './bounds';
import { toTemplate } from '../trade/stat-index';
import type { PropertyFilterDraft } from './types';

/**
 * Filters on the item's own defence values (the trade site's
 * "equipment_filters"), so a search looks at total armour, evasion and so on
 * instead of only the mod lines that raise them.
 *
 * The trade site compares armour, evasion and energy shield as if the item
 * had 20% quality, unless it is corrupted (then it uses the quality the item
 * has). Quality in PoE2 is its own multiplier, so the value at 20% is just
 * shown * 1.2 / (1 + quality). Block and spirit are compared as shown.
 * Checked against live searches on 2026-12-10.
 */
interface PropertyRule {
  /** equipment_filters key on the trade site. */
  id: string;
  stat: EquipmentNumber;
  label: string;
  scalesWithQuality: boolean;
  /** Switched on by default for magic and rare items. */
  preferred: boolean;
  /**
   * Local mod lines (templates, as in pseudo.ts) already counted in the
   * value. While the filter is on they start switched off, so a search
   * doesn't ask for the same armour twice.
   */
  localMods: string[];
}

const TRIPLE = '#% increased armour, evasion and energy shield';

export const PROPERTY_RULES: PropertyRule[] = [
  {
    id: 'ar',
    stat: 'armour',
    label: 'Armour',
    scalesWithQuality: true,
    preferred: true,
    localMods: [
      '+# to armour',
      '#% increased armour',
      '#% increased armour and evasion',
      '#% increased armour and energy shield',
      TRIPLE,
    ],
  },
  {
    id: 'ev',
    stat: 'evasion',
    label: 'Evasion Rating',
    scalesWithQuality: true,
    preferred: true,
    localMods: [
      '+# to evasion rating',
      '#% increased evasion rating',
      '#% increased armour and evasion',
      '#% increased evasion and energy shield',
      TRIPLE,
    ],
  },
  {
    id: 'es',
    stat: 'energyShield',
    label: 'Energy Shield',
    scalesWithQuality: true,
    preferred: true,
    localMods: [
      '+# to maximum energy shield',
      '#% increased energy shield',
      '#% increased armour and energy shield',
      '#% increased evasion and energy shield',
      TRIPLE,
    ],
  },
  {
    id: 'ward',
    stat: 'ward',
    label: 'Runic Ward',
    // The site's tooltip says quality counts, but it isn't confirmed; leaving
    // it unscaled can only make the search broader.
    scalesWithQuality: false,
    preferred: false,
    localMods: ['+# to maximum runic ward', '+# to runic ward', '#% increased runic ward'],
  },
  {
    id: 'block',
    stat: 'block',
    label: 'Block chance',
    scalesWithQuality: false,
    // Mostly the base's own block, which the base type already pins down.
    preferred: false,
    localMods: ['#% increased block chance'],
  },
  {
    id: 'spirit',
    stat: 'spirit',
    label: 'Spirit',
    scalesWithQuality: false,
    preferred: true,
    localMods: ['+# to spirit', '#% increased spirit'],
  },
  // Weapon speed and crit as shown (local mods included, quality doesn't touch
  // them). Off by default: DPS already counts attack speed.
  {
    id: 'aps',
    stat: 'attacksPerSecond',
    label: 'Attacks per Second',
    scalesWithQuality: false,
    preferred: false,
    localMods: ['#% increased attack speed'],
  },
  {
    id: 'crit',
    stat: 'critChance',
    label: 'Critical Hit Chance',
    scalesWithQuality: false,
    preferred: false,
    localMods: ['+#% to critical hit chance', '#% increased critical hit chance'],
  },
];

/**
 * Weapon DPS as the trade site works it out (checked against the dps, pdps
 * and edps it reports for live listings on 2026-12-12): physical damage at
 * max quality, each end rounded, times attacks per second; elemental damage
 * as shown (quality doesn't touch it) times attacks per second; total DPS is
 * the two added up.
 */
export interface WeaponDps {
  physical: number;
  elemental: number;
  total: number;
}

export function weaponDps(equipment: EquipmentStats, itemQuality: number, quality: number): WeaponDps | undefined {
  const aps = equipment.attacksPerSecond;
  if (!aps || (!equipment.physical && !equipment.elemental?.length)) return undefined;
  const average = ([min, max]: [number, number]) => (min + max) / 2;
  const phys = equipment.physical
    ? average([atQuality(equipment.physical[0], itemQuality, quality), atQuality(equipment.physical[1], itemQuality, quality)])
    : 0;
  const ele = (equipment.elemental ?? []).reduce((sum, range) => sum + average(range), 0);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { physical: round(phys * aps), elemental: round(ele * aps), total: round((phys + ele) * aps) };
}

/** Physical / elemental DPS filters go on when that part is at least this share of the total. */
const DOMINANT_SHARE = 0.67;

const PHYSICAL_MODS = ['adds # to # physical damage', '#% increased physical damage', '#% increased attack speed'];
const ELEMENTAL_MODS = [
  'adds # to # fire damage',
  'adds # to # cold damage',
  'adds # to # lightning damage',
  '#% increased attack speed',
];

/** Quality the trade site assumes for an item: at least 20% unless the item can't be changed. */
export function tradeQuality(item: ParsedItem): number {
  const quality = item.quality ?? 0;
  const locked = item.corrupted || item.mirrored || item.sanctified === true;
  return locked ? quality : Math.max(20, quality);
}

/** A defence value scaled from the item's quality to `quality`. */
export function atQuality(value: number, itemQuality: number, quality: number): number {
  if (quality === itemQuality) return value;
  return Math.round((value * (100 + quality)) / (100 + itemQuality));
}

/** Mod sources that feed the property values (not granted skills). */
const LOCAL_SOURCES = new Set(['explicit', 'implicit', 'rune', 'enchant', 'fractured', 'desecrated', 'crafted']);

export interface PropertyDraftOptions {
  minPercent: number;
  /** Switch the preferred filters on. */
  enableByDefault: boolean;
  /**
   * Instead of enableByDefault: switch a preferred filter on only when one of
   * these mods (indexes into item.mods) feeds it. For uniques, whose
   * defences only differ between copies where a rolled mod raises them.
   */
  enableWhenFedBy?: Set<number>;
}

export interface PropertyDrafts {
  drafts: PropertyFilterDraft[];
  /** Indexes into item.mods that an enabled property filter already covers. */
  coveredMods: Set<number>;
  /** For each mod (index into item.mods), the property filters it feeds, as "property:<id>". */
  feeds: Map<number, string[]>;
}

/** Builds a filter for each defence, block or spirit value the item shows. */
export function propertyDrafts(item: ParsedItem, options: PropertyDraftOptions): PropertyDrafts {
  const drafts: PropertyFilterDraft[] = [];
  const coveredMods = new Set<number>();
  const feeds = new Map<number, string[]>();
  const equipment = item.equipment;
  if (!equipment) return { drafts, coveredMods, feeds };

  const templates = item.mods.map((m) => toTemplate(m.text));
  const itemQuality = item.quality ?? 0;
  const targetQuality = tradeQuality(item);
  const cover = (localMods: string[]) =>
    item.mods.forEach((mod, i) => {
      if (LOCAL_SOURCES.has(mod.source) && localMods.includes(templates[i]!)) coveredMods.add(i);
    });
  const fed = (localMods: string[]) =>
    item.mods.some((mod, i) => options.enableWhenFedBy!.has(i) && LOCAL_SOURCES.has(mod.source) && localMods.includes(templates[i]!));
  const startsOn = (localMods: string[]) => (options.enableWhenFedBy ? fed(localMods) : options.enableByDefault);
  const add = (draft: PropertyFilterDraft, localMods: string[]) => {
    draft.min = propertyMin(draft.itemValue, options.minPercent);
    // Which of the item's mods raise it. It varies from copy to copy when one
    // does: a unique's rolled mod, or any mod but the base's implicit.
    const feeders = item.mods.flatMap((mod, i) => (LOCAL_SOURCES.has(mod.source) && localMods.includes(templates[i]!) ? [i] : []));
    for (const i of feeders) feeds.set(i, [...(feeds.get(i) ?? []), `property:${draft.id}`]);
    const raised = options.enableWhenFedBy ? feeders.some((i) => options.enableWhenFedBy!.has(i)) : feeders.some((i) => item.mods[i]!.source !== 'implicit');
    if (raised) draft.varies = true;
    drafts.push(draft);
    if (draft.enabled) cover(localMods);
  };

  // Damage first: for a weapon it's what sets the price.
  const dps = weaponDps(equipment, itemQuality, targetQuality);
  if (dps) {
    const atQ = targetQuality !== itemQuality && dps.physical > 0 ? { atQuality: targetQuality } : {};
    const on = startsOn([...PHYSICAL_MODS, ...ELEMENTAL_MODS]);
    // A purely physical weapon's total is its physical DPS, so it only gets that one.
    if (dps.elemental > 0) {
      add({ id: 'dps', label: 'Total DPS', enabled: on, itemValue: dps.total, ...atQ }, [...PHYSICAL_MODS, ...ELEMENTAL_MODS]);
    }
    if (dps.physical > 0) {
      const enabled = on && dps.physical >= dps.total * DOMINANT_SHARE;
      add({ id: 'pdps', label: 'Physical DPS', enabled, itemValue: dps.physical, ...atQ }, PHYSICAL_MODS);
    }
    if (dps.elemental > 0) {
      const enabled = on && dps.elemental >= dps.total * DOMINANT_SHARE;
      add({ id: 'edps', label: 'Elemental DPS', enabled, itemValue: dps.elemental }, ELEMENTAL_MODS);
    }
  }

  for (const rule of PROPERTY_RULES) {
    const shown = equipment[rule.stat];
    if (shown === undefined || shown <= 0) continue;
    const scaled = rule.scalesWithQuality && targetQuality !== itemQuality;
    const draft: PropertyFilterDraft = {
      id: rule.id,
      label: rule.label,
      enabled: rule.preferred && startsOn(rule.localMods),
      itemValue: scaled ? atQuality(shown, itemQuality, targetQuality) : shown,
    };
    if (scaled) draft.atQuality = targetQuality;
    add(draft, rule.localMods);
  }
  return { drafts, coveredMods, feeds };
}

