/**
 * The temple's medallions: what each does, and where the ones the player
 * holds do the most good. Names and effects are poe2db's
 * (https://poe2db.tw/us/Atziris_Temple, 1.0).
 *
 * A Uromoti's Medallion adds a room, so snake.ts plans it like a card
 * (Card.medallion). The two placed on a room already standing are placed
 * here: Quipolatl's (one tier up, once a room) and Juatalotli's (the room
 * isn't taken by the next close). The rest don't touch the board's squares.
 */
import { builtRooms, CELLS, viewBoard, type Board, type BoardView, type TierCap } from './board';
import { ICONS, isRoom, ROOMS } from './rooms';
import { roomWorth, templeWorth, type SnakePlan } from './snake';

export type MedallionId = 'room' | 'tier' | 'lock' | 'reroll-cards' | 'reroll-reward' | 'extra-reward' | 'capacity' | 'crystals' | 'waystone';

export interface MedallionInfo {
  name: string;
  /** The game's art (MedallionX.webp on poe2db). */
  art: string;
  /** What it does, for the ones with no square to show. */
  does: string;
}

export const MEDALLIONS: Record<MedallionId, MedallionInfo> = {
  room: { name: "Uromoti's Medallion", art: 'BonusRoom', does: 'Adds a room' },
  tier: { name: "Quipolatl's Medallion", art: 'LevelUpRoom', does: 'Raises a room by one tier' },
  lock: { name: "Juatalotli's Medallion", art: 'PreventDeletionOfRoom', does: 'Saves a room from the next close' },
  'reroll-cards': { name: "Puhuarte's Medallion", art: 'RerollRemainingRewardRoom', does: 'Rerolls the room cards you have left' },
  'reroll-reward': { name: "Hayoxi's Medallion", art: 'RerollRewardRoom', does: 'Rerolls a Restricted Room' },
  'extra-reward': { name: "Estazunti's Medallion", art: 'ExtraRewardRoom', does: 'One more Restricted Room after killing the Architect' },
  capacity: { name: "Azcapa's Medallion", art: 'IncreaseMaxMedallions', does: 'Lets you hold one more medallion' },
  crystals: { name: "Xopec's Medallion", art: 'IncreaseMaxTokens', does: 'Lets you hold 6 more crystals' },
  waystone: { name: "Zantipi's Medallion", art: 'RandomWaystoneModifier', does: 'Adds a modifier to the whole temple' },
};

export const medallionIcon = (id: MedallionId) => `${ICONS}Medallion${MEDALLIONS[id].art}.webp`;

/** Rooms to use the medallions on, best first; fewer than held when no more rooms would gain. */
export interface MedallionTargets {
  tier: number[];
  lock: number[];
}

/** The temple with the plan's cards (and room medallions) down, and nothing that is still to come. */
export function withCards(board: Board, plan: SnakePlan): Board {
  const now = [...board];
  for (const step of plan.steps) if (step.card !== undefined) now[step.cell] = plan.board[step.cell]!;
  return now;
}

/**
 * Picks the rooms for `held` medallions, going by the temple with the cards
 * down and by the one the plan is heading for: a room that is raised should be
 * worth it today, and still be there when the snake is done.
 */
export function placeMedallions(board: Board, plan: SnakePlan, held: { tier: number; lock: number }, cap: TierCap): MedallionTargets {
  const targets: MedallionTargets = { tier: [], lock: [] };
  let now = withCards(board, plan);
  let final: Board = plan.board;
  const raise = (on: Board, cell: number): Board =>
    on.map((t, i) => (i === cell && t ? { ...t, raised: true, ...(t.tier ? { tier: t.tier + 1 } : {}) } : t));
  while (targets.tier.length < held.tier) {
    const view = viewBoard(now, cap);
    const [worthNow, worthThen] = [templeWorth(now, cap), templeWorth(final, cap)];
    let best: { cell: number; gain: number } | undefined;
    for (let cell = 0; cell < CELLS; cell++) {
      const id = view.ids[cell];
      if (!id || !isRoom(id) || ROOMS[id].tiers.length < 2 || !view.reached[cell] || now[cell]!.raised) continue;
      const raised = raise(now, cell);
      if (viewBoard(raised, cap).tiers[cell]! <= view.tiers[cell]!) continue;
      const gain = templeWorth(raised, cap) - worthNow + templeWorth(raise(final, cell), cap) - worthThen;
      if (gain > 0 && (!best || gain > best.gain)) best = { cell, gain };
    }
    if (!best) break;
    targets.tier.push(best.cell);
    now = raise(now, best.cell);
    final = raise(final, best.cell);
  }
  if (held.lock) targets.lock = locks(viewBoard(now, cap), plan).slice(0, held.lock);
  return targets;
}

/** What each further room counts for that only the locked one keeps from being next. */
const BEHIND = 3;

/**
 * Rooms a close could take outright, the dearest first: its own worth, and
 * the run of rooms behind it. The end of a snake that hangs on no boss room
 * comes out on top, because with that room safe the rest can't be cut off.
 */
function locks(view: BoardView, plan: SnakePlan): number[] {
  const spares = new Set(plan.steps.filter((s) => s.role === 'spare').map((s) => s.cell));
  if (!builtRooms(view)) return [];
  return view.loose
    .filter((cell) => isRoom(view.ids[cell]!) && !spares.has(cell))
    .map((cell) => ({ cell, worth: roomWorth(view, cell) + BEHIND * runBehind(view, cell) }))
    .sort((a, b) => b.worth - a.worth)
    .map((l) => l.cell);
}

/** Rooms in a row behind a dead end, up to the first fork. */
function runBehind(view: BoardView, end: number): number {
  let rooms = 0;
  let from = end;
  let at = view.doors[end]!.length === 1 ? view.doors[end]![0]! : -1;
  while (at >= 0 && view.doors[at]!.length === 2) {
    if (isRoom(view.ids[at]!)) rooms++;
    const next = view.doors[at]!.find((j) => j !== from)!;
    [from, at] = [at, next];
  }
  return rooms;
}
