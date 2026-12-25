import { describe, expect, it } from 'vitest';
import { bundledModDatabase } from '../src/core/mods/load';
import { lineRanges, ModDatabase, modTemplate } from '../src/core/mods/mod-db';
import { checkTiers } from '../src/core/mods/tier-check';
import type { ModData, ModEntry } from '../src/core/mods/types';
import { fixture } from './helpers';

const JEWELLERY = [['ring', 1], ['amulet', 1], ['default', 0]] as [string, number][];

function mod(id: string, type: 'Prefix' | 'Suffix', affix: string, level: number, group: string, lines: string[], extra: Partial<ModEntry> = {}): ModEntry {
  return { id, type, affix, level, group, lines, weights: JEWELLERY, tags: [], ...extra };
}

/** A tiny mod table with exact, hand-checked numbers. */
const DATA: ModData = {
  source: 'test',
  generated: '2026-12-09',
  bases: {
    'Sapphire Ring': { type: 'Ring', tags: ['ring'] },
    'Gold Amulet': { type: 'Amulet', tags: ['amulet'] },
  },
  mods: [
    mod('Life1', 'Prefix', 'Hale', 1, 'IncreasedLife', ['+(10-19) to maximum Life']),
    mod('Life2', 'Prefix', 'Healthy', 20, 'IncreasedLife', ['+(20-39) to maximum Life']),
    mod('Life3', 'Prefix', 'Robust', 40, 'IncreasedLife', ['+(40-59) to maximum Life']),
    // Amulet-only top tier.
    mod('Life4', 'Prefix', 'Virile', 80, 'IncreasedLife', ['+(60-80) to maximum Life'], { weights: [['amulet', 1], ['default', 0]] }),
    mod('Fire1', 'Suffix', 'of the Whelpling', 1, 'FireResistance', ['+(6-10)% to Fire Resistance']),
    mod('Fire2', 'Suffix', 'of the Salamander', 30, 'FireResistance', ['+(11-20)% to Fire Resistance']),
    mod('Fire3', 'Suffix', 'of the Volcano', 75, 'FireResistance', ['+(21-30)% to Fire Resistance']),
    mod('Hybrid1', 'Prefix', "Beetle's", 10, 'LifeAndMana', ['+(5-10) to maximum Life', '+(5-10) to maximum Mana']),
    mod('Hybrid2', 'Prefix', "Crab's", 30, 'LifeAndMana', ['+(11-20) to maximum Life', '+(11-20) to maximum Mana']),
    mod('Ulaman1', 'Suffix', 'of Ulaman', 65, 'LightningAndChaosDamageResistance', ['+(13-17)% to Lightning and Chaos Resistances'], {
      weights: [['ring', 1], ['amulet', 1], ['default', 0], ['ulaman_mod', 1]],
      desecrated: true,
      lord: 'Ulaman',
    }),
    mod('Amanamu1', 'Prefix', "Amanamu's", 65, 'FlatSpirit', ['+(20-30) to Spirit'], {
      weights: [['amulet', 1], ['default', 0]],
      desecrated: true,
      lord: 'Amanamu',
    }),
  ],
};
const db = new ModDatabase(DATA);

function ring(level: number, ...mods: string[]): string {
  return [
    'Item Class: Rings',
    'Rarity: Rare',
    'Grim Band',
    'Sapphire Ring',
    '--------',
    `Item Level: ${level}`,
    '--------',
    '+25% to Cold Resistance (implicit)',
    '--------',
    ...mods,
  ].join('\n');
}

describe('mod templates', () => {
  it('turns numbers and ranges into #', () => {
    expect(modTemplate('+(70-84) to maximum Life')).toBe('# to maximum life');
    expect(modTemplate('+82 to maximum Life')).toBe('# to maximum life');
    expect(modTemplate('Adds (1-3) to (10-14) Lightning Damage')).toBe(modTemplate('Adds 2 to 12 Lightning Damage'));
  });

  it('reads ranges and fixed numbers', () => {
    expect(lineRanges('Adds (1-3) to (10-14) Fire Damage')).toEqual([[1, 3], [10, 14]]);
    expect(lineRanges('Gain 1 Rage on Hit')).toEqual([[1, 1]]);
    expect(lineRanges('(-10--5)% to Chaos Resistance')).toEqual([[-10, -5]]);
  });
});

describe('checkTiers (plain Ctrl+C)', () => {
  it('finds tier, tier count for the base, roll quality and the item level cap', () => {
    const r = checkTiers(ring(50, '+45 to maximum Life', '+15% to Fire Resistance'), db);
    expect(r.advanced).toBe(false);
    expect(r.baseKnown).toBe(true);
    const [life, fire] = r.rows;
    // The amulet-only Virile tier doesn't count on a ring: 3 tiers, Robust is T1.
    expect(life).toMatchObject({ tier: 1, tierCount: 3, status: 'matched', affix: 'Robust', type: 'Prefix', modLevel: 40, rollPercent: 26 });
    expect(life!.values).toEqual([{ value: 45, min: 40, max: 59 }]);
    expect(fire).toMatchObject({ tier: 2, tierCount: 3, bestTierAtItemLevel: 2, type: 'Suffix' });
    expect(fire!.ladder.map((s) => [s.tier, s.level, s.aboveItemLevel])).toEqual([
      [1, 75, true],
      [2, 30, false],
      [3, 1, false],
    ]);
    expect(fire!.ladder[2]!.belowAncientFloor).toBe(true);
  });

  it('counts the amulet-only tier on an amulet', () => {
    const text = ring(82, '+45 to maximum Life').replace('Rings', 'Amulets').replace('Sapphire Ring', 'Gold Amulet');
    expect(checkTiers(text, db).rows[0]).toMatchObject({ tier: 2, tierCount: 4 });
  });

  it('joins a hybrid mod that plain text splits over two lines', () => {
    const r = checkTiers(ring(50, '+15 to maximum Life', '+12 to maximum Mana', '+8% to Fire Resistance'), db);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ lines: ['+15 to maximum Life', '+12 to maximum Mana'], affix: "Crab's", tier: 1, tierCount: 2 });
  });

  it('flags a value no tier explains (two mods stacked on one line)', () => {
    const r = checkTiers(ring(82, '+75 to maximum Life'), db);
    expect(r.rows[0]!.status).toBe('out-of-range');
    expect(r.rows[0]!.rollPercent).toBeUndefined();
  });

  it('marks lines it cannot place as unknown', () => {
    const r = checkTiers(ring(82, '+3 to Level of all Minion Skills'), db);
    expect(r.rows[0]).toMatchObject({ status: 'unknown', ladder: [] });
  });

  it('reads the desecrated suffix and the abyss lord', () => {
    const r = checkTiers(ring(80, '+15% to Lightning and Chaos Resistances (desecrated)'), db);
    expect(r.rows[0]).toMatchObject({ lord: 'Ulaman', desecratedOnly: true, source: 'desecrated', tier: 1, tierCount: 1, rollPercent: 50 });
    expect(r.abyss.hasDesecrated).toBe(true);
    expect(r.abyss.canDesecrate).toBe(false);
  });

  it('finds the base inside a magic item name', () => {
    const text = [
      'Item Class: Rings',
      'Rarity: Magic',
      'Healthy Sapphire Ring of the Salamander',
      '--------',
      'Item Level: 40',
      '--------',
      '+30 to maximum Life',
    ].join('\n');
    const r = checkTiers(text, db);
    expect(r.baseType).toBe('Sapphire Ring');
    expect(r.rows[0]).toMatchObject({ tier: 2, tierCount: 3 });
  });
});

describe('checkTiers (advanced Ctrl+Alt+C)', () => {
  const advanced = [
    'Item Class: Amulets',
    'Rarity: Rare',
    'Doom Clasp',
    'Gold Amulet',
    '--------',
    'Item Level: 82',
    '--------',
    '{ Implicit Modifier — Drop }',
    '12(12-20)% increased Rarity of Items found (implicit)',
    '--------',
    '{ Prefix Modifier "Robust" (Tier: 2) — Life }',
    '+50(40-59) to maximum Life',
    '{ Prefix Modifier "Healthy" (Tier: 3) — Life }',
    '+25(20-39) to maximum Life',
    '{ Desecrated Suffix Modifier "of Ulaman" — Elemental, Lightning, Chaos, Resistance }',
    '+17(13-17)% to Lightning and Chaos Resistances (desecrated)',
  ].join('\n');

  it('uses the headers for affix names and the game tier', () => {
    const r = checkTiers(advanced, db);
    expect(r.advanced).toBe(true);
    expect(r.rows.map((x) => [x.affix, x.gameTier, x.tier, x.type])).toEqual([
      ['Robust', 2, 2, 'Prefix'],
      ['Healthy', 3, 3, 'Prefix'],
      ['of Ulaman', undefined, 1, 'Suffix'],
    ]);
    // Same stat from two mods stays apart (no merged out-of-range line).
    expect(r.rows.every((x) => x.status === 'matched')).toBe(true);
    expect(r.rows[2]).toMatchObject({ source: 'desecrated', lord: 'Ulaman', rollPercent: 100 });
    expect(r.abyss).toMatchObject({ prefixes: 2, suffixes: 1, hasDesecrated: true, bone: 'Collarbone' });
  });

  /** The same amulet with one mod line of its own, as the advanced copy gives it. */
  const amulet = (header: string, line: string) => [...advanced.split('\n').slice(0, 10), header, line].join('\n');

  it('goes by the affix the game names when a patch has moved its range', () => {
    // 45 is Robust's in the table, but the game says it's a Healthy roll of 42 to 48.
    const [life] = checkTiers(amulet('{ Prefix Modifier "Healthy" (Tier: 3) — Life }', '+45(42-48) to maximum Life'), db).rows;
    expect(life).toMatchObject({ affix: 'Healthy', tier: 3, gameTier: 3, status: 'matched', rollPercent: 50 });
    expect(life!.values).toEqual([{ value: 45, min: 42, max: 48 }]);
  });

  it('keeps an older roll at its own tier, and says it is out of range', () => {
    const [life] = checkTiers(amulet('{ Prefix Modifier "Healthy" (Tier: 3) — Life }', '+15(20-39) to maximum Life'), db).rows;
    expect(life).toMatchObject({ affix: 'Healthy', tier: 3, status: 'out-of-range' });
    expect(life!.rollPercent).toBeUndefined();
  });

  it('does not take a new base for the one its name ends in', () => {
    const r = checkTiers(advanced.replace('Gold Amulet', 'Enriched Gold Amulet'), db);
    expect(r).toMatchObject({ baseType: 'Enriched Gold Amulet', baseKnown: false });
    // It still rolls as an amulet.
    expect(r.rows.map((x) => [x.tier, x.tierCount])).toEqual([[2, 4], [3, 4], [1, 1]]);
  });

  // Copied from the game. A table from before a patch fails here: until
  // Dec 23 2026 the bundled one still had the tiers from before 1.0, where
  // +103 life on an amulet was tier 2.
  it.each(['rare-amulet-quality-advanced', 'rare-bow-desecrated-advanced', 'rare-crossbow-advanced', 'rare-helmet-hybrids-advanced'])(
    'gives the same tiers as the game: %s',
    (name) => {
      const rows = checkTiers(fixture(`items/${name}.txt`), bundledModDatabase()).rows.filter((x) => x.status !== 'unknown');
      expect(rows.length).toBeGreaterThan(3);
      expect(rows.map((x) => [x.affix, x.tier])).toEqual(rows.map((x) => [x.affix, x.gameTier]));
    },
  );

  it('matches the shipped advanced fixture against the bundled mod table', () => {
    const r = checkTiers(fixture('items/rare-ring-advanced.txt'), bundledModDatabase());
    expect(r.rows.map((x) => [x.affix, x.status])).toEqual([
      ['Virile', expect.any(String)],
      ['of the Furnace', expect.any(String)],
    ]);
  });
});

describe('abyss crafting report', () => {
  it('says which bone fits, the open sides and which lord mods can roll', () => {
    const r = checkTiers(ring(70, '+45 to maximum Life'), db);
    expect(r.abyss).toMatchObject({ bone: 'Collarbone', canDesecrate: true, prefixes: 1, suffixes: 0, maxAffixes: 3 });
    expect(r.abyss.notes.join(' ')).toMatch(/Gnawed bones only work up to item level 64/);
    // The Spirit prefix is amulet-only, so a ring only offers Ulaman's suffix.
    expect(r.abyss.lordMods.map((m) => [m.lord, m.type])).toEqual([['Ulaman', 'Suffix']]);
  });

  it('hides lord mods above the item level', () => {
    expect(checkTiers(ring(60, '+45 to maximum Life'), db).abyss.lordMods).toEqual([]);
  });

  it('greys out lord mods whose group the item already has', () => {
    const text = ring(80, '+15% to Lightning and Chaos Resistances');
    expect(checkTiers(text, db).abyss.lordMods[0]!.blocked).toBe(true);
  });

  it('explains full sides, corruption and non-rares', () => {
    const full = checkTiers(ring(80, '+45 to maximum Life', '+15 to maximum Life', '+25 to maximum Life', '+25% to Fire Resistance', '+8% to Fire Resistance', '+15% to Fire Resistance'), db);
    expect(full.abyss.notes.join(' ')).toMatch(/Affixes are full/);

    const corrupted = checkTiers(`${ring(80, '+45 to maximum Life')}\n--------\nCorrupted`, db);
    expect(corrupted.abyss.canDesecrate).toBe(false);
    expect(corrupted.abyss.notes.join(' ')).toMatch(/Corrupted/);

    const magic = checkTiers(ring(80, '+45 to maximum Life').replace('Rarity: Rare\nGrim Band\n', 'Rarity: Magic\n'), db);
    expect(magic.abyss.notes.join(' ')).toMatch(/needs a Rare/);
  });

  it('counts unrevealed desecrated mods', () => {
    const r = checkTiers(ring(80, '+45 to maximum Life', 'Unrevealed Desecrated Suffix'), db);
    expect(r.abyss.unrevealed).toBe(1);
    expect(r.abyss.canDesecrate).toBe(false);
  });
});

describe('bundled mod table', () => {
  const real = bundledModDatabase();

  it('has abyss lord mods for all three lords', () => {
    const lords = new Set(real.data.mods.filter((m) => m.desecrated).map((m) => m.lord));
    expect([...lords].sort()).toEqual(['Amanamu', 'Kurgal', 'Ulaman']);
  });

  it('has the jewellery ranges and bases of 1.0.1', () => {
    const lines = (id: string) => real.data.mods.find((m) => m.id === id)?.lines;
    expect(lines('SpellDamage6')).toEqual(['(42-48)% increased Spell Damage']);
    expect(lines('ChaosDamagePercent1')).toEqual(['(12-14)% increased Chaos Damage']);
    expect(real.data.bases['Enriched Crimson Amulet']?.tags).toEqual(['amulet']);
    expect(real.data.bases['Runemastered Reckoner Jacket']?.sub).toBe('Evasion/Energy Shield');
  });

  it('tiers a real rare ring copied with plain Ctrl+C', () => {
    const r = checkTiers(fixture('items/rare-ring.txt'), real);
    const life = r.rows.find((x) => x.lines[0] === '+82 to maximum Life')!;
    expect(life.status).toBe('matched');
    expect(life.tier).toBeGreaterThan(0);
    expect(life.tierCount).toBeGreaterThanOrEqual(life.tier!);
    expect(r.abyss.bone).toBe('Collarbone');
  });
});

describe('tier hotkeys', () => {
  it('replaces the old Ctrl+Alt+D / Ctrl+Alt+W defaults (D and W move the character)', async () => {
    const { mergeConfig } = await import('../src/core/config');
    const c = mergeConfig({ hotkeys: { tierCheck: 'CommandOrControl+Alt+D', revealCheck: 'CommandOrControl+Alt+W' } });
    expect(c.hotkeys.tierCheck).toBe('F6');
    expect(c.hotkeys.revealCheck).toBe('F7');
    expect(mergeConfig({ hotkeys: { tierCheck: 'F9' } }).hotkeys.tierCheck).toBe('F9');
  });
});
