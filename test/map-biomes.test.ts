import { describe, expect, it } from 'vitest';
import { BIOME_PASSIVES, biomeReport, MAP_BIOMES, normalizeTaken, TERRAINS } from '../src/core/atlas/map-biomes';
import { findMapTooltip, keepOn, nearPanel, panelPlace, readBiomes } from '../src/core/atlas/map-tooltip';
import { DEFAULT_CONFIG, mergeConfig } from '../src/core/config';
import { findRumourPanel } from '../src/core/expedition/rumours';
import type { OcrLine } from '../src/core/mods/reveal';

const line = (text: string, x: number, y: number, width: number, height: number): OcrLine => ({ text, x, y, width, height });

/** Windows OCR of a real map's tooltip (Dec 22 2026, 1440p, the player's screenshot): "BIOME" came back with digits. */
const SHOALS: OcrLine[] = [
  line('BLEACHED SHOALS', 233, 229, 205, 20),
  line('B10ME: OCEAN', 275, 273, 119, 15),
  line('THEY CAME BY SHIP... AND THEY NEVER LEFT.', 150, 305, 369, 15),
];

/** The same tooltip read again at twice the size, as the closer look around the pointer reads it. */
const SHOALS_2X: OcrLine[] = [
  line('BLEACHED SHOALS', 804, 973, 410, 39),
  line('BIOME: OCEAN', 887, 1060, 240, 30),
  line('THEY CAME BY SHIP... AND THEY NEVER LEFT.', 638, 1125, 738, 29),
];

describe('findMapTooltip', () => {
  it("reads a map's name and biome", () => {
    const found = findMapTooltip(SHOALS)!;
    expect(found).toMatchObject({ name: 'Bleached Shoals', biomes: ['Ocean'], biomeText: 'OCEAN', lineHeight: 15 });
    expect(found.box).toEqual({ x: 150, y: 229, width: 369, height: 91 });
    expect(findMapTooltip(SHOALS_2X)).toMatchObject({ name: 'Bleached Shoals', biomes: ['Ocean'], lineHeight: 30 });
  });

  it('takes the name over the biome, not text elsewhere on the Atlas', () => {
    const found = findMapTooltip([line('KINGSMARCH', 250, 60, 160, 22), line('SEARCH', 900, 232, 90, 18), ...SHOALS, line('LEVEL 80', 300, 480, 90, 18)])!;
    expect(found.name).toBe('Bleached Shoals');
    expect(found.box.y).toBe(229);
    expect(found.box.width).toBe(369);
  });

  it('allows for misread letters, a lost colon and a label read apart from its biome', () => {
    const biome = (...lines: OcrLine[]) => findMapTooltip([SHOALS[0]!, ...lines])?.biomes;
    expect(biome(line('BlOME: 0CEAN', 273, 273, 122, 16))).toEqual(['Ocean']);
    expect(biome(line('8I0ME: 1S1AND', 273, 273, 122, 16))).toEqual(['Island']);
    expect(findMapTooltip([line('8LEACHED SH0AL5', 233, 229, 205, 20), SHOALS[1]!])!.name).toBe('Bleached Shoals');
    expect(biome(line('Biome Vaal Clty', 273, 273, 122, 16))).toEqual(['Vaal City']);
    expect(biome(line('BIOME:', 273, 273, 55, 16), line('MOUNTAIN', 338, 273, 80, 16))).toEqual(['Mountain']);
  });

  it('keeps a biome it does not know, to say so', () => {
    const found = findMapTooltip([SHOALS[0]!, line('BIOME: TUNDRA', 273, 273, 122, 16)])!;
    expect(found).toMatchObject({ name: 'Bleached Shoals', biomes: [], biomeText: 'TUNDRA' });
  });

  it('finds nothing in other text', () => {
    expect(findMapTooltip([line('UNCHARTED WATERS', 1114, 526, 330, 27), line('ISLAND RUMOURS', 1183, 626, 196, 22)])).toBeUndefined();
    expect(findMapTooltip([line('2x Exalted Orb', 100, 100, 200, 20)])).toBeUndefined();
    expect(findRumourPanel(SHOALS)).toBeUndefined();
  });

  it('reads several biomes on one line', () => {
    expect(readBiomes('Ocean, Water')).toEqual(['Ocean', 'Water']);
    expect(readBiomes('Vaal City and Forest')).toEqual(['Vaal City', 'Forest']);
    for (const b of MAP_BIOMES) expect(readBiomes(b.toUpperCase())).toEqual([b]);
  });
});

describe('biome passives', () => {
  it('are all on the bundled Atlas tree, with art and text', () => {
    expect(BIOME_PASSIVES).toHaveLength(23);
    for (const p of BIOME_PASSIVES) {
      expect(p.icon, p.node).toMatch(/^https:\/\/cdn\.poe2db\.tw\/image\/.+\.webp$/);
      expect(p.lines.length, p.node).toBeGreaterThan(0);
      // Every one the game asks you to choose on has its options.
      expect(!!p.options, p.node).toBe(/Mastery$|^History|^Cultivate/.test(p.node));
    }
  });

  it('that add a biome name one of the six in every option', () => {
    for (const p of BIOME_PASSIVES.filter((x) => x.group === 'extra')) {
      for (const o of p.options!) expect(TERRAINS).toContain(o.lines[0]);
    }
  });

  it('are cleaned up when read from the settings file', () => {
    expect(normalizeTaken(['water mastery: gold', 'Water Adept', 'Water Adept', 'Water Mastery', 'Desert Mastery: Nope', 'Gone', 7])).toEqual([
      'Water Adept',
      'Water Mastery: Gold',
    ]);
    // One option per node: the last one picked.
    expect(normalizeTaken(['Cultivate the Sea: Water', 'Cultivate the Sea: Desert'])).toEqual(['Cultivate the Sea: Desert']);
    expect(normalizeTaken(undefined)).toEqual([]);
    expect(mergeConfig({ atlas: { passives: ['Water Adept'], setUp: true } }).atlas).toEqual({ passives: ['Water Adept'], setUp: true });
    expect(mergeConfig({}).atlas).toEqual(DEFAULT_CONFIG.atlas);
  });
});

describe('biomeReport', () => {
  it('gives an ocean the biome picked on Cultivate the Sea, and its bonuses', () => {
    const { sections, city } = biomeReport(['Ocean'], normalizeTaken(['Cultivate the Sea: Water', 'Water Adept', 'Water Mastery: Gold', 'Desert Adept']));
    expect(city).toBe(false);
    expect(sections.map((s) => [s.biome, s.from])).toEqual([
      ['Ocean', undefined],
      ['Water', 'Cultivate the Sea'],
    ]);
    expect(sections[0]).toMatchObject({ effects: [], missing: [] });
    const [adept, mastery] = sections[1]!.effects;
    expect(adept!.node).toBe('Water Adept');
    expect(adept!.lines).toContain('100% increased chance of Shrines in Water Areas');
    expect(mastery).toMatchObject({ node: 'Water Mastery', option: { name: 'Gold', number: 3 }, lines: ['60% increased Gold found'] });
  });

  it('says what is not taken', () => {
    expect(biomeReport(['Island'], []).sections).toEqual([{ biome: 'Island', effects: [], missing: ['Cultivate the Sea'] }]);
    expect(biomeReport(['Swamp'], ['Swamp Adept']).sections[0]!.missing).toEqual(['Swamp Mastery']);
  });

  it("reads a city passive's option by its biome, and leaves out other factions' lines", () => {
    const { sections, city } = biomeReport(['Vaal City'], normalizeTaken(['History of the Vaal: Grand Waterways', 'Lord of the Runes', 'Intensifying Energies']));
    expect(city).toBe(true);
    expect(sections.map((s) => s.biome)).toEqual(['Vaal City', 'Water']);
    const lines = sections[0]!.effects.flatMap((e) => e.lines);
    expect(lines).toContain('Vaal Cities contain an additional Essence');
    expect(lines).toContain('City Areas have 100% increased chance to contain Summoning Circles');
    expect(lines.some((l) => l.includes('Ezomyte Cities'))).toBe(false);
    expect(sections[0]!.missing).not.toContain('Gathered Masses');
  });

  it('does not add a biome the map already has', () => {
    expect(biomeReport(['Ocean', 'Water'], ['Cultivate the Sea: Water']).sections.map((s) => s.biome)).toEqual(['Ocean', 'Water']);
  });
});

describe('the panel beside the tooltip', () => {
  const area = { x: 0, y: 0, width: 2560, height: 1400 };
  const size = { width: 400, height: 300 };
  const tooltip = findMapTooltip(SHOALS)!;

  it("opens right of the tooltip's frame, or left of it near the screen's edge", () => {
    expect(panelPlace(tooltip, size, area)).toEqual({ x: 150 + 369 + 90, y: 214 });
    const far = findMapTooltip(SHOALS.map((l) => ({ ...l, x: l.x + 2000 })))!;
    expect(panelPlace(far, size, area)).toEqual({ x: 2150 - 90 - 400, y: 214 });
    expect(keepOn({ x: 2400, y: 1300 }, size, area)).toEqual({ x: 2160, y: 1100 });
  });

  it('stays while the pointer is on the map, the panel, or between them', () => {
    const hovered = { x: 335, y: 175 };
    const panel = { x: 616, y: 214, width: 400, height: 300 };
    const near = (x: number, y: number) => nearPanel({ x, y }, hovered, panel, 72);
    expect(near(340, 180)).toBe(true);
    expect(near(480, 260)).toBe(true);
    expect(near(900, 480)).toBe(true);
    expect(near(200, 400)).toBe(false);
    expect(near(1200, 300)).toBe(false);
  });
});
