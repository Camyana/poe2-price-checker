/**
 * The passive tree on a canvas, drawn as the game does in miniature: each
 * passive its round icon (from PoB's own art, see main/pob-engine/tree-data.ts)
 * in a ring, the build's passives and the lines between them lit gold, weapon
 * set passives in their set's colour, the rest dimmed. Drag to move, wheel to
 * zoom, point at a passive to read it. Pure drawing: the Path of Building page
 * gives it the layout, the build and the icons.
 *
 * Editing: with a click handler set, a click (not a drag) on a passive or a
 * right-click goes to it. Pointing at a passive not taken lights the way PoB
 * would take to it (hints from the engine); pointing at a taken one marks
 * what would drop with it. Passives taken since the build's own get a green
 * halo, dropped ones a red ghost ring.
 */
import type { PobPassives, TreeLayout, TreeNode } from '../../core/pob/tree';
import { pathTo, pickedOption } from '../../core/pob/tree';
import { searchPassives, type PassiveHit } from '../../core/pob/tree-search';

export interface TreeIcons {
  image: HTMLImageElement;
  cell: number;
  cols: number;
  index: Record<string, number>;
}

export interface TreeBuild {
  passives: PobPassives;
  className: string;
  ascendancy?: string;
  /** Jewel sockets with a jewel in them: socket id -> jewel name. */
  jewels: Map<number, string>;
  /** Pictures of those jewels: socket id -> image address (the game's art). */
  jewelArt?: Map<number, string>;
  /** The build's own passives, when `passives` are edited ones: what's new and what's gone is marked. */
  base?: PobPassives;
  /** Sockets given another jewel than the build's (or emptied). */
  jewelsEdited?: Set<number>;
}

/** The path preview's hints, from Path of Building (see TreeEditView). */
export interface TreeHints {
  next?: Record<string, number>;
  depends?: Record<string, number[]>;
  promotes?: Record<string, number[]>;
}

export type TreeClick = (node: TreeNode, how: 'left' | 'right', at: { x: number; y: number }) => void;

/** Which weapon set's passives to light: both, or one (the other's dim). */
export type SetFilter = 0 | 1 | 2;

const GOLD = '#e8b54d';
const GOLD_LINE = '#c99434';
const SET_COLOURS: Record<1 | 2, string> = { 1: '#6fb6ff', 2: '#ff7f6e' };
const DIM_LINE = '#3a3428';
const DIM_RING = '#5c5140';
const NEW = '#8be37a';
/** Search matches. */
const FOUND = '#7ff0ff';
const GONE = '#ff6b5e';
const GONE_LINE = 'rgba(255, 107, 94, 0.45)';

/** Radius in tree units, by kind (ascendancy passives a little bigger, as in game). */
function radius(n: TreeNode): number {
  switch (n.kind) {
    case 'keystone':
      return 58;
    case 'notable':
    case 'bonus':
      return n.ascendancy ? 46 : 40;
    case 'jewel':
      return 38;
    case 'attribute':
      return 24;
    case 'ascendancyStart':
      return 20;
    case 'classStart':
      return 0;
    default:
      return n.ascendancy ? 28 : 26;
  }
}

export class TreeView {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly byId: Map<number, TreeNode>;
  /** Passives by 300-unit square, to find the one under the pointer. */
  private readonly grid = new Map<string, TreeNode[]>();
  private build?: TreeBuild;
  private taken = new Set<number>();
  private set1 = new Set<number>();
  private set2 = new Set<number>();
  /** The build's own passives, when these are edited. */
  private baseTaken?: Set<number>;
  private hints: TreeHints = {};
  private onClick?: TreeClick;
  /** What pointing at a passive previews: the passives a click takes, or drops. */
  private preview?: { kind: 'take' | 'drop'; ids: Set<number>; root?: number; moved?: Set<number> };
  /** Where new points go: the tree (0) or a weapon set. */
  private allocMode: 0 | 1 | 2 = 0;
  private filter: SetFilter = 0;
  private matches = new Set<number>();
  private hovered?: TreeNode;
  private flash?: { id: number; until: number };
  /** The search result pointed at in the list (one passive, or each of a kind): ringed brighter. */
  private focus = new Set<number>();
  /** Screen = tree * scale + offset (CSS px). */
  private scale = 0.05;
  private ox = 0;
  private oy = 0;
  private drag?: { x: number; y: number; ox: number; oy: number; moved: boolean };
  private frame = 0;
  private readonly resizer: ResizeObserver;
  /** Jewel pictures by address; null for one that couldn't load (the socket then shows a plain jewel). */
  private readonly art = new Map<string, HTMLImageElement | null>();

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly layout: TreeLayout,
    private readonly icons: TreeIcons | undefined,
    private readonly onHover: (node: TreeNode | undefined, at: { x: number; y: number }) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.byId = new Map(layout.nodes.map((n) => [n.id, n]));
    for (const n of layout.nodes) {
      const key = `${Math.floor(n.x / 300)},${Math.floor(n.y / 300)}`;
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(n);
    }
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointerleave', () => this.hover(undefined, { x: 0, y: 0 }));
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      const node = this.nodeAt(at.x, at.y);
      if (node && this.onClick) this.onClick(node, 'right', at);
    });
    canvas.addEventListener('dblclick', (e) => {
      const r = canvas.getBoundingClientRect();
      this.zoomAt(e.clientX - r.left, e.clientY - r.top, 2);
    });
    this.resizer = new ResizeObserver(() => this.redraw());
    this.resizer.observe(canvas);
  }

  /** The build whose passives light up. */
  setBuild(build: TreeBuild): void {
    this.build = build;
    this.taken = new Set(build.passives.nodes);
    this.set1 = new Set(build.passives.weaponSet1);
    this.set2 = new Set(build.passives.weaponSet2);
    this.baseTaken = build.base ? new Set(build.base.nodes) : undefined;
    this.updatePreview();
    this.redraw();
  }

  /** Where PoB would take a path from, and what drops with each passive (for the preview). */
  setHints(hints: TreeHints): void {
    this.hints = hints;
    this.updatePreview();
    this.redraw();
  }

  /** Clicks on passives go here (the tree can be edited); undefined: look only. */
  setClick(onClick: TreeClick | undefined): void {
    this.onClick = onClick;
    this.canvas.classList.toggle('editable', !!onClick);
    this.updatePreview();
    this.redraw();
  }

  /** Where new points go (the preview shows weapon set passives a tree point would move onto the tree). */
  setAllocMode(mode: 0 | 1 | 2): void {
    this.allocMode = mode;
    this.updatePreview();
    this.redraw();
  }

  /** The passives a click on this one would take (it and the way to it); empty when there's no way. */
  pathFor(id: number): number[] {
    return pathTo(id, this.hints.next, this.taken);
  }

  /** Weapon set passives that taking this one as a tree point moves onto the tree (its way starts from them). */
  movedFor(id: number): number[] {
    const path = this.pathFor(id);
    if (!path.length || this.allocMode !== 0) return [];
    const root = this.hints.next?.[path[path.length - 1]!];
    return (root && this.hints.promotes?.[root]) || [];
  }

  /** The passives that drop with a taken one (it first). */
  dropsWith(id: number): number[] {
    return [id, ...(this.hints.depends?.[id] ?? []).filter((d) => d !== id)];
  }

  private updatePreview(): void {
    const n = this.hovered;
    this.preview = undefined;
    if (!n || !this.onClick || n.kind === 'classStart' || n.kind === 'ascendancyStart') return;
    if (this.taken.has(n.id)) {
      this.preview = { kind: 'drop', ids: new Set(this.dropsWith(n.id)) };
      return;
    }
    const path = this.pathFor(n.id);
    if (!path.length) return;
    const last = path[path.length - 1]!;
    const root = this.hints.next?.[last];
    const moved = this.movedFor(n.id);
    this.preview = { kind: 'take', ids: new Set(path), ...(root ? { root } : {}), ...(moved.length ? { moved: new Set(moved) } : {}) };
  }

  setFilter(filter: SetFilter): void {
    this.filter = filter;
    this.redraw();
  }

  /** Lights up the passives the search finds (name, stats, kind; see tree-search.ts), the rest of the tree dimmed. */
  search(text: string): PassiveHit[] {
    const hits = searchPassives(this.layout.nodes.filter((n) => this.shown(n)), text);
    this.matches = new Set(hits.map((h) => h.node.id));
    this.focus.clear();
    this.redraw();
    return hits;
  }

  /** Rings search results brighter (the entry pointed at in the list). */
  setFocus(ids: readonly number[] = []): void {
    if (ids.length === this.focus.size && ids.every((id) => this.focus.has(id))) return;
    this.focus = new Set(ids);
    this.redraw();
  }

  /** The point of the tree in the middle of the view. */
  viewCentre(): { x: number; y: number } {
    const { width, height } = this.size();
    return { x: (width / 2 - this.ox) / this.scale, y: (height / 2 - this.oy) / this.scale };
  }

  /** Fits the build's passives (its ascendancy's too, in the middle) or the whole tree in view. */
  fit(): void {
    const own = this.layout.nodes.filter((n) => this.taken.has(n.id) && this.shown(n) && n.kind !== 'classStart');
    const box = own.length > 3 ? bounds(own) : this.layout.bounds;
    this.show(box, 36);
  }

  /** Moves a passive to the middle (zooming in if far out) and flashes it. */
  centreOn(id: number): void {
    const n = this.byId.get(id);
    if (!n) return;
    const { width, height } = this.size();
    this.scale = Math.max(this.scale, 0.22);
    this.ox = width / 2 - n.x * this.scale;
    this.oy = height / 2 - n.y * this.scale;
    this.flash = { id, until: performance.now() + 1600 };
    this.redraw();
  }

  /** The build's ascendancy (in the middle of the tree) in view. */
  showAscendancy(): void {
    const own = this.layout.nodes.filter((n) => n.ascendancy && n.ascendancy === this.build?.ascendancy);
    if (own.length) this.show(bounds(own), 60);
  }

  destroy(): void {
    this.resizer.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /** Where a passive is on screen (CSS px in the canvas), for tests and the list's "show" buttons. */
  screenOf(id: number): { x: number; y: number } | undefined {
    const n = this.byId.get(id);
    return n ? { x: n.x * this.scale + this.ox, y: n.y * this.scale + this.oy } : undefined;
  }

  // ------------------------------------------------------------- view

  private size(): { width: number; height: number } {
    return { width: this.canvas.clientWidth || 800, height: this.canvas.clientHeight || 600 };
  }

  private show(box: { minX: number; minY: number; maxX: number; maxY: number }, pad: number): void {
    const { width, height } = this.size();
    // The tools sit along the top and the key along the bottom: fit between them.
    const top = 52;
    const bottom = 40;
    const w = Math.max(400, box.maxX - box.minX);
    const h = Math.max(400, box.maxY - box.minY);
    this.scale = Math.min(0.6, Math.max(0.012, Math.min((width - pad * 2) / w, (height - top - bottom - pad * 2) / h)));
    this.ox = width / 2 - ((box.minX + box.maxX) / 2) * this.scale;
    this.oy = top + (height - top - bottom) / 2 - ((box.minY + box.maxY) / 2) * this.scale;
    this.redraw();
  }

  private zoomAt(x: number, y: number, factor: number): void {
    const next = Math.min(0.9, Math.max(0.012, this.scale * factor));
    const k = next / this.scale;
    this.ox = x - (x - this.ox) * k;
    this.oy = y - (y - this.oy) * k;
    this.scale = next;
    this.redraw();
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    this.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.pow(1.0015, -e.deltaY));
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.drag = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy, moved: false };
    this.canvas.classList.add('dragging');
  }

  private move(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    if (this.drag) {
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      if (this.drag.moved) {
        this.ox = this.drag.ox + dx;
        this.oy = this.drag.oy + dy;
        this.hover(undefined, { x: 0, y: 0 });
        this.redraw();
        return;
      }
    }
    this.hover(this.nodeAt(e.clientX - r.left, e.clientY - r.top), { x: e.clientX - r.left, y: e.clientY - r.top });
  }

  private up(e: PointerEvent): void {
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    const clicked = this.drag && !this.drag.moved;
    this.drag = undefined;
    this.canvas.classList.remove('dragging');
    if (clicked && this.onClick && e.button === 0) {
      const r = this.canvas.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      const node = this.nodeAt(at.x, at.y);
      if (node) this.onClick(node, 'left', at);
    }
  }

  private hover(node: TreeNode | undefined, at: { x: number; y: number }): void {
    const changed = node !== this.hovered;
    this.hovered = node;
    if (changed) this.updatePreview();
    this.onHover(node, at);
    this.canvas.classList.toggle('on-node', !!node && !!this.onClick);
    if (changed) this.redraw();
  }

  /** Points at a passive as the pointer would (tests, and the page after an edit). */
  pointAt(id: number | undefined): void {
    const n = id === undefined ? undefined : this.byId.get(id);
    const at = n ? this.screenOf(n.id)! : { x: 0, y: 0 };
    this.hover(n, at);
  }

  /** The passive under a point of the canvas, if any. */
  nodeAt(x: number, y: number): TreeNode | undefined {
    const tx = (x - this.ox) / this.scale;
    const ty = (y - this.oy) / this.scale;
    let best: TreeNode | undefined;
    let bestD = Infinity;
    const cx = Math.floor(tx / 300);
    const cy = Math.floor(ty / 300);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const n of this.grid.get(`${gx},${gy}`) ?? []) {
          if (!this.shown(n) || n.kind === 'classStart') continue;
          const d = Math.hypot(n.x - tx, n.y - ty);
          // Small passives are easy to hit even zoomed out.
          const reach = Math.max(radius(n) * 1.15, 7 / this.scale);
          if (d < reach && d < bestD) {
            best = n;
            bestD = d;
          }
        }
      }
    }
    return best;
  }

  /** Main tree passives, and the build's own ascendancy's. */
  private shown(n: TreeNode): boolean {
    return !n.ascendancy || n.ascendancy === this.build?.ascendancy;
  }

  /** The colour a taken passive (or line) has: its weapon set's, or gold. Undefined: not lit. */
  private lit(id: number): string | undefined {
    if (!this.taken.has(id)) return undefined;
    if (this.set1.has(id)) return this.filter === 2 ? undefined : SET_COLOURS[1];
    if (this.set2.has(id)) return this.filter === 1 ? undefined : SET_COLOURS[2];
    return GOLD;
  }

  // ------------------------------------------------------------- drawing

  redraw(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  /** A jewel's picture once it has loaded (loading starts on first ask, and the tree redraws when it arrives). */
  private jewelImage(url: string): HTMLImageElement | undefined {
    let img = this.art.get(url);
    if (img === undefined) {
      const loading = new Image();
      loading.addEventListener('load', () => this.redraw());
      loading.addEventListener('error', () => this.art.set(url, null));
      loading.src = url;
      this.art.set(url, (img = loading));
    }
    return img && img.complete && img.naturalWidth ? img : undefined;
  }

  private draw(): void {
    const { width, height } = this.size();
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const s = this.scale;
    const sx = (x: number) => x * s + this.ox;
    const sy = (y: number) => y * s + this.oy;
    const margin = 80;
    const onScreen = (n: TreeNode) => {
      const x = sx(n.x);
      const y = sy(n.y);
      return x > -margin && y > -margin && x < width + margin && y < height + margin;
    };

    // The class's starting circle and the ascendancy's island, under everything.
    for (const n of this.layout.nodes) {
      if (n.kind !== 'classStart' || !onScreen(n)) continue;
      const mine = !!this.build && n.classes?.includes(this.build.className);
      ctx.beginPath();
      ctx.arc(sx(n.x), sy(n.y), 150 * s, 0, Math.PI * 2);
      ctx.fillStyle = mine ? 'rgba(232, 181, 77, 0.16)' : 'rgba(255, 255, 255, 0.03)';
      ctx.fill();
      ctx.lineWidth = Math.max(1, 10 * s);
      ctx.strokeStyle = mine ? GOLD : DIM_RING;
      ctx.stroke();
      if (s > 0.06) {
        ctx.fillStyle = mine ? GOLD : '#8a7c63';
        ctx.font = `600 ${Math.min(16, Math.max(10, 44 * s))}px 'Item Lines', Cinzel, Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((n.classes ?? []).join(' · '), sx(n.x), sy(n.y));
      }
    }
    const island = this.layout.ascendancies.find((a) => a.name === this.build?.ascendancy);
    if (island) {
      const own = this.layout.nodes.filter((n) => n.ascendancy === island.name);
      const r = Math.max(...own.map((n) => Math.hypot(n.x - island.x, n.y - island.y))) + 60;
      ctx.beginPath();
      ctx.arc(sx(island.x), sy(island.y), r * s, 0, Math.PI * 2);
      const glow = ctx.createRadialGradient(sx(island.x), sy(island.y), 0, sx(island.x), sy(island.y), r * s);
      glow.addColorStop(0, 'rgba(60, 44, 22, 0.55)');
      glow.addColorStop(1, 'rgba(20, 16, 10, 0.85)');
      ctx.fillStyle = glow;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, 14 * s);
      ctx.strokeStyle = GOLD_LINE;
      ctx.stroke();
      // Its name just inside the circle's top, clear of the class starts around it.
      ctx.fillStyle = 'rgba(232, 181, 77, 0.8)';
      ctx.font = `600 ${Math.min(20, Math.max(10, 60 * s))}px 'Item Lines', Cinzel, Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(island.name, sx(island.x), sy(island.y - r) + Math.max(4, 20 * s));
    }

    // Lines: the dim ones first, then each colour of lit ones on top.
    const paths = new Map<string, Path2D>();
    const path = (colour: string) => {
      let p = paths.get(colour);
      if (!p) paths.set(colour, (p = new Path2D()));
      return p;
    };
    for (const e of this.layout.edges) {
      const a = this.byId.get(e.a)!;
      const b = this.byId.get(e.b)!;
      if (!this.shown(a) || !this.shown(b)) continue;
      if (!onScreen(a) && !onScreen(b) && !e.arc) continue;
      const ca = this.lit(a.id);
      const cb = this.lit(b.id);
      // A line is lit when both ends are; it takes the weapon set colour if either end has one.
      const colour = ca && cb ? (ca !== GOLD ? ca : cb) : DIM_LINE;
      this.edgePath(path(colour), e, a, b, sx, sy, s);
    }
    // Lines dropped since the build's own: a faint red.
    const base = this.baseTaken;
    if (base) {
      const gone = path(GONE_LINE);
      for (const e of this.layout.edges) {
        if (!base.has(e.a) || !base.has(e.b) || (this.taken.has(e.a) && this.taken.has(e.b))) continue;
        const a = this.byId.get(e.a)!;
        const b = this.byId.get(e.b)!;
        if (!this.shown(a) || !this.shown(b)) continue;
        this.edgePath(gone, e, a, b, sx, sy, s);
      }
    }
    ctx.lineCap = 'round';
    for (const [colour, p] of [...paths].sort(([a], [b]) => (a === DIM_LINE ? -1 : b === DIM_LINE ? 1 : 0))) {
      const dim = colour === DIM_LINE || colour === GONE_LINE;
      ctx.lineWidth = dim ? Math.max(0.6, 9 * s) : Math.max(1.4, 15 * s);
      ctx.strokeStyle = colour;
      if (!dim) {
        ctx.shadowColor = colour;
        ctx.shadowBlur = Math.min(10, 30 * s);
      }
      ctx.stroke(p);
      ctx.shadowBlur = 0;
    }

    // Passives: dots when far out, icons in rings closer in.
    const dots = new Map<string, Path2D>();
    const now = performance.now();
    for (const n of this.layout.nodes) {
      if (!this.shown(n) || n.kind === 'classStart' || !onScreen(n)) continue;
      const colour = this.lit(n.id);
      const r = radius(n) * s;
      const x = sx(n.x);
      const y = sy(n.y);
      if (r < 2.4) {
        const key = colour ?? (n.kind === 'notable' || n.kind === 'keystone' ? '#8a7a5c' : '#4a4234');
        let p = dots.get(key);
        if (!p) dots.set(key, (p = new Path2D()));
        const d = Math.max(colour ? 1.6 : 1, r);
        p.moveTo(x + d, y);
        p.arc(x, y, d, 0, Math.PI * 2);
        continue;
      }
      this.drawNode(n, x, y, r, colour);
    }
    for (const [colour, p] of dots) {
      ctx.fillStyle = colour;
      ctx.fill(p);
    }

    // Searching: the rest of the tree dims under a veil and the matches are drawn again on top, lit.
    if (this.matches.size) {
      ctx.fillStyle = 'rgba(5, 4, 7, 0.66)';
      ctx.fillRect(0, 0, width, height);
      for (const id of this.matches) {
        const n = this.byId.get(id);
        if (!n || !onScreen(n)) continue;
        const r = radius(n) * s;
        if (r < 2.4) {
          ctx.beginPath();
          ctx.arc(sx(n.x), sy(n.y), Math.max(2.2, r), 0, Math.PI * 2);
          ctx.fillStyle = this.lit(n.id) ?? FOUND;
          ctx.fill();
        } else this.drawNode(n, sx(n.x), sy(n.y), r, this.lit(n.id));
      }
    }

    // Search matches, the passive pointed at, the one just jumped to.
    const ring = (n: TreeNode, colour: string, grow: number, width: number, dash?: number[]) => {
      ctx.beginPath();
      ctx.arc(sx(n.x), sy(n.y), Math.max(5, radius(n) * s) * grow, 0, Math.PI * 2);
      ctx.lineWidth = width;
      ctx.strokeStyle = colour;
      if (dash) ctx.setLineDash(dash);
      ctx.stroke();
      if (dash) ctx.setLineDash([]);
    };
    // Edits: new passives get a green halo, dropped ones a red ghost ring.
    if (base) {
      for (const id of this.taken) {
        const n = this.byId.get(id);
        if (n && !base.has(id) && this.shown(n) && n.kind !== 'classStart' && onScreen(n)) ring(n, NEW, 1.45, Math.max(1.5, 7 * s));
      }
      for (const id of base) {
        const n = this.byId.get(id);
        if (n && !this.taken.has(id) && this.shown(n) && n.kind !== 'classStart' && onScreen(n)) ring(n, GONE, 1.2, Math.max(1.2, 6 * s), [4, 3]);
      }
    }
    for (const id of this.build?.jewelsEdited ?? []) {
      const n = this.byId.get(id);
      if (n && onScreen(n)) ring(n, NEW, 1.7, Math.max(1.5, 6 * s), [5, 3]);
    }
    // The preview: the way a click takes (green), or what it drops (red).
    const pv = this.preview;
    if (pv) {
      const colour = pv.kind === 'take' ? NEW : GONE;
      const joined = new Set(pv.ids);
      if (pv.root) joined.add(pv.root);
      const lines = new Path2D();
      for (const e of this.layout.edges) {
        if (!joined.has(e.a) || !joined.has(e.b) || (!pv.ids.has(e.a) && !pv.ids.has(e.b))) continue;
        this.edgePath(lines, e, this.byId.get(e.a)!, this.byId.get(e.b)!, sx, sy, s);
      }
      ctx.lineWidth = Math.max(2, 16 * s);
      ctx.strokeStyle = pv.kind === 'take' ? 'rgba(139, 227, 122, 0.75)' : 'rgba(255, 107, 94, 0.7)';
      ctx.shadowColor = colour;
      ctx.shadowBlur = Math.min(12, 30 * s);
      ctx.stroke(lines);
      ctx.shadowBlur = 0;
      for (const id of pv.ids) {
        const n = this.byId.get(id);
        if (n && onScreen(n)) ring(n, colour, 1.25, Math.max(1.5, 7 * s));
      }
      // Weapon set passives the tree point would move onto the tree: gold dashed rings.
      for (const id of pv.moved ?? []) {
        const n = this.byId.get(id);
        if (n && onScreen(n)) ring(n, GOLD, 1.45, Math.max(1.5, 7 * s), [4, 3]);
      }
    }
    for (const id of this.matches) {
      const n = this.byId.get(id);
      if (n && onScreen(n)) ring(n, FOUND, 1.6, 2.5);
    }
    for (const id of this.focus) {
      const focused = this.byId.get(id);
      if (!focused || !onScreen(focused)) continue;
      ctx.shadowColor = FOUND;
      ctx.shadowBlur = 12;
      ring(focused, '#ffffff', 2.1, 3);
      ctx.shadowBlur = 0;
    }
    if (this.hovered) ring(this.hovered, '#ffffff', 1.3, 2);
    if (this.flash) {
      const n = this.byId.get(this.flash.id);
      if (n && now < this.flash.until) {
        ring(n, `rgba(255, 240, 180, ${(this.flash.until - now) / 1600})`, 1.6 + (1 - (this.flash.until - now) / 1600) * 1.4, 3);
        this.redraw();
      } else this.flash = undefined;
    }
  }

  /** A line between two passives (an arc for passives on one ring) added to a path. */
  private edgePath(p: Path2D, e: TreeLayout['edges'][number], a: TreeNode, b: TreeNode, sx: (x: number) => number, sy: (y: number) => number, s: number): void {
    if (e.arc) {
      const { cx, cy, r, start, sweep } = e.arc;
      p.moveTo(sx(cx + Math.cos(start) * r), sy(cy + Math.sin(start) * r));
      p.arc(sx(cx), sy(cy), r * s, start, start + sweep, sweep < 0);
    } else {
      p.moveTo(sx(a.x), sy(a.y));
      p.lineTo(sx(b.x), sy(b.y));
    }
  }

  private drawNode(n: TreeNode, x: number, y: number, r: number, colour: string | undefined): void {
    const ctx = this.ctx;
    const picked = pickedOption(n, this.build?.passives);
    const iconPath = picked?.icon ?? n.icon;
    const cell = this.icons && iconPath !== undefined ? this.icons.index[iconPath] : undefined;
    const ringWidth = Math.max(1, r * (n.kind === 'keystone' ? 0.22 : 0.16));

    if (n.kind === 'jewel') {
      // A socket: a diamond frame, the jewel inside when there is one.
      const jewel = this.build?.jewels.get(n.id);
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r, y);
      ctx.closePath();
      ctx.fillStyle = jewel ? 'rgba(120, 200, 255, 0.35)' : '#15130f';
      ctx.fill();
      ctx.lineWidth = ringWidth;
      ctx.strokeStyle = colour ?? DIM_RING;
      ctx.stroke();
      const url = jewel ? this.build?.jewelArt?.get(n.id) : undefined;
      const art = url && r >= 4 ? this.jewelImage(url) : undefined;
      if (art) {
        // The jewel's own art in the socket, as the game shows it.
        const size = r * 1.9;
        ctx.drawImage(art, x - size / 2, y - size / 2, size, size);
      } else if (jewel) {
        ctx.beginPath();
        ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = '#9fe0ff';
        ctx.shadowColor = '#9fe0ff';
        ctx.shadowBlur = Math.min(12, r * 0.8);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      return;
    }

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (cell !== undefined && this.icons && r >= 5) {
      const { image, cols, cell: size } = this.icons;
      ctx.drawImage(image, (cell % cols) * size, Math.floor(cell / cols) * size, size, size, x - r, y - r, r * 2, r * 2);
      if (!colour) {
        ctx.fillStyle = 'rgba(6, 6, 8, 0.62)';
        ctx.fill();
      }
    } else {
      ctx.fillStyle = colour ? '#5a4520' : '#1f1c17';
      ctx.fill();
      if (n.kind === 'bonus' && r >= 6) {
        // Quest reward passives' art isn't in the sheets read: a star stands in.
        ctx.fillStyle = colour ?? '#8a7a5c';
        ctx.font = `${Math.round(r * 1.2)}px 'Segoe UI Symbol', system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('\u2726', x, y + r * 0.05);
      } else if (colour) {
        ctx.beginPath();
        ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
        ctx.fillStyle = colour;
        ctx.fill();
      }
    }
    // The frame: one ring, two for notables, a heavy one for keystones.
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = colour ?? DIM_RING;
    ctx.stroke();
    if (n.kind === 'notable' || n.kind === 'keystone' || n.kind === 'bonus') {
      ctx.beginPath();
      ctx.arc(x, y, r + ringWidth * 1.6, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(0.8, ringWidth * 0.6);
      ctx.strokeStyle = colour ? colour : '#4a4134';
      ctx.stroke();
    }
    // Names of taken notables and keystones when close enough to read them.
    if (colour && r > 9 && (n.kind === 'notable' || n.kind === 'keystone') && n.name) {
      ctx.font = `600 ${Math.min(13, 6 + r * 0.25)}px 'Segoe UI', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      const label = picked && n.kind !== 'keystone' ? picked.name : n.name;
      ctx.strokeText(label, x, y + r + ringWidth * 2 + 2);
      ctx.fillStyle = '#f3e3bd';
      ctx.fillText(label, x, y + r + ringWidth * 2 + 2);
    }
  }
}

function bounds(nodes: TreeNode[]): { minX: number; minY: number; maxX: number; maxY: number } {
  return {
    minX: Math.min(...nodes.map((n) => n.x)),
    minY: Math.min(...nodes.map((n) => n.y)),
    maxX: Math.max(...nodes.map((n) => n.x)),
    maxY: Math.max(...nodes.map((n) => n.y)),
  };
}
