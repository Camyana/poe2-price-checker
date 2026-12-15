import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addCustomRule,
  blocks,
  categories,
  deleteCustomRule,
  isCustomRule,
  parentTierOf,
  parseFilter,
  readRuleSpec,
  serializeFilter,
  tierLabel,
  updateCustomRule,
  type RuleSpec,
} from '../src/core/filter';

const text = readFileSync(join(__dirname, 'fixtures/filters/parent-tiers.filter'), 'utf8');
const spec: RuleSpec = {
  name: 'Crafting sceptres',
  type: 'currency',
  parent: 'b',
  visibility: 'Show',
  items: ['Rattling Sceptre'],
  classes: [],
  rarity: ['Normal', 'Magic'],
  itemLevel: 81,
};

function withRule() {
  const doc = parseFilter(text);
  const all = blocks(doc);
  const exalted = all.find((b) => b.tier === 'a')!;
  const tier = addCustomRule(doc, spec, exalted, exalted);
  // Re-read, as the designer does, so ids follow file order.
  const out = serializeFilter(doc);
  return { out, doc: parseFilter(out), tier };
}

describe('rule builder', () => {
  it('writes a tagged rule above the chosen rule, with its look', () => {
    const { out, tier } = withRule();
    expect(tier).toBe('custom1');
    expect(out).toContain(
      'Show # $type->currency $tier->custom1 !custom_b Crafting sceptres\r\n' +
        '\tBaseType == "Rattling Sceptre"\r\n\tRarity Normal Magic\r\n\tItemLevel >= 81\r\n' +
        '\tSetFontSize 42\r\n\tPlayAlertSound 1 250\r\n\r\n' +
        'Show # $type->currency $tier->a !currency_a\r\n',
    );
  });

  it('shows up by its name, in its tier list and parent tier', () => {
    const { doc } = withRule();
    const rule = blocks(doc).find(isCustomRule)!;
    expect(tierLabel(rule)).toBe('Crafting sceptres');
    expect(parentTierOf(rule)).toBe('b');
    expect(categories(doc).find((c) => c.key === 'currency')!.tiers.map(tierLabel)).toContain('Crafting sceptres');
    expect(readRuleSpec(rule)).toEqual({ ...spec, classes: [], quality: undefined, sockets: undefined, areaLevel: undefined, stackSize: undefined, corrupted: undefined });
  });

  it('edits conditions but keeps the look, and deletes cleanly', () => {
    const { doc } = withRule();
    const rule = blocks(doc).find(isCustomRule)!;
    updateCustomRule(rule, { ...spec, name: 'Sceptres', rarity: [], quality: 20, corrupted: false, parent: 's' });
    const out = serializeFilter(doc);
    expect(out).toContain('Show # $type->currency $tier->custom1 !custom_s Sceptres\r\n\tBaseType == "Rattling Sceptre"\r\n\tQuality >= 20\r\n\tItemLevel >= 81\r\n\tCorrupted False\r\n\tSetFontSize 42\r\n');
    expect(parentTierOf(blocks(parseFilter(out)).find(isCustomRule)!)).toBe('s');
    deleteCustomRule(doc, rule);
    expect(serializeFilter(doc)).toBe(text);
  });

  it('refuses a rule that would catch everything, and leaves NeverSink rules alone', () => {
    const doc = parseFilter(text);
    expect(() => addCustomRule(doc, { ...spec, items: [], rarity: [], itemLevel: undefined }, undefined)).toThrow(/at least one condition/);
    expect(() => deleteCustomRule(doc, blocks(doc)[0]!)).toThrow();
    expect(serializeFilter(doc)).toBe(text);
  });
});
