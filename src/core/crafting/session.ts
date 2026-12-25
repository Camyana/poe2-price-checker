import { useAction, omensUsed, takeWellChoice, type CraftAction, type OmenId } from './actions';
import type { CraftPools } from './pools';
import type { Affix, CraftItem, CraftRarity, Random } from './types';

/** One thing a step did to the item. */
export interface Change {
  /** `reveal` fills in a hidden modifier or a mark, `lock` fractures one that was there. */
  kind: 'add' | 'remove' | 'reveal' | 'lock';
  affix: Affix;
}

export interface Changes {
  /** What came off first, then what went on. */
  list: Change[];
  /** The same modifiers or implicits with new values. */
  rerolled: boolean;
  /** The rarity it became, when that changed. */
  rarity?: CraftRarity;
}

/** What a step changed. Steps leave the affixes they don't touch as the same objects. */
export function changesBetween(before: CraftItem, after: CraftItem): Changes {
  const gone = before.affixes.filter((a) => !after.affixes.includes(a));
  const added: Change[] = [];
  let rerolled = after.implicits.some((s, i) => s.values !== before.implicits[i]?.values);
  /** Takes the first one that fits out of `gone`, so it isn't told as removed too. */
  const take = (fits: (a: Affix) => boolean) => {
    const i = gone.findIndex(fits);
    return i < 0 ? undefined : gone.splice(i, 1)[0];
  };
  for (const affix of after.affixes) {
    if (before.affixes.includes(affix)) continue;
    const same = affix.mod && take((a) => a.mod === affix.mod);
    if (same) {
      if (affix.fractured && !same.fractured) added.push({ kind: 'lock', affix });
      if (affix.values.some((v, i) => v !== same.values[i])) rerolled = true;
    } else {
      const hidden = !affix.pending && (affix.desecrated || affix.fractured) && take((a) => !!a.pending && a.side === affix.side);
      added.push({ kind: hidden ? 'reveal' : 'add', affix });
    }
  }
  return {
    list: [...gone.map((affix) => ({ kind: 'remove' as const, affix })), ...added],
    rerolled,
    ...(after.rarity !== before.rarity ? { rarity: after.rarity } : {}),
  };
}

/** The label of a step the player made by hand. */
export const BY_HAND = 'Set by hand';

export interface Step {
  /** What was done, e.g. "Chaos Orb" or BY_HAND. */
  label: string;
  /** The item after it. */
  item: CraftItem;
  /** Names of the currencies and omens it used up. */
  spent: string[];
  changes: Changes;
  note?: string;
}

/** Whether `next` only changes again what the step from `before` to `now` changed: one modifier's values, or the item level. */
function goesOn(before: CraftItem, now: CraftItem, next: CraftItem): boolean {
  if (next.rarity !== now.rarity || next.affixes.length !== now.affixes.length) return false;
  const last = now.affixes.filter((a) => !before.affixes.includes(a));
  const moved = now.affixes.filter((a, i) => next.affixes[i] !== a);
  if (!moved.length) return next.itemLevel !== now.itemLevel && now.itemLevel !== before.itemLevel;
  const [affix] = moved;
  const after = next.affixes[now.affixes.indexOf(affix!)]!;
  return moved.length === 1 && last.length === 1 && last[0] === affix && after.mod === affix!.mod && after.fractured === affix!.fractured;
}

/** One go at crafting an item: every step, and the way back and forth between them. */
export class CraftSession {
  private taken: Step[] = [];
  /** How many of the steps the item stands after: fewer than all when some were undone. */
  private at = 0;

  constructor(
    private readonly pools: CraftPools,
    /** The item it began with: the one from the game, or its blank base. */
    readonly start: CraftItem,
    private readonly random: Random = Math.random,
  ) {}

  get item(): CraftItem {
    return this.last?.item ?? this.start;
  }

  /** Every step, the undone ones at the end included. */
  get steps(): readonly Step[] {
    return this.taken;
  }

  get stepCount(): number {
    return this.at;
  }

  get last(): Step | undefined {
    return this.taken[this.at - 1];
  }

  context(omens: ReadonlySet<OmenId>) {
    return { pool: this.pools.of(this.item), item: this.item, omens };
  }

  /** Uses a currency; returns why not when it can't be used. */
  use(action: CraftAction, omens: ReadonlySet<OmenId>, target?: Affix): string | null {
    const ctx = this.context(omens);
    const reason = action.check(ctx);
    if (reason) return reason;
    const { item, note } = useAction(action, ctx, this.random, target);
    this.add(action.id, item, action.free ? [] : [action.id, ...omensUsed(action, omens).map((o) => o.id)], note);
    return null;
  }

  /** Takes one of the Well of Souls' choices. */
  reveal(choice: Affix, spent: string[] = []): void {
    this.add('Well of Souls', takeWellChoice(this.item, choice), spent);
  }

  /**
   * Takes the item as the player set it by hand, at no cost. Going on about
   * the same modifier's values, or the item level, stays one step.
   */
  edit(item: CraftItem, note?: string): void {
    const last = this.last;
    const before = this.taken[this.at - 2]?.item ?? this.start;
    if (last?.label === BY_HAND && goesOn(before, last.item, item)) this.at--;
    this.add(BY_HAND, item, [], note);
  }

  /** Takes steps made elsewhere from the item as it is now (plan-run.ts). */
  play(steps: Pick<Step, 'label' | 'item' | 'spent'>[]): void {
    for (const { label, item, spent } of steps) this.add(label, item, spent);
  }

  /** A new step replaces the undone ones. */
  private add(label: string, item: CraftItem, spent: string[], note?: string): void {
    const changes = changesBetween(this.item, item);
    this.taken = [...this.taken.slice(0, this.at), { label, item, spent, changes, ...(note ? { note } : {}) }];
    this.at = this.taken.length;
  }

  /** Goes to the item as it was after that many steps, 0 being the start. */
  goTo(count: number): void {
    this.at = Math.min(Math.max(count, 0), this.taken.length);
  }

  undo(): void {
    this.goTo(this.at - 1);
  }

  /** What was used up to here, most used first. */
  spent(): { name: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const name of this.taken.slice(0, this.at).flatMap((s) => s.spent)) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }
}
