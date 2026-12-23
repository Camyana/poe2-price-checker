import { describe, expect, it } from 'vitest';
import { addCustomRule, applyStyle, blocks, clearRuleSound, defaultSound, isSoundChanged, parseFilter, readStyle, rememberSound, ruleSound, serializeFilter, setRuleSound, setRuleState, sharedSound } from '../src/core/filter';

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
    expect(saved).toContain('\t# @sound was CustomAlertSound "voices/herald/_Woah Jackpot.mp3" 150\n');
    expect(saved).not.toMatch(/^\tCustomAlertSound "/m);
    expect(sharedSound(tier)).toEqual({ mixed: false, sound: HORN, usual: HORN });

    // After saving and opening again, and after a second pick over the first.
    const again = parseFilter(saved);
    for (const b of blocks(again).slice(0, 2)) {
      setRuleSound(b, { file: 'gong.wav', volume: 300 });
      expect(isSoundChanged(b)).toBe(true);
      clearRuleSound(b);
      expect(isSoundChanged(b)).toBe(false);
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
    expect(serializeFilter(doc)).not.toMatch(/^\tCustom/m);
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
    expect(isSoundChanged(divine!)).toBe(true);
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

describe('the default sound of a tier', () => {
  /** Rules written every way a filter may write its sound, switched off and hidden ones too. */
  const ODD = `Show # $type->currency $tier->a
\tBaseType == "Exalted Orb"
  PlayAlertSoundPositional  2   250 # near
\tCustomAlertSoundOptional "sfx/coin.mp3"
\tPlayEffect Yellow
\tContinue

Show # $type->currency $tier->a2
\tBaseType == "Chaos Orb"
\tPlayEffect Yellow
\tContinue

#Show # $type->currency $tier->a3
#\tBaseType == "Regal Orb"
#\tPlayAlertSound 4 300
#\tPlayEffect Yellow

Hide # $type->currency $tier->a4
\tBaseType == "Vaal Orb"
\t#~PlayAlertSound 4 300
\t#~CustomAlertSound "voices/herald/_Neat.mp3" 150
\t#~PlayEffect Yellow
`;
  const picks = [HORN, { alert: '9', volume: 120 }, { volume: 300 }];

  it('comes back exactly after any sound, silence included, saved in between or not', () => {
    for (const first of picks)
      for (const second of picks) {
        const doc = parseFilter(ODD);
        for (const b of blocks(doc)) setRuleSound(b, first);
        const again = parseFilter(serializeFilter(doc));
        expect(serializeFilter(again)).toBe(serializeFilter(doc));
        for (const b of blocks(again)) {
          setRuleSound(b, second);
          expect(ruleSound(b)).toEqual(second.volume === 300 ? undefined : second);
          expect(isSoundChanged(b)).toBe(true);
        }
        expect(blocks(again).map(defaultSound)).toEqual([
          { file: 'sfx/coin.mp3', volume: 100 },
          undefined,
          { alert: '4', volume: 300 },
          { file: 'voices/herald/_Neat.mp3', volume: 150 },
        ]);
        for (const b of blocks(again)) clearRuleSound(b);
        expect(serializeFilter(again)).toBe(ODD);
      }
  });

  it('is what the filter had before a volume or look changed its sound', () => {
    const doc = parseFilter(FILTER);
    const [divine] = blocks(doc);
    rememberSound(divine!);
    applyStyle(divine!, { alertSound: { id: '6', volume: 40 } });
    expect(isSoundChanged(divine!)).toBe(true);
    clearRuleSound(divine!);
    expect(serializeFilter(doc)).toBe(FILTER);
  });

  it('is known for picks the first version wrote, which named only the file it replaced', () => {
    const doc = parseFilter(`Show
\tPlayAlertSound 6 300
\t# @sound was "voices/herald/_Woah Jackpot.mp3" 150
\tCustomAlertSoundOptional "gong.wav" 200

Show
\tPlayAlertSound 2 300
\tCustomAlertSoundOptional "sounds/song.mp3" 300
`);
    const [woah, plain] = blocks(doc);
    expect(sharedSound([woah!], defaultSound).sound).toEqual({ file: 'voices/herald/_Woah Jackpot.mp3', volume: 150 });
    setRuleSound(woah!, { volume: 300 });
    for (const b of [woah!, plain!]) clearRuleSound(b);
    expect(serializeFilter(doc)).toBe(`Show
\tPlayAlertSound 6 300
\tCustomAlertSound "voices/herald/_Woah Jackpot.mp3" 150

Show
\tPlayAlertSound 2 300
`);
  });

  it('comes along to a rule made to look like one with another sound', () => {
    const doc = parseFilter(FILTER);
    const [divine] = blocks(doc);
    setRuleSound(divine!, HORN);
    const tier = addCustomRule(doc, { name: 'Mirrors', visibility: 'Show', items: ['Mirror of Kalandra'], classes: [], rarity: [] }, divine, divine);
    const made = blocks(doc).find((b) => b.tier === tier)!;
    expect(ruleSound(made)).toEqual(HORN);
    clearRuleSound(made);
    expect(ruleSound(made)).toEqual({ alert: '6', volume: 300 });
  });
});
