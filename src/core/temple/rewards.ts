/**
 * Where the Restricted Rooms from the Architect's console go. Killing the
 * Architect offers a hand of them (six seen) and lights up as many squares as
 * the player may place (three, one more with an Estazunti's Medallion). The game
 * picks the squares, and every card goes on any of them
 * (https://github.com/HonorCodes/a-temple-solver), so what's left to choose
 * is which cards, and which of them goes where it is reached soonest.
 *
 * A Restricted Room is gone after the first visit that could reach it. For
 * the vaults that only means looting them then. The Royal Access Chamber is
 * lost unless Atziri's door (ATZIRI_DOOR) is reached in the same visit, so it
 * never goes where it would open before that.
 */
import { ATZIRI_DOOR, NEIGHBOURS, viewBoard, type Board, type BoardView } from './board';
import { FAR, roomsTo, stepsTo, toDoor, type Chase } from './chase';
import { isRestricted, type RestrictedId } from './rooms';

export interface RewardStep {
  cell: number;
  id: RestrictedId;
  /** Which card on offer it is. */
  card: number;
  /** Rooms still to place until it can be reached, 0 when it opens at once; FAR when there is no way. */
  rooms: number;
}

export interface RewardPlan {
  /** The best one first. */
  steps: RewardStep[];
  /** Cards there is no square for, or that are better left. */
  unused: number[];
}

/**
 * How much each is wanted: our own order. Currency and Lineage gems come first
 * in the planners we know of; what the Reliquary's unique is worth is on its
 * card, for the player to judge.
 */
const WORTH: Record<RestrictedId, number> = {
  'reward-currency': 10,
  'reward-gem': 8,
  'reward-unique': 6,
  'reward-socketable': 5,
  access: 4,
  'reward-tablet': 3,
  'biome-water': 2,
  'biome-mountain': 2,
  'biome-grass': 2,
  'biome-forest': 2,
  'biome-swamp': 2,
  'biome-desert': 2,
  'reward-extract': 1,
};
/** The Royal Access Chamber for a player who chases Atziri: before all the others together. */
const CHASED = 100;
/** Each room still to go to a card's square takes this share of its worth. */
const PER_ROOM = 0.9;
/** In rooms: the Royal Access Chamber beside other Restricted Rooms opens with the first of them. */
const CROWDED = 2;

export function planRewards(board: Board, offered: readonly RestrictedId[], lit: readonly number[], options: { chase?: Chase; blocked?: readonly number[] } = {}): RewardPlan {
  const { chase, blocked = [] } = options;
  const squares = lit.filter((cell) => !board[cell]);
  const worth = (id: RestrictedId) => (id === 'access' && chase === 'atziri' ? CHASED : WORTH[id]);
  let best: { steps: RewardStep[]; score: number } = { steps: [], score: 0 };
  // Few enough to try them all: no more than a handful of squares, and cards alike count once.
  const place = (n: number, chosen: { cell: number; id: RestrictedId; card: number }[]) => {
    if (n < squares.length) {
      place(n + 1, chosen);
      const tried = new Set<RestrictedId>();
      offered.forEach((id, card) => {
        if (tried.has(id) || chosen.some((c) => c.card === card)) return;
        tried.add(id);
        place(n + 1, [...chosen, { cell: squares[n]!, id, card }]);
      });
      return;
    }
    if (!chosen.length) return;
    const away = roomsAway(board, chosen, blocked);
    if (!away) return;
    const steps = chosen.map((c, i) => ({ ...c, rooms: away[i]!.rooms, share: worth(c.id) * PER_ROOM ** away[i]!.counts }));
    const score = steps.reduce((sum, s) => sum + s.share, 0);
    if (score <= best.score + 1e-9) return;
    steps.sort((a, b) => b.share - a.share);
    best = { steps: steps.map(({ cell, id, card, rooms }) => ({ cell, id, card, rooms })), score };
  };
  place(0, []);
  const placed = new Set(best.steps.map((s) => s.card));
  return { steps: best.steps, unused: offered.flatMap((_, n) => (placed.has(n) ? [] : [n])) };
}

/** How far each of these is from being reached, and what that counts for; undefined when it would cost the Royal Access Chamber. */
function roomsAway(board: Board, chosen: readonly { cell: number; id: RestrictedId }[], blocked: readonly number[]): { rooms: number; counts: number }[] | undefined {
  const next = [...board];
  for (const { cell, id } of chosen) next[cell] = { id };
  const now = viewBoard(next);
  const early = now.ids.indexOf('access');
  if (early >= 0 && now.reached[early] && !now.atziri && !viewBoard(board).reached[early]) return undefined;
  // Those that open now are gone, their squares free again, by the time another room can be placed.
  const opened = (cell: number) => now.reached[cell]! && isRestricted(now.ids[cell]!);
  const view = next.some((t, cell) => t && opened(cell)) ? viewBoard(next.map((t, cell) => (t && opened(cell) ? null : t))) : now;
  return chosen.map(({ cell, id }) => {
    if (now.reached[cell]) return { rooms: 0, counts: 0 };
    const group = opensWith(view, cell);
    const beside = [...new Set(group.flatMap((a) => NEIGHBOURS[a]!))].filter((j) => !view.ids[j] && !blocked.includes(j));
    const rooms = roomsTo(view, beside, blocked);
    if (id !== 'access' || view.atziri || cell === ATZIRI_DOOR) return { rooms, counts: rooms };
    // The way to the door comes first, and the one to the chamber can go on from there.
    const steps = stepsTo((c) => !view.ids[c] && !blocked.includes(c), beside);
    const fromDoor = Math.min(steps[ATZIRI_DOOR]!, ...NEIGHBOURS[ATZIRI_DOOR]!.map((j) => steps[j]! + 1));
    return { rooms, counts: Math.min(FAR, roomsTo(view, toDoor(view), blocked) + Math.min(rooms, fromDoor)) + (group.length > 1 ? CROWDED : 0) };
  });
}

/** The Restricted Rooms that are reached together with this one: those it opens into. */
function opensWith(view: BoardView, cell: number): number[] {
  const group = [cell];
  for (const a of group) for (const j of view.doors[a]!) if (isRestricted(view.ids[j]!) && !group.includes(j)) group.push(j);
  return group;
}
