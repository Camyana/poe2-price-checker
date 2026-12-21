import { describe, expect, it } from 'vitest';
import type { TreeNode } from '../src/core/pob/tree';
import { groupHits, markWords, searchPassives, searchWords } from '../src/core/pob/tree-search';

const node = (id: number, kind: TreeNode['kind'], name: string, stats: string[], extra: Partial<TreeNode> = {}): TreeNode => ({ id, x: 0, y: 0, kind, name, stats, ...extra });

const NODES: TreeNode[] = [
  node(1, 'normal', 'Fire Damage', ['10% increased Fire Damage']),
  node(2, 'notable', 'Burning Strikes', ['25% increased Fire Damage with Attacks', '15% increased Ignite Magnitude']),
  node(3, 'keystone', 'Avatar of Fire', ['75% of Damage Converted to Fire Damage', 'Deal no Non-Fire Damage']),
  node(4, 'jewel', 'Jewel Socket', []),
  node(5, 'notable', 'Pack Leader', ['Minions deal 20% increased Damage']),
  node(6, 'attribute', 'Attribute', [], { options: [{ id: 1, name: 'Strength', stats: ['+5 to Strength'] }, { id: 2, name: 'Dexterity', stats: ['+5 to Dexterity'] }] }),
  node(7, 'notable', 'Deadeye Notable', ['Projectiles Pierce an additional Target'], { ascendancy: 'Deadeye' }),
  node(8, 'classStart', 'Start', []),
];

describe('searching the passive tree', () => {
  it('reads words, "quoted words" kept together', () => {
    expect(searchWords('  Fire  "Ignite Magnitude" ')).toEqual(['fire', 'ignite magnitude']);
    expect(searchWords('"unclosed quote')).toEqual(['unclosed quote']);
  });

  it('finds by name and by what a passive does: an exact name first, then keystones, notables, small passives', () => {
    expect(searchPassives(NODES, 'fire').map((h) => h.node.id)).toEqual([3, 2, 1]);
    expect(searchPassives(NODES, 'fire damage').map((h) => h.node.id)).toEqual([1, 3, 2]);
    const burning = searchPassives(NODES, 'ignite').find((h) => h.node.id === 2)!;
    expect(burning).toMatchObject({ inName: false, line: '15% increased Ignite Magnitude' });
  });

  it('needs every word, anywhere on the passive', () => {
    expect(searchPassives(NODES, 'fire attacks').map((h) => h.node.id)).toEqual([2]);
    expect(searchPassives(NODES, '"fire attacks"')).toEqual([]);
    expect(searchPassives(NODES, 'minion damage').map((h) => h.node.id)).toEqual([5]);
  });

  it('finds by kind, ascendancy and the options a passive offers; never the class starts', () => {
    expect(searchPassives(NODES, 'keystone').map((h) => h.node.id)).toEqual([3]);
    expect(searchPassives(NODES, 'jewel socket').map((h) => h.node.id)).toEqual([4]);
    expect(searchPassives(NODES, 'deadeye pierce').map((h) => h.node.id)).toEqual([7]);
    expect(searchPassives(NODES, 'dexterity')).toMatchObject([{ node: { id: 6 }, line: 'Dexterity: +5 to Dexterity' }]);
    expect(searchPassives(NODES, 'start')).toEqual([]);
    expect(searchPassives(NODES, 'f')).toEqual([]);
  });

  it('picks out the words found in a line', () => {
    expect(markWords('25% increased Fire Damage', ['fire', 'damage'])).toEqual([
      { text: '25% increased ', hit: false },
      { text: 'Fire', hit: true },
      { text: ' ', hit: false },
      { text: 'Damage', hit: true },
    ]);
  });

  it('lists passives that read the same once, with how many there are', () => {
    const nodes = [...NODES, node(9, 'normal', 'Fire Damage', ['10% increased Fire Damage']), node(10, 'normal', 'Fire Damage', ['12% increased Fire Damage'])];
    const groups = groupHits(searchPassives(nodes, 'fire'));
    expect(groups.map((g) => g.hits.map((h) => h.node.id))).toEqual([[3], [2], [1, 9], [10]]);
  });
});
