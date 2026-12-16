import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clampVolume,
  clipFileName,
  clipVoice,
  isVoiceId,
  ORIGINAL_VOICE,
  parseFilter,
  scaledFiles,
  serializeFilter,
  useVoiceReactions,
  voiceClipPath,
  voiceClips,
  withTts,
  withVoiceReactions,
} from '../src/core/filter';

const tiered = readFileSync(join(__dirname, 'fixtures/filters/tiered.filter'), 'utf8');

/** A pack's clip files, as the app lists them (no preview clips). */
const arena = ['Divine Orb.mp3', 'Mirror of Kalandra.mp3', 'Perfect Jeweller_s Orb.mp3', '_Ooh Valuable.mp3', '_Woah Jackpot.mp3'];

/** Two tiers playing reaction clips from the filter folder, one playing a game alert. */
const reactions = `Show # $type->currency $tier->s
	BaseType == "Chaos Orb"
	CustomAlertSound "_Woah Jackpot.mp3" 300

Show # $type->currency $tier->a
	BaseType == "Regal Orb"
	CustomAlertSound "_Something Good.mp3" 100

Show # $type->currency $tier->b
	BaseType == "Vaal Orb"
	CustomAlertSoundOptional "_Ooh Valuable.mp3" 200

Show # $type->currency $tier->c
	BaseType == "Orb of Alchemy"
	PlayAlertSound 3 300
`;

describe('pack clip paths', () => {
  it('keeps the original voice in the filter folder and puts a pack in its own folder', () => {
    expect(voiceClipPath(ORIGINAL_VOICE, 'Divine Orb.mp3')).toBe('Divine Orb.mp3');
    expect(voiceClipPath('arena', 'Divine Orb.mp3')).toBe('voices/arena/Divine Orb.mp3');
    expect(voiceClipPath('arena', "Perfect Jeweller_s Orb.mp3")).toBe('voices/arena/Perfect Jeweller_s Orb.mp3');
  });

  it('reads the voice and file back from a path', () => {
    expect(clipVoice('voices/arena/Divine Orb.mp3')).toBe('arena');
    expect(clipVoice('Divine Orb.mp3')).toBe(ORIGINAL_VOICE);
    expect(clipVoice('voices/arena/sub/Divine Orb.mp3')).toBe(ORIGINAL_VOICE);
    expect(clipFileName('voices/arena/_Woah Jackpot.mp3')).toBe('_Woah Jackpot.mp3');
    expect(clipFileName('Divine Orb.mp3')).toBe('Divine Orb.mp3');
  });

  it('only takes folder-safe pack ids, never "original"', () => {
    expect(isVoiceId('arena')).toBe(true);
    expect(isVoiceId('ship-ai2')).toBe(true);
    expect(isVoiceId('original')).toBe(false);
    expect(isVoiceId('../x')).toBe(false);
    expect(isVoiceId('Arena')).toBe(false);
    expect(isVoiceId('')).toBe(false);
  });
});

describe('matching a pack to items', () => {
  it('matches by the pack\'s own files and gives each the path the filter uses', () => {
    const { clips, reactions: r } = voiceClips('arena', arena, ['Divine Orb', "Perfect Jeweller's Orb", 'Mirror of Kalandra', 'Exalted Orb']);
    expect(clips).toEqual([
      { file: 'voices/arena/Divine Orb.mp3', item: 'Divine Orb', known: true },
      { file: 'voices/arena/Mirror of Kalandra.mp3', item: 'Mirror of Kalandra', known: true },
      { file: 'voices/arena/Perfect Jeweller_s Orb.mp3', item: "Perfect Jeweller's Orb", known: true },
    ]);
    // Exalted Orb has no clip in this pack, so it does not speak.
    expect(clips.some((c) => c.item === 'Exalted Orb')).toBe(false);
    expect(r).toEqual(['voices/arena/_Ooh Valuable.mp3', 'voices/arena/_Woah Jackpot.mp3']);
  });

  it('leaves the original voice\'s files as they are', () => {
    const { clips } = voiceClips(ORIGINAL_VOICE, ['Divine Orb.mp3'], ['Divine Orb']);
    expect(clips).toEqual([{ file: 'Divine Orb.mp3', item: 'Divine Orb', known: true }]);
  });

  it('writes [SAY] rules that play the pack\'s clip', () => {
    const { clips } = voiceClips('arena', arena, ['Divine Orb', 'Mirror of Kalandra']);
    const out = withTts(tiered, clips);
    expect(out.items).toBe(2);
    expect(out.text).toContain('CustomAlertSound "voices/arena/Divine Orb.mp3" 300');
    expect(out.text).toContain('CustomAlertSound "voices/arena/Mirror of Kalandra.mp3" 300');
    // Switching voice rewrites them: the old [SAY] rules come out first.
    const again = withTts(out.text, voiceClips(ORIGINAL_VOICE, ['Divine Orb.mp3'], ['Divine Orb']).clips);
    expect(again.text).not.toContain('voices/arena');
    expect(again.text).toContain('CustomAlertSound "Divine Orb.mp3" 300');
  });
});

describe('reaction sounds in a voice', () => {
  it('points reactions the pack has at the pack, and leaves the rest', () => {
    const doc = parseFilter(reactions);
    expect(useVoiceReactions(doc, 'arena', arena)).toBe(2);
    const text = serializeFilter(doc);
    expect(text).toContain('CustomAlertSound "voices/arena/_Woah Jackpot.mp3" 300');
    expect(text).toContain('CustomAlertSoundOptional "voices/arena/_Ooh Valuable.mp3" 200');
    // The pack has no "_Something Good", so that tier keeps the folder's own clip.
    expect(text).toContain('CustomAlertSound "_Something Good.mp3" 100');
    expect(text).toContain('PlayAlertSound 3 300');
  });

  it('moves them from one pack to another, and back to the filter folder', () => {
    const inArena = withVoiceReactions(reactions, 'arena', arena);
    const inShip = withVoiceReactions(inArena, 'shipai', ['Divine Orb.mp3', '_Woah Jackpot.mp3']);
    expect(inShip).toContain('"voices/shipai/_Woah Jackpot.mp3"');
    expect(inShip).toContain('"voices/arena/_Ooh Valuable.mp3"');
    const back = withVoiceReactions(inShip, ORIGINAL_VOICE, ['_Woah Jackpot.mp3', '_Ooh Valuable.mp3', 'Divine Orb.mp3']);
    expect(back).toBe(reactions);
  });

  it('changes nothing when the voice has no reactions', () => {
    expect(withVoiceReactions(reactions, 'quiet', ['Divine Orb.mp3'])).toBe(reactions);
  });
});

describe('Sample or Full', () => {
  const sample = ['Divine Orb.mp3', '_Woah Jackpot.mp3'];

  it('Full speaks every clip; Sample only the sample and every reaction', () => {
    expect(scaledFiles(arena, sample, 'full')).toEqual(arena);
    expect(scaledFiles(arena, sample, 'sample')).toEqual(['Divine Orb.mp3', '_Ooh Valuable.mp3', '_Woah Jackpot.mp3']);
  });

  it('a voice with no sample speaks every clip at either scale', () => {
    expect(scaledFiles(arena, undefined, 'sample')).toEqual(arena);
    expect(scaledFiles(arena, [], 'sample')).toEqual(arena);
  });

  it('Sample writes [SAY] rules only for the sample\'s items; Full brings the rest back', () => {
    const known = ['Divine Orb', 'Mirror of Kalandra'];
    const small = withTts(tiered, voiceClips('arena', scaledFiles(arena, sample, 'sample'), known).clips);
    expect(small.items).toBe(1);
    expect(small.text).toContain('CustomAlertSound "voices/arena/Divine Orb.mp3" 300');
    expect(small.text).not.toContain('Mirror of Kalandra.mp3');
    const full = withTts(small.text, voiceClips('arena', scaledFiles(arena, sample, 'full'), known).clips);
    expect(full.items).toBe(2);
    expect(full.text).toContain('CustomAlertSound "voices/arena/Mirror of Kalandra.mp3" 300');
  });

  it('keeps every reaction sound in the voice at Sample, as at Full', () => {
    const small = parseFilter(reactions);
    const full = parseFilter(reactions);
    expect(useVoiceReactions(small, 'arena', scaledFiles(arena, sample, 'sample'))).toBe(useVoiceReactions(full, 'arena', arena));
    expect(serializeFilter(small)).toBe(serializeFilter(full));
    expect(serializeFilter(small)).toContain('CustomAlertSound "voices/arena/_Woah Jackpot.mp3" 300');
  });
});

describe('voice volume (in game)', () => {
  /** One S tier at 100 and one A tier with no volume, both naming an item with a clip. */
  const quiet = `Show # $type->currency $tier->s
	BaseType == "Divine Orb"
	PlayAlertSound 1 100

Show # $type->currency $tier->a
	BaseType == "Mirror of Kalandra"
	PlayAlertSound 2
`;
  const clips = voiceClips('arena', arena, ['Divine Orb', 'Mirror of Kalandra']).clips;
  const said = (text: string) => text.split('\n').filter((l) => l.includes('CustomAlertSound')).map((l) => l.trim());

  it('unset: each name plays at its tier\'s volume, 300 when the tier gives none (as before)', () => {
    expect(said(withTts(quiet, clips).text)).toEqual([
      'CustomAlertSound "voices/arena/Divine Orb.mp3" 100',
      'CustomAlertSound "voices/arena/Mirror of Kalandra.mp3" 300',
    ]);
  });

  it('set: every spoken name plays at it, whatever its tier', () => {
    expect(said(withTts(quiet, clips, new Set(), { volume: 50 }).text)).toEqual([
      'CustomAlertSound "voices/arena/Divine Orb.mp3" 50',
      'CustomAlertSound "voices/arena/Mirror of Kalandra.mp3" 50',
    ]);
    expect(said(withTts(quiet, clips, new Set(), { volume: 300 }).text)).toEqual([
      'CustomAlertSound "voices/arena/Divine Orb.mp3" 300',
      'CustomAlertSound "voices/arena/Mirror of Kalandra.mp3" 300',
    ]);
    // The tiers themselves keep their own sound and volume.
    const out = withTts(quiet, clips, new Set(), { volume: 50 }).text;
    expect(out).toContain('PlayAlertSound 1 100');
    // Saving again at another volume rewrites the [SAY] rules, not adds to them.
    const again = withTts(out, clips, new Set(), { volume: 200 });
    expect(again.rules).toBe(2);
    expect(said(again.text)).toEqual([
      'CustomAlertSound "voices/arena/Divine Orb.mp3" 200',
      'CustomAlertSound "voices/arena/Mirror of Kalandra.mp3" 200',
    ]);
  });

  it('keeps to what the game takes: whole numbers from 0 to 300', () => {
    expect(clampVolume(999)).toBe(300);
    expect(clampVolume(-5)).toBe(0);
    expect(clampVolume(149.6)).toBe(150);
    expect(clampVolume(Number.NaN)).toBe(300);
    expect(said(withTts(quiet, clips, new Set(), { volume: 450 }).text)[0]).toBe('CustomAlertSound "voices/arena/Divine Orb.mp3" 300');
    expect(said(withTts(quiet, clips, new Set(), { volume: -1 }).text)[0]).toBe('CustomAlertSound "voices/arena/Divine Orb.mp3" 0');
  });

  it('reaction clips play at it too, in a pack or in the filter folder', () => {
    const doc = parseFilter(reactions);
    useVoiceReactions(doc, 'arena', arena, 120);
    expect(serializeFilter(doc)).toContain('CustomAlertSound "voices/arena/_Woah Jackpot.mp3" 120');
    // The filter folder's own clips: same path, new volume.
    const own = parseFilter(reactions);
    expect(useVoiceReactions(own, ORIGINAL_VOICE, ['_Woah Jackpot.mp3'], 80)).toBe(1);
    expect(serializeFilter(own)).toContain('CustomAlertSound "_Woah Jackpot.mp3" 80');
    // Unset leaves a reaction's own volume alone; a line with none gets one only when set.
    expect(withVoiceReactions(reactions, ORIGINAL_VOICE, ['_Woah Jackpot.mp3'])).toBe(reactions);
    const bare = reactions.replace('CustomAlertSound "_Woah Jackpot.mp3" 300', 'CustomAlertSound "_Woah Jackpot.mp3"');
    expect(withVoiceReactions(bare, ORIGINAL_VOICE, ['_Woah Jackpot.mp3'])).toBe(bare);
    expect(withVoiceReactions(bare, ORIGINAL_VOICE, ['_Woah Jackpot.mp3'], 150)).toContain('CustomAlertSound "_Woah Jackpot.mp3" 150');
  });
});
