import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BASE,
  canStartWith,
  bundledCraftPools,
  CraftSession,
  findPlan,
  isBlueBase,
  isOn,
  modText,
  playRoute,
  RoutePlayer,
  routeSteps,
  setMod,
  startItem,
  startWith,
  situation,
  targetFrom,
  type Affix,
  type CraftItem,
  type Plan,
  type PlanTarget,
} from '../src/core/crafting';

const pools = bundledCraftPools();

/** Random numbers that come out the same on every run (mulberry32). */
function seeded(seed = 1): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const blank = (pool: string, itemLevel = 82): CraftItem => ({
  rarity: 'Normal',
  base: 'Test base',
  itemClass: pools.classOf(pool),
  pool,
  itemLevel,
  implicits: [],
  enchants: [],
  affixes: [],
});

/** The lowest tier from a level up whose text has these words, or a better one. */
function want(pool: string, text: string, level: number): PlanTarget {
  const { mods, desecrated, essences, runes } = pools.pool(pool);
  const all = [...[...mods, ...[...runes.values()].flat()].map((m) => m.mod), ...desecrated, ...essences.values()].filter((m) => modText(m).includes(text) && m.level >= level);
  return targetFrom(pools.pool(pool), all.sort((a, b) => a.level - b.level)[0]!);
}

/** Currency Exchange prices of 24 December 2026, in Exalted Orbs. */
const PRICES: Record<string, number> = {
  'Orb of Transmutation': 0.23,
  'Greater Orb of Transmutation': 0.51,
  'Orb of Augmentation': 0.24,
  'Greater Orb of Augmentation': 0.49,
  'Regal Orb': 0.88,
  'Greater Regal Orb': 2.1,
  'Orb of Alchemy': 1.2,
  'Exalted Orb': 1,
  'Greater Exalted Orb': 6.6,
  'Chaos Orb': 12,
  'Orb of Annulment': 118,
  'Greater Essence of the Body': 0.41,
  'Greater Essence of Insulation': 1.9,
  'Scarlet Hide': 1.3,
  'Preserved Rib': 9,
};

/** How many of a currency a finished item takes. */
const uses = (found: Plan, name: string) => found.uses.find(([n]) => n === name)?.[1] ?? 0;

const plan = (pool: string, targets: PlanTarget[], prices: Record<string, number>, basePrice = 5): Plan | undefined =>
  findPlan({ pool: pools.pool(pool), base: blank(pool), targets, price: (name) => prices[name], basePrice });

describe('cheapest route', () => {
  it('works out a single step by hand', () => {
    const speed = want('Boots_dex', 'Movement Speed', 65);
    const only = plan('Boots_dex', [speed], { 'Orb of Transmutation': 1 }, 9)!;
    const { mods } = pools.pool('Boots_dex');
    const total = mods.reduce((sum, m) => sum + m.weight, 0);
    const chance = mods.filter((m) => speed.mods.includes(m.mod)).reduce((sum, m) => sum + m.weight, 0) / total;
    expect(only.chance).toBeCloseTo(chance, 9);
    expect(only.cost).toBeCloseTo(10 / chance, 3);
    expect(uses(only, BASE)).toBeCloseTo(1 / chance, 6);
  });

  it('uses dearer currencies only when they pay off', () => {
    const targets = [want('Boots_dex', 'Movement Speed', 65), want('Boots_dex', 'to maximum Life', 46)];
    const { 'Scarlet Hide': _, ...less } = PRICES;
    const without = plan('Boots_dex', targets, less)!;
    const withHide = plan('Boots_dex', targets, PRICES)!;
    expect(uses(withHide, 'Scarlet Hide')).toBeGreaterThan(1);
    expect(withHide.cost).toBeLessThan(without.cost);
    expect(plan('Boots_dex', targets, { ...PRICES, 'Scarlet Hide': 5000 })!.cost).toBeCloseTo(without.cost, 3);
  });

  it('says so when it can’t be done', () => {
    const life = want('Boots_dex', 'to maximum Life', 46);
    expect(plan('Boots_dex', [life], { 'Regal Orb': 1 })).toBeUndefined();
    expect(() => plan('Boots_dex', [life, want('Boots_dex', 'to maximum Life', 60)], PRICES)).toThrow('can’t be on one item together');
  });
});

describe('a route that takes many of the same orb', () => {
  // With the prices of 15 December this one is all Chaos Orbs, a few hundred
  // in a row: the search once went round in circles on it and never ended.
  const snapshot = JSON.parse(readFileSync('test/fixtures/ninja-exchange.json', 'utf8')) as { types: Record<string, [string, number][]> };
  const divines = new Map(Object.values(snapshot.types).flat() as [string, number][]);
  const prices = Object.fromEntries([...divines].map(([name, value]) => [name, value / divines.get('Exalted Orb')!]));
  const targets = [want('Boots_str', 'Movement Speed', 82), want('Boots_str', 'to Fire Resistance', 82), want('Boots_str', 'to Cold Resistance', 82)];

  it('is found, and what it uses adds up to what it costs', () => {
    const found = plan('Boots_str', targets, prices)!;
    expect(uses(found, 'Chaos Orb')).toBeGreaterThan(50);
    const spent = found.uses.reduce((sum, [name, count]) => sum + count * (name === BASE ? 5 : prices[name]!), 0);
    expect(spent / found.cost).toBeCloseTo(1, 5);
    expect(uses(found, BASE)).toBeCloseTo(1 / found.chance, 6);
  }, 60_000);
});

describe('a route to follow', () => {
  const found = plan('Boots_dex', [want('Boots_dex', 'Movement Speed', 65), want('Boots_dex', 'to maximum Life', 46)], PRICES)!;
  const player = new RoutePlayer(found.model, found);

  it('comes in steps, from the white base on, starting over last', () => {
    const steps = routeSteps(found);
    expect(steps[0]).toMatchObject({ uses: 1, on: [{ rarity: 'Normal', codes: [] }] });
    expect(steps[0]!.move!.id).toMatch(/Orb of Transmutation/);
    expect(steps[steps.length - 1]!.move).toBeUndefined();
    expect(steps.filter((s) => !s.move)).toHaveLength(1);
    // A base is either finished or given up.
    expect(steps[steps.length - 1]!.uses).toBeCloseTo(1 - found.chance, 6);
    for (const { hit } of steps) expect(hit).toBeLessThanOrEqual(1);
  });

  it('tells what an item it’s for has', () => {
    const [first] = [...found.states.values()].filter((s) => s.done);
    expect(situation(found.model, first!)).toMatchObject({ has: [0, 1], blocked: [], stuck: false });
  });

  it('goes into the history step by step', () => {
    const random = seeded(3);
    let one = player.try(5, random);
    while (!one.finished) one = player.try(5, random);
    const session = new CraftSession(pools, found.model.base);
    session.play(one.steps);
    expect(session.steps).toHaveLength(one.steps.length);
    expect(found.model.done(found.model.codesOf(session.item))).toBe(true);
    const cost = session.spent().reduce((sum, { name, count }) => sum + count * PRICES[name]!, 5);
    expect(cost).toBeCloseTo(one.cost, 6);
    session.undo();
    expect(session.item).toBe(one.steps[one.steps.length - 2]?.item ?? session.start);
  });
});

/** Every currency at one price, so the route tries the rare ones too. */
const FLAT = new Proxy({} as Record<string, number>, { get: () => 1 });

describe('the simulator bears the figures out', () => {
  const boots = (speed: number, life: number, fire?: number) => [
    want('Boots_dex', 'Movement Speed', speed),
    want('Boots_dex', 'to maximum Life', life),
    ...(fire ? [want('Boots_dex', 'to Fire Resistance', fire)] : []),
  ];
  it.each<[string, string, PlanTarget[], Record<string, number>, number]>([
    ['two stats', 'Boots_dex', boots(65, 46), PRICES, 5],
    ['three stats, bones too', 'Boots_dex', boots(65, 54, 60), PRICES, 5],
    ['every omen as cheap as an orb', 'Boots_dex', boots(65, 54, 60), FLAT, 200],
    ['a desecrated stat', 'Boots_dex', [want('Boots_dex', 'to Fire and Chaos Resistances', 0), want('Boots_dex', 'to maximum Life', 54)], PRICES, 5],
  ])('%s', (_name, pool, targets, prices, basePrice) => {
    const found = plan(pool, targets, prices, basePrice)!;
    const played = playRoute(new RoutePlayer(found.model, found), basePrice, seeded(5), { tries: 8000 });
    // The route finder averages over what the other modifiers are, so allow it a few percent on top of chance.
    expect(Math.abs(played.cost - found.cost)).toBeLessThan(3 * played.error + 0.04 * found.cost);
    expect(played.half).toBeLessThan(played.most);
  }, 60_000);
});

describe('an essence of any one attribute', () => {
  it('brings the wanted one a third of the time', () => {
    const boots = pools.pool('Boots_str');
    const dexterity = boots.oneOf.get('Greater Essence of the Infinite')!.find((m) => m.groups[0] === 'Dexterity')!;
    const found = plan('Boots_str', [targetFrom(boots, dexterity)], { 'Orb of Transmutation': 0.23, 'Greater Essence of the Infinite': 1 })!;
    expect(found.chance).toBeCloseTo(1 / 3, 6);
    const played = playRoute(new RoutePlayer(found.model, found), 5, seeded(7), { tries: 4000 });
    // It leaves out an attribute the boots have already, which the search can't see.
    expect(played.finished / played.tries).toBeGreaterThan(0.32);
    expect(played.finished / played.tries).toBeLessThan(0.37);
  });
});

describe('runes', () => {
  const RUNES = { ...PRICES, "Artificer's Orb": 1.2, "Uhtred's Sidereus": 40, "Serle's Triumph": 60, "Astrid's Creativity": 80, "Medved's Tending": 40, 'Perfect Exalted Orb': 30 };
  const agrees = (found: Plan, basePrice: number) => {
    const played = playRoute(new RoutePlayer(found.model, found), basePrice, seeded(7), { tries: 4000 });
    expect(played.finished).toBeGreaterThan(50);
    expect(Math.abs(played.cost - found.cost)).toBeLessThan(3 * played.error + 0.04 * found.cost);
  };

  it('are left out where the goal can do without', () => {
    const found = plan('Boots_dex', [want('Boots_dex', 'Movement Speed', 65)], RUNES)!;
    expect(found.model.runes).toEqual([]);
  });

  it('let a modifier roll that a kind of item can’t have otherwise', () => {
    const targets = [want('Boots_dex', 'increased Cooldown Recovery Rate', 55), want('Boots_dex', 'to maximum Life', 46)];
    expect(plan('Boots_dex', targets, PRICES)).toBeUndefined();
    const found = plan('Boots_dex', targets, RUNES)!;
    expect(found.model.runes).toEqual(["Uhtred's Sidereus"]);
    // Every finished item has one, in a socket an orb had to add.
    expect(uses(found, "Uhtred's Sidereus")).toBeGreaterThanOrEqual(1);
    expect(uses(found, "Artificer's Orb")).toBeCloseTo(uses(found, "Uhtred's Sidereus"), 6);
    agrees(found, 5);
  }, 60_000);

  it('make room for a fourth suffix', () => {
    const boots = blank('Boots_dex');
    const suffixes = ['to Fire Resistance', 'to Cold Resistance', 'to Lightning Resistance', 'to Dexterity'].map((text) => want('Boots_dex', text, 12));
    const found = plan('Boots_dex', suffixes, RUNES)!;
    expect(found.model.runes).toEqual(["Serle's Triumph"]);
    agrees(found, 5);
    // However few bases get that far, the steps name it.
    expect(routeSteps(found).some((s) => s.move?.id === "Serle's Triumph")).toBe(true);
    // A socket the base comes with saves the orb.
    const socketed = findPlan({ pool: pools.pool('Boots_dex'), base: { ...boots, sockets: 1 }, targets: suffixes, price: (name) => (RUNES as Record<string, number>)[name], basePrice: 5 })!;
    expect(uses(socketed, "Artificer's Orb")).toBe(0);
    expect(socketed.cost).toBeLessThan(found.cost);
  }, 120_000);

  it('make room for a second crafted modifier', () => {
    const body = pools.pool('Body_Armours_str');
    const names = ['Perfect Essence of the Body', 'Perfect Essence of Seeking'];
    const targets = names.map((name) => targetFrom(body, body.essences.get(name)!));
    const found = plan('Body_Armours_str', targets, { ...RUNES, [names[0]!]: 5, [names[1]!]: 5 })!;
    expect(found.model.runes).toEqual(["Astrid's Creativity"]);
    expect(uses(found, "Astrid's Creativity")).toBeCloseTo(1, 6);
    agrees(found, 5);
  }, 60_000);

  it('make way for another when they don’t stay', () => {
    const boots = pools.pool('Boots_dex');
    const crafted = [...boots.essences].filter(([name, m]) => m.side !== '-' && /^Perfect|Alloy$/.test(name) && !boots.mods.some((o) => o.mod === m)).slice(0, 2);
    // One socket for two runes: the first one's work is done before the second goes in.
    const targets = [...crafted.map(([, m]) => targetFrom(boots, m)), want('Boots_dex', 'increased Cooldown Recovery Rate', 45)];
    const found = plan('Boots_dex', targets, { ...RUNES, ...Object.fromEntries(crafted.map(([name]) => [name, 5])) })!;
    expect(found.model.runes).toEqual(["Uhtred's Sidereus", "Astrid's Creativity"]);
    expect(uses(found, "Artificer's Orb")).toBeLessThan(uses(found, "Uhtred's Sidereus") + uses(found, "Astrid's Creativity"));
    agrees(found, 5);
  }, 60_000);
});

describe('a blue base', () => {
  const pool = pools.pool('Boots_dex');
  const speed = want('Boots_dex', 'Movement Speed', 65);
  const fire = want('Boots_dex', 'to Fire Resistance', 60);
  const blue = (...mods: PlanTarget['mods']): CraftItem => mods.reduce((item, mod) => setMod(item, mod).item, blank('Boots_dex'));
  const find = (base: CraftItem, targets: PlanTarget[], basePrice: number) => findPlan({ pool, base, targets, price: (name) => PRICES[name], basePrice })!;

  it('starts every try with what’s on it', () => {
    const base = blue(speed.mods[0]!);
    expect(base.rarity).toBe('Magic');
    const found = find(base, [speed, fire], 20);
    // Nothing turns a white base blue any more, and one with the speed on it is worth more than its price.
    expect(uses(found, 'Orb of Transmutation') + uses(found, 'Greater Orb of Transmutation')).toBe(0);
    expect(found.cost).toBeLessThan(plan('Boots_dex', [speed, fire], PRICES)!.cost);
    const played = playRoute(new RoutePlayer(found.model, found), 20, seeded(7), { tries: 6000 });
    expect(Math.abs(played.cost - found.cost)).toBeLessThan(3 * played.error + 0.04 * found.cost);
  });

  it('is finished as it is when it has everything', () => {
    const found = find(blue(speed.mods[0]!), [speed], 20);
    expect([found.cost, found.chance]).toEqual([20, 1]);
    expect(routeSteps(found)).toEqual([]);
  });

  it('has room for one modifier a side, none a rune gives', () => {
    const white = blank('Boots_dex');
    const [a, b, c] = [speed, want('Boots_dex', 'to maximum Life', 60), fire].map((t) => t.mods[0]!);
    const on = [a, c, b].reduce((now, mod) => startWith(white, now, mod!), [] as Affix[]);
    expect(on.map((x) => x.mod)).toEqual([c, b]);
    expect(startItem(white, on)).toMatchObject({ rarity: 'Magic', affixes: [{ side: 'P' }, { side: 'S' }] });
    expect(startItem(white, [])).toBe(white);
    // A better tier is that stat too, a lower one isn't.
    const tiers = pool.families.find((f) => f.tiers.some((t) => t.mod === c))!.tiers.map((t) => t.mod);
    expect(tiers.map((mod) => isOn(startWith(white, [], mod), c!))).toEqual(tiers.map((mod) => mod.level >= c!.level));
    expect(canStartWith(pool, a!)).toBe(true);
    expect(canStartWith(pool, want('Boots_dex', 'Cooldown Recovery', 1).mods[0]!)).toBe(false);
    expect(isBlueBase(startItem(white, on))).toBe(true);
    expect(isBlueBase({ ...startItem(white, on), corrupted: true })).toBe(false);
  });

  it('can have something else on it, in the way or not', () => {
    const low = pool.families.find((f) => f.tiers[0]!.mod.groups.join() === fire.mods[0]!.groups.join())!.tiers.at(-1)!.mod;
    const with_ = find(blue(speed.mods[0]!, low), [speed, fire], 20);
    expect(with_.cost).toBeGreaterThan(find(blue(speed.mods[0]!), [speed, fire], 20).cost);
  });
});
