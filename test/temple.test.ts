import { describe, expect, it } from 'vitest';
import { builtRooms, cellAt, colOf, emptyBoard, ENTRANCE, expectedLosses, NEIGHBOURS, rowOf, SIDES, viewBoard, type Board, type Tile } from '../src/core/temple/board';
import { placeMedallions } from '../src/core/temple/medallions';
import { isRoom, linked, type TileId } from '../src/core/temple/rooms';
import { boardArea, looksLikeTemple, readHand, readMedallions, readTemple, rereadBoard, type Bitmap } from '../src/core/temple/screen';
import { followPlan, planSnake, type Card, type SnakePlan } from '../src/core/temple/snake';
import { BOARD_PNG, built, dealt, HAND_PNG, readPng } from './temple-shot';

/** "E9": columns A to I run down to the right, rows 1 to 9 down to the left; the entrance is E9. */
const at = (name: string) => cellAt(name.charCodeAt(0) - 65, Number(name[1]) - 1);
const nameOf = (cell: number) => `${'ABCDEFGHI'[colOf(cell)]}${rowOf(cell) + 1}`;

/** Every room of the temple in fixtures/temple/board.png, read by eye. "+": raised by a medallion (green number). */
const TEMPLE: Record<string, string> = {
  A1: 'biome-mountain', B1: 'reward-gem', C1: 'reward-currency', A3: 'reward-tablet', B3: 'reward-tablet', A5: 'reward-gem', B5: 'reward-currency',
  A7: 'reward-tablet', A8: 'reward-gem', C9: 'reward-currency', I6: 'reward-gem', I7: 'reward-gem', G9: 'reward-tablet', I9: 'reward-socketable', H4: 'architect',
  E1: 'garrison 2', F1: 'armoury 3', G1: 'alchemy 2', H1: 'thaumaturge 2', I1: 'sacrificial 2',
  E2: 'armoury 3+', F2: 'smithy 1', G2: 'armoury 4+', H2: 'garrison 3+', E3: 'garrison 3+', G3: 'garrison 3+', E4: 'armoury 3+', F4: 'smithy 1',
  E5: 'garrison 2', D6: 'generator 1', F6: 'synthflesh 2', F7: 'vault 1', E6: 'path', E7: 'path', E8: 'path', E9: 'path',
};

const shot = readPng(BOARD_PNG);
const read = readTemple(shot);
const handShot = readPng(HAND_PNG);
const handRead = readTemple(handShot);
/** The cards on it, and the room medallions as the planner takes them. */
const cardsOf = (from: Bitmap): Card[] => [
  ...readHand(from, handRead.grid).cards.map((c) => c.card),
  ...readMedallions(from).flatMap(({ room }) => (room ? [{ id: room, medallion: true }] : [])),
];
const names = (cards: readonly Card[]) => cards.map((c) => `${c.id}${c.sides ? ` ${c.sides.map(Number).join('')}` : ''}`);

function board(rooms: Record<string, TileId>): (Tile | null)[] {
  const tiles = emptyBoard();
  for (const [name, id] of Object.entries(rooms)) tiles[at(name)] = { id };
  return tiles;
}

describe('reading the Temple Console', () => {
  it('reads every square of a real temple', () => {
    const seen = Object.fromEntries(
      read.board.flatMap((t, i) => (t ? [[nameOf(i), `${t.id}${t.tier ? ` ${t.tier}${t.raised ? '+' : ''}` : ''}`]] : [])),
    );
    expect(seen).toEqual(TEMPLE);
    expect(read.unsure).toEqual([]);
    expect(looksLikeTemple(read)).toBe(true);
  });

  it('sees the doorways the rules give', () => {
    read.board.forEach((tile, i) => {
      if (!tile) return;
      SIDES[i]!.forEach((j, side) => {
        if (j < 0) return;
        const other = read.board[j];
        expect(read.cells[i]!.sides[side], `${nameOf(i)} to ${nameOf(j)}`).toBe(!!other && linked(tile.id, other.id));
      });
    });
    // A Path's stubs count as open though nothing is there yet.
    expect(read.board[at('E8')]!.sides).toEqual([true, true, true, true]);
  });

  it('takes nothing else for a temple', () => {
    const blank: Bitmap = { data: new Uint8Array(1920 * 1080 * 4).fill(40), width: 1920, height: 1080 };
    expect(looksLikeTemple(readTemple(blank))).toBe(false);
  });

  it('reads the board again for what has changed', () => {
    const { grid, board: before } = handRead;
    expect(rereadBoard(handShot, grid, before)).toEqual({ board: before, unsure: [] });
    const after = rereadBoard(built(handShot, at('F7'), at('F6')), grid, before).board;
    expect(after.flatMap((t, i) => (t && !before[i] ? [`${t.id} ${nameOf(i)}`] : []))).toEqual(['synthflesh F7']);
    // Only the board's own part of the screen, the rest black, will do.
    const { x, y, width, height } = boardArea(grid);
    const part: Bitmap = { ...handShot, data: new Uint8Array(handShot.data.length) };
    for (let r = y; r < y + height; r++) part.data.set(handShot.data.subarray((r * part.width + x) * 4, (r * part.width + x + width) * 4), (r * part.width + x) * 4);
    expect(rereadBoard(part, grid, before).board).toEqual(before);
    // Rooms under a tooltip stay.
    const covered: Bitmap = { ...handShot, data: new Uint8Array(handShot.data.length).fill(12) };
    expect(rereadBoard(covered, grid, before).board).toEqual(before);
  });

  it('reads the dealt cards, the one picked up included', () => {
    expect(readHand(shot, read.grid)).toEqual({ cards: [], unknown: [] });
    const { cards, unknown } = readHand(handShot, handRead.grid);
    // The first Path opens only on its two upper sides.
    expect(names(cards.map((c) => c.card))).toEqual(['synthflesh', 'path 1001', 'armoury', 'path 1111', 'synthflesh']);
    expect(unknown).toEqual([]);
    // The stack closes up as cards go.
    for (const left of [[1, 2, 3, 4], [1, 3, 4], [3, 2], [1], []]) {
      const some = readHand(dealt(handShot, left), handRead.grid).cards;
      expect(names(some.map((c) => c.card))).toEqual(left.map((n) => names(cards.map((c) => c.card))[n]));
    }
  });

  it('reads the medallions', () => {
    expect(readMedallions(shot)).toEqual([]);
    expect(readMedallions(handShot).map((m) => m.room ?? m.id)).toEqual(['tier', 'generator', 'tier', 'armoury']);
  });
});

describe('temple rules', () => {
  it('works out the tiers the game shows', () => {
    // A Sacrificial Chamber rises with the rooms given to it, which the board doesn't show: its tier is as read.
    const view = viewBoard(read.board.map((t) => (t && t.id !== 'sacrificial' ? { ...t, tier: undefined } : t)), 4);
    const wrong = read.board.flatMap((t, i) => (t?.tier && t.tier !== view.tiers[i] ? [nameOf(i)] : []));
    expect(wrong).toEqual([]);
    // The red lines on screen.
    expect(view.powered.flatMap((n, i) => (n && view.ids[i] === 'path' ? [nameOf(i)] : []))).toEqual(['E6', 'E7', 'E8']);
    expect(view.atziri).toBe(true);
    expect(view.architect).toBe(false);
    expect(builtRooms(view)).toBe(20);
  });

  it('powers rooms as far as the console lights them up', () => {
    // With a tier 1 Generator: a square beside the second Path gains from it, one beside the third doesn't.
    const line = { E8: 'path', E7: 'path', E6: 'path', E5: 'generator' } as const;
    expect(viewBoard(board({ ...line, F7: 'synthflesh' })).tiers[at('F7')]).toBe(2);
    expect(viewBoard(board({ ...line, F8: 'synthflesh' })).tiers[at('F8')]).toBe(1);
  });

  it('keeps out of the walls of a Path', () => {
    const tiles = board({ E8: 'path', F8: 'garrison' });
    expect(viewBoard(tiles).reached[at('F8')]).toBe(true);
    tiles[at('E8')] = { id: 'path', sides: [true, false, true, false] };
    expect(viewBoard(tiles).reached[at('F8')]).toBe(false);
  });

  it('opens rooms only into what they work with', () => {
    expect(linked('garrison', 'armoury')).toBe(true);
    expect(linked('garrison', 'smithy')).toBe(false);
    expect(linked('garrison', 'path')).toBe(true);
    expect(linked('smithy', 'architect')).toBe(true);
  });

  it('turns a Garrison into Legion or Transcendent Barracks', () => {
    const legion = viewBoard(board({ E8: 'garrison', E7: 'spymaster' }));
    expect(legion.ids[at('E8')]).toBe('legion');
    const transcendent = viewBoard(board({ E8: 'garrison', E7: 'synthflesh' }));
    expect(transcendent.ids[at('E8')]).toBe('transcendent');
  });

  it('loses the ends of a chain first, unless a boss room holds it', () => {
    const chain = { E8: 'garrison', E7: 'armoury', E6: 'smithy', E5: 'golem' } as const;
    expect(viewBoard(board(chain)).loose.map(nameOf)).toEqual(['E5']);
    const held = viewBoard(board({ ...chain, E4: 'architect' }));
    expect(held.loose).toEqual([]);
    expect(held.held.map(nameOf).sort()).toEqual(['E5', 'E6', 'E7', 'E8']);
  });

  it('expects as many losses as players counted, or one more', () => {
    for (const [rooms, lost] of [[57, 7], [63, 8], [64, 9]] as const) {
      expect(expectedLosses(rooms)).toBeGreaterThanOrEqual(lost);
      expect(expectedLosses(rooms)).toBeLessThanOrEqual(lost + 1);
    }
  });
});

describe('planSnake', () => {
  /** Every room goes on a free square, through a doorway of one already walked to. */
  function checkOrder(start: Board, plan: SnakePlan, hand: readonly Card[] = []): void {
    const now: (Tile | null)[] = start.map((t) => t ?? null);
    const used = new Set<number>();
    for (const { cell, id, card } of plan.steps) {
      expect(now[cell], nameOf(cell)).toBeNull();
      if (card !== undefined) {
        expect(hand[card]!.id).toBe(id);
        expect(used.has(card)).toBe(false);
        used.add(card);
      }
      const { reached } = viewBoard(now);
      const sides = card === undefined ? undefined : hand[card]!.sides;
      now[cell] = { id, ...(sides ? { sides } : {}) };
      const after = viewBoard(now);
      expect(NEIGHBOURS[cell]!.some((j) => reached[j] && after.doors[cell]!.includes(j)), `${id} on ${nameOf(cell)}`).toBe(true);
    }
    start.forEach((t, i) => {
      if (t) expect(plan.board[i]).toEqual(t);
    });
    expect([...used, ...plan.unused].sort((a, b) => a - b)).toEqual(hand.map((_, n) => n));
  }

  it('fills an open board with one long snake that never opens into itself', () => {
    const start = board({ H4: 'architect' });
    const plan = planSnake(start, { cap: 4 });
    checkOrder(start, plan);
    expect(plan.chain[0]).toBe(ENTRANCE);
    expect(plan.chain.length).toBeGreaterThanOrEqual(45);
    expect(plan.view.architect || plan.view.atziri).toBe(true);
    expect(plan.anchored.length).toBeGreaterThanOrEqual(38);
    // Enough spares beside it for a close to take.
    expect(plan.view.loose.length).toBeGreaterThanOrEqual(plan.losses);
    // No shortcuts: each room of the chain opens into the one before and after it, and no other.
    const chain = new Map(plan.chain.map((cell, n) => [cell, n]));
    for (const [cell, n] of chain) {
      for (const j of plan.view.doors[cell]!) if (chain.has(j)) expect(Math.abs(chain.get(j)! - n), `${nameOf(cell)} to ${nameOf(j)}`).toBe(1);
    }
  });

  it('finds a snake as good or better the longer it looks', () => {
    const start = board({ H4: 'architect' });
    const [quick, slow] = [300, 2400].map((width) => planSnake(start, { cap: 4, width }));
    expect(slow!.score).toBeGreaterThanOrEqual(quick!.score);
  });

  it('grows a real temple, the hand first', () => {
    const hand: Card[] = [{ id: 'garrison' }, { id: 'armoury' }, { id: 'path', sides: [true, false, true, false] }, { id: 'smithy' }];
    const plan = planSnake(read.board, { cap: 4, hand });
    checkOrder(read.board, plan, hand);
    expect(plan.steps.slice(0, hand.length - plan.unused.length).every((s) => s.card !== undefined)).toBe(true);
    expect(plan.unused.length).toBeLessThanOrEqual(1);
    // It reaches the Architect as well as Atziri, and grows by more than half.
    expect(plan.view.architect && plan.view.atziri).toBe(true);
    expect(builtRooms(plan.view)).toBeGreaterThan(30);
  });

  it('leaves squares it was told not to use, and cards with nowhere to go', () => {
    const start = emptyBoard();
    const around = NEIGHBOURS[ENTRANCE]!;
    const plan = planSnake(start, { hand: [{ id: 'garrison' }], blocked: around });
    expect(plan.steps).toEqual([]);
    expect(plan.unused).toEqual([0]);
  });

  const cardsOn = (p: SnakePlan) => p.steps.flatMap((s) => (s.card === undefined ? [] : [`${s.id} ${nameOf(s.cell)}`]));

  it('puts a real hand where the game takes it', () => {
    const hand = cardsOf(handShot);
    const plan = planSnake(handRead.board, { cap: 4, hand });
    checkOrder(handRead.board, plan, hand);
    // The squares the console lit up for a Synthflesh Lab, the card picked up in the picture.
    const lit = ['C7', 'D8', 'D9', 'F7', 'F8', 'F9'];
    const labs = plan.steps.filter((s) => s.card !== undefined && s.id === 'synthflesh').map((s) => nameOf(s.cell));
    expect(labs).toHaveLength(2);
    for (const cell of labs) expect(lit).toContain(cell);
  });

  it('goes on from a dealt Path only where it opens', () => {
    // Two rooms that don't open into each other, and three squares: they need the Path between them.
    const free = ['E8', 'E7', 'D8'];
    const blocked = [...emptyBoard().keys()].filter((i) => i !== ENTRANCE && !free.includes(nameOf(i)));
    const now = (sides: Card['sides']) => {
      const hand: Card[] = [{ id: 'path', sides }, { id: 'vault' }, { id: 'golem' }];
      const plan = planSnake(emptyBoard(), { hand, blocked });
      checkOrder(emptyBoard(), plan, hand);
      return cardsOn(plan).sort();
    };
    expect(now([true, false, true, true])).toEqual([expect.stringMatching(/golem (E7|D8)/), 'path E8', expect.stringMatching(/vault (E7|D8)/)]);
    // It opens onto neither square, or not onto the entrance.
    for (const sides of [[false, true, true, false], [true, true, false, true]] as Card['sides'][]) expect(now(sides)).not.toContain('path E8');
  });

  it('keeps every other card where it was as they are placed', () => {
    const hand = cardsOf(handShot);
    const plan = planSnake(handRead.board, { cap: 4, hand });
    const [first] = plan.steps.filter((s) => s.id === 'synthflesh' && s.card !== undefined);
    const rest = cardsOn(plan).filter((c) => c !== `synthflesh ${nameOf(first!.cell)}`);
    const was = { board: handRead.board, hand };
    // One Synthflesh Lab goes down on its square (drawn like the one on F6), and its card is gone.
    const without = dealt(handShot, first!.card === 0 ? [1, 2, 3, 4] : [0, 1, 2, 3]);
    const after = built(without, first!.cell, at('F6'));
    const now = { board: readTemple(after).board, hand: cardsOf(after) };
    expect(now.board[first!.cell]?.id).toBe('synthflesh');
    const next = followPlan(plan, was, now, 4)!;
    expect(cardsOn(next)).toEqual(rest);
    for (const s of next.steps) if (s.card !== undefined) expect(now.hand[s.card]!.id).toBe(s.id);
    // The pointer still over the new room: it's taken to be where it should go, and seen on the next look.
    const hidden = followPlan(plan, was, { ...now, board: handRead.board }, 4)!;
    expect(cardsOn(hidden)).toEqual(rest);
    expect(cardsOn(followPlan(hidden, { ...now, board: handRead.board }, now, 4)!)).toEqual(rest);
    // Somewhere else, or other cards: that takes a new plan.
    const elsewhere = readTemple(built(without, at('D9'), at('F6'))).board;
    expect(followPlan(plan, was, { ...now, board: elsewhere }, 4)).toBeUndefined();
    expect(followPlan(plan, was, { ...was, hand: [...hand, { id: 'smithy' }] }, 4)).toBeUndefined();
  });

  it('spends medallions where they do the most', () => {
    const hand = cardsOf(handShot);
    const plan = planSnake(handRead.board, { cap: 4, hand });
    const { tier, lock } = placeMedallions(handRead.board, plan, { tier: 2, lock: 1 }, 4);
    expect(tier).toHaveLength(2);
    const now = handRead.board.map((t, i) => t ?? (plan.steps.some((s) => s.cell === i && s.card !== undefined) ? plan.board[i]! : null));
    const view = viewBoard(now, 4);
    for (const cell of tier) {
      // Once a room, and never past the top.
      expect(now[cell]?.raised).toBeFalsy();
      expect(view.tiers[cell]).toBeLessThan(4);
      expect(isRoom(view.ids[cell]!)).toBe(true);
    }
    // The end of the snake: with that locked, a close can't cut into it.
    expect(view.loose).toContain(lock[0]);
    expect(view.doors[lock[0]!]).toHaveLength(1);
    // Every room at tier III already: nothing to raise without tier IV.
    const top = board({ E8: 'path', E7: 'vault' });
    expect(placeMedallions(top, planSnake(top, { blocked: [...top.keys()] }), { tier: 1, lock: 0 }, 3).tier).toEqual([]);
  });

  it('gives the same plan each time', () => {
    const cells = (p: SnakePlan) => p.steps.map((s) => `${s.id} ${nameOf(s.cell)}`);
    expect(cells(planSnake(read.board))).toEqual(cells(planSnake(read.board)));
    expect(planSnake(read.board).steps.every((s) => s.id === 'path' || isRoom(s.id))).toBe(true);
  });
});
