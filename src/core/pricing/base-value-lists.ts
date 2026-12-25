/**
 * Which white bases the Valuable bases page prices. They come from the loot
 * filter picked in the game: NeverSink's filters name them in the rules that
 * give them their look ("$type->exotic->exceptional",
 * "$type->endgame->normalcraft->economy"). A filter without such rules gets
 * NeverSink's own lists, at the end of this file.
 */
import { findBase } from '../filter/chase-bases';
import { blocks, findLine, type FilterBlock, type FilterDocument } from '../filter/document';
import { readStyle, rgbaToCss } from '../filter/style';
import { checkKey, type BaseCheck, type BaseLook } from './base-values';
import { usefulItemLevel } from './item-level';

const EXCEPTIONAL_TYPE = 'exotic->exceptional';
const ECONOMY_TYPE = 'endgame->normalcraft->economy';
/** Classes with no quality or sockets to be Exceptional with (a Primed Quiver over 20%: none listed, Dec 23 2026). */
const NEVER_EXCEPTIONAL = /^(Quivers|Rings|Amulets|Belts|Jewels|Charms|.*Flasks)$/i;
/** The highest mod level in 1.0: past it, item level adds nothing. */
const TOP_LEVEL = 82;

const atLeast = (block: FilterBlock, keyword: string): number | undefined => {
  const line = findLine(block, keyword);
  const value = Number(line?.values[0]);
  return line && (line.operator === '>=' || line.operator === '>') && Number.isFinite(value) ? value + (line.operator === '>' ? 1 : 0) : undefined;
};

/** The bases a rule names; empty for one that names none or says which it is not for. */
function namedBases(block: FilterBlock): string[] {
  const line = findLine(block, 'BaseType');
  return line && line.operator !== '!' && line.operator !== '!=' ? line.values : [];
}

function lookOf(block: FilterBlock): BaseLook {
  const style = readStyle(block);
  const look: BaseLook = {
    text: rgbaToCss(style.textColor, 'rgb(200, 200, 200)'),
    background: rgbaToCss(style.backgroundColor, 'rgba(0, 0, 0, 0.9)'),
  };
  if (style.borderColor) look.border = rgbaToCss(style.borderColor, 'transparent');
  return look;
}

/** The item level a base's best mods need: 82, less for a few kinds. */
function topLevel(base: string, itemClass: string): number {
  const cap = usefulItemLevel({ itemClass, baseType: base } as Parameters<typeof usefulItemLevel>[0]);
  return Math.min(TOP_LEVEL, cap ?? TOP_LEVEL);
}

class CheckList {
  private readonly byKey = new Map<string, BaseCheck>();

  /** Adds a base, or its item levels to the one already there. The first look given stays. */
  add(check: BaseCheck): void {
    const key = checkKey(check);
    const seen = this.byKey.get(key);
    if (!seen) {
      this.byKey.set(key, { ...check, levels: [...check.levels] });
      return;
    }
    seen.levels = [...new Set([...seen.levels, ...check.levels])].sort((a, b) => b - a);
    // Two rules, two bars: the lower one takes in both.
    if (check.min !== undefined && seen.min !== undefined) seen.min = Math.min(seen.min, check.min);
    seen.look ??= check.look;
  }

  /** The bases with an extra socket the filter leaves out though they sell; `look` is what its rules show them as. */
  addOthers(look: (itemClass: string, sockets: number) => BaseLook | undefined): void {
    for (const name of OTHER_BASES) {
      const gear = findBase(name);
      if (!gear || this.byKey.has(checkKey({ kind: 'sockets', base: name }))) continue;
      const min = THREE_SOCKETS.has(gear.itemClass) ? 3 : 2;
      const check: BaseCheck = { base: name, itemClass: gear.itemClass, kind: 'sockets', min, levels: [topLevel(name, gear.itemClass), 0], unlisted: true };
      const shown = look(gear.itemClass, min);
      if (shown) check.look = shown;
      this.add(check);
    }
  }

  /** The known sellers first, so a first run prices what matters early. */
  get list(): BaseCheck[] {
    const rank = (c: BaseCheck): number => (c.kind === 'sockets' && SELL_WELL.has(c.base) ? 0 : 1);
    return [...this.byKey.values()].sort((a, b) => rank(a) - rank(b));
  }
}

/**
 * The bases the filter's own rules call valuable. Rules switched off by the
 * filter's strictness count too: what a base is worth doesn't depend on
 * whether it is shown. The rules for bases worth an Orb of Chance ("chancing")
 * are left out: those bases are common (a 3-socket Heavy Bow asked 1 chaos,
 * Dec 23 2026).
 */
export function basesFromFilter(doc: FilterDocument): BaseCheck[] {
  const checks = new CheckList();
  /** Its rules for any other base with extra sockets, by item class. */
  const anyBase: { sockets: number; classes?: string[]; look: BaseLook }[] = [];
  for (const block of blocks(doc)) {
    const names = namedBases(block);
    if (!names.length) {
      const sockets = block.type === EXCEPTIONAL_TYPE ? atLeast(block, 'Sockets') : undefined;
      if (sockets !== undefined) anyBase.push({ sockets, classes: findLine(block, 'Class')?.values, look: lookOf(block) });
      continue;
    }
    if (block.type === EXCEPTIONAL_TYPE && !block.tier?.startsWith('chancing')) {
      const sockets = atLeast(block, 'Sockets');
      const quality = atLeast(block, 'Quality');
      const min = sockets ?? quality;
      if (min === undefined) continue;
      const classes = findLine(block, 'Class')?.values;
      for (const name of names) {
        const gear = findBase(name);
        if (!gear || NEVER_EXCEPTIONAL.test(gear.itemClass)) continue;
        // One list of bases is shared by the 3-socket and the 2-socket rule; the class says whose it is.
        if (classes && !classes.includes(gear.itemClass)) continue;
        checks.add({
          base: gear.name,
          itemClass: gear.itemClass,
          kind: sockets !== undefined ? 'sockets' : 'quality',
          min,
          levels: [topLevel(gear.name, gear.itemClass), 0],
          look: lookOf(block),
        });
      }
    } else if (block.type === ECONOMY_TYPE) {
      const level = atLeast(block, 'ItemLevel') ?? 0;
      for (const name of names) {
        checks.add({ base: name, itemClass: findBase(name)?.itemClass ?? (/\bCharm$/.test(name) ? 'Charms' : ''), kind: 'plain', levels: [level], look: lookOf(block) });
      }
    }
  }
  if (checks.list.length) {
    checks.addOthers((itemClass, sockets) => anyBase.find((r) => sockets >= r.sockets && (!r.classes || r.classes.includes(itemClass)))?.look);
  }
  return checks.list;
}

/** NeverSink's lists as they were on Dec 23 2026, for a filter that has no such rules. */
export function defaultBases(): BaseCheck[] {
  const checks = new CheckList();
  for (const name of EXCEPTIONAL_BASES) {
    const gear = findBase(name);
    if (!gear || NEVER_EXCEPTIONAL.test(gear.itemClass)) continue;
    const { itemClass } = gear;
    const levels = [topLevel(name, itemClass), 0];
    checks.add({ base: name, itemClass, kind: 'sockets', min: THREE_SOCKETS.has(itemClass) ? 3 : 2, levels });
    checks.add({ base: name, itemClass, kind: 'quality', min: 27, levels });
  }
  for (const [level, names] of ECONOMY_BASES) {
    for (const name of names) checks.add({ base: name, itemClass: findBase(name)?.itemClass ?? 'Charms', kind: 'plain', levels: [level] });
  }
  checks.addOthers(() => undefined);
  return checks.list;
}

/** Classes that normally take two augment sockets, so an Exceptional one has three (NeverSink's own rule). */
const THREE_SOCKETS = new Set(['Body Armours', 'Bows', 'Crossbows', 'Quarterstaves', 'Staves', 'Talismans', 'Traps', 'Two Hand Maces', 'Two Hand Swords']);

/**
 * Bases with an extra socket that NeverSink's list leaves out though they went
 * for half a divine or more at item level 82 when each was priced (Dec 23 2026).
 * That took in the bases needing level 70 or more (weapons 75), the wands,
 * staves and sceptres, and the boots and gloves from level 65.
 */
const OTHER_BASES: readonly string[] = [
  'Abyssal Cuirass', 'Assassin Garb', 'Attuned Wand', 'Bound Sandals', 'Bulwark Greaves', 'Charmed Shoes',
  'Chronal Sceptre', 'Clasped Sceptre', 'Dragonscale Boots', 'Elegant Wraps', 'Extravagant Crossbow',
  'Fanatic Bow', 'Feathered Raiment', 'Fortified Hammer', 'Frigid Wand', 'Grim Gloves', 'Guardian Bow',
  'Holy Longsword', 'Kamasan Tiara', 'Khanda', 'Knightly Mitts', 'Luxurious Slippers', 'Opulent Gloves',
  'Ornate Greaves', 'Ornate Knife', 'Ornate Mitts', 'Ornate Plate', 'Paragon Greathelm', 'Plate Piercer',
  'Quickslip Shoes', 'Sandsworn Sandals', 'Sorcerous Tiara', 'Spectral Kris', 'Vaal Gloves', 'Vaal Greaves',
  'Vaal Mitts', 'Vaal Wraps', 'War Wraps', 'Warbow',
];

/** Those that went for 2 divine or more with an extra socket at item level 82 that day, for the order of a first run. */
const SELL_WELL: ReadonlySet<string> = new Set([
  'Abyssal Cuirass', 'Ancestral Tiara', 'Assassin Garb', 'Blacksteel Sabatons', 'Bound Sandals',
  'Bulwark Greaves', 'Chronal Sceptre', 'Crescent Dagger', 'Daggerfoot Shoes', 'Drakeskin Boots',
  'Dueling Wand', 'Extravagant Crossbow', 'Feathered Raiment', 'Holy Longsword', 'Imperial Greathelm',
  'Kamasan Tiara', 'Luxurious Slippers', 'Massive Greathammer', 'Massive Mitts', 'Obliterator Bow',
  'Ornate Greaves', 'Ornate Knife', 'Plate Piercer', 'Quickslip Shoes', 'Rattling Sceptre', 'Sandsworn Sandals',
  'Secured Wraps', 'Sekhema Sandals', 'Sinister Quarterstaff', 'Sirenscale Gloves', 'Slipstrike Vest',
  'Spectral Kris', 'Storm Dagger', 'Tasalian Greaves', 'Vaal Gloves', 'Vaal Greaves', 'Vaal Mitts', 'Vile Robe',
  'Warlord Cuirass', 'Warmonger Bow',
]);

// ---------------------------------------------------------------------------
// NeverSink's lists, from the filter as downloaded on Dec 17 2026

/** Exceptional ones worth picking up ("$type->exotic->exceptional", its top tier). */
const EXCEPTIONAL_BASES: readonly string[] = [
  'Adherent Cuffs', 'Akoyan Spear', 'Alpha Talisman', 'Ancestral Sword', 'Ancestral Tiara',
  'Balanced Longsword', 'Blacksteel Crest Shield', 'Blacksteel Gauntlets', 'Blacksteel Sabatons',
  'Bolting Quarterstaff', 'Chiming Staff', 'Conjurer Mantle', 'Corsair Coat', 'Crescent Dagger',
  'Cryptic Crown', 'Cryptic Leggings', 'Daggerfoot Shoes', 'Dastard Armour', 'Death Mail', 'Desert Buckler',
  'Desolate Crossbow', 'Drakeskin Boots', 'Dueling Wand', "Falconer's Jacket", 'Fanatic Greathammer',
  'Flying Spear', 'Freebooter Cap', 'Galvanic Wand', 'Gemini Bow', 'Gladiatorial Helm', 'Golden Targe',
  'Grinning Mask', 'Imperial Greathelm', 'Imperial Sword', 'Jade Talisman', 'Maji Talisman', 'Marauding Mace',
  'Massive Greathammer', 'Massive Mitts', 'Mechanised Trap', 'Messer', 'Obliterator Bow', 'Omen Sceptre',
  'Paralysing Staff', 'Polished Bracers', 'Primed Quiver', 'Rattling Sceptre', 'Razor Quarterstaff',
  'Ritual Dagger', 'Secured Wraps', 'Sekhema Sandals', 'Siege Crossbow', 'Sinister Quarterstaff',
  'Sirenscale Gloves', 'Skullcrusher Quarterstaff', 'Sleek Jacket', 'Slipstrike Vest', 'Soldier Cuirass',
  'Storm Dagger', 'Tasalian Focus', 'Tasalian Greaves', 'Tawhoan Tower Shield', 'Trarthan Cannon',
  'Tyrant Blade', 'Vile Robe', 'Voltaic Trap', 'Warlord Cuirass', 'Warmonger Bow', 'Withered Wand',
  'Wolfskin Mantle',
];

/** Plain ones, from an item level up ("$type->endgame->normalcraft->economy"). */
const ECONOMY_BASES: readonly (readonly [level: number, names: readonly string[]])[] = [
  [
    82,
    [
      'Ancestral Tiara', 'Dousing Charm', 'Gold Amulet', 'Gold Ring', 'Prismatic Ring', 'Sekhema Sandals',
      'Sinister Quarterstaff', 'Sirenscale Gloves', 'Solar Amulet', 'Staunching Charm', 'Stone Charm', 'Unset Ring',
      'Vile Robe', 'Visceral Quiver', 'Akoyan Spear', 'Antidote Charm', 'Daggerfoot Shoes', 'Dueling Wand',
      'Flowing Raiment', 'Flying Spear', 'Gemini Crossbow', 'Golden Charm', 'Lapis Amulet', 'Obliterator Bow',
      'Paralysing Staff', 'Plate Belt', 'Polished Bracers', 'Sacred Focus', 'Sleek Jacket', 'Soaring Spear',
      'Stellar Amulet', 'Thawing Charm', 'Topaz Ring', 'Warmonger Bow',
    ],
  ],
  [
    81,
    [
      'Ancestral Tiara', 'Gold Amulet', 'Gold Ring', 'Golden Charm', 'Ruby Charm', 'Sacred Focus',
      'Sinister Quarterstaff', 'Solar Amulet', 'Stone Charm', 'Thawing Charm', 'Vile Robe',
    ],
  ],
  [
    79,
    [
      'Golden Charm', 'Sacred Focus',
    ],
  ],
];
