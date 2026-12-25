/**
 * What the pages say about Path of Building's copy: it comes with the app, so
 * there is only something to say while one is downloading, or when that failed.
 */
import type { PobEngineView } from '../../shared/trade-market-ipc';

/** Why there are no numbers when the app has no copy of PoB. `what` starts the sentence: "Its skills' numbers come from". */
export function missingText(engine: PobEngineView | undefined, what: string): string {
  return `${what} Path of Building (PoE2), and the app has no copy of it. ${engine?.message ?? ''} Check your connection and try again, or install Path of Building yourself.`.replace(/ {2,}/g, ' ');
}

/** What a waiting box says: how far a download is, else `otherwise`. */
export function workingText(engine: PobEngineView | undefined, otherwise: string): string {
  return engine?.state === 'downloading' ? `Getting Path of Building, this once... ${engine.progress ?? 0}%` : otherwise;
}
