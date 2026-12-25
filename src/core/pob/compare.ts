/**
 * Comparing an item with the one it would replace in a Path of Building
 * build: which slots it can go in, what each line and total gains or loses,
 * and roughly what that does to the build's own totals (life, resistances
 * against their cap, attributes against requirements, spirit).
 *
 * The build effect scales the change by the build's increases from PoB's
 * totals; it is an estimate, not PoB's calculation (that needs PoB's engine,
 * which the app doesn't run yet).
 */
import type { EquipmentNumber, ParsedItem } from '../item/types';
import { PSEUDO_RULES } from '../pricing/pseudo';
import { toTemplate } from '../trade/stat-index';
import type { PobBuild } from './build';

// ---------------------------------------------------------------- which slot

const OFF_HAND = new Set(['Quivers', 'Shields', 'Tower Shields', 'Bucklers', 'Crest Shields', 'Targes', 'Foci']);
const TWO_HANDED = new Set(['Bows', 'Crossbows', 'Staves', 'Quarterstaves', 'Two Hand Maces', 'Two Hand Swords', 'Two Hand Axes', 'Talismans', 'Warstaves']);
const ONE_HANDED = new Set(['One Hand Maces', 'One Hand Swords', 'One Hand Axes', 'Daggers', 'Claws', 'Wands', 'Sceptres', 'Spears', 'Flails', 'Traps']);
const BODY: Record<string, string> = {
  Helmets: 'Helmet',
  'Body Armours': 'Body Armour',
  Gloves: 'Gloves',
  Boots: 'Boots',
  Belts: 'Belt',
  Amulets: 'Amulet',
};

/**
 * The build's slots an item of this class can go in, best guess first: the
 * weapon set in use before the other, a ring or flask slot that holds the
 * same kind of item first.
 */
export function slotsFor(itemClass: string, build: { weaponSet: number; slots: { slot: string; group: string; item: { itemClass?: string } }[] }): string[] {
  const has = (slot: string) => build.slots.some((s) => s.slot === slot);
  const active = build.weaponSet === 2 ? ['Weapon 1 Swap', 'Weapon 2 Swap'] : ['Weapon 1', 'Weapon 2'];
  const other = build.weaponSet === 2 ? ['Weapon 1', 'Weapon 2'] : ['Weapon 1 Swap', 'Weapon 2 Swap'];
  if (BODY[itemClass]) return [BODY[itemClass]];
  if (itemClass === 'Rings') return ['Ring 1', 'Ring 2', ...(has('Ring 3') ? ['Ring 3'] : [])];
  if (OFF_HAND.has(itemClass)) return [active[1]!, other[1]!];
  if (TWO_HANDED.has(itemClass)) return [active[0]!, other[0]!];
  if (ONE_HANDED.has(itemClass)) return [active[0]!, active[1]!, other[0]!, other[1]!];
  if (/Flasks$/.test(itemClass)) {
    const same = build.slots.filter((s) => s.group === 'flask' && s.item.itemClass === itemClass).map((s) => s.slot);
    return [...new Set([...same, 'Flask 1', 'Flask 2'])];
  }
  if (itemClass === 'Charms') return ['Charm 1', 'Charm 2', 'Charm 3'];
  if (/Jewels?$/.test(itemClass)) {
    const jewels = build.slots.filter((s) => s.group === 'jewel');
    // A jewel of the same base first: a Sapphire most likely replaces a Sapphire.
    return jewels.map((s) => s.slot);
  }
  return [];
}

/** Passives that let both hands hold what they otherwise can't. */
export type HandPassive = 'Arcane Archery' | 'Lord of the Wilds' | 'Instruments of Power' | "Giant's Blood";

const GIANTS = new Set(['Two Hand Maces', 'Two Hand Swords', 'Two Hand Axes']);

/**
 * Whether an off hand item of one class goes with a main hand item of
 * another, or the passive it takes: Path of Building's own rules
 * (ItemsTab's IsItemValidForSlot), which drop an off hand that doesn't fit.
 */
export function handsHold(main: string | undefined, off: string): boolean | HandPassive {
  const beside = off === 'Sceptres' || (OFF_HAND.has(off) && off !== 'Quivers');
  switch (main) {
    case 'Bows':
      return off === 'Quivers' || (off === 'Wands' && 'Arcane Archery');
    case 'Talismans':
      return off === 'Sceptres' && 'Lord of the Wilds';
    case 'Staves':
      return off === 'Foci' && 'Instruments of Power';
    case undefined:
      return beside || ONE_HANDED.has(off);
  }
  const heavy = GIANTS.has(off) || /^One Hand /.test(off);
  if (GIANTS.has(main)) return (beside || heavy) && "Giant's Blood";
  if (TWO_HANDED.has(main)) return false;
  if (beside || (ONE_HANDED.has(off) && off !== 'Spears' && main !== 'Wands' && main !== 'Sceptres')) return true;
  return heavy && "Giant's Blood";
}

/** The slot an item most likely replaces; for a jewel, one of the same base. */
export function guessSlot(item: Pick<ParsedItem, 'itemClass' | 'baseType'>, build: PobBuild): string | undefined {
  const slots = slotsFor(item.itemClass, build);
  if (/Jewels?$/.test(item.itemClass)) {
    const same = build.slots.find((s) => s.group === 'jewel' && s.item.base === item.baseType);
    if (same) return same.slot;
  }
  // Rings and one-handers: the slot holding the same kind of item.
  const filledSame = slots.find((slot) => build.slots.find((s) => s.slot === slot)?.item.itemClass === item.itemClass);
  return filledSame ?? slots[0];
}

// ---------------------------------------------------------------- what changes

/** A number before and after the swap. */
export interface StatChange {
  key: string;
  label: string;
  before: number;
  after: number;
  /** Lower is better for this one ("reduced" lines, costs). */
  lowerIsBetter?: boolean;
}

export interface ItemDiff {
  /** Totals the game's buyers look at: life, resistances, attributes... */
  totals: StatChange[];
  /** Defences and spirit on the item itself. */
  properties: StatChange[];
  /** Every other line, by its wording. */
  lines: StatChange[];
}

interface Total {
  key: string;
  label: string;
  sources: Record<string, number>;
}

const PSEUDO_KEYS = ['life', 'mana', 'fire_resistance', 'cold_resistance', 'lightning_resistance', 'chaos_resistance', 'strength', 'dexterity', 'intelligence', 'movement_speed'];
const SHORT_LABELS: Record<string, string> = {
  life: 'Life',
  mana: 'Mana',
  energy_shield: 'Energy Shield (flat)',
  spirit: 'Spirit',
  fire_resistance: 'Fire Resistance',
  cold_resistance: 'Cold Resistance',
  lightning_resistance: 'Lightning Resistance',
  chaos_resistance: 'Chaos Resistance',
  strength: 'Strength',
  dexterity: 'Dexterity',
  intelligence: 'Intelligence',
  movement_speed: 'Movement Speed',
};

/** The totals compared, from the price check's pseudo rules plus flat energy shield and spirit. */
const TOTALS: Total[] = [
  ...PSEUDO_KEYS.map((key) => {
    const rule = PSEUDO_RULES.find((r) => r.key === key)!;
    return { key, label: SHORT_LABELS[key] ?? rule.label, sources: rule.sources };
  }),
  { key: 'energy_shield', label: SHORT_LABELS.energy_shield!, sources: { '+# to maximum energy shield': 1 } },
  { key: 'spirit', label: SHORT_LABELS.spirit!, sources: { '+# to spirit': 1 } },
];
const TOTAL_SOURCES = new Set(TOTALS.flatMap((t) => Object.keys(t.sources)));

const PROPERTIES: [EquipmentNumber, string][] = [
  ['armour', 'Armour'],
  ['evasion', 'Evasion Rating'],
  ['energyShield', 'Energy Shield'],
  ['ward', 'Runic Ward'],
  ['spirit', 'Spirit'],
  ['block', 'Block chance'],
  ['critChance', 'Critical Hit Chance'],
  ['attacksPerSecond', 'Attacks per Second'],
];

const WEAPON_PROPERTIES = new Set<EquipmentNumber>(['critChance', 'attacksPerSecond']);
const DEFENCES: EquipmentNumber[] = ['armour', 'evasion', 'energyShield', 'ward'];
/** Item classes that always have a defence (armour, evasion, energy shield or ward). */
const ARMOUR_CLASSES = new Set(['Helmets', 'Body Armours', 'Gloves', 'Boots', 'Shields', 'Tower Shields', 'Bucklers', 'Crest Shields', 'Targes', 'Foci']);

/** A weapon's damage per second as its tooltip works it out: average hit times attacks per second. */
function weaponDps(item: ParsedItem | undefined): { physical: number; elemental: number } | undefined {
  const e = item?.equipment;
  if (!e?.attacksPerSecond) return undefined;
  const avg = ([a, b]: [number, number]) => (a + b) / 2;
  const physical = e.physical ? avg(e.physical) * e.attacksPerSecond : 0;
  const elemental = (e.elemental ?? []).reduce((sum, range) => sum + avg(range), 0) * e.attacksPerSecond;
  return { physical: round(physical), elemental: round(elemental) };
}

/** Mod sources that are the item's own stats (a granted skill isn't a number to add up). */
const COUNTED = new Set(['explicit', 'implicit', 'rune', 'enchant', 'fractured', 'desecrated', 'crafted']);

/** The number a line adds: the first value, or a damage range's average ("Adds 4 to 91" is 47.5). */
function lineValue(template: string, values: number[]): number | undefined {
  if (/# to #/.test(template) && values.length >= 2) return (values[0]! + values[1]!) / 2;
  return values[0];
}

function lineLabel(text: string, template: string): string {
  const shown = text.replace(/\d+(?:\.\d+)?/g, '#');
  return /# to #/.test(template) ? `${shown} (average)` : shown;
}

function lines(item: ParsedItem | undefined): Map<string, { label: string; value: number }> {
  const out = new Map<string, { label: string; value: number }>();
  for (const mod of item?.mods ?? []) {
    if (!COUNTED.has(mod.source)) continue;
    const template = toTemplate(mod.text);
    const value = lineValue(template, mod.values);
    if (value === undefined) continue;
    const seen = out.get(template);
    if (seen) seen.value += value;
    else out.set(template, { label: lineLabel(mod.text, template), value });
  }
  return out;
}

function totals(item: ParsedItem | undefined): Map<string, number> {
  const byLine = lines(item);
  const out = new Map<string, number>();
  for (const total of TOTALS) {
    let sum = 0;
    for (const [template, { value }] of byLine) sum += (total.sources[template] ?? 0) * value;
    out.set(total.key, Math.round(sum * 100) / 100);
  }
  return out;
}

const lowerIsBetter = (template: string) => /\breduced\b|\bless\b|\bcost\b|\bpenalty\b/.test(template);

/** What swapping `before` for `after` changes, line by line; lines both lack are left out. */
export function diffItems(before: ParsedItem | undefined, after: ParsedItem): ItemDiff {
  const tBefore = totals(before);
  const tAfter = totals(after);
  const totalsOut: StatChange[] = TOTALS.map((t) => ({ key: t.key, label: t.label, before: tBefore.get(t.key) ?? 0, after: tAfter.get(t.key) ?? 0 })).filter(
    (c) => c.before !== 0 || c.after !== 0,
  );

  // Path of Building's item text has no weapon damage, speed or crit lines
  // (it works them out from the base): a weapon from a build is only
  // compared on those when it has them, never as zero.
  const weaponKnown = (item: ParsedItem | undefined) => !item || !!item.equipment?.attacksPerSecond;
  const compareWeapon = weaponKnown(before) && weaponKnown(after);
  // Nor, on some items (uniques mostly), defence lines: armour with none
  // at all is one PoB didn't write them for, not one without defences.
  const defenceKnown = (item: ParsedItem | undefined) =>
    !item || !ARMOUR_CLASSES.has(item.itemClass) || DEFENCES.some((key) => (item.equipment?.[key] ?? 0) > 0);
  const compareDefences = defenceKnown(before) && defenceKnown(after);
  const properties: StatChange[] = PROPERTIES.filter(([key]) => (compareWeapon || !WEAPON_PROPERTIES.has(key)) && (compareDefences || !DEFENCES.includes(key)))
    .map(([key, label]) => ({
      key: `property:${key}`,
      label,
      before: before?.equipment?.[key] ?? 0,
      after: after.equipment?.[key] ?? 0,
    }))
    .filter((c) => c.before !== 0 || c.after !== 0);
  const dBefore = weaponDps(before);
  const dAfter = weaponDps(after);
  if (compareWeapon && (dBefore || dAfter)) {
    const b = dBefore ?? { physical: 0, elemental: 0 };
    const a = dAfter ?? { physical: 0, elemental: 0 };
    properties.unshift(
      { key: 'property:dps', label: 'Weapon DPS', before: round(b.physical + b.elemental), after: round(a.physical + a.elemental) },
      ...(b.physical || a.physical ? [{ key: 'property:physicalDps', label: 'Physical DPS', before: b.physical, after: a.physical }] : []),
      ...(b.elemental || a.elemental ? [{ key: 'property:elementalDps', label: 'Elemental DPS', before: b.elemental, after: a.elemental }] : []),
    );
  }

  const lBefore = lines(before);
  const lAfter = lines(after);
  const keys = [...new Set([...lAfter.keys(), ...lBefore.keys()])].filter((k) => !TOTAL_SOURCES.has(k));
  const linesOut: StatChange[] = keys.map((k) => {
    const change: StatChange = {
      key: k,
      label: (lAfter.get(k) ?? lBefore.get(k))!.label,
      before: round(lBefore.get(k)?.value ?? 0),
      after: round(lAfter.get(k)?.value ?? 0),
    };
    if (lowerIsBetter(k)) change.lowerIsBetter = true;
    return change;
  });
  return { totals: totalsOut, properties, lines: linesOut };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- the build after the swap

/** One of the build's totals before and after the swap, estimated. */
export interface BuildChange {
  key: string;
  label: string;
  before: number;
  after: number;
  unit?: '%';
  /** Something to watch: a resistance falling under its cap, an attribute under a requirement, spirit running out. */
  warning?: string;
}

/** PoE2's usual resistance cap, when the build is under it and doesn't say its own. */
const RES_CAP = 75;

function delta(diff: ItemDiff, key: string): number {
  const change = [...diff.totals, ...diff.properties].find((c) => c.key === key);
  return change ? change.after - change.before : 0;
}

/**
 * The build's own totals after the swap, scaled by its increases where PoB
 * says them ("Spec:LifeInc"): life, energy shield, mana, armour, evasion,
 * resistances against their cap, attributes against requirements, spirit.
 */
export function buildEffect(build: PobBuild, diff: ItemDiff): BuildChange[] {
  const s = build.stats;
  const out: BuildChange[] = [];
  const scaled = (key: string, label: string, stat: string, inc: string, change: number) => {
    if (s[stat] === undefined || change === 0) return;
    const after = Math.round(s[stat]! + change * (1 + (s[inc] ?? 0) / 100));
    out.push({ key, label, before: Math.round(s[stat]!), after });
  };
  scaled('life', 'Life', 'Life', 'Spec:LifeInc', delta(diff, 'life'));
  scaled('energy_shield', 'Energy Shield', 'EnergyShield', 'Spec:EnergyShieldInc', delta(diff, 'energy_shield') + delta(diff, 'property:energyShield'));
  scaled('mana', 'Mana', 'Mana', 'Spec:ManaInc', delta(diff, 'mana'));
  scaled('armour', 'Armour', 'Armour', 'Spec:ArmourInc', delta(diff, 'property:armour'));
  scaled('evasion', 'Evasion', 'Evasion', 'Spec:EvasionInc', delta(diff, 'property:evasion'));

  for (const [element, label] of [
    ['Fire', 'Fire Resistance'],
    ['Cold', 'Cold Resistance'],
    ['Lightning', 'Lightning Resistance'],
    ['Chaos', 'Chaos Resistance'],
  ] as const) {
    const capped = s[`${element}Resist`];
    if (capped === undefined) continue;
    const over = s[`${element}ResistOverCap`] ?? 0;
    // Over the cap, PoB's capped figure is the cap itself.
    const cap = over > 0 ? capped : Math.max(capped, RES_CAP);
    const change = delta(diff, `${element.toLowerCase()}_resistance`);
    if (change === 0) continue;
    const uncapped = capped + over + change;
    const after = Math.min(uncapped, cap);
    const item: BuildChange = { key: `${element.toLowerCase()}_res`, label, before: capped, after: round(after), unit: '%' };
    // Chaos resistance is rarely capped, so only an elemental one falling short is a warning.
    if (after < cap && element !== 'Chaos') item.warning = `${round(cap - after)}% under the cap`;
    out.push(item);
  }

  for (const [stat, label, key] of [
    ['Str', 'Strength', 'strength'],
    ['Dex', 'Dexterity', 'dexterity'],
    ['Int', 'Intelligence', 'intelligence'],
  ] as const) {
    const change = delta(diff, key);
    if (s[stat] === undefined || change === 0) continue;
    const after = s[stat]! + change;
    const need = s[`Req${stat}`] ?? 0;
    const item: BuildChange = { key, label, before: s[stat]!, after };
    if (after < need) item.warning = `${need - after} short of what your gear and gems need (${need})`;
    out.push(item);
  }

  const spiritChange = delta(diff, 'spirit') + delta(diff, 'property:spirit');
  if (s.Spirit !== undefined && spiritChange !== 0) {
    const item: BuildChange = { key: 'spirit', label: 'Spirit', before: s.Spirit, after: s.Spirit + spiritChange };
    const free = (s.SpiritUnreserved ?? s.Spirit) + spiritChange;
    if (free < 0) item.warning = `${-free} short for your reservations`;
    out.push(item);
  }

  const speed = delta(diff, 'movement_speed');
  if (speed !== 0) out.push({ key: 'movement_speed', label: 'Movement Speed', before: 0, after: speed, unit: '%' });
  return out;
}
