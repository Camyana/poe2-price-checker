import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blocks,
  clipItemName,
  matchClips,
  parseFilter,
  planTts,
  stripTts,
  withoutTts,
  withTts,
  type TtsClip,
} from '../src/core/filter';

const text = readFileSync(join(__dirname, 'fixtures/filters/tiered.filter'), 'utf8');
const clip = (item: string, file = item.replace(/'/g, '_') + '.mp3'): TtsClip => ({ item, file, known: true });

describe('matching clips to items', () => {
  it('reads the item name from the file name', () => {
    expect(clipItemName("Chayula_s Catalyst.mp3")).toBe("Chayula's Catalyst");
    expect(clipItemName('Divine Orb.wav')).toBe('Divine Orb');
  });

  it('uses the known spelling, keeps reactions apart and ignores other files', () => {
    const { clips, reactions } = matchClips(
      [
        'Divine Orb.mp3',
        'Zarokh_s Reliquary Key Against the Darkness.mp3',
        '_Woah Jackpot.mp3',
        'Old League Item.mp3',
        'notes.txt',
        'divine orb.wav',
      ],
      ['Divine Orb', "Zarokh's Reliquary Key: Against the Darkness"],
    );
    expect(clips).toEqual([
      { file: 'Divine Orb.mp3', item: 'Divine Orb', known: true },
      { file: 'Old League Item.mp3', item: 'Old League Item', known: false },
      {
        file: 'Zarokh_s Reliquary Key Against the Darkness.mp3',
        item: "Zarokh's Reliquary Key: Against the Darkness",
        known: true,
      },
    ]);
    expect(reactions).toEqual(['_Woah Jackpot.mp3']);
  });
});

describe('planning spoken names', () => {
  const clips = ['Divine Orb', 'Exalted Orb', 'Scroll of Wisdom', 'Chaos Orb', 'Mirror of Kalandra'].map((n) => clip(n));

  it('speaks only where the rule already plays a sound', () => {
    const plan = planTts(parseFilter(text), clips);
    const status = Object.fromEntries(plan.map((p) => [p.item, p.status]));
    expect(status).toEqual({
      'Divine Orb': 'spoken', // tier A plays alert 1
      'Exalted Orb': 'quiet', // tier C has no alert sound
      'Scroll of Wisdom': 'hidden',
      'Chaos Orb': 'unlisted',
      'Mirror of Kalandra': 'spoken',
    });
    expect(plan[0]!.rules.map((b) => b.tier)).toEqual(['a']);
  });

  it('leaves muted items on the tier sound', () => {
    const muted = new Set(['Divine Orb']);
    const plan = planTts(parseFilter(text), clips, muted);
    expect(plan.find((p) => p.item === 'Divine Orb')?.status).toBe('muted');
    const out = withTts(text, clips, muted);
    expect(out.text).not.toContain('[SAY] Divine Orb');
    expect(out.text).toContain('[SAY] Mirror of Kalandra');
  });
});

describe('writing [SAY] rules', () => {
  const clips = [clip('Divine Orb'), clip('Mirror of Kalandra')];

  it('puts a narrowed copy of the tier above it, with the clip in place of the alert', () => {
    const out = withTts(text, clips);
    expect(out).toMatchObject({ rules: 2, items: 2 });
    expect(out.text).toContain(
      [
        '',
        'Show # [SAY] Divine Orb - spoken copy of the rule below',
        '\tClass == "Stackable Currency"',
        '\tBaseType == "Divine Orb"',
        '\tSetFontSize 45',
        '\tSetTextColor 255 255 255 255',
        '\tSetBorderColor 255 255 255',
        '\tSetBackgroundColor 245 105 90 255',
        '\tCustomAlertSound "Divine Orb.mp3" 300',
        '\tPlayEffect Red',
        '\tMinimapIcon 0 Red Star',
        '',
        'Show # [SAY] Mirror of Kalandra - spoken copy of the rule below',
      ].join('\r\n'),
    );
    expect(out.text).toContain('MinimapIcon 0 Red Star\r\n\r\nShow # $type->currency $tier->a\r\n');
    // The tier itself is untouched.
    expect(out.text).toContain('\tBaseType == "Divine Orb" "Mirror of Kalandra" # the good stuff\r\n');
  });

  it('round-trips: removing the rules gives back the original, regenerating changes nothing', () => {
    const out = withTts(text, clips).text;
    expect(withoutTts(out)).toBe(text);
    expect(withTts(out, clips).text).toBe(out);
    const doc = parseFilter(out);
    expect(stripTts(doc)).toBe(2);
    expect(blocks(doc).some((b) => b.headerComment?.includes('[SAY]'))).toBe(false);
  });

  it('follows the item when it moves to a quiet tier', () => {
    // A saved filter with spoken names, then Divine Orb moves from tier A (alert 1) to tier C (silent).
    const stale = withTts(text, clips).text
      .replace('"Divine Orb" "Mirror of Kalandra"', '"Mirror of Kalandra"')
      .replace('"Exalted Orb" "Orb of Augmentation"', '"Divine Orb" "Exalted Orb" "Orb of Augmentation"');
    expect(stale).toContain('[SAY] Divine Orb');
    const out = withTts(stale, clips);
    expect(out.items).toBe(1);
    expect(out.text).not.toContain('[SAY] Divine Orb');
  });

  it('copies every conditional tier the item can land on', () => {
    const filter = [
      'Show',
      '\tBaseType == "Gold"',
      '\tStackSize >= 5000',
      '\tPlayAlertSound 2 250',
      '',
      'Show',
      '\tBaseType == "Gold"',
      '\tPlayAlertSound 3',
      '',
    ].join('\n');
    const out = withTts(filter, [clip('Gold')]);
    expect(out.rules).toBe(2);
    expect(out.text).toContain('\tStackSize >= 5000\n\tCustomAlertSound "Gold.mp3" 250\n');
    expect(out.text).toContain('\tBaseType == "Gold"\n\tCustomAlertSound "Gold.mp3" 300\n');
  });

  it('does not let a partial name match another class of item', () => {
    const filter = [
      'Show # runes catch-all',
      '\tClass == "Augment"',
      '\tBaseType "Rune"',
      '\tPlayAlertSound 3 300',
      '',
      'Show # currency s',
      '\tClass == "Stackable Currency"',
      '\tBaseType == "The Runebinder\'s Alloy"',
      '\tPlayAlertSound 6 300',
      '',
    ].join('\n');
    const [entry] = planTts(parseFilter(filter), [clip("The Runebinder's Alloy")]);
    expect(entry!.rules.map((b) => b.headerComment)).toEqual([' currency s']);
    // With no rule naming the item, a partial match is all there is.
    const [rune] = planTts(parseFilter(filter), [clip('Perfect Vision Rune')]);
    expect(rune!.status).toBe('spoken');
  });

  it('speaks the logbook, which its rule names by class alone', () => {
    const filter = [
      'Show # $type->maplike->special $tier->logbookshigh !apex_stier',
      '\tClass == "Expedition Logbook"',
      '\tSetFontSize 45',
      '\tCustomAlertSound "_Woah Jackpot.mp3" 300',
      '',
    ].join('\n');
    const [entry] = planTts(parseFilter(filter), [clip('Expedition Logbook')]);
    expect(entry!.status).toBe('spoken');
    const out = withTts(filter, [clip('Expedition Logbook')]);
    expect(out.text).toContain(
      [
        'Show # [SAY] Expedition Logbook - spoken copy of the rule below',
        '\tClass == "Expedition Logbook"',
        '\tBaseType == "Expedition Logbook"',
        '\tSetFontSize 45',
        '\tCustomAlertSound "Expedition Logbook.mp3" 300',
      ].join('\n'),
    );
    expect(withoutTts(out.text)).toBe(filter);
  });

  it('skips rules that already play the item\'s own clip', () => {
    const filter = 'Show\n\tBaseType == "Divine Orb"\n\tCustomAlertSound "Divine Orb.mp3" 300\n';
    expect(withTts(filter, [clip('Divine Orb')]).rules).toBe(0);
    // A reaction clip on the tier is replaced by the name, like an alert sound.
    const reaction = 'Show\n\tBaseType == "Divine Orb"\n\tCustomAlertSound "_Woah Jackpot.mp3" 300\n';
    expect(withTts(reaction, [clip('Divine Orb')]).text).toContain('[SAY] Divine Orb');
  });
});
