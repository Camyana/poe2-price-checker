/**
 * "Fix first": what's plainly wrong with a build, worst first, in words a
 * beginner knows: a resistance under 75%, gear or gems whose attributes
 * aren't met, more spirit used than there is, an empty slot, an empty rune
 * socket. Pure; the Path of Building page's simple view lists them.
 */
import type { ItemSocket } from './item-sockets';
import { RES_CAP, type Element, type Vitals } from './vitals';

export interface HealthNote {
  id: string;
  /** Which picture goes with it. */
  kind: Element | 'str' | 'dex' | 'int' | 'spirit' | 'slot' | 'socket';
  /** `bad` gets you killed or stops something working; `could` is an easy gain. */
  tone: 'bad' | 'could';
  /** A few words: "Fire resistance 41%". */
  title: string;
  /** What to do, in a few more. */
  fix: string;
  /** The slot it's about. */
  slot?: string;
}

interface HealthSlot {
  slot: string;
  label: string;
  item: { sockets?: readonly ItemSocket[] };
}

/** Slots every character fills, with what each is called. The off hand isn't one: a two-hander leaves it empty. */
const SLOTS: [string, string][] = [
  ['Helmet', 'helmet'],
  ['Body Armour', 'body armour'],
  ['Gloves', 'gloves'],
  ['Boots', 'boots'],
  ['Belt', 'belt'],
  ['Amulet', 'amulet'],
  ['Ring 1', 'ring'],
  ['Ring 2', 'second ring'],
];
const ELEMENT_NAMES: Record<Element, string> = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos' };
const ATTRIBUTE_NAMES = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' } as const;

/**
 * `own` is the build as it was loaded, `played` whether that's a character
 * in the game. The game doesn't let one use more Spirit than it has or gear
 * it can't meet the needs of, so what PoB says about those then is its own
 * way of counting (both weapon sets at once, say): nothing is said about it.
 * Any other build gets it as something to check. What a change here made
 * worse is always said plainly.
 */
export function buildHealth(build: { slots: readonly HealthSlot[]; vitals?: Vitals; own?: Vitals; played?: boolean }): HealthNote[] {
  const bad: HealthNote[] = [];
  const could: HealthNote[] = [];
  const v = build.vitals;
  if (v) {
    const own = build.own;
    /** Short by `now`, where the build came with `was`. */
    const count = (now: number, was: number, broken: HealthNote, check: HealthNote) => {
      if (now <= 0) return;
      if (own && now > was) bad.push(broken);
      else if (!build.played) could.push(check);
    };
    for (const s of v.short) {
      const had = own?.short.find((x) => x.attribute === s.attribute);
      const name = ATTRIBUTE_NAMES[s.attribute];
      const note = { id: `short-${s.attribute}`, kind: s.attribute };
      count(
        s.need - s.have,
        had ? had.need - had.have : 0,
        { ...note, tone: 'bad', title: `${s.need - s.have} more ${name} needed`, fix: `Some gear or gems need ${s.need}. You have ${s.have}.` },
        { ...note, tone: 'could', title: `Check your ${name}`, fix: `Gear or gems may need ${s.need}. You have ${s.have}.` },
      );
    }
    const over = -(v.spirit?.free ?? 0);
    count(
      over,
      -(own?.spirit?.free ?? 0),
      { id: 'spirit', kind: 'spirit', tone: 'bad', title: `${over} too much Spirit used`, fix: 'Turn off a buff or a minion skill.' },
      { id: 'spirit', kind: 'spirit', tone: 'could', title: 'Check your Spirit', fix: 'Path of Building has more turned on than fits.' },
    );
    // The furthest from the cap first.
    const low = (['fire', 'cold', 'lightning'] as const)
      .flatMap((e) => (v.res[e] !== undefined && v.res[e] < RES_CAP ? [{ e, value: v.res[e] }] : []))
      .sort((a, b) => a.value - b.value);
    for (const { e, value } of low) bad.push({ id: `res-${e}`, kind: e, tone: 'bad', title: `${ELEMENT_NAMES[e]} resistance ${value}%`, fix: `Get ${RES_CAP - value}% more, to ${RES_CAP}%. Rings, boots and runes can add it.` });
    if (v.res.chaos !== undefined && v.res.chaos < 0) {
      could.push({ id: 'res-chaos', kind: 'chaos', tone: 'could', title: `Chaos resistance ${v.res.chaos}%`, fix: 'Poison and chaos hits hurt more than they should. Aim for 0% or better.' });
    }
  }
  const worn = new Set(build.slots.map((s) => s.slot));
  // Nothing at all is a build without its gear (a tree and gems only), not one with holes in it.
  if (SLOTS.some(([slot]) => worn.has(slot))) {
    for (const [slot, name] of SLOTS) {
      if (!worn.has(slot)) bad.push({ id: `empty-${slot}`, kind: 'slot', tone: 'bad', title: `No ${name}`, fix: 'Anything here helps.', slot });
    }
  }
  for (const s of build.slots) {
    const n = (s.item.sockets ?? []).filter((x) => x.rune === undefined).length;
    if (n) could.push({ id: `socket-${s.slot}`, kind: 'socket', tone: 'could', title: `${n > 1 ? `${n} empty sockets` : 'Empty socket'}: ${s.label.toLowerCase()}`, fix: 'A rune here is a cheap boost.', slot: s.slot });
  }
  return [...bad, ...could];
}
