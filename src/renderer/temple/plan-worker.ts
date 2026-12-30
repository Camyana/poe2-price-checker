/**
 * Works out the temple planner's snakes off the page's own thread: a quick
 * plan first, then more thorough ones, which take seconds but keep up to half
 * as many rooms again out of reach of a close on an open board. The page ends the worker when
 * the temple or the cards change.
 */
import type { Tile, TierCap } from '../../core/temple/board';
import type { Chase } from '../../core/temple/chase';
import { planSnake, type Card, type SnakePlan } from '../../core/temple/snake';

export interface PlanJob {
  board: (Tile | null)[];
  hand: Card[];
  cap: TierCap;
  blocked: number[];
  chase?: Chase;
  /** How many chains to keep at each length, one plan for each (snake.ts). */
  widths: number[];
}

export interface PlanAnswer {
  plan: SnakePlan;
  /** No more to come. */
  done: boolean;
}

onmessage = (e: MessageEvent<PlanJob>) => {
  const { board, hand, cap, blocked, chase, widths } = e.data;
  widths.forEach((width, n) => {
    const answer: PlanAnswer = { plan: planSnake(board, { hand, cap, blocked, chase, width }), done: n === widths.length - 1 };
    postMessage(answer);
  });
};
