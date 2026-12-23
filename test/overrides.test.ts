import { describe, expect, it } from 'vitest';
import {
  blocks,
  currencyStatus,
  overriddenItems,
  overrideFor,
  overrides,
  parseFilter,
  readRuleSpec,
  removeOverride,
  serializeFilter,
  setOverride,
  type FilterDocument,
} from '../src/core/filter';
import { matches } from '../src/core/filter/loot-preview';
import { fixture } from './helpers';

const load = () => parseFilter(fixture('filters/uncut-gems.filter'));
const rule = (doc: FilterDocument, type: string, tier: string) => blocks(doc).find((b) => b.type === type && b.tier === tier)!;

/** How the game decides a currency drop: the first switched-on rule that matches. */
const decide = (doc: FilterDocument, name: string) =>
  blocks(doc).find((b) => b.enabled && matches(b, { label: name, baseType: name, itemClass: 'Stackable Currency', kind: 'currency' }, 75));

describe('your overrides (Items page)', () => {
  it('puts an item\'s pick at the top of the filter, where it wins over its tier', () => {
    const doc = load();
    const before = serializeFilter(doc);
    expect(decide(doc, 'Divine Orb')?.tier).toBe('s');
    const own = setOverride(doc, 'Divine Orb', { block: rule(doc, 'currency', 'b'), hide: false });
    expect(blocks(doc)[0]).toBe(own);
    expect(decide(doc, 'Divine Orb')).toBe(own);
    expect(own.headerComment).toBe(' $type->overrides $tier->custom1 !custom_b Divine Orb');
    const text = serializeFilter(doc);
    expect(text).toContain('Show # $type->overrides $tier->custom1 !custom_b Divine Orb\n\tBaseType == "Divine Orb"\n');
    expect(blocks(doc).map((b) => b.id)).toEqual(blocks(doc).map((_, i) => i));
    // The tier list keeps it: the override only decides the look.
    expect(rule(doc, 'currency', 's').lines.find((l) => l.keyword === 'BaseType')!.values).toContain('Divine Orb');
    expect(overrideFor(doc, 'Divine Orb')).toBe(own);
    expect(overriddenItems(doc)).toEqual(['Divine Orb']);
    // Reset: the file is as it was, banner and all.
    expect(removeOverride(doc, 'Divine Orb')).toBe(true);
    expect(serializeFilter(doc)).toBe(before);
    expect(removeOverride(doc, 'Divine Orb')).toBe(false);
  });

  it('hides an item silently, and keeps several overrides in the order picked', () => {
    const doc = load();
    const before = serializeFilter(doc);
    setOverride(doc, 'Chaos Orb', { block: rule(doc, 'currency', 'exhide'), hide: true });
    setOverride(doc, 'Mirror of Kalandra', { block: rule(doc, 'currency', 'e'), hide: false });
    expect(overriddenItems(doc)).toEqual(['Chaos Orb', 'Mirror of Kalandra']);
    expect(decide(doc, 'Chaos Orb')?.visibility).toBe('Hide');
    const hidden = overrideFor(doc, 'Chaos Orb')!;
    expect(hidden.lines.some((l) => /Sound|PlayEffect|MinimapIcon/.test(l.keyword))).toBe(false);
    // A new pick for Chaos Orb replaces its override in place.
    const shown = setOverride(doc, 'Chaos Orb', { block: rule(doc, 'currency', 's'), hide: false });
    expect(overriddenItems(doc)).toEqual(['Chaos Orb', 'Mirror of Kalandra']);
    expect(overrides(doc)[0]).toBe(shown);
    expect(decide(doc, 'Chaos Orb')).toBe(shown);
    // One banner for the section.
    expect(serializeFilter(doc).split('# Your overrides:').length).toBe(2);
    removeOverride(doc, 'Chaos Orb');
    removeOverride(doc, 'Mirror of Kalandra');
    expect(serializeFilter(doc)).toBe(before);
  });

  it('taking the last one out of a filter opened again keeps the comments above it', () => {
    const header = '# NeverSink\'s filter\n# TYPE:  2-SEMI-STRICT\n\n';
    const text = header + serializeFilter(load()).replace(/^(?:#(?!Show|Hide)[^\n]*\n|\n)+/, '');
    const doc = parseFilter(text);
    setOverride(doc, 'Divine Orb', { block: rule(doc, 'currency', 'b'), hide: false });
    const again = parseFilter(serializeFilter(doc));
    expect(removeOverride(again, 'Divine Orb')).toBe(true);
    expect(serializeFilter(again)).toBe(text);
  });

  it('reads back in the rule builder as an ordinary custom rule', () => {
    const doc = load();
    const own = setOverride(doc, 'Vaal Orb', { block: rule(doc, 'currency', 's'), hide: false });
    expect(readRuleSpec(own)).toMatchObject({ type: 'overrides', parent: 's', items: ['Vaal Orb'], visibility: 'Show' });
    // Re-read from text, it is still found.
    const again = parseFilter(serializeFilter(doc));
    expect(overrideFor(again, 'Vaal Orb')?.headerComment).toBe(own.headerComment);
  });

  it('a logbook (an item with a class to itself) is overridden by its class', () => {
    const doc = load();
    const own = setOverride(doc, 'Expedition Logbook', { block: rule(doc, 'currency', 's'), hide: false });
    expect(serializeFilter(doc)).toContain('\tClass == "Expedition Logbook"\n');
    expect(overrideFor(doc, 'Expedition Logbook')).toBe(own);
    expect(overriddenItems(doc)).toEqual(['Expedition Logbook']);
  });

  it('the currency tab keeps its tier and reports the override', () => {
    const doc = load();
    setOverride(doc, 'Divine Orb', { block: rule(doc, 'currency', 'e'), hide: false });
    const st = currencyStatus(doc, 'Divine Orb', 'Currency');
    expect(st.tier).toBe('s');
    expect(st.override).toBe(overrideFor(doc, 'Divine Orb'));
    expect(st.shownBy).toBe(st.override);
    // Named only by an override: still not in its list, so auto-tier adds it.
    setOverride(doc, 'Exalted Orb', { block: rule(doc, 'currency', 'b'), hide: false });
    expect(currencyStatus(doc, 'Exalted Orb', 'Currency')).toMatchObject({ named: false, list: 'currency' });
  });
});
