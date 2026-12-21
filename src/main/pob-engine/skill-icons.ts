/**
 * Skill gem icons from the Path of Building install on this PC: PoB ships the
 * game's round skill icons as one texture array (Data/Skills/gem-icons_64_64_BC1.dds.zst,
 * zstd-compressed DDS, BC1) and names each layer in Data/Skills/SkillAssets.lua.
 * Compare shows them the way the game's skill panel does. Only the layers asked
 * for are decoded, each once, as small PNG data: URLs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync, zstdDecompressSync } from 'node:zlib';

const SHEET = 'gem-icons_64_64_BC1.dds.zst';

/** The layer numbers SkillAssets.lua gives the sheet's icons, by their art path ("Art/2DArt/SkillIcons/RangerGasCloudSkill.dds"). */
export function sheetLayers(assetsLua: string, sheet = SHEET): Map<string, number> {
  const out = new Map<string, number>();
  const start = assetsLua.indexOf(`["${sheet}"]`);
  if (start < 0) return out;
  const open = assetsLua.indexOf('{', start);
  const close = assetsLua.indexOf('}', open);
  if (open < 0 || close < 0) return out;
  for (const m of assetsLua.slice(open + 1, close).matchAll(/\["([^"]+)"\]\s*=\s*(\d+)/g)) out.set(m[1]!, Number(m[2]));
  return out;
}

interface Sheet {
  width: number;
  height: number;
  layers: number;
  /** Bytes from one layer to the next (the layer's whole mip chain). */
  stride: number;
  /** Where the layers start. */
  offset: number;
  data: Buffer;
}

/** BC1 (DXGI 71/72) texture arrays as PoB ships them: a DX10 header, each layer's mips in turn. */
export function readSheet(dds: Buffer): Sheet {
  if (dds.toString('latin1', 0, 4) !== 'DDS ') throw new Error('Not a DDS file.');
  const height = dds.readUInt32LE(12);
  const width = dds.readUInt32LE(16);
  const mips = Math.max(1, dds.readUInt32LE(28));
  const fourcc = dds.toString('latin1', 84, 88);
  let offset = 128;
  let layers = 1;
  if (fourcc === 'DX10') {
    const format = dds.readUInt32LE(128);
    if (format !== 71 && format !== 72) throw new Error(`Unsupported DDS format ${format}.`);
    layers = Math.max(1, dds.readUInt32LE(140));
    offset = 148;
  } else if (fourcc !== 'DXT1') throw new Error(`Unsupported DDS format ${fourcc}.`);
  let stride = 0;
  for (let i = 0, w = width, h = height; i < mips; i++, w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) {
    stride += Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4)) * 8;
  }
  if (offset + stride * layers > dds.length) throw new Error('The DDS file is cut short.');
  return { width, height, layers, stride, offset, data: dds };
}

/** One layer's top mip as RGBA. */
export function decodeLayer(sheet: Sheet, layer: number): Buffer {
  const { width, height } = sheet;
  const out = Buffer.alloc(width * height * 4);
  const bw = Math.max(1, Math.ceil(width / 4));
  const bh = Math.max(1, Math.ceil(height / 4));
  const base = sheet.offset + sheet.stride * layer;
  const colour = (c: number): [number, number, number] => [(((c >> 11) & 31) * 255 + 15) / 31 | 0, (((c >> 5) & 63) * 255 + 31) / 63 | 0, ((c & 31) * 255 + 15) / 31 | 0];
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const at = base + (by * bw + bx) * 8;
      const c0 = sheet.data.readUInt16LE(at);
      const c1 = sheet.data.readUInt16LE(at + 2);
      const bits = sheet.data.readUInt32LE(at + 4);
      const a = colour(c0);
      const b = colour(c1);
      const palette: [number, number, number, number][] =
        c0 > c1
          ? [[...a, 255], [...b, 255], [((2 * a[0] + b[0]) / 3) | 0, ((2 * a[1] + b[1]) / 3) | 0, ((2 * a[2] + b[2]) / 3) | 0, 255], [((a[0] + 2 * b[0]) / 3) | 0, ((a[1] + 2 * b[1]) / 3) | 0, ((a[2] + 2 * b[2]) / 3) | 0, 255]]
          : [[...a, 255], [...b, 255], [((a[0] + b[0]) / 2) | 0, ((a[1] + b[1]) / 2) | 0, ((a[2] + b[2]) / 2) | 0, 255], [0, 0, 0, 0]];
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const p = palette[(bits >>> (2 * (py * 4 + px))) & 3]!;
          out.set(p, (y * width + x) * 4);
        }
      }
    }
  }
  return out;
}

/** RGBA pixels as a PNG file. */
export function encodePng(rgba: Buffer, width: number, height: number): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** Skill icons from one PoB folder, read when first asked for. */
export class SkillIcons {
  private layers?: Map<string, number>;
  private sheet?: Sheet | null;
  private readonly cache = new Map<string, string | undefined>();

  constructor(readonly dir: string) {}

  /** A PNG data: URL for the icon PoB names by its art path, if PoB has it. */
  icon(artPath: string | undefined): string | undefined {
    if (!artPath) return undefined;
    if (this.cache.has(artPath)) return this.cache.get(artPath);
    let url: string | undefined;
    try {
      this.layers ??= sheetLayers(readFileSync(join(this.dir, 'Data', 'Skills', 'SkillAssets.lua'), 'utf8'));
      const n = this.layers.get(artPath);
      if (n !== undefined) {
        if (this.sheet === undefined) this.sheet = readSheet(zstdDecompressSync(readFileSync(join(this.dir, 'Data', 'Skills', SHEET))));
        // SkillAssets counts layers from 1, as Lua does.
        if (this.sheet && n >= 1 && n <= this.sheet.layers) {
          url = `data:image/png;base64,${encodePng(decodeLayer(this.sheet, n - 1), this.sheet.width, this.sheet.height).toString('base64')}`;
        }
      }
    } catch {
      // An older PoB without the sheet, or a file we can't read: no icons, the gem glyph shows.
      this.layers ??= new Map();
      this.sheet = null;
    }
    this.cache.set(artPath, url);
    return url;
  }
}
