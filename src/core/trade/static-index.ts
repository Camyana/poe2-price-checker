import type { TradeItemGroup, TradeStaticGroup } from './types';

/**
 * Lookups built from /data/static (exchangeable items such as currency,
 * runes, omens) and /data/items (every base type and unique).
 */
export class StaticIndex {
  private readonly idByName = new Map<string, string>();
  private readonly nameById = new Map<string, string>();
  private readonly imageById = new Map<string, string>();
  private readonly groupById = new Map<string, string>();

  constructor(groups: TradeStaticGroup[]) {
    for (const group of groups) {
      for (const entry of group.entries) {
        if (!entry.id || !entry.text) continue;
        if (entry.id !== 'sep' && !this.groupById.has(entry.id)) this.groupById.set(entry.id, group.id);
        const key = entry.text.toLowerCase();
        if (!this.idByName.has(key)) this.idByName.set(key, entry.id);
        if (!this.nameById.has(entry.id)) this.nameById.set(entry.id, entry.text);
        if (entry.image && !this.imageById.has(entry.id)) this.imageById.set(entry.id, entry.image);
      }
    }
  }

  /** Every exchange item name, e.g. "Exalted Orb". */
  names(): string[] {
    return [...this.nameById.values()];
  }

  /** "Exalted Orb" -> "exalted" */
  idFor(name: string): string | undefined {
    return this.idByName.get(name.toLowerCase());
  }

  /** Item art path for an exchange id, as the API gives it (often site-relative). */
  imageFor(id: string): string | undefined {
    return this.imageById.get(id);
  }

  /** "exalted" -> "Currency": the group the item is listed under. */
  groupFor(id: string): string | undefined {
    return this.groupById.get(id);
  }

  /** "exalted" -> "Exalted Orb" */
  nameFor(id: string): string | undefined {
    return this.nameById.get(id);
  }
}

export class BaseTypeIndex {
  private readonly types: string[];
  /** Unique names by base type, in the trade site's order. */
  private readonly uniques = new Map<string, string[]>();
  /** Gem names by lower case, as the trade site spells them ("Fragments Of The Past"). */
  private readonly gems = new Map<string, string>();

  constructor(groups: TradeItemGroup[]) {
    const set = new Set<string>();
    for (const group of groups) {
      for (const entry of group.entries) {
        if (!entry.type) continue;
        set.add(entry.type);
        if (group.id === 'gem' && !this.gems.has(entry.type.toLowerCase())) this.gems.set(entry.type.toLowerCase(), entry.type);
        if (entry.flags?.unique && entry.name) {
          const names = this.uniques.get(entry.type) ?? [];
          // Legacy and alternate versions share a name: one choice each.
          if (!names.includes(entry.name)) names.push(entry.name);
          this.uniques.set(entry.type, names);
        }
      }
    }
    // Longest first, so "Ultimate Life Flask" wins over "Life Flask".
    this.types = [...set].sort((a, b) => b.length - a.length);
  }

  /** Finds the base type inside a magic item's name. */
  resolve(magicName: string): string | undefined {
    return this.types.find((t) => magicName.includes(t));
  }

  /** Every skill, support and spirit gem the trade site lists. */
  gemNames(): string[] {
    return [...this.gems.values()];
  }

  /** "fragments of the past" -> "Fragments Of The Past"; undefined when it isn't a gem. */
  gemFor(name: string): string | undefined {
    return this.gems.get(name.toLowerCase());
  }

  /**
   * The uniques that use a base type, e.g. both unique Shortswords: an
   * unidentified unique could be any of them.
   */
  uniquesFor(baseType: string): string[] {
    return [...(this.uniques.get(baseType) ?? [])];
  }
}
