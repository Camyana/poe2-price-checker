/**
 * Runs in an Electron utility process: works out one automatic price update
 * (core/filter/price-updates.ts). Reading a big filter, moving its items and
 * writing its spoken names takes most of a second, which in the main process
 * would hold up hotkeys and overlays while the player is in game.
 *
 * One message in, a PriceUpdateJob; one out, {ok, result} or {ok: false, error}.
 */
import { runPriceUpdate, type PriceUpdateJob, type PriceUpdateResult } from '../core/filter/price-updates';

export type PriceUpdateAnswer = { ok: true; result: PriceUpdateResult } | { ok: false; error: string };

process.parentPort.once('message', ({ data }) => {
  let answer: PriceUpdateAnswer;
  try {
    answer = { ok: true, result: runPriceUpdate(data as PriceUpdateJob) };
  } catch (err) {
    answer = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  process.parentPort.postMessage(answer);
});
