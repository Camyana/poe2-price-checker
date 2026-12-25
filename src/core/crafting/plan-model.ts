/**
 * What the route finder (plan.ts) knows about an item.
 *
 * An item has far too many possible sets of modifiers to weigh up one by one,
 * so it is boiled down to what matters for the goal: every modifier becomes a
 * kind, "wanted stat 2, good enough", "in the way of wanted stat 2" (a lower
 * tier, or another modifier of its group) or "something else, prefix". A state
 * is the item's rarity, the kinds on it, and which of the runes the goal needs
 * are in its sockets.
 *
 * The chances come from the same pools and rules as a click in the simulator,
 * averaged over which modifier a "something else" is. That average is the one
 * shortcut taken here; plan-run.ts plays the finished route through the real
 * simulator, which shows what it costs in accuracy (test/craft-plan.test.ts).
 */
import { affixLimits } from './item';
import { essenceMods, modKey, withRunes } from './pools';
import { EXTRA_CRAFTED, EXTRA_SUFFIX, runesNeeded, runesOn } from './runes';
import type { Affix, CraftItem, CraftMod, CraftRarity, Family, ItemPool, Side } from './types';

/** One stat the player wants: any of these modifiers will do. */
export interface PlanTarget {
  mods: CraftMod[];
}

/** A tier, or any better one, of its stat. Essences that give the same stat count too. */
export function targetFrom(pool: ItemPool, worst: CraftMod): PlanTarget {
  const key = modKey(worst);
  const same = [...pool.mods.map((m) => m.mod), ...essenceMods(pool).map(([, m]) => m), ...pool.desecrated, ...[...pool.runes.values()].flat().map((m) => m.mod)].filter((m) => modKey(m) === key && m.level >= worst.level);
  return { mods: [...new Set([worst, ...same])] };
}

export interface Kind {
  side: Side;
  /** The wanted stat it is, or -1. */
  hit: number;
  /** Wanted stats that can't be added while it's there. */
  blocks: number[];
  /** Ordinary modifiers of this kind, with their share of the kind's weight. */
  mods: { mod: CraftMod; share: number }[];
}

export const CRAFTED = 1;
export const DESECRATED = 2;
export const FRACTURED = 4;
/** A modifier in a state: its kind and flags in one number. */
export const codeOf = (kind: number, flags = 0) => kind * 8 + flags;
export const kindOf = (code: number) => code >> 3;
export const flagsOf = (code: number) => code & 7;

export const byNumber = (a: number, b: number) => a - b;
const RARITY = { Normal: 0, Magic: 1, Rare: 2 } as const;
/** Tells items apart: a number as long as one can hold them exactly, else text. */
export type StateKey = number | string;

/** Several small numbers as one, each below `base` - 1. */
const pack = (list: readonly number[], base: number): number => {
  let key = 0;
  for (const n of list) key = key * base + n + 1;
  return key;
};

export interface KindOdds {
  kind: number;
  weight: number;
}

/** How much of each kind can roll from one minimum modifier level up. */
interface LevelTable {
  /** Per kind, the weight of all its modifiers. */
  weight: number[];
  /** lost[a][b]: the weight of kind b that can't roll while a kind a modifier is there. */
  lost: number[][];
}

const shares = (a: string[], b: string[]) => a.some((g) => b.includes(g));

export class PlanModel {
  readonly kinds: Kind[] = [];
  /** The runes the wanted stats need, a bit each in a state's `runes`. */
  readonly runes: string[];
  private readonly limits: Record<CraftRarity, Record<Side, number>>;
  /** The bits of the runes that change the limits; 0 when they aren't needed. */
  private readonly roomy: number;
  private readonly crafty: number;
  /** Every wanted stat, once each, as kind numbers. */
  readonly wanted: number[];
  /**
   * Which flags make a difference. A crafted modifier only stops the essences
   * and alloys for Rare items, a desecrated one only matters next to bones;
   * plan-moves.ts takes out the ones none of its moves look at.
   */
  flags = CRAFTED | DESECRATED | FRACTURED;
  private readonly byMod = new Map<CraftMod, number>();
  private readonly tables = new Map<string, LevelTable>();
  private readonly addCache = new Map<string, Map<number, KindOdds[]>>();
  private readonly lowestCache = new Map<number, number[]>();
  /** Too many kinds and places for a number to tell every item apart. */
  private readonly inText: boolean;

  constructor(
    /** Of the base, without a rune. */
    readonly pool: ItemPool,
    /** What every try starts from: a white base, or a blue one with its modifiers. */
    readonly base: CraftItem,
    readonly targets: PlanTarget[],
  ) {
    targets.forEach((t, i) => {
      if (!t.mods.length) throw new Error('A wanted stat has no modifiers.');
      const clash = targets.slice(0, i).find((o) => shares(o.mods[0]!.groups, t.mods[0]!.groups));
      if (clash) throw new Error('Two of the wanted stats can’t be on one item together.');
    });
    const limits = (rarity: CraftRarity) => affixLimits({ ...base, rarity, affixes: [] }, rarity);
    this.limits = { Normal: limits('Normal'), Magic: limits('Magic'), Rare: limits('Rare') };
    this.runes = runesNeeded(
      pool,
      targets.map((t) => t.mods[0]!),
      this.limits.Rare.S,
    );
    const bit = (rune: string) => (this.runes.includes(rune) ? 1 << this.runes.indexOf(rune) : 0);
    this.roomy = bit(EXTRA_SUFFIX);
    this.crafty = bit(EXTRA_CRAFTED);
    // "Something else" comes first, so it always exists.
    this.kind('P', -1, []);
    this.kind('S', -1, []);
    const ordinary = withRunes(pool, this.runes).mods.filter((m) => m.mod.level <= base.itemLevel);
    for (const mod of [...ordinary.map((m) => m.mod), ...essenceMods(pool).map(([, m]) => m), ...pool.desecrated, ...targets.flatMap((t) => t.mods)]) {
      if (mod.side !== '-') this.add(mod);
    }
    for (const { mod, weight } of ordinary) if (mod.side !== '-') this.kinds[this.byMod.get(mod)!]!.mods.push({ mod, share: weight });
    // A kind only essences or bones give: any of its modifiers.
    for (const [mod, k] of this.byMod) {
      const kind = this.kinds[k]!;
      if (!ordinary.some((m) => this.byMod.get(m.mod) === k)) kind.mods.push({ mod, share: 1 });
    }
    for (const kind of this.kinds) {
      const total = kind.mods.reduce((sum, m) => sum + m.share, 0);
      for (const m of kind.mods) m.share /= total;
    }
    this.wanted = targets.map((t) => this.byMod.get(t.mods[0]!)!);
    const places = this.limits.Rare.P + this.limits.Rare.S + (this.roomy ? 1 : 0);
    this.inText = (this.kinds.length * 8 + 1) ** places * 4 * 2 ** this.runes.length > Number.MAX_SAFE_INTEGER;
  }

  // ---------- Runes ----------

  /** Which of the runes it needs an item has. */
  runesOf(item: CraftItem): number {
    const on = runesOn(item);
    return this.runes.reduce((bits, rune, i) => bits | (on.includes(rune) ? 1 << i : 0), 0);
  }

  /** What a real item can roll. */
  poolOf(item: CraftItem): ItemPool {
    return withRunes(this.pool, runesOn(item));
  }

  /** The bit of the rune that another can take the place of, once it has done its work. */
  get replaceable(): number {
    return this.crafty;
  }

  limit(rarity: CraftRarity, side: Side, runes: number): number {
    return this.limits[rarity][side] + (rarity === 'Rare' && side === 'S' && runes & this.roomy ? 1 : 0);
  }

  /** How many crafted modifiers fit. */
  craftedLimit(runes: number): number {
    return runes & this.crafty ? 2 : 1;
  }

  // ---------- Items ----------

  /** (Sorted) modifiers in one. */
  codesKey(codes: readonly number[]): StateKey {
    return this.inText ? codes.join() : pack(codes, this.kinds.length * 8 + 1);
  }

  /** An item in one: its rarity, runes and (sorted) modifiers. */
  stateKey(rarity: CraftRarity, codes: readonly number[], runes: number): StateKey {
    const rest = RARITY[rarity] + 4 * runes;
    return this.inText ? `${rest}|${codes.join()}` : pack(codes, this.kinds.length * 8 + 1) * 4 * 2 ** this.runes.length + rest;
  }

  /** The same for kinds. */
  kindsKey(kinds: readonly number[]): number {
    return pack(kinds, this.kinds.length + 1);
  }

  /** The kind of a modifier; "something else" for one the table doesn't know. */
  kindOfMod(mod: CraftMod | undefined, side: Side): number {
    return (mod && this.byMod.get(mod)) ?? (side === 'P' ? 0 : 1);
  }

  /** The modifiers of a real item, sorted. */
  codesOf(item: CraftItem): number[] {
    return item.affixes.map((a) => this.codeOf(a)).sort(byNumber);
  }

  keyOf(item: CraftItem): StateKey {
    return this.stateKey(item.rarity, this.codesOf(item), this.runesOf(item));
  }

  codeOf(a: Affix): number {
    const flags = (a.crafted ? CRAFTED : 0) | (a.desecrated ? DESECRATED : 0) | (a.fractured ? FRACTURED : 0);
    return codeOf(this.kindOfMod(a.mod, a.side), flags & this.flags);
  }

  sideOf(code: number): Side {
    return this.kinds[kindOf(code)]!.side;
  }

  count(codes: number[], side: Side): number {
    let n = 0;
    for (const c of codes) if (this.sideOf(c) === side) n++;
    return n;
  }

  open(rarity: CraftRarity, codes: number[], runes: number, sides: readonly Side[] = ['P', 'S']): Side[] {
    return sides.filter((side) => this.count(codes, side) < this.limit(rarity, side, runes));
  }

  done(codes: readonly number[]): boolean {
    return this.wanted.every((k) => codes.some((c) => kindOf(c) === k));
  }

  /** How many of the wanted stats are on it. */
  hits(codes: readonly number[]): number {
    return this.wanted.filter((k) => codes.some((c) => kindOf(c) === k)).length;
  }

  /** Whether something that can't be removed keeps a wanted stat off for good. */
  hopeless(codes: readonly number[]): boolean {
    const locked = codes.filter((c) => flagsOf(c) & FRACTURED);
    if (!locked.length) return false;
    const room = { P: this.limit('Rare', 'P', this.roomy), S: this.limit('Rare', 'S', this.roomy) };
    for (const c of locked) {
      const { side, hit, blocks } = this.kinds[kindOf(c)]!;
      if (blocks.length) return true;
      if (hit < 0) room[side]--;
    }
    return (['P', 'S'] as const).some((side) => this.wanted.filter((k) => this.kinds[k]!.side === side).length > room[side]);
  }

  /** The sides that still miss a wanted stat. */
  missing(codes: number[]): Side[] {
    const left = this.wanted.filter((k) => !codes.some((c) => kindOf(c) === k)).map((k) => this.kinds[k]!.side);
    return (['P', 'S'] as const).filter((side) => left.includes(side));
  }

  /** Whether a modifier of this kind could still be added next to the others. */
  fits(codes: number[], kind: number): boolean {
    const { hit, blocks } = this.kinds[kind]!;
    const stats = hit < 0 ? blocks : [hit];
    return !codes.some((c) => stats.some((s) => this.kinds[kindOf(c)]!.hit === s || this.kinds[kindOf(c)]!.blocks.includes(s)));
  }

  /** The weight of each kind that can be added to these sides. */
  weights(codes: number[], sides: readonly Side[], minLevel: number, runes: number): KindOdds[] {
    const present = codes.map(kindOf);
    const rule = `${sides.join('')}${minLevel}|${runes}`;
    let cache = this.addCache.get(rule);
    if (!cache) this.addCache.set(rule, (cache = new Map()));
    const key = this.kindsKey(present);
    const known = cache.get(key);
    if (known) return known;
    const { weight, lost } = this.table(minLevel, runes);
    const out: KindOdds[] = [];
    this.kinds.forEach((kind, k) => {
      if (!sides.includes(kind.side)) return;
      const left = present.reduce((sum, p) => sum - lost[p]![k]!, weight[k]!);
      if (left > weight[k]! * 1e-9) out.push({ kind: k, weight: left });
    });
    cache.set(key, out);
    return out;
  }

  /** Each modifier's chance to be the one with the lowest level (ties are even), by position in `codes`. */
  lowest(codes: number[]): number[] {
    const kinds = codes.map(kindOf);
    const key = this.kindsKey(kinds);
    const known = this.lowestCache.get(key);
    if (known) return known;
    const levels = [...new Set(kinds.flatMap((k) => this.kinds[k]!.mods.map((m) => m.mod.level)))];
    const at = (k: number, fits: (level: number) => boolean) => this.kinds[k]!.mods.reduce((sum, m) => sum + (fits(m.mod.level) ? m.share : 0), 0);
    const out = kinds.map((k, i) =>
      levels.reduce((sum, level) => {
        const here = at(k, (l) => l === level);
        if (!here) return sum;
        // ties[n]: the others are all at least this level, n of them exactly.
        let ties = [1];
        kinds.forEach((other, j) => {
          if (j === i) return;
          const same = at(other, (l) => l === level);
          const above = at(other, (l) => l > level);
          ties = [...ties, 0].map((p, n) => p * above + (ties[n - 1] ?? 0) * same);
        });
        return sum + here * ties.reduce((s, p, n) => s + p / (n + 1), 0);
      }, 0),
    );
    this.lowestCache.set(key, out);
    return out;
  }

  private kind(side: Side, hit: number, blocks: number[]): number {
    const at = this.kinds.findIndex((k) => k.side === side && k.hit === hit && k.blocks.join() === blocks.join());
    if (at >= 0) return at;
    this.kinds.push({ side, hit, blocks, mods: [] });
    return this.kinds.length - 1;
  }

  private add(mod: CraftMod): void {
    if (this.byMod.has(mod)) return;
    const hit = this.targets.findIndex((t) => t.mods.includes(mod));
    const blocks = this.targets.flatMap((t, i) => (i !== hit && shares(t.mods[0]!.groups, mod.groups) ? [i] : []));
    this.byMod.set(mod, this.kind(mod.side as Side, hit, blocks));
  }

  private table(minLevel: number, runes: number): LevelTable {
    const known = this.tables.get(`${minLevel}|${runes}`);
    if (known) return known;
    const { families: stats } = withRunes(
      this.pool,
      this.runes.filter((_, i) => runes & (1 << i)),
    );
    const families = stats.map((family) => ({ family, weight: this.familyWeights(family, minLevel) }));
    const sum = (list: typeof families) => this.kinds.map((_, k) => list.reduce((total, f) => total + (f.weight.get(k) ?? 0), 0));
    // Many modifiers share their groups: work each set of groups out once.
    const byGroups = new Map<string, number[]>();
    const without = (groups: string[]) => {
      const key = groups.join('+');
      let list = byGroups.get(key);
      if (!list) byGroups.set(key, (list = sum(families.filter((f) => f.family.tiers.some((t) => shares(t.mod.groups, groups))))));
      return list;
    };
    const lost = this.kinds.map((kind) => {
      const row = this.kinds.map(() => 0);
      for (const { mod, share } of kind.mods) without(mod.groups).forEach((w, k) => (row[k]! += w * share));
      return row;
    });
    const table = { weight: sum(families), lost };
    this.tables.set(`${minLevel}|${runes}`, table);
    return table;
  }

  /** The same choice of tiers as candidates() in roll.ts. */
  private familyWeights(family: Family, minLevel: number): Map<number, number> {
    const free = family.tiers.filter((t) => t.mod.level <= this.base.itemLevel);
    const high = free.filter((t) => t.mod.level >= minLevel);
    const out = new Map<number, number>();
    for (const t of high.length ? high : free.slice(0, 1)) {
      const k = this.byMod.get(t.mod)!;
      out.set(k, (out.get(k) ?? 0) + t.weight);
    }
    return out;
  }
}
