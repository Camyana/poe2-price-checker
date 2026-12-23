/**
 * IPC contract of the biome panel: channel names and payload types shared by
 * src/main/biome-panel.ts, src/preload/biomes.ts and src/renderer/biomes/biomes.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { BiomePassive, BiomeReport, MapBiome } from '../core/atlas/map-biomes';

/** IPC channel names for the biome panel (Ctrl+Q over a map on the Atlas). */
export const BIOMES_IPC = {
  state: 'biomes:state',
  setTaken: 'biomes:set-taken',
  setView: 'biomes:set-view',
  resize: 'biomes:resize',
  close: 'biomes:close',
} as const;

/** 'map': what the hovered map gets. 'picker': which Atlas passives the player has. */
export type BiomeView = 'map' | 'picker';

export interface BiomePanelState {
  view: BiomeView;
  map: { name: string; biomes: MapBiome[]; biomeText: string };
  report: BiomeReport;
  /** Every passive that depends on a biome, for the picker. */
  passives: readonly BiomePassive[];
  /** The ones the player has marked: "Water Adept", "Water Mastery: Gold". */
  taken: string[];
  /** The picker has been through once. */
  setUp: boolean;
  hotkey: string;
}

/** What the biome panel's preload exposes as `window.biomes`. */
export interface BiomesBridge {
  onState(listener: (state: BiomePanelState) => void): void;
  /** Saves the marked passives; the new state comes back through onState. */
  setTaken(taken: string[]): void;
  setView(view: BiomeView): void;
  /** Tells main how tall the content is so the window fits it. */
  resize(height: number): void;
  close(): void;
}
