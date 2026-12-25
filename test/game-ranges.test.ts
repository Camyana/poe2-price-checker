import { describe, expect, it } from 'vitest';
// @ts-expect-error a build script, without types
import { withRanges as untyped } from '../scripts/game-ranges.mjs';
// @ts-expect-error a build script, without types
import { before as untypedBefore } from '../scripts/game-additions.mjs';

const withRanges = untyped as (lines: string[], text: string) => string[];
const before = untypedBefore as (a: string, b: string) => boolean;

describe("the game export's numbers over a mod table's", () => {
  it('takes the new range of a line', () => {
    expect(withRanges(['(8-12)% increased Fire Damage'], '(12-14)% increased [Fire] Damage')).toEqual(['(12-14)% increased Fire Damage']);
  });

  it('matches lines by their wording, in whatever order the export has them', () => {
    const lines = ['+(5-9) to Armour', '(6-13)% increased Armour'];
    expect(withRanges(lines, '(7-13)% increased [Armour]\n+(5-9) to [Armour]')).toEqual(['+(5-9) to Armour', '(7-13)% increased Armour']);
  });

  it('leaves a mod alone when only the way the numbers are written differs', () => {
    const lines = ['(8-10)% reduced Flask Charges used', '(2.1-3.0) Life Regeneration per second'];
    expect(withRanges(lines, '(10-8)% reduced Flask Charges used\n(2.1-3) [LifeRegeneration|Life Regeneration] per second')).toBe(lines);
  });

  it('leaves a line alone that the export words differently', () => {
    const lines = ['+(1-2) to Level of all Trap Skill Gems'];
    expect(withRanges(lines, '+(3-4) to Level of all [Trap] Skills')).toBe(lines);
  });
});

describe('which game a source was built from', () => {
  it('compares versions by their numbers', () => {
    expect(before('1.0.0.5.2', '1.0.1')).toBe(true);
    expect(before('1.0.1', '1.0.1')).toBe(false);
    expect(before('1.0.1.1.2', '1.0.1')).toBe(false);
    expect(before('1.0.9', '1.0.10')).toBe(true);
  });
});
