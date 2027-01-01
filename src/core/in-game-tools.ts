/**
 * The tools that work over the game, for the dashboard's "In game" pictures
 * and its how-to: what to point at, which key, what comes up. Pure so it can
 * be unit tested; src/renderer/dashboard/how-to.ts draws them.
 */
import type { AppConfig } from './config';
import { keyLabel } from './hotkey-menu';
import type { HotkeyId } from './keybinds';

/** A picture in src/renderer/art. */
export type ArtName = 'price' | 'screen' | 'craft' | 'guide' | 'tiers' | 'temple' | 'maps' | 'pointer' | 'empty' | 'camp' | 'spyglass' | 'done';

/** The picture drawn for a step (how-to.ts). */
export type SceneId = 'item' | 'list' | 'camp' | 'price' | 'tags' | 'crafting' | 'steps' | 'grades';

export interface InGameTool {
  /** Its hotkey's id, which is its own too. */
  id: HotkeyId;
  name: string;
  art: ArtName;
  /** Step 1: what to do in game. */
  before: { scene: SceneId; text: string };
  /** Step 3: what comes up. */
  after: { scene: SceneId; text: string };
  /** The key as the player reads it. */
  key: string;
}

type ToolDef = Omit<InGameTool, 'key'> & { keys: HotkeyId[] };

const TOOLS: ToolDef[] = [
  {
    id: 'priceCheck',
    keys: ['priceCheck'],
    name: 'Price check',
    art: 'price',
    before: { scene: 'item', text: 'Point at an item' },
    after: { scene: 'price', text: 'See what it sells for' },
  },
  {
    id: 'screenCheck',
    keys: ['screenCheck', 'revealCheck'],
    name: 'Screen check',
    art: 'screen',
    before: { scene: 'list', text: 'Open a reward list, map or temple' },
    after: { scene: 'tags', text: 'See the best pick' },
  },
  {
    id: 'craftSim',
    keys: ['craftSim'],
    name: 'Crafting',
    art: 'craft',
    before: { scene: 'item', text: 'Point at an item' },
    after: { scene: 'crafting', text: 'Try crafts on a copy, free' },
  },
  {
    id: 'tierCheck',
    keys: ['tierCheck'],
    name: 'Mod tiers',
    art: 'tiers',
    before: { scene: 'item', text: 'Point at an item' },
    after: { scene: 'grades', text: 'See how good each stat is' },
  },
  {
    id: 'guideToggle',
    keys: ['guideToggle'],
    name: 'Campaign guide',
    art: 'guide',
    before: { scene: 'camp', text: 'Play the campaign' },
    after: { scene: 'steps', text: 'Your next step, by the minimap' },
  },
];

/** The tools with a key, in the order a new player needs them; one switched off is left out. */
export function inGameTools(hotkeys: AppConfig['hotkeys']): InGameTool[] {
  return TOOLS.flatMap(({ keys, ...tool }) => {
    const accelerator = keys.map((k) => hotkeys[k]).find(Boolean);
    return accelerator ? [{ ...tool, key: keyLabel(accelerator) }] : [];
  });
}
