import { modTemplate } from '../mods/mod-db';
import type { CraftData, CraftMod, Family, ItemPool, PoolMod, Side } from './types';

/** The mod with every number blanked out: tiers of one stat share it. */
export function modKey(mod: Pick<CraftMod, 'side' | 'groups' | 'lines'>): string {
  return `${mod.side}|${mod.groups.join('+')}|${mod.lines.map(modTemplate).join('\n')}`;
}

/** What each kind of item can roll, worked out once per kind. */
export class CraftPools {
  private readonly built = new Map<string, ItemPool>();
  private readonly baseNames: string[];

  constructor(readonly data: CraftData) {
    // Longest first, so "Grand Iron Greaves" wins over "Iron Greaves" inside a magic item's name.
    this.baseNames = Object.keys(data.bases).sort((a, b) => b.length - a.length);
  }

  /** The base in a base type, or inside a magic item's full name. */
  findBase(text: string): { name: string; itemClass: string; pool: string } | undefined {
    const name = this.data.bases[text] ? text : this.baseNames.find((n) => text.includes(n));
    const base = name ? this.data.bases[name] : undefined;
    return base && { name: name!, itemClass: base[0], pool: base[1] };
  }

  has(name: string): boolean {
    return !!this.data.pools[name];
  }

  /** The item class whose items roll from a pool ("Rings" -> "Ring"). */
  classOf(pool: string): string {
    return Object.values(this.data.bases).find(([, p]) => p === pool)?.[0] ?? '';
  }

  pool(name: string): ItemPool {
    const known = this.built.get(name);
    if (known) return known;
    const raw = this.data.pools[name];
    if (!raw) throw new Error(`No modifier pool called ${name}`);
    const at = (i: number) => this.data.mods[i]!;
    const mods: PoolMod[] = raw.pool.map(([i, weight, guess]) => ({ mod: at(i), weight, guess: !!guess }));
    const pool: ItemPool = {
      name,
      mods,
      families: families(mods),
      desecrated: raw.desecrated.map(at),
      bloodforged: raw.bloodforged.map(at),
      corrupted: raw.corrupted.map(at),
      essences: new Map(Object.entries(raw.essences).map(([essence, i]) => [essence, at(i)])),
    };
    this.built.set(name, pool);
    return pool;
  }
}

function families(mods: PoolMod[]): Family[] {
  const byKey = new Map<string, Family>();
  for (const entry of mods) {
    if (entry.mod.side === '-') continue;
    const key = modKey(entry.mod);
    const family = byKey.get(key);
    if (family) family.tiers.push(entry);
    else byKey.set(key, { key, side: entry.mod.side as Side, tiers: [entry] });
  }
  for (const family of byKey.values()) family.tiers.sort((a, b) => b.mod.level - a.mod.level);
  return [...byKey.values()];
}
