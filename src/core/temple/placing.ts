/**
 * Where the game lets a card be put down: the squares its console lights up.
 *
 * That takes more than a doorway (rooms.ts), and depends on which room was
 * there first:
 *  - a Path goes where one of its open sides meets an open side of a Path;
 *  - a Generator goes on an open side of a Path and nowhere else. It opens
 *    into a Thaumaturge or a Sacrificial Chamber, but only when one of those
 *    is put beside a Generator that stands there already;
 *  - any other room goes beside any Path, or beside a room that raises or
 *    changes it, or that it raises and that can still use one more of it: a
 *    Garrison with an Armoury takes no second one, though a Garrison can be
 *    put between two Armouries;
 *  - nothing hangs off the Architect, a Restricted Room or a Sealed Vault;
 *  - and `refused` has the few squares that are out for some rooms anyway.
 *
 * The rules are players' own, as the planner at
 * https://github.com/HonorCodes/a-temple-solver collects them, checked against
 * the lit squares of six real consoles (test/temple.test.ts). A room lost from
 * the middle of a chain leaves a Path that is said to take no new Paths or
 * Generators; it looks like any other, so that isn't known here.
 *
 * It works on the board as small numbers, because the search in snake.ts asks
 * a million times over.
 */
import { CELLS, NEIGHBOURS, opensOn, viewBoard, type Board, type BoardView, type Tile } from './board';
import { CONVERTS, isRestricted, isRoom, linked, ROOM_IDS, ROOMS, type RoomId } from './rooms';

// 0 empty, 1 to 16 rooms, 17 Path, 18 boss rooms, 19 Restricted Rooms, 20 closed.
export const PATH = 17;
export const BOSS = 18;
export const RESTRICTED = 19;
export const CLOSED = 20;
export const codeOf = Object.fromEntries(ROOM_IDS.map((id, n) => [id, n + 1])) as Record<RoomId, number>;
export const idOf = (code: number) => ROOM_IDS[code - 1]!;
const { garrison: GARRISON, legion: LEGION, transcendent: TRANSCENDENT, spymaster: SPYMASTER, synthflesh: SYNTHFLESH, sacrificial: SACRIFICIAL } = codeOf;
const { commander: COMMANDER, armoury: ARMOURY, alchemy: ALCHEMY, thaumaturge: THAUMATURGE, corruption: CORRUPTION, generator: GENERATOR } = codeOf;

/** LINK[a] has bit b set when a opens into b. */
export const LINK = new Int32Array(CLOSED + 1);
for (const a of ROOM_IDS) {
  for (const b of ROOM_IDS) if (linked(a, b)) LINK[codeOf[a]]! |= 1 << codeOf[b];
  LINK[codeOf[a]]! |= (1 << PATH) | (1 << BOSS) | (1 << RESTRICTED);
}
for (const c of [PATH, BOSS, RESTRICTED]) for (let b = 1; b <= RESTRICTED; b++) LINK[c]! |= 1 << b;

/** TAKES[a * 32 + b]: how many b's can be put beside an a, those there already included. */
const TAKES = new Uint8Array(32 * 32);
const ANY = 9;
for (const a of ROOM_IDS) {
  for (const b of ROOM_IDS) {
    const helped = ROOMS[b].upgradedBy[a] || (b === 'garrison' && CONVERTS[a]);
    const changes = CONVERTS[b] && (a === 'garrison' || (a === 'legion' && b === 'synthflesh'));
    TAKES[codeOf[a] * 32 + codeOf[b]] = helped || changes ? ANY : (ROOMS[a].upgradedBy[b] ?? 0);
  }
}
for (const b of ROOM_IDS) TAKES[PATH * 32 + codeOf[b]] = ANY;
for (const a of [...ROOM_IDS.map((id) => codeOf[id]), PATH]) TAKES[a * 32 + GENERATOR] = a === PATH ? ANY : 0;
TAKES[PATH * 32 + PATH] = ANY;

/** Rooms the game keeps apart: one that has either beside it takes no more of the other. */
const RIVALS = new Uint8Array(CLOSED + 1);
for (const [a, b] of [[ALCHEMY, ARMOURY], [THAUMATURGE, CORRUPTION]] as const) [RIVALS[a], RIVALS[b]] = [b, a];

/** A board as numbers, with what they don't say: which Paths have walls, and which Garrisons something has raised. */
export interface Codes {
  at: Uint8Array;
  paths: (Tile | undefined)[];
  raised: boolean[];
}

export function encode(board: Board, view: BoardView, blocked: readonly number[] = []): Codes {
  const at = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const id = view.ids[i];
    if (id) at[i] = id === 'path' ? PATH : isRoom(id) ? codeOf[id] : isRestricted(id) ? RESTRICTED : BOSS;
    else if (blocked.includes(i)) at[i] = CLOSED;
  }
  return {
    at,
    paths: board.map((t) => (t?.id === 'path' && t.sides ? t : undefined)),
    raised: board.map((t) => (t?.tier ?? 1) > 1),
  };
}

export const near = (at: Uint8Array, cell: number, code: number) => {
  let n = 0;
  for (const j of NEIGHBOURS[cell]!) if (at[j] === code) n++;
  return n;
};

/** Whether the Path on `path` opens towards `cell`. */
export function faces(codes: Codes, path: number, cell: number): boolean {
  const tile = codes.paths[path];
  return !tile || opensOn(tile, path, cell);
}

/** What a card is once it stands on this square: a Garrison beside a Synthflesh Lab or a Spymaster changes. */
export function becomes(at: Uint8Array, cell: number, card: number): number {
  if (card !== GARRISON) return card;
  return near(at, cell, SYNTHFLESH) ? TRANSCENDENT : near(at, cell, SPYMASTER) ? LEGION : card;
}

/** Whether a card can go on `cell` because of what stands on `from`. */
export function hangsOn(codes: Codes, from: number, cell: number, card: number): boolean {
  const { at } = codes;
  const host = at[from]!;
  const most = TAKES[host * 32 + card]!;
  if (!most || (most < ANY && near(at, from, card) >= most)) return false;
  return host !== PATH || (card !== PATH && card !== GENERATOR) || faces(codes, from, cell);
}

/** Squares the game keeps a room off whatever is beside them. */
export function refused(codes: Codes, cell: number, card: number): boolean {
  const { at, raised } = codes;
  const rival = RIVALS[card]!;
  if (rival) {
    let rivals = 0;
    for (const j of NEIGHBOURS[cell]!) if (at[j] === rival && (++rivals > 1 || near(at, j, card))) return true;
  }
  if (card === GARRISON) return near(at, cell, SPYMASTER) > 0 && near(at, cell, SYNTHFLESH) + near(at, cell, COMMANDER) > 0;
  if (card === SYNTHFLESH) {
    // It changes a Garrison only while nothing has raised it, and goes by Legion Barracks that have their Spymaster only on a Path.
    const onPath = near(at, cell, PATH) > 0;
    return NEIGHBOURS[cell]!.some(
      (j) => (at[j] === GARRISON && (raised[j]! || near(at, j, COMMANDER) + near(at, j, ARMOURY) > 0)) || (at[j] === LEGION && !onPath && near(at, j, SPYMASTER) > 0),
    );
  }
  if (card === SPYMASTER) return NEIGHBOURS[cell]!.some((j) => at[j] === GARRISON && commanderBehind(at, j));
  return card === SACRIFICIAL && at.includes(SACRIFICIAL);
}

/** Whether a Garrison's chain has a Commander in it, up to the next Path. Legion Barracks don't open into one. */
function commanderBehind(at: Uint8Array, garrison: number): boolean {
  const seen = new Set([garrison]);
  for (const a of seen) {
    for (const j of NEIGHBOURS[a]!) {
      if (at[j] === COMMANDER && (LINK[at[a]!]! >> COMMANDER) & 1) return true;
      if (at[j]! > 0 && at[j]! < PATH && (LINK[at[a]!]! >> at[j]!) & 1) seen.add(j);
    }
  }
  return false;
}

/** The squares the game lights up for a card on this board. */
export function openSquares(board: Board, card: { id: RoomId | 'path'; sides?: readonly boolean[] }): number[] {
  const view = viewBoard(board);
  const codes = encode(board, view);
  const code = card.id === 'path' ? PATH : codeOf[card.id];
  return [...codes.at.keys()].filter((cell) => {
    if (codes.at[cell] || refused(codes, cell, code)) return false;
    if (!NEIGHBOURS[cell]!.some((j) => view.reached[j] && hangsOn(codes, j, cell, code) && (card.id !== 'path' || opensOn(card as Tile, cell, j)))) return false;
    // A Garrison that changes must not cut anything off.
    const after = viewBoard(board.map((t, i) => (i === cell ? card : t)));
    return after.reached[cell]! && view.reached.every((was, i) => !was || after.reached[i]);
  });
}
