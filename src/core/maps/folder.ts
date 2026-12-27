import { join } from 'node:path';

/** The app's name until 0.1.18: map videos went to a folder called this. */
const OLD_NAME = 'PoE2 Price Checker';

/**
 * Where map videos and clips go when the settings name no folder: a folder of
 * the app's in the player's Videos. One made under the app's old name stays in
 * use, so the videos and clips in it are still found.
 */
export function defaultMapsFolder(videos: string, exists: (path: string) => boolean): string {
  const old = join(videos, OLD_NAME);
  return exists(old) ? old : join(videos, 'PoE2 Buddy');
}
