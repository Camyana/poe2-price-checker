/**
 * What a temple can be steered towards besides its size: the Architect, or
 * Atziri. Counted in rooms still to be placed before the way there is open.
 *
 * Atziri takes two things in the same visit: a room on the square before her
 * door (ATZIRI_DOOR), and the way to the Royal Access Chamber, which comes
 * from the Architect's console. A Restricted Room is gone after the visit
 * that could reach it, so the door comes first and the chamber last.
 */
import { ATZIRI_DOOR, CELLS, NEIGHBOURS, viewBoard, type Board, type BoardView } from './board';
import { isSpecial } from './rooms';

export type Chase = 'architect' | 'atziri';

export interface ToGo {
  /** Rooms still to place until each is reached, 0 once it is; undefined for one that isn't on the board. */
  architect?: number;
  door?: number;
  access?: number;
}

/** For a room that can't be got to over the squares that are free. */
export const FAR = 30;

/** Steps over free squares from each of them to the nearest of `goals`; FAR where there is no way. */
export function stepsTo(free: (cell: number) => boolean, goals: readonly number[]): Uint8Array {
  const steps = new Uint8Array(CELLS).fill(FAR);
  const queue = goals.filter(free);
  for (const g of queue) steps[g] = 0;
  for (const a of queue) {
    for (const j of NEIGHBOURS[a]!) {
      if (steps[j] !== FAR || !free(j)) continue;
      steps[j] = Math.min(FAR - 1, steps[a]! + 1);
      queue.push(j);
    }
  }
  return steps;
}

/** The squares that would open Atziri's door: its own, or those beside a room that stands there unreached. */
export const toDoor = (view: BoardView) => (view.ids[ATZIRI_DOOR] ? NEIGHBOURS[ATZIRI_DOOR]!.filter((j) => !view.ids[j]) : [ATZIRI_DOOR]);

/** The squares that would open the way to what is chased, one list for each part still to do, the first to do first. */
export function goalsOf(view: BoardView, chase: Chase): number[][] {
  const beside = (id: 'architect' | 'access') => {
    const cell = view.ids.indexOf(id);
    return cell < 0 || view.reached[cell] ? [] : [NEIGHBOURS[cell]!.filter((j) => !view.ids[j])];
  };
  if (chase === 'architect') return beside('architect');
  // No Royal Access Chamber yet: the Architect's console has it.
  return [...(view.atziri ? [] : [toDoor(view)]), ...beside(view.ids.includes('access') ? 'access' : 'architect')];
}

/** Squares beside a Royal Access Chamber that has to wait until Atziri's door is reached. */
export function keptClear(view: BoardView): number[] {
  const access = view.ids.indexOf('access');
  return access < 0 || access === ATZIRI_DOOR || view.atziri || view.reached[access] ? [] : NEIGHBOURS[access]!.filter((j) => j !== ATZIRI_DOOR);
}

/** Rooms to place until one stands on a goal. */
export function roomsTo(view: BoardView, goals: readonly number[], blocked: readonly number[] = []): number {
  const steps = stepsTo((cell) => !view.ids[cell] && !blocked.includes(cell), goals);
  let least = FAR;
  for (let i = 0; i < CELLS; i++) {
    // Nothing hangs off the game's own rooms.
    if (!view.reached[i] || isSpecial(view.ids[i]!) || view.ids[i] === 'vault') continue;
    for (const j of NEIGHBOURS[i]!) if (!view.ids[j]) least = Math.min(least, steps[j]! + 1);
  }
  return Math.min(FAR, least);
}

export function toGo(board: Board): ToGo {
  const view = viewBoard(board);
  const to = (id: 'architect' | 'access') => {
    const cell = view.ids.indexOf(id);
    if (cell < 0) return undefined;
    return view.reached[cell] ? 0 : roomsTo(view, NEIGHBOURS[cell]!);
  };
  return { architect: to('architect'), door: view.atziri ? 0 : roomsTo(view, toDoor(view)), access: to('access') };
}
