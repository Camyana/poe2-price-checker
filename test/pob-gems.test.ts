import { describe, expect, it } from 'vitest';
import { gemChanges, gemNote, matchGroups, matchPart, matchSkills, pickRows, readGemEdit, tipSpans, type EngineGem, type EngineGroup, type PobGemData } from '../src/core/pob/gems';

const gem = (index: number, name: string, more: Partial<EngineGem> = {}): EngineGem => ({ index, id: `id:${name}`, name, support: false, level: 20, quality: 0, enabled: true, corruptLevel: 0, ...more });
const sup = (index: number, name: string, more: Partial<EngineGem> = {}) => gem(index, name, { support: true, level: 1, ...more });
const group = (index: number, gems: EngineGem[], more: Partial<EngineGroup> = {}): EngineGroup => ({ index, name: gems[0]!.name, enabled: true, main: index === 1, gems, ...more });

const GAS = group(1, [gem(1, 'Gas Arrow'), sup(2, 'Fire Attunement'), sup(3, 'Longshot II')]);
const HERALD = group(2, [gem(1, 'Herald of Ice')]);
const SHOT = group(3, [gem(1, 'Bow Shot', { granted: true })], { source: { kind: 'other', name: 'Default Attack' } });
const BUILD = [GAS, HERALD, SHOT];

describe('which skill is which after a change', () => {
  it('follows skills past one that was taken out', () => {
    const after = [group(1, HERALD.gems), group(2, SHOT.gems, { source: SHOT.source! })];
    expect([...matchGroups(BUILD, after)]).toEqual([[1, 2], [2, 3]]);
  });

  it('knows a swapped skill by its supports or its place', () => {
    const after = [group(1, [gem(1, 'Lightning Arrow'), ...GAS.gems.slice(1)]), HERALD, SHOT];
    expect(matchGroups(BUILD, after).get(1)).toBe(1);
    const other = [GAS, group(2, [gem(1, 'Herald of Thunder')]), SHOT];
    expect(matchGroups(BUILD, other).get(2)).toBe(2);
  });

  it('a skill added has nothing before it', () => {
    const after = [...BUILD, group(4, [gem(1, 'Tornado Shot')])];
    expect(matchGroups(BUILD, after).has(4)).toBe(false);
  });

  it("matches a group's skills by name, and a swapped skill's parts by place", () => {
    const part = (id: string, selected = false) => ({ id, selected });
    const gas = { id: '1:1', name: 'Gas Arrow', parts: [part('1:1:1', true), part('1:1:2'), part('1:1:3')] };
    const arrow = { id: '1:1', name: 'Lightning Arrow', parts: [part('1:1:1'), part('1:1:2')] };
    const herald = { id: '2:1', name: 'Herald of Ice' };
    const swapped = [group(1, [gem(1, 'Lightning Arrow'), ...GAS.gems.slice(1)]), HERALD, SHOT];
    const was = matchSkills({ groups: BUILD, skills: [gas, herald] }, { groups: swapped, skills: [arrow, herald] });
    expect(was.get('1:1')?.name).toBe('Gas Arrow');
    expect(was.get('2:1')?.name).toBe('Herald of Ice');
    expect(matchPart(gas, gas, '1:1:3')).toBe('1:1:3');
    expect(matchPart(gas, arrow, '1:1:2')).toBe('1:1:2');
    expect(matchPart(herald, arrow, '1:1:2')).toBe('2:1');
  });
});

describe('what changed, in words', () => {
  it('names swaps, tuning, gems off, new and gone skills', () => {
    const after = [
      group(1, [gem(1, 'Gas Arrow', { level: 18, quality: 20, corruptLevel: 1 }), sup(2, 'Zerphi’s Infamy'), sup(3, 'Longshot II', { enabled: false }), sup(4, 'Chain II')]),
      group(2, SHOT.gems, { source: SHOT.source! }),
      group(3, [gem(1, 'Tornado Shot'), sup(2, 'Chain I')]),
    ];
    expect(gemChanges(BUILD, after)).toEqual([
      { kind: 'tune', skill: 'Gas Arrow', group: 1, to: 'Gas Arrow', detail: 'level 20 → 18, quality 0 → 20, corrupted +1 level' },
      { kind: 'off', skill: 'Gas Arrow', group: 1, to: 'Longshot II' },
      { kind: 'swap', skill: 'Gas Arrow', group: 1, from: 'Fire Attunement', to: 'Zerphi’s Infamy' },
      { kind: 'add', skill: 'Gas Arrow', group: 1, to: 'Chain II' },
      { kind: 'newSkill', skill: 'Tornado Shot', group: 3, to: 'Tornado Shot', detail: 'with Chain I' },
      { kind: 'goneSkill', skill: 'Herald of Ice', from: 'Herald of Ice' },
    ]);
    expect(gemChanges(BUILD, BUILD)).toEqual([]);
  });

  it("says nothing of an item's own skill: that's the item's change", () => {
    expect(gemChanges(BUILD, [GAS, HERALD])).toEqual([]);
    expect(gemChanges([GAS], [GAS, group(2, [gem(1, 'Leylines', { granted: true })], { source: { kind: 'item', name: 'Ring' } })])).toEqual([]);
  });
});

describe('the gem list', () => {
  const data = (name: string, more: Partial<PobGemData> = {}): PobGemData => ({ id: `id:${name}`, name, support: true, ...more });
  const gems = [
    data('Chain I', { family: 'Chain', tags: 'Projectile' }),
    data('Chain II', { family: 'Chain', tags: 'Projectile' }),
    data('Hit and Run', { description: 'Deals more damage after moving' }),
    data('Rigwald’s Ferocity', { lineage: true }),
    data('Longshot II'),
  ];
  const names = (rows: { gem: PobGemData }[]) => rows.map((r) => r.gem.name);

  it('puts the most DPS first, what does nothing here last', () => {
    const rows = pickRows({
      gems,
      query: '',
      dps: new Map([['id:Chain I', 90], ['id:Chain II', 150], ['id:Hit and Run', 110.01], ['id:Rigwald’s Ferocity', 200], ['id:Longshot II', 100]]),
      now: 100,
      others: [sup(2, 'Longshot II'), sup(3, 'Chain III', { family: 'Chain' })],
      lineage: new Map([['Rigwald’s Ferocity', 1]]),
      lineageMax: 1,
    });
    expect(names(rows)).toEqual(['Hit and Run', 'Rigwald’s Ferocity', 'Chain II', 'Longshot II', 'Chain I']);
    expect(rows[0]).toMatchObject({ change: expect.closeTo(10.01), share: expect.closeTo(0.1001) });
    expect(rows.map((r) => r.note)).toEqual([undefined, 'In another skill already: a build can use it once', "Doesn't work beside Chain III", 'In this skill already', "Doesn't work beside Chain III"]);
  });

  it('finds by name first, then tags and text, and keeps to what fits', () => {
    expect(names(pickRows({ gems, query: 'chain' }))).toEqual(['Chain I', 'Chain II']);
    expect(names(pickRows({ gems, query: 'moving more' }))).toEqual(['Hit and Run']);
    expect(names(pickRows({ gems, query: 'lineage' }))).toEqual(['Rigwald’s Ferocity']);
    expect(names(pickRows({ gems, query: '', fits: new Set(['id:Longshot II']) }))).toEqual(['Longshot II']);
  });

  it('a skill gem has no such notes', () => {
    expect(gemNote({ id: 'x', name: 'Arc', support: false }, { others: [gem(1, 'Arc', { id: 'x' })] })).toBeUndefined();
  });
});

describe('changes a page sends', () => {
  it('are checked', () => {
    expect(readGemEdit({ op: 'swap', group: 1, gem: 2, id: 'a', extra: 1 })).toEqual({ op: 'swap', group: 1, gem: 2, id: 'a' });
    expect(readGemEdit({ op: 'swap', group: 0, gem: 2, id: 'a' })).toBeUndefined();
    expect(readGemEdit({ op: 'set', group: 1, gem: 1, level: 12, quality: '5', enabled: false })).toEqual({ op: 'set', group: 1, gem: 1, level: 12, enabled: false });
    expect(readGemEdit({ op: 'enableSkill', group: 1 })).toBeUndefined();
    expect(readGemEdit({ op: 'os.execute' })).toBeUndefined();
    expect(readGemEdit(null)).toBeUndefined();
  });
});

describe("Path of Building's coloured text", () => {
  it('splits into spans', () => {
    expect(tipSpans('^x7F7F7FTier: ^71')).toEqual([{ text: 'Tier: ', colour: '#7f7f7f' }, { text: '1' }]);
    expect(tipSpans('plain')).toEqual([{ text: 'plain' }]);
  });
});
