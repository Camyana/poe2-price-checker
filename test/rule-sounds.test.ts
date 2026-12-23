import { describe, expect, it } from 'vitest';
import { blocks, clearRuleSound, hasPickedSound, parseFilter, readStyle, ruleSound, serializeFilter, setRuleSound, setRuleState, sharedSound } from '../src/core/filter';

const FILTER = `Show # $type->currency $tier->s
\tBaseType == "Divine Orb"
\tSetFontSize 45
\tPlayAlertSound 6 300

Show # $type->currency->omen $tier->s
\tBaseType == "Omen of Light"
\tCustomAlertSound "voices/herald/_Woah Jackpot.mp3" 150
\tPlayEffect Red

Hide # $type->currency $tier->e
\tBaseType == "Orb of Transmutation"
`;

const HORN = { file: 'sounds/air horn.mp3', volume: 200 };

describe('a tier playing the player\'s own file', () => {
  it('goes over each rule\'s sound, and comes off again without a trace', () => {
    const doc = parseFilter(FILTER);
    const tier = blocks(doc).slice(0, 2);
    expect(sharedSound(tier)).toMatchObject({ mixed: true });
    for (const b of tier) setRuleSound(b, HORN);
    const saved = serializeFilter(doc);
    expect(saved).toContain('\tPlayAlertSound 6 300\n\tCustomAlertSoundOptional "sounds/air horn.mp3" 200\n');
    expect(saved).toContain('\t# @sound was "voices/herald/_Woah Jackpot.mp3" 150\n');
    expect(saved).not.toContain('CustomAlertSound "');
    expect(sharedSound(tier)).toEqual({ mixed: false, sound: HORN, usual: HORN });

    // After saving and opening again, and after a second pick over the first.
    const again = parseFilter(saved);
    for (const b of blocks(again).slice(0, 2)) {
      setRuleSound(b, { file: 'gong.wav', volume: 300 });
      expect(hasPickedSound(b)).toBe(true);
      clearRuleSound(b);
      expect(hasPickedSound(b)).toBe(false);
    }
    expect(serializeFilter(again)).toBe(FILTER);
  });

  it('gives way to a game sound or silence, which the file would drown out', () => {
    const doc = parseFilter(FILTER);
    const [divine, omen, hidden] = blocks(doc);
    setRuleSound(divine!, HORN);
    setRuleSound(divine!, { alert: '3', volume: 250 });
    expect(ruleSound(divine!)).toEqual({ alert: '3', volume: 250 });
    setRuleSound(omen!, HORN);
    setRuleSound(omen!, { volume: 300 });
    expect(ruleSound(omen!)).toBeUndefined();
    expect(serializeFilter(doc)).not.toMatch(/Custom|@sound/);
    expect(ruleSound(hidden!)).toBeUndefined();
  });

  it('reaches hidden rules without making them beep, and is there once they show', () => {
    const doc = parseFilter(FILTER);
    const [divine] = blocks(doc);
    setRuleState(divine!, 'hide');
    const hidden = serializeFilter(doc);
    expect(ruleSound(divine!)).toEqual({ alert: '6', volume: 300 });
    setRuleSound(divine!, HORN);
    expect(serializeFilter(doc)).toContain('\t#~PlayAlertSound 6 300\n\t#~CustomAlertSoundOptional "sounds/air horn.mp3" 200\n');
    expect(hasPickedSound(divine!)).toBe(true);
    setRuleState(divine!, 'show');
    expect(readStyle(divine!).customSound).toEqual({ ...HORN, optional: true });
    setRuleState(divine!, 'hide');
    clearRuleSound(divine!);
    expect(serializeFilter(doc)).toBe(hidden);
  });

  it('leaves a file the filter itself plays alone when there is no pick to clear', () => {
    const doc = parseFilter(FILTER);
    for (const b of blocks(doc)) clearRuleSound(b);
    expect(serializeFilter(doc)).toBe(FILTER);
  });
});
