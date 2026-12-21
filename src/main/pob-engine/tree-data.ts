/**
 * The passive tree for the Path of Building page: PoB's own tree data
 * (TreeData/<version>/tree.json) laid out by core/pob/tree.ts, and the
 * passives' icons from the sheets PoB ships beside it (zstd-compressed BC1
 * texture arrays, one icon a layer, named in tree.json's ddsCoords), packed
 * into one picture the page draws from. Without Path of Building on this PC
 * the tree data comes from PoB's GitHub (kept in the app's folder) and the
 * page draws the passives without their icons.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { layoutTree, type TreeLayout } from '../../core/pob/tree';
import { log } from '../logger';
import { decodeLayer, encodePng, readSheet } from './skill-icons';

/** The passives' icons in one picture (PNG bytes): `cell` px squares, `cols` to a row, by art path. */
export interface TreeAtlas {
  png: Uint8Array;
  cell: number;
  cols: number;
  index: Record<string, number>;
}

/** PoB (PoE2)'s tree data on GitHub, for when it isn't installed. */
export const TREE_DATA_URL = (version: string) =>
  `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/TreeData/${version}/tree.json`;

/** The icon sheets, and the size of their icons. Notables' and keystones' are 128 px, the rest 64. */
const SHEETS: [string, number][] = [
  ['skills_128_128_BC1.dds.zst', 128],
  ['skills_64_64_BC1.dds.zst', 64],
  ['legion_128_128_BC1.dds.zst', 128],
  ['legion_64_64_BC1.dds.zst', 64],
];
const CELL = 64;

export interface TreeDataOptions {
  /** Path of Building's folder on this PC, if it's installed. */
  pobDir: () => string | undefined;
  /** Where tree data fetched from GitHub is kept. */
  cacheDir: string;
  fetchText: (url: string) => Promise<string>;
}

export class PassiveTrees {
  private readonly layouts = new Map<string, Promise<{ layout: TreeLayout; json: unknown; dir?: string }>>();
  private readonly atlases = new Map<string, TreeAtlas | null>();

  constructor(private readonly options: TreeDataOptions) {}

  /** The tree for a TreeData version ("1_0"), and its icons when PoB is on this PC. */
  async load(version: string): Promise<{ layout: TreeLayout; atlas?: TreeAtlas }> {
    if (!/^\d+_\d+$/.test(version)) throw new Error(`Unknown tree version ${version}.`);
    let pending = this.layouts.get(version);
    if (!pending) {
      pending = this.read(version);
      this.layouts.set(version, pending);
      pending.catch(() => this.layouts.delete(version));
    }
    const { layout, json, dir } = await pending;
    const atlas = dir ? this.atlas(version, dir, json) : undefined;
    return atlas ? { layout, atlas } : { layout };
  }

  private async read(version: string): Promise<{ layout: TreeLayout; json: unknown; dir?: string }> {
    const pob = this.options.pobDir();
    const dir = pob ? join(pob, 'TreeData', version) : undefined;
    let raw: string | undefined;
    if (dir && existsSync(join(dir, 'tree.json'))) raw = readFileSync(join(dir, 'tree.json'), 'utf8');
    const cached = join(this.options.cacheDir, version, 'tree.json');
    if (!raw && existsSync(cached)) raw = readFileSync(cached, 'utf8');
    if (!raw) {
      raw = await this.options.fetchText(TREE_DATA_URL(version));
      try {
        mkdirSync(join(this.options.cacheDir, version), { recursive: true });
        writeFileSync(cached, raw, 'utf8');
      } catch (err) {
        log.warn('Passive tree: could not keep the tree data', err);
      }
    }
    const json = JSON.parse(raw) as unknown;
    const started = Date.now();
    const layout = layoutTree(json, version);
    log.info(`Passive tree ${version}: ${layout.nodes.length} passives, ${layout.edges.length} lines (${Date.now() - started} ms)`);
    return dir && existsSync(join(dir, 'tree.json')) ? { layout, json, dir } : { layout, json };
  }

  /** The icons, decoded once per version. None if the sheets can't be read. */
  private atlas(version: string, dir: string, json: unknown): TreeAtlas | undefined {
    if (this.atlases.has(version)) return this.atlases.get(version) ?? undefined;
    let atlas: TreeAtlas | null = null;
    try {
      atlas = buildAtlas(dir, json);
    } catch (err) {
      log.warn('Passive tree: no icons', err);
    }
    this.atlases.set(version, atlas);
    return atlas ?? undefined;
  }
}

/** Every icon the sheets name, each shrunk to a 64 px circle, packed in rows. */
export function buildAtlas(dir: string, json: unknown): TreeAtlas | null {
  const started = Date.now();
  const coords = ((json as { ddsCoords?: Record<string, Record<string, unknown>> }).ddsCoords ?? {}) as Record<string, Record<string, unknown>>;
  const wanted: { sheet: string; size: number; path: string; layer: number }[] = [];
  const index: Record<string, number> = {};
  for (const [sheet, size] of SHEETS) {
    for (const [path, layer] of Object.entries(coords[sheet] ?? {})) {
      if (typeof layer !== 'number' || path in index) continue;
      index[path] = wanted.length;
      wanted.push({ sheet, size, path, layer });
    }
  }
  if (!wanted.length) return null;
  const cols = Math.ceil(Math.sqrt(wanted.length));
  const rows = Math.ceil(wanted.length / cols);
  const width = cols * CELL;
  const out = Buffer.alloc(width * rows * CELL * 4);
  const sheets = new Map<string, ReturnType<typeof readSheet> | null>();
  const mask = circleMask(CELL);
  wanted.forEach((w, i) => {
    let sheet = sheets.get(w.sheet);
    if (sheet === undefined) {
      const file = join(dir, w.sheet);
      sheet = existsSync(file) ? readSheet(zstdDecompressSync(readFileSync(file))) : null;
      sheets.set(w.sheet, sheet);
    }
    // Layers count from 1, as Lua does.
    if (!sheet || w.layer < 1 || w.layer > sheet.layers) {
      delete index[w.path];
      return;
    }
    const rgba = decodeLayer(sheet, w.layer - 1);
    const step = sheet.width / CELL;
    const ox = (i % cols) * CELL;
    const oy = Math.floor(i / cols) * CELL;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        // A box average of the step x step pixels under this one (128 px icons halve).
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let sy = 0; sy < step; sy++) {
          for (let sx = 0; sx < step; sx++) {
            const at = ((y * step + sy) * sheet.width + (x * step + sx)) * 4;
            r += rgba[at]!;
            g += rgba[at + 1]!;
            b += rgba[at + 2]!;
            a += rgba[at + 3]!;
          }
        }
        const n = step * step;
        const to = ((oy + y) * width + ox + x) * 4;
        out[to] = r / n;
        out[to + 1] = g / n;
        out[to + 2] = b / n;
        out[to + 3] = (a / n) * mask[y * CELL + x]!;
      }
    }
  });
  const png = encodePng(out, width, rows * CELL);
  log.info(`Passive tree icons: ${Object.keys(index).length} in ${Date.now() - started} ms (${Math.round(png.length / 1024)} KB)`);
  return { png: new Uint8Array(png.buffer, png.byteOffset, png.length), cell: CELL, cols, index };
}

/** 1 inside a circle filling the square, 0 outside, soft at the edge. */
function circleMask(size: number): Float32Array {
  const out = new Float32Array(size * size);
  const c = (size - 1) / 2;
  const r = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) out[y * size + x] = Math.max(0, Math.min(1, r - Math.hypot(x - c, y - c) + 0.5));
  }
  return out;
}
