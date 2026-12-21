/**
 * Path of Building's passive tree, laid out for drawing: PoB ships the game's
 * tree as TreeData/<version>/tree.json (groups with a centre, nodes on rings
 * around them, connections that are straight or follow a ring). This works
 * out each passive's place and the shape of each connection the way PoB's
 * PassiveTree.lua does, and keeps what the page shows: names, stats, icons
 * (by art path) and the choices some passives offer. Pure; main reads the
 * file, the Path of Building page draws the result.
 */

/** What a passive is, for its size and frame. */
export type TreeNodeKind = 'normal' | 'notable' | 'keystone' | 'jewel' | 'attribute' | 'bonus' | 'classStart' | 'ascendancyStart';

/** A choice a passive offers: an attribute passive's Strength/Dexterity/Intelligence, a tattoo's or a warband's pick. */
export interface TreeOption {
  /** The option's id (attributes) or effect id (what the build saves as a VariantOverride). */
  id: number;
  name: string;
  icon?: string;
  stats: string[];
}

export interface TreeNode {
  id: number;
  x: number;
  y: number;
  kind: TreeNodeKind;
  name: string;
  stats: string[];
  /** Art path of its icon ("Art/2DArt/SkillIcons/passives/...dds"). */
  icon?: string;
  /** An ascendancy's passive: drawn only for that ascendancy. */
  ascendancy?: string;
  /** Classes that start here (class start nodes). */
  classes?: string[];
  flavour?: string;
  options?: TreeOption[];
}

/** A connection: a straight line, or an arc around (cx, cy) from `start` turning by `sweep` radians (negative: anticlockwise). */
export interface TreeEdge {
  a: number;
  b: number;
  arc?: { cx: number; cy: number; r: number; start: number; sweep: number };
}

export interface TreeAscendancy {
  name: string;
  className: string;
  /** Centre of its island of passives. */
  x: number;
  y: number;
}

export interface TreeLayout {
  version: string;
  nodes: TreeNode[];
  edges: TreeEdge[];
  ascendancies: TreeAscendancy[];
  /** The main tree's extent (ascendancy islands left out). */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export class TreeDataError extends Error {
  override name = 'TreeDataError';
}

interface RawConnection {
  id: number;
  orbit?: number;
}
interface RawNode {
  group?: number;
  orbit?: number;
  orbitIndex?: number;
  name?: string;
  stats?: string[];
  icon?: string;
  ascendancyName?: string;
  classesStart?: string[];
  flavourText?: string;
  connections?: RawConnection[];
  options?: unknown;
  isNotable?: boolean;
  isKeystone?: boolean;
  isJewelSocket?: boolean;
  isAttribute?: boolean;
  isOnlyImage?: boolean;
  isAscendancyStart?: boolean;
  isQuestReward?: boolean;
  isFreeAllocate?: boolean;
  isHideConnection?: boolean;
}
interface RawGroup {
  x: number;
  y: number;
}
interface RawTree {
  constants?: { orbitRadii?: number[]; orbitAnglesByOrbit?: number[][] };
  groups?: (RawGroup | null)[] | Record<string, RawGroup>;
  nodes?: Record<string, RawNode>;
  classes?: { name: string; ascendancies?: { id?: string; name: string; background?: { x: number; y: number } }[] }[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const lines = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

function kindOf(n: RawNode): TreeNodeKind {
  if (n.classesStart?.length) return 'classStart';
  if (n.isAscendancyStart) return 'ascendancyStart';
  if (n.isJewelSocket) return 'jewel';
  if (n.isKeystone) return 'keystone';
  if (n.isAttribute) return 'attribute';
  if (n.isQuestReward || (n.isFreeAllocate && !n.ascendancyName)) return 'bonus';
  if (n.isNotable) return 'notable';
  return 'normal';
}

function options(raw: unknown): TreeOption[] | undefined {
  // Attribute passives list options in an array; a few ascendancy ones key them by ascendancy name.
  const list = Array.isArray(raw) ? raw : isRecord(raw) ? Object.values(raw) : [];
  const out: TreeOption[] = [];
  for (const o of list) {
    if (!isRecord(o)) continue;
    const id = typeof o.effectId === 'number' ? o.effectId : typeof o.id === 'number' ? o.id : undefined;
    const name = text(o.name);
    if (id === undefined || !name) continue;
    const icon = text(o.icon);
    out.push({ id, name, ...(icon ? { icon } : {}), stats: lines(o.stats) });
  }
  return out.length ? out : undefined;
}

/** The angle from (cx, cy) to (x, y), as a canvas arc counts it (y down). */
const angleTo = (cx: number, cy: number, x: number, y: number) => Math.atan2(y - cy, x - cx);

/** The short way round from one angle to another, in (-pi, pi]. */
function shortSweep(from: number, to: number): number {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Reads tree.json. Throws TreeDataError when it isn't a passive tree.
 * The version ("1_0") is the TreeData folder's name.
 */
export function layoutTree(json: unknown, version: string): TreeLayout {
  if (!isRecord(json)) throw new TreeDataError("That isn't Path of Building's tree data.");
  const tree = json as RawTree;
  const radii = tree.constants?.orbitRadii;
  const angles = tree.constants?.orbitAnglesByOrbit;
  const rawNodes = tree.nodes;
  const rawGroups = tree.groups;
  if (!Array.isArray(radii) || !Array.isArray(angles) || !isRecord(rawNodes) || !rawGroups) {
    throw new TreeDataError("That isn't Path of Building's tree data.");
  }
  // Groups are numbered from 1 (the file comes from Lua): a list holds group N at N - 1.
  const group = (n: number): RawGroup | undefined => (Array.isArray(rawGroups) ? rawGroups[n - 1] ?? undefined : rawGroups[String(n)]);

  const nodes: TreeNode[] = [];
  const byId = new Map<number, { node: TreeNode; raw: RawNode; group: number; orbit: number; angle: number }>();
  for (const [key, value] of Object.entries(rawNodes)) {
    const id = Number(key);
    if (!Number.isFinite(id) || !isRecord(value)) continue;
    const raw: RawNode = value;
    if (raw.isOnlyImage || typeof raw.group !== 'number') continue;
    const g = group(raw.group);
    const orbit = raw.orbit ?? 0;
    const angle = angles[orbit]?.[raw.orbitIndex ?? 0] ?? 0;
    const r = radii[orbit] ?? 0;
    if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
    const kind = kindOf(raw);
    const node: TreeNode = {
      id,
      x: round(g.x + Math.sin(angle) * r),
      y: round(g.y - Math.cos(angle) * r),
      kind,
      name: text(raw.name) ?? '',
      stats: lines(raw.stats),
    };
    const icon = text(raw.icon);
    if (icon) node.icon = icon;
    if (raw.ascendancyName) node.ascendancy = raw.ascendancyName;
    if (raw.classesStart?.length) node.classes = [...raw.classesStart];
    const flavour = text(raw.flavourText);
    if (flavour) node.flavour = flavour.replace(/\\n/g, '\n');
    const opts = options(raw.options);
    if (opts) node.options = opts;
    nodes.push(node);
    byId.set(id, { node, raw, group: raw.group, orbit, angle });
  }

  const edges: TreeEdge[] = [];
  const seen = new Set<string>();
  for (const from of byId.values()) {
    for (const c of from.raw.connections ?? []) {
      const to = byId.get(c.id);
      if (!to || to === from) continue;
      const key = from.node.id < to.node.id ? `${from.node.id}-${to.node.id}` : `${to.node.id}-${from.node.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // As PoB: no lines out of an ascendancy, to the class starts, or to passives that hide theirs.
      if (from.node.ascendancy !== to.node.ascendancy) continue;
      if (from.node.kind === 'classStart' || to.node.kind === 'classStart') continue;
      if (from.raw.isHideConnection || to.raw.isHideConnection) continue;
      edges.push(edge(from, to, c.orbit ?? 0, radii, group));
    }
  }

  const ascendancies: TreeAscendancy[] = [];
  for (const cls of tree.classes ?? []) {
    for (const asc of cls.ascendancies ?? []) {
      const name = asc.id ?? asc.name;
      const own = nodes.filter((n) => n.ascendancy === name);
      if (!own.length) continue;
      const xs = own.map((n) => n.x);
      const ys = own.map((n) => n.y);
      ascendancies.push({ name, className: cls.name, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 });
    }
  }

  const main = nodes.filter((n) => !n.ascendancy);
  const bounds = {
    minX: Math.min(...main.map((n) => n.x)),
    minY: Math.min(...main.map((n) => n.y)),
    maxX: Math.max(...main.map((n) => n.x)),
    maxY: Math.max(...main.map((n) => n.y)),
  };
  return { version, nodes, edges, ascendancies, bounds };
}

function edge(
  from: { node: TreeNode; group: number; orbit: number },
  to: { node: TreeNode; group: number; orbit: number },
  orbit: number,
  radii: number[],
  group: (n: number) => RawGroup | undefined,
): TreeEdge {
  const a = from.node;
  const b = to.node;
  const out: TreeEdge = { a: a.id, b: b.id };
  const ring = (cx: number, cy: number, r: number) => {
    const start = angleTo(cx, cy, a.x, a.y);
    out.arc = { cx: round(cx), cy: round(cy), r, start: round(start, 1e4), sweep: round(shortSweep(start, angleTo(cx, cy, b.x, b.y)), 1e4) };
  };
  if (orbit !== 0 && radii[Math.abs(orbit)] !== undefined) {
    // An arc of that ring's radius through both passives, bending the way the sign says (PoB's BuildConnector).
    const r = radii[Math.abs(orbit)]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0 && dist < r * 2) {
      const perp = Math.sqrt(r * r - (dist * dist) / 4) * (orbit > 0 ? 1 : -1);
      ring(a.x + dx / 2 + perp * (dy / dist), a.y + dy / 2 - perp * (dx / dist), r);
    }
  } else if (orbit === 0 && from.group === to.group && from.orbit === to.orbit && from.orbit > 0) {
    // Two passives on the same ring of a group: along the ring.
    const g = group(from.group)!;
    ring(g.x, g.y, radii[from.orbit]!);
  }
  return out;
}

/**
 * The tree with one ascendancy's passives moved into the empty circle in the
 * middle (inside the class starts), as the game shows your ascendancy, shrunk
 * to fit when they need to be. tree.json keeps each ascendancy on an island of
 * its own near the edge. Other ascendancies stay where they are.
 */
export function centreAscendancy(layout: TreeLayout, name: string | undefined): TreeLayout {
  const island = name ? layout.ascendancies.find((a) => a.name === name) : undefined;
  const starts = layout.nodes.filter((n) => n.kind === 'classStart');
  const own = layout.nodes.filter((n) => n.ascendancy === name);
  if (!island || !starts.length || !own.length) return layout;
  const cx = starts.reduce((sum, n) => sum + n.x, 0) / starts.length;
  const cy = starts.reduce((sum, n) => sum + n.y, 0) / starts.length;
  // Room up to the class starts' circles (drawn 150 across), and the island's own reach (its biggest passive's size added).
  const room = Math.min(...starts.map((n) => Math.hypot(n.x - cx, n.y - cy))) - 180;
  const reach = Math.max(...own.map((n) => Math.hypot(n.x - island.x, n.y - island.y))) + 60;
  const k = room > 0 ? Math.min(1, room / reach) : 1;
  const moved = new Set(own.map((n) => n.id));
  const mx = (x: number) => round(cx + (x - island.x) * k);
  const my = (y: number) => round(cy + (y - island.y) * k);
  return {
    ...layout,
    nodes: layout.nodes.map((n) => (moved.has(n.id) ? { ...n, x: mx(n.x), y: my(n.y) } : n)),
    // Lines inside an ascendancy only: both ends move the same way, so an arc stays an arc.
    edges: layout.edges.map((e) => (moved.has(e.a) && e.arc ? { ...e, arc: { ...e.arc, cx: mx(e.arc.cx), cy: my(e.arc.cy), r: round(e.arc.r * k) } } : e)),
    ascendancies: layout.ascendancies.map((a) => (a.name === name ? { ...a, x: round(cx), y: round(cy) } : a)),
  };
}

/** Rounded to tenths (or what `by` says); never -0. */
const round = (n: number, by = 10) => Math.round(n * by) / by || 0;

/** The passives a build took, as PoB saves them in its active <Spec>. */
export interface PobPassives {
  /** TreeData folder name ("1_0"). */
  treeVersion: string;
  /** Every passive taken, ascendancy ones included. */
  nodes: number[];
  /** Passives that only count with weapon set 1 or 2 in hand. */
  weaponSet1: number[];
  weaponSet2: number[];
  /** Attribute passives and the attribute picked on each: 'str', 'dex', 'int', or the name of another option PoB offers (Pathfinder's "Damage"). */
  attributes: Record<number, string>;
  /** Passives with a choice (tattoos, warbands): the option picked, by its effect id. */
  variants: Record<number, number>;
}

/** The option a build picked on a passive, if it has choices. */
export function pickedOption(node: TreeNode, passives: PobPassives | undefined): TreeOption | undefined {
  if (!node.options || !passives) return undefined;
  if (node.kind === 'attribute') {
    const which = passives.attributes[node.id];
    const name = which ? (ATTRIBUTE_NAMES[which] ?? which) : undefined;
    return name ? node.options.find((o) => o.name === name) : undefined;
  }
  const effect = passives.variants[node.id];
  return effect === undefined ? undefined : node.options.find((o) => o.id === effect);
}

/** Counts for the tree's summary: passive points (ascendancy, weapon set and free ones apart). */
export function passiveCounts(layout: TreeLayout, passives: PobPassives): { points: number; ascendancy: number; weaponSet1: number; weaponSet2: number } {
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  // Weapon set passives come from points of their own.
  const sets = new Set([...passives.weaponSet1, ...passives.weaponSet2]);
  let points = 0;
  let ascendancy = 0;
  for (const id of passives.nodes) {
    const n = byId.get(id);
    if (!n || n.kind === 'classStart' || n.kind === 'ascendancyStart') continue;
    if (n.ascendancy) ascendancy++;
    else if (n.kind !== 'bonus' && !sets.has(id)) points++;
  }
  return { points, ascendancy, weaponSet1: passives.weaponSet1.length, weaponSet2: passives.weaponSet2.length };
}

export const ATTRIBUTE_NAMES: Record<string, string> = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' };

// ---------------------------------------------------------------- editing passives

/**
 * Passives the way the PoB engine's `passives` call takes and gives them
 * (bridge.lua): every node taken, the weapon set of each weapon set one,
 * attribute and variant picks. Keys are node ids as text (JSON).
 */
export interface EnginePassives {
  nodes: number[];
  weaponSets: Record<string, number>;
  attributes: Record<string, string>;
  variants: Record<string, number>;
}

/** PoB's points as its top bar counts them: passive points used of what there is, ascendancy, each weapon set. */
export interface TreePoints {
  used: number;
  max: number;
  ascendancy: number;
  ascendancyMax: number;
  weaponSet1: number;
  weaponSet2: number;
  weaponSetMax: number;
}

/** dkjson writes an empty table as [], so a map may come back as an array. */
const record = <T>(v: unknown, keep: (x: unknown) => x is T): Record<string, T> => {
  const out: Record<string, T> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v)) if (/^\d+$/.test(k) && keep(x)) out[k] = x;
  return out;
};
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === 'string' && x !== '';

export function toEnginePassives(p: PobPassives): EnginePassives {
  const weaponSets: Record<string, number> = {};
  for (const id of p.weaponSet1) weaponSets[id] = 1;
  for (const id of p.weaponSet2) weaponSets[id] = 2;
  const attributes: Record<string, string> = {};
  for (const [id, a] of Object.entries(p.attributes)) attributes[id] = a;
  const variants: Record<string, number> = {};
  for (const [id, v] of Object.entries(p.variants)) variants[id] = v;
  return { nodes: [...p.nodes], weaponSets, attributes, variants };
}

/** The engine's answer as the app keeps passives; anything that isn't a node id is dropped. */
export function fromEnginePassives(raw: unknown, treeVersion: string): PobPassives {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof EnginePassives, unknown>>;
  const nodes = Array.isArray(r.nodes) ? r.nodes.filter((n): n is number => Number.isInteger(n) && n > 0) : [];
  const sets = record(r.weaponSets, isNum);
  const attributes: Record<number, string> = {};
  for (const [id, a] of Object.entries(record(r.attributes, isText))) attributes[Number(id)] = a;
  const variants: Record<number, number> = {};
  for (const [id, v] of Object.entries(record(r.variants, isNum))) variants[Number(id)] = v;
  const inSet = (set: number) => nodes.filter((n) => sets[n] === set);
  return { treeVersion, nodes: [...nodes].sort((a, b) => a - b), weaponSet1: inSet(1), weaponSet2: inSet(2), attributes, variants };
}

/** The same passives, weapon sets and picks (order aside). */
export function samePassives(a: PobPassives, b: PobPassives): boolean {
  const key = (p: PobPassives) =>
    JSON.stringify([
      [...p.nodes].sort((x, y) => x - y),
      [...p.weaponSet1].sort((x, y) => x - y),
      [...p.weaponSet2].sort((x, y) => x - y),
      Object.entries(p.attributes).filter(([id]) => p.nodes.includes(Number(id))).sort(([x], [y]) => Number(x) - Number(y)),
      Object.entries(p.variants).filter(([id]) => p.nodes.includes(Number(id))).sort(([x], [y]) => Number(x) - Number(y)),
    ]);
  return key(a) === key(b);
}

/** What an edit changed: passives taken and dropped, and ones moved to another weapon set or picked differently. */
export function passiveChanges(base: PobPassives, edited: PobPassives): { added: number[]; removed: number[]; changed: number[] } {
  const was = new Set(base.nodes);
  const now = new Set(edited.nodes);
  const setOf = (p: PobPassives, id: number) => (p.weaponSet1.includes(id) ? 1 : p.weaponSet2.includes(id) ? 2 : 0);
  const changed = edited.nodes.filter((id) => was.has(id) && (setOf(base, id) !== setOf(edited, id) || (base.attributes[id] ?? '') !== (edited.attributes[id] ?? '') || base.variants[id] !== edited.variants[id]));
  return { added: edited.nodes.filter((id) => !was.has(id)), removed: base.nodes.filter((id) => !now.has(id)), changed };
}

/**
 * The passives a click on a passive not taken would take: it, then each one
 * on its way to the taken ones, as PoB worked the way out (`next`: a passive
 * to the next one toward the taken passives; 0 where it starts on its own).
 * Empty when it can't be reached.
 */
export function pathTo(id: number, next: Record<string, number> | undefined, taken: Set<number>): number[] {
  if (!next || taken.has(id) || next[id] === undefined) return [];
  const out = [id];
  let at = next[id];
  while (at && !taken.has(at) && out.length < 200) {
    if (out.includes(at)) return [];
    out.push(at);
    const step: number | undefined = next[at];
    if (step === undefined) return [];
    at = step;
  }
  return out;
}
