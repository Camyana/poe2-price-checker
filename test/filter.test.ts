import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyStyle,
  blocks,
  canReceive,
  catalogFromTradeStatic,
  categories,
  classItem,
  listedItems,
  mergeCatalogs,
  moveItem,
  namedItems,
  parentTiers,
  parseFilter,
  placeItem,
  readStyle,
  searchCatalog,
  serializeFilter,
  tierLabel,
  tokenize,
  type FilterDocument,
} from '../src/core/filter';

const text = readFileSync(join(__dirname, 'fixtures/filters/tiered.filter'), 'utf8');
const load = (): FilterDocument => parseFilter(text);
const tier = (doc: FilterDocument, type: string, t: string) =>
  blocks(doc).find((b) => b.type === type && b.tier === t)!;

describe('tokenize', () => {
  it('splits quoted values and trailing comments', () => {
    expect(tokenize('== "Divine Orb" Chaos # note')).toEqual({
      tokens: ['==', 'Divine Orb', 'Chaos'],
      quoted: [false, true, false],
      comment: ' note',
    });
  });
});

describe('parseFilter', () => {
  it('round-trips the file byte for byte', () => {
    expect(serializeFilter(load())).toBe(text);
  });

  it('round-trips LF files, a BOM and a missing final newline', () => {
    const lf = '﻿Show\n\tClass "Ring"\n\n# end';
    expect(serializeFilter(parseFilter(lf))).toBe(lf);
  });

  it('reads blocks, tags and disabled blocks', () => {
    const doc = load();
    const all = blocks(doc);
    expect(all).toHaveLength(8);
    const s = tier(doc, 'currency', 's');
    expect(s.enabled).toBe(false);
    expect(s.lines.map((l) => l.keyword)).toEqual(['Class', 'SetFontSize', 'PlayEffect']);
    const a = tier(doc, 'currency', 'a');
    expect(a.lines[1]).toMatchObject({ keyword: 'BaseType', operator: '==', values: ['Divine Orb', 'Mirror of Kalandra'] });
    expect(all.at(-1)!.type).toBeUndefined();
  });

  it('groups blocks into tier lists', () => {
    const cats = categories(load());
    expect(cats.map((c) => c.label)).toEqual([
      'Decorators',
      'Currency while levelling',
      'Currency',
      'Waystones',
    ]);
    expect(cats[2]!.tiers.map((b) => b.tier)).toEqual(['s', 'a', 'c', 'exhide', 'restex']);
  });
});

describe('styles', () => {
  it('reads a block style, defaulting alpha to 255', () => {
    expect(readStyle(tier(load(), 'currency', 'a'))).toEqual({
      fontSize: 45,
      textColor: { r: 255, g: 255, b: 255, a: 255 },
      borderColor: { r: 255, g: 255, b: 255, a: 255 },
      backgroundColor: { r: 245, g: 105, b: 90, a: 255 },
      alertSound: { id: '1', volume: 300, positional: false },
      effect: { color: 'Red', temp: false },
      minimapIcon: { size: 0, color: 'Red', shape: 'Star' },
    });
  });

  it('edits only the touched lines', () => {
    const doc = load();
    const c = tier(doc, 'currency', 'c');
    applyStyle(c, {
      fontSize: 42,
      backgroundColor: { r: 10, g: 20, b: 30, a: 200 },
      effect: 'none',
      minimapIcon: undefined,
      alertSound: { id: '6', volume: 250, positional: true },
    });
    const out = serializeFilter(doc);
    expect(out).toContain(
      [
        'Show # $type->currency $tier->c',
        '\tClass == "Stackable Currency"',
        '\tBaseType == "Exalted Orb" "Orb of Augmentation"',
        '\tSetFontSize 42',
        '\tPlayEffect None',
        '\tSetBackgroundColor 10 20 30 200',
        '\tPlayAlertSoundPositional 6 250',
        '',
      ].join('\r\n'),
    );
    // Everything else is untouched.
    expect(out.replace(/Show # \$type->currency \$tier->c[\s\S]*?\r\n\r\n/, '')).toBe(
      text.replace(/Show # \$type->currency \$tier->c[\s\S]*?\r\n\r\n/, ''),
    );
  });

  it('inserts new actions before Continue', () => {
    const doc = load();
    const deco = tier(doc, 'decorators', 'rareborder');
    applyStyle(deco, { fontSize: 30 });
    expect(deco.lines.map((l) => l.keyword)).toEqual(['Rarity', 'SetBorderColor', 'SetFontSize', 'Continue']);
  });
});

describe('placing and moving items', () => {
  it('finds the endgame tier, skipping leveling-only rules', () => {
    const p = placeItem(load(), 'Orb of Augmentation');
    expect(p.block?.tier).toBe('c');
    expect(p.listedIn.map((b) => b.tier)).toEqual(['magic', 'c']);
    expect(placeItem(load(), 'Chaos Orb').block).toBeUndefined();
  });

  it('moves an item between tiers', () => {
    const doc = load();
    const result = moveItem(doc, 'Exalted Orb', tier(doc, 'currency', 'a'));
    expect(result.removedFrom.map((b) => b.tier)).toEqual(['c']);
    expect(placeItem(doc, 'Exalted Orb').block?.tier).toBe('a');
    const out = serializeFilter(doc);
    expect(out).toContain('\tBaseType == "Divine Orb" "Exalted Orb" "Mirror of Kalandra" # the good stuff\r\n');
    expect(out).toContain('\tBaseType == "Orb of Augmentation"\r\n');
    // The leveling tier keeps its own copy of Augmentation.
    moveItem(doc, 'Orb of Augmentation', tier(doc, 'currency', 'a'));
    expect(tier(doc, 'currency->leveling', 'magic').lines[1]!.values).toContain('Orb of Augmentation');
  });

  it('switches on a disabled target tier and keeps later Hide fallbacks', () => {
    const doc = load();
    const r = moveItem(doc, 'Scroll of Wisdom', tier(doc, 'currency', 's'));
    expect(r.removedFrom).toEqual([]);
    const out = serializeFilter(doc);
    expect(out).toContain(
      ['Show # $type->currency $tier->s', '\tClass == "Stackable Currency"', '\tBaseType == "Scroll of Wisdom"', '\tSetFontSize 45'].join('\r\n'),
    );
    expect(tier(doc, 'currency', 'exhide').lines[1]!.values).toEqual(['Scroll of Wisdom']);
    expect(serializeFilter(parseFilter(out))).toBe(out);
  });

  it('switches off a tier whose last item moves away', () => {
    const doc = load();
    const c = tier(doc, 'currency', 'c');
    moveItem(doc, 'Divine Orb', c);
    const r = moveItem(doc, 'Mirror of Kalandra', c);
    expect(r.disabled.map((b) => b.tier)).toEqual(['a']);
    const out = serializeFilter(doc);
    expect(out).toContain(['#Show # $type->currency $tier->a', '#\tClass == "Stackable Currency"', '#\tSetFontSize 45'].join('\r\n'));
    expect(serializeFilter(parseFilter(out))).toBe(out);
  });

  it('refuses to add names to class-wide rules', () => {
    const doc = load();
    const restex = tier(doc, 'currency', 'restex');
    expect(canReceive(restex)).toBe(false);
    expect(() => moveItem(doc, 'Chaos Orb', restex)).toThrow(/by class/);
  });

  it('adds a brand-new item to a tier', () => {
    const doc = load();
    moveItem(doc, 'Chaos Orb', tier(doc, 'currency', 'c'));
    expect(tier(doc, 'currency', 'c').lines[1]!.values).toEqual(['Chaos Orb', 'Exalted Orb', 'Orb of Augmentation']);
  });
});

describe('rules by a class that holds one item (Expedition Logbook)', () => {
  // How NeverSink's 1.0 filter styles logbooks: by class alone, in the S tier look.
  const logbooks = [
    'Show # $type->currency $tier->s !apex_stier',
    '\tClass == "Incubators" "Stackable Currency"',
    '\tBaseType == "Divine Orb"',
    '\tSetFontSize 45',
    '',
    'Show # $type->currency $tier->b !currency_b',
    '\tClass == "Incubators" "Stackable Currency"',
    '\tBaseType == "Chaos Orb"',
    '\tSetFontSize 42',
    '',
    'Show # $type->maplike->special $tier->vaultkeys !fragments_b',
    '\tBaseType == "Twilight Reliquary Key"',
    '\tSetFontSize 42',
    '',
    'Show # $type->maplike->special $tier->superkeys !fragments_a',
    '\tClass == "Pinnacle Keys"',
    '\tSetFontSize 45',
    '',
    'Show # $type->maplike->special $tier->logbookshigh !apex_stier',
    '\tClass == "Expedition Logbook"',
    '\tSetFontSize 45',
    '\tCustomAlertSound "_Woah Jackpot.mp3" 300',
    '',
    'Show # $type->fragments->generic $tier->a !fragments_a',
    '\tBaseType == "Simulacrum"',
    '\tSetFontSize 45',
    '',
  ].join('\r\n');
  const LOGBOOK = 'Expedition Logbook';
  const rule = (doc: FilterDocument, t: string) => blocks(doc).find((b) => b.tier === t)!;

  it('lists the logbook in its rule, so it has a tier', () => {
    const doc = parseFilter(logbooks);
    const own = rule(doc, 'logbookshigh');
    expect(classItem(own)).toBe(LOGBOOK);
    expect(listedItems(own)).toEqual([LOGBOOK]);
    expect(tierLabel(own)).toBe('Expedition Logbooks');
    expect(placeItem(doc, LOGBOOK).block).toBe(own);
    expect(namedItems(doc).get(LOGBOOK)).toBe('maplike->special');
    const s = parentTiers(doc).find((g) => g.key === 's')!;
    expect(s.rules).toContain(own);
    expect(s.items).toBe(2);
    // Classes that hold many items name none of them.
    expect(classItem(rule(doc, 'superkeys'))).toBeUndefined();
    expect(listedItems(rule(doc, 'superkeys'))).toEqual([]);
  });

  it('knows the older plural class, and not a class line that lets other items in', () => {
    const doc = parseFilter('Show\n\tClass == "Expedition Logbooks"\n\nShow\n\tClass "Expedition Logbook" "Pinnacle Keys"\n');
    const [plural, mixed] = blocks(doc);
    expect(classItem(plural!)).toBe(LOGBOOK);
    expect(classItem(mixed!)).toBeUndefined();
  });

  it('lets only the logbook into its class rule', () => {
    const doc = parseFilter(logbooks);
    expect(canReceive(rule(doc, 'logbookshigh'), LOGBOOK)).toBe(true);
    expect(canReceive(rule(doc, 'logbookshigh'), 'Divine Orb')).toBe(false);
    expect(canReceive(rule(doc, 'vaultkeys'), LOGBOOK)).toBe(true);
    expect(() => moveItem(doc, 'Divine Orb', rule(doc, 'logbookshigh'))).toThrow(/only catches Expedition Logbook/);
  });

  it('puts the logbook in a currency tier by adding its class to the Class line, and takes it out again', () => {
    const doc = parseFilter(logbooks);
    expect(canReceive(rule(doc, 's'), LOGBOOK)).toBe(true);
    const r = moveItem(doc, LOGBOOK, rule(doc, 'b'));
    expect(r.disabled.map((b) => b.tier)).toEqual(['logbookshigh']);
    expect(placeItem(doc, LOGBOOK).block?.tier).toBe('b');
    let out = serializeFilter(doc);
    // "Stackable Currency" alone would never catch a logbook in game.
    expect(out).toContain('\tClass == "Incubators" "Stackable Currency" "Expedition Logbook"\r\n\tBaseType == "Chaos Orb" "Expedition Logbook"\r\n');
    expect(serializeFilter(parseFilter(out))).toBe(out);

    // Up to S: B's Class line is as it was, S's takes the logbook.
    moveItem(doc, LOGBOOK, rule(doc, 's'));
    out = serializeFilter(doc);
    expect(out).toContain('\tClass == "Incubators" "Stackable Currency"\r\n\tBaseType == "Chaos Orb"\r\n');
    expect(out).toContain('\tClass == "Incubators" "Stackable Currency" "Expedition Logbook"\r\n\tBaseType == "Divine Orb" "Expedition Logbook"\r\n');

    // Back to its own rule, from another list: the currency tier lets go of it, and the file is as it was.
    const back = moveItem(doc, LOGBOOK, rule(doc, 'logbookshigh'));
    expect(back.removedFrom.map((b) => b.tier)).toEqual(['s']);
    expect(serializeFilter(doc)).toBe(logbooks);
  });

  it('moves the logbook out by switching its class rule off, and back in', () => {
    const doc = parseFilter(logbooks);
    const r = moveItem(doc, LOGBOOK, rule(doc, 'vaultkeys'));
    expect(r.disabled.map((b) => b.tier)).toEqual(['logbookshigh']);
    expect(r.shadowedBy).toBeUndefined();
    expect(placeItem(doc, LOGBOOK).block?.tier).toBe('vaultkeys');
    const out = serializeFilter(doc);
    expect(out).toContain('\tBaseType == "Expedition Logbook" "Twilight Reliquary Key"\r\n');
    expect(out).toContain(['#Show # $type->maplike->special $tier->logbookshigh !apex_stier', '#\tClass == "Expedition Logbook"'].join('\r\n'));
    expect(serializeFilter(parseFilter(out))).toBe(out);

    // Back into its own rule: switched on again, with no BaseType line needed.
    const back = moveItem(doc, LOGBOOK, rule(doc, 'logbookshigh'));
    expect(back.removedFrom.map((b) => b.tier)).toEqual(['vaultkeys']);
    expect(placeItem(doc, LOGBOOK).block?.tier).toBe('logbookshigh');
    expect(serializeFilter(doc)).toBe(logbooks);
  });

  it('switches the class rule off when the logbook moves to another tier list', () => {
    const doc = parseFilter(logbooks);
    // Fragments come after the logbook rule in the file: left on, it would still decide.
    const r = moveItem(doc, LOGBOOK, rule(doc, 'a'));
    expect(r.disabled.map((b) => b.tier)).toEqual(['logbookshigh']);
    expect(r.shadowedBy).toBeUndefined();
    expect(placeItem(doc, LOGBOOK).block?.tier).toBe('a');
  });
});

describe('catalog', () => {
  const items = mergeCatalogs(
    catalogFromTradeStatic([
      {
        id: 'Currency',
        label: 'Currency',
        entries: [
          { id: 'exalted', text: 'Exalted Orb', image: '/gen/image/exalted.png' },
          { id: 'greater-exalted', text: 'Greater Exalted Orb' },
          { id: 'divine', text: 'Divine Orb' },
        ],
      },
      { id: 'Misc', label: null, entries: [{ id: 'x', text: 'Skipped' }] },
    ]),
    [{ name: 'Exalted Orb', category: 'Filter' }, { name: 'Perfect Exalted Orb', category: 'Filter' }],
  );

  it('merges sources and resolves icons', () => {
    expect(items).toHaveLength(4);
    expect(items[0]).toEqual({
      name: 'Exalted Orb',
      category: 'Currency',
      icon: 'https://web.poecdn.com/gen/image/exalted.png',
    });
  });

  it('ranks prefix matches first', () => {
    expect(searchCatalog(items, 'exal').map((i) => i.name)).toEqual([
      'Exalted Orb',
      'Greater Exalted Orb',
      'Perfect Exalted Orb',
    ]);
    expect(searchCatalog(items, 'orb div').map((i) => i.name)).toEqual(['Divine Orb']);
  });
});
