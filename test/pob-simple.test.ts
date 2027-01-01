import { describe, expect, it } from 'vitest';
import { buildHealth } from '../src/core/pob/health';
import { statKind, strengthOf, strengthSteps } from '../src/core/pob/stat-kinds';
import { verdict } from '../src/core/pob/verdict';
import { buildVitals, shortNumber } from '../src/core/pob/vitals';

const slot = (name: string, sockets?: { rune?: string }[]) => ({ slot: name, label: name, item: { ...(sockets ? { sockets } : {}) } });
const all = ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Amulet', 'Ring 1', 'Ring 2'].map((s) => slot(s));

describe('the numbers of the simple view', () => {
  it('reads them from the totals, with what is short', () => {
    const v = buildVitals({ Life: 1900.4, EnergyShield: 0, Mana: 800, TotalEHP: 12000, TotalDPS: 10, CombinedDPS: 25, FireResist: 75, ChaosResist: -20, Str: 40, ReqStr: 96, Dex: 200, ReqDex: 180, Spirit: 100, SpiritUnreserved: -11 })!;
    expect(v).toEqual({ life: 1900, mana: 800, ehp: 12000, dps: 25, res: { fire: 75, chaos: -20 }, short: [{ attribute: 'str', have: 40, need: 96 }], spirit: { total: 100, free: -11 } });
  });

  it('has none before the build is worked out', () => {
    expect(buildVitals({})).toBeUndefined();
  });

  it('shortens big numbers', () => {
    expect([950, 9999, 34947, 892107, 999600, 1390000, 12345678].map(shortNumber)).toEqual(['950', '9,999', '34.9k', '892k', '1M', '1.39M', '12.3M']);
  });
});

describe('fix first', () => {
  it('has nothing to say about a sound build', () => {
    expect(buildHealth({ slots: all, vitals: { res: { fire: 75, cold: 76, lightning: 75, chaos: 0 }, short: [], spirit: { total: 100, free: 0 } } })).toEqual([]);
  });

  it('lists what stops things working before what kills, and easy gains last', () => {
    const notes = buildHealth({
      slots: [...all.filter((s) => s.slot !== 'Belt'), slot('Weapon 1', [{ rune: 'Iron Rune' }, {}])],
      vitals: { res: { fire: 60, cold: 20, lightning: 75, chaos: -30 }, short: [{ attribute: 'int', have: 91, need: 147 }], spirit: { total: 100, free: -5 } },
      own: { res: {}, short: [], spirit: { total: 100, free: 0 } },
    });
    expect(notes.map((n) => n.id)).toEqual(['short-int', 'spirit', 'res-cold', 'res-fire', 'empty-Belt', 'res-chaos', 'socket-Weapon 1']);
    expect(notes[0]).toMatchObject({ title: '56 more Intelligence needed', tone: 'bad' });
    expect(notes[2]!.fix).toContain('55% more');
    expect(notes.at(-1)).toMatchObject({ tone: 'could', slot: 'Weapon 1' });
  });

  it('says what a change broke plainly, and only asks to check what the build came with', () => {
    const vitals = { res: {}, short: [{ attribute: 'int' as const, have: 119, need: 147 }], spirit: { total: 100, free: -146 } };
    expect(buildHealth({ slots: all, vitals, own: vitals }).map((n) => [n.title, n.tone])).toEqual([['Check your Intelligence', 'could'], ['Check your Spirit', 'could']]);
    // The game doesn't let a character be short of either.
    expect(buildHealth({ slots: all, vitals, own: vitals, played: true })).toEqual([]);
    const worse = { res: {}, short: [{ attribute: 'int' as const, have: 91, need: 147 }], spirit: { total: 100, free: -176 } };
    for (const played of [true, false]) expect(buildHealth({ slots: all, vitals: worse, own: vitals, played }).map((n) => [n.id, n.tone])).toEqual([['short-int', 'bad'], ['spirit', 'bad']]);
  });

  it('leaves a build saved without gear, and sockets it cannot read, alone', () => {
    expect(buildHealth({ slots: [] })).toEqual([]);
    expect(buildHealth({ slots: [...all, slot('Weapon 1', [{ rune: '' }])] })).toEqual([]);
  });
});

describe('better or worse', () => {
  const row = (stat: string, before: number, after: number) => ({ stat, before, after });

  it('says better when damage or toughness goes up and nothing breaks', () => {
    expect(verdict({ damage: { before: 1000, after: 1200 }, rows: [row('TotalEHP', 5000, 5010)] })).toMatchObject({ kind: 'better', title: 'Better for you', damage: 20, notes: [] });
    expect(verdict({ rows: [row('Life', 1000, 1100), row('EnergyShield', 0, 0)] })).toMatchObject({ kind: 'better', toughness: 10 });
  });

  it('says worse, or about the same', () => {
    expect(verdict({ damage: { before: 1000, after: 900 }, rows: [row('TotalEHP', 5000, 4000)] }).kind).toBe('worse');
    expect(verdict({ damage: { before: 1000, after: 1004 }, rows: [row('TotalEHP', 5000, 5000)] }).kind).toBe('same');
    expect(verdict({ rows: [] })).toEqual({ kind: 'same', title: 'About the same', notes: [] });
  });

  it('calls it a trade-off when one is paid for with the other, unless the price is small', () => {
    expect(verdict({ damage: { before: 1000, after: 1200 }, rows: [row('TotalEHP', 5000, 4500)] }).kind).toBe('mixed');
    expect(verdict({ damage: { before: 1000, after: 1200 }, rows: [row('TotalEHP', 5000, 4900)] }).kind).toBe('better');
    expect(verdict({ damage: { before: 1000, after: 980 }, rows: [row('TotalEHP', 5000, 6000)] }).kind).toBe('better');
  });

  it('never calls a swap that breaks a resistance or an attribute simply better', () => {
    const res = verdict({ damage: { before: 1000, after: 1300 }, rows: [row('TotalEHP', 5000, 5000), row('FireResist', 75, 40)] });
    expect(res.kind).toBe('mixed');
    expect(res.notes).toEqual([{ tone: 'bad', text: 'Fire resistance drops to 40%' }]);
    expect(verdict({ damage: { before: 1000, after: 1300 }, rows: [], warnings: ['Intelligence: 56 short'] }).kind).toBe('mixed');
    expect(verdict({ rows: [row('ColdResist', 75, 70)] }).kind).toBe('worse');
  });

  it('notes what gets better too, after what gets worse', () => {
    const v = verdict({ rows: [row('FireResist', 40, 75), row('ColdResist', 80, 60)] });
    expect(v.notes.map((n) => n.tone)).toEqual(['bad', 'good']);
  });
});

describe('stats in the simple item editor', () => {
  it('sorts them by what they do', () => {
    const kinds = {
      '+150 to maximum Life': 'life',
      '+39% to Lightning Resistance': 'res',
      'Adds 14 to 32 Fire damage to Attacks': 'damage',
      '25% increased Critical Damage Bonus': 'crit',
      '16% increased Attack Speed': 'speed',
      '35% increased Movement Speed': 'speed',
      '73% increased Energy Shield': 'defence',
      '+28 to Intelligence': 'attributes',
      '+50 to Spirit': 'mana',
      '+2 to Level of all Projectile Skills': 'skills',
      '17% increased Rarity of Items found': 'loot',
      '+1 Charm Slot': 'other',
    };
    expect(Object.fromEntries(Object.keys(kinds).map((l) => [l, statKind([l])]))).toEqual(kinds);
  });

  it('turns tiers into a few steps, the best one last', () => {
    const at = (n: number) => strengthSteps(n).map((s) => `${s.label} ${s.tier}`);
    expect(at(1)).toEqual(['Low 0', 'Okay 0', 'Best 0']);
    expect(at(2)).toEqual(['Low 1', 'Good 0', 'Best 0']);
    expect(at(3)).toEqual(['Low 2', 'Good 1', 'Best 0']);
    expect(at(10)).toEqual(['Low 9', 'Okay 6', 'Good 3', 'Best 0']);
  });

  it('finds the step a stat is nearest to', () => {
    const steps = strengthSteps(10);
    expect([[9, 0], [6, 1], [4, 0.2], [0, 0.9]].map(([tier, part]) => strengthOf(steps, tier!, part!).label)).toEqual(['Low', 'Okay', 'Good', 'Best']);
    expect(strengthOf(strengthSteps(1), 0, 0.9).label).toBe('Best');
  });
});
