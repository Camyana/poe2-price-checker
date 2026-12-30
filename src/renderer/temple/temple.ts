/**
 * The temple planner (Ctrl+Q over the Temple Console): marks where the dealt
 * cards and the player's medallions go on the game's own board to grow the
 * biggest snake, or the way to the Architect or Atziri when the player
 * chases one of them, with a panel that lists them. The whole snake they are
 * heading for is a tab away, so the board stays clear while placing. At the
 * Architect's console it marks which Restricted Rooms go on the squares the
 * game lights up (core/temple/rewards.ts).
 * src/main/temple-panel.ts sends what it read off the screen over
 * `window.temple`; plan-worker.ts works the plan out (core/temple/snake.ts), a
 * quick one first and better ones after.
 *
 * The window covers the display. Clicks only land on the panel: main is told
 * when the pointer is over it, and lets the game have the rest.
 */
import { ATZIRI_DOOR, builtRooms, emptyBoard, ENTRANCE, expectedLosses, viewBoard, type BoardView, type Tile, type TierCap } from '../../core/temple/board';
import { FAR, toGo, type Chase } from '../../core/temple/chase';
import { MEDALLIONS, medallionIcon, placeMedallions, withCards, type MedallionId } from '../../core/temple/medallions';
import { planRewards, type RewardPlan } from '../../core/temple/rewards';
import { isRestricted, isRoom, ROOM_IDS, SPECIAL_IDS, tileIcon, tileName, type RestrictedId, type RoomId, type TileId } from '../../core/temple/rooms';
import { cellCentre, type MedallionSpot } from '../../core/temple/screen';
import { followPlan, type Card, type PlanStep, type SnakePlan } from '../../core/temple/snake';
import type { TempleBridge, TempleState } from '../../shared/temple-ipc';
import type { PlanAnswer, PlanJob } from './plan-worker';

declare global {
  interface Window {
    temple: TempleBridge;
  }
}

const api = window.temple;
const plan = document.querySelector<SVGSVGElement>('#plan')!;
const panel = document.getElementById('panel')!;
const titlebar = document.getElementById('titlebar')!;
const content = document.getElementById('content')!;

/**
 * 'cards': where the cards in hand go, and nothing else. 'plan': the same
 * plan with every room still to come. 'fresh': the snake an emptied board
 * would take, to work towards.
 */
type View = 'cards' | 'plan' | 'fresh';

let state: TempleState | null = null;
let view: View = 'cards';
interface Held {
  card: Card;
  /** Where it lies on screen; undefined for one the player added. */
  at?: { x: number; y: number };
}
/** What the player can place, as read or as they put it right: the cards, then the medallions that add a room. */
let hand: Held[] = [];
/** The Restricted Rooms on offer at the Architect's console. There are no other cards then. */
let offers: { id: RestrictedId; at?: { x: number; y: number } }[] = [];
/** The other medallions. */
let tools: MedallionSpot[] = [];
let handEdited = false;
let picking = false;
/** The best plan so far for each job (by its JSON), kept while the planner runs: most reads change nothing for the clean board. */
const plans = new Map<string, { plan: SnakePlan; done: boolean }>();
let worker: Worker | null = null;
let working = '';

/** How thorough each go at a plan is. An emptied board has the most ways to go, and nobody is waiting to place a card on it. */
const WIDTHS = { mine: [1200, 4000], fresh: [1200, 6000, 24000] };

/** Cards the game deals: Legion and Transcendent Barracks come from Garrisons. */
const DEALT: (RoomId | 'path')[] = [...ROOM_IDS.filter((id) => id !== 'legion' && id !== 'transcendent'), 'path'];
const RESTRICTED: RestrictedId[] = SPECIAL_IDS.filter(isRestricted);
/** Whether it's the Architect's console: Restricted Rooms to place. */
const rewarding = () => offers.length > 0 || (!!state?.hand.rewards.length && !hand.length);

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) if (child) node.append(child);
  return node;
}

function button(cls: string, onClick: () => void, ...children: (Node | string)[]): HTMLButtonElement {
  const b = el('button', cls, ...children);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function shape<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

/** A room's icon. Without a connection its initials do. */
function icon(id: TileId): HTMLElement {
  const frame = el('span', 'room-icon');
  const url = tileIcon(id);
  if (!url) {
    frame.classList.add('path');
    return frame;
  }
  const img = el('img');
  img.alt = '';
  img.src = url;
  img.addEventListener('error', () => {
    img.remove();
    frame.textContent = initials(id);
  });
  frame.append(img);
  return frame;
}

const initials = (id: TileId) =>
  tileName(id)
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- settings kept on this PC

const CAP_KEY = 'temple.tierFour';
const CHASE_KEY = 'temple.chase';
const PLACE_KEY = 'temple.panel';
/** Tier IV rooms need an Atlas passive; one on the board says the player has it. */
function tierCap(): TierCap {
  if (state?.board.some((t) => t?.tier === 4)) localStorage.setItem(CAP_KEY, '1');
  return localStorage.getItem(CAP_KEY) === '1' ? 4 : 3;
}

/** What the player heads for first; undefined for the longest snake. */
function chased(): Chase | undefined {
  const kept = localStorage.getItem(CHASE_KEY);
  return kept === 'architect' || kept === 'atziri' ? kept : undefined;
}

// ---------------------------------------------------------------- the plan

function boardFor(v: View): (Tile | null)[] {
  if (v !== 'fresh') return state!.board;
  const board = emptyBoard();
  // The Architect stays where they are; everything else can go in time.
  state!.board.forEach((t, i) => {
    if (t?.id === 'architect') board[i] = t;
  });
  return board;
}

function job(v = view): PlanJob {
  const mine = v !== 'fresh';
  return {
    board: boardFor(v),
    hand: mine ? hand.map((h) => h.card) : [],
    cap: tierCap(),
    blocked: mine ? state!.unsure : [],
    chase: chased(),
    widths: mine ? WIDTHS.mine : WIDTHS.fresh,
  };
}

/** Shows the plan for what's on screen, and has a better one looked for unless that's done. */
function replan(): void {
  if (!state) return;
  if (view === 'cards' && rewarding()) {
    drawRewards();
    return;
  }
  if (view === 'cards' && !hand.length && !tools.length) {
    drawEmptyHand();
    return;
  }
  const wanted = job();
  const name = JSON.stringify(wanted);
  if (!plans.get(name)?.done && working !== name) {
    worker?.terminate();
    working = name;
    worker = new Worker('plan-worker.js');
    worker.onmessage = (e: MessageEvent<PlanAnswer>) => {
      const { plan: found, done } = e.data;
      const best = plans.get(name)?.plan;
      plans.set(name, { plan: best && best.score >= found.score ? best : found, done });
      if (done) working = '';
      render(name);
    };
    worker.postMessage(wanted);
  }
  render(name);
}

let shown = '';
function render(name = shown): void {
  shown = name;
  const got = plans.get(name);
  panel.classList.toggle('working', !got);
  if (!got) {
    delete document.body.dataset.ready;
    // The last plan stays up, dimmed, unless it's the other view's.
    if (document.body.dataset.view !== view) {
      plan.replaceChildren();
      content.replaceChildren(tabs(), chaseRow(), el('p', 'note', 'Working out the best snake...'));
    }
    return;
  }
  document.body.dataset.view = view;
  const uses = view === 'fresh' ? [] : toolUses(got.plan);
  drawPlan(got.plan, uses);
  drawPanel(got.plan, uses, !got.done);
  if (got.done) document.body.dataset.ready = view;
  else delete document.body.dataset.ready;
}

/** A medallion that goes on a room, and that room; numbered on from the cards. */
interface ToolUse {
  tool: MedallionSpot;
  cell: number;
  number: number;
}

function toolUses(p: SnakePlan): ToolUse[] {
  const held = (id: MedallionId) => tools.filter((t) => t.id === id);
  const targets = placeMedallions(state!.board, p, { tier: held('tier').length, lock: held('lock').length }, tierCap());
  const pairs = [
    ...targets.tier.map((cell, n) => ({ tool: held('tier')[n]!, cell })),
    ...targets.lock.map((cell, n) => ({ tool: held('lock')[n]!, cell })),
  ];
  const cards = p.steps.filter((s) => s.card !== undefined).length;
  return pairs.map((use, n) => ({ ...use, number: cards + n + 1 }));
}

/** The last room of the chain when nothing but a medallion would keep it. */
function lockCell(p: SnakePlan): number | undefined {
  const end = p.chain.at(-1);
  return end !== undefined && end !== ENTRANCE && !p.anchored.includes(end) && isRoom(p.view.ids[end] ?? 'path') ? end : undefined;
}

// ---------------------------------------------------------------- over the board

/** The temple once the cards are down. */
const afterCards = (p: SnakePlan): BoardView => viewBoard(withCards(state!.board, p), tierCap());

function drawPlan(p: SnakePlan, uses: ToolUse[]): void {
  const { grid } = state!;
  const steps = view === 'cards' ? p.steps.filter((s) => s.card !== undefined) : p.steps;
  plan.replaceChildren();
  const at = (cell: number) => cellCentre(grid, cell);
  // The clean board hides what the temple has there now.
  if (view === 'fresh') {
    state!.board.forEach((t, i) => {
      if (t && i !== ENTRANCE && t.id !== 'architect') plan.append(shape('path', { class: 'cover', d: diamond(...at(i), 0.98) }));
    });
  }
  const spare = new Set(steps.filter((s) => s.role === 'spare').map((s) => s.cell));
  const main = new Set(p.chain);
  // Boss rooms never go, and a Path is only as safe as what hangs on it.
  const held = new Set([...p.anchored, ...p.view.ids.flatMap((id, i) => (id === 'path' || id === 'architect' || id === 'atziri' ? [i] : []))]);
  const links = shape('g', { class: 'links' });
  // One bar through each doorway of the chains, short of the icons on either side.
  const bar = (a: [number, number], b: [number, number], cls: string) => {
    const cut = 0.31;
    const mix = (t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;
    const [from, to] = [mix(cut), mix(1 - cut)];
    links.append(shape('line', { x1: from[0], y1: from[1], x2: to[0], y2: to[1], class: cls, 'stroke-width': grid.dy * 0.13 }));
  };
  if (view === 'cards') {
    // Only what the cards open into: the rest of the board is the game's.
    const placed = new Set(steps.map((s) => s.cell));
    afterCards(p).doors.forEach((doors, a) => {
      for (const b of doors) if (a < b && (placed.has(a) || placed.has(b))) bar(at(a), at(b), 'link main safe');
    });
  }
  p.view.doors.forEach((doors, a) => {
    if (view === 'cards' || !p.view.reached[a] || spare.has(a)) return;
    for (const b of doors) {
      if (b < a || spare.has(b)) continue;
      const safe = held.has(a) && held.has(b);
      bar(at(a), at(b), `link ${main.has(a) && main.has(b) ? 'main' : 'side'} ${safe ? 'safe' : 'open'}`);
    }
  });
  if (p.view.atziri && view !== 'cards') {
    const [x, y] = at(ATZIRI_DOOR);
    bar([x, y], [x + grid.dx, y - grid.dy], 'link main safe');
  }
  plan.append(links);
  let number = 0;
  for (const step of steps) {
    const held = step.card === undefined ? undefined : hand[step.card]!;
    if (held) number++;
    plan.append(square(step, at(step.cell), held ? number : 0, held?.card.medallion));
    // The same number beside the card itself, clear of its frame; on a medallion, in the corner of its box.
    if (held?.at) plan.append(held.card.medallion ? toolBadge(held.at, number) : badge(held.at.x + grid.dx * 1.56, held.at.y, number));
  }
  uses.forEach(({ tool, cell, number: n }, i) => {
    const [x, y] = at(cell);
    // A second mark on a square goes below the first.
    const marks = uses.slice(0, i).filter((u) => u.cell === cell).length + (steps.some((s) => s.cell === cell && s.card !== undefined) ? 1 : 0);
    const g = shape('g', { class: `use ${tool.id}`, 'data-cell': cell });
    if (!marks) g.append(shape('path', { class: 'ring', d: diamond(x, y, 0.84), 'stroke-width': grid.dy * 0.055 }));
    g.append(badge(x - grid.dx * 0.42, y - grid.dy * (0.42 - 0.5 * marks), n, tool.id));
    plan.append(g, toolBadge(tool, n));
  });
  const lock = view === 'cards' || uses.some((u) => u.tool.id === 'lock') ? undefined : lockCell(p);
  if (lock !== undefined) plan.append(padlock(...at(lock)));
}

const toolBadge = (spot: { x: number; y: number }, number: number) => badge(spot.x - state!.grid.dx * 0.72, spot.y - state!.grid.dy * 0.63, number, 'room');

function diamond(x: number, y: number, k: number): string {
  const { dx, dy } = state!.grid;
  return `M${x} ${y - dy * k}L${x + dx * k} ${y}L${x} ${y + dy * k}L${x - dx * k} ${y}Z`;
}

function square(step: { cell: number; id: TileId; role: PlanStep['role'] }, [x, y]: [number, number], number: number, medallion = false): SVGGElement {
  const { dx, dy } = state!.grid;
  const g = shape('g', { class: `square ${step.role} ${number ? 'now' : 'later'}${medallion ? ' medallion' : ''}`, 'data-cell': step.cell, 'data-room': step.id });
  g.append(shape('path', { d: diamond(x, y, 0.84), 'stroke-width': dy * (number ? 0.055 : 0.03) }));
  const size = dy * (step.role === 'spare' && !number ? 0.66 : 0.86);
  const url = tileIcon(step.id);
  if (url) {
    const image = shape('image', { href: url, x: x - size / 2, y: y - size / 2, width: size, height: size });
    image.addEventListener('error', () => image.replaceWith(label(x, y, initials(step.id), dy * 0.4)));
    g.append(image);
  } else {
    g.append(shape('path', { class: 'path-mark', d: `M${x - dx * 0.4} ${y - dy * 0.4}L${x + dx * 0.4} ${y + dy * 0.4}M${x + dx * 0.4} ${y - dy * 0.4}L${x - dx * 0.4} ${y + dy * 0.4}`, 'stroke-width': dy * 0.16 }));
  }
  if (number) g.append(badge(x - dx * 0.42, y - dy * 0.42, number, medallion ? 'room' : undefined));
  return g;
}

function label(x: number, y: number, text: string, size: number): SVGTextElement {
  const node = shape('text', { x, y, 'font-size': size, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
  node.textContent = text;
  return node;
}

/** A step's number. For a medallion, in its own colour, with what it does: an arrow up or a padlock. */
function badge(x: number, y: number, number: number, tool?: MedallionId): SVGGElement {
  const r = state!.grid.dy * 0.23;
  const g = shape('g', { class: `badge${tool ? ' tool' : ''}` });
  const sign = tool === 'tier' || tool === 'lock';
  g.append(shape('rect', { x: x - r, y: y - r, width: r * (sign ? 3.5 : 2), height: r * 2, rx: r }), label(x, y, String(number), r * 1.35));
  if (tool === 'tier') {
    const [cx, u] = [x + r * 1.5, r * 0.5];
    g.append(shape('path', { class: 'sign', d: `M${cx} ${y - u * 1.2}l${u * 1.1} ${u * 1.3}h${-u * 0.65}v${u}h${-u * 0.9}v${-u}h${-u * 0.65}Z` }));
  }
  if (tool === 'lock') g.append(lockSign(x + r * 1.5, y, r * 0.42));
  return g;
}

function lockSign(cx: number, cy: number, u: number): SVGGElement {
  const g = shape('g', { class: 'sign' });
  g.append(
    shape('path', { d: `M${cx - u * 0.8} ${cy - u * 0.2}v${-u * 0.5}a${u * 0.8} ${u * 0.8} 0 0 1 ${u * 1.6} 0v${u * 0.5}`, 'stroke-width': u * 0.4, fill: 'none' }),
    shape('rect', { x: cx - u * 1.2, y: cy - u * 0.2, width: u * 2.4, height: u * 1.7, rx: u * 0.2 }),
  );
  return g;
}

function padlock(x: number, y: number): SVGGElement {
  const u = state!.grid.dy * 0.1;
  const [cx, cy] = [x + state!.grid.dx * 0.42, y - state!.grid.dy * 0.42];
  const g = shape('g', { class: 'lock' });
  g.append(shape('circle', { cx, cy, r: u * 2.5 }), lockSign(cx, cy, u));
  return g;
}

// ---------------------------------------------------------------- the panel

function tabs(): HTMLElement {
  const tab = (v: View, text: string) => {
    const b = button(view === v ? 'on' : '', () => {
      view = v;
      picking = false;
      replan();
    }, text);
    b.setAttribute('aria-pressed', String(view === v));
    return b;
  };
  return el('div', 'tabs', tab('cards', 'My cards'), tab('plan', 'Full plan'), tab('fresh', 'Clean board'));
}

/** The choice of what to head for, with how far off it is once the cards are down. */
function chaseRow(p?: SnakePlan, lines = view === 'fresh' ? [] : wayLines(p)): HTMLElement {
  const choice = (chase: Chase | undefined, text: string, title: string) => {
    const b = button(chased() === chase ? 'on' : '', () => {
      if (chase) localStorage.setItem(CHASE_KEY, chase);
      else localStorage.removeItem(CHASE_KEY);
      replan();
    }, text);
    b.title = title;
    b.setAttribute('aria-pressed', String(chased() === chase));
    return b;
  };
  return el(
    'div',
    'chase',
    el('span', 'chase-label', 'Chase'),
    el(
      'div',
      'choices',
      choice(undefined, 'Snake', 'The longest snake'),
      choice('architect', 'Architect', 'The shortest way to the Architect'),
      choice('atziri', 'Atziri', "The shortest way to Atziri's Chamber, then the Royal Access Chamber"),
    ),
    ...lines.map((line) => el('p', 'way', line)),
  );
}

/** How far it is to what the player chases, before the cards go down and after. */
function wayLines(p?: SnakePlan): string[] {
  const chase = chased();
  if (!chase) return [];
  const before = toGo(state!.board);
  const after = p ? toGo(withCards(state!.board, p)) : before;
  const way = (name: string, part: 'architect' | 'door' | 'access') => {
    const [was, left] = [before[part], after[part]];
    if (was === undefined || left === undefined) return `${name}: not on the board.`;
    if (was === 0) return `${name}: reached.`;
    if (left === 0) return `${name}: these cards reach it.`;
    if (left >= FAR) return `${name}: no way there over the free squares.`;
    return `${name}: ${plural(left, 'more room')}${p && hand.length ? ' after these cards' : ''}.`;
  };
  if (chase === 'architect') return [way('The Architect', 'architect')];
  const door = way("Atziri's Chamber", 'door');
  // The chamber is gone after the visit that could reach it, so the door comes first.
  if (after.access === undefined) return [door, `Royal Access Chamber: the Architect has it once killed. ${way('The Architect', 'architect')}`];
  if (after.access === 0) return [door, way('Royal Access Chamber', 'access')];
  return [door, `${way('Royal Access Chamber', 'access')}${after.door ? " Leave it until Atziri's Chamber is reached: it goes when the temple closes." : ''}`];
}

function drawPanel(p: SnakePlan, uses: ToolUse[], looking: boolean): void {
  const now = p.steps.filter((s) => s.card !== undefined);
  if (view === 'cards') {
    content.replaceChildren(tabs(), chaseRow(p), handSection(p, now), ...toolSection(p, uses), cardsSummary(p, looking), footer());
    return;
  }
  const later = p.steps.filter((s) => s.card === undefined);
  content.replaceChildren(
    tabs(),
    chaseRow(p),
    summary(p, looking),
    ...(view === 'plan' ? [handSection(p, now), ...toolSection(p, uses)] : []),
    wanted(later, view === 'plan' ? 'Still needed' : 'Rooms it takes'),
    el('div', 'legend', key('held', 'safe'), key('open', 'can be lost'), key('spare', 'spare'), lockCell(p) !== undefined && !uses.some((u) => u.tool.id === 'lock') && key('lock', 'lock')),
    footer(),
  );
}

/** Nothing to place: the board is left alone. */
function drawEmptyHand(): void {
  plan.replaceChildren();
  drawAtOnce(chaseRow(), handSection(undefined, []));
}

/** A panel that needs no planner. */
function drawAtOnce(...sections: Node[]): void {
  worker?.terminate();
  working = '';
  panel.classList.remove('working');
  content.replaceChildren(tabs(), ...sections, footer());
  document.body.dataset.view = view;
  document.body.dataset.ready = view;
}

// ---------------------------------------------------------------- the Architect's console

/** Marks the Restricted Rooms to take, each on the lit square where it does the most. */
function drawRewards(): void {
  const { grid, board, lit, unsure } = state!;
  const p = planRewards(board, offers.map((o) => o.id), lit, { chase: chased(), blocked: unsure });
  plan.replaceChildren();
  p.steps.forEach((step, n) => {
    plan.append(square({ ...step, role: 'snake' }, cellCentre(grid, step.cell), n + 1));
    const at = offers[step.card]!.at;
    if (at) plan.append(badge(at.x + grid.dx * 1.56, at.y, n + 1));
  });
  drawAtOnce(chaseRow(undefined, rewardLines(p)), rewardSection(p));
}

/** What to know about the Royal Access Chamber, the one card here that isn't loot. */
function rewardLines(p: RewardPlan): string[] {
  const offered = offers.some((o) => o.id === 'access');
  if (!offered) return chased() === 'atziri' ? wayLines() : [];
  if (chased() !== 'atziri') return p.steps.some((s) => s.id === 'access') ? [] : ['The Royal Access Chamber is on offer: chase Atziri to have it placed.'];
  const { door } = toGo(state!.board);
  if (!p.steps.some((s) => s.id === 'access')) {
    return state!.lit.length ? ["Every lit square would open the Royal Access Chamber before Atziri's Chamber is reached, and it would be lost."] : [];
  }
  return door ? [`Connect Atziri's Chamber (${plural(door, 'more room')}) before the Royal Access Chamber. That one is gone after the first visit that can reach it.`] : [];
}

function rewardSection(p: RewardPlan): HTMLElement {
  const { lit, hand: read } = state!;
  const section = el('div', 'section', sectionHead('Place now', 'Fix cards'));
  if (offers.length && !lit.length) section.append(el('p', 'note', 'No square on the board is lit up. If you have a room left to place, pick up a card.'));
  const row = (n: number, number: number | null, note: string) => cardRow(offers[n]!.id, number, note, () => changeOffers(offers.filter((_, i) => i !== n)));
  p.steps.forEach((s, n) => section.append(row(s.card, n + 1, s.rooms === 0 ? 'opens now' : s.rooms >= FAR ? 'no way there yet' : `${plural(s.rooms, 'room')} off`)));
  if (p.steps.length && p.unused.length) section.append(el('p', 'note', 'Leave these:'));
  p.unused.forEach((n) => section.append(row(n, null, '')));
  if (offers.some((o) => o.id === 'reward-unique')) section.append(el('p', 'note', "The Ancient Reliquary Vault's card names its unique. To take that room, remove others with Fix cards."));
  const unknown = handEdited ? 0 : read.unknown.length;
  if (unknown) section.append(el('p', 'note', `${plural(unknown, 'card')} covered or not recognised.`));
  if (picking) section.append(picker(RESTRICTED, (id) => changeOffers([...offers, { id }])));
  return section;
}

function changeOffers(next: typeof offers): void {
  offers = next;
  handEdited = true;
  replan();
}

/** What the cards do for the temple once they're down. */
function cardsSummary(p: SnakePlan, looking: boolean): HTMLElement {
  const before = longestSnake(viewBoard(state!.board, tierCap()));
  const after = afterCards(p);
  const longest = longestSnake(after);
  const losses = expectedLosses(builtRooms(after));
  return el(
    'div',
    'summary section',
    el('p', '', longest > before ? `Longest snake: ${longest} rooms, up from ${before}.` : `Longest snake: ${plural(longest, 'room')}.`),
    el('p', '', closing(losses, after.loose.length)),
    looking && el('p', 'looking', 'Checking for better spots...'),
  );
}

function closing(losses: number, spares: number): string {
  return spares >= losses
    ? `Closing takes about ${plural(losses, 'room')}, and ${spares} loose ones go first.`
    : `Closing takes about ${plural(losses, 'room')} and only ${plural(spares, 'is loose', 'are loose')}, so the snake loses some too.`;
}

/** Rooms on the longest walk from the entrance: how long the longest snake is. */
function longestSnake(on: BoardView): number {
  const rooms = new Map<number, number>([[ENTRANCE, 0]]);
  for (const [a, n] of rooms) {
    for (const b of on.doors[a]!) if (!rooms.has(b)) rooms.set(b, n + (isRoom(on.ids[b] ?? 'path') ? 1 : 0));
  }
  return Math.max(...rooms.values());
}

function summary(p: SnakePlan, looking: boolean): HTMLElement {
  const built = builtRooms(p.view);
  const snake = longestSnake(p.view);
  const held = p.anchored.length;
  const boss = [p.view.architect && 'the Architect', p.view.atziri && 'Atziri'].filter(Boolean).join(' or ');
  const lines: string[] = [];
  if (view === 'fresh') lines.push('A temple to work towards if you let the old rooms go. The Architect stays where they are.');
  if (held && boss) lines.push(`${plural(held, 'room')} can't be cut off: they sit between the entrance and ${boss}.`);
  lines.push(closing(p.losses, p.view.loose.length));
  const lock = lockCell(p);
  if (lock !== undefined) lines.push(`A Juatalotli's Medallion on the last ${tileName(p.view.ids[lock]!)} keeps the end of the snake.`);
  const now = builtRooms(viewBoard(state!.board, tierCap()));
  return el(
    'div',
    'summary',
    el('div', 'big', el('b', '', String(snake)), ' rooms in the longest snake'),
    el('div', 'of', view === 'plan' ? `${built} rooms in all, up from ${now} now` : `${built} rooms in all`),
    ...lines.map((line) => el('p', '', line)),
    looking && el('p', 'looking', 'Looking for a longer one...'),
  );
}

function handSection(p: SnakePlan | undefined, now: PlanStep[]): HTMLElement {
  const section = el('div', 'section', sectionHead('Place now', hand.length ? 'Fix cards' : 'Add cards'));
  if (!hand.length && !picking) {
    section.append(el('p', 'note', view === 'cards' ? 'No room cards on screen. Once you have some, their best squares show on the board.' : 'No room cards on screen.'));
  }
  const row = (n: number, number: number | null, spare = false) => {
    const { card } = hand[n]!;
    const note = card.medallion ? (number ? 'medallion' : 'keep for later') : spare ? 'spare' : number ? '' : 'no good spot';
    return cardRow(card.id, number, note, () => changeHand(hand.filter((_, i) => i !== n)), card.medallion);
  };
  now.forEach((s, n) => section.append(row(s.card!, n + 1, s.role === 'spare')));
  p?.unused.forEach((n) => section.append(row(n, null)));
  const unknown = handEdited ? 0 : state!.hand.unknown.length;
  if (unknown) section.append(el('p', 'note', `${plural(unknown, 'card')} covered or not recognised.`));
  if (picking) section.append(picker(DEALT, (id) => changeHand([...hand, { card: { id } }])));
  return section;
}

/** A list of cards' title, with the button that puts them right. */
function sectionHead(title: string, edit: string): HTMLElement {
  const toggle = button('link-button', () => {
    picking = !picking;
    replan();
  }, picking ? 'Done' : edit);
  return el('div', 'section-head', el('span', '', title), toggle);
}

function cardRow(id: TileId, number: number | null, note: string, remove: () => void, medallion = false): HTMLElement {
  return el(
    'div',
    `card ${number ? '' : 'keep'}`.trim(),
    number ? el('span', `number${medallion ? ' tool' : ''}`, String(number)) : null,
    icon(id),
    el('span', 'card-name', tileName(id)),
    note && el('span', 'keep-note', note),
    picking ? button('remove', remove, '×') : null,
  );
}

function picker<Id extends TileId>(ids: readonly Id[], add: (id: Id) => void): HTMLElement {
  return el(
    'div',
    'picker',
    ...ids.map((id) => {
      const b = button('pick', () => add(id), icon(id));
      b.title = `Add ${tileName(id)}`;
      b.setAttribute('aria-label', b.title);
      return b;
    }),
  );
}

function changeHand(held: Held[]): void {
  hand = held;
  handEdited = true;
  replan();
}

/** The medallions that don't add a room: which room each goes on, or when to use it. */
function toolSection(p: SnakePlan, uses: ToolUse[]): HTMLElement[] {
  if (!tools.length) return [];
  const view = afterCards(p);
  const row = (tool: MedallionSpot, use?: ToolUse) => {
    const art = el('img', 'medallion-art');
    art.alt = '';
    art.src = medallionIcon(tool.id);
    art.addEventListener('error', () => art.remove());
    const line = el('div', `card ${use ? '' : 'keep'}`.trim(), use ? el('span', 'number tool', String(use.number)) : null, art, el('span', 'card-does', advice(tool.id, p, view, use)));
    line.title = `${MEDALLIONS[tool.id].name}: ${MEDALLIONS[tool.id].does}`;
    return line;
  };
  const idle = tools.filter((t) => !uses.some((u) => u.tool === t));
  return [el('div', 'section', el('div', 'section-head', el('span', '', 'Then use')), ...uses.map((u) => row(u.tool, u)), ...idle.map((t) => row(t)))];
}

const TIERS = ['', 'I', 'II', 'III', 'IV'];
function advice(id: MedallionId, p: SnakePlan, on: BoardView, use?: ToolUse): string {
  if (use) {
    const room = tileName(on.ids[use.cell]!);
    return id === 'lock' ? `Lock the ${room}` : `Raise the ${room} to ${TIERS[Math.min(4, on.tiers[use.cell]! + 1)]}`;
  }
  if (id === 'reroll-cards') {
    const left = p.unused.filter((n) => !hand[n]!.card.medallion).length;
    return left ? `Reroll the ${plural(left, 'card')} left over` : 'Keep the card reroll: every card fits';
  }
  if (id === 'tier' || id === 'lock') return `${MEDALLIONS[id].does}: keep for now`;
  return MEDALLIONS[id].does;
}

/** The rooms still to come, by kind. */
function wanted(later: PlanStep[], title: string): HTMLElement {
  const count = new Map<TileId, number>();
  for (const s of later) count.set(s.id, (count.get(s.id) ?? 0) + 1);
  const rows = [...count].sort((a, b) => b[1] - a[1]).map(([id, n]) => el('div', 'want', icon(id), el('span', 'card-name', tileName(id)), el('b', '', `×${n}`)));
  return el('div', 'section', el('div', 'section-head', el('span', '', title)), rows.length ? el('div', 'wants', ...rows) : el('p', 'note', 'Nothing more fits.'));
}

function key(cls: string, text: string): HTMLElement {
  return el('span', 'key', el('i', cls), text);
}

function footer(): HTMLElement {
  const four = el('input');
  four.type = 'checkbox';
  four.checked = tierCap() === 4;
  four.addEventListener('change', () => {
    localStorage.setItem(CAP_KEY, four.checked ? '1' : '0');
    replan();
  });
  // A tier IV room on the board answers it.
  const known = state!.board.some((t) => t?.tier === 4);
  return el(
    'div',
    'foot',
    !known && el('label', '', four, 'Tier IV rooms (Transcendent Progress)'),
    el('div', 'foot-row', button('panel-button', () => api.reread(), 'Read again'), el('span', 'hint', `Updates as you place rooms. ${state!.hotkey} or Esc closes.`)),
  );
}

// ---------------------------------------------------------------- the panel's place

/** The panel is laid out for a 1440 high display. Its place is the empty corner between the cards and the board. */
let zoom = 1;
function placePanel(): void {
  zoom = Math.min(1.6, Math.max(0.75, innerHeight / 1440));
  panel.style.zoom = String(zoom);
  let place = { x: 0.35, y: 0.008 };
  try {
    place = { ...place, ...(JSON.parse(localStorage.getItem(PLACE_KEY) ?? '{}') as object) };
  } catch {
    // The usual place.
  }
  movePanel(place.x * innerHeight, place.y * innerHeight);
}

/** Kept on the screen, title bar and all. */
function movePanel(x: number, y: number): void {
  const left = Math.min(Math.max(0, x), innerWidth - panel.offsetWidth * zoom);
  const top = Math.min(Math.max(0, y), innerHeight - 60);
  panel.style.left = `${left / zoom}px`;
  panel.style.top = `${top / zoom}px`;
  panel.style.maxHeight = `${(innerHeight - top - 8) / zoom}px`;
  tellPlace();
}

let held = false;
/** Main lets clicks through to the game everywhere but on the panel. */
function tellPlace(): void {
  const { x, y, width, height } = panel.getBoundingClientRect();
  api.panel({ x, y, width, height }, held);
}
new ResizeObserver(tellPlace).observe(panel);

titlebar.addEventListener('pointerdown', (e) => {
  if ((e.target as Element).closest('button')) return;
  titlebar.setPointerCapture(e.pointerId);
  held = true;
  tellPlace();
  const box = panel.getBoundingClientRect();
  const off = { x: e.clientX - box.left, y: e.clientY - box.top };
  const move = (m: PointerEvent) => movePanel(m.clientX - off.x, m.clientY - off.y);
  titlebar.addEventListener('pointermove', move);
  titlebar.addEventListener(
    'lostpointercapture',
    () => {
      titlebar.removeEventListener('pointermove', move);
      held = false;
      tellPlace();
      const now = panel.getBoundingClientRect();
      localStorage.setItem(PLACE_KEY, JSON.stringify({ x: now.left / innerHeight, y: now.top / innerHeight }));
    },
    { once: true },
  );
});

document.getElementById('close')!.addEventListener('click', () => api.close());
window.addEventListener('resize', placePanel);

api.onState((next) => {
  const was = state && { board: state.board, hand: hand.map((h) => h.card), plan: plans.get(JSON.stringify(job('cards')))?.plan };
  state = next;
  hand = [
    ...next.hand.cards.map(({ card, x, y }) => ({ card, at: { x, y } })),
    ...next.medallions.flatMap(({ room, x, y }) => (room ? [{ card: { id: room, medallion: true }, at: { x, y } }] : [])),
  ];
  tools = next.medallions.filter((m) => !m.room);
  offers = next.hand.cards.length ? [] : next.hand.rewards.map(({ id, x, y }) => ({ id, at: { x, y } }));
  handEdited = false;
  picking = false;
  if (was?.plan) follow(was.plan, was);
  // The old marks would sit on what was just placed.
  plan.replaceChildren();
  placePanel();
  replan();
});

/** Keeps to the plan while the player follows it: the cards left stay on their squares, and their numbers move up. */
function follow(p: SnakePlan, was: { board: (Tile | null)[]; hand: Card[] }): void {
  const now = job('cards');
  const next = followPlan(p, was, now, tierCap());
  if (next) plans.set(JSON.stringify(now), { plan: next, done: true });
}
