/**
 * Works out the biggest "snake" a temple can grow into.
 *
 * Why a snake: when a temple closes, the game takes away rooms that nothing
 * else hangs on first. A room in the middle of one long chain between the
 * entrance and a room that never goes (the Architect's, or Atziri's) can't be
 * taken without cutting the rest off, so the chain stays while a handful of
 * throwaway rooms beside it are lost and dealt again. The chain must never
 * open into itself: a second way round makes every room on that loop
 * something the temple can take.
 *
 * So the plan is the longest chain that
 *  - starts at a room the player already has (or the entrance),
 *  - passes from each room to the next through a doorway (rooms.ts), in an
 *    order the game lets the player build,
 *  - has no doorway into any other room it runs past,
 *  - and ends at the Architect or Atziri when it can get there,
 * with spare rooms on the leftover squares for the closing temple to take.
 *
 * It is a beam search: chains grow one room at a time, and at each length the
 * most promising few thousand are kept, judged by the rooms they have and by
 * how much open board they can still reach. The cards in the player's hand go
 * first; the rest of the chain shows what to keep an eye out for.
 */
import { ATZIRI_DOOR, builtRooms, CELLS, ENTRANCE, expectedLosses, NEIGHBOURS, SIDES, viewBoard, type Board, type BoardView, type Tile, type TierCap } from './board';
import { ATTACH_LIMIT, isRestricted, isRoom, isSpecial, linked, ROOM_IDS, ROOMS, type RoomId, type TileId } from './rooms';

/** A card in the player's hand: a room, or a Path with the sides it opens on (SIDES order). */
export interface Card {
  id: RoomId | 'path';
  sides?: readonly [boolean, boolean, boolean, boolean];
  /** A Uromoti's Medallion: it keeps for another temple, so it only goes where it makes the snake longer. */
  medallion?: boolean;
}

export interface PlanStep {
  cell: number;
  id: RoomId | 'path';
  /** 'snake': part of the chain. 'spare': beside it, there to be lost. */
  role: 'snake' | 'spare';
  /** Which card of the hand it is; undefined for a room the player still needs. */
  card?: number;
}

export interface SnakePlan {
  /** Every room to place, in the order to place them: the hand's first, then the ones still to come. */
  steps: PlanStep[];
  /** The first (longest) chain from the entrance, rooms already there included. */
  chain: number[];
  /** Rooms between the entrance and a boss room: the ones that stay. */
  anchored: number[];
  /** Cards with no good place now. */
  unused: number[];
  /** The finished temple. */
  board: (Tile | null)[];
  view: BoardView;
  /** Rooms a close is expected to take from the finished temple (view.loose is what it can take harmlessly). */
  losses: number;
  /** How good it is, to compare plans made for the same board and hand. */
  score: number;
}

export interface SnakeOptions {
  hand?: readonly Card[];
  cap?: TierCap;
  /** Chains kept at each length. More is slower and a little better. */
  width?: number;
  /** Cells the player has said the game won't take. */
  blocked?: readonly number[];
}

/** What a room adds to a chain besides its length, and how much each tier adds: loot rooms over support. */
const WORTH: Record<RoomId, number> = {
  smithy: 3,
  alchemy: 3,
  sacrificial: 3,
  corruption: 2.5,
  armoury: 2.5,
  commander: 2.5,
  legion: 2.5,
  garrison: 1.5,
  golem: 1.5,
  thaumaturge: 1.5,
  spymaster: 1.5,
  transcendent: 1.5,
  surgeon: 1.5,
  synthflesh: 1,
  generator: 1,
  vault: 0.5,
};
const ROOM_POINTS = 10;
/** Each further room of a kind counts for this much less: cards are dealt at random, so a plan of 30 Armouries can't be built. */
const VARIETY = 0.4;
/** A room past the last boss room it hangs on is lost again sooner or later. */
const LOOSE_SHARE = 0.45;
/** Opening a stored Restricted Room: it is gone after the next close, so only when it helps the chain. */
const RESTRICTED_COST = 6;
/** Placing a card in hand rather than leaving it. */
const HAND_POINTS = 8;
/** Each room a close takes that there is no spare for: it comes out of the chain, and leaves a Path open to everything beside it. */
const SHORT_COST = 20;
const ANCHOR_POINTS = 45;

// Rooms as small numbers, for speed: 0 empty, 1 to 16 rooms, 17 Path, 18 boss rooms, 19 Restricted Rooms, 20 closed.
const PATH = 17;
const BOSS = 18;
const RESTRICTED = 19;
const CLOSED = 20;
const codeOf = Object.fromEntries(ROOM_IDS.map((id, n) => [id, n + 1])) as Record<RoomId, number>;
const idOf = (code: number) => ROOM_IDS[code - 1]!;
const { garrison: GARRISON, legion: LEGION, transcendent: TRANSCENDENT, spymaster: SPYMASTER, synthflesh: SYNTHFLESH, sacrificial: SACRIFICIAL, vault: VAULT } = codeOf;

/** LINK[a] has bit b set when a opens into b. */
const LINK = new Int32Array(CLOSED + 1);
for (const a of ROOM_IDS) {
  for (const b of ROOM_IDS) if (linked(a, b)) LINK[codeOf[a]]! |= 1 << codeOf[b];
  LINK[codeOf[a]]! |= (1 << PATH) | (1 << BOSS) | (1 << RESTRICTED);
}
for (const c of [PATH, BOSS, RESTRICTED]) for (let b = 1; b <= RESTRICTED; b++) LINK[c]! |= 1 << b;

/** GIVES[a * 32 + b]: how many a's raise b. LIMIT: how many a's b takes before no more can be attached to it. */
const GIVES = new Uint8Array(32 * 32);
const LIMIT = new Uint8Array(32 * 32).fill(9);
for (const b of ROOM_IDS) {
  for (const [a, n] of Object.entries(ROOMS[b].upgradedBy) as [RoomId, number][]) GIVES[codeOf[a] * 32 + codeOf[b]] = n;
  for (const [a, n] of Object.entries(ATTACH_LIMIT[b] ?? {}) as [RoomId, number][]) LIMIT[codeOf[a] * 32 + codeOf[b]] = n;
}
const POINTS = new Float64Array(CLOSED + 1);
for (const id of ROOM_IDS) POINTS[codeOf[id]] = ROOM_POINTS + WORTH[id];

/** Rooms a card can put down (Legion and Transcendent Barracks come from Garrisons). */
const DEALT = ROOM_IDS.filter((id) => id !== 'legion' && id !== 'transcendent').map((id) => codeOf[id]);

interface Link {
  cell: number;
  code: number;
  hand: boolean;
  /** A dealt Path's open sides (sideBits). */
  open: number;
  before: Link | null;
}

/** The sides of the encoded board's Paths, where they are known: a room only goes on an open one. */
let pathSides: (readonly boolean[] | undefined)[] = [];

function encode(board: Board, view: BoardView, blocked: readonly number[]): Uint8Array {
  pathSides = board.map((t) => (t?.id === 'path' ? t.sides : undefined));
  const at = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const id = view.ids[i];
    if (id) at[i] = id === 'path' ? PATH : isRoom(id) ? codeOf[id] : isRestricted(id) ? RESTRICTED : BOSS;
    else if (blocked.includes(i)) at[i] = CLOSED;
  }
  return at;
}

const near = (at: Uint8Array, cell: number, code: number) => {
  let n = 0;
  for (const j of NEIGHBOURS[cell]!) if (at[j] === code) n++;
  return n;
};

/** Points a new room's upgrades bring, both ways: only the first few of a kind count. */
function upgradePoints(at: Uint8Array, cell: number, code: number): number {
  let points = 0;
  for (const j of NEIGHBOURS[cell]!) {
    const other = at[j]!;
    if (!other || other > 16) continue;
    if (near(at, j, code) < GIVES[code * 32 + other]!) points += 1 + WORTH[idOf(other)] * 0.6;
  }
  for (let a = 1; a <= 16; a++) {
    const gives = GIVES[a * 32 + code]!;
    if (gives) points += Math.min(gives, near(at, cell, a)) * (1 + WORTH[idOf(code)] * 0.6);
  }
  return points;
}

/** Boss and Restricted Rooms that touch are one group: a second doorway into it would make a loop. */
interface Groups {
  /** Bit of the group each cell is in, 0 for none. */
  bit: Int32Array;
  bosses: number;
  /** Groups the temple reaches already. */
  reached: number;
  atziriReached: boolean;
}
function groupsOf(at: Uint8Array, view: BoardView): Groups {
  const bit = new Int32Array(CELLS);
  let next = 1;
  let bosses = 0;
  let reached = 0;
  for (let i = 0; i < CELLS; i++) {
    if (bit[i] || (at[i] !== BOSS && at[i] !== RESTRICTED)) continue;
    const group = [i];
    bit[i] = next;
    for (const a of group) {
      if (at[a] === BOSS) bosses |= next;
      if (view.reached[a]) reached |= next;
      for (const j of NEIGHBOURS[a]!) {
        if (bit[j] || (at[j] !== BOSS && at[j] !== RESTRICTED)) continue;
        bit[j] = next;
        group.push(j);
      }
    }
    next <<= 1;
  }
  return { bit, bosses, reached, atziriReached: view.atziri };
}

interface Child {
  parent: State;
  cell: number;
  /** The card put down, and what it is once it stands there (a Garrison beside a Spymaster). */
  card: number;
  code: number;
  fromHand: boolean;
  open: number;
  /** A neighbour that changes with it. */
  changes: number;
  changesTo: number;
  touches: number;
  points: number;
  held: number;
  anchors: number;
  rank: number;
  geometry: number;
}
interface State {
  at: Uint8Array;
  tip: number;
  /** Sides the tip opens on, when it is a dealt Path (sideBits). */
  open: number;
  steps: Link | null;
  length: number;
  points: number;
  held: number;
  /** Rooms up to the last boss room the chain passes. */
  heldAt: number;
  anchors: number;
  touched: number;
  /** Cards left (countCards). */
  hand: Uint8Array | null;
  fromHand: number;
  sacrificial: boolean;
  geometry: number;
  start: number;
  /** Rooms of each kind in the temple. */
  kinds: Uint8Array;
}

/** A number for a set of cells that is all but certain to be its own. */
const CELL_HASH = Float64Array.from({ length: CELLS * 2 }, (_, i) => {
  // A small seeded generator, so the same board always gives the same plan.
  let x = Math.imul(i + 1, 0x9e3779b1) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
});

/**
 * Whether `card` can go on `cell`, reached only through the doorway from
 * `from`. Fills `fit` and returns true when it can.
 */
const fit = { code: 0, changes: -1, changesTo: 0, touches: 0 };
function fits(at: Uint8Array, cell: number, card: number, from: number, groups: Groups, touched: number): boolean {
  let code = card;
  if (card === GARRISON) {
    if (near(at, cell, SYNTHFLESH)) code = TRANSCENDENT;
    else if (near(at, cell, SPYMASTER)) code = LEGION;
  }
  const other = at[from]!;
  // A room the game won't attach another of these to.
  if (other <= 16 && near(at, from, card) >= LIMIT[card * 32 + other]!) return false;
  if (other === PATH && !opensOn(from, cell)) return false;
  fit.changes = -1;
  fit.touches = 0;
  let link = LINK[code]!;
  for (const j of NEIGHBOURS[cell]!) {
    let there = at[j]!;
    if (!there || there === CLOSED) continue;
    if ((there === GARRISON && (card === SPYMASTER || card === SYNTHFLESH)) || (there === LEGION && card === SYNTHFLESH)) {
      // The neighbour becomes another room: its other doorways must stay as they are.
      if (fit.changes >= 0) return false;
      const becomes = card === SPYMASTER ? LEGION : TRANSCENDENT;
      if (card === SPYMASTER && near(at, j, codeOf.commander)) return false;
      for (const k of NEIGHBOURS[j]!) {
        const beyond = at[k]!;
        if (k === cell || !beyond || beyond === CLOSED) continue;
        if (((LINK[there]! >> beyond) & 1) !== ((LINK[becomes]! >> beyond) & 1)) return false;
      }
      fit.changes = j;
      fit.changesTo = becomes;
      there = becomes;
    }
    const opens = (link >> there) & 1;
    if (j === from) {
      if (!opens) return false;
    } else if (there === BOSS || there === RESTRICTED) {
      const bit = groups.bit[j]!;
      if ((touched | fit.touches) & bit) return false;
      fit.touches |= bit;
    } else if (opens) {
      return false;
    }
  }
  fit.code = code;
  return true;
}

/** Whether a Path on the board opens on the side a cell is on. */
function opensOn(path: number, cell: number): boolean {
  return pathSides[path]?.[SIDES[path]!.indexOf(cell)] !== false;
}

/** A Path's open sides as bits, SIDES order. */
const ANY_SIDE = 15;
const sideBits = (sides: readonly boolean[] | undefined) => (sides ? sides.reduce((bits, on, n) => bits | (on ? 1 << n : 0), 0) : ANY_SIDE);
const opensAt = (bits: number, from: number, to: number) => (bits >> SIDES[from]!.indexOf(to)) & 1;

// Scratch space for the flood fill.
const seen = new Int32Array(CELLS);
let stamp = 0;
const queue = new Int32Array(CELLS);

/** Open squares a chain with its tip on `cell` can still get to: how many it might use, and whether a boss room is among their neighbours. */
const room = { usable: 0, anchor: false };
function look(at: Uint8Array, cell: number, groups: Groups, touched: number, atziriOpen: boolean): void {
  stamp++;
  let head = 0;
  let tail = 0;
  let dead = 0;
  let even = 0;
  room.anchor = false;
  for (const j of NEIGHBOURS[cell]!) {
    if (at[j] === 0 && seen[j] !== stamp) {
      seen[j] = stamp;
      queue[tail++] = j;
    }
  }
  while (head < tail) {
    const c = queue[head++]!;
    let open = 0;
    even += (Math.floor(c / 9) + (c % 9)) & 1;
    if (c === ATZIRI_DOOR && atziriOpen) room.anchor = true;
    for (const j of NEIGHBOURS[c]!) {
      const there = at[j]!;
      if (there === 0) {
        open++;
        if (seen[j] !== stamp) {
          seen[j] = stamp;
          queue[tail++] = j;
        }
      } else if (there === BOSS && !(touched & groups.bit[j]!)) {
        room.anchor = true;
      } else if (j === cell) {
        open++;
      }
    }
    if (open <= 1) dead++;
  }
  // A chain goes from dark squares to light ones and back, so it uses about as many of each.
  const most = Math.min(tail, 2 * Math.min(even, tail - even) + 1);
  room.usable = Math.max(0, most - 0.8 * Math.max(0, dead - 1));
}

function grade(s: { points: number; held: number; anchors: number }): number {
  return s.held + LOOSE_SHARE * (s.points - s.held) + ANCHOR_POINTS * s.anchors;
}

/** The best chain a beam search of `width` finds; the first few answers, best first. */
function search(board: Board, view: BoardView, at: Uint8Array, groups: Groups, hand: Uint8Array | null, width: number, keep: number, mostFromHand = 99): State[] {
  let beam: State[] = [];
  const handSize = hand ? hand.subarray(0, SHAPES).reduce((a, b) => a + b, 0) : 0;
  const holds = heldThrough(view);
  const kinds = new Uint8Array(CLOSED + 1);
  for (const code of at) kinds[code]!++;
  for (let i = 0; i < CELLS; i++) {
    if (!view.reached[i] || isSpecial(view.ids[i]!) || !NEIGHBOURS[i]!.some((j) => at[j] === 0)) continue;
    beam.push({
      at,
      tip: i,
      open: ANY_SIDE,
      steps: null,
      length: 0,
      points: holds[i]! * ROOM_POINTS,
      held: 0,
      heldAt: 0,
      anchors: 0,
      touched: groups.reached,
      hand: handSize && mostFromHand > 0 ? hand : null,
      fromHand: 0,
      sacrificial: at.includes(SACRIFICIAL),
      geometry: CELL_HASH[CELLS + i]!,
      start: i,
      kinds,
    });
  }
  const best: State[] = [];
  const note = (s: State) => {
    if (!s.length) return;
    const g = grade(s) + s.fromHand * HAND_POINTS;
    if (best.length >= keep && g <= grade(best[best.length - 1]!) + best[best.length - 1]!.fromHand * HAND_POINTS) return;
    // One answer per set of squares.
    const same = best.findIndex((b) => b.geometry === s.geometry);
    if (same >= 0) {
      if (grade(best[same]!) + best[same]!.fromHand * HAND_POINTS >= g) return;
      best.splice(same, 1);
    }
    best.push(s);
    best.sort((a, b) => grade(b) + b.fromHand * HAND_POINTS - grade(a) - a.fromHand * HAND_POINTS);
    if (best.length > keep) best.pop();
  };

  while (beam.length) {
    const children: Child[] = [];
    for (const s of beam) {
      for (const cell of NEIGHBOURS[s.tip]!) {
        if (s.at[cell] !== 0 || !opensAt(s.open, s.tip, cell)) continue;
        const door = cell === ATZIRI_DOOR && !groups.atziriReached;
        // What's left to grow into doesn't depend on which room goes here.
        s.at[cell] = CLOSED;
        look(s.at, cell, groups, s.touched, !groups.atziriReached);
        s.at[cell] = 0;
        const usable = room.usable;
        const anchorAhead = room.anchor;
        const geometry = s.geometry - CELL_HASH[CELLS + s.tip]! + CELL_HASH[CELLS + cell]! + CELL_HASH[cell]! * 4096;
        const tryCard = (card: number, fromHand: boolean, open = ANY_SIDE) => {
          if (card === SACRIFICIAL && s.sacrificial) return;
          if (!fits(s.at, cell, card, s.tip, groups, s.touched)) return;
          const { code, changes, changesTo, touches } = fit;
          const restricted = touches & ~groups.bosses;
          let points = s.points;
          if (card === PATH) points += 2;
          else points += POINTS[code]! - VARIETY * s.kinds[code]! + upgradePoints(s.at, cell, code) + (changes >= 0 ? POINTS[changesTo]! - POINTS[s.at[changes]!]! + 2 : 0);
          for (let b = restricted; b; b &= b - 1) points -= RESTRICTED_COST;
          const boss = (touches & groups.bosses ? 1 : 0) + (door ? 1 : 0);
          const held = boss ? points : s.held;
          const anchors = s.anchors + boss;
          const ahead = usable * (ROOM_POINTS + 2.5);
          // Rooms with no boss room ahead of them count for less, now and later.
          const rank = held + (points - held) * (anchorAhead ? 1 : LOOSE_SHARE) + ahead * (anchorAhead ? 1 : LOOSE_SHARE) + anchors * ANCHOR_POINTS + (s.fromHand + (fromHand ? 1 : 0)) * HAND_POINTS;
          children.push({ parent: s, cell, card, code, fromHand, open, changes, changesTo, touches, points, held, anchors, rank, geometry });
        };
        if (s.hand) {
          for (let card = 1; card < PATH; card++) if (s.hand[card]) tryCard(card, true);
          if (s.hand[PATH] && s.at[s.tip] === PATH) {
            for (let open = 1; open <= ANY_SIDE; open++) if (s.hand[SHAPES + open] && opensAt(open, cell, s.tip)) tryCard(PATH, true, open);
          }
        }
        for (const card of DEALT) if (!(s.hand && s.hand[card])) tryCard(card, false);
        if (s.at[s.tip] === PATH && !(s.hand && s.hand[PATH])) tryCard(PATH, false);
      }
    }
    children.sort((a, b) => b.rank - a.rank);
    const next: State[] = [];
    const perShape = new Map<number, number>();
    for (const c of children) {
      if (next.length >= width) break;
      // A few ways to fill the same squares, so one shape can't crowd out the rest.
      const shape = perShape.get(c.geometry) ?? 0;
      if (shape >= 4) continue;
      perShape.set(c.geometry, shape + 1);
      const s = c.parent;
      const grown = s.at.slice();
      grown[c.cell] = c.code;
      if (c.changes >= 0) grown[c.changes] = c.changesTo;
      let left = s.hand;
      if (left) {
        if (c.fromHand) {
          left = left.slice();
          left[c.card]!--;
          if (c.card === PATH) left[SHAPES + c.open]!--;
          if (s.fromHand + 1 >= mostFromHand || !left.some((n) => n > 0)) left = null;
        } else {
          left = null;
        }
      }
      const kinds = s.kinds.slice();
      kinds[c.code]!++;
      const state: State = {
        at: grown,
        tip: c.cell,
        open: c.open,
        steps: { cell: c.cell, code: c.card, hand: c.fromHand, open: c.open, before: s.steps },
        length: s.length + 1,
        points: c.points,
        held: c.held,
        heldAt: c.anchors > s.anchors ? s.length + 1 : s.heldAt,
        anchors: c.anchors,
        touched: s.touched | c.touches,
        hand: left,
        fromHand: s.fromHand + (c.fromHand ? 1 : 0),
        sacrificial: s.sacrificial || c.code === SACRIFICIAL,
        geometry: c.geometry,
        start: s.start,
        kinds,
      };
      note(state);
      next.push(state);
    }
    beam = next;
  }
  return best;
}

/**
 * For each cell, how many rooms between it and the entrance would become part
 * of a held chain if the chain went on from there: rooms it can't be reached
 * without, that no boss room holds already.
 */
function heldThrough(view: BoardView): number[] {
  const count: number[] = Array(CELLS).fill(0);
  const bosses = view.ids.flatMap((id, i) => (id === 'architect' && view.reached[i] ? [i] : []));
  if (view.atziri) bosses.push(ATZIRI_DOOR);
  for (let gone = 0; gone < CELLS; gone++) {
    const id = view.ids[gone];
    if (!id || !isRoom(id) || !view.reached[gone]) continue;
    const got = reachWithout(view, gone);
    if (gone === ATZIRI_DOOR && view.atziri) continue;
    if (bosses.some((b) => !got[b])) continue;
    for (let i = 0; i < CELLS; i++) if (view.reached[i] && !got[i]) count[i]!++;
  }
  return count;
}

function reachWithout(view: BoardView, gone: number): boolean[] {
  const got: boolean[] = Array(CELLS).fill(false);
  if (!view.reached[ENTRANCE] || gone === ENTRANCE) return got;
  got[ENTRANCE] = true;
  const list = [ENTRANCE];
  for (const a of list) {
    for (const j of view.doors[a]!) {
      if (j === gone || got[j]) continue;
      got[j] = true;
      list.push(j);
    }
  }
  return got;
}

/**
 * Plans the biggest snake for this temple. Takes up to a second or two for a
 * fresh board, so call it away from the main process.
 */
export function planSnake(board: Board, options: SnakeOptions = {}): SnakePlan {
  const { hand = [], cap = 3, width = 1200, blocked = [] } = options;
  const view = viewBoard(board, cap);
  const at = encode(board, view, blocked);
  let best: { draft: Draft; score: number } | undefined;
  const consider = (draft: Draft) => {
    const filled = addSpares(draft, cap);
    const score = templeWorth(filled.board, cap) + handWorth(board, filled, cap);
    if (!best || score > best.score) best = { draft: filled, score };
  };
  const start: Draft = { board: board.map((t) => t ?? null), steps: [], hand: hand.map((_, n) => n), cards: hand, blocked, main: undefined };
  consider(start);
  const groups = groupsOf(at, view);
  // Some of the hand may have to go beside the chain, for the next close to take instead of its end.
  for (let keepBack = 0; keepBack <= Math.min(3, hand.length); keepBack++) {
    const found = search(board, view, at, groups, countCards(hand), Math.ceil(width / (keepBack ? 2 : 1)), keepBack ? 4 : 10, hand.length - keepBack || (hand.length ? 0 : 99));
    for (const [n, state] of found.entries()) {
      const whole = addChain(start, state);
      consider(whole);
      // Without the last few rooms past the boss room, whose squares may do more as spares.
      for (let cut = 2; cut <= state.length - state.heldAt && cut <= 12; cut += 2) consider(addChain(start, state, cut));
      if (n >= 3) continue;
      // Room left for more chains, off the first one or the rooms already there.
      let draft = whole;
      for (let more = 0; more < 3; more++) {
        const v = viewBoard(draft.board, cap);
        const codes = encode(draft.board, v, blocked);
        const next = search(draft.board, v, codes, groupsOf(codes, v), countCards(draft.hand.map((c) => hand[c]!).filter((c) => !c.medallion)), Math.ceil(width / 6), 1, hand.length ? hand.length - keepBack - (hand.length - draft.hand.length) : 99)[0];
        if (!next || next.length < 3) break;
        for (let cut = 2; cut <= next.length - next.heldAt - 3 && cut <= 12; cut += 3) consider(addChain(draft, next, cut));
        draft = addChain(draft, next);
        consider(draft);
      }
    }
  }
  return { ...finish(best!.draft, cap), score: best!.score };
}

/**
 * The same plan once the player has put some of its cards down: the other
 * cards keep their squares, so the marks stay put while they work through
 * the hand. Undefined when the temple or the hand is anything but what the
 * plan leads to, which takes a new plan.
 */
export function followPlan(
  plan: SnakePlan,
  was: { board: Board; hand: readonly Card[] },
  now: { board: (Tile | null)[]; hand: readonly Card[] },
  cap: TierCap,
): SnakePlan | undefined {
  const filled = now.board.map((t, i) => !!t && !was.board[i]);
  const expected = was.board.map((t, i) => (filled[i] ? plan.board[i] : t));
  const [want, got] = [viewBoard(expected).ids, viewBoard(now.board).ids];
  if (want.some((id, i) => id !== got[i])) return undefined;
  // The cards left, by the numbers they have in the new hand.
  const free = now.hand.map((_, n) => n);
  const take = (card: Card) => {
    const at = free.findIndex((n) => sameCard(now.hand[n]!, card));
    return at < 0 ? undefined : free.splice(at, 1)[0];
  };
  // A card gone with no new room to see is under the pointer, or its tooltip: taken to be where it should go.
  let unseen = filled.some(Boolean) || now.hand.length !== was.hand.length - 1 ? 0 : 1;
  const steps: PlanStep[] = [];
  const unused: number[] = [];
  for (const card of plan.unused) {
    const n = take(was.hand[card]!);
    if (n === undefined) return undefined;
    unused.push(n);
  }
  // Last to first, so that of two cards alike the first is the one that went.
  for (const s of [...plan.steps].reverse()) {
    if (filled[s.cell]) continue;
    const card = s.card === undefined ? undefined : take(was.hand[s.card]!);
    if (s.card !== undefined && card === undefined && !unseen--) return undefined;
    if (s.card === undefined) steps.unshift(s);
    else if (card !== undefined) steps.unshift({ ...s, card });
  }
  // A card that wasn't there before may have a better place for the rest.
  if (free.length) return undefined;
  const board = plan.board.map((t, i) => now.board[i] ?? t);
  return { ...plan, steps, unused, board, view: viewBoard(board, cap) };
}

const sameCard = (a: Card, b: Card) => a.id === b.id && !a.medallion === !b.medallion && sideBits(a.sides) === sideBits(b.sides);

interface Draft {
  board: (Tile | null)[];
  steps: PlanStep[];
  /** Cards not placed yet, by their number in `cards`. */
  hand: number[];
  cards: readonly Card[];
  blocked: readonly number[];
  /** The last room of the first chain. */
  main: number | undefined;
}

/** Where countCards keeps how many Paths there are of each shape. */
const SHAPES = PATH + 1;
/** How many cards of each kind; Paths by their shape as well. */
function countCards(hand: readonly Card[]): Uint8Array | null {
  if (!hand.length) return null;
  const counts = new Uint8Array(SHAPES + ANY_SIDE + 1);
  for (const c of hand) {
    counts[codeOfCard(c)]!++;
    if (c.id === 'path') counts[SHAPES + sideBits(c.sides)]!++;
  }
  return counts;
}

function addChain(draft: Draft, state: State, cut = 0): Draft {
  const links: Link[] = [];
  for (let l = state.steps; l; l = l.before) links.unshift(l);
  if (cut) links.length -= cut;
  const next = { ...draft, board: draft.board.slice(), steps: draft.steps.slice(), hand: draft.hand.slice() };
  for (const l of links) {
    const id = l.code === PATH ? 'path' : idOf(l.code);
    let card: number | undefined;
    if (l.hand) {
      const n = next.hand.findIndex((c) => draft.cards[c]!.id === id && (id !== 'path' || sideBits(draft.cards[c]!.sides) === l.open));
      card = n < 0 ? undefined : next.hand.splice(n, 1)[0];
    }
    const sides = card === undefined ? undefined : draft.cards[card]!.sides;
    next.board[l.cell] = { id, ...(sides ? { sides } : {}) };
    next.steps.push({ cell: l.cell, id, role: 'snake', ...(card === undefined ? {} : { card }) });
  }
  next.main ??= links[links.length - 1]?.cell;
  return next;
}

/** Where a spare `id` can hang off one room and touch nothing else: the room it hangs off, or -1. */
function spareSpot(at: Uint8Array, view: BoardView, cell: number, card: number): number {
  if (at[cell] !== 0) return -1;
  let from = -1;
  for (const j of NEIGHBOURS[cell]!) {
    const there = at[j]!;
    if (!there || there === CLOSED) continue;
    // Spares stay clear of the boss and Restricted Rooms, and leave Garrisons as they are.
    if (there === BOSS || there === RESTRICTED) return -1;
    if (card === GARRISON && (there === SPYMASTER || there === SYNTHFLESH)) return -1;
    if ((there === GARRISON || there === LEGION) && (card === SPYMASTER || card === SYNTHFLESH)) return -1;
    if (!((LINK[card]! >> there) & 1)) continue;
    if (from >= 0) return -1;
    from = j;
  }
  if (from < 0 || !view.reached[from]) return -1;
  const other = at[from]!;
  if (card === PATH) return other === PATH ? from : -1;
  if (other <= 16 && near(at, from, card) >= LIMIT[card * 32 + other]!) return -1;
  if (other === PATH && !opensOn(from, cell)) return -1;
  return from;
}

/** Hangs spare rooms on the squares the chains left: the hand's cards that weren't needed, then enough for the next closes. */
function addSpares(draft: Draft, cap: TierCap): Draft {
  const next = { ...draft, board: draft.board.slice(), steps: draft.steps.slice(), hand: draft.hand.slice() };
  const fromHand = new Set(draft.steps.filter((s) => s.card !== undefined).map((s) => s.cell));
  const there = (cell: number) => fromHand.has(cell) || !draft.steps.some((s) => s.cell === cell);
  // The hand's spares have to stand on rooms that are there now.
  for (;;) {
    const dealt = next.hand.filter((c) => !draft.cards[c]!.medallion);
    const spot = bestSpare(next, cap, dealt.map((c) => codeOfCard(draft.cards[c]!)), there);
    if (!spot) break;
    const n = next.hand.findIndex((c) => dealt.includes(c) && codeOfCard(draft.cards[c]!) === spot.card && opensTo(draft.cards[c]!, spot.cell, spot.from));
    if (n < 0) break;
    const card = next.hand.splice(n, 1)[0]!;
    const id = draft.cards[card]!.id;
    next.board[spot.cell] = { id, ...(draft.cards[card]!.sides ? { sides: draft.cards[card]!.sides } : {}) };
    next.steps.push({ cell: spot.cell, id, role: 'spare', card });
    fromHand.add(spot.cell);
  }
  for (;;) {
    const view = viewBoard(next.board, cap);
    if (view.loose.length >= expectedLosses(builtRooms(view)) + 2) break;
    const spot = bestSpare(next, cap, DEALT, () => true);
    if (!spot) break;
    const id = idOf(spot.card);
    next.board[spot.cell] = { id };
    next.steps.push({ cell: spot.cell, id, role: 'spare' });
  }
  return next;
}

const codeOfCard = (card: Card) => (card.id === 'path' ? PATH : codeOf[card.id]);
const opensTo = (card: Card, cell: number, from: number) => card.id !== 'path' || !card.sides || card.sides[SIDES[cell]!.indexOf(from)]!;

function bestSpare(draft: Draft, cap: TierCap, cards: readonly number[], hangsOn: (cell: number) => boolean): { cell: number; card: number; from: number } | undefined {
  if (!cards.length) return undefined;
  const view = viewBoard(draft.board, cap);
  const at = encode(draft.board, view, draft.blocked);
  const kinds = new Uint8Array(CLOSED + 1);
  for (const code of at) kinds[code]!++;
  let best: { cell: number; card: number; from: number; score: number } | undefined;
  for (const card of new Set(cards)) {
    if (card === SACRIFICIAL && kinds[SACRIFICIAL]) continue;
    for (let cell = 0; cell < CELLS; cell++) {
      const from = spareSpot(at, view, cell, card);
      if (from < 0 || !hangsOn(from) || draft.cards.some((c) => c.id === 'path' && codeOfCard(c) === card && !opensTo(c, cell, from))) continue;
      // Off a room that is already loose it adds nothing to lose: that one is held by it instead.
      const covers = view.loose.includes(from) && from !== draft.main ? 6 : 0;
      const score = upgradePoints(at, cell, card) + (card === VAULT ? 2 : 0) - VARIETY * kinds[card]! - covers;
      if (!best || score > best.score) best = { cell, card, from, score };
    }
  }
  return best;
}

/** Rooms that stand between the entrance and a boss room, which a close can't take while there are spares. */
function anchoredRooms(view: BoardView): Set<number> {
  const bosses = view.ids.flatMap((id, i) => (id === 'architect' && view.reached[i] ? [i] : []));
  const held = new Set<number>();
  for (const gone of view.held) {
    const got = reachWithout(view, gone);
    if (bosses.some((b) => !got[b]) || (view.atziri && !got[ATZIRI_DOOR])) held.add(gone);
  }
  return held;
}

/** What a room at its tier is worth, wherever it stands. */
export function roomWorth(view: BoardView, cell: number): number {
  const id = view.ids[cell];
  return id && isRoom(id) ? ROOM_POINTS + WORTH[id] * Math.max(1, view.tiers[cell]!) : 0;
}

/** What a temple is worth: its rooms and their tiers, those a close can't take for the most. */
export function templeWorth(board: Board, cap: TierCap): number {
  const view = viewBoard(board, cap);
  const anchored = anchoredRooms(view);
  const loose = new Set(view.loose);
  let total = 0;
  const kinds = new Map<TileId, number>();
  for (let i = 0; i < CELLS; i++) {
    const id = view.ids[i];
    if (!id || !view.reached[i] || !isRoom(id)) continue;
    const same = kinds.get(id) ?? 0;
    kinds.set(id, same + 1);
    const share = anchored.has(i) ? 1 : loose.has(i) ? 0.15 : LOOSE_SHARE;
    total += share * (roomWorth(view, i) - VARIETY * same);
  }
  if (view.architect) total += ANCHOR_POINTS;
  if (view.atziri) total += ANCHOR_POINTS;
  // Every loss there is no spare for costs a room of the chain.
  total -= SHORT_COST * Math.max(0, expectedLosses(builtRooms(view)) - loose.size);
  return total;
}

/** What the temple is worth with only the hand's cards down: every card placed, and enough spares for the close that comes next. */
function handWorth(board: Board, draft: Draft, cap: TierCap): number {
  if (!draft.cards.length) return 0;
  const now = board.map((t) => t ?? null);
  let placed = 0;
  for (const s of draft.steps) {
    if (s.card === undefined) continue;
    now[s.cell] = draft.board[s.cell]!;
    placed++;
  }
  const view = viewBoard(now, cap);
  return HAND_POINTS * placed - SHORT_COST * Math.max(0, expectedLosses(builtRooms(view)) - view.loose.length);
}

function finish(draft: Draft, cap: TierCap): Omit<SnakePlan, 'score'> {
  const view = viewBoard(draft.board, cap);
  const anchored = anchoredRooms(view);
  const now = draft.steps.filter((s) => s.card !== undefined);
  const later = draft.steps.filter((s) => s.card === undefined);
  // The first chain, followed back from its last room; what's left of the walk is the way from the entrance.
  const chain = draft.main === undefined ? [] : walkTo(view, draft.main);
  return {
    steps: [...now, ...later],
    chain,
    anchored: [...anchored],
    unused: draft.hand,
    board: draft.board,
    view,
    losses: expectedLosses(builtRooms(view)),
  };
}

/** The shortest walk from the entrance to a cell. In a snake there is only one. */
function walkTo(view: BoardView, to: number): number[] {
  const before = new Map<number, number>([[ENTRANCE, -1]]);
  for (const [a] of before) for (const j of view.doors[a]!) if (!before.has(j)) before.set(j, a);
  const walk: number[] = [];
  for (let c = before.has(to) ? to : -1; c >= 0; c = before.get(c)!) walk.unshift(c);
  return walk;
}
