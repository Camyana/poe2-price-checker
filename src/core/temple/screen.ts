/**
 * Reads the Temple Console off a screenshot: which room is on each square of
 * the board, its tier, the doorways between them, the room cards in hand and
 * the medallions.
 *
 * There is nothing to OCR on the board, so it is read by looking: the game's
 * own room icons (room-icons.json: poe2db's copies of them as 26 x 26
 * brightness, 0 where they are see-through) are matched against the middle of
 * each square; cards and medallions show a room's icon at the same size.
 * Only brightness is compared, because the game draws rooms it
 * can't reach in grey. Every place and size follows the display's height
 * (measured at 2560 x 1440, Dec 23 2026); the grid is then shifted to where
 * the icons really are.
 */
import { CELLS, colOf, ENTRANCE, rowOf, type Tile } from './board';
import type { MedallionId } from './medallions';
import icons from './room-icons.json';
import { isRestricted, isRoom, type RestrictedId, type RoomId, type TileId } from './rooms';
import type { Card } from './snake';

/** Pixels as Electron's nativeImage.toBitmap gives them (blue, green, red, alpha). */
export interface Bitmap {
  data: Uint8Array;
  width: number;
  height: number;
}

/** The board on the screenshot: the middle of its middle square, and the step along a row (dx right, dy down). */
export interface BoardGrid {
  x: number;
  y: number;
  dx: number;
  dy: number;
}

export interface CellRead {
  tile: Tile | null;
  /** How well the icon matched, 0 to 1, and the runner-up. */
  match: number;
  next?: { id: string; match: number };
  /** Sides that lead into a neighbour as drawn, in SIDES order. */
  sides: [boolean, boolean, boolean, boolean];
}

export interface TempleRead {
  grid: BoardGrid;
  cells: CellRead[];
  board: (Tile | null)[];
  /** Squares with something on them that no icon matched. */
  unsure: number[];
  /** Empty squares the game lights up green: where the card picked up can go. */
  lit: number[];
}

/** Shares of the display's height. */
const GRID = { y: 0.48125, dx: 0.04808, dy: 0.0412 };
/** The board's middle is a hair left of the display's. */
const CENTRE_X = -0.0007;
const ICON = 0.0361;
/**
 * On a real console every icon matched at 0.82 or more (at 1080p, 1440p and
 * 2160p) and no empty square or Path above 0.36. Anything at all on screen
 * can get further: twelve other pictures of the game got to 0.66.
 */
const MATCH = 0.72;
const UNSURE = 0.5;
/** A match this good on the spot is the icon: no need to look for a better one around it. */
const CERTAIN = 0.8;
/** Icons to line the grid up on. */
const ALIGN_ON = 7;

const SIDE_STEPS: readonly (readonly [number, number])[] = [
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

interface Ref<Id extends string> {
  id: Id;
  /** Points of the icon that count, and their brightness with the mean taken off, unit length. */
  points: Uint16Array;
  values: Float32Array;
}
const SIZE = icons.size;
function unpack<Id extends string>(packed: Record<string, string>): Ref<Id>[] {
  return Object.entries(packed).map(([id, text]) => {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const points: number[] = [];
    // The tier number covers the lower right corner.
    bytes.forEach((v, n) => {
      if (v && !(n % SIZE > SIZE * 0.6 && Math.floor(n / SIZE) > SIZE * 0.6)) points.push(n);
    });
    const mean = points.reduce((sum, n) => sum + bytes[n]!, 0) / points.length;
    const length = Math.sqrt(points.reduce((sum, n) => sum + (bytes[n]! - mean) ** 2, 0));
    return { id: id as Id, points: Uint16Array.from(points), values: Float32Array.from(points, (n) => (bytes[n]! - mean) / length) };
  });
}
let rooms: Ref<TileId>[] | undefined;
const roomRefs = () => (rooms ??= unpack<TileId>(icons.icons));
let medallions: Ref<TileId | MedallionId>[] | undefined;
/** What a medallion can show: one of the rooms, or the middle of one of the others' art. */
const medallionRefs = () => (medallions ??= [...roomRefs().filter((r) => isRoom(r.id)), ...unpack<MedallionId>(icons.medallions)]);

export function readTemple(shot: Bitmap): TempleRead {
  const h = shot.height;
  let grid: BoardGrid = { x: shot.width / 2 + CENTRE_X * h, y: GRID.y * h, dx: GRID.dx * h, dy: GRID.dy * h };
  // Where the icons really sit, from the first few that match fairly well a little off the mark.
  const found: { x: number; y: number }[] = [];
  for (let i = 0; i < CELLS && found.length < ALIGN_ON; i++) {
    const icon = findIcon(shot, ...cellCentre(grid, i), ICON * h, 10, roomRefs(), true);
    if (icon && icon.match > MATCH * 0.8) found.push(icon);
  }
  if (found.length >= 3) grid = { ...grid, x: grid.x + median(found.map((f) => f.x)), y: grid.y + median(found.map((f) => f.y)) };
  const cells = Array.from({ length: CELLS }, (_, i) => readCell(shot, grid, i));
  const board = cells.map((c) => c.tile);
  return { grid, cells, board, unsure: cells.flatMap((c, i) => (!c.tile && c.match >= UNSURE ? [i] : [])), lit: litSquares(shot, grid, board) };
}

/**
 * Reads a board again that has been read before, for what can have changed
 * while the console is open: rooms on empty squares, and other rooms' kinds
 * and tiers. Nothing leaves the board meanwhile, so a square that can't be
 * read any more has the pointer or a tooltip over it, and keeps its room.
 */
export function rereadBoard(shot: Bitmap, grid: BoardGrid, before: readonly (Tile | null)[]): { board: (Tile | null)[]; unsure: number[]; lit: number[] } {
  const unsure: number[] = [];
  const board = before.map((was, i) => {
    if (was && !isRoom(was.id)) return was;
    const { tile, match } = readCell(shot, grid, i);
    if (tile && !(was && tile.id === 'path')) return tile;
    if (!was && match >= UNSURE) unsure.push(i);
    return was;
  });
  return { board, unsure, lit: litSquares(shot, grid, board) };
}

/**
 * The empty squares that glow green, brightest along their edges. Measured on
 * two consoles: green is 20 to 70 over blue there, and no more than 1 on any
 * other empty square.
 */
function litSquares(shot: Bitmap, grid: BoardGrid, board: readonly (Tile | null)[]): number[] {
  return board.flatMap((tile, i) => {
    if (tile) return [];
    const [x, y] = cellCentre(grid, i);
    let [n, overBlue, overRed] = [0, 0, 0];
    for (const [sx, sy] of SIDE_STEPS) {
      for (let along = 0.2; along <= 0.81; along += 0.1) {
        for (const out of [0.75, 0.8, 0.85]) {
          const [px, py] = [Math.round(x + sx * grid.dx * out * along), Math.round(y + sy * grid.dy * out * (1 - along))];
          if (px < 0 || py < 0 || px >= shot.width || py >= shot.height) continue;
          const at = (py * shot.width + px) * 4;
          overBlue += shot.data[at + 1]! - shot.data[at]!;
          overRed += shot.data[at + 1]! - shot.data[at + 2]!;
          n++;
        }
      }
    }
    return n && overBlue / n > LIT && overRed > 0 ? [i] : [];
  });
}
const LIT = 10;

export function cellCentre(grid: BoardGrid, cell: number): [number, number] {
  const [c, r] = [colOf(cell), rowOf(cell)];
  return [grid.x + (c - r) * grid.dx, grid.y + (c + r - 8) * grid.dy];
}

/** The part of the screen the board takes up, in pixels. */
export function boardArea(grid: BoardGrid): Area {
  const [w, h] = [Math.ceil(grid.dx * 9), Math.ceil(grid.dy * 9)];
  return { x: Math.round(grid.x) - w, y: Math.round(grid.y) - h, width: 2 * w, height: 2 * h };
}

function readCell(shot: Bitmap, grid: BoardGrid, cell: number): CellRead {
  const [x, y] = cellCentre(grid, cell);
  const scale = grid.dy / GRID.dy;
  const sides = SIDE_STEPS.map(([sx, sy]) => sideOpen(shot, x, y, sx * grid.dx, sy * grid.dy)) as CellRead['sides'];
  const icon = findIcon(shot, x, y, ICON * scale, 3, roomRefs());
  if (icon && icon.match >= MATCH) {
    const id = icon.id;
    const tile: Tile = { id };
    if (isRoom(id)) {
      const { tier, raised } = readTier(shot, x, y, scale / 1440);
      tile.tier = tier;
      if (raised) tile.raised = true;
    }
    return { tile, match: icon.match, next: icon.next, sides };
  }
  // A Path is bare floor, lit a little brighter than the empty squares, with at least one way out.
  const { mean, spread } = patch(shot, x, y, 0.0065 * scale);
  if (cell === ENTRANCE || (mean > 19 && spread < 22 && sides.some(Boolean))) {
    return { tile: { id: 'path', sides: pathSides(shot, x, y, grid, BOARD_EDGE) }, match: icon?.match ?? 0, sides };
  }
  return { tile: null, match: icon?.match ?? 0, ...(icon?.next ? { next: icon.next } : {}), sides };
}

function light(shot: Bitmap, x: number, y: number): number {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= shot.width || py >= shot.height) return 0;
  const n = (py * shot.width + px) * 4;
  return 0.114 * shot.data[n]! + 0.587 * shot.data[n + 1]! + 0.299 * shot.data[n + 2]!;
}

function patch(shot: Bitmap, x: number, y: number, reach: number): { mean: number; spread: number } {
  let sum = 0;
  let squares = 0;
  let n = 0;
  const step = Math.max(1, reach / 6);
  for (let v = -reach; v <= reach; v += step) {
    for (let u = -reach; u <= reach; u += step) {
      const a = light(shot, x + u, y + v);
      sum += a;
      squares += a * a;
      n++;
    }
  }
  const mean = sum / n;
  return { mean, spread: Math.sqrt(Math.max(0, squares / n - mean * mean)) };
}

/**
 * Whether a doorway leads into the next square on one side. A closed side has a bright gold
 * edge and then the near-black gap between squares; an open one is floor all the way.
 */
function sideOpen(shot: Bitmap, x: number, y: number, dx: number, dy: number): boolean {
  // Short of the edge the tier number or the icon can be in the way.
  let darkest = 255;
  for (let t = 0.44; t <= 0.561; t += 0.02) {
    const across = [-0.05, -0.025, 0, 0.025, 0.05].map((u) => light(shot, x + dx * (t + u), y + dy * (t - u)));
    darkest = Math.min(darkest, median(across));
  }
  return darkest > 15;
}

/**
 * The icon that matches best around a point: which, how well, and how far off
 * the point it sat. Most are settled by one look on the spot; `exact` looks
 * for the best place whatever that finds.
 */
function findIcon<Id extends string>(shot: Bitmap, x: number, y: number, size: number, reach: number, refs: readonly Ref<Id>[], exact = false): { id: Id; match: number; x: number; y: number; next?: { id: string; match: number } } | undefined {
  // Empty squares are flat and dark: nothing to match.
  if (patch(shot, x, y, size * 0.3).spread < 5) return undefined;
  const unit = shot.height / 1440;
  let best: { id: Id; match: number; x: number; y: number } | undefined;
  const top = new Map<Id, number>();
  const look = (ox: number, oy: number) => {
    const pixels = sampleIcon(shot, x + ox, y + oy, size);
    for (const ref of refs) {
      const m = compare(pixels, ref);
      if (m > (top.get(ref.id) ?? 0)) top.set(ref.id, m);
      if (!best || m > best.match) best = { id: ref.id, match: m, x: ox, y: oy };
    }
  };
  if (!exact) look(0, 0);
  if (!best || best.match < CERTAIN) {
    for (let oy = -reach; oy <= reach; oy += 2) for (let ox = -reach; ox <= reach; ox += 2) look(ox * unit, oy * unit);
    const near = best!;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (ox || oy) look(near.x + ox * unit, near.y + oy * unit);
  }
  const next = [...top].filter(([id]) => id !== best!.id).sort((a, b) => b[1] - a[1])[0];
  return { ...best!, ...(next ? { next: { id: next[0], match: next[1] } } : {}) };
}

/** A card in the player's hand, and where its middle is on the screenshot. */
export interface HandCard {
  card: Card;
  x: number;
  y: number;
}

export interface HandRead {
  /** Top to bottom. */
  cards: HandCard[];
  /** The Restricted Rooms on offer at the Architect's console (rewards.ts), top to bottom. */
  rewards: { id: RestrictedId; x: number; y: number }[];
  /** Cards seen that no icon matched (the red Sacrifice card, or one not known here). */
  unknown: { x: number; y: number }[];
}

/**
 * Where the dealt cards stack (shares of the display's height, x from its left
 * edge): one column left of the board, centred on `y` however many there are.
 * Each sits in a bronze diamond a little bigger than a square of the board.
 */
const HAND = { x: 0.2618, y: 0.4845, gap: 0.1, most: 9, frame: { dx: 0.0528, dy: 0.0458 } };

/** Reads the room cards beside the board. */
export function readHand(shot: Bitmap, grid: BoardGrid): HandRead {
  const h = shot.height;
  const x = HAND.x * h;
  const read: HandRead = { cards: [], rewards: [], unknown: [] };
  for (const { y, seen } of cardPlaces(shot)) {
    if (!seen) {
      read.unknown.push({ x, y });
      continue;
    }
    const icon = findIcon(shot, x, y, ICON * h, 4, roomRefs());
    if (icon && icon.match >= MATCH && isRoom(icon.id)) read.cards.push({ card: { id: icon.id }, x, y });
    else if (icon && icon.match >= MATCH && isRestricted(icon.id)) read.rewards.push({ id: icon.id, x, y });
    // Bare floor inside the frame is a Path; anything else is a card not known here.
    else if (patch(shot, x, y, 0.0065 * h).spread < 22) read.cards.push({ card: { id: 'path', sides: pathSides(shot, x, y, grid, CARD_EDGE) }, x, y });
    else read.unknown.push({ x, y });
  }
  return read;
}

/**
 * The centred stack that takes in the most card frames, and no more places
 * than it needs. One without a frame (`seen`) is a card under something: the
 * tooltip of a room the pointer is on covers a few.
 */
function cardPlaces(shot: Bitmap): { y: number; seen: boolean }[] {
  const h = shot.height;
  let best: { y: number; seen: boolean }[] = [];
  let most = 0;
  for (let n = 1; n <= HAND.most; n++) {
    const places = Array.from({ length: n }, (_, i) => (HAND.y + (i - (n - 1) / 2) * HAND.gap) * h).map((y) => ({ y, seen: framed(shot, HAND.x * h, y) }));
    const seen = places.filter((p) => p.seen).length;
    if (seen > most && seen >= n / 2) [best, most] = [places, seen];
  }
  return best;
}

/** Whether a card's frame runs round this point: bronze, or glowing gold on the card picked up. */
function framed(shot: Bitmap, x: number, y: number): boolean {
  const { dx, dy } = HAND.frame;
  const h = shot.height;
  return SIDE_STEPS.every(([sx, sy]) => {
    let on = 0;
    // Points along the side, each a short walk across it.
    for (let k = 0.15; k <= 0.86; k += 0.1) {
      for (let t = 0.92; t <= 1.08; t += 0.01) {
        if (!isGold(shot, x + sx * dx * h * k * t, y + sy * dy * h * (1 - k) * t)) continue;
        on++;
        break;
      }
    }
    return on >= 6;
  });
}

function isGold(shot: Bitmap, x: number, y: number): boolean {
  const n = (Math.round(y) * shot.width + Math.round(x)) * 4;
  const [b, g, r] = [shot.data[n] ?? 0, shot.data[n + 1] ?? 0, shot.data[n + 2] ?? 0];
  return r > 70 && r >= g && r - b > 22 && g > r * 0.62;
}

/** A medallion the player holds, and where the middle of its picture is on the screenshot. */
export interface MedallionSpot {
  id: MedallionId;
  /** The room a Uromoti's Medallion adds. */
  room?: RoomId;
  x: number;
  y: number;
}

/**
 * Where medallions lie (shares of the display's height, x from its right
 * edge): columns of three beside the board, the rightmost filled first. Seen
 * with four of six; the half steps are for a column that centres on fewer.
 */
const TRAY = { columns: [0.0556, 0.1556], rows: [0.5076, 0.5576, 0.6076, 0.6576, 0.7076] };

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The parts of the screen where cards and medallions lie, in pixels: when a
 * room is placed the rest of the cards close up, so these change with every
 * card and medallion used. The planner keeps its own marks out of the middle
 * of them, so they can be read with the plan still up.
 */
export function handAreas(width: number, height: number): Area[] {
  const area = (left: number, right: number, top: number, bottom: number) => ({
    x: Math.round(left),
    y: Math.round(top * height),
    width: Math.round(right - left),
    height: Math.round((bottom - top) * height),
  });
  return [area((HAND.x - 0.055) * height, (HAND.x + 0.055) * height, 0.05, 0.87), area(width - 0.2 * height, width, 0.455, 0.765)];
}

/** Reads the player's medallions: down the rightmost column, then the next. */
export function readMedallions(shot: Bitmap): MedallionSpot[] {
  const h = shot.height;
  const found: MedallionSpot[] = [];
  for (const right of TRAY.columns) {
    for (const row of TRAY.rows) {
      const [x, y] = [shot.width - right * h, row * h];
      const icon = findIcon(shot, x, y, ICON * h, 4, medallionRefs());
      if (!icon || icon.match < MATCH) continue;
      found.push(isMedallionRoom(icon.id) ? { id: 'room', room: icon.id, x, y } : { id: icon.id as MedallionId, x, y });
    }
  }
  return found;
}
const isMedallionRoom = (id: TileId | MedallionId): id is RoomId => id in icons.icons;

/** How far out a Path's closed sides are drawn, in steps to the next square: on the board, and on a card. */
const BOARD_EDGE = [0.3, 0.55] as const;
const CARD_EDGE = [0.14, 0.27] as const;

/** The sides a Path opens on, whether anything is there yet or not. */
function pathSides(shot: Bitmap, x: number, y: number, grid: BoardGrid, edge: readonly [number, number]): [boolean, boolean, boolean, boolean] {
  return SIDE_STEPS.map(([sx, sy]) => !edgeOn(shot, x, y, sx * grid.dx, sy * grid.dy, edge)) as [boolean, boolean, boolean, boolean];
}

/** Whether the gold edge runs across the middle of one side, so there is no doorway there. */
function edgeOn(shot: Bitmap, x: number, y: number, dx: number, dy: number, [from, to]: readonly [number, number]): boolean {
  for (let t = from; t <= to; t += 0.01) {
    const across = [-0.06, -0.03, 0, 0.03, 0.06].filter((u) => isGold(shot, x + dx * (t + u), y + dy * (t - u)));
    if (across.length >= 3) return true;
  }
  return false;
}

const pixels = new Float32Array(SIZE * SIZE);
function sampleIcon(shot: Bitmap, x: number, y: number, size: number): Float32Array {
  const step = size / SIZE;
  const [left, top] = [x - size / 2 + step / 2, y - size / 2 + step / 2];
  const off = step / 4;
  for (let r = 0, n = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++, n++) {
      const [px, py] = [left + c * step - 0.5, top + r * step - 0.5];
      pixels[n] = (light(shot, px - off, py - off) + light(shot, px + off, py - off) + light(shot, px - off, py + off) + light(shot, px + off, py + off)) / 4;
    }
  }
  return pixels;
}

function compare(pixels: Float32Array, ref: Ref<string>): number {
  let sum = 0;
  let squares = 0;
  let dot = 0;
  const n = ref.points.length;
  for (let k = 0; k < n; k++) {
    const v = pixels[ref.points[k]!]!;
    sum += v;
    squares += v * v;
    dot += v * ref.values[k]!;
  }
  const spread = Math.sqrt(Math.max(0, squares - (sum * sum) / n));
  return spread < 1 ? 0 : dot / spread;
}

/**
 * The tier number beside the icon: II, III or IV in pale yellow, or green when
 * a medallion raised it; tier 1 has none. Its strokes are counted along lines
 * through it; a V's two lean together towards the foot.
 */
function readTier(shot: Bitmap, x: number, y: number, unit: number): { tier: number; raised: boolean } {
  const u = (n: number) => n * unit;
  const ink = (px: number, py: number) => {
    const n = (Math.round(py) * shot.width + Math.round(px)) * 4;
    const [b, g, r] = [shot.data[n] ?? 0, shot.data[n + 1] ?? 0, shot.data[n + 2] ?? 0];
    return g > 120 && g >= r - 8 && g - b > 14 ? (g - r > 21 ? 2 : 1) : 0;
  };
  let green = 0;
  let yellow = 0;
  /** Where the strokes are along a line `dy` below the middle. */
  const strokes = (dy: number): number[] => {
    const middles: number[] = [];
    let from = -1;
    for (let k = 9; k <= 37; k += 0.5) {
      const v = k < 37 ? ink(x + u(k), y + u(dy)) : 0;
      if (v === 2) green++;
      if (v === 1) yellow++;
      if (v && from < 0) from = k;
      if (!v && from >= 0) {
        middles.push((from + k) / 2);
        from = -1;
      }
    }
    return middles;
  };
  const [upper, lower] = [strokes(14.5), strokes(22)];
  const count = median([13.5, 14.5, 15.5].map((dy) => strokes(dy).length));
  // The two halves of a V close in on each other towards the foot.
  const closing = upper.length === 3 && (lower.length < 3 || lower[2]! - lower[1]! < (upper[2]! - upper[1]!) * 0.7);
  const tier = count >= 3 ? (closing ? 4 : 3) : count === 2 ? 2 : 1;
  return { tier, raised: tier > 1 && green > yellow };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Whether a read looks like a temple at all: at least two rooms on its board. */
export function looksLikeTemple(read: TempleRead): boolean {
  return read.board.filter((t) => t && t.id !== 'path').length >= 2;
}
