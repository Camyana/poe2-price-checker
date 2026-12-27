import { describe, expect, it } from 'vitest';
import { parseItem } from '../src/core/item/parser';
import { affixCounts, modValues, statWorth, WORTH_BAR } from '../src/core/pricing/mod-value';
import { propertyDrafts } from '../src/core/pricing/properties';
import { SearchProvider, statDrafts } from '../src/core/pricing/search-provider';
import { defaultStatCount } from '../src/core/pricing/stat-count';
import type { PricingContext } from '../src/core/pricing/types';
import { DEFAULT_CONFIG, type AppConfig } from '../src/core/config';
import { StatIndex } from '../src/core/trade/stat-index';
import type { TradeStatGroup } from '../src/core/trade/types';
import { fixture, fixtureJson } from './helpers';

// live-stats.json is a snapshot of /api/trade2/data/stats (Dec 2026).
const live = new StatIndex(fixtureJson<{ result: TradeStatGroup[] }>('live-stats.json').result);

/** Builds the filters the overlay would start with, value rules on. */
function filters(name: string) {
  const item = parseItem(fixture(`items/${name}`));
  const { coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
  const values = modValues(item);
  const stats = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true, coveredMods, values });
  return {
    item,
    values,
    stats,
    on: stats.filter((s) => s.enabled).map((s) => s.label),
    by: (label: string) => stats.find((s) => s.label === label),
  };
}

/** Each mod line and its verdict. */
function verdicts(name: string): Record<string, string | undefined> {
  const item = parseItem(fixture(`items/${name}`));
  const values = modValues(item);
  return Object.fromEntries(item.mods.map((m, i) => [m.text, values?.[i]?.verdict]));
}

describe('statWorth', () => {
  it('rates price-setting stats above filler', () => {
    expect(statWorth('IncreasedLife')).toEqual({ worth: 'key', bar: WORTH_BAR.key });
    expect(statWorth('FireResistance').worth).toBe('key');
    expect(statWorth('ColdAndChaosDamageResistance').worth).toBe('key');
    expect(statWorth('WandMoreSpellDamageManaHybrid').worth).toBe('key');
    expect(statWorth('LocalCriticalStrikeChance').worth).toBe('key');
    // Attributes count from the top tier or two (2026-12-14).
    expect(statWorth('Strength')).toEqual({ worth: 'normal', bar: WORTH_BAR.normal });
    expect(statWorth('DexterityAndIntelligence').worth).toBe('normal');
    expect(statWorth('IncreasedMana').worth).toBe('minor');
    expect(statWorth('LightRadiusAndAccuracy').worth).toBe('minor');
    expect(statWorth('StunThreshold').worth).toBe('minor');
    expect(statWorth('LifeGainedFromEnemyDeath').worth).toBe('minor');
  });

  it("starts each slot's chase stats on at any tier", () => {
    expect(statWorth('IncreasedLife', 'Helmets')).toEqual({ worth: 'key', bar: 0, chase: 'helmets' });
    expect(statWorth('ColdResistance', 'Rings').bar).toBe(0);
    expect(statWorth('MovementVelocity', 'Boots').bar).toBe(0);
    expect(statWorth('BaseSpirit', 'Body Armours').bar).toBe(0);
    expect(statWorth('GlobalIncreaseSpellSkillGemLevel', 'Amulets').bar).toBe(0);
    expect(statWorth('IncreasedAttackSpeed', 'Gloves').bar).toBe(0);
    // Not a chase stat there, or no slot rule: the usual bar.
    expect(statWorth('MovementVelocity', 'Helmets').bar).toBeGreaterThan(0);
    expect(statWorth('IncreasedLife', 'Wands')).toEqual({ worth: 'key', bar: WORTH_BAR.key });
    expect(statWorth('MaximumFireResist', 'Shields').bar).toBeGreaterThan(0);
  });

  it('keeps minion and ally resistances out of the defence rules', () => {
    expect(statWorth('MinionElementalResistance').worth).toBe('normal');
    expect(statWorth('AlliesInPresenceAllResistances').worth).toBe('normal');
  });

  it('lowers the bar for skill levels and movement speed', () => {
    expect(statWorth('GlobalIncreaseTrapSkillGemLevelWeapon').bar).toBeLessThan(WORTH_BAR.key);
    expect(statWorth('GlobalIncreaseSpellSkillGemLevel').bar).toBeLessThan(WORTH_BAR.key);
    expect(statWorth('MovementVelocity').bar).toBeLessThan(WORTH_BAR.key);
  });

  it('treats stats it has no rule for as normal', () => {
    expect(statWorth('SomethingNewInAPatch')).toEqual({ worth: 'normal', bar: WORTH_BAR.normal });
  });
});

describe('modValues', () => {
  it('judges each roll against the best tier the base can roll', () => {
    const item = parseItem(fixture('items/rare-gloves.txt'));
    const values = modValues(item)!;
    const life = values[item.mods.findIndex((m) => m.text === '+113 to maximum Life')]!;
    expect(life).toMatchObject({ side: 'prefix', tier: 3, tierCount: 9, worth: 'key', verdict: 'valuable' });
    expect(life.score).toBeCloseTo(0.77, 2);
    expect(verdicts('rare-gloves.txt')).toEqual({
      'Adds 2 to 46 Lightning damage to Attacks': 'valuable',
      '+113 to maximum Life': 'valuable',
      '79% increased Evasion and Energy Shield': 'valuable',
      '+35% to Cold Resistance': 'valuable',
      'Leech 8.73% of Physical Attack Damage as Mana': 'filler', // tier 1, but mana leech rarely sets a price
      '+22% to Chaos Resistance': 'valuable',
    });
  });

  it('marks low tiers of good stats as low, and leaves implicits alone', () => {
    expect(verdicts('abyss-amulet-advanced.txt')).toEqual({
      '12% increased Rarity of Items found': undefined,
      '+82 to maximum Life': 'valuable', // tier 4 of 9, but life is chased on amulets
      '+22 to Strength': 'low', // tier 4 of 8
      '+33% to Fire Resistance': 'valuable',
      '21% increased Global Armour, Evasion and Energy Shield': 'valuable', // desecrated lord mod
    });
  });

  it('accepts 25% movement speed on boots', () => {
    expect(verdicts('rare-boots-speed.txt')).toEqual({
      '25% increased Movement Speed': 'valuable',
      '+64 to maximum Life': 'valuable', // chased on boots at any tier
      '+38% to Fire Resistance': 'valuable',
      '+12 to Strength': 'low',
      '+150 to Stun Threshold': 'filler',
    });
  });

  it('values weapon damage, crit chance and trap skill levels on a trap tool', () => {
    // Since 1.0 traps roll ordinary weapon mods in place of trap damage and trap crit.
    const item = parseItem(
      fixture('items/rare-trap-tool.txt')
        .replace('98% increased Trap Damage', '160% increased Physical Damage')
        .replace('+120 to maximum Mana', '+126 to Accuracy Rating')
        .replace('85% increased Critical Hit Chance with Traps', '60% increased Critical Hit Chance'),
    );
    const values = modValues(item)!;
    // The mod table says "Trap Skill Gems"; the game says "Trap Skills".
    expect(Object.fromEntries(item.mods.map((m, i) => [m.text, values[i]?.verdict]))).toEqual({
      '160% increased Physical Damage': 'valuable',
      '+126 to Accuracy Rating': 'filler',
      '+3 to Level of all Trap Skills': 'valuable',
      '60% increased Critical Hit Chance': 'valuable',
      'Gain 30 Life per enemy killed': 'filler',
    });
  });

  it('values the more spell damage wands roll since 1.0', () => {
    const wand = ['Item Class: Wands', 'Rarity: Rare', 'Grim Song', 'Withered Wand', '--------', 'Item Level: 82', '--------'];
    const verdict = (line: string) => modValues(parseItem([...wand, line].join('\n')))![0]?.verdict;
    expect(verdict('45% more Spell Damage')).toBe('valuable');
    expect(verdict('12% more Spell Damage')).toBe('low');
  });

  it('can not judge mods missing from the table, or uniques', () => {
    expect(verdicts('rare-ring.txt')['8% reduced Mana Cost of Skills']).toBe('unknown');
    expect(modValues(parseItem(fixture('items/unique-body.txt')))).toBeUndefined();
  });
});

describe('statDrafts with value rules', () => {
  it('starts only the valuable totals and mods on', () => {
    const f = filters('rare-gloves.txt');
    expect(f.on).toEqual(['Total Resistance', 'Total maximum Life', 'Adds 2 to 46 Lightning damage to Attacks']);
    expect(f.by('Leech 8.73% of Physical Attack Damage as Mana')).toMatchObject({ enabled: false, tier: 1, verdict: 'filler' });
    expect(f.by('Total Elemental Resistance')?.why).toMatch(/broader total/);
  });

  it('turns a total on for one good roll and leaves low rolls and implicits off', () => {
    const f = filters('rare-ring.txt');
    // The mana cost line isn't in the mod table, so it keeps the old default.
    expect(f.on).toEqual(['Total Elemental Resistance', 'Total maximum Life', '8% reduced Mana Cost of Skills']);
    expect(f.by('+20% to Cold Resistance')).toMatchObject({ source: 'implicit', enabled: false });
    expect(f.by('Adds 4 to 9 Physical Damage to Attacks')).toMatchObject({ enabled: false, tier: 6, verdict: 'low' });
    expect(f.by('Total Cold Resistance')?.why).toMatch(/Only the base/);
  });

  it('leaves a total off when only low rolls feed it', () => {
    const f = filters('rare-ring-topaz.txt');
    expect(f.by('Adds 12 to 19 Fire damage to Attacks')).toMatchObject({ enabled: false, verdict: 'low' });
    expect(f.by('Total Physical Damage')?.enabled ?? false).toBe(false);
  });

  it('starts life on wherever it is a chase stat', () => {
    const f = filters('abyss-amulet-advanced.txt');
    expect(f.on).toEqual(['Total Elemental Resistance', 'Total maximum Life', '21% increased Global Armour, Evasion and Energy Shield']);
  });

  it('adds two middling resistances up to a total worth searching', () => {
    const text = fixture('items/rare-ring.txt')
      .replace('+35% to Fire Resistance', '+28% to Fire Resistance')
      .replace('+12% to Lightning Resistance', '+29% to Lightning Resistance')
      .replace('Item Class: Rings', 'Item Class: Wands'); // no slot rule, so resistances need their tier
    const item = parseItem(text);
    const values = modValues(item)!;
    // Tier 4 of 8 each: too low alone.
    expect(values.filter((v) => v?.verdict === 'low')).toHaveLength(3); // both resistances and the physical damage
    const stats = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true, values });
    expect(stats.find((s) => s.label === 'Total Elemental Resistance')).toMatchObject({ enabled: true, itemValue: 77 });
  });

  it('starts a top-tier attribute on (live Dec 13: Total Dexterity 29+ took this ring from 21 listings to 0)', () => {
    // 2026-12-14: tier 1 attributes should be ticked, even so.
    const f = filters('rare-ring-topaz.txt');
    expect(f.on).toEqual(['Total Elemental Resistance', 'Total Dexterity']);
    expect(f.by('Total Elemental Resistance')).toMatchObject({ itemValue: 58, min: 53 });
    expect(f.by('+33 to Dexterity')).toMatchObject({ enabled: false, tier: 1, verdict: 'valuable' });
    expect(f.by('Adds 12 to 19 Fire damage to Attacks')).toMatchObject({ enabled: false, tier: 5, verdict: 'low' });
  });

  it('leaves low attribute rolls and mana off', () => {
    const f = filters('rare-boots-speed.txt');
    expect(f.on).toEqual(['Total Elemental Resistance', 'Total maximum Life', 'Total Movement Speed']);
    expect(f.by('Total Strength')).toMatchObject({ enabled: false });
  });

  // A real Blood Veil (2026-12-14) started with only energy shield and resistance.
  it('starts life and a top attribute on for an energy shield helmet', () => {
    const f = filters('rare-helmet-es.txt');
    expect(f.on).toEqual(['Total Elemental Resistance', 'Total maximum Life', 'Total Intelligence']);
    expect(f.by('+31 to maximum Life')?.why).toMatch(/buyers look for on helmets/);
    expect(f.by('+327 to Accuracy Rating')).toMatchObject({ enabled: false, verdict: 'filler' });
  });

  it('judges the life half of a hybrid as life', () => {
    // Energy shield + life, tier 3 of 6: the shield half is in the Energy Shield filter.
    const text = fixture('items/rare-helmet-es.txt').replace(
      '29% increased Energy Shield\n+31 to maximum Life',
      '{ Prefix Modifier "Bishop\'s" (Tier: 3) — Defences, Life }\n29(27-32)% increased Energy Shield\n+31(26-32) to maximum Life\n{ Prefix Modifier "Consistent" (Tier: 3) — Attack }',
    );
    const item = parseItem(text);
    const values = modValues(item)!;
    const at = (line: string) => values[item.mods.findIndex((m) => m.text === line)]!;
    expect(at('+31 to maximum Life')).toMatchObject({ verdict: 'valuable', standalone: true, group: 'LocalIncreasedEnergyShieldAndLife' });
    expect(at('29% increased Energy Shield').standalone).toBeUndefined();
    const stats = statDrafts(item, live, {
      minPercent: 95,
      enableByDefault: true,
      preferPseudo: true,
      coveredMods: propertyDrafts(item, { minPercent: 95, enableByDefault: true }).coveredMods,
      values,
    });
    expect(stats.find((s) => s.label === 'Total maximum Life')).toMatchObject({ enabled: true, itemValue: 31 });
  });

  it('counts a hybrid mod once when a property filter covers half of it', () => {
    const item = parseItem(fixture('items/rare-crossbow-advanced.txt'));
    const { coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    const values = modValues(item);
    const stats = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true, coveredMods, values });
    const accuracy = stats.find((s) => s.label === '+154 to Accuracy Rating');
    if (accuracy) expect(accuracy.enabled).toBe(false);
    // The accuracy half is judged as accuracy: filler either way.
    expect(values?.[item.mods.findIndex((m) => m.text === '+154 to Accuracy Rating')]?.verdict).toBe('filler');
  });

  it('keeps every mod line on without value rules', () => {
    const item = parseItem(fixture('items/rare-ring.txt'));
    const stats = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: true });
    expect(stats.find((s) => s.label === 'Adds 4 to 9 Physical Damage to Attacks')?.enabled).toBe(true);
    expect(stats.every((s) => s.tier === undefined && s.why === undefined)).toBe(true);
  });
});

describe('mods with more than one line', () => {
  // A real bow (2026-12-15): a hybrid prefix ("Conqueror's": physical damage
  // and accuracy) and a desecrated suffix with two lines. Each is one affix.
  const bow = () => parseItem(fixture('items/rare-bow-desecrated-advanced.txt'));
  const valueOf = (item: ReturnType<typeof parseItem>, line: string) => {
    const i = item.mods.findIndex((m) => m.text === line);
    expect(i).toBeGreaterThanOrEqual(0);
    return modValues(item)![i]!;
  };

  it('puts the lines of one affix together', () => {
    const item = bow();
    const at = (line: string) => valueOf(item, line);
    expect(at('60% increased Physical Damage').affix).toBe(at('+124 to Accuracy Rating').affix);
    expect(at('149% increased Physical Damage').affix).not.toBe(at('60% increased Physical Damage').affix);
    expect(at('18% increased Attack Speed')).toMatchObject({ side: 'suffix', tier: 1, affixName: 'of Amanamu' });
    expect(at('Companions have 16% increased Attack Speed').affix).toBe(at('18% increased Attack Speed').affix);
    // "Fractured Item" is a flag under the mods, not a mod line.
    expect(item.mods.map((m) => m.text)).not.toContain('Fractured Item');
  });

  it('counts each affix once', () => {
    expect(affixCounts(bow())).toEqual({ prefixes: 3, suffixes: 3, max: 3 });
    expect(affixCounts(parseItem(fixture('items/rare-crossbow-advanced.txt')))).toEqual({ prefixes: 2, suffixes: 2, max: 3 });
    expect(affixCounts(parseItem(fixture('items/abyss-amulet-advanced.txt')))).toEqual({ prefixes: 2, suffixes: 2, max: 3 });
  });

  it('finds a two-line desecrated mod in a plain copy by the mod table', () => {
    const item = parseItem(
      [
        'Item Class: Bows',
        'Rarity: Rare',
        'Sorrow Song',
        'Warmonger Bow',
        '--------',
        'Item Level: 80',
        '--------',
        '149% increased Physical Damage',
        'Adds 19 to 30 Physical Damage (crafted)',
        'Leeches 8.64% of Physical Damage as Life (fractured)',
        '18% increased Attack Speed (desecrated)',
        'Companions have 16% increased Attack Speed (desecrated)',
        '--------',
        'Fractured Item',
      ].join('\n'),
    );
    expect(valueOf(item, '18% increased Attack Speed').affix).toBe(valueOf(item, 'Companions have 16% increased Attack Speed').affix);
    expect(affixCounts(item)).toEqual({ prefixes: 2, suffixes: 2, max: 3 });
  });

  it('counts an unrevealed desecrated mod on its side', () => {
    const text = fixture('items/rare-crossbow-advanced.txt') + '--------\nUnrevealed Desecrated Suffix\n';
    expect(affixCounts(parseItem(text))).toEqual({ prefixes: 2, suffixes: 3, max: 3 });
  });

  it("doesn't count when a line's side is unknown", () => {
    // The mana cost line isn't in the mod table, and a plain copy has no headers.
    expect(affixCounts(parseItem(fixture('items/rare-ring.txt')))).toBeUndefined();
    expect(affixCounts(parseItem(fixture('items/unique-body.txt')))).toBeUndefined();
  });

  it('gives the overlay filters the affix each line belongs to', () => {
    const f = filters('rare-bow-desecrated-advanced.txt');
    const speed = f.by('18% increased Attack Speed')!;
    const companions = f.by('Companions have 16% increased Attack Speed')!;
    expect(speed).toMatchObject({ affix: 'suffix', tier: 1, affixName: 'of Amanamu' });
    expect(companions.affixGroup).toBe(speed.affixGroup);
    expect(f.by('+124 to Accuracy Rating')?.affixGroup).toBe(f.by('60% increased Physical Damage')?.affixGroup);
    const groups = new Set(f.stats.filter((s) => s.source !== 'pseudo').map((s) => s.affixGroup));
    expect(groups.size).toBe(6);
  });

  // A real helmet (2026-12-16) with two hybrids: the player asked for one
  // switch per affix, so an affix's lines start in one state.
  it("starts an affix's lines together, on when any of them would be", () => {
    const item = parseItem(fixture('items/rare-helmet-hybrids-advanced.txt'));
    const { coveredMods } = propertyDrafts(item, { minPercent: 90, enableByDefault: true });
    const values = modValues(item);
    // Without the pseudo totals the life half of "Maestro's" starts on, though
    // the Energy Shield filter covers its other half.
    const stats = statDrafts(item, live, { minPercent: 90, enableByDefault: true, preferPseudo: false, coveredMods, values });
    const by = (label: string) => stats.find((s) => s.label === label)!;
    const maestro = stats.filter((s) => s.affixName === "Maestro's");
    expect(maestro.map((s) => [s.label, s.enabled])).toEqual([
      ['39% increased Evasion and Energy Shield', true],
      ['+42 to maximum Life', true],
    ]);
    expect(by('39% increased Evasion and Energy Shield').why).toMatch(/Starts on with the rest of its affix/);
    // "Falcon's": evasion and energy shield the property filters count, and mana: both off.
    expect(stats.filter((s) => s.affixName === "Falcon's").map((s) => s.enabled)).toEqual([false, false]);
  });
});

describe('match count with value rules', () => {
  const draftFor = async (name: string, autoSelectMods: boolean, pricing: Partial<AppConfig['pricing']> = {}) => {
    const config = { ...DEFAULT_CONFIG, pricing: { ...DEFAULT_CONFIG.pricing, autoSelectMods, ...pricing } };
    const ctx = { league: 'Mock', config, data: { stats: async () => live } } as unknown as PricingContext;
    return new SearchProvider().createDraft(parseItem(fixture(`items/${name}`)), ctx);
  };

  it('requires every picked filter, even after more are switched on', async () => {
    const draft = await draftFor('rare-ring-amethyst.txt', true);
    // The physical damage roll goes in through the any-element group instead.
    expect(draft.stats.filter((s) => s.enabled).map((s) => s.label)).toEqual(['Total Elemental Resistance']);
    expect(draft.groups?.map((g) => g.enabled)).toEqual([true]);
    expect(draft.allowMissing).toBe(0);
    expect(draft.statCount).toBeUndefined();
    // Switching the fire damage and chaos implicit on: still all 3, never "2 of 3".
    for (const s of draft.stats) if (/Fire damage|Chaos Resistance$/.test(s.label) && s.source !== 'pseudo') s.enabled = true;
    expect(draft.stats.filter((s) => s.enabled)).toHaveLength(3);
    expect(defaultStatCount(draft.stats, draft.allowMissing!)).toBeUndefined();
  });

  it('requires every filter with everything on too, unless the setting allows a missing one', async () => {
    const draft = await draftFor('rare-ring-amethyst.txt', false);
    expect(draft.allowMissing).toBe(0);
    expect(draft.statCount).toBeUndefined();
    expect((await draftFor('rare-ring-amethyst.txt', false, { allowMissingFilters: 1 })).allowMissing).toBe(1);
  });
});
