/**
 * The PoE2 Atlas passive trees (the main Atlas and the league mechanic
 * trees), for drawing a guide's picks. Data: atlas-tree.json, built from the
 * game files by scripts/build-atlas-data.mjs.
 */
import data from './atlas-tree.json';

export type AtlasTreeId = 'Main' | 'Ritual' | 'Breach' | 'Delirium' | 'Abyss' | 'Incursion' | 'Expedition';

export interface AtlasNode {
  name: string;
  kind: 'root' | 'small' | 'notable' | 'keystone';
  x: number;
  y: number;
  /** Game art path without extension, e.g. "Art/2DArt/SkillIcons/passives/AtlasTrees/ExpeditionNotable5". */
  icon?: string;
  stats: string[];
  /** Costs no point (the unique map nodes on the main Atlas). */
  free?: boolean;
}

/** [from, to] or [from, to, arc]: arc is a curve's radius, its sign the SVG sweep (positive = clockwise). */
export type AtlasLink = [number, number] | [number, number, number];

export interface AtlasTree {
  root: number;
  nodes: Record<string, AtlasNode>;
  links: AtlasLink[];
}

export interface AtlasData {
  source: string;
  /** Game version of the export, e.g. "1.0.0.2.4". */
  version: string;
  built: string;
  trees: Record<AtlasTreeId, AtlasTree>;
}

export const ATLAS = data as unknown as AtlasData;

/** Where node art is served from (the game's art, converted by poe2db). */
export const ATLAS_ICON_BASE = 'https://cdn.poe2db.tw/image/';

export function atlasIconUrl(icon: string): string {
  return `${ATLAS_ICON_BASE}${icon}.webp`;
}

/**
 * A guide names nodes as "Name" or "Name: Choice" (a keystone where you pick
 * one of several bonuses). Returns the node id, or undefined.
 */
export function findAtlasNode(tree: AtlasTree, name: string): number | undefined {
  const wanted = [name, name.split(':')[0]!].map((n) => n.trim().toLowerCase());
  for (const want of wanted) {
    for (const [id, node] of Object.entries(tree.nodes)) if (node.name.toLowerCase() === want) return Number(id);
  }
  return undefined;
}

export interface AtlasRoute {
  /** Every node to allocate, root included. */
  allocated: Set<number>;
  /** Points spent: the allocated nodes less the root and free nodes. */
  points: number;
  /** Picks the tree couldn't reach (not on it). */
  missing: string[];
  /** The picks in order, with their node ids. */
  picks: { name: string; id: number }[];
  /** For each pick, the nodes it allocated (itself and the path to it), in order. */
  steps: number[][];
}

/** Points the nodes cost: the root and free nodes cost nothing. */
export function atlasPoints(tree: AtlasTree, ids: Iterable<number>): number {
  let points = 0;
  for (const id of ids) {
    const n = tree.nodes[id];
    if (n && n.kind !== 'root' && !n.free) points++;
  }
  return points;
}

/**
 * Allocates `picks` in order, each joined to what is already allocated by
 * the fewest nodes, the way you'd spend points in game.
 */
export function routeAtlas(tree: AtlasTree, picks: string[]): AtlasRoute {
  const adjacent = new Map<number, number[]>();
  for (const [a, b] of tree.links) {
    (adjacent.get(a) ?? adjacent.set(a, []).get(a)!).push(b);
    (adjacent.get(b) ?? adjacent.set(b, []).get(b)!).push(a);
  }
  const allocated = new Set<number>([tree.root]);
  const missing: string[] = [];
  const found: AtlasRoute['picks'] = [];
  const steps: number[][] = [];
  for (const name of picks) {
    const id = findAtlasNode(tree, name);
    if (id === undefined) {
      missing.push(name);
      continue;
    }
    if (allocated.has(id)) {
      found.push({ name, id });
      steps.push([]);
      continue;
    }
    // Breadth-first from the target until we touch the allocated set.
    const from = new Map<number, number>([[id, id]]);
    const queue = [id];
    let joined: number | undefined;
    while (queue.length && joined === undefined) {
      const at = queue.shift()!;
      for (const next of adjacent.get(at) ?? []) {
        if (from.has(next)) continue;
        from.set(next, at);
        if (allocated.has(next)) {
          joined = next;
          break;
        }
        queue.push(next);
      }
    }
    if (joined === undefined) {
      missing.push(name);
      continue;
    }
    const added: number[] = [];
    for (let at = from.get(joined)!; ; at = from.get(at)!) {
      allocated.add(at);
      added.push(at);
      if (at === id) break;
    }
    found.push({ name, id });
    steps.push(added);
  }
  return { allocated, points: atlasPoints(tree, allocated), missing, picks: found, steps };
}
