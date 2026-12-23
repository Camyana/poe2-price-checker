/**
 * Finds a map's tooltip on the Atlas in the screen check's OCR lines: its
 * name, a "Biome: Ocean" line under it, then flavour text and whatever else
 * the map has. Everything is in the game's plain small-caps font. Also where
 * the biome panel goes beside it. Pure logic; the screenshot is taken in
 * src/main/reveal-overlay.ts and the panel is src/main/biome-panel.ts.
 */
import type { Box, OcrLine } from '../mods/reveal';
import { editDistance, squash } from '../text-distance';
import { MAP_BIOMES, type MapBiome } from './map-biomes';

export interface MapTooltip {
  /** The map's name as read, in title case. Empty when only the biome line was read. */
  name: string;
  /** Its biomes, in the tooltip's order. Empty when the words matched none. */
  biomes: MapBiome[];
  /** What the line says after "Biome:", as read. */
  biomeText: string;
  /** Around the tooltip's text; its frame reaches further. */
  box: Box;
  /** Height of the biome line: the text size the tooltip is drawn at. */
  lineHeight: number;
}

/**
 * Letters Windows OCR swaps for ones that look the same, folded into one: a
 * real tooltip's "BIOME" came back as "B10ME" at 1440p (Dec 22 2026).
 */
function fold(text: string): string {
  return squash(text).replace(/0/g, 'o').replace(/[1l]/g, 'i').replace(/5/g, 's').replace(/8/g, 'b');
}

/** Words that stay lower case inside a name ("Moor of the Fallen Skies"). */
const SMALL_WORDS = new Set(['of', 'the', 'and', 'in', 'to', 'a']);

/** The font has no lower case, so the OCR gives capitals: "BLEACHED SHOALS" to "Bleached Shoals". */
function titleCase(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .split(/\s+/)
    // No map has digits in its name: "SH0ALS" is "Shoals".
    .map((w) => (/[a-z]/.test(w) ? w.replace(/0/g, 'o').replace(/1/g, 'i').replace(/5/g, 's').replace(/8/g, 'b') : w))
    .map((w, i) => (i && SMALL_WORDS.has(w) ? w : w.replace(/^\W*\w/, (c) => c.toUpperCase())))
    .join(' ');
}

/** The biome a word or two names, allowing a misread letter in four besides look-alikes. */
function matchBiome(text: string): MapBiome | undefined {
  const key = fold(text);
  if (key.length < 4) return undefined;
  const ranked = MAP_BIOMES.map((biome) => {
    const name = fold(biome);
    return { biome, d: editDistance(name, key), most: Math.floor(name.length / 4) };
  }).sort((a, b) => a.d - b.d);
  const [best, next] = ranked;
  return best && best.d <= best.most && (!next || next.d > best.d) ? best.biome : undefined;
}

/** Every biome a "Biome:" line names, whether commas, spaces or "and" part them. */
export function readBiomes(text: string): MapBiome[] {
  const found: MapBiome[] = [];
  for (const part of text.split(/[,;/&+]|\band\b/i)) {
    const words = part.split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; ) {
      // The longest name first, so "Vaal City" is read before a stray "Vaal".
      const size = [2, 1].find((n) => i + n <= words.length && matchBiome(words.slice(i, i + n).join(' ')));
      if (size) found.push(matchBiome(words.slice(i, i + size).join(' '))!);
      i += size ?? 1;
    }
  }
  return [...new Set(found)];
}

/** What follows "Biome:" on a line, or undefined when the line isn't one. */
function afterLabel(text: string): string | undefined {
  const m = /^\W*(\w{4,6})\s*[:;.,]+\s*(.*)$/.exec(text) ?? /^\W*(\w{5})\s+(.*)$/.exec(text);
  return m && editDistance(fold(m[1]!), 'biome') <= 1 ? m[2]!.trim() : undefined;
}

const centreX = (b: Box) => b.x + b.width / 2;
const centreY = (b: Box) => b.y + b.height / 2;

/**
 * The hovered map's tooltip, or undefined when there is no "Biome:" line. The
 * name is the largest text in the lines stacked over it, and the lines under
 * it only widen the box, so the panel clears the flavour text.
 */
export function findMapTooltip(lines: readonly OcrLine[]): MapTooltip | undefined {
  for (const line of lines) {
    let biomeText = afterLabel(line.text);
    if (biomeText === undefined) continue;
    let label: Box = line;
    if (!biomeText) {
      // The OCR parted the label from its value: the next text along the same row.
      const value = lines
        .filter((l) => l !== line && l.x >= line.x + line.width * 0.8 && l.x - (line.x + line.width) < line.height * 4 && Math.abs(centreY(l) - centreY(line)) < line.height * 0.6)
        .sort((a, b) => a.x - b.x)[0];
      if (!value) continue;
      biomeText = value.text.trim();
      label = union([line, value]);
    }
    const biomes = readBiomes(biomeText);
    const above = stacked(label, lines, -1);
    // Something else that says "Biome": not a map without a known biome or a name over it.
    if (!biomes.length && !above.length) continue;
    const title = [...above].sort((a, b) => b.height - a.height)[0];
    return {
      name: title ? titleCase(title.text) : '',
      biomes,
      biomeText,
      box: union([label, ...above, ...stacked(label, lines, 1)]),
      lineHeight: label.height,
    };
  }
  return undefined;
}

/** Lines centred on `from` and following each other up (-1) or down (1) from it with no big gap. */
function stacked(from: Box, lines: readonly OcrLine[], way: 1 | -1): OcrLine[] {
  const size = from.height;
  const found: OcrLine[] = [];
  let at = centreY(from);
  const next = lines
    .filter((l) => (centreY(l) - at) * way > size * 0.6 && Math.abs(centreX(l) - centreX(from)) <= size * 2 && squash(l.text).length >= 3)
    .sort((a, b) => (centreY(a) - centreY(b)) * way);
  for (const line of next) {
    // The name sits about 2.7 line heights over the biome, over a divider.
    if (Math.abs(centreY(line) - at) > size * 4) break;
    found.push(line);
    at = centreY(line);
  }
  return found;
}

function union(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

// ---------------------------------------------------------------- the panel beside it

type Point = { x: number; y: number };
type Size = { width: number; height: number };

/**
 * Where the panel opens: right of the tooltip, level with its top, or left of
 * it when the right side has no room. The tooltip's frame reaches about six
 * line heights past its widest text (Dec 22 2026, 1440p).
 */
export function panelPlace(tooltip: MapTooltip, size: Size, area: Box): Point {
  const gap = Math.round(Math.min(140, Math.max(40, tooltip.lineHeight * 6)));
  const { box } = tooltip;
  const right = box.x + box.width + gap;
  const left = box.x - gap - size.width;
  const x = right + size.width <= area.x + area.width || left < area.x ? right : left;
  return keepOn({ x, y: box.y - tooltip.lineHeight }, size, area);
}

/** The nearest spot to `at` where a panel of this size is wholly inside `area`. */
export function keepOn(at: Point, size: Size, area: Box): Point {
  const clamp = (v: number, min: number, room: number) => Math.round(Math.max(min, Math.min(v, min + room)));
  return { x: clamp(at.x, area.x, area.width - size.width), y: clamp(at.y, area.y, area.height - size.height) };
}

/**
 * Whether the pointer still has to do with the panel: near where the map was
 * hovered, on the panel, or on the way between them. The game's own tooltip
 * closes as soon as the pointer leaves the map, so the panel can't go with
 * it: its buttons are there to be clicked.
 */
export function nearPanel(pointer: Point, hovered: Point, panel: Box, reach: number): boolean {
  if (Math.hypot(pointer.x - hovered.x, pointer.y - hovered.y) <= reach) return true;
  const way = union([panel, { ...hovered, width: 0, height: 0 }]);
  const margin = reach / 2;
  return (
    pointer.x >= way.x - margin &&
    pointer.x <= way.x + way.width + margin &&
    pointer.y >= way.y - margin &&
    pointer.y <= way.y + way.height + margin
  );
}
