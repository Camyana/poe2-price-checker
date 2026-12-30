/**
 * Pictures of the Temple Console for the tests (temple.test.ts,
 * e2e/temple.spec.ts): the fixtures as the app gets a screenshot, and the
 * same pictures after a card or medallion has been used, put together from
 * their own pixels.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { cellCentre, readTemple, type Bitmap } from '../src/core/temple/screen';

const fixture = (name: string) => join(__dirname, 'fixtures/temple', name);
/** A real console with no cards dealt (Dec 23 2026, 1920 x 1080), all but its board blacked out. */
export const BOARD_PNG = fixture('board.png');
/** The same temple later that day with five cards dealt, the first picked up, and four medallions; all else blacked out. */
export const HAND_PNG = fixture('hand.png');
/** The Architect's console (Dec 28 2026): six Restricted Rooms on offer, the first picked up, for three lit squares, and six medallions. */
export const REWARDS_PNG = fixture('rewards.png');

/** An 8 bit RGB PNG as Electron's toBitmap gives it. */
export function readPng(file: string): Bitmap {
  const png = readFileSync(file);
  const chunks: Buffer[] = [];
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  for (let p = 8; p < png.length; p += 12 + png.readUInt32BE(p)) {
    if (png.toString('latin1', p + 4, p + 8) === 'IDAT') chunks.push(png.subarray(p + 8, p + 8 + png.readUInt32BE(p)));
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 3;
  const rgb = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const [a, b, c] = [x >= 3 ? rgb[y * stride + x - 3]! : 0, y ? rgb[(y - 1) * stride + x]! : 0, x >= 3 && y ? rgb[(y - 1) * stride + x - 3]! : 0];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      const guess = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]!;
      rgb[y * stride + x] = raw[y * (stride + 1) + 1 + x]! + guess;
    }
  }
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) data.set([rgb[i * 3 + 2]!, rgb[i * 3 + 1]!, rgb[i * 3]!], i * 4);
  return { data, width, height };
}

/** A bitmap as an 8 bit RGB PNG. */
export function writePng({ data, width, height }: Bitmap): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = y * (width * 3 + 1) + 1 + x * 3;
      [raw[to], raw[to + 1], raw[to + 2]] = [data[from + 2]!, data[from + 1]!, data[from]!];
    }
  }
  const chunk = (type: string, body: Buffer) => {
    const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(body.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Card places on the 1080 high fixture, for a hand of `n`. */
const cardY = (n: number, i: number) => Math.round((0.4845 + (i - (n - 1) / 2) * 0.1) * 1080);
const CARD_X = Math.round(0.2618 * 1080);
/** A card's frame, half its width and height. */
const CARD = { w: 64, h: 54 };

/** Copies the part of a picture around one point to another, black where `keep` says no. */
function paste(from: Bitmap, [fx, fy]: [number, number], to: Bitmap, [tx, ty]: [number, number], w: number, h: number, keep = (_u: number, _v: number) => true): void {
  for (let v = -h; v <= h; v++) {
    for (let u = -w; u <= w; u++) {
      if (!keep(u, v)) continue;
      const a = ((fy + v) * from.width + fx + u) * 4;
      to.data.set(from.data.subarray(a, a + 4), ((ty + v) * to.width + tx + u) * 4);
    }
  }
}

/** The hand fixture with only these of its five cards dealt (0 the top one), stacked as the game stacks that many; the rewards one has six. */
export function dealt(shot: Bitmap, cards: readonly number[], of = 5): Bitmap {
  const next = { ...shot, data: shot.data.slice() };
  const blank = { ...shot, data: new Uint8Array(shot.data.length) };
  const middle: [number, number] = [CARD_X, cardY(1, 0)];
  paste(blank, middle, next, middle, CARD.w, 330);
  const inFrame = (u: number, v: number) => Math.abs(u) / CARD.w + Math.abs(v) / CARD.h <= 1;
  cards.forEach((card, i) => paste(shot, [CARD_X, cardY(of, card)], next, [CARD_X, cardY(cards.length, i)], CARD.w, CARD.h, inFrame));
  return next;
}

/** The hand fixture with something dark over this part of it (shares of its height): no medallions, a tooltip. */
export function covered(shot: Bitmap, { left, right, top, bottom }: { left: number; right: number; top: number; bottom: number }): Bitmap {
  const next = { ...shot, data: shot.data.slice() };
  const h = shot.height;
  for (let y = Math.round(top * h); y < bottom * h; y++) next.data.fill(12, (y * shot.width + Math.round(left * h)) * 4, (y * shot.width + Math.round(right * h)) * 4);
  return next;
}
/** Where the medallions are on it. */
export const MEDALLIONS = { left: 16 / 9 - 0.21, right: 16 / 9, top: 0.45, bottom: 0.77 };

/** The same with a room on another square, copied from the one on `from`. */
export function built(shot: Bitmap, on: number, from: number): Bitmap {
  const next = { ...shot, data: shot.data.slice() };
  const { grid } = readTemple(shot);
  const middle = (cell: number) => cellCentre(grid, cell).map(Math.round) as [number, number];
  const [w, h] = [Math.floor(grid.dx * 0.97), Math.floor(grid.dy * 0.97)];
  paste(shot, middle(from), next, middle(on), w, h, (u, v) => Math.abs(u) / w + Math.abs(v) / h <= 1);
  return next;
}
