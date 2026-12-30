import { mergeCatalogs, type CatalogItem } from './catalog';
import { serializeFilter, type FilterDocument } from './document';
import { itemSounds, withItemSounds } from './item-sounds';
import { isParentTier, type ParentTier } from './parent-tiers';
import { withRarityBorders } from './rarity-borders';
import { categoryLabel, namedItems } from './tiers';
import { isReactionClip, isTtsClipFile, withTts, type SpokenFilter, type TtsClip } from './tts';
import { ORIGINAL_VOICE, scaledFiles, voiceClips, VOICES_FOLDER, withVoiceReactions, type VoicePackInfo, type VoiceScale } from './voices';

/**
 * The text a filter is saved as: its rules plus the generated ones
 * (generated.ts), which depend on the voice the player picked for it. The
 * designer writes this on Save, and the automatic price updates
 * (price-updates.ts) write the same without the designer open.
 */

/** Spoken item names: remembered between sessions. */
export interface TtsSettings {
  /** Filters (by file name) with spoken names switched off. Every other filter gets them. */
  offFor: string[];
  /** Items that keep their tier's sound instead of saying their name. */
  muted: string[];
  /**
   * Parent tiers ("s", "a"…) whose items keep their tier's sound, by filter
   * file name. Missing in settings saved before tier overrides existed.
   */
  offTiers?: Record<string, string[]>;
  /**
   * The tiers of `offTiers` whose names went quiet for a sound picked to play
   * instead, by filter file name: the tier's default sound brings them back.
   */
  namesReplaced?: Record<string, string[]>;
  /** The voice every filter speaks in ("original" or a pack id), unless set for one below. Missing: the default. */
  voice?: string;
  /** Voices picked for one filter, by filter file name. */
  voiceFor?: Record<string, string>;
  /** How much of a pack every filter speaks ("sample" or "full"), unless set for one below. Missing: full. */
  scale?: VoiceScale;
  /** Scales picked for one filter, by filter file name. */
  scaleFor?: Record<string, VoiceScale>;
  /**
   * In-game volume of every spoken clip (CustomAlertSound's 0 to 300), unless
   * set for one filter below. Missing: each plays at its tier's alert volume.
   */
  voiceVolume?: number;
  /** Voice volumes set for one filter, by filter file name. */
  voiceVolumeFor?: Record<string, number>;
}

/** A voice that has item clips. */
export interface SpeakingVoice {
  id: string;
  files: string[];
  /** The pack's sample clips (none for the filter folder's own). */
  sample?: string[];
}

/** Voices that have item clips: the filter folder's own (`files`) first, then the packs. */
export function speakingVoices(files: readonly string[], packs: readonly VoicePackInfo[]): SpeakingVoice[] {
  const names = (list: readonly string[]) => list.some((f) => !isReactionClip(f));
  const own = files.filter(isTtsClipFile);
  return [
    ...(names(own) ? [{ id: ORIGINAL_VOICE, files: own }] : []),
    ...packs.filter((p) => names(p.files)).map((p) => ({ id: p.id, files: p.files, ...(p.sample ? { sample: p.sample } : {}) })),
  ];
}

/** The voice a filter speaks in: its own pick, else the default, else the first one there is. */
export function voiceOf(settings: TtsSettings, fileName: string | undefined, voices: readonly SpeakingVoice[]): string {
  const wanted = (fileName && settings.voiceFor?.[fileName]) || settings.voice;
  if (wanted && voices.some((v) => v.id === wanted)) return wanted;
  return voices[0]?.id ?? ORIGINAL_VOICE;
}

/** Sample or Full for a filter: its own pick, else the default, else Full. */
export function scaleOf(settings: TtsSettings, fileName: string | undefined): VoiceScale {
  return (fileName && settings.scaleFor?.[fileName]) || settings.scale || 'full';
}

/** In-game volume of a filter's spoken clips; undefined until set (each plays at its tier's alert volume). */
export function voiceVolumeOf(settings: TtsSettings, fileName: string | undefined): number | undefined {
  return (fileName ? settings.voiceVolumeFor?.[fileName] : undefined) ?? settings.voiceVolume;
}

/** Parent tiers whose items keep their tier sound in a filter. */
export function offTiersOf(settings: TtsSettings, fileName: string | undefined): Set<ParentTier> {
  return new Set((fileName ? (settings.offTiers?.[fileName] ?? []) : []).filter(isParentTier));
}

/** Everything about spoken names that changes a filter's saved text. */
export interface FilterVoice {
  /** Whether items say their name. */
  on: boolean;
  voice: string;
  scale: VoiceScale;
  /** The voice's clips at that scale. */
  files: string[];
  /** Those that name an item, with the paths the filter uses. */
  clips: TtsClip[];
  /** The filter folder's own clips, which reactions go back to with names off. */
  ownFiles: string[];
  muted: string[];
  offTiers: ParentTier[];
  volume?: number;
}

/** How the filter called `fileName` speaks. `items` are the item names clips can stand for. */
export function filterVoice(
  fileName: string,
  settings: TtsSettings,
  sources: { files: string[]; packs: VoicePackInfo[] },
  items: Iterable<string>,
): FilterVoice {
  const voices = speakingVoices(sources.files, sources.packs);
  const voice = voiceOf(settings, fileName, voices);
  const scale = scaleOf(settings, fileName);
  const chosen = voices.find((v) => v.id === voice);
  const files = chosen ? scaledFiles(chosen.files, chosen.sample, scale) : [];
  const { clips } = voiceClips(voice, files, items);
  const volume = voiceVolumeOf(settings, fileName);
  return {
    on: clips.length > 0 && !settings.offFor.includes(fileName),
    voice,
    scale,
    files,
    clips,
    ownFiles: sources.files,
    muted: settings.muted,
    offTiers: [...offTiersOf(settings, fileName)],
    ...(volume === undefined ? {} : { volume }),
  };
}

/** The items a clip can name in a filter: the trade site's list plus every item the filter names. */
export function filterCatalog(doc: FilterDocument, trade: CatalogItem[]): CatalogItem[] {
  return mergeCatalogs(trade, [...namedItems(doc)].map(([name, key]) => ({ name, category: categoryLabel(key) })));
}

/** Items with a sound picked for them, which plays instead of their name. */
export const itemsWithOwnSound = (doc: FilterDocument): Set<string> => new Set(itemSounds(doc).flatMap((s) => (s.unique ? [] : [s.item])));

/**
 * The text Save writes: the rules, plus fresh rules for the sounds picked for
 * single items, and for spoken names while those are on, with reaction sounds
 * in the chosen voice. Off, reactions go back to the filter folder's own clips
 * where it has them.
 */
export function savedFilter(doc: FilterDocument, voice: FilterVoice): SpokenFilter {
  // Borders first, so the [SAY] and [SOUND] copies are made of the [BORDER] rules too.
  const text = withRarityBorders(serializeFilter(doc));
  if (!voice.on) {
    const plain = text.includes(`${VOICES_FOLDER}/`) ? withVoiceReactions(text, ORIGINAL_VOICE, voice.ownFiles) : text;
    return { text: withItemSounds(plain).text, rules: 0, items: 0 };
  }
  // Item sounds go in after the reactions are in the voice: a picked file stays the one picked.
  const sounds = withItemSounds(withVoiceReactions(text, voice.voice, voice.files, voice.volume));
  return withTts(sounds.text, voice.clips, new Set(voice.muted), {
    offTiers: new Set(voice.offTiers),
    volume: voice.volume,
    ownSounds: itemsWithOwnSound(doc),
  });
}
