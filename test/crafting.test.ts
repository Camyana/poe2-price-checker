import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  affixLimits,
  affixLines,
  boneActions,
  bundledCraftPools,
  BY_HAND,
  candidates,
  cantSet,
  changeAffix,
  countSide,
  CraftSession,
  currencyArt,
  blankItem,
  essenceActions,
  essenceTier,
  familyRows,
  forgeActions,
  importItem,
  modRanges,
  nextOrb,
  nextTiers,
  odds,
  omen,
  OMEN_ROWS,
  ORBS,
  percent,
  removeAffix,
  setMod,
  shownLines,
  specialMods,
  toggleOmen,
  useAction,
  wellChoices,
  type CraftAction,
  type CraftItem,
  type OmenId,
} from '../src/core/crafting';

const pools = bundledCraftPools();
const load = (name: string) => importItem(pools, readFileSync(`test/fixtures/items/${name}.txt`, 'utf8'));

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

const context = (item: CraftItem, ...omens: OmenId[]) => ({ pool: pools.pool(item.pool), item, omens: new Set(omens) });
const orb = (id: string) => ORBS.find((o) => o.id === id)!;
const texts = (item: CraftItem) => item.affixes.map((a) => affixLines(a).map((l) => l.text).join(' / '));

/** Uses a currency over and over, each time on the item as it was. */
function repeat(action: CraftAction, item: CraftItem, times: number, ...omens: OmenId[]): CraftItem[] {
  const random = seeded(7);
  return Array.from({ length: times }, () => useAction(action, context(item, ...omens), random).item);
}

function craft(item: CraftItem, ...ids: string[]): CraftItem {
  const random = seeded(3);
  return ids.reduce((it, id) => {
    const ctx = context(it);
    expect(orb(id).check(ctx), id).toBeNull();
    return useAction(orb(id), ctx, random).item;
  }, item);
}

describe('modifier pools', () => {
  it('has a pool for every base, with weights and both sides', () => {
    for (const [base, [, pool]] of Object.entries(pools.data.bases)) expect(pools.has(pool), base).toBe(true);
    for (const name of Object.keys(pools.data.pools)) {
      const pool = pools.pool(name);
      expect(pool.families.some((f) => f.side === 'P'), name).toBe(true);
      expect(pool.families.some((f) => f.side === 'S'), name).toBe(true);
      expect(pool.mods.every((m) => m.weight > 0 && m.mod.lines.length > 0), name).toBe(true);
    }
  });

  it('marks the weights nobody has a figure for', () => {
    const rings = pools.pool('Rings').mods;
    expect(rings.some((m) => m.guess)).toBe(true);
    expect(rings.filter((m) => !m.guess).length).toBeGreaterThan(rings.length / 2);
    expect(pools.pool('Ruby').mods.every((m) => m.guess)).toBe(true);
  });
});

describe('reading the hovered item', () => {
  it('reads every mod of an advanced copy, with its flags', () => {
    const bow = load('rare-bow-desecrated-advanced');
    expect(bow).toMatchObject({ rarity: 'Rare', name: 'Sorrow Song', base: 'Warmonger Bow', pool: 'Bows', itemLevel: 80 });
    expect(bow.affixes.map((a) => [a.side, a.mod?.affix])).toEqual([
      ['P', 'Cruel'],
      ['P', "Conqueror's"],
      ['P', 'Razor-sharp'],
      ['S', 'of the Lamprey'],
      ['S', 'of the Desperate'],
      ['S', 'of Amanamu'],
    ]);
    expect(bow.affixes[1]!.values).toEqual([60, 124]);
    expect(affixLines(bow.affixes[2]!)).toEqual([{ text: 'Adds 19 to 30 Physical Damage', range: '(16-24) (28-42)' }]);
    expect(bow.affixes.filter((a) => a.crafted).length).toBe(1);
    expect(bow.affixes[3]!.fractured).toBe(true);
    expect(bow.affixes[5]!.desecrated).toBe(true);
  });

  it('keeps implicits and runes apart from the mods', () => {
    const ring = load('rare-ring-advanced');
    expect(ring.implicits).toEqual([{ line: '+(20-30)% to Cold Resistance', values: [20] }]);
    expect(shownLines([ring.implicits[0]!.line], [20])).toEqual([{ text: '+20% to Cold Resistance', range: '(20-30)' }]);
    const helmet = load('rare-helmet-hybrids-advanced');
    expect(helmet.enchants.map((e) => e.line)).toEqual(['+18% to Lightning Resistance']);
    expect(helmet.affixes).toHaveLength(6);
  });

  it('reads a plain copy and a magic item’s base', () => {
    expect(load('rare-gloves').affixes.every((a) => a.mod)).toBe(true);
    expect(load('magic-flask')).toMatchObject({ rarity: 'Magic', base: 'Ultimate Life Flask', pool: 'Life_Flasks' });
    expect(load('normal-talisman-exceptional')).toMatchObject({ rarity: 'Normal', base: 'Spiny Talisman', affixes: [] });
  });

  it('falls back on class and defences for a base newer than the table', () => {
    const text = readFileSync('test/fixtures/items/rare-body-quality.txt', 'utf8').replace('Elegant Plate', 'Brand New Plate');
    expect(importItem(pools, text)).toMatchObject({ base: 'Brand New Plate', itemClass: 'Body Armour', pool: 'Body_Armours_str' });
  });

  it('keeps the name of a new base that ends in an older one', () => {
    const text = readFileSync('test/fixtures/items/rare-ring-advanced.txt', 'utf8').replace('Sapphire Ring', 'Enriched Sapphire Ring');
    expect(importItem(pools, text)).toMatchObject({ base: 'Enriched Sapphire Ring', itemClass: 'Ring', pool: 'Rings' });
  });

  it('goes by the affix the game names when a patch has moved its range', () => {
    // 1.0.1 makes Searing 12-14% where it was 8-12%: by its numbers alone 13% was the next tier up.
    const text = readFileSync('test/fixtures/items/rare-ring-advanced.txt', 'utf8').replace(
      /\{ Prefix Modifier "Virile".*\r?\n.*/,
      '{ Prefix Modifier "Searing" (Tier: 6) — Damage, Elemental, Fire }\n13(12-14)% increased Fire Damage',
    );
    expect(importItem(pools, text).affixes[0]).toMatchObject({ side: 'P', mod: { affix: 'Searing' }, values: [13] });
  });

  it('keeps the text of a mod it doesn’t know, in its place', () => {
    const text = readFileSync('test/fixtures/items/rare-ring-advanced.txt', 'utf8').replace('+35(31-35)% to Fire Resistance', '7% chance to Sing');
    const last = importItem(pools, text).affixes[1]!;
    expect(last).toMatchObject({ side: 'S', text: ['7% chance to Sing'] });
    expect(last.mod).toBeUndefined();
  });

  it('says why an item can’t be crafted', () => {
    expect(() => load('unique-body')).toThrow(/Unique/);
    expect(() => load('waystone')).toThrow(/Waystones/);
    expect(() => load('currency')).toThrow(/gear/);
  });
});

describe('orbs', () => {
  const ring = () => blankItem(load('rare-ring-advanced'));

  it('takes a blank item to a full rare', () => {
    const item = craft(ring(), 'Orb of Transmutation', 'Orb of Augmentation', 'Regal Orb', 'Exalted Orb', 'Exalted Orb', 'Exalted Orb');
    expect(item.rarity).toBe('Rare');
    expect([countSide(item, 'P'), countSide(item, 'S')]).toEqual([3, 3]);
    const groups = item.affixes.flatMap((a) => a.mod!.groups);
    expect(new Set(groups).size).toBe(groups.length);
    expect(orb('Exalted Orb').check(context(item))).toMatch(/No open/);
  });

  it('rolls whole values inside their ranges', () => {
    for (const item of repeat(orb('Orb of Alchemy'), ring(), 200)) {
      expect(item.affixes).toHaveLength(4);
      for (const a of item.affixes) {
        modRanges(a.mod!).forEach((r, i) => {
          expect(a.values[i]).toBeGreaterThanOrEqual(r.min);
          expect(a.values[i]).toBeLessThanOrEqual(r.max);
          if (!r.decimals) expect(Number.isInteger(a.values[i])).toBe(true);
        });
      }
    }
  });

  it('keeps Greater and Perfect orbs to their minimum level, except for stats that would drop out', () => {
    const item = { ...load('rare-ring-advanced'), itemLevel: 60 };
    const pool = pools.pool('Rings');
    const allowed = candidates(pool, item, { minLevel: 50 });
    expect(allowed.some((c) => c.mod.level < 50)).toBe(true);
    for (const { mod } of allowed.filter((c) => c.mod.level < 50)) {
      const family = pool.families.find((f) => f.tiers.some((t) => t.mod === mod))!;
      expect(family.tiers.find((t) => t.mod.level <= 60)!.mod).toBe(mod);
    }
    expect(orb('Perfect Exalted Orb').check(context({ ...item, itemLevel: 49 }))).toMatch(/item level 50/);
  });

  it('gives odds that add up and match what it rolls', () => {
    const item = load('rare-ring-advanced');
    for (const id of ['Exalted Orb', 'Chaos Orb']) {
      const chances = odds(pools.pool('Rings'), orb(id).scenarios!(context(item)));
      expect([...chances.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
      const life = [...chances].filter(([m]) => m.groups.includes('IncreasedLife')).reduce((sum, [, c]) => sum + c, 0);
      const times = 6000;
      const hits = repeat(orb(id), item, times).filter((after) =>
        after.affixes.some((a) => !item.affixes.includes(a) && a.mod!.groups.includes('IncreasedLife')),
      ).length;
      expect(hits / times).toBeCloseTo(life, 1.5);
    }
  });

  it('never lets Chaos or Annulment touch a fractured mod', () => {
    const bow = load('rare-bow-desecrated-advanced');
    for (const id of ['Chaos Orb', 'Orb of Annulment']) {
      for (const after of repeat(orb(id), bow, 100)) expect(after.affixes.some((a) => a.fractured)).toBe(true);
    }
  });

  it('follows the omens', () => {
    const bow = load('rare-bow-desecrated-advanced');
    for (const after of repeat(orb('Orb of Annulment'), bow, 30, 'annulDesecrated')) {
      expect(after.affixes.some((a) => a.desecrated)).toBe(false);
    }
    const lowest = Math.min(...bow.affixes.filter((a) => !a.fractured).map((a) => a.mod!.level));
    for (const after of repeat(orb('Chaos Orb'), bow, 30, 'chaosLowest')) {
      const gone = bow.affixes.find((a) => !after.affixes.includes(a))!;
      expect(gone.mod!.level).toBe(lowest);
    }
    const ring = load('rare-ring-advanced');
    for (const after of repeat(orb('Exalted Orb'), ring, 30, 'exaltSuffix', 'exaltTwo')) {
      expect([countSide(after, 'P'), countSide(after, 'S')]).toEqual([1, 3]);
    }
    expect(toggleOmen(new Set<OmenId>(['exaltPrefix', 'exaltTwo']), 'exaltSuffix')).toEqual(new Set(['exaltTwo', 'exaltSuffix']));
  });

  it('fractures only with four mods that can be, never a desecrated one', () => {
    expect(orb('Fracturing Orb').check(context(load('rare-ring-advanced')))).toMatch(/four/);
    const amulet = load('abyss-amulet-advanced');
    expect(orb('Fracturing Orb').check(context(amulet))).toMatch(/four/);
    const helmet = load('rare-helmet-hybrids-advanced');
    for (const after of repeat(orb('Fracturing Orb'), helmet, 50)) {
      expect(after.affixes.filter((a) => a.fractured)).toHaveLength(1);
      expect(after.affixes.find((a) => a.fractured)!.desecrated).toBeUndefined();
    }
  });

  it('locks corrupted and sanctified items', () => {
    const ring = load('rare-ring-advanced');
    for (const after of repeat(orb('Vaal Orb'), ring, 60)) {
      expect(after.corrupted).toBe(true);
      expect(countSide(after, 'P') + countSide(after, 'S')).toBe(2);
      expect(orb('Exalted Orb').check(context(after))).toMatch(/Corrupted/);
    }
    const [holy] = repeat(orb('Divine Orb'), ring, 1, 'divineSanctify');
    expect(orb('Divine Orb').check(context(holy!))).toMatch(/Sanctified/);
  });

  it('holds two of each on a jewel, one of each on a flask', () => {
    const jewel = load('rare-jewel-advanced');
    expect(affixLimits(jewel)).toEqual({ P: 2, S: 2 });
    expect(orb('Exalted Orb').check(context(jewel))).toMatch(/No open/);
    expect(orb('Regal Orb').check(context(load('magic-flask')))).toMatch(/Flasks/);
  });

  it('honours a base that allows more or fewer', () => {
    const item: CraftItem = { ...load('rare-ring-advanced'), implicits: [{ line: '-1 Prefix Modifier allowed', values: [] }, { line: '+1 Suffix Modifier allowed', values: [] }] };
    expect(affixLimits(item)).toEqual({ P: 2, S: 4 });
  });
});

describe('essences', () => {
  it('takes a new essence without a Lesser or Greater kind for a corrupted one', () => {
    const all = new Map([['Essence of Flames', 1], ['Lesser Essence of Flames', 1], ['Bloodbound Essence', 1], ['Essence of the Sanguar', 1]]);
    expect([...all.keys()].map((name) => essenceTier(name, all))).toEqual(['Normal', 'Lesser', 'Special', 'Special']);
  });

  const find = (item: CraftItem, id: string) => essenceActions(pools.pool(item.pool)).find((e) => e.id === id)!;

  it('makes a magic item rare with its own mod, once', () => {
    const magic = craft(blankItem(load('rare-ring-advanced')), 'Orb of Transmutation');
    const essence = find(magic, 'Greater Essence of Ruin');
    expect(essence.check(context(magic))).toBeNull();
    const rare = useAction(essence, context(magic), seeded()).item;
    expect(rare.rarity).toBe('Rare');
    expect(rare.affixes.find((a) => a.crafted)!.mod).toBe(essence.mod);
    expect(find(rare, 'Perfect Essence of the Mind').check(context(rare))).toMatch(/crafted/);
  });

  it('swaps a mod for a Perfect one, on the right side when that side is full', () => {
    const helmet = load('rare-helmet-hybrids-advanced');
    const swaps = essenceActions(pools.pool(helmet.pool)).filter((e) => e.essence === 'Perfect' && e.check(context(helmet)) === null);
    expect(swaps.length).toBeGreaterThan(0);
    for (const essence of swaps) {
      for (const after of repeat(essence, helmet, 20)) {
        expect([countSide(after, 'P'), countSide(after, 'S')]).toEqual([3, 3]);
        expect(after.affixes.some((a) => a.mod === essence.mod)).toBe(true);
      }
    }
  });
});

describe('abyss and forgemarks', () => {
  it('hides a desecrated mod and offers three to pick from', () => {
    const ring = load('rare-ring-advanced');
    const [gnawed, , ancient] = boneActions('Ring');
    expect(gnawed!.check(context(ring))).toMatch(/64/);
    const ctx = context(ring, 'boneSuffix', 'boneKurgal');
    expect(ancient!.check(ctx)).toBeNull();
    const session = new CraftSession(pools, ring, seeded(5));
    expect(session.use(ancient!, ctx.omens)).toBeNull();
    const choices = wellChoices(session.context(new Set()), seeded(9));
    expect(choices).toHaveLength(3);
    expect(choices.every((c) => c.side === 'S' && c.desecrated)).toBe(true);
    expect(choices.some((c) => c.mod!.lord === 'Kurgal')).toBe(true);
    session.reveal(choices[0]!);
    expect(session.item.affixes).toContain(choices[0]);
    expect(ancient!.check(session.context(new Set()))).toMatch(/desecrated/);
  });

  it('turns marks into fractured mods on the same side', () => {
    const helmet = load('rare-helmet-hybrids-advanced');
    const forge = forgeActions(pools.pool(helmet.pool), helmet.itemClass);
    expect(forge.map((a) => a.id)).toEqual(['Scarlet Hide', 'Incurable Hide', 'Undying Hide', 'Bloodvial of Eldra', 'Reforging Bench']);
    const session = new CraftSession(pools, helmet, seeded(2));
    const reforge = forge[4]!;
    expect(reforge.check(session.context(new Set()))).toMatch(/Mark/);
    session.use(forge[2]!, new Set(), helmet.affixes[0]);
    session.use(forge[3]!, new Set(), helmet.affixes[4]);
    expect(session.use(reforge, new Set())).toBeNull();
    const fractured = session.item.affixes.filter((a) => a.fractured);
    expect(fractured.map((a) => [a.side, !!a.bloodforged])).toEqual([['P', false], ['S', true]]);
    expect(session.spent()).toEqual([{ name: 'Undying Hide', count: 1 }, { name: 'Bloodvial of Eldra', count: 1 }]);
  });
});

describe('a crafting session', () => {
  it('counts what it used, omens too, and undoes it', () => {
    const session = new CraftSession(pools, load('rare-ring-advanced'), seeded());
    const before = texts(session.item);
    const omens = new Set<OmenId>(['exaltPrefix', 'chaosLowest']);
    session.use(orb('Exalted Orb'), omens);
    session.use(orb('Chaos Orb'), new Set());
    expect(session.spent()).toEqual([
      { name: 'Exalted Orb', count: 1 },
      { name: 'Omen of Sinistral Exaltation', count: 1 },
      { name: 'Chaos Orb', count: 1 },
    ]);
    expect(session.use(orb('Orb of Transmutation'), new Set())).toMatch(/Normal/);
    session.undo();
    session.undo();
    expect(texts(session.item)).toEqual(before);
    expect(session.stepCount).toBe(0);
  });
});

describe('the history', () => {
  const kinds = (session: CraftSession) => session.last!.changes.list.map((c) => c.kind);

  it('tells what each step took off and put on', () => {
    const session = new CraftSession(pools, load('rare-ring-advanced'), seeded(4));
    const none = new Set<OmenId>();
    session.use(orb('Exalted Orb'), none);
    expect(kinds(session)).toEqual(['add']);
    session.use(orb('Chaos Orb'), none);
    expect(kinds(session)).toEqual(['remove', 'add']);
    session.use(orb('Divine Orb'), none);
    expect(session.last!.changes).toEqual({ list: [], rerolled: true });
    session.use(boneActions('Ring')[1]!, none);
    expect(session.last!.changes.list[0]!.affix.pending?.kind).toBe('desecrated');
    const [choice] = wellChoices(session.context(none), seeded(9));
    session.reveal(choice!);
    expect(session.last!.changes.list).toEqual([{ kind: 'reveal', affix: choice }]);
    session.use(orb('Exalted Orb'), none);
    expect(session.use(orb('Fracturing Orb'), none)).toBeNull();
    expect(kinds(session)).toEqual(['lock']);
    session.use(orb('Orb of Annulment'), new Set<OmenId>(['annulDesecrated']));
    expect(session.last!.changes.list).toEqual([{ kind: 'remove', affix: choice }]);
  });

  it('tells a new rarity', () => {
    const session = new CraftSession(pools, blankItem(load('rare-ring-advanced')), seeded(4));
    session.use(orb('Orb of Transmutation'), new Set());
    expect(session.last!.changes).toMatchObject({ rarity: 'Magic', list: [{ kind: 'add' }] });
  });

  it('goes back to a step and forth again until something new is done', () => {
    const session = new CraftSession(pools, load('rare-ring-advanced'), seeded(4));
    for (let i = 0; i < 3; i++) session.use(orb('Exalted Orb'), new Set());
    const third = session.item;
    session.goTo(1);
    expect(session.item.affixes).toHaveLength(3);
    expect(session.steps).toHaveLength(3);
    expect(session.spent()).toEqual([{ name: 'Exalted Orb', count: 1 }]);
    session.goTo(3);
    expect(session.item).toBe(third);
    session.goTo(1);
    session.use(orb('Chaos Orb'), new Set());
    expect(session.steps.map((s) => s.label)).toEqual(['Exalted Orb', 'Chaos Orb']);
    session.goTo(-5);
    expect(session.item).toBe(session.start);
  });
});

describe('setting an item up by hand', () => {
  const blank = { ...blankItem(load('rare-ring-advanced')), itemLevel: 82 };
  const pool = pools.pool(blank.pool);
  const family = (text: string) => pool.families.find((f) => f.tiers[0]!.mod.lines[0]!.includes(text))!;
  const life = family('to maximum Life');
  const mana = family('to maximum Mana');
  const evasion = family('to Evasion Rating');
  const accuracy = family('to Accuracy Rating');
  const build = (...mods: { mod: (typeof life.tiers)[0]['mod'] }[]) => mods.reduce((it, { mod }) => setMod(it, mod).item, blank);

  it('raises the rarity only as far as its modifiers need', () => {
    expect(build(life.tiers[0]!).rarity).toBe('Magic');
    expect(build(life.tiers[0]!, mana.tiers[0]!).rarity).toBe('Rare');
  });

  it('starts halfway, and keeps how well it rolled at another tier', () => {
    const { item, affix } = setMod(blank, life.tiers[2]!.mod);
    const [range] = modRanges(affix.mod!);
    expect(affix.values[0]).toBe(Math.round((range!.min + range!.max) / 2));
    const best = changeAffix(item, affix, { values: [range!.max], fractured: true });
    const up = setMod(best.item, nextTiers(pool, best.affix).better!);
    expect(up.item.affixes).toHaveLength(1);
    expect(up.affix.mod).toBe(life.tiers[1]!.mod);
    expect(up.affix.values).toEqual([modRanges(life.tiers[1]!.mod)[0]!.max]);
    expect(up.affix.fractured).toBe(true);
  });

  it('keeps to what an item can have', () => {
    const full = build(life.tiers[0]!, mana.tiers[0]!, evasion.tiers[0]!);
    expect(cantSet(full, accuracy.tiers[0]!.mod)).toContain('No room for another prefix');
    // In the place of one it has, or as another tier of one, it fits.
    expect(cantSet(full, accuracy.tiers[0]!.mod, {}, full.affixes[1])).toBeNull();
    const swapped = setMod(full, accuracy.tiers[0]!.mod, {}, full.affixes[1]).item;
    expect(swapped.affixes.map((a) => a.mod)).toEqual([life, accuracy, evasion].map((f) => f.tiers[0]!.mod));
    expect(cantSet(full, life.tiers[3]!.mod)).toBeNull();
    expect(cantSet({ ...full, itemLevel: 1 }, life.tiers[0]!.mod)).toContain('Needs item level');
    const [first, second] = specialMods(pool, 'S').find((g) => g.kind === 'desecrated')!.mods;
    const marked = setMod(full, first!.mod, first!.flags).item;
    expect(cantSet(marked, second!.mod, second!.flags)).toBe('It already has a desecrated modifier.');
    expect(cantSet(marked, second!.mod, second!.flags, marked.affixes[3])).toBeNull();
  });

  it('leaves no modifier out of the lists: what an essence alone gives is with the specials', () => {
    const listed = (['P', 'S'] as const).flatMap((side) => specialMods(pool, side).flatMap((g) => g.mods.map((m) => m.mod)));
    const ordinary = pool.mods.map((m) => m.mod);
    for (const mod of [...pool.desecrated, ...pool.bloodforged, ...pool.essences.values()]) {
      expect(listed.includes(mod) !== ordinary.includes(mod), mod.id).toBe(true);
    }
  });

  it('is a free step in the history, one for each modifier however often its values move', () => {
    const session = new CraftSession(pools, blank, seeded());
    session.edit(setMod(session.item, life.tiers[0]!.mod).item);
    const slide = (value: number) => session.edit(changeAffix(session.item, session.item.affixes[0]!, { values: [value] }).item);
    slide(121);
    slide(122);
    expect(session.steps).toHaveLength(1);
    expect(session.last).toMatchObject({ label: BY_HAND, spent: [], changes: { rarity: 'Magic', rerolled: false } });
    expect(session.last!.changes.list).toMatchObject([{ kind: 'add', affix: { values: [122] } }]);
    session.edit(setMod(session.item, mana.tiers[0]!.mod).item);
    slide(130);
    slide(131);
    expect(session.steps.map((s) => s.changes.rerolled)).toEqual([false, false, true]);
    session.edit({ ...session.item, itemLevel: 80 }, 'Item level 80');
    session.edit({ ...session.item, itemLevel: 75 }, 'Item level 75');
    expect(session.steps).toHaveLength(4);
    session.edit(removeAffix(session.item, session.item.affixes[1]!));
    expect(session.last!.changes.list.map((c) => c.kind)).toEqual(['remove']);
    session.undo();
    session.undo();
    expect(session.item).toMatchObject({ itemLevel: 82, affixes: [{ values: [131] }, {}] });
    expect(session.spent()).toEqual([]);
  });
});

it('has the game’s art for every currency and omen', () => {
  const names = new Set<string>([...ORBS.map((o) => o.id), ...Object.values(OMEN_ROWS).flatMap((rows) => rows.flatMap(([, ids]) => ids.map((id) => omen(id).id)))]);
  for (const [name, [itemClass, poolName]] of Object.entries(pools.data.bases)) {
    if (!name) continue;
    const pool = pools.pool(poolName);
    for (const a of [...essenceActions(pool), ...boneActions(itemClass), ...forgeActions(pool, itemClass)]) if (!a.free) names.add(a.id);
  }
  expect(names.size).toBeGreaterThan(150);
  expect([...names].filter((n) => !currencyArt(n))).toEqual([]);
});

describe('the list of what can roll', () => {
  const ring = load('rare-ring-advanced');
  const exalt = nextOrb(ring, 0)!;
  const chances = odds(pools.pool('Rings'), exalt.scenarios!(context(ring)));

  it('gives every stat its weight and chance, and leaves out what the item has', () => {
    expect(exalt.id).toBe('Exalted Orb');
    const rows = [...familyRows(pools.pool('Rings'), ring, 'P', chances), ...familyRows(pools.pool('Rings'), ring, 'S', chances)];
    expect(rows.reduce((sum, r) => sum + r.chance, 0)).toBeCloseTo(1, 9);
    const life = rows.find((r) => /to maximum Life$/.test(r.text))!;
    expect(life).toMatchObject({ taken: true, chance: 0 });
    expect(life.tiers.map((t) => t.tier)).toEqual(life.tiers.map((_, i) => i + 1));
  });

  it('keeps its order whatever the chances are', () => {
    const keys = (c: typeof chances) => familyRows(pools.pool('Rings'), ring, 'S', c).map((r) => r.key);
    expect(keys(new Map())).toEqual(keys(chances));
  });

  it('names the orb that comes next', () => {
    expect(nextOrb(blankItem(ring), 1)!.id).toBe('Greater Orb of Transmutation');
    expect(nextOrb(load('rare-jewel-advanced'), 0)!.id).toBe('Chaos Orb');
  });

  it('writes chances with three digits at most', () => {
    expect([0, 0.00001, 0.0035, 0.0421, 0.124, 1].map(percent)).toEqual(['0%', '<0.01%', '0.35%', '4.2%', '12%', '100%']);
  });
});
