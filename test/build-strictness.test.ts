import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyBuild,
  applyLevel,
  applyStrictness,
  blocks,
  buildForClass,
  buildSupport,
  classForGear,
  currentBuild,
  currentStrictness,
  declaredStrictness,
  GEAR_KINDS,
  inferBuild,
  parseFilter,
  readBuild,
  ruleState,
  serializeFilter,
  stateAt,
  strictnessChanges,
  strictnessMark,
  type FilterBlock,
  type FilterDocument,
} from '../src/core/filter';

// Rules taken from NeverSink's 1.0.0a semi-strict filter (header, marked rules, campaign gear, vendor, map hiders).
const text = readFileSync(join(__dirname, 'fixtures/filters/build-strictness.filter'), 'utf8');
const rule = (doc: FilterDocument, type: string, tier: string): FilterBlock =>
  blocks(doc).find((b) => b.type === type && b.tier === tier)!;
const header = (h: string): FilterBlock => blocks(parseFilter(`${h}\n\tSetFontSize 30\n`))[0]!;

describe('strictness marks', () => {
  it('reads %D, %H and their one-level-later S forms', () => {
    expect(strictnessMark(header('Show # %D3 $type->ut->rare $tier->gear2b'))).toEqual({ action: 'off', above: 3 });
    expect(strictnessMark(header('Show # %H2 $type->currency $tier->supplymagic'))).toEqual({ action: 'hide', above: 2 });
    expect(strictnessMark(header('Show # %DS3 $type->waystones $tier->t5'))).toEqual({ action: 'off', above: 4 });
    expect(strictnessMark(header('Show # %HS2 $type->x $tier->y'))).toEqual({ action: 'hide', above: 3 });
    expect(strictnessMark(header('#Hide # %RH1 $type->leveling->progressivehide $tier->normal1'))).toBeUndefined();
    expect(strictnessMark(header('Show # $type->currency $tier->a'))).toBeUndefined();
  });

  it('moves a rule only past its mark, and never switches an off rule back on', () => {
    const d3 = { action: 'off', above: 3 } as const;
    const h2 = { action: 'hide', above: 2 } as const;
    expect(stateAt('show', d3, 3)).toBe('show');
    expect(stateAt('show', d3, 4)).toBe('off');
    expect(stateAt('show', h2, 3)).toBe('hide');
    expect(stateAt('off', h2, 6)).toBe('off');
    expect(stateAt('hide', d3, 6)).toBe('off');
  });

  it('reads the level from the TYPE line, else from how the rules stand', () => {
    const doc = parseFilter(text);
    expect(declaredStrictness(doc)).toBe(2);
    const untyped = parseFilter(text.replace(/^# TYPE:.*$/m, '# (no type)'));
    expect(declaredStrictness(untyped)).toBeUndefined();
    // A level that fits: moving there changes nothing.
    expect(strictnessChanges(untyped, currentStrictness(untyped))).toEqual([]);
    applyStrictness(untyped, 4);
    expect(currentStrictness(untyped)).toBe(4);
  });
});

describe('the strictness slider', () => {
  it('switches rules off and hides them, and the TYPE line follows', () => {
    const doc = parseFilter(text);
    expect(strictnessChanges(doc, 2)).toEqual([]);
    applyStrictness(doc, 6);
    expect(ruleState(rule(doc, 'ut->rare', 'gear2b'))).toBe('off');
    expect(ruleState(rule(doc, 'currency', 'supplymagic'))).toBe('hide');
    expect(ruleState(rule(doc, 'waystones', 'waystone_t5'))).toBe('off');
    expect(ruleState(rule(doc, 'leveling->rare->weapons', 'daggers'))).toBe('off');
    expect(serializeFilter(doc)).toMatch(/^# TYPE:     6-UBER-PLUS-STRICT$/m);
    expect(currentStrictness(doc)).toBe(6);
  });

  it('tucks a hidden rule’s sound, beam and icon away and brings them back', () => {
    const doc = parseFilter(text);
    applyStrictness(doc, 6);
    const hidden = serializeFilter({ ...doc, nodes: [rule(doc, 'verisium', 'any')] });
    expect(hidden).toContain('Hide # %H5 $type->verisium');
    expect(hidden).toContain('\t#~PlayAlertSound 2 300');
    expect(hidden).toContain('\t#~MinimapIcon 2 White UpsideDownHouse');
    expect(hidden).not.toMatch(/^\tPlayEffect/m);
    // The tucked-away lines survive a save and reload, even switched off.
    const reloaded = parseFilter(serializeFilter(doc));
    rule(reloaded, 'verisium', 'any').enabled = false;
    const again = parseFilter(serializeFilter(reloaded));
    expect(rule(again, 'verisium', 'any').lines.filter((l) => !l.keyword)).toHaveLength(3);
    rule(again, 'verisium', 'any').enabled = true;
    applyStrictness(again, 2);
    expect(rule(again, 'verisium', 'any').lines.find((l) => l.keyword === 'PlayAlertSound')?.values).toEqual(['2', '300']);
  });

  it('slides up and back to the same text', () => {
    const doc = parseFilter(text);
    for (const level of [6, 0, 4, 5, 1, 2]) applyStrictness(doc, level);
    expect(serializeFilter(doc)).toBe(text);
  });

  it('keeps a rule hidden or off on purpose through a slide past its mark', () => {
    const edited = text.replace('Show # %H5 $type->verisium', 'Hide # %H5 $type->verisium').replace('Show # %D2 $type->chancing', '#Show # %D2 $type->chancing');
    const doc = parseFilter(edited);
    applyStrictness(doc, 6);
    expect(serializeFilter(doc)).toContain('$tier->any !xeno_d %base=hide');
    applyStrictness(doc, 0);
    expect(ruleState(rule(doc, 'verisium', 'any'))).toBe('hide');
    expect(ruleState(rule(doc, 'chancing', 'chanceany'))).toBe('off');
    applyStrictness(doc, 2);
    expect(serializeFilter(doc)).toBe(edited);
  });
});

describe('build settings', () => {
  it('knows what the filter offers and reads the untouched filter as everything picked', () => {
    const doc = parseFilter(text);
    expect(buildSupport(doc)).toEqual({ campaign: true, vendor: true, maps: true });
    const build = currentBuild(doc);
    expect(build.gear).toHaveLength(GEAR_KINDS.length);
    expect(build.vendor).toHaveLength(6);
    expect(build.hideOtherGear).toBe(false);
    expect(readBuild(doc)).toBeUndefined();
  });

  it('class presets match FilterBlade’s', () => {
    expect(buildForClass('Shadow').gear).toEqual(['daggers', 'traps', 'ev', 'eves', 'es']);
    expect(classForGear(['es', 'eves', 'ev', 'traps', 'daggers'])).toBe('Shadow');
    expect(classForGear(['daggers'])).toBeUndefined();
  });

  it('a Shadow build: campaign gear, vendor rules and map hiders', () => {
    const doc = parseFilter(text);
    applyBuild(doc, buildForClass('Shadow'));
    const out = serializeFilter(doc);
    expect(out).toMatch(/^# BUILD:    class=Shadow; gear=daggers traps ev eves es; vendor=rare1 rare2 rare3 magic1; maps=hide-other-gear bases$/m);
    // The line sits under STYLE in the header.
    expect(out.split('\n').indexOf(out.split('\n').find((l) => l.startsWith('# BUILD:'))!)).toBe(6);
    expect(ruleState(rule(doc, 'leveling->rare->weapons', 'daggers'))).toBe('show');
    expect(ruleState(rule(doc, 'leveling->rare->weapons', 'bows'))).toBe('off');
    expect(ruleState(rule(doc, 'leveling->normalmagic->armours', 'ar'))).toBe('off');
    expect(ruleState(rule(doc, 'leveling->normalmagic->armours', 'eves'))).toBe('show');
    expect(ruleState(rule(doc, 'leveling->magic->remaining', 'act2'))).toBe('off');
    expect(ruleState(rule(doc, 'leveling->rare->remaining', 'any'))).toBe('show');
    // Maps: hiders on for what a Shadow doesn't use, with the used classes taken out.
    const weapons = rule(doc, 'endgame->conditionalhiders->rare', 'hideweaponsbytype');
    expect(ruleState(weapons)).toBe('hide');
    const classes = weapons.lines.find((l) => l.keyword === 'Class')!.values;
    expect(classes).toContain('Bows');
    expect(classes).toContain('Tower Shields');
    expect(classes).not.toContain('Daggers');
    expect(classes).not.toContain('Traps');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->rare', 'arhider'))).toBe('hide');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->crafting', 'areshider'))).toBe('hide');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->rare', 'evhider'))).toBe('off');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->rare', 'eveshider'))).toBe('off');
    expect(readBuild(parseFilter(out))).toEqual(currentBuild(doc));
  });

  it('an off-hand you use stays even when its defence type is one you don’t', () => {
    const doc = parseFilter(text);
    applyBuild(doc, { ...buildForClass('Shadow'), gear: [...buildForClass('Shadow').gear, 'shieldsarev'] });
    const arev = rule(doc, 'endgame->conditionalhiders->rare', 'arevhider');
    expect(ruleState(arev)).toBe('hide');
    expect(arev.lines.find((l) => l.keyword === 'Class')!.values).not.toContain('Targes');
    expect(rule(doc, 'endgame->conditionalhiders->rare', 'hideweaponsbytype').lines.find((l) => l.keyword === 'Class')!.values).not.toContain('Targes');
  });

  it('rares only, or no map hiding at all', () => {
    const doc = parseFilter(text);
    applyBuild(doc, { ...buildForClass('Witch'), hideOtherBases: false });
    // A Witch wears Evasion/ES, ES and Armour/ES: pure Armour and pure Evasion hide.
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->rare', 'arhider'))).toBe('hide');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->rare', 'evhider'))).toBe('hide');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->rare', 'areshider'))).toBe('off');
    expect(ruleState(rule(doc, 'endgame->conditionalhiders->crafting', 'evhider'))).toBe('off');
    applyBuild(doc, { ...buildForClass('Witch'), hideOtherGear: false });
    expect(blocks(doc).filter((b) => b.type?.startsWith('endgame->conditionalhiders')).every((b) => !b.enabled)).toBe(true);
  });

  it('survives the slider, and picking everything again gives NeverSink’s rules back', () => {
    const doc = parseFilter(text);
    applyBuild(doc, buildForClass('Shadow'));
    const shadow = serializeFilter(doc);
    applyLevel(doc, 6);
    expect(ruleState(rule(doc, 'leveling->rare->weapons', 'daggers'))).toBe('off');
    expect(ruleState(rule(doc, 'leveling->rare->remaining', 'anythingact1'))).toBe('hide');
    applyLevel(doc, 0);
    expect(ruleState(rule(doc, 'leveling->rare->weapons', 'bows'))).toBe('off');
    expect(ruleState(rule(doc, 'leveling->rare->weapons', 'traps'))).toBe('show');
    applyLevel(doc, 2);
    expect(serializeFilter(doc)).toBe(shadow);
    const all = currentBuild(parseFilter(text));
    applyBuild(doc, { gear: all.gear, vendor: all.vendor, hideOtherGear: false, hideOtherBases: false });
    expect(serializeFilter(doc).replace(/^# BUILD:.*\n/m, '')).toBe(text);
  });

  it('reads a build made elsewhere from the rules and keeps it through the slider', () => {
    // FilterBlade's campaign wizard for a Shadow switches the same rules but writes no BUILD line.
    const doc = parseFilter(text);
    applyBuild(doc, { ...buildForClass('Shadow'), hideOtherGear: false });
    const lines = serializeFilter(doc).split('\n').filter((l) => !l.startsWith('# BUILD:'));
    const made = parseFilter(lines.join('\n'));
    expect(inferBuild(made)).toMatchObject({ className: 'Shadow', gear: ['daggers', 'traps', 'ev', 'eves', 'es'] });
    applyLevel(made, 5);
    applyLevel(made, 2);
    expect(ruleState(rule(made, 'leveling->rare->weapons', 'bows'))).toBe('off');
    expect(readBuild(made)?.className).toBe('Shadow');
  });
});
