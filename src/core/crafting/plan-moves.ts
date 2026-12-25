/**
 * What can be done to an item in the route finder: every currency, essence,
 * bone, Forgemark, omen and rune of the simulator (actions.ts), as the kinds of
 * modifier it takes off and puts on (plan-model.ts), with what it costs.
 *
 * Left out: the Vaal Orb and sanctifying (they end the craft), Divine Orbs
 * (they change values, not modifiers), Bloodvials, the Mark of the Abyssal
 * Lord, and runes the goal can do without.
 */
import type { AbyssLord } from '../mods/types';
import { boneActions, essenceActions, essenceFlags, forgeActions, omen, ORBS, runeActions, WELL_CHOICES, type CraftAction, type EssenceAction, type EssenceTier, type OmenId } from './actions';
import { byNumber, CRAFTED, codeOf, DESECRATED, flagsOf, FRACTURED, kindOf, type KindOdds, type PlanModel, type StateKey } from './plan-model';
import { magicOnly } from './item';
import type { AddRule } from './roll';
import { ADDS_SOCKET, EXTRA_CRAFTED, EXTRA_SUFFIX, mostSockets, socketsOf } from './runes';
import type { CraftItem, CraftRarity, Side } from './types';

/**
 * A point on the map: an item (a state) with what can be done to it, or a
 * moment of chance on the way to the next one. Many moves share those: a
 * Chaos Orb that took a modifier off goes on like an Exalted Orb on what's
 * left. Points are told apart by their place in PlanMap.points.
 */
export type Point = StatePoint | RollPoint | OfferPoint;

export interface StatePoint {
  kind: 'state';
  rarity: CraftRarity;
  /** Sorted. */
  codes: number[];
  /** Which of the runes the route needs are in it (PlanModel.runes). */
  runes: number;
  key: StateKey;
  done: boolean;
  moves: Move[];
}

/** A random modifier, with where each one leads. */
export interface RollPoint {
  kind: 'roll';
  to: number[];
  chance: number[];
}

/** The Well of Souls: a few modifiers are offered, and the best for the route is taken. */
export interface OfferPoint {
  kind: 'offer';
  /** What taking each kind of modifier leads to. */
  to: number[];
  /** What can be on offer together, as places in `to`. */
  sets: { among: number[]; chance: number }[];
}

export interface Move {
  /** The currency, by its name in game. */
  id: string;
  omens: OmenId[];
  /** For Forgemarks: which modifiers to mark, as codes. */
  marks?: number[];
  cost: number;
  /** What it uses up, omens included. */
  spent: string[];
  to: number[];
  chance: number[];
}

/** What an item is worth in Exalted Orbs; undefined when nobody sells it. */
export type PriceOf = (name: string) => number | undefined;

const BOTH: readonly Side[] = ['P', 'S'];
/** Assumed in actions.ts too (DESECRATED_WEIGHT): how often the Well offers a desecrated-only modifier. */
const DESECRATED_WEIGHT = 1000;

/** Works a move out only once it's known to be affordable. */
type Push = (action: CraftAction, omens: OmenId[], make: () => Pick<Move, 'to' | 'chance' | 'marks'>, spent?: string[]) => void;

const MAKES_RARE = /Regal|Alchemy/;

/** One random modifier being added. */
interface Adding {
  minLevel: number;
  sides?: readonly Side[];
  /** For the added modifiers. */
  flags?: number;
}

/** Where every item that can't make it any more ends up. */
const HOPELESS = -1;

/** Every item the base can turn into, and the moves between them. */
export class PlanMap {
  /** The base itself comes first. */
  points: Point[] = [];
  private readonly states = new Map<StateKey, number>();
  private readonly rolls = new Map<string, Map<StateKey, number>>();

  private readonly orbs: { action: CraftAction; add: AddRule | undefined }[];
  private readonly essences: EssenceAction[];
  private readonly bones: { action: CraftAction; minLevel: number }[];
  private readonly forge: { action: CraftAction; minLevel: number }[];
  /** In the order of the model's runes. */
  private readonly runes: CraftAction[];
  /** Desecrated-only modifiers the Well can offer, per kind and lord. */
  private readonly desecrated: { kind: number; lord: AbyssLord | undefined; count: number }[] = [];
  private above = 0;
  private budget = 0;

  constructor(
    readonly model: PlanModel,
    private readonly price: PriceOf,
  ) {
    const { pool, base } = model;
    const usable = (a: CraftAction) => Number.isFinite(this.priceOf(a.id));
    // One unknown modifier is enough for the currencies to tell which rule they follow.
    const sample: CraftItem = { ...base, rarity: 'Rare', affixes: [{ side: 'P', values: [] }] };
    const omens = new Set<OmenId>();
    this.orbs = ORBS.filter((a) => usable(a) && !(magicOnly(base) && MAKES_RARE.test(a.id)))
      .map((action) => ({ action, add: action.scenarios?.({ pool, item: sample, omens })[0]?.add }))
      .filter(({ add }) => (add?.minLevel ?? 0) <= base.itemLevel);
    this.essences = essenceActions(pool).filter((e) => usable(e) && e.mod.level <= base.itemLevel && e.mods.some((mod) => model.kinds[model.kindOfMod(mod, 'P')]!.hit >= 0));
    // What a bone or a Forgemark leaves on the item says from which level its modifier will be.
    const pendingLevel = (a: CraftAction) => a.apply!({ pool, item: sample, omens }, Math.random, sample.affixes[0]).item.affixes.find((m) => m.pending)!.pending!.minLevel;
    const works = (a: CraftAction) => usable(a) && !a.check({ pool, item: sample, omens });
    this.bones = boneActions(base.itemClass).filter(works).map((action) => ({ action, minLevel: pendingLevel(action) }));
    this.forge = forgeActions(pool, base.itemClass)
      .filter((a) => a.target && !a.id.startsWith('Bloodvial') && works(a))
      .map((action) => ({ action, minLevel: pendingLevel(action) }))
      .filter(({ minLevel }) => minLevel <= base.itemLevel);
    const runes = runeActions(pool, base);
    this.runes = model.runes.map((id) => {
      const rune = runes.find((r) => r.id === id);
      if (!rune) throw new Error(`${id} doesn’t work on this item.`);
      return rune;
    });
    for (const mod of pool.desecrated) {
      if (mod.level > base.itemLevel || mod.side === '-') continue;
      const kind = model.kindOfMod(mod, mod.side);
      const known = this.desecrated.find((d) => d.kind === kind && d.lord === mod.lord);
      if (known) known.count++;
      else this.desecrated.push({ kind, lord: mod.lord, count: 1 });
    }
  }

  /** How many different items it knows. */
  get size(): number {
    return this.states.size;
  }

  private readonly priceOf = (name: string) => this.price(name) ?? Infinity;

  /**
   * Lets in the moves up to a cost, with the items they lead to. Dearer
   * currencies can make a flag matter that didn't before: then the map starts
   * afresh. Returns whether it only grew.
   */
  grow(budget: number, onProgress: (states: number) => void): boolean {
    const within = (a: CraftAction) => this.priceOf(a.id) <= budget;
    const crafted = this.essences.some((e) => onRare(e.essence) && within(e));
    const flags = FRACTURED | (crafted ? CRAFTED : 0) | (this.bones.some((b) => within(b.action)) ? DESECRATED : 0);
    const same = flags === this.model.flags && this.points.length > 0;
    if (!same) {
      this.points = [];
      this.states.clear();
      this.rolls.clear();
      this.budget = 0;
      this.model.flags = flags;
      this.state(this.model.base.rarity, this.model.codesOf(this.model.base), this.model.runesOf(this.model.base));
    }
    this.above = this.budget;
    this.budget = budget;
    const known = this.points.length;
    for (let i = 0; i < this.points.length; i++) {
      const point = this.points[i]!;
      if (point.kind !== 'state' || point.done || point.key === HOPELESS) continue;
      this.addMoves(point, i < known && this.above > 0);
      if (i % 200 === 0) onProgress(this.states.size);
    }
    return same;
  }

  /** What can be done to an item: everything, or for one seen before only what the budget lets in now. */
  private addMoves(state: StatePoint, onlyNew: boolean): void {
    const push: Push = (action, omens, make, spent = [action.id, ...omens.map((o) => omen(o).id)]) => {
      const cost = spent.reduce((sum, name) => sum + this.priceOf(name), 0);
      if (cost > this.budget || (onlyNew && cost <= this.above)) return;
      const made = make();
      if (made.to.length) state.moves.push({ id: action.id, omens, cost, spent, ...made });
    };
    for (const orb of this.orbs) this.orbMoves(orb.action, orb.add, state, push);
    if (state.rarity !== 'Normal') {
      for (const e of this.essences) this.essenceMoves(e, state, push);
      for (const f of this.forge) this.forgeMoves(f.action, f.minLevel, state, push);
    }
    if (state.rarity === 'Rare') for (const b of this.bones) this.boneMoves(b.action, b.minLevel, state, push);
    this.runeMoves(state, push);
  }

  // ---------- Steps ----------

  private point(point: Point): number {
    return this.points.push(point) - 1;
  }

  private state(rarity: CraftRarity, codes: readonly number[], runes: number): number {
    const hopeless = this.model.hopeless(codes);
    const sorted = [...codes].sort(byNumber);
    const key = hopeless ? HOPELESS : this.model.stateKey(rarity, sorted, runes);
    let at = this.states.get(key);
    if (at === undefined) {
      at = this.point({ kind: 'state', rarity, codes: sorted, runes, key, done: !hopeless && this.model.done(sorted), moves: [] });
      this.states.set(key, at);
    }
    return at;
  }

  /** A moment of chance, made once for each rule and set of modifiers. */
  private shared(rule: string, codes: readonly number[], make: () => number): number {
    let known = this.rolls.get(rule);
    if (!known) this.rolls.set(rule, (known = new Map()));
    const key = this.model.codesKey(codes);
    let at = known.get(key);
    if (at === undefined) known.set(key, (at = make()));
    return at;
  }

  /** Adds modifiers one after another, like addMods() in roll.ts. */
  private roll(rarity: CraftRarity, codes: readonly number[], runes: number, adds: Adding[]): number {
    const [first, ...later] = adds;
    if (!first) return this.state(rarity, codes, runes);
    const { minLevel, sides, flags = 0 } = first;
    const sorted = [...codes].sort(byNumber);
    const rule = `${rarity}${runes}` + adds.map((a) => `|${a.sides?.join('') ?? ''}${a.minLevel}:${a.flags ?? 0}`).join('');
    return this.shared(rule, sorted, () => {
      const odds = this.model.weights(sorted, this.model.open(rarity, sorted, runes, sides), minLevel, runes);
      if (!odds.length) return this.roll(rarity, sorted, runes, later);
      const total = odds.reduce((sum, o) => sum + o.weight, 0);
      const to = odds.map(({ kind }) => this.roll(rarity, [...sorted, codeOf(kind, flags)], runes, later));
      return this.point({ kind: 'roll', to, chance: odds.map((o) => o.weight / total) });
    });
  }

  /** What a random removal can take, each with its chance; equal modifiers are counted together. */
  private removals(codes: number[], fits: (code: number) => boolean, lowest = false): { rest: number[]; chance: number }[] {
    const loose = codes.filter((c) => !(flagsOf(c) & FRACTURED) && fits(c));
    const chances = lowest ? this.model.lowest(loose) : loose.map(() => 1 / loose.length);
    const out = new Map<number, { rest: number[]; chance: number }>();
    loose.forEach((code, i) => {
      const known = out.get(code);
      if (known) known.chance += chances[i]!;
      else out.set(code, { rest: without(codes, code), chance: chances[i]! });
    });
    return [...out.values()].filter((r) => r.chance > 0);
  }

  // ---------- Orbs ----------

  private orbMoves(action: CraftAction, add: AddRule | undefined, state: StatePoint, push: Push): void {
    const { rarity, codes, runes } = state;
    const { model } = this;
    const minLevel = add?.minLevel ?? 0;
    const adds = (to: CraftRarity, omens: OmenId[] = [], count = 1, sides?: Side[], from = codes) =>
      push(action, omens, () => ({ to: [this.roll(to, from, runes, Array.from({ length: count }, () => ({ minLevel, sides })))], chance: [1] }));
    switch (action.label) {
      case 'Transmute':
        if (rarity === 'Normal') adds('Magic');
        return;
      case 'Augment':
        if (rarity === 'Magic' && model.open('Magic', codes, runes).length) adds('Magic');
        return;
      case 'Regal':
        if (rarity === 'Magic') adds('Rare');
        return;
      case 'Alchemy': {
        if (rarity === 'Rare') return;
        const kept = codes.filter((c) => flagsOf(c) & FRACTURED);
        adds('Rare', [], add!.count - kept.length, undefined, kept);
        return;
      }
      case 'Exalt': {
        if (rarity !== 'Rare') return;
        const open = model.open('Rare', codes, runes);
        const room = open.reduce((sum, side) => sum + model.limit('Rare', side, runes) - model.count(codes, side), 0);
        const missing = model.missing(codes);
        for (const [omens, side] of this.sided(open, 'exaltPrefix', 'exaltSuffix')) {
          // An omen towards a side with nothing left to find.
          if (side && !missing.includes(side)) continue;
          const sides = side && [side];
          adds('Rare', omens, 1, sides);
          if (room > 1) adds('Rare', [...omens, 'exaltTwo'], 2, sides);
        }
        return;
      }
      case 'Chaos': {
        if (rarity !== 'Rare') return;
        for (const [omens, side] of this.sided(this.loose(codes), 'chaosPrefix', 'chaosSuffix')) {
          for (const lowest of [false, true]) {
            push(action, lowest ? [...omens, 'chaosLowest'] : omens, () =>
              this.after(this.removals(codes, (c) => !side || model.sideOf(c) === side, lowest), (rest) => this.roll('Rare', rest, runes, [{ minLevel }])),
            );
          }
        }
        return;
      }
      case 'Annul': {
        if (rarity === 'Normal') return;
        const take = (omens: OmenId[], fits: (code: number) => boolean) =>
          push(action, omens, () => this.after(this.removals(codes, fits), (rest) => this.state(rarity, rest, runes)));
        for (const [omens, side] of this.sided(this.loose(codes), 'annulPrefix', 'annulSuffix')) take(omens, (c) => !side || model.sideOf(c) === side);
        if (codes.length > 1 && codes.some((c) => flagsOf(c) & DESECRATED)) take(['annulDesecrated'], (c) => !!(flagsOf(c) & DESECRATED));
        return;
      }
      case 'Fracture': {
        const free = codes.filter((c) => !(flagsOf(c) & DESECRATED));
        if (rarity !== 'Rare' || free.length < FRACTURE_NEEDS || codes.some((c) => flagsOf(c) & FRACTURED)) return;
        push(action, [], () => ({
          to: free.map((c) => this.state('Rare', [...without(codes, c), c | FRACTURED], runes)),
          chance: free.map(() => 1 / free.length),
        }));
      }
    }
  }

  private after(removals: { rest: number[]; chance: number }[], next: (rest: number[]) => number): Pick<Move, 'to' | 'chance'> {
    return { to: removals.map((r) => next(r.rest)), chance: removals.map((r) => r.chance) };
  }

  /** The sides with a modifier that can still be removed. */
  private loose(codes: number[]): Side[] {
    return BOTH.filter((side) => codes.some((c) => !(flagsOf(c) & FRACTURED) && this.model.sideOf(c) === side));
  }

  /** The plain currency, and with its prefix and suffix omens where they'd change something. */
  private sided(sides: Side[], prefix: OmenId, suffix: OmenId): [OmenId[], Side?][] {
    return sides.length === 2 ? [[[]], [[prefix], 'P'], [[suffix], 'S']] : sides.length ? [[[]]] : [];
  }

  // ---------- Essences ----------

  private essenceMoves(essence: EssenceAction, { rarity, codes, runes }: StatePoint, push: Push): void {
    const { model } = this;
    const swaps = onRare(essence.essence);
    const kinds = essence.mods.map((mod) => model.kindOfMod(mod, mod.side as Side)).filter((kind) => model.fits(codes, kind));
    const crafts = codes.filter((c) => flagsOf(c) & CRAFTED).length;
    if (rarity !== (swaps ? 'Rare' : 'Magic') || crafts >= model.craftedLimit(runes) || !kinds.length) return;
    const { crafted, fractured } = essenceFlags(essence.id);
    const flags = ((crafted ? CRAFTED : 0) | (fractured ? FRACTURED : 0)) & model.flags;
    const add = (rest: number[], chance: number) => kinds.map((kind) => ({ to: this.state('Rare', [...rest, codeOf(kind, flags)], runes), chance: chance / kinds.length }));
    const move = (ways: { to: number; chance: number }[]) => ({ to: ways.map((w) => w.to), chance: ways.map((w) => w.chance) });
    if (!swaps) return push(essence, [], () => move(add(codes, 1)));
    // With its own side full, only a modifier of that side can make room.
    const { side } = model.kinds[kinds[0]!]!;
    const full = !model.open('Rare', codes, runes, [side]).length;
    for (const [omens, only] of this.sided(this.loose(codes), 'essencePrefix', 'essenceSuffix')) {
      push(essence, omens, () =>
        move(this.removals(codes, (c) => (!only || model.sideOf(c) === only) && (!full || model.sideOf(c) === side)).flatMap(({ rest, chance }) => add(rest, chance))),
      );
    }
  }

  // ---------- Bones ----------

  private boneMoves(action: CraftAction, minLevel: number, { codes, runes }: StatePoint, push: Push): void {
    const { model } = this;
    if (codes.some((c) => flagsOf(c) & DESECRATED)) return;
    const loose = this.loose(codes);
    /** Where it can go without removing anything, else where it can clear a place. */
    const sidesFor = (allowed: readonly Side[]) => {
      const open = model.open('Rare', codes, runes, allowed);
      return { open: open.length > 0, sides: open.length ? open : allowed.filter((s) => loose.includes(s)) };
    };
    const missing = model.missing(codes);
    // Only a lord whose own modifier is wanted.
    const lords = action.omens?.includes('boneUlaman')
      ? this.desecrated.filter((d) => d.lord && missing.includes(model.kinds[d.kind]!.side) && model.fits(codes, d.kind) && model.kinds[d.kind]!.hit >= 0).map((d) => d.lord!)
      : [];
    const plain = sidesFor(BOTH);
    for (const [omens, allowed] of [[[], BOTH], [['bonePrefix'], ['P']], [['boneSuffix'], ['S']]] as [OmenId[], readonly Side[]][]) {
      const { open, sides } = sidesFor(allowed);
      if (!sides.length || (omens.length && (!missing.includes(allowed[0]!) || (plain.sides.length === 1 && plain.sides[0] === sides[0])))) continue;
      for (const lord of [undefined, ...new Set(lords)]) {
        push(action, lord ? [...omens, LORD_OMEN[lord]] : omens, () => {
          const parts = sides.map((side) =>
            this.after(open ? [{ rest: codes, chance: 1 }] : this.removals(codes, (c) => model.sideOf(c) === side), (rest) => this.offer(rest, runes, side, minLevel, lord)),
          );
          return { to: parts.flatMap((p) => p.to), chance: parts.flatMap((p) => p.chance.map((c) => c / sides.length)) };
        });
      }
    }
  }

  /** What the Well offers for a hidden modifier, drawn one by one like wellChoices() does. */
  private offer(codes: number[], runes: number, side: Side, minLevel: number, lord?: AbyssLord): number {
    return this.shared(`well${runes}${side}${minLevel}${lord ?? ''}`, codes, () => this.makeOffer(codes, runes, side, minLevel, lord));
  }

  private makeOffer(codes: number[], runes: number, side: Side, minLevel: number, lord?: AbyssLord): number {
    const { model } = this;
    let now = new Map<number, { drawn: number[]; chance: number }>([[0, { drawn: [], chance: 1 }]]);
    for (let i = 0; i < WELL_CHOICES; i++) {
      const next: typeof now = new Map();
      for (const { drawn, chance } of now.values()) {
        const odds = this.offered(codes, runes, drawn, side, minLevel, i ? undefined : lord);
        const total = odds.reduce((sum, o) => sum + o.weight, 0);
        const add = (more: number[], p: number) => {
          const key = model.kindsKey(more);
          const known = next.get(key);
          if (known) known.chance += p;
          else next.set(key, { drawn: more, chance: p });
        };
        for (const { kind, weight } of odds) add([...drawn, kind].sort(byNumber), (chance * weight) / total);
        if (!odds.length) add(drawn, chance);
      }
      now = next;
    }
    const kinds: number[] = [];
    const sets = new Map<number, OfferPoint['sets'][number]>();
    for (const { drawn, chance } of now.values()) {
      const among = [...new Set(drawn)].map((kind) => {
        if (!kinds.includes(kind)) kinds.push(kind);
        return kinds.indexOf(kind);
      });
      if (!among.length) continue;
      const key = model.kindsKey(among);
      const known = sets.get(key);
      if (known) known.chance += chance;
      else sets.set(key, { among, chance });
    }
    return this.point({ kind: 'offer', to: kinds.map((kind) => this.state('Rare', [...codes, codeOf(kind, DESECRATED & model.flags)], runes)), sets: [...sets.values()] });
  }

  /** The next draw at the Well: ordinary modifiers and desecrated-only ones, without the groups on the item or offered already. */
  private offered(codes: number[], runes: number, drawn: number[], side: Side, minLevel: number, lord?: AbyssLord): KindOdds[] {
    const { model } = this;
    const there = [...codes, ...drawn.map((kind) => codeOf(kind))];
    const out = lord ? [] : model.weights(there, [side], minLevel, runes).map((o) => ({ ...o }));
    for (const { kind, lord: whose, count } of this.desecrated) {
      const { side: on, hit, blocks } = model.kinds[kind]!;
      if (on !== side || (lord && whose !== lord) || [hit, ...blocks].some((t) => t >= 0 && !model.fits(there, model.wanted[t]!))) continue;
      const known = out.find((o) => o.kind === kind);
      if (known) known.weight += count * DESECRATED_WEIGHT;
      else out.push({ kind, weight: count * DESECRATED_WEIGHT });
    }
    return lord && !out.length ? this.offered(codes, runes, drawn, side, minLevel) : out;
  }

  // ---------- Forgemarks ----------

  private forgeMoves(action: CraftAction, minLevel: number, { rarity, codes, runes }: StatePoint, push: Push): void {
    const { model } = this;
    if (codes.some((c) => flagsOf(c) & FRACTURED)) return;
    // Only where something is still missing.
    const missing = model.missing(codes);
    const spare = codes.filter((c) => model.kinds[kindOf(c)]!.hit < 0 && missing.includes(model.sideOf(c)));
    const seen = new Set<StateKey>();
    for (let pick = 1; pick < 1 << spare.length; pick++) {
      const marks = spare.filter((_, i) => pick & (1 << i));
      const key = model.codesKey(marks);
      if (seen.has(key)) continue;
      seen.add(key);
      push(
        action,
        [],
        // Marks turn one by one, each into a new modifier of its own side.
        () => ({
          to: [this.roll(rarity, marks.reduce(without, codes), runes, marks.map((mark) => ({ minLevel, sides: [model.sideOf(mark)], flags: FRACTURED })))],
          chance: [1],
          marks,
        }),
        marks.map(() => action.id),
      );
    }
  }

  // ---------- Runes ----------

  /**
   * The runes the goal needs, each whenever it pays best: early for what it
   * brings, or late for how seldom it's wasted. One that only makes room can
   * always wait until the room is needed.
   */
  private runeMoves({ rarity, codes, runes }: StatePoint, push: Push): void {
    const { model } = this;
    const useful = (rune: string) => {
      if (rune === EXTRA_SUFFIX) return rarity === 'Rare' && !model.open('Rare', codes, runes, ['S']).length;
      return rune !== EXTRA_CRAFTED || codes.some((c) => flagsOf(c) & CRAFTED);
    };
    const most = mostSockets(model.base);
    const filled = [...Array(model.runes.length).keys()].filter((i) => runes & (1 << i)).length;
    this.runes.forEach((action, i) => {
      const bit = 1 << i;
      if (runes & bit || !useful(action.id)) return;
      let after = runes | bit;
      if (filled >= most) {
        // Only the one that doesn't stay can make way.
        if (!(runes & model.replaceable)) return;
        after &= ~model.replaceable;
      }
      const orb = filled < most && filled >= socketsOf(model.base) ? [ADDS_SOCKET] : [];
      push(action, [], () => ({ to: [this.state(rarity, codes, after)], chance: [1] }), [...orb, action.id]);
    });
  }
}

const FRACTURE_NEEDS = 4;
const LORD_OMEN: Record<AbyssLord, OmenId> = { Ulaman: 'boneUlaman', Amanamu: 'boneAmanamu', Kurgal: 'boneKurgal' };

/** Perfect essences, corrupted ones and alloys swap a modifier of a Rare item; the others make a Magic item Rare. */
const onRare = (tier: EssenceTier) => tier === 'Perfect' || tier === 'Special';

const without = (codes: number[], code: number): number[] => {
  const at = codes.indexOf(code);
  return codes.filter((_, i) => i !== at);
};
