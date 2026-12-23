import { describe, expect, it } from 'vitest';
import { groupSounds, isSoundPath, searchSounds, soundFileName, soundLabel } from '../src/core/filter';

describe('sound files in the filter folder', () => {
  it('takes any .mp3 or .wav inside the folder, and nothing outside it', () => {
    expect(isSoundPath('airhorn.mp3')).toBe(true);
    expect(isSoundPath('sounds/deep/Air Horn.WAV')).toBe(true);
    for (const bad of ['notes.txt', 'x.ogg', '../x.mp3', 'a/../../x.mp3', '/etc/x.mp3', 'C:/x.mp3', 'a\\b.mp3', 'one;two.mp3', 'say "hi".mp3', 'a//b.mp3', 7, undefined]) {
      expect(isSoundPath(bad)).toBe(false);
    }
  });

  it('names an added file so Windows and a filter line can hold it', () => {
    expect(soundFileName('Air Horn.MP3')).toBe('Air Horn.mp3');
    expect(soundFileName('C:\\Users\\me\\ding; #1 "loud"?.wav')).toBe('ding 1 loud.wav');
    // "_" marks a voice's reaction clips, which switch with the voice.
    expect(soundFileName('_Woah Jackpot.mp3')).toBe('Woah Jackpot.mp3');
    expect(soundFileName('con.mp3')).toBe('sound con.mp3');
    expect(soundFileName('???.mp3')).toBe('sound.mp3');
    expect(soundFileName('../../evil.mp3')).toBe('evil.mp3');
    expect(soundFileName('song.flac')).toBeUndefined();
    expect(soundFileName(`${'a'.repeat(200)}.mp3`)).toHaveLength(84);
  });

  it('labels a file by what it is', () => {
    expect(soundLabel('sounds/air_horn.mp3')).toBe('air_horn');
    expect(soundLabel('voices/arena/_Woah Jackpot.mp3')).toBe('Woah Jackpot');
    expect(soundLabel('Chayula_s Catalyst.mp3')).toBe("Chayula's Catalyst");
  });

  const files = ['Divine Orb.mp3', '_Woah Jackpot.mp3', 'airhorn.wav', 'my pack/bell.mp3', 'sounds/ding.mp3', 'voices/arena/Divine Orb.mp3', 'voices/arena/_Ooh Valuable.mp3', 'bad;name.mp3'];

  it('groups them: yours, loose files, other folders, item names, voices', () => {
    const groups = groupSounds(files, ['Divine Orb'], new Map([['arena', 'Arena Announcer']]));
    expect(groups.map((g) => [g.key, g.label, g.files])).toEqual([
      ['yours', 'Your sounds', ['sounds/ding.mp3']],
      ['folder', 'In your PoE folder', ['_Woah Jackpot.mp3', 'airhorn.wav']],
      ['dir:my pack', 'my pack', ['my pack/bell.mp3']],
      ['names', 'Item names in your PoE folder', ['Divine Orb.mp3']],
      ['voice:arena', 'Voice: Arena Announcer', ['voices/arena/_Ooh Valuable.mp3', 'voices/arena/Divine Orb.mp3']],
    ]);
  });

  it('searches by every word, in the name or the folder', () => {
    expect(searchSounds(files, 'arena div')).toEqual(['voices/arena/Divine Orb.mp3']);
    expect(searchSounds(files, '  ')).toEqual(files);
    expect(searchSounds(files, 'zzz')).toEqual([]);
  });
});
