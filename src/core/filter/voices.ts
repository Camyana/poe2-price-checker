import { blocks, parseFilter, serializeFilter, type FilterDocument } from './document';
import { clampVolume, isReactionClip, isTtsClipFile, matchClips, type ClipMatch } from './tts';

/**
 * Voice packs: sets of spoken-name and reaction clips in one voice ("Arena
 * Announcer", "Ship AI"…). The app ships them in a voices folder; saving a
 * filter with a pack chosen copies the pack into the game's filter folder,
 * under voices/<id>/, and the filter's CustomAlertSound lines point there.
 *
 * "original" is not a pack: it is the clips sitting in the filter folder
 * itself, used exactly as before packs existed.
 */

/** The voice made of the clips in the filter folder root. */
export const ORIGINAL_VOICE = 'original';

/** Folder in the game's filter folder that installed packs go in. */
export const VOICES_FOLDER = 'voices';

/** A pack as the app lists it (from its pack.json and folder). */
export interface VoicePackInfo {
  id: string;
  name: string;
  /** One line about how it sounds. */
  blurb: string;
  /** Sort order on the voice cards. */
  order: number;
  /** Clip files (item names and "_" reactions), without the previews. */
  files: string[];
  /** Clips to play on the voice card: an intro line and an item. */
  preview: { intro?: string; item?: string };
  /**
   * The pack's sample: a few clips (pack.json "sample", only files it has)
   * for players who want just the big drops named. Missing: no sample.
   */
  sample?: string[];
}

/** How much of a pack speaks: its sample clips only, or every clip. */
export type VoiceScale = 'sample' | 'full';

export const VOICE_SCALES: readonly VoiceScale[] = ['sample', 'full'];

export function isVoiceScale(v: unknown): v is VoiceScale {
  return v === 'sample' || v === 'full';
}

/**
 * The clips a voice speaks at `scale`: with "sample" and a sample list, only
 * those clips and the reactions (so the jackpot lines keep working);
 * otherwise every clip.
 */
export function scaledFiles(files: readonly string[], sample: readonly string[] | undefined, scale: VoiceScale): string[] {
  if (scale !== 'sample' || !sample?.length) return [...files];
  const keep = new Set(sample);
  return files.filter((f) => keep.has(f) || isReactionClip(f));
}

/** Pack ids are folder names: lower-case letters, digits and dashes. */
export function isVoiceId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,40}$/.test(id) && id !== ORIGINAL_VOICE;
}

/**
 * Where the game finds a voice's clip, relative to the filter folder: the
 * name in a CustomAlertSound line. The one place this is decided, so the
 * layout (a subfolder per pack) can change without touching anything else.
 */
export function voiceClipPath(voice: string, file: string): string {
  return voice === ORIGINAL_VOICE ? file : `${VOICES_FOLDER}/${voice}/${file}`;
}

/** The clip's own file name, whatever folder it sits in ("voices/arena/Divine Orb.mp3" -> "Divine Orb.mp3"). */
export function clipFileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

/** The pack a clip path belongs to ("original" for a clip in the filter folder itself). */
export function clipVoice(path: string): string {
  const m = /^voices[/\\]([^/\\]+)[/\\][^/\\]+$/i.exec(path);
  return m ? m[1]! : ORIGINAL_VOICE;
}

/**
 * Pairs a voice's clips with item names, like matchClips, with every file
 * given as the path the filter uses for it.
 */
export function voiceClips(voice: string, files: string[], known: Iterable<string>): ClipMatch {
  const match = matchClips(files, known);
  if (voice === ORIGINAL_VOICE) return match;
  return {
    clips: match.clips.map((c) => ({ ...c, file: voiceClipPath(voice, c.file) })),
    reactions: match.reactions.map((f) => voiceClipPath(voice, f)),
  };
}

const CUSTOM_SOUND = /^CustomAlertSound(Optional)?$/;

/**
 * Points every custom sound that plays a reaction clip ("_Woah Jackpot.mp3",
 * in the filter folder or in any pack) at the same reaction in `voice`, when
 * `files` (the voice's clips) has it, and at `volume` (0 to 300) when given.
 * Other sounds are left alone. Returns how many lines changed.
 */
export function useVoiceReactions(doc: FilterDocument, voice: string, files: readonly string[], volume?: number): number {
  const have = new Set(files.filter((f) => isReactionClip(f) && isTtsClipFile(f)));
  if (!have.size) return 0;
  let changed = 0;
  for (const block of blocks(doc)) {
    for (const line of block.lines) {
      if (!CUSTOM_SOUND.test(line.keyword)) continue;
      const current = line.values[0];
      if (!current) continue;
      const name = clipFileName(current);
      if (!have.has(name)) continue;
      const wanted = voiceClipPath(voice, name);
      const loudness = volume === undefined ? line.values[1] : String(clampVolume(volume));
      if (current === wanted && line.values[1] === loudness) continue;
      line.values = loudness === undefined ? [wanted, ...line.values.slice(1)] : [wanted, loudness, ...line.values.slice(2)];
      line.quoted = loudness === undefined ? [true, ...line.quoted.slice(1)] : [true, false, ...line.quoted.slice(2)];
      line.raw = undefined;
      changed++;
    }
  }
  return changed;
}

/** The filter text with its reaction sounds in `voice`, at `volume` if given (unchanged text when nothing moves). */
export function withVoiceReactions(text: string, voice: string, files: readonly string[], volume?: number): string {
  if (!files.some(isReactionClip)) return text;
  const doc = parseFilter(text);
  return useVoiceReactions(doc, voice, files, volume) ? serializeFilter(doc) : text;
}
