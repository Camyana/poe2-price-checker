import type { AffixType, BaseEntry, ModData, ModEntry } from './types';

const RANGE_OR_NUMBER = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)|-?\d+(?:\.\d+)?/g;

/**
 * A mod line with every number and "(min-max)" range replaced by "#", so
 * "+(70-84) to maximum Life" and "+82 to maximum Life" both become
 * "+# to maximum Life".
 */
export function modTemplate(line: string): string {
  return (
    line
      .replace(/(\d),(\d{3})/g, '$1$2')
      .replace(RANGE_OR_NUMBER, '#')
      .replace(/\+#/g, '#')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
      // The mod table says "Level of all Trap Skill Gems" where the game and
      // the trade site say "Level of all Trap Skills".
      .replace(/(level of all [a-z ]+?) skill gems$/, '$1 skills')
  );
}

/** The [min, max] of each number on a data line, in order. */
export function lineRanges(line: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of line.matchAll(RANGE_OR_NUMBER)) {
    if (m[1] !== undefined) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      out.push([Math.min(a, b), Math.max(a, b)]);
    } else {
      const n = Number(m[0]);
      out.push([n, n]);
    }
  }
  return out;
}

/** Fallback tags when a base isn't in the data yet (new bases after a patch). */
const CLASS_TAGS: [RegExp, string[]][] = [
  [/^rings?$/i, ['ring']],
  [/^amulets?$/i, ['amulet']],
  [/^belts?$/i, ['belt']],
  [/^gloves$/i, ['gloves', 'armour']],
  [/^boots$/i, ['boots', 'armour']],
  [/^helmets?$/i, ['helmet', 'armour']],
  [/^body armours?$/i, ['body_armour', 'armour']],
  [/^(\w+ )?shields?$|^targes?$/i, ['shield', 'armour']], // also "Tower Shields", and 1.0's Targes
  [/^foci$|^focus$/i, ['focus', 'armour']],
  [/^quivers?$/i, ['quiver']],
  [/^bows?$/i, ['bow', 'ranged', 'two_hand_weapon', 'weapon']],
  [/^crossbows?$/i, ['crossbow', 'ranged', 'two_hand_weapon', 'weapon']],
  [/^wands?$/i, ['wand', 'onehand']],
  [/^staves$|^staff$/i, ['staff', 'twohand']],
  [/^quarterstaves?$/i, ['warstaff', 'two_hand_weapon', 'weapon']],
  [/^sceptres?$/i, ['sceptre', 'onehand']],
  [/^spears?$/i, ['spear', 'one_hand_weapon', 'weapon']],
  [/^one hand maces?$/i, ['mace', 'one_hand_weapon', 'weapon']],
  [/^two hand maces?$/i, ['mace', 'two_hand_weapon', 'weapon']],
  [/^daggers?$/i, ['dagger', 'one_hand_weapon', 'weapon']],
  [/^claws?$/i, ['claw', 'one_hand_weapon', 'weapon']],
  [/^flails?$/i, ['flail', 'one_hand_weapon', 'weapon']],
  [/^talismans?$/i, ['talisman', 'two_hand_weapon', 'weapon']],
  [/^jewels?$/i, ['jewel']],
];

export interface ResolvedBase {
  name: string;
  base?: BaseEntry;
  tags: Set<string>;
}

export interface ModFamily {
  key: string;
  type: AffixType;
  /** Spawnable tiers, best (highest level) first. */
  tiers: ModEntry[];
}

/** Lookup helpers over the generated mod table. */
export class ModDatabase {
  private readonly byTemplate = new Map<string, ModEntry[]>();
  private readonly baseNames: string[];

  constructor(readonly data: ModData) {
    for (const mod of data.mods) {
      const key = mod.lines.map(modTemplate).join('\n');
      const list = this.byTemplate.get(key);
      if (list) list.push(mod);
      else this.byTemplate.set(key, [mod]);
    }
    // Longest first, so "Advanced Iron Greaves" wins over "Iron Greaves" inside a magic name.
    this.baseNames = Object.keys(data.bases).sort((a, b) => b.length - a.length);
  }

  /** Finds the base for a base type, or inside a magic item's full name. */
  resolveBase(baseType: string, itemClass: string): ResolvedBase {
    let name = baseType;
    let base = this.data.bases[baseType];
    if (!base) {
      const found = this.baseNames.find((n) => baseType.includes(n));
      if (found) {
        name = found;
        base = this.data.bases[found];
      }
    }
    const tags = new Set(base?.tags ?? CLASS_TAGS.find(([re]) => re.test(itemClass))?.[1] ?? []);
    return { name, base, tags };
  }

  /** The spawn weight of a mod on a base: the first weight key the base has. */
  spawnWeight(mod: ModEntry, tags: Set<string>): number {
    for (const [key, weight] of mod.weights) {
      if (key === 'default' || tags.has(key)) return weight;
    }
    return 0;
  }

  /** Mods whose line templates equal these lines' templates (in order). */
  candidates(lines: string[]): ModEntry[] {
    return this.byTemplate.get(lines.map(modTemplate).join('\n')) ?? [];
  }

  /**
   * Every tier of the mod's family that can roll on this base, best first.
   * A family is one group + affix side + stat wording; desecrated-only lord
   * mods are their own one-tier family.
   */
  family(mod: ModEntry, tags: Set<string>): ModFamily {
    const key = `${mod.type}|${mod.group}|${mod.lines.map(modTemplate).join('\n')}`;
    if (mod.desecrated) return { key, type: mod.type, tiers: [mod] };
    const tiers = (this.byTemplate.get(mod.lines.map(modTemplate).join('\n')) ?? []).filter(
      (m) => !m.desecrated && m.type === mod.type && m.group === mod.group && this.spawnWeight(m, tags) > 0,
    );
    if (!tiers.includes(mod)) tiers.push(mod);
    tiers.sort((a, b) => b.level - a.level);
    return { key, type: mod.type, tiers };
  }

  /** Abyss lord (desecrated-only) mods that can roll on this base. */
  lordMods(tags: Set<string>): ModEntry[] {
    return this.data.mods.filter((m) => m.desecrated && this.spawnWeight(m, tags) > 0);
  }
}
