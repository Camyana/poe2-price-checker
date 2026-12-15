/**
 * Draws a guide's Atlas tree picks on the real 1.0 tree: every node of that
 * tree, the route to take lit up, the picks numbered in order. Hover a node
 * (or a pick in the list) for its text.
 */
import { ATLAS, atlasIconUrl, routeAtlas, type AtlasNode, type AtlasTree } from '../../core/farming/atlas';
import type { AtlasPlan } from '../../core/farming/types';

const SVG = 'http://www.w3.org/2000/svg';
/** Node radius in tree units, by kind. Neighbouring orbits are ~80 units apart. */
const RADIUS: Record<AtlasNode['kind'], number> = { root: 46, small: 24, notable: 38, keystone: 50 };
const KIND: Record<AtlasNode['kind'], string> = { root: 'Start', small: 'Small passive', notable: 'Notable', keystone: 'Keystone' };

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: (Node | string)[]): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  node.append(...children);
  return node;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c !== null) node.append(c);
  return node;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The part of the tree to show: all of a mechanic tree, or the route and its
 * surroundings on the big main Atlas tree.
 */
function viewBox(tree: AtlasTree, allocated: Set<number>): Box {
  // Room for the biggest node (scaled up on big views) and its number badge.
  const pad = (span: number) => 90 * Math.min(2.2, Math.max(1, span / 2300)) + 20;
  const bounds = (ids: Iterable<string | number>): Box => {
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const id of ids) {
      const n = tree.nodes[id]!;
      box.x0 = Math.min(box.x0, n.x);
      box.y0 = Math.min(box.y0, n.y);
      box.x1 = Math.max(box.x1, n.x);
      box.y1 = Math.max(box.y1, n.y);
    }
    return box;
  };
  const all = bounds(Object.keys(tree.nodes));
  const ratio = (all.x1 - all.x0) / (all.y1 - all.y0);
  let box = all;
  if (ratio < 0.6 || ratio > 1.8) {
    // Tall or wide: frame the route with some of the tree around it.
    const route = bounds(allocated);
    const margin = 420;
    box = {
      x0: Math.max(all.x0, route.x0 - margin),
      y0: Math.max(all.y0, route.y0 - margin),
      x1: Math.min(all.x1, route.x1 + margin),
      y1: Math.min(all.y1, route.y1 + margin),
    };
  }
  const p = pad(Math.max(box.x1 - box.x0, box.y1 - box.y0));
  return { x0: box.x0 - p, y0: box.y0 - p, x1: box.x1 + p, y1: box.y1 + p };
}

function linkPath(tree: AtlasTree, [from, to, arc]: [number, number, number?]): string {
  const a = tree.nodes[from]!;
  const b = tree.nodes[to]!;
  if (!arc) return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  const r = Math.abs(arc);
  return `M${a.x} ${a.y}A${r} ${r} 0 0 ${arc > 0 ? 1 : 0} ${b.x} ${b.y}`;
}

export function atlasPlanView(plan: AtlasPlan): HTMLElement {
  const tree = ATLAS.trees[plan.subtree];
  const route = routeAtlas(tree, plan.nodes.map((n) => n.name));
  const order = new Map(route.picks.map((p, i) => [p.id, i + 1]));
  const why = new Map(route.picks.map((p, i) => [p.id, plan.nodes.find((n) => n.name === p.name)?.why ?? '']));
  const choice = new Map(route.picks.map((p) => [p.id, p.name.includes(':') ? p.name.split(':').slice(1).join(':').trim() : '']));

  const box = viewBox(tree, route.allocated);
  const span = Math.max(box.x1 - box.x0, box.y1 - box.y0);
  // Big views (the main Atlas) get bigger nodes and lines, or they vanish.
  const k = Math.min(2.2, Math.max(1, span / 2300));
  const tall = (box.y1 - box.y0) / (box.x1 - box.x0) > 1.4;
  const svg = s('svg', {
    class: `atlas-svg${tall ? ' tall' : ''}`,
    style: `--k: ${k.toFixed(2)}`,
    viewBox: `${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`,
    role: 'img',
    'aria-label': `${plan.tree} with ${route.picks.length} picks`,
  });
  svg.append(s('defs', {}, s('clipPath', { id: 'atlas-round', clipPathUnits: 'objectBoundingBox' }, s('circle', { cx: 0.5, cy: 0.5, r: 0.5 }))));

  const links = s('g', { class: 'atlas-links' });
  const lit = s('g', { class: 'atlas-links lit' });
  for (const link of tree.links) {
    const on = route.allocated.has(link[0]) && route.allocated.has(link[1]);
    (on ? lit : links).append(s('path', { d: linkPath(tree, link as [number, number, number?]) }));
  }
  svg.append(links, lit);

  const nodes = s('g', { class: 'atlas-nodes' });
  const byId = new Map<number, SVGGElement>();
  const tip = el('div', 'atlas-tip');
  const wrap = el('div', 'atlas-canvas', tip);

  const showTip = (id: number) => {
    const n = tree.nodes[id]!;
    const pick = order.get(id);
    tip.replaceChildren(
      el('div', 'atlas-tip-head', el('strong', '', n.name || plan.tree), el('span', 'atlas-tip-kind', pick ? `Pick ${pick} · ${KIND[n.kind]}` : KIND[n.kind])),
      ...(choice.get(id) ? [el('div', 'atlas-tip-choice', `Choose: ${choice.get(id)}`)] : []),
      ...n.stats.map((line) => el('div', 'atlas-tip-stat', line)),
      ...(why.get(id) ? [el('div', 'atlas-tip-why', why.get(id)!)] : []),
      ...(route.allocated.has(id) || n.kind === 'root' ? [] : [el('div', 'atlas-tip-off', 'Not in this plan')]),
    );
    tip.classList.add('show');
    // Right of the node, else left of it, else below or above it: never on it.
    const rect = wrap.getBoundingClientRect();
    const g = byId.get(id)!.getBoundingClientRect();
    const w = tip.offsetWidth;
    const hgt = tip.offsetHeight;
    const clampX = (x: number) => Math.min(Math.max(x, 6), Math.max(6, rect.width - w - 6));
    const clampY = (y: number) => Math.min(Math.max(y, 6), Math.max(6, rect.height - hgt - 6));
    const right = g.right - rect.left + 8;
    const left = g.left - rect.left - w - 8;
    let x: number;
    let y: number;
    if (right + w <= rect.width - 6) [x, y] = [right, clampY(g.top - rect.top)];
    else if (left >= 6) [x, y] = [left, clampY(g.top - rect.top)];
    else {
      x = clampX(g.left - rect.left + g.width / 2 - w / 2);
      const below = g.bottom - rect.top + 8;
      y = below + hgt <= rect.height - 6 ? below : clampY(g.top - rect.top - hgt - 8);
    }
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
    byId.forEach((node, nid) => node.classList.toggle('hot', nid === id));
  };
  const hideTip = () => {
    tip.classList.remove('show');
    byId.forEach((node) => node.classList.remove('hot'));
  };

  for (const [key, n] of Object.entries(tree.nodes)) {
    const id = Number(key);
    const r = RADIUS[n.kind];
    const on = route.allocated.has(id);
    const pick = order.get(id);
    const g = s('g', { class: `atlas-node ${n.kind}${on ? ' on' : ''}${pick ? ' pick' : ''}`, transform: `translate(${n.x} ${n.y}) scale(${k.toFixed(2)})` });
    g.append(s('circle', { class: 'atlas-ring-bg', r: r + 6 }));
    if (n.icon) g.append(s('image', { href: atlasIconUrl(n.icon), x: -r, y: -r, width: r * 2, height: r * 2, 'clip-path': 'url(#atlas-round)' }));
    else g.append(s('circle', { class: 'atlas-core', r }));
    g.append(s('circle', { class: 'atlas-ring', r: r + 3 }));
    if (pick) {
      const bx = r * 0.8;
      const by = -r * 0.8;
      g.append(s('circle', { class: 'atlas-badge', cx: bx, cy: by, r: 26 }), s('text', { class: 'atlas-badge-text', x: bx, y: by }, String(pick)));
    }
    g.addEventListener('mouseenter', () => showTip(id));
    g.addEventListener('mouseleave', hideTip);
    byId.set(id, g);
    // Small nodes underneath, the route on top.
    if (on) nodes.append(g);
    else nodes.prepend(g);
  }
  svg.append(nodes);
  wrap.prepend(svg);

  const list = el('ol', 'atlas-picks');
  route.picks.forEach((p, i) => {
    const plan_ = plan.nodes.find((n) => n.name === p.name);
    const n = tree.nodes[p.id]!;
    const item = el(
      'li',
      'atlas-pick',
      el('span', 'atlas-pick-num', String(i + 1)),
      el('span', 'atlas-pick-body',
        el('span', 'atlas-pick-name', n.name, choice.get(p.id) ? el('span', 'atlas-pick-choice', ` · ${choice.get(p.id)}`) : null),
        plan_?.why ? el('span', 'atlas-pick-why', plan_.why) : null,
      ),
    );
    item.addEventListener('mouseenter', () => showTip(p.id));
    item.addEventListener('mouseleave', hideTip);
    list.append(item);
  });

  const missing = route.missing.length ? el('p', 'atlas-missing', `Not on the ${ATLAS.version} tree: ${route.missing.join(', ')}`) : null;
  return el(
    'div',
    'atlas-plan',
    el('div', 'atlas-meta',
      el('span', 'atlas-points', `${route.points} points`),
      el('span', '', `${route.picks.length} picks, numbered in the order to take them. The lit path between them is the cheapest route from the start.`),
    ),
    el('div', 'atlas-body', wrap, el('div', 'atlas-side', list, missing, plan.note ? el('p', 'atlas-note', `${plan.note[0]!.toUpperCase()}${plan.note.slice(1)}.`) : null)),
    el('p', 'atlas-credit', `Tree from the game files (patch ${ATLAS.version}, via RePoE). Node art from poe2db. Hover a node for what it does.`),
  );
}
