/**
 * What a map's biome does for it, with the Atlas passives the player has
 * taken: the biome panel of the screen check (Ctrl+Q over a map on the Atlas).
 *
 * A map has the biome its tooltip names ("Biome: Ocean"). Six of them (Water,
 * Mountain, Grass, Forest, Swamp, Desert) have an Adept and a Mastery passive
 * each. Oceans, islands and the three kinds of city have none of their own,
 * but a choice passive makes each of them count as one of the six as well
 * ("Ocean and Island Areas are also considered to be another Biome"), and the
 * bonuses of that biome then apply too. (Dec 22 2026: 1.0 tree and poe2db.)
 *
 * Names, icons and texts come from the Atlas trees the money making guides
 * draw (../farming/atlas.ts and atlas-choices.ts), so rebuilding those after a
 * patch updates this too. Pure logic; reading the tooltip is map-tooltip.ts,
 * the window src/main/biome-panel.ts.
 */
import { atlasChoice, atlasChoiceNode } from '../farming/atlas-choices';
import { ATLAS, atlasIconUrl, findAtlasNode, type AtlasTreeId } from '../farming/atlas';

/** The biomes with passives of their own, in the order the game's choice passives list them. */
export const TERRAINS = ['Water', 'Mountain', 'Grass', 'Forest', 'Swamp', 'Desert'] as const;
export const CITIES = ['Ezomyte City', 'Faridun City', 'Vaal City'] as const;
/** Biomes no passive names, apart from the one that adds a second biome to oceans and islands. */
export const OTHER_BIOMES = ['Ocean', 'Island', 'Breach Stronghold', 'Oriath'] as const;

export type Terrain = (typeof TERRAINS)[number];
export type City = (typeof CITIES)[number];
export type MapBiome = Terrain | City | (typeof OTHER_BIOMES)[number];

export const MAP_BIOMES: readonly MapBiome[] = [...TERRAINS, ...CITIES, ...OTHER_BIOMES];

const isTerrain = (b: string): b is Terrain => (TERRAINS as readonly string[]).includes(b);
const isCity = (b: string): b is City => (CITIES as readonly string[]).includes(b);

/** The picker's sections: passives that add a biome, each biome's own, and the cities'. */
export type PassiveGroup = 'extra' | Terrain | 'City';

interface PassiveDef {
  /** The passive's name in the game. */
  node: string;
  tree: AtlasTreeId;
  group: PassiveGroup;
  /** The map biomes it does something for. */
  on: readonly MapBiome[];
}

/** Every Atlas passive that depends on a map's biome (1.0 trees, Dec 22 2026). */
const PASSIVES: readonly PassiveDef[] = [
  { node: 'Cultivate the Sea', tree: 'Expedition', group: 'extra', on: ['Ocean', 'Island'] },
  { node: 'History of the Ezomytes', tree: 'Main', group: 'extra', on: ['Ezomyte City'] },
  { node: 'History of the Faridun', tree: 'Main', group: 'extra', on: ['Faridun City'] },
  { node: 'History of the Vaal', tree: 'Main', group: 'extra', on: ['Vaal City'] },
  ...TERRAINS.flatMap((t): PassiveDef[] => [
    { node: `${t} Adept`, tree: 'Main', group: t, on: [t] },
    { node: `${t} Mastery`, tree: 'Main', group: t, on: [t] },
  ]),
  { node: 'Lord of the Runes', tree: 'Main', group: 'City', on: CITIES },
  { node: 'Gathered Masses', tree: 'Main', group: 'City', on: ['Faridun City'] },
  { node: 'Intensifying Energies', tree: 'Main', group: 'City', on: ['Vaal City'] },
  { node: 'Famous Locals', tree: 'Main', group: 'City', on: CITIES },
  { node: 'Civil Contentment', tree: 'Main', group: 'City', on: CITIES },
  { node: 'Civil Turmoil', tree: 'Main', group: 'City', on: CITIES },
  { node: 'History of the Precursors', tree: 'Main', group: 'City', on: CITIES },
];

export interface BiomePassive {
  node: string;
  group: PassiveGroup;
  on: readonly MapBiome[];
  /** The game's art for it (poe2db's CDN). */
  icon?: string;
  /** What it does, a line each. */
  lines: string[];
  /** A choice passive's options, option 1 first, as the game numbers them. */
  options?: { name: string; lines: string[] }[];
}

/** The passives with their art and text. One a patch took off the tree is left out. */
export const BIOME_PASSIVES: readonly BiomePassive[] = PASSIVES.flatMap(({ node, tree, group, on }) => {
  const id = findAtlasNode(ATLAS.trees[tree], node);
  if (id === undefined) return [];
  const { icon, stats } = ATLAS.trees[tree].nodes[id]!;
  const options = atlasChoiceNode(tree, node)?.options;
  return [{ node, group, on, lines: stats, ...(icon ? { icon: atlasIconUrl(icon) } : {}), ...(options ? { options } : {}) }];
});

const TREE_OF = new Map(PASSIVES.map((p) => [p.node, p.tree]));
const byName = new Map(BIOME_PASSIVES.map((p) => [p.node.toLowerCase(), p]));

/** A taken passive as it is saved: "Water Adept", or "Water Mastery: Gold" for a choice. */
export function passiveKey(node: string, option?: string): string {
  return option ? `${node}: ${option}` : node;
}

/**
 * The taken passives from config.json or the panel, cleaned up: known names
 * in the list's order, each once, a choice passive only with a real option.
 */
export function normalizeTaken(input: unknown): string[] {
  const taken = new Map<string, string>();
  for (const entry of Array.isArray(input) ? input : []) {
    if (typeof entry !== 'string') continue;
    const passive = byName.get(entry.split(':')[0]!.trim().toLowerCase());
    if (!passive) continue;
    if (!passive.options) taken.set(passive.node, passive.node);
    else {
      const choice = atlasChoice(TREE_OF.get(passive.node)!, entry);
      if (choice) taken.set(passive.node, passiveKey(passive.node, choice.option));
    }
  }
  return BIOME_PASSIVES.flatMap((p) => taken.get(p.node) ?? []);
}

/** The option a taken choice passive has; undefined when it isn't taken (or has no options). */
function takenOption(passive: BiomePassive, taken: readonly string[]): { name: string; number: number; lines: string[] } | undefined {
  const at = passive.options?.findIndex((o) => taken.includes(passiveKey(passive.node, o.name))) ?? -1;
  return at < 0 ? undefined : { ...passive.options![at]!, number: at + 1 };
}

/** A passive of the player's that does something on the map. */
export interface BiomeEffect {
  node: string;
  icon?: string;
  /** The option taken of a choice passive, with the number the game shows on it. */
  option?: { name: string; number: number };
  lines: string[];
}

/** One biome the map counts as, and what the player's passives do there. */
export interface BiomeSection {
  biome: MapBiome;
  /** The passive that makes the map count as this biome too; its own biome has none. */
  from?: string;
  effects: BiomeEffect[];
  /** Passives that would do something here but aren't marked as taken. */
  missing: string[];
}

export interface BiomeReport {
  /** The map's own biomes first, then those the player's passives add. */
  sections: BiomeSection[];
  /** It's a city, where an invading faction adds its own biome bonuses. */
  city: boolean;
}

/** The passive lines that matter in this city: those about cities, less the ones about another faction's. */
function cityLines(lines: readonly string[], city: City): string[] {
  const others = CITIES.filter((c) => c !== city).map((c) => c.split(' ')[0]!);
  return lines.filter((l) => /\bCit(?:y|ies)\b/.test(l) && !others.some((o) => l.includes(`${o} Cit`)));
}

/** What a map with these biomes gets from the taken passives (normalizeTaken's list). */
export function biomeReport(biomes: readonly MapBiome[], taken: readonly string[]): BiomeReport {
  const all: { biome: MapBiome; from?: string }[] = [...new Set(biomes)].map((biome) => ({ biome }));
  for (const passive of BIOME_PASSIVES) {
    if (passive.group !== 'extra' || !passive.on.some((b) => biomes.includes(b))) continue;
    // A History passive's options have names of their own ("Grand Waterways"); the option's text is the biome.
    const added = takenOption(passive, taken)?.lines[0];
    if (added && isTerrain(added) && !all.some((b) => b.biome === added)) all.push({ biome: added, from: passive.node });
  }
  const sections = all.map(({ biome, from }): BiomeSection => {
    const effects: BiomeEffect[] = [];
    const missing: string[] = [];
    for (const passive of BIOME_PASSIVES) {
      if (!passive.on.includes(biome)) continue;
      const option = takenOption(passive, taken);
      if (!option && !taken.includes(passive.node)) missing.push(passive.node);
      // One that adds a biome shows as that biome's own section.
      else if (passive.group !== 'extra') {
        effects.push({
          node: passive.node,
          ...(passive.icon ? { icon: passive.icon } : {}),
          ...(option ? { option: { name: option.name, number: option.number } } : {}),
          lines: option ? option.lines : isCity(biome) ? cityLines(passive.lines, biome) : passive.lines,
        });
      }
    }
    return { biome, ...(from ? { from } : {}), effects, missing };
  });
  return { sections, city: biomes.some(isCity) };
}
