import { describe, expect, it } from 'vitest';
import { readPassives } from '../src/core/pob/build';
import {
  centreAscendancy,
  fromEnginePassives,
  layoutTree,
  passiveChanges,
  passiveCounts,
  pathTo,
  pickedOption,
  samePassives,
  toEnginePassives,
  TreeDataError,
  type PobPassives,
  type TreeLayout,
  type TreeNode,
} from '../src/core/pob/tree';
import { parseXml } from '../src/core/pob/xml';

/** A small tree in tree.json's shape: two groups, a class start, an ascendancy, an attribute passive. */
const TREE = {
  constants: {
    orbitRadii: [0, 100, 200],
    orbitAnglesByOrbit: [[0], [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2], [0, Math.PI / 4, Math.PI / 2]],
  },
  // Groups count from 1: node group 1 is the first.
  groups: [
    { x: 0, y: 0 },
    { x: 1000, y: 0 },
    { x: 5000, y: 5000 },
  ],
  classes: [{ name: 'Ranger', ascendancies: [{ id: 'Deadeye', name: 'Deadeye' }] }],
  nodes: {
    '1': { group: 1, orbit: 0, orbitIndex: 0, name: 'RANGER', classesStart: ['Ranger', 'Huntress'], connections: [{ id: 2, orbit: 0 }] },
    '2': { group: 1, orbit: 1, orbitIndex: 0, name: 'Evasion', stats: ['10% increased Evasion Rating'], icon: 'Art/evasion.dds', connections: [{ id: 3, orbit: 0 }] },
    '3': { group: 1, orbit: 1, orbitIndex: 1, name: 'Blur', isNotable: true, stats: ['Blur line'], icon: 'Art/blur.dds', connections: [{ id: 4, orbit: 0 }] },
    '4': { group: 2, orbit: 0, orbitIndex: 0, name: 'Attribute', isAttribute: true, stats: ['+5 to any Attribute'], options: [{ id: 91, name: 'Strength', icon: 'Art/str.dds', stats: ['+5 to Strength'] }, { id: 92, name: 'Dexterity', stats: ['+5 to Dexterity'] }], connections: [{ id: 5, orbit: 2 }] },
    '5': { group: 2, orbit: 2, orbitIndex: 1, name: 'Point Blank', isKeystone: true, flavourText: 'Close\\nup', connections: [] },
    '6': { group: 3, orbit: 0, orbitIndex: 0, name: 'Deadeye', isAscendancyStart: true, ascendancyName: 'Deadeye', connections: [{ id: 7, orbit: 0 }, { id: 2, orbit: 0 }] },
    '7': { group: 3, orbit: 1, orbitIndex: 2, name: 'Avidity', isNotable: true, ascendancyName: 'Deadeye', isMultipleChoiceVariant: true, options: [{ effectId: 501, name: 'Swift', stats: ['Fast'] }], connections: [] },
    '8': { group: 1, orbit: 1, orbitIndex: 3, name: 'Decoration', isOnlyImage: true, connections: [{ id: 2, orbit: 0 }] },
  },
};

describe('passive tree layout', () => {
  const layout = layoutTree(TREE, '1_0');
  const node = (id: number) => layout.nodes.find((n) => n.id === id)!;

  it("places each passive on its group's ring, as PoB does (x = sin, y = -cos)", () => {
    expect(node(2)).toMatchObject({ x: 0, y: -100, kind: 'normal', name: 'Evasion', icon: 'Art/evasion.dds' });
    expect(node(3)).toMatchObject({ x: 100, y: 0, kind: 'notable' });
    expect(node(4)).toMatchObject({ x: 1000, y: 0, kind: 'attribute' });
    expect(node(5)).toMatchObject({ kind: 'keystone', flavour: 'Close\nup' });
    expect(node(5).x).toBeCloseTo(1000 + 200 * Math.sin(Math.PI / 4), 0);
    expect(node(1)).toMatchObject({ kind: 'classStart', classes: ['Ranger', 'Huntress'] });
    expect(node(6)).toMatchObject({ kind: 'ascendancyStart', ascendancy: 'Deadeye' });
    // Decorations aren't passives.
    expect(layout.nodes.some((n) => n.id === 8)).toBe(false);
  });

  it('draws lines straight, along a ring, or as the arc the connection names; none to class starts or out of an ascendancy', () => {
    const edge = (a: number, b: number) => layout.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    // Same group, same ring: along the ring, a quarter turn clockwise (canvas angles: y down).
    expect(edge(2, 3)?.arc).toMatchObject({ cx: 0, cy: 0, r: 100 });
    expect(edge(2, 3)!.arc!.sweep).toBeCloseTo(Math.PI / 2, 3);
    expect(edge(3, 4)?.arc).toBeUndefined();
    // orbit 2 on the connection: an arc of ring 2's radius through both ends.
    const arc = edge(4, 5)!.arc!;
    expect(arc.r).toBe(200);
    expect(Math.hypot(node(4).x - arc.cx, node(4).y - arc.cy)).toBeCloseTo(200, 0);
    expect(Math.hypot(node(5).x - arc.cx, node(5).y - arc.cy)).toBeCloseTo(200, 0);
    expect(edge(1, 2)).toBeUndefined();
    expect(edge(6, 2)).toBeUndefined();
    expect(edge(6, 7)).toBeDefined();
  });

  it('finds each ascendancy island and the main tree bounds', () => {
    // The middle of its passives: the start at 5000, Avidity 100 below.
    expect(layout.ascendancies).toEqual([{ name: 'Deadeye', className: 'Ranger', x: 5000, y: 5050 }]);
    expect(layout.bounds.minY).toBe(-141.4); // Point Blank, an eighth of a turn round ring 2
    expect(layout.bounds.maxX).toBeGreaterThan(1100);
  });

  it("refuses what isn't tree data", () => {
    expect(() => layoutTree({ nodes: {} }, '1_0')).toThrow(TreeDataError);
    expect(() => layoutTree('x', '1_0')).toThrow(TreeDataError);
  });
});

describe("a build's passives", () => {
  const spec = parseXml(`<Spec treeVersion="1_0" nodes="2,3,4,6,7,99">
    <WeaponSet1 nodes="3"/>
    <WeaponSet2 nodes=""/>
    <Overrides>
      <VariantOverride effectId="501" nodeId="7"/>
      <AttributeOverride dexNodes="4" intNodes="" strNodes=""/>
    </Overrides>
  </Spec>`);
  const passives = readPassives(spec)!;
  const layout = layoutTree(TREE, '1_0');
  const node = (id: number) => layout.nodes.find((n) => n.id === id)!;

  it('reads the passives taken, the weapon set ones and the picks', () => {
    expect(passives).toEqual({ treeVersion: '1_0', nodes: [2, 3, 4, 6, 7, 99], weaponSet1: [3], weaponSet2: [], attributes: { 4: 'dex' }, variants: { 7: 501 } });
    expect(readPassives(parseXml('<Spec nodes="1"/>'))).toBeUndefined();
  });

  it('knows the option picked on an attribute or choice passive', () => {
    expect(pickedOption(node(4), passives)?.name).toBe('Dexterity');
    expect(pickedOption(node(7), passives)?.stats).toEqual(['Fast']);
    expect(pickedOption(node(2), passives)).toBeUndefined();
  });

  it('counts passive points apart from ascendancy and weapon set ones', () => {
    expect(passiveCounts(layout, passives)).toEqual({ points: 2, ascendancy: 1, weaponSet1: 1, weaponSet2: 0 });
  });
});

describe('the ascendancy in the middle', () => {
  const start = (id: number, x: number, y: number): TreeNode => ({ id, x, y, kind: 'classStart', name: 'START', stats: [], classes: ['Ranger'] });
  const asc = (id: number, x: number, y: number): TreeNode => ({ id, x, y, kind: 'normal', name: 'Asc', stats: [], ascendancy: 'Deadeye' });
  const layout: TreeLayout = {
    version: '1_0',
    // Class starts 1500 from the middle; the island 2000 across, far out.
    nodes: [start(1, 1500, 0), start(2, -1500, 0), start(3, 0, 1500), start(4, 0, -1500), asc(5, 9000, 8000), asc(6, 11000, 8000), { ...asc(7, 10000, 9000), ascendancy: 'Pathfinder' }],
    edges: [{ a: 5, b: 6, arc: { cx: 10000, cy: 7000, r: 1414, start: 2.36, sweep: -1.57 } }],
    ascendancies: [
      { name: 'Deadeye', className: 'Ranger', x: 10000, y: 8000 },
      { name: 'Pathfinder', className: 'Ranger', x: 10000, y: 9000 },
    ],
    bounds: { minX: -1500, minY: -1500, maxX: 1500, maxY: 1500 },
  };

  it('moves its passives inside the class starts, shrunk to fit, arcs and all', () => {
    const out = centreAscendancy(layout, 'Deadeye');
    const node = (id: number) => out.nodes.find((n) => n.id === id)!;
    // Room: 1500 less the starts' circles (180); reach: 1000 and 60 more. 1320 / 1060 > 1: no shrinking.
    expect(node(5)).toMatchObject({ x: -1000, y: 0 });
    expect(node(6)).toMatchObject({ x: 1000, y: 0 });
    expect(out.edges[0]!.arc).toMatchObject({ cx: 0, cy: -1000, r: 1414, start: 2.36, sweep: -1.57 });
    expect(out.ascendancies[0]).toMatchObject({ name: 'Deadeye', x: 0, y: 0 });
    // Other ascendancies stay put, and so does the tree.
    expect(node(7)).toMatchObject({ x: 10000, y: 9000 });
    expect(node(1)).toMatchObject({ x: 1500, y: 0 });
  });

  it('shrinks a wide ascendancy to the room there is', () => {
    const wide = { ...layout, nodes: layout.nodes.map((n) => (n.id === 6 ? { ...n, x: 13000 } : n.id === 5 ? { ...n, x: 7000 } : n)) };
    const out = centreAscendancy(wide, 'Deadeye');
    const k = 1320 / 3060;
    expect(out.nodes.find((n) => n.id === 6)!.x).toBeCloseTo(3000 * k, 0);
    expect(out.edges[0]!.arc!.r).toBeCloseTo(1414 * k, 0);
  });

  it('leaves the tree alone without an ascendancy', () => {
    expect(centreAscendancy(layout, undefined)).toBe(layout);
    expect(centreAscendancy(layout, 'Titan')).toBe(layout);
  });
});

describe('editing passives', () => {
  const base: PobPassives = { treeVersion: '1_0', nodes: [2, 3, 4, 6], weaponSet1: [3], weaponSet2: [], attributes: { 4: 'dex' }, variants: {} };

  it("reads Pathfinder-style attribute options that aren't an attribute", () => {
    const spec = parseXml(`<Spec treeVersion="1_0" nodes="4,5"><Overrides><AttributeOverride strNodes="4" dexNodes="" intNodes=""><other id="5" dn="Damage"/></AttributeOverride></Overrides></Spec>`);
    expect(readPassives(spec)!.attributes).toEqual({ 4: 'str', 5: 'Damage' });
  });

  it("goes to and from the engine's shape", () => {
    const engine = toEnginePassives(base);
    expect(engine).toEqual({ nodes: [2, 3, 4, 6], weaponSets: { 3: 1 }, attributes: { 4: 'dex' }, variants: {} });
    // dkjson writes empty maps as [] and the keys come back as text.
    const back = fromEnginePassives({ nodes: [6, 4, 3, 2, 'x', -1], weaponSets: { '3': 1 }, attributes: { '4': 'dex' }, variants: [] }, '1_0');
    expect(back).toEqual(base);
    expect(fromEnginePassives(null, '1_0').nodes).toEqual([]);
  });

  it('compares passives, order aside', () => {
    expect(samePassives(base, { ...base, nodes: [6, 4, 3, 2] })).toBe(true);
    expect(samePassives(base, { ...base, attributes: { 4: 'str' } })).toBe(false);
    expect(samePassives(base, { ...base, weaponSet1: [], weaponSet2: [3] })).toBe(false);
    // A pick on a passive that isn't taken doesn't count.
    expect(samePassives(base, { ...base, attributes: { 4: 'dex', 9: 'int' } })).toBe(true);
  });

  it('says what an edit changed', () => {
    const edited: PobPassives = { ...base, nodes: [2, 3, 4, 5], weaponSet1: [], weaponSet2: [3], attributes: { 4: 'str' } };
    expect(passiveChanges(base, edited)).toEqual({ added: [5], removed: [6], changed: [3, 4] });
  });

  it("follows PoB's path to a passive not taken", () => {
    const next = { 9: 8, 8: 7, 7: 2, 5: 0 };
    expect(pathTo(9, next, new Set([2]))).toEqual([9, 8, 7]);
    expect(pathTo(5, next, new Set([2]))).toEqual([5]);
    expect(pathTo(2, next, new Set([2]))).toEqual([]);
    expect(pathTo(11, next, new Set([2]))).toEqual([]);
    // A loop or a break in the chain gives no path.
    expect(pathTo(1, { 1: 3, 3: 1 }, new Set())).toEqual([]);
    expect(pathTo(1, { 1: 3 }, new Set())).toEqual([]);
  });
});
