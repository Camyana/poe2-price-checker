import { clipItemName, isReactionClip, isTtsClipFile, itemKey } from './tts';
import { clipFileName, clipVoice, ORIGINAL_VOICE } from './voices';

/**
 * Sound files a rule can play: every .mp3 and .wav in the game's filter
 * folder, wherever it sits there. A filter names one by its path from that
 * folder ("sounds/airhorn.mp3"). Files the player adds in the designer are
 * copied into sounds/, so they stay apart from the clips named after items,
 * which the designer speaks (tts.ts).
 */

/** Folder in the game's filter folder that sounds added in the designer go in. */
export const SOUNDS_FOLDER = 'sounds';

/** The largest file the designer copies in: a drop sound is a second or two long. */
export const MAX_SOUND_BYTES = 20 * 1024 * 1024;

const MAX_NAME = 80;
/** Names Windows keeps for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * Whether a filter line can name this file: a sound the game plays, by a
 * path inside the filter folder. The game reads ";" as "or this file"
 * (pathofexile.com/item-filter/about), so a name with one can't be used.
 */
export function isSoundPath(path: unknown): path is string {
  if (typeof path !== 'string' || !isTtsClipFile(path) || /[;"\\:\u0000-\u001f]/.test(path)) return false;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/**
 * The name a file is saved under in sounds/: what the player called it,
 * without the characters Windows or a filter line can't hold, or a leading
 * "_", which marks a voice's reaction clips. Undefined when it isn't a sound
 * the game plays.
 */
export function soundFileName(name: string): string | undefined {
  if (!isTtsClipFile(name)) return undefined;
  const file = clipFileName(name);
  const dot = file.lastIndexOf('.');
  let base = file
    .slice(0, dot)
    .replace(/[<>:"|?*;#\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[_\s]+/, '')
    .slice(0, MAX_NAME)
    .replace(/[. ]+$/, '');
  if (!base || RESERVED.test(base)) base = `sound ${base}`.trim();
  return base + file.slice(dot).toLowerCase();
}

/** "sounds/air horn.mp3" -> "air horn"; "_Woah Jackpot.mp3" -> "Woah Jackpot"; "Chayula_s Catalyst.mp3" -> "Chayula's Catalyst". */
export function soundLabel(path: string): string {
  const file = clipFileName(path);
  if (isReactionClip(file)) return file.replace(/^_+|\.[^.]+$/g, '');
  if (path.startsWith(`${SOUNDS_FOLDER}/`)) return file.replace(/\.[^.]+$/, '');
  return clipItemName(file);
}

export interface SoundGroup {
  /** "yours", "folder", "names", "voice:<id>" or "dir:<path>". */
  key: string;
  label: string;
  files: string[];
}

/**
 * Sorts the folder's sounds for the picker: the player's own (sounds/), the
 * loose files in the filter folder, the item names there, then each other
 * folder. `items` are known item names, to tell a spoken name from a sound.
 */
export function groupSounds(files: readonly string[], items: Iterable<string>, voiceNames: ReadonlyMap<string, string> = new Map()): SoundGroup[] {
  const known = new Set([...items].map(itemKey));
  const groups = new Map<string, SoundGroup>();
  const add = (key: string, label: string, file: string) => {
    const group = groups.get(key);
    if (group) group.files.push(file);
    else groups.set(key, { key, label, files: [file] });
  };
  for (const file of files) {
    if (!isSoundPath(file)) continue;
    const slash = file.lastIndexOf('/');
    const voice = clipVoice(file);
    if (file.startsWith(`${SOUNDS_FOLDER}/`)) add('yours', 'Your sounds', file);
    else if (slash < 0) {
      if (!isReactionClip(file) && known.has(itemKey(clipItemName(file)))) add('names', 'Item names in your PoE folder', file);
      else add('folder', 'In your PoE folder', file);
    } else if (voice !== ORIGINAL_VOICE) add(`voice:${voice}`, `Voice: ${voiceNames.get(voice) ?? voice}`, file);
    else add(`dir:${file.slice(0, slash)}`, file.slice(0, slash), file);
  }
  const rank = (g: SoundGroup) => (g.key === 'yours' ? 0 : g.key === 'folder' ? 1 : g.key.startsWith('dir:') ? 2 : g.key === 'names' ? 3 : 4);
  const out = [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  for (const g of out) {
    // Reactions ("_Woah Jackpot") before item names: they are the ones that suit any drop.
    g.files.sort((a, b) => Number(isReactionClip(clipFileName(b))) - Number(isReactionClip(clipFileName(a))) || a.localeCompare(b));
  }
  return out;
}

/** Sounds whose label or path has every word typed. */
export function searchSounds(files: readonly string[], query: string): string[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...files];
  return files.filter((f) => {
    const text = `${soundLabel(f)} ${f}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
