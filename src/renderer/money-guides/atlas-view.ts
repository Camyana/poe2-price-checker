/**
 * Draws a guide's Atlas picks on the real 1.0 tree, as an interactive
 * levelling path: a step slider walks the picks in order and lights the
 * tree up to that step, the list beside it jumps to a step, the wheel zooms,
 * a drag pans, and the search box finds a node by name or text. Key picks
 * (the ones the strategy needs) are starred.
 *
 * The only numbers drawn on the tree are the game's: a choice node shows the
 * number of the option to take, where the game shows it, so a player looking
 * for "3" on Balance of Power finds it. Step order lives in the list and the
 * slider, never on a node, where it would read as an option number.
 */
import { atlasChoice, atlasChoiceNode, type AtlasChoice, type AtlasChoiceNode } from '../../core/farming/atlas-choices';
import { ATLAS, atlasIconUrl, atlasPoints, routeAtlas, type AtlasNode, type AtlasTree } from '../../core/farming/atlas';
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

function button(className: string, label: string, title: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, label);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Big trees (the main Atlas) get bigger nodes and lines, or they vanish. */
function nodeScale(span: number): number {
  return Math.min(2.2, Math.max(1, span / 2300));
}

/** The whole tree, with room for the biggest node (scaled up on big trees) and its badge. */
function treeBox(tree: AtlasTree): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of Object.values(tree.nodes)) {
    x0 = Math.min(x0, n.x);
    y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x);
    y1 = Math.max(y1, n.y);
  }
  const pad = 90 * nodeScale(Math.max(x1 - x0, y1 - y0)) + 20;
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}

function linkPath(tree: AtlasTree, [from, to, arc]: [number, number, number?]): string {
  const a = tree.nodes[from]!;
  const b = tree.nodes[to]!;
  if (!arc) return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  const r = Math.abs(arc);
  return `M${a.x} ${a.y}A${r} ${r} 0 0 ${arc > 0 ? 1 : 0} ${b.x} ${b.y}`;
}

const choiceOf = (name: string) => (name.includes(':') ? name.split(':').slice(1).join(':').trim() : '');
const capital = (t: string) => `${t[0]!.toUpperCase()}${t.slice(1)}`;

/** The option to take, numbered like the game: "(3) Ulaman". */
function optionChip(choice: AtlasChoice): HTMLElement {
  const chip = el('span', 'atlas-opt', el('span', 'atlas-opt-num', String(choice.number)), choice.option);
  chip.title = `Option ${choice.number} of ${choice.options.length} on the node in game`;
  return chip;
}

/** A choice node's options as the game lists them under the node, the one to take lit. */
function optionList(node: AtlasChoiceNode, taken: number | undefined): HTMLElement {
  return el(
    'div',
    'atlas-tip-options',
    el('div', 'atlas-tip-note', 'Selected option can be reallocated at any time'),
    ...node.options.map((o, i) =>
      el(
        'div',
        `atlas-tip-option${i + 1 === taken ? ' pick' : ''}`,
        el('span', 'atlas-opt-num', String(i + 1)),
        el('span', 'atlas-tip-option-text', ...o.lines.map((line) => el('span', '', line))),
      ),
    ),
  );
}

export function atlasPlanView(plan: AtlasPlan): HTMLElement {
  const tree = ATLAS.trees[plan.subtree];
  const route = routeAtlas(tree, plan.nodes.map((n) => n.name));
  const picks = route.picks.map((p, i) => ({
    ...p,
    plan: plan.nodes.find((n) => n.name === p.name)!,
    added: route.steps[i]!,
    choice: atlasChoice(plan.subtree, p.name),
  }));
  const pickAt = new Map(picks.map((p, i) => [p.id, i]));
  const total = route.points;

  // ----------------------------------------------------------- the drawing
  const full = treeBox(tree);
  const k = nodeScale(Math.max(full.w, full.h));
  const tall = full.h / full.w > 1.3;
  let view: Box = { ...full };
  const svg = s('svg', {
    class: `atlas-svg${tall ? ' tall' : ''}`,
    style: `--k: ${k.toFixed(2)}`,
    role: 'img',
    'aria-label': `${plan.tree}: ${picks.length} picks`,
  });
  const setView = (v: Box) => {
    // Never closer than an eighth of the tree, never far past the whole of it.
    const w = Math.min(full.w * 1.3, Math.max(full.w / 8, v.w));
    const h = (w / full.w) * full.h;
    const cx = Math.min(full.x + full.w, Math.max(full.x, v.x + v.w / 2));
    const cy = Math.min(full.y + full.h, Math.max(full.y, v.y + v.h / 2));
    view = { x: cx - w / 2, y: cy - h / 2, w, h };
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  };
  setView(full);
  const clip = `atlas-round-${plan.subtree}`;
  svg.append(s('defs', {}, s('clipPath', { id: clip, clipPathUnits: 'objectBoundingBox' }, s('circle', { cx: 0.5, cy: 0.5, r: 0.5 }))));

  const linkEls: { el: SVGPathElement; a: number; b: number }[] = [];
  const links = s('g', { class: 'atlas-links' });
  for (const link of tree.links) {
    const path = s('path', { d: linkPath(tree, link as [number, number, number?]) });
    links.append(path);
    linkEls.push({ el: path, a: link[0], b: link[1] });
  }
  svg.append(links);

  const tip = el('div', 'atlas-tip');
  const canvas = el('div', 'atlas-canvas', tip);
  const nodes = s('g', { class: 'atlas-nodes' });
  const byId = new Map<number, SVGGElement>();
  let dragged = false;
  // Set once the levelling path below exists.
  let goTo: (to: number, follow?: boolean) => void = () => {};

  // --------------------------------------------------------------- tooltip
  const showTip = (id: number) => {
    const n = tree.nodes[id]!;
    const at = pickAt.get(id);
    const pick = at === undefined ? undefined : picks[at];
    const kind = [KIND[n.kind], n.free ? 'free' : '', pick && at !== undefined ? `step ${at + 1} of ${picks.length}` : ''].filter(Boolean).join(' · ');
    // A choice node reads like the game's: "Node: Option" on top, the node's text, then its numbered options.
    const choices = atlasChoiceNode(plan.subtree, n.name);
    const title = pick?.choice ? `${n.name}: ${pick.choice.option}` : n.name || plan.tree;
    tip.classList.toggle('choice', !!choices);
    tip.replaceChildren(
      el('div', 'atlas-tip-head', el('strong', '', title), el('span', 'atlas-tip-kind', kind)),
      ...n.stats.map((line) => el('div', 'atlas-tip-stat', line)),
      ...(choices
        ? [optionList(choices, pick?.choice?.number)]
        : pick && choiceOf(pick.name)
          ? [el('div', 'atlas-tip-choice', `Choose: ${choiceOf(pick.name)}`)]
          : []),
      ...(pick?.plan.why ? [el('div', 'atlas-tip-why', capital(pick.plan.why))] : []),
      ...(route.allocated.has(id) || n.kind === 'root' ? [] : [el('div', 'atlas-tip-off', 'Not in this plan')]),
    );
    tip.classList.add('show');
    // Right of the node, else left of it, else below or above it: never on it.
    const rect = canvas.getBoundingClientRect();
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
    const at = pickAt.get(id);
    const pick = at === undefined ? undefined : picks[at];
    const g = s('g', { class: `atlas-node ${n.kind}${pick?.plan.key ? ' key' : ''}`, transform: `translate(${n.x} ${n.y}) scale(${k.toFixed(2)})` });
    g.append(s('circle', { class: 'atlas-ring-bg', r: r + 6 }));
    if (n.icon) g.append(s('image', { href: atlasIconUrl(n.icon), x: -r, y: -r, width: r * 2, height: r * 2, 'clip-path': `url(#${clip})` }));
    else g.append(s('circle', { class: 'atlas-core', r }));
    g.append(s('circle', { class: 'atlas-ring', r: r + 3 }));
    // The option to take, centred on the node as the game shows it.
    if (pick?.choice) g.append(s('text', { class: 'atlas-option', x: 0, y: 2 }, String(pick.choice.number)));
    if (pick?.plan.key) {
      const bx = r * 0.82;
      const by = -r * 0.82;
      g.append(s('circle', { class: 'atlas-star-bg', cx: bx, cy: by, r: 22 }), s('text', { class: 'atlas-star', x: bx, y: by + 1 }, '★'));
    }
    g.addEventListener('mouseenter', () => showTip(id));
    g.addEventListener('mouseleave', hideTip);
    g.addEventListener('click', () => {
      if (!dragged && at !== undefined) goTo(at + 1, false);
    });
    byId.set(id, g);
    // Small nodes underneath, picks on top.
    if (pick) nodes.append(g);
    else nodes.prepend(g);
  }
  svg.append(nodes);
  canvas.prepend(svg);

  // ------------------------------------------------------------ zoom, pan
  const toTree = (clientX: number, clientY: number) => {
    const m = svg.getScreenCTM();
    if (!m) return { x: view.x + view.w / 2, y: view.y + view.h / 2 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const zoom = (factor: number, at?: { x: number; y: number }) => {
    const c = at ?? { x: view.x + view.w / 2, y: view.y + view.h / 2 };
    setView({ x: c.x - (c.x - view.x) * factor, y: c.y - (c.y - view.y) * factor, w: view.w * factor, h: view.h * factor });
  };
  const centreOn = (id: number, closer = false) => {
    const n = tree.nodes[id]!;
    const m = 0.12;
    const inside = n.x > view.x + view.w * m && n.x < view.x + view.w * (1 - m) && n.y > view.y + view.h * m && n.y < view.y + view.h * (1 - m);
    if (!closer && inside) return;
    const w = closer ? Math.min(view.w, full.w / 2.5) : view.w;
    const h = (w / full.w) * full.h;
    setView({ x: n.x - w / 2, y: n.y - h / 2, w, h });
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      hideTip();
      zoom(e.deltaY < 0 ? 0.85 : 1 / 0.85, toTree(e.clientX, e.clientY));
    },
    { passive: false },
  );
  let drag: { x: number; y: number; id: number } | undefined;
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dragged = false;
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 4) return;
    if (!dragged) {
      dragged = true;
      svg.setPointerCapture(e.pointerId);
      canvas.classList.add('dragging');
      hideTip();
    }
    const scale = svg.getScreenCTM()?.a ?? 1;
    setView({ ...view, x: view.x - dx / scale, y: view.y - dy / scale });
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const endDrag = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    drag = undefined;
    canvas.classList.remove('dragging');
    // The click that ends a drag must not count as picking a node.
    window.setTimeout(() => (dragged = false), 0);
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);
  canvas.append(
    el(
      'div',
      'atlas-zoom',
      button('atlas-btn', '−', 'Zoom out', () => zoom(1 / 0.75)),
      button('atlas-btn', '+', 'Zoom in (or use the mouse wheel)', () => zoom(0.75)),
      button('atlas-btn wide', 'Fit', 'Show the whole tree', () => setView(full)),
    ),
  );

  // ------------------------------------------------------- levelling path
  let step = picks.length;
  const slider = el('input', 'atlas-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(picks.length);
  slider.setAttribute('aria-label', 'Levelling step');
  const stepLabel = el('span', 'atlas-step-label');
  const pointsLabel = el('span', 'atlas-points');
  const list = el('ol', 'atlas-picks');
  const items: HTMLLIElement[] = [];

  const paint = () => {
    const allocated = new Set<number>([tree.root]);
    picks.slice(0, step).forEach((p) => p.added.forEach((id) => allocated.add(id)));
    const fresh = new Set(step > 0 && step < picks.length ? picks[step - 1]!.added : []);
    byId.forEach((g, id) => {
      g.classList.toggle('on', allocated.has(id));
      g.classList.toggle('fresh', fresh.has(id));
    });
    for (const l of linkEls) l.el.classList.toggle('lit', allocated.has(l.a) && allocated.has(l.b));
    items.forEach((li, i) => {
      li.classList.toggle('done', i < step);
      li.classList.toggle('cur', i === step - 1 && step < picks.length);
    });
    slider.value = String(step);
    slider.style.setProperty('--fill', `${picks.length ? (step / picks.length) * 100 : 100}%`);
    stepLabel.textContent = step === picks.length ? `All ${picks.length} steps` : step === 0 ? 'Start' : `Step ${step} of ${picks.length}`;
    pointsLabel.textContent = `${atlasPoints(tree, allocated)} / ${total} points`;
  };
  goTo = (to: number, follow = true) => {
    step = Math.max(0, Math.min(picks.length, to));
    paint();
    const cur = picks[step - 1];
    if (follow && cur && step < picks.length) {
      centreOn(cur.id);
      const li = items[step - 1];
      if (li) list.scrollTop = Math.max(0, li.offsetTop - list.clientHeight / 2);
    }
  };
  slider.addEventListener('input', () => goTo(Number(slider.value)));

  picks.forEach((p, i) => {
    const n = tree.nodes[p.id]!;
    const choice = p.choice
      ? optionChip(p.choice)
      : choiceOf(p.name)
        ? el('span', 'atlas-pick-choice', ` · ${choiceOf(p.name)}`)
        : null;
    const li = el(
      'li',
      `atlas-pick${p.plan.key ? ' key' : ''}`,
      el('span', 'atlas-pick-dot'),
      el(
        'span',
        'atlas-pick-body',
        el('span', 'atlas-pick-name', n.name, choice),
        p.plan.why ? el('span', 'atlas-pick-why', capital(p.plan.why)) : null,
      ),
      p.plan.key ? el('span', 'atlas-pick-star', '★') : null,
    );
    li.title = `Step ${i + 1} of ${picks.length}: show the tree up to here`;
    li.addEventListener('mouseenter', () => showTip(p.id));
    li.addEventListener('mouseleave', hideTip);
    li.addEventListener('click', () => goTo(i + 1));
    items.push(li);
    list.append(li);
  });

  const keyCount = picks.filter((p) => p.plan.key).length;
  const keyOnly = el('label', 'atlas-keyonly');
  const keyBox = el('input');
  keyBox.type = 'checkbox';
  keyBox.addEventListener('change', () => list.classList.toggle('key-only', keyBox.checked));
  keyOnly.append(keyBox, `Key picks only (${keyCount})`);

  const find = el('input', 'atlas-find');
  find.type = 'search';
  find.placeholder = 'Find a node';
  find.spellcheck = false;
  const findNodes = () => {
    const q = find.value.trim().toLowerCase();
    const hits: number[] = [];
    byId.forEach((g, id) => {
      const n = tree.nodes[id]!;
      const hit = !!q && [n.name, ...n.stats].some((t) => t.toLowerCase().includes(q));
      g.classList.toggle('match', hit);
      if (hit) hits.push(id);
    });
    svg.classList.toggle('searching', !!q);
    return hits;
  };
  find.addEventListener('input', () => void findNodes());
  find.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      find.value = '';
      findNodes();
    } else if (e.key === 'Enter') {
      const [first] = findNodes();
      if (first !== undefined) {
        centreOn(first, true);
        window.setTimeout(() => showTip(first), 30);
      }
    }
  });

  const toolbar = el(
    'div',
    'atlas-toolbar',
    pointsLabel,
    el(
      'div',
      'atlas-stepper',
      button('atlas-btn', '⏮', 'Start', () => goTo(0)),
      button('atlas-btn', '◀', 'Previous step', () => goTo(step - 1)),
      slider,
      button('atlas-btn', '▶', 'Next step', () => goTo(step + 1)),
      button('atlas-btn', '⏭', 'Every step', () => goTo(picks.length, false)),
      stepLabel,
    ),
    keyCount && keyCount < picks.length ? keyOnly : null,
    find,
  );

  paint();
  const missing = route.missing.length ? el('p', 'atlas-missing', `Not on the ${ATLAS.version} tree: ${route.missing.join(', ')}`) : null;
  return el(
    'div',
    'atlas-plan',
    toolbar,
    el(
      'div',
      `atlas-body${tall ? ' tall' : ''}`,
      canvas,
      el('div', 'atlas-side', list, missing, plan.note ? el('p', 'atlas-note', `${capital(plan.note)}.`) : null),
    ),
    el(
      'p',
      'atlas-credit',
      `Tree from the game files (patch ${ATLAS.version}, via RePoE); node art from poe2db. A number on a node is the option to take there, as the game numbers them. Drag to pan, wheel to zoom, click a pick to step to it.`,
    ),
  );
}
