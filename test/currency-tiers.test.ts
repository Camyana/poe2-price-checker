import { describe, expect, it } from 'vitest';
import {
  applyAutoTier,
  blocks,
  currencyStatus,
  DEFAULT_TIER_PRICES,
  exchangeCategoryLabel,
  mainValueList,
  moveToTier,
  nearestTier,
  parseFilter,
  placeItem,
  planAutoTier,
  serializeFilter,
  tierForValue,
  tierLook,
  tierSample,
  tierThresholds,
  unreachableTiers,
  valueLists,
  type TierThresholds,
  type ValuedItem,
} from '../src/core/filter';
import { fixture, fixtureJson } from './helpers';

const load = () => parseFilter(fixture('filters/currency-tiers.filter'));
const rule = (doc: ReturnType<typeof load>, type: string, tier: string) => blocks(doc).find((b) => b.type === type && b.tier === tier)!;
/** The original exalted-only defaults, with no E minimum. */
const T: TierThresholds = { s: 100, a: 15, b: 4, c: 1, d: 0.25, e: 0 };

describe('currency tab: tiers by exalted value', () => {
  it('picks the first tier whose minimum the value reaches', () => {
    expect(tierForValue(150, T)).toBe('s');
    expect(tierForValue(100, T)).toBe('s');
    expect(tierForValue(30, T)).toBe('a');
    expect(tierForValue(5.7, T)).toBe('b');
    expect(tierForValue(1, T)).toBe('c');
    expect(tierForValue(0.3, T)).toBe('d');
    expect(tierForValue(0.01, T)).toBe('e');
    // E's minimum: cheaper items are for the hide rule.
    expect(tierForValue(0.5, { ...T, d: 2, e: 1 })).toBe('hide');
    expect(tierForValue(1, { ...T, c: 3, d: 2, e: 1 })).toBe('e');
  });

  it('prices tiers in exalted, chaos or divine at today\'s rates', () => {
    const rates = { exaltedPerDivine: 150, chaosPerDivine: 25 };
    expect(tierThresholds(DEFAULT_TIER_PRICES, rates)).toEqual({ s: 150, a: 15, b: 4, c: 1, d: 0.25, e: 0 });
    const t = tierThresholds({ ...DEFAULT_TIER_PRICES, a: { amount: 2, unit: 'chaos' }, e: { amount: 1, unit: 'exalted' } }, rates)!;
    expect(t.a).toBe(12);
    expect(t.e).toBe(1);
    // A currency with no rate today can't be priced.
    expect(tierThresholds({ ...DEFAULT_TIER_PRICES, a: { amount: 2, unit: 'chaos' } }, { exaltedPerDivine: 150 })).toBeUndefined();
    expect(tierThresholds(DEFAULT_TIER_PRICES, {})).toBeUndefined();
    expect(tierThresholds({ ...DEFAULT_TIER_PRICES, s: { amount: 100, unit: 'exalted' } }, {})).toEqual(T);
  });

  it('flags tiers no price can land in', () => {
    expect([...unreachableTiers(T)]).toEqual([]);
    // A above S: anything worth A's price is S already.
    expect([...unreachableTiers({ ...T, a: 200 })]).toEqual(['a']);
    // E's minimum at or above D's: D and E get nothing.
    expect([...unreachableTiers({ ...T, e: 1 })].sort()).toEqual(['d', 'e']);
    expect([...unreachableTiers({ ...T, d: 2, c: 3, e: 1 })]).toEqual([]);
  });

  it('finds the lists tiered by value, not the ones tiered by stack size or level', () => {
    const lists = valueLists(load());
    expect([...lists.keys()].sort()).toEqual(['currency', 'currency->omen', 'gems->lineage']);
    const currency = lists.get('currency')!;
    expect([...currency.tiers.keys()]).toEqual(['s', 'a', 'b', 'c', 'd', 'e']);
    // E is off below the lowest tier that is on: strictness hides it, through the exhide rule.
    // A is off between tiers that are on: unused, so auto-tiering skips it.
    expect([...currency.usable].sort()).toEqual(['b', 'c', 'd', 'e', 's']);
    expect(currency.hideFallback?.tier).toBe('exhide');
    expect([...lists.get('currency->omen')!.usable]).toEqual(['s', 'b', 'c']);
  });

  it('reports each item\'s list, letter and the rule that shows it', () => {
    const doc = load();
    const chaos = currencyStatus(doc, 'Chaos Orb', 'Currency');
    expect(chaos).toMatchObject({ list: 'currency', tier: 'b', named: true });
    expect(chaos.shownBy).toBe(rule(doc, 'currency', 'b'));

    // In a tier that is off: it still belongs to A, but no rule shows it by name.
    const annul = currencyStatus(doc, 'Orb of Annulment', 'Currency');
    expect(annul).toMatchObject({ list: 'currency', tier: 'a' });
    expect(annul.rule!.enabled).toBe(false);
    expect(annul.shownBy).toBeUndefined();

    // Levelling rules are skipped: Artificer's Orb is a D tier item at endgame.
    expect(currencyStatus(doc, "Artificer's Orb", 'Currency')).toMatchObject({ tier: 'd' });
    // Supplies stay where they are.
    expect(currencyStatus(doc, 'Scroll of Wisdom', 'Currency')).toMatchObject({ list: 'currency', fixed: 'special' });
    // Splinters go by stack size, uncut gems by level.
    expect(currencyStatus(doc, 'Breach Splinter', 'Breach').fixed).toBe('other');
    expect(currencyStatus(doc, 'Uncut Skill Gem (Level 20)', 'UncutGems').fixed).toBe('other');
    // Not named yet: goes to the list of its kind, if the filter has one.
    expect(currencyStatus(doc, 'Omen of Chance', 'Ritual')).toMatchObject({ list: 'currency->omen', named: false });
    expect(currencyStatus(doc, 'Ahn\'s Citadel', 'LineageSupportGems')).toMatchObject({ list: 'gems->lineage', named: false });
    expect(currencyStatus(doc, 'Reaver Catalyst', 'Breach').fixed).toBe('nolist');
    // Logbooks go to currency too: moving one in adds its class to the tier's Class line.
    expect(currencyStatus(doc, 'Expedition Logbook', 'Expedition')).toMatchObject({ list: 'currency', named: false });
  });

  it('plans moves by value; a tier the list doesn\'t use sends items to the next tier down that shows', () => {
    const doc = load();
    const items: ValuedItem[] = [
      { name: 'Divine Orb', type: 'Currency', exalted: 150 }, // S already
      { name: 'Chaos Orb', type: 'Currency', exalted: 5.7 }, // B already
      { name: 'Exalted Orb', type: 'Currency', exalted: 1 }, // C already
      { name: 'Orb of Chance', type: 'Currency', exalted: 7 }, // C -> B
      { name: 'Fracturing Orb', type: 'Currency', exalted: 336 }, // A (off) -> S
      { name: 'Orb of Annulment', type: 'Currency', exalted: 30 }, // wants A, which is off: B (30 ex meets B's 4, not S's 100)
      { name: 'Regal Orb', type: 'Currency', exalted: 0.53 }, // D already
      { name: 'Orb of Transmutation', type: 'Currency', exalted: 0.12 }, // E already
      { name: 'Scroll of Wisdom', type: 'Currency', exalted: 0.01 }, // supplies: kept
      { name: 'Omen of Gambling', type: 'Ritual', exalted: 0.87 }, // wants D, list has nothing lower than C: stays C
      { name: 'Omen of Whittling', type: 'Ritual', exalted: 290 }, // B -> S
      { name: 'Omen of Chance', type: 'Ritual', exalted: 20 }, // new, wants A, list has no A -> B
      { name: "Arjun's Medal", type: 'LineageSupportGems', exalted: 1.1 }, // B, list has no C -> B, stays
      { name: 'Breach Splinter', type: 'Breach', exalted: 0.2 }, // by stack size
      { name: 'Greater Exalted Orb', type: 'Currency', exalted: 0 }, // no price: left alone
    ];
    const plan = planAutoTier(doc, items, T);
    expect(plan.map((m) => `${m.name}: ${m.from ?? 'new'} -> ${m.to}`)).toEqual([
      'Orb of Chance: c -> b',
      'Fracturing Orb: a -> s',
      'Orb of Annulment: a -> b',
      'Omen of Whittling: b -> s',
      'Omen of Chance: new -> b',
    ]);
    // Kept items are skipped.
    expect(planAutoTier(doc, items, T, new Set(['Orb of Chance'])).map((m) => m.name)).not.toContain('Orb of Chance');
  });

  it('applies a plan in place without switching tiers on or off', () => {
    const doc = load();
    const plan = planAutoTier(
      doc,
      [
        { name: 'Chaos Orb', type: 'Currency', exalted: 150 }, // B -> S
        { name: 'Exalted Orb', type: 'Currency', exalted: 5 }, // C -> B
        { name: 'Orb of Chance', type: 'Currency', exalted: 5 }, // C -> B: C is empty for a moment
        { name: 'Greater Regal Orb', type: 'Currency', exalted: 2 }, // new -> C, which must stay on
        { name: 'Gnawed Jawbone', type: 'Currency', exalted: 0.1 }, // D -> E, which strictness hides
        { name: 'Omen of Chance', type: 'Ritual', exalted: 1500 }, // new -> S
      ],
      T,
    );
    expect(plan.map((m) => m.to)).toEqual(['s', 'b', 'b', 'c', 'e', 's']);
    expect(applyAutoTier(doc, plan)).toEqual({ moved: 4, added: 2, hidden: 0 });

    const values = (tier: string) => rule(doc, 'currency', tier).lines.find((l) => l.keyword === 'BaseType')?.values;
    expect(values('s')).toEqual(['Chaos Orb', 'Divine Orb', 'Mirror of Kalandra']);
    expect(values('b')).toEqual(['Exalted Orb', 'Greater Exalted Orb', 'Orb of Chance']);
    expect(values('c')).toEqual(['Greater Regal Orb']);
    expect(rule(doc, 'currency', 'c').enabled).toBe(true);
    expect(rule(doc, 'currency', 'a').enabled).toBe(false);
    // E stays off; the exhide rule now names Gnawed Jawbone, so it is hidden, not caught by the catch-all.
    expect(rule(doc, 'currency', 'e').enabled).toBe(false);
    expect(values('e')).toEqual(['Gnawed Jawbone', 'Orb of Transmutation']);
    expect(placeItem(doc, 'Gnawed Jawbone').block!.tier).toBe('exhide');
    expect(currencyStatus(doc, 'Omen of Chance', 'Ritual')).toMatchObject({ tier: 's', named: true });

    // Rules that are off stay commented out in the file, with the new names in them.
    const text = serializeFilter(doc);
    expect(text).toContain('#\tBaseType == "Gnawed Jawbone" "Orb of Transmutation"');
    expect(text).toContain('\tBaseType == "Omen of Chance" "Omen of Light"');
  });

  it('never rounds down into a tier the strictness hides: up instead', () => {
    const doc = load();
    const currency = valueLists(doc).get('currency')!;
    // A is off between S and B: down to B.
    expect(nearestTier(currency, 'a')).toBe('b');
    // An omen list with S, B, C: D goes up to C (nothing lower), A down to B.
    const omen = valueLists(doc).get('currency->omen')!;
    expect(nearestTier(omen, 'd')).toBe('c');
    expect(nearestTier(omen, 'a')).toBe('b');
    // A list with no D, and an E the strictness hides: D goes up to C, not into hidden E.
    rule(doc, 'currency', 'd').tier = 'notd';
    const noD = valueLists(doc).get('currency')!;
    expect([...noD.tiers.keys()]).toEqual(['s', 'a', 'b', 'c', 'e']);
    expect(nearestTier(noD, 'd')).toBe('c');
    expect(nearestTier(noD, 'e')).toBe('e');
  });

  it('previews each tier price with the look its items get', () => {
    const doc = load();
    const lists = valueLists(doc);
    const currency = mainValueList(lists)!;
    expect(currency.key).toBe('currency');
    // S shows as itself; A is off between S and B, so A-priced currency drops as B.
    expect(tierLook(currency, 's')).toMatchObject({ tier: 's', rule: rule(doc, 'currency', 's'), shown: true });
    expect(tierLook(currency, 'a')).toMatchObject({ tier: 'b', rule: rule(doc, 'currency', 'b'), shown: true });
    // E is off below the lowest tier that is on: the strictness hides what lands there.
    expect(tierLook(currency, 'e')).toMatchObject({ tier: 'e', shown: false });
    // An emptied tier switches on again when it is filled, so it shows.
    rule(doc, 'currency', 'd').lines = rule(doc, 'currency', 'd').lines.filter((l) => l.keyword !== 'BaseType');
    rule(doc, 'currency', 'd').enabled = false;
    expect(tierLook(valueLists(doc).get('currency')!, 'd')).toMatchObject({ tier: 'd', shown: true });
    // No currency list: the list naming the most items (4 lineage gems to 3 omens).
    lists.delete('currency');
    expect(mainValueList(lists)!.key).toBe('gems->lineage');
    expect(mainValueList(new Map())).toBeUndefined();
  });

  it('names a tier\'s preview after the most traded item at that price', () => {
    const items = [
      { name: 'Mirror of Kalandra', type: 'Currency', exalted: 50000, volume: 400 },
      { name: 'Divine Orb', type: 'Currency', exalted: 150, volume: 90000 },
      { name: 'Omen of Light', type: 'Ritual', exalted: 300, volume: 120000 },
      { name: 'Chaos Orb', type: 'Currency', exalted: 6, volume: 70000 },
      { name: 'Orb of Annulment', type: 'Currency', exalted: 6, volume: 70000 },
      { name: 'Orb of Augmentation', type: 'Currency', exalted: 0.1 },
      { name: 'Free', type: 'Currency', exalted: 0, volume: 1e9 },
    ];
    const t: TierThresholds = { s: 150, a: 15, b: 4, c: 1, d: 0.25, e: 0.2 };
    expect(tierSample(items, t, 's')?.name).toBe('Omen of Light');
    expect(tierSample(items, t, 's', 'Currency')?.name).toBe('Divine Orb');
    // Same volume: the dearer one, else the first.
    expect(tierSample(items, t, 'b')?.name).toBe('Chaos Orb');
    expect(tierSample(items, t, 'hide')?.name).toBe('Orb of Augmentation');
    expect(tierSample(items, t, 'a')).toBeUndefined();
  });

  it('hides items cheaper than E\'s minimum, and brings them back when they rise', () => {
    const doc = load();
    const floor: TierThresholds = { s: 100, a: 15, b: 4, c: 2, d: 1.5, e: 1 };
    const items: ValuedItem[] = [
      { name: 'Regal Orb', type: 'Currency', exalted: 0.53 }, // D (on) -> hide
      { name: 'Orb of Transmutation', type: 'Currency', exalted: 0.12 }, // E, hidden at this strictness already: stays
      { name: 'Orb of Augmentation', type: 'Currency', exalted: 0.05 }, // new -> hidden, not left to the catch-all
      { name: 'Exalted Orb', type: 'Currency', exalted: 1 }, // C -> E (at the floor, not under it)
      { name: 'Scroll of Wisdom', type: 'Currency', exalted: 0.01 }, // supplies: kept
      { name: 'Omen of Gambling', type: 'Ritual', exalted: 0.5 }, // omens have no hide rule: lowest tier, C already
      { name: "Medved's Felling", type: 'LineageSupportGems', exalted: 0.5 }, // no hide rule: lowest tier, B already
    ];
    const plan = planAutoTier(doc, items, floor);
    expect(plan.map((m) => `${m.name}: ${m.from ?? 'new'} -> ${m.to}`)).toEqual([
      'Regal Orb: d -> hide',
      'Orb of Augmentation: new -> hide',
      'Exalted Orb: c -> e',
    ]);
    const exhide = rule(doc, 'currency', 'exhide');
    expect(plan[0]!.target).toBe(exhide);
    expect(applyAutoTier(doc, plan)).toEqual({ moved: 2, added: 1, hidden: 2 });

    expect(placeItem(doc, 'Regal Orb').block).toBe(exhide);
    expect(placeItem(doc, 'Orb of Augmentation').block).toBe(exhide);
    expect(rule(doc, 'currency', 'd').lines.find((l) => l.keyword === 'BaseType')!.values).toEqual(["Artificer's Orb", 'Gnawed Jawbone']);
    expect(rule(doc, 'currency', 'd').enabled).toBe(true);
    const regal = currencyStatus(doc, 'Regal Orb', 'Currency');
    expect(regal).toMatchObject({ list: 'currency', hidden: true, named: true });
    expect(regal.fixed).toBeUndefined();
    expect(regal.tier).toBeUndefined();
    // Supplies in a Hide rule stay special, not "hidden".
    expect(currencyStatus(doc, 'Scroll of Wisdom', 'Currency').fixed).toBe('special');
    // Planning again changes nothing.
    expect(planAutoTier(doc, items, floor)).toEqual([]);

    // The price rises: back to a tier, which wins over the later Hide rule.
    const back = planAutoTier(doc, [{ name: 'Regal Orb', type: 'Currency', exalted: 3 }], floor);
    expect(back.map((m) => `${m.from} -> ${m.to}`)).toEqual(['hide -> c']);
    expect(applyAutoTier(doc, back)).toEqual({ moved: 1, added: 0, hidden: 0 });
    expect(currencyStatus(doc, 'Regal Orb', 'Currency')).toMatchObject({ tier: 'c' });
    expect(placeItem(doc, 'Regal Orb').block).toBe(rule(doc, 'currency', 'c'));
  });

  it('fills a tier again that hiding emptied, switching it back on', () => {
    const doc = load();
    const floor: TierThresholds = { s: 100, a: 15, b: 4, c: 2, d: 1.5, e: 1 };
    const cheap = ["Artificer's Orb", 'Gnawed Jawbone', 'Regal Orb'].map((name) => ({ name, type: 'Currency', exalted: 0.5 }));
    applyAutoTier(doc, planAutoTier(doc, cheap, floor));
    const d = rule(doc, 'currency', 'd');
    expect(d.enabled).toBe(false); // emptied: an empty BaseType line can't stay on
    const list = valueLists(doc).get('currency')!;
    expect(list.usable.has('d')).toBe(true);

    // Not a tier the strictness hides: an item worth D goes there, and D shows again.
    const plan = planAutoTier(doc, [{ name: 'Regal Orb', type: 'Currency', exalted: 1.6 }], floor);
    expect(plan.map((m) => m.to)).toEqual(['d']);
    applyAutoTier(doc, plan);
    expect(d.enabled).toBe(true);
    expect(placeItem(doc, 'Regal Orb').block).toBe(d);
  });

  it('hides one item by hand', () => {
    const doc = load();
    moveToTier(doc, 'Chaos Orb', valueLists(doc).get('currency')!.hideFallback!);
    expect(currencyStatus(doc, 'Chaos Orb', 'Currency')).toMatchObject({ hidden: true });
    expect(rule(doc, 'currency', 'b').lines.find((l) => l.keyword === 'BaseType')!.values).toEqual(['Greater Exalted Orb']);
  });

  it('moves one item by hand the same way', () => {
    const doc = load();
    moveToTier(doc, 'Exalted Orb', rule(doc, 'currency', 'b'));
    expect(currencyStatus(doc, 'Exalted Orb', 'Currency').tier).toBe('b');
    expect(rule(doc, 'currency', 'c').lines.find((l) => l.keyword === 'BaseType')!.values).toEqual(['Orb of Chance']);
  });

  it('tiers Expedition Logbooks by price, out of NeverSink\'s S-look rule for their class', () => {
    const text = fixture('filters/currency-tiers.filter') +
      '\nShow # $type->maplike->special $tier->logbookshigh !apex_stier\n\tClass == "Expedition Logbook"\n\tSetFontSize 45\n';
    const doc = parseFilter(text);
    const own = blocks(doc).find((b) => b.tier === 'logbookshigh')!;
    const LOGBOOK = 'Expedition Logbook';
    const status = currencyStatus(doc, LOGBOOK, 'Expedition');
    expect(status).toMatchObject({ list: 'currency', named: false });
    expect(status.fixed).toBeUndefined();
    expect(status.shownBy).toBe(own);

    // 36 ex is an A price; this list leaves A unused, so B.
    const items: ValuedItem[] = [{ name: LOGBOOK, type: 'Expedition', exalted: 36 }];
    const plan = planAutoTier(doc, items, T);
    expect(plan.map((m) => [m.name, m.from, m.to])).toEqual([[LOGBOOK, undefined, 'b']]);
    applyAutoTier(doc, plan);
    expect(placeItem(doc, LOGBOOK).block).toBe(rule(doc, 'currency', 'b'));
    expect(own.enabled).toBe(false);
    expect(rule(doc, 'currency', 'b').lines.find((l) => l.keyword === 'Class')!.values).toEqual(['Stackable Currency', LOGBOOK]);
    expect(planAutoTier(doc, items, T)).toEqual([]);

    // Cheaper than E's minimum: the hide rule takes it, Class line and all.
    applyAutoTier(doc, planAutoTier(doc, [{ ...items[0]!, exalted: 0.1 }], { ...T, e: 0.5 }));
    expect(currencyStatus(doc, LOGBOOK, 'Expedition')).toMatchObject({ hidden: true });
    const hide = valueLists(doc).get('currency')!.hideFallback!;
    expect(hide.lines.find((l) => l.keyword === 'Class')!.values).toEqual(['Stackable Currency', LOGBOOK]);
    expect(rule(doc, 'currency', 'b').lines.find((l) => l.keyword === 'Class')!.values).toEqual(['Stackable Currency']);
    const out = serializeFilter(doc);
    expect(serializeFilter(parseFilter(out))).toBe(out);
  });

  it('places every Currency Exchange item of a real snapshot sensibly', () => {
    const snapshot = fixtureJson<{ rates: { exalted: number }; types: Record<string, [string, number, number][]> }>('ninja-exchange.json');
    const items = Object.entries(snapshot.types).flatMap(([type, rows]) =>
      rows.map(([name, div]) => ({ name, type, exalted: div * snapshot.rates.exalted })),
    );
    expect(items.length).toBeGreaterThan(300);
    const doc = load();
    const plan = planAutoTier(doc, items, T);
    // Every move stays inside a value list, and only S..E are targets.
    for (const move of plan) expect(move.to !== 'hide' && valueLists(doc).get(move.list)!.tiers.get(move.to)).toBe(move.target);
    expect(plan.find((m) => m.name === 'Divine Orb')).toBeUndefined();
    expect(plan.find((m) => m.name === 'Mirror of Kalandra')).toBeUndefined();

    // With the default prices (S 1 div) and an E minimum, applying a plan settles: planning again moves nothing.
    const rates = { exaltedPerDivine: snapshot.rates.exalted, chaosPerDivine: (snapshot.rates as Record<string, number>).chaos };
    for (const e of [0, 0.3, 1, 5]) {
      const settled = load();
      const t = tierThresholds({ ...DEFAULT_TIER_PRICES, e: { amount: e, unit: 'exalted' } }, rates)!;
      expect(t.s).toBeCloseTo(snapshot.rates.exalted);
      const first = planAutoTier(settled, items, t);
      if (e > 0) expect(first.some((m) => m.to === 'hide')).toBe(true);
      applyAutoTier(settled, first);
      expect(planAutoTier(settled, items, t).map((m) => `${m.name}: ${m.from} -> ${m.to}`)).toEqual([]);
    }
    // Divine Orb is worth exactly the S price of 1 div.
    expect(planAutoTier(load(), items, tierThresholds(DEFAULT_TIER_PRICES, rates)!).find((m) => m.name === 'Divine Orb')).toBeUndefined();
    expect(exchangeCategoryLabel('Ritual')).toBe('Omens');
    expect(exchangeCategoryLabel('SomethingNew')).toBe('Something New');
  });
});
