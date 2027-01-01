import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blankItem,
  boneActions,
  bundledCraftPools,
  CraftSession,
  essenceActions,
  familyRows,
  forgeActions,
  goodPicks,
  gradeMods,
  gradeOf,
  importItem,
  leastOf,
  ORB_ROWS,
  ORBS,
  outlook,
  pips,
  runeActions,
  specialMods,
  statLook,
  usualGrade,
  verbOf,
  VERBS,
  type CraftItem,
  type CraftMod,
  type FamilyRow,
} from '../src/core/crafting';

const pools = bundledCraftPools();
const load = (name: string) => importItem(pools, readFileSync(join(__dirname, 'fixtures/items', `${name}.txt`), 'utf8'));
const poolNames = Object.keys(pools.data.pools);
const context = (item: CraftItem) => new CraftSession(pools, item).context(new Set());
const orb = (id: string) => ORBS.find((o) => o.id === id)!;
const NO_CHANCES = new Map<CraftMod, number>();
const rowsOf = (item: CraftItem) => (['P', 'S'] as const).flatMap((side) => familyRows(pools.pool(item.pool), item, side, NO_CHANCES));
const nameOf = (row: FamilyRow) => ({ name: statLook(row.tiers[0]!.mod).name });

describe('how a stat looks', () => {
  it('has a short name and a picture for every modifier, and no two on a side with the same name', () => {
    expect(poolNames.length).toBeGreaterThan(20);
    for (const name of poolNames) {
      const pool = pools.pool(name);
      for (const side of ['P', 'S'] as const) {
        const names = pool.families.filter((f) => f.side === side).map((f) => statLook(f.tiers[0]!.mod).name);
        expect(new Set(names).size, `${name} ${side}`).toBe(names.length);
        const every = [...pool.families.filter((f) => f.side === side).flatMap((f) => f.tiers.map((t) => t.mod)), ...specialMods(pool, side).flatMap((s) => s.mods.map((m) => m.mod))];
        for (const mod of every) {
          const look = statLook(mod);
          expect(look.name, mod.lines[0]).toMatch(/\S/);
          expect(look.name, mod.lines[0]).not.toMatch(/[#(]|\d-\d/);
          expect(look.icon, mod.lines[0]).toMatch(/^https:\/\/cdn\.poe2db\.tw\/.+\.webp$/);
        }
      }
    }
  });

  it('keeps the name of a stat from tier to tier', () => {
    for (const row of rowsOf(load('rare-boots-speed'))) expect(new Set(row.tiers.map((t) => statLook(t.mod).name)).size).toBe(1);
  });
});

describe('what an orb does', () => {
  it('has a word for every orb, once', () => {
    const listed = ORB_ROWS.flatMap(([, , labels]) => labels);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...new Set(ORBS.map((o) => o.label))].sort());
    for (const label of listed) expect(VERBS[label]).toBeDefined();
  });

  it('has one for whatever else a path can use', () => {
    const item = load('rare-boots-speed');
    const pool = pools.pool(item.pool);
    const all = [...ORBS, ...essenceActions(pool), ...boneActions(item.itemClass), ...forgeActions(pool, item.itemClass), ...runeActions(pool, item)].filter((a) => !a.free && !/Bloodvial/.test(a.id));
    for (const { id } of all) expect(verbOf(id, pool), id).not.toBe('Use it');
    expect(verbOf('Essence of the Body', pool)).toBe('Add Life');
    expect(verbOf('Ancient Rib', pool)).toBe('Add a hidden stat');
  });

  it('shows where a new stat can land, and the chance of each', () => {
    const ring = load('rare-ring-advanced');
    const add = outlook(orb('Exalted Orb'), context(ring));
    expect(add).toMatchObject({ effect: 'add', adds: 1, sides: ['P', 'S'] });
    expect([...add.chances.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(add.touches.size).toBe(0);
    // Not on this one.
    expect(outlook(orb('Orb of Transmutation'), context(ring))).toMatchObject({ adds: 0, sides: [] });
    expect(outlook(orb('Orb of Alchemy'), context(blankItem(ring))).adds).toBe(4);
  });

  it('shares the risk between the modifiers it may take', () => {
    const ring = load('rare-ring-advanced');
    for (const id of ['Orb of Annulment', 'Chaos Orb']) expect([...outlook(orb(id), context(ring)).touches.values()]).toEqual([0.5, 0.5]);
    const swap = outlook(orb('Chaos Orb'), context(ring));
    expect([...swap.chances.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    // A fractured one stays.
    const [first, second] = ring.affixes;
    const locked = { ...ring, affixes: [{ ...first!, fractured: true }, second!] };
    expect([...outlook(orb('Orb of Annulment'), context(locked)).touches]).toEqual([[second, 1]]);
    expect([...outlook(orb('Divine Orb'), context(locked)).touches.keys()]).toEqual([second]);
  });
});

describe('how good a modifier is', () => {
  const boots = load('rare-boots-speed');
  const pool = pools.pool(boots.pool);
  const row = (name: string) => rowsOf(boots).find((r) => nameOf(r).name === name)!;

  it('gives the best tier all five bars and the worst one', () => {
    const { tiers } = row('Life');
    const bars = tiers.map((t) => pips(pool, { side: 'P', mod: t.mod, values: [] })!);
    expect(bars[0]).toBe(5);
    expect(bars.at(-1)).toBe(1);
    expect(bars.slice(1).every((b, i) => b <= 4 && b <= bars[i]!)).toBe(true);
  });

  it('asks for the best, a good or any tier the item can have', () => {
    for (const r of rowsOf({ ...boots, itemLevel: 40 })) {
      const grades = gradeMods(r);
      for (const mod of Object.values(grades)) expect(mod.level).toBeLessThanOrEqual(40);
      for (const [grade, mod] of Object.entries(grades)) expect(gradeOf(r, mod)).toBe(grade);
      if (r.weight) expect(usualGrade(r)).toBe(grades.good ?? grades.best);
    }
    // A tier between two grades counts as the lower one.
    const { tiers } = row('Life');
    expect(gradeOf(row('Life'), tiers[1]!.mod)).toBe('good');
  });

  it('says the least a tier gives', () => {
    const at = (name: string, tier: number) => leastOf(row(name).tiers[tier]!.mod);
    expect(at('Movement Speed', 0)).toMatch(/^\d+%\+$/);
    expect(at('Life', 0)).toMatch(/^\d+\+$/);
    expect(leastOf({ lines: ['Adds (12-19) to (22-32) Physical Damage to Attacks'] })).toBe('12 to 22+');
    expect(leastOf({ lines: ['Cannot be Frozen'] })).toBe('');
  });
});

it('has something to suggest for every kind of gear with modifiers of its own', () => {
  const picks = (name: string) => {
    const item = load(name);
    return goodPicks(item.itemClass, rowsOf(item), nameOf).map((r) => nameOf(r).name);
  };
  expect(picks('rare-boots-speed').slice(0, 2)).toEqual(['Movement Speed', 'Life']);
  for (const name of ['rare-ring-advanced', 'rare-bow-desecrated-advanced', 'rare-gloves', 'rare-helmet-es', 'rare-shield', 'rare-body-quality', 'rare-crossbow-advanced']) {
    expect(picks(name).length, name).toBeGreaterThan(2);
    expect(picks(name).length, name).toBeLessThanOrEqual(6);
  }
});
