import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  blankItem,
  boneActions,
  bundledCraftPools,
  chanceOf,
  compareWays,
  drawOdds,
  essenceActions,
  forgeActions,
  importItem,
  middle,
  modText,
  odds,
  ORBS,
  setMod,
  targetFrom,
  useAction,
  WELL,
  wellChoices,
  type CraftAction,
  type CraftItem,
  type CraftMod,
  type OmenId,
  type PoolMod,
} from '../src/core/crafting';

const pools = bundledCraftPools();
const load = (name: string) => importItem(pools, readFileSync(`test/fixtures/items/${name}.txt`, 'utf8'));
const context = (item: CraftItem, ...omens: OmenId[]) => ({ pool: pools.of(item), item, omens: new Set(omens) });
const orb = (id: string) => ORBS.find((o) => o.id === id)!;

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

/** How often something happens, to compare with a chance. */
function share(times: number, happens: () => boolean): number {
  let hits = 0;
  for (let i = 0; i < times; i++) if (happens()) hits++;
  return hits / times;
}
const TIMES = 8000;
/** Four standard errors: the seeds are fixed, so it never fails by chance. */
const near = (chance: number) => 4 * Math.sqrt((chance * (1 - chance)) / TIMES) + 1e-9;
const expectNear = (seen: number, chance: number) => expect(Math.abs(seen - chance)).toBeLessThan(near(chance));

const bow = load('rare-bow-desecrated-advanced');
/** A rare bow good enough for any tier, with one prefix and two suffixes. */
const open: CraftItem = { ...bow, itemLevel: 82, affixes: bow.affixes.filter((a) => !a.desecrated && !/increased Physical Damage/.test(modText(a.mod!))) };
const ring = load('rare-ring-advanced');

const tiersOf = (item: CraftItem, stat: RegExp): CraftMod[] => pools.of(item).families.find((f) => stat.test(modText(f.tiers[0]!.mod)))!.tiers.map((t) => t.mod);
const PHYSICAL = /^\([\d-]+\)% increased Physical Damage$/;
const physical = tiersOf(open, PHYSICAL);
const anyTier = (tiers: CraftMod[]) => new Set(tiers);
const compare = (item: CraftItem, mod: CraftMod) => compareWays(pools, item, targetFrom(pools.of(item), mod));
const way = (item: CraftItem, mod: CraftMod, id: string, ...omens: OmenId[]) =>
  compare(item, mod)
    .currencies.find((c) => c.id === id)
    ?.ways.find((w) => w.omens.length === omens.length && omens.every((o) => w.omens.includes(o)));

describe('the chance of picking a modifier', () => {
  const entry = (id: string, weight: number, side: 'P' | 'S', ...groups: string[]): PoolMod => ({ mod: { id, side, affix: id, level: 1, groups, lines: [id] }, weight, guess: false });
  const list = [entry('a', 1, 'P', 'A'), entry('b', 2, 'P', 'B'), entry('c', 1, 'S', 'C', 'A')];
  const byId = (found: Map<CraftMod, number>) => Object.fromEntries([...found].map(([m, p]) => [m.id, p]));

  it('rules out what shares a group, and a side that is full', () => {
    const draw = [{ share: 1, mods: list }];
    expect(byId(drawOdds([draw]))).toEqual({ a: 0.25, b: 0.5, c: 0.25 });
    // After a or c only b is left; after b, a and c are even.
    const two = byId(drawOdds([draw, draw]));
    expect(two.a).toBeCloseTo(0.5, 9);
    expect(two.b).toBeCloseTo(1, 9);
    // With one prefix at most, a or b leaves c, unless a shuts it out too.
    const tight = byId(drawOdds([draw, draw], { P: 1, S: 3 }));
    expect(tight.b).toBeCloseTo(0.5 + 0.25, 9);
    expect(tight.c).toBeCloseTo(0.25 + 0.5, 9);
  });

  it('goes over to the other list when one has nothing left', () => {
    const own = [{ share: 0.9, mods: [list[0]!] }, { share: 0.1, mods: [list[1]!] }];
    expect(byId(drawOdds([own, own]))).toEqual({ a: 1, b: 1 });
  });

  it.each<[string, CraftItem, OmenId[]]>([
    ['Exalted Orb', open, ['exaltTwo']],
    ['Perfect Exalted Orb', open, ['exaltPrefix', 'exaltTwo']],
    ['Chaos Orb', bow, ['chaosPrefix']],
    ['Orb of Alchemy', blankItem(ring), []],
  ])('matches what %s does', (id, item, omens) => {
    const stat = item === open || item === bow ? /to \([\d-]+\) Lightning Damage$/ : /to maximum Life$/;
    const wanted = anyTier(tiersOf(item, stat));
    const ctx = context(item, ...omens);
    const { low, high } = chanceOf(ctx.pool, orb(id).scenarios!(ctx), wanted);
    expect(low).toBe(high);
    const random = seeded(5);
    expectNear(share(TIMES, () => useAction(orb(id), ctx, random).item.affixes.some((a) => wanted.has(a.mod!))), low);
    // The list shows the same number, spread over the tiers.
    const all = odds(ctx.pool, orb(id).scenarios!(ctx));
    expect([...wanted].reduce((sum, m) => sum + (all.get(m) ?? 0), 0)).toBeCloseTo(low, 9);
  });

  it('matches what a bone and the Well of Souls do, within the range nobody can narrow down', () => {
    const played = (action: CraftAction, item: CraftItem, wanted: Set<CraftMod>, ...omens: OmenId[]) => {
      const random = seeded(11);
      return share(TIMES, () => wellChoices(context(useAction(action, context(item, ...omens), random).item), random).some((c) => wanted.has(c.mod!)));
    };
    const ancient = boneActions('Bow')[2]!;
    const lightning = anyTier(tiersOf(open, /to \([\d-]+\) Lightning Damage$/));
    const ctx = context(open, 'bonePrefix');
    const chance = chanceOf(ctx.pool, ancient.scenarios!(ctx), lightning);
    expect(chance.low).toBeLessThan(chance.high);
    // The simulator offers the Well's own modifiers least often here.
    expectNear(played(ancient, open, lightning, 'bonePrefix'), chance.high);

    // Body armours have no prefix of the Well's own, so there's nothing to guess.
    const chest = Object.entries(pools.data.bases).find(([, [cls]]) => cls === 'Body Armour')!;
    const armour: CraftItem = { ...blankItem(open), rarity: 'Rare', base: chest[0], itemClass: chest[1][0], pool: chest[1][1] };
    const life = anyTier(tiersOf(armour, /to maximum Life$/));
    const rib = boneActions('Body Armour')[1]!;
    const plain = chanceOf(pools.of(armour), rib.scenarios!(context(armour, 'bonePrefix')), life);
    expect(plain.low).toBe(plain.high);
    expectNear(played(rib, armour, life, 'bonePrefix'), plain.low);
  });

  it('matches what the bench makes of two marks', () => {
    const [, , iron] = forgeActions(pools.of(ring), 'Ring');
    const bench = forgeActions(pools.of(ring), 'Ring').find((a) => a.free)!;
    const plain = { ...ring, affixes: ring.affixes.map((a) => ({ ...a, fractured: false })) };
    const marked = plain.affixes.reduce<CraftItem>((it, _, i) => useAction(iron!, context(it), Math.random, it.affixes[i]).item, plain);
    expect(marked.affixes.filter((a) => a.pending)).toHaveLength(2);
    const all = odds(pools.of(ring), bench.scenarios!(context(marked)));
    expect([...all.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(2, 9);
    const [mod, chance] = [...all].sort((a, b) => b[1] - a[1])[0]!;
    const random = seeded(2);
    expectNear(share(TIMES, () => useAction(bench, context(marked), random).item.affixes.some((a) => a.mod === mod)), chance);
  });
});

describe('every way to get a modifier', () => {
  it('compares an Exalted Orb with an Ancient Jawbone for the best physical damage', () => {
    const best = physical[0]!;
    expect(best).toMatchObject({ level: 82, affix: 'Merciless' });
    const exalt = way(open, best, 'Perfect Exalted Orb')!;
    const bone = way(open, best, 'Ancient Jawbone')!;
    expect(exalt.chance.low).toBe(exalt.chance.high);
    expect(bone.chance.low).toBeLessThan(bone.chance.high);
    // Three choices beat one try, however kind the Well is.
    expect(bone.chance.low).toBeGreaterThan(exalt.chance.high);
    // Towards the right side both do better, and a second go nearly doubles it.
    const aimed = way(open, best, 'Ancient Jawbone', 'bonePrefix')!;
    expect(aimed.chance.low).toBeCloseTo(2 * bone.chance.low, 9);
    const twice = way(open, best, 'Ancient Jawbone', 'bonePrefix', 'boneReroll')!;
    expect(twice.chance.high).toBeCloseTo(1 - (1 - aimed.chance.high) ** 2, 9);
    expect(twice.spent).toEqual(['Ancient Jawbone', 'Omen of Sinistral Necromancy', 'Omen of Abyssal Echoes']);
    // Best first, and the plain way of each before its omens.
    const { currencies } = compare(open, best);
    const tops = currencies.map((c) => Math.max(...c.ways.map((w) => middle(w.chance))));
    expect(tops).toEqual([...tops].sort((a, b) => b - a));
    for (const c of currencies) expect(c.ways[0]!.omens, c.id).toEqual([]);
    // Omens for suffixes, or for a lord whose modifier it isn't, are no help.
    expect(currencies.flatMap((c) => c.ways.flatMap((w) => w.omens)).filter((o) => /Suffix|Ulaman|Amanamu|Kurgal/.test(o))).toEqual([]);
  });

  it('counts better tiers in', () => {
    const chance = (tier: number) => middle(way(open, physical[tier]!, 'Exalted Orb')!.chance);
    expect(chance(1)).toBeGreaterThan(chance(0));
    expect(chance(physical.length - 1)).toBeGreaterThan(chance(1));
  });

  it('says what a currency takes off first', () => {
    expect(way(open, physical[0]!, 'Ancient Jawbone')!.loses).toBeUndefined();
    expect(way(open, physical[0]!, 'Chaos Orb')!.loses).toMatchObject({ count: 1, among: { length: 2 } });
    const full = { ...bow, itemLevel: 82, affixes: bow.affixes.filter((a) => !a.desecrated) };
    // Three prefixes are on it: a bone aimed at them has to clear a place.
    const flat = tiersOf(full, /to \([\d-]+\) Lightning Damage$/)[0]!;
    const aimed = way(full, flat, 'Ancient Jawbone', 'bonePrefix')!;
    expect(aimed.loses!.among.every((a) => a.side === 'P')).toBe(true);
    // An orb has no room there at all.
    expect(compare(full, flat).unusable.find((u) => u.ids.includes('Exalted Orb'))!.reason).toBe('No open prefix.');
  });

  it('knows the sure things, and where a mark goes', () => {
    const essence = essenceActions(pools.of(ring)).find((e) => e.id === 'Perfect Essence of the Mind')!;
    const sure = compare({ ...ring, affixes: ring.affixes.filter((a) => a.side === 'S' || a.mod!.groups[0] !== essence.mod.groups[0]) }, essence.mod);
    expect(sure.currencies[0]).toMatchObject({ id: essence.id, ways: [{ omens: [], chance: { low: 1, high: 1 } }] });

    // Only in its own place can a stat become a better tier of itself.
    const life = tiersOf(ring, /to maximum Life$/);
    const { item, affix } = setMod({ ...ring, itemLevel: 100 }, life[3]!);
    expect(item.affixes.length).toBeGreaterThan(1);
    expect(way(item, life[0]!, 'Eternal Gold')!.mark).toBe(affix);
  });

  it('knows which omen brings a lord’s modifier, and that only bones have it', () => {
    const chain = pools.of(open).desecrated.find((m) => m.lord === 'Kurgal' && m.side === 'P')!;
    const { currencies } = compare(open, chain);
    expect(currencies.every((c) => /Jawbone$/.test(c.id))).toBe(true);
    const lord = way(open, chain, 'Ancient Jawbone', 'bonePrefix', 'boneKurgal')!;
    expect(lord.chance.low).toBeGreaterThan(way(open, chain, 'Ancient Jawbone', 'bonePrefix')!.chance.low);
    // Kurgal has three here, and the first choice is one of them.
    expect(lord.chance.low).toBeGreaterThan(1 / 3);
  });

  it('takes the Well of Souls instead of another bone once one is on it', () => {
    const boned = useAction(boneActions('Bow')[2]!, context(open, 'bonePrefix'), seeded(3)).item;
    const { currencies } = compare(boned, physical[0]!);
    const well = currencies.find((c) => c.id === WELL)!;
    expect(well.ways[0]!.spent).toEqual([]);
    expect(well.ways[0]!.chance).toEqual(way(open, physical[0]!, 'Ancient Jawbone', 'bonePrefix')!.chance);
    expect(well.ways[1]!.spent).toEqual(['Omen of Abyssal Echoes']);
    expect(currencies.some((c) => /Jawbone/.test(c.id))).toBe(false);
  });

  it('leaves the modifier out when the item has it, and says why when nothing works', () => {
    const cruel = bow.affixes.find((a) => a.mod?.affix === 'Cruel')!;
    const { without, currencies } = compare({ ...bow, itemLevel: 82 }, cruel.mod!);
    expect(without?.mod).toBe(cruel.mod);
    expect(currencies.some((c) => c.id === 'Exalted Orb')).toBe(true);
    expect(compare(bow, physical[0]!)).toMatchObject({ currencies: [], blocked: expect.stringContaining('item level 82') });
    expect(compare({ ...open, corrupted: true }, physical[0]!).blocked).toBe('Corrupted items can’t be changed.');
    const gloom = [...pools.of(open).runes.values()].flat()[0]!.mod;
    expect(compare(open, gloom).blocked).toBe(`It needs ${gloom.rune} in a socket first.`);
  });

  it('names what works only on another rarity, but not what is past', () => {
    const magic: CraftItem = { ...open, rarity: 'Magic', affixes: [] };
    const reasons = compare(magic, physical[0]!).unusable;
    expect(reasons.find((u) => u.reason === 'Only works on Rare items.')!.ids).toEqual(['Exalted Orb', 'Chaos Orb', 'Ancient Jawbone']);
    expect(reasons.some((u) => /Normal/.test(u.reason))).toBe(false);
    expect(compare(open, physical[0]!).unusable.some((u) => /Transmutation|Regal/.test(u.ids.join()))).toBe(false);
  });

  it('has an answer for every kind of item', () => {
    for (const [base, [itemClass, pool]] of Object.entries(pools.data.bases).filter(([, [, p]], i, all) => all.findIndex(([, [, q]]) => q === p) === i)) {
      const item: CraftItem = { ...blankItem(open), itemLevel: 100, base, itemClass, pool, rarity: /Flask/.test(itemClass) ? 'Magic' : 'Rare' };
      // A few of each: the rest only differ in their weights.
      for (const family of pools.of(item).families.filter((_, i) => i % 9 === 0)) {
        const { currencies, blocked } = compareWays(pools, item, targetFrom(pools.of(item), family.tiers[0]!.mod));
        expect(blocked).toBeUndefined();
        expect(currencies.length, `${base}: ${modText(family.tiers[0]!.mod)}`).toBeGreaterThan(0);
        for (const { ways } of currencies) for (const { chance } of ways) expect(chance.low > 0 && chance.high <= 1 + 1e-9).toBe(true);
      }
    }
  }, 20_000);
});
