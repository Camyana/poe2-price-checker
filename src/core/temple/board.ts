/**
 * The temple's 9 x 9 board: what opens into what, room tiers, Generator power,
 * and which rooms a closing temple can take away.
 *
 * Cells are numbered 0 to 80 in rows of nine. On the game's screen the board
 * stands on its corner: a step along a row goes down-right, a step down a
 * column goes down-left. The way in is the middle of the lower-left side
 * (ENTRANCE) and Atziri waits past the middle of the upper-right side
 * (ATZIRI_DOOR), one step outside the board.
 */
import { CONVERTS, isRoom, isSpecial, linked, ROOMS, type RoomId, type TileId } from './rooms';

export const SIZE = 9;
export const CELLS = SIZE * SIZE;
export const ENTRANCE = cellAt(4, 8);
export const ATZIRI_DOOR = cellAt(4, 0);

export function cellAt(col: number, row: number): number {
  return row * SIZE + col;
}
export const colOf = (cell: number) => cell % SIZE;
export const rowOf = (cell: number) => Math.floor(cell / SIZE);

/** Neighbours in the order up-right, down-right, down-left, up-left on screen; -1 past the edge. */
export const SIDES: readonly (readonly [number, number, number, number])[] = Array.from({ length: CELLS }, (_, i) => {
  const [c, r] = [colOf(i), rowOf(i)];
  return [r > 0 ? i - SIZE : -1, c < SIZE - 1 ? i + 1 : -1, r < SIZE - 1 ? i + SIZE : -1, c > 0 ? i - 1 : -1] as const;
});
export const NEIGHBOURS: readonly (readonly number[])[] = SIDES.map((s) => s.filter((n) => n >= 0));

export interface Tile {
  id: TileId;
  /** Tier as read off the screen; worked out from the neighbours when left out. */
  tier?: number;
  /** Raised by a Quipolatl's Medallion (its tier number is green). */
  raised?: boolean;
  /** A Path's open sides (SIDES order), where they are known. */
  sides?: readonly boolean[];
}
export type Board = readonly (Tile | null | undefined)[];

/** Whether a Path standing on `cell` opens on the side `to` is on; one whose sides aren't known opens on all. */
export function opensOn(path: Tile, cell: number, to: number): boolean {
  return path.sides?.[SIDES[cell]!.indexOf(to)] !== false;
}

export function emptyBoard(): (Tile | null)[] {
  const board: (Tile | null)[] = Array(CELLS).fill(null);
  board[ENTRANCE] = { id: 'path' };
  return board;
}

export interface BoardView {
  /** What stands in each cell once Garrisons beside a Spymaster or Synthflesh Lab have changed. */
  ids: (TileId | undefined)[];
  /** Cells each cell opens into. */
  doors: number[][];
  /** Whether each cell can be walked to from the entrance. */
  reached: boolean[];
  /** Tier the neighbours, power and medallions give each room (0 for anything without tiers). */
  tiers: number[];
  /** Generators that power each room, or each Path (steps of power left), from 0. */
  powered: number[];
  /**
   * Rooms a closing temple can take outright: walked to, and nothing past them
   * would be cut off. The rest only go once these run out, and leave a Path.
   */
  loose: number[];
  /** Rooms (not Paths or the game's own) that can be walked to and aren't loose. */
  held: number[];
  /** Atziri's Chamber or the Architect can be walked to. */
  atziri: boolean;
  architect: boolean;
}

/** Tier 4 needs the Atlas passive Transcendent Progress. */
export type TierCap = 3 | 4;

/**
 * Steps a Generator's power goes at tiers 1 to 4, the room it ends in
 * included: with a tier 1 Generator the console lights up a square beside the
 * second Path as an upgrade for a Synthflesh Lab, and not one beside the third.
 */
const POWER_REACH = [0, 3, 4, 5, 5];

export function viewBoard(board: Board, cap: TierCap = 3): BoardView {
  const ids: (TileId | undefined)[] = Array.from({ length: CELLS }, (_, i) => board[i]?.id);
  const near = (i: number, id: TileId) => NEIGHBOURS[i]!.reduce((n, j) => n + (ids[j] === id ? 1 : 0), 0);
  for (let i = 0; i < CELLS; i++) {
    if (ids[i] !== 'garrison' && ids[i] !== 'legion') continue;
    if (near(i, 'synthflesh')) ids[i] = CONVERTS.synthflesh;
    else if (ids[i] === 'garrison' && near(i, 'spymaster')) ids[i] = CONVERTS.spymaster;
  }
  // A room put beside a Path gets a doorway even where the Path had a wall, all but a Generator.
  const faces = (i: number, j: number) => ids[i] !== 'path' || opensOn(board[i]!, i, j);
  const joined = (i: number, j: number) => {
    const [a, b] = [ids[i]!, ids[j]!];
    if (a === 'path' && b === 'path') return faces(i, j) || faces(j, i);
    return linked(a, b) && ((a !== 'generator' && b !== 'generator') || (faces(i, j) && faces(j, i)));
  };
  const doors = ids.map((a, i) => (a ? NEIGHBOURS[i]!.filter((j) => ids[j] !== undefined && joined(i, j)) : []));

  const reached = walk(doors, ids[ENTRANCE] ? ENTRANCE : -1);
  const tiers: number[] = Array(CELLS).fill(0);
  const powered: number[] = Array(CELLS).fill(0);
  // Rooms are only ever added, so none drops below the tier it was read at (a Sacrificial Chamber's comes from its sacrifices).
  const raise = (i: number, tier: number) => {
    const medallion = board[i]?.raised ? 1 : 0;
    return Math.min(cap, Math.min(3, Math.max(tier, (board[i]?.tier ?? 0) - medallion)) + medallion);
  };

  const fromNeighbours = (i: number, id: RoomId) => {
    let tier = ROOMS[id].startTier ?? 1;
    let same = 0;
    for (const [kind, upTo] of Object.entries(ROOMS[id].upgradedBy) as [RoomId, number][]) {
      const n = near(i, kind);
      // A Commander's count is one total over Garrisons and Transcendent Barracks.
      if (id === 'commander') same += n;
      else if (id !== 'surgeon' && id !== 'thaumaturge') tier += Math.min(n, upTo);
    }
    return id === 'commander' ? Math.max(1, Math.min(3, same)) : tier;
  };
  for (let i = 0; i < CELLS; i++) {
    const id = ids[i];
    if (id && isRoom(id)) tiers[i] = raise(i, fromNeighbours(i, id));
  }
  // A Thaumaturge follows the tier of the Sacrificial Chamber beside it, a Flesh Surgeon its Synthflesh Lab's.
  const follow = (follower: RoomId, leader: RoomId) => {
    for (let i = 0; i < CELLS; i++) {
      if (ids[i] !== follower) continue;
      const led = NEIGHBOURS[i]!.filter((j) => ids[j] === leader).map((j) => Math.max(tiers[j]!, board[j]?.tier ?? 0));
      tiers[i] = raise(i, Math.max(1, ...led));
    }
  };
  follow('thaumaturge', 'sacrificial');
  for (let i = 0; i < CELLS; i++) if (ids[i] === 'generator') tiers[i] = raise(i, fromNeighbours(i, 'generator'));

  // Power runs along Paths from each Generator; every room beside a powered Path gets it once per Generator.
  for (let g = 0; g < CELLS; g++) {
    if (ids[g] !== 'generator' || !reached[g]) continue;
    const reach = POWER_REACH[Math.max(tiers[g]!, board[g]?.tier ?? 0)]!;
    const steps = new Map<number, number>([[g, 0]]);
    const rooms = new Set<number>();
    for (const [at, step] of steps) {
      for (const j of doors[at]!) {
        if (ids[j] === 'path' && step < reach && !steps.has(j)) steps.set(j, step + 1);
        else if (at !== g && isRoom(ids[j]!) && j !== g && step < reach) rooms.add(j);
      }
    }
    for (const [at, step] of steps) if (at !== g) powered[at] = Math.max(powered[at]!, reach - step + 1);
    for (const j of rooms) powered[j]!++;
  }
  for (let i = 0; i < CELLS; i++) {
    const id = ids[i];
    if (id && isRoom(id) && ROOMS[id].power) tiers[i] = raise(i, fromNeighbours(i, id) + Math.min(ROOMS[id].power!, powered[i]!));
  }
  follow('surgeon', 'synthflesh');

  const cuts = cutCells(doors, reached);
  const loose: number[] = [];
  const held: number[] = [];
  for (let i = 0; i < CELLS; i++) {
    const id = ids[i];
    if (!id || !reached[i] || isSpecial(id) || i === ENTRANCE) continue;
    // Atziri's Chamber hangs off its door, outside the board.
    if (cuts[i] || i === ATZIRI_DOOR) {
      if (id !== 'path') held.push(i);
    } else {
      loose.push(i);
    }
  }
  return {
    ids,
    doors,
    reached,
    tiers,
    powered,
    loose,
    held,
    atziri: reached[ATZIRI_DOOR]!,
    architect: ids.some((id, i) => id === 'architect' && reached[i]),
  };
}

function walk(doors: readonly (readonly number[])[], from: number): boolean[] {
  const seen: boolean[] = Array(CELLS).fill(false);
  if (from < 0) return seen;
  seen[from] = true;
  const queue = [from];
  for (const at of queue) {
    for (const j of doors[at]!) {
      if (seen[j]) continue;
      seen[j] = true;
      queue.push(j);
    }
  }
  return seen;
}

/** Cells whose loss would cut others off from the entrance (articulation points), by one depth-first walk. */
function cutCells(doors: readonly (readonly number[])[], reached: readonly boolean[]): boolean[] {
  const cut: boolean[] = Array(CELLS).fill(false);
  if (!reached[ENTRANCE]) return cut;
  const order: number[] = Array(CELLS).fill(-1);
  const low: number[] = Array(CELLS).fill(0);
  let count = 0;
  const visit = (at: number, parent: number) => {
    order[at] = low[at] = count++;
    for (const j of doors[at]!) {
      if (j === parent) continue;
      if (order[j]! >= 0) {
        low[at] = Math.min(low[at]!, order[j]!);
        continue;
      }
      visit(j, at);
      low[at] = Math.min(low[at]!, low[j]!);
      if (parent >= 0 && low[j]! >= order[at]!) cut[at] = true;
    }
  };
  visit(ENTRANCE, -1);
  return cut;
}

/**
 * Rooms a closing temple takes. The game doesn't say; players with the Atlas's
 * "reduced Temple Destabilisation" passives measured 57 rooms losing 7, 63
 * losing 8 and 64 losing 9 on 1.0. This stays at or just over those.
 * Killing the Architect or Atziri takes about three times as many.
 */
export function expectedLosses(rooms: number): number {
  return Math.ceil(rooms * 0.14);
}

/** Rooms and Paths that count towards the temple's size: everything walked to but the entrance and the game's own. */
export function builtRooms(view: BoardView): number {
  return view.ids.filter((id, i) => id && view.reached[i] && i !== ENTRANCE && !isSpecial(id)).length;
}
