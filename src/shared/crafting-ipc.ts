/**
 * IPC contract of the crafting simulator: channel names and payload types
 * shared by src/main/craft-overlay.ts, src/preload/crafting.ts and
 * src/renderer/crafting/crafting.ts. A new call touches all four files
 * ("Add an IPC call" in AGENTS.md). The crafting itself runs in the page
 * (src/core/crafting), so main only hands it the item and the prices.
 */

export const CRAFTING_IPC = {
  item: 'crafting:item',
  prices: 'crafting:prices',
  resize: 'crafting:resize',
  scale: 'crafting:scale',
  close: 'crafting:close',
} as const;

export interface CraftingItemState {
  /** The hovered item's text, or undefined when the pointer was on nothing. */
  text?: string;
  hotkey: string;
  /** The simulator's zoom, 1 = 100%. */
  scale: number;
}

export interface CraftingPrices {
  league: string;
  /** Exalted Orbs in one Divine Orb, when known. */
  divine?: number;
  /** By item name: its art, and its price in Exalted Orbs. */
  items: Record<string, { icon?: string; exalted?: number }>;
}

export interface CraftingSize {
  width: number;
  height: number;
}

/** What the simulator's preload exposes as `window.crafting`. */
export interface CraftingBridge {
  onItem(listener: (state: CraftingItemState) => void): void;
  onPrices(listener: (prices: CraftingPrices) => void): void;
  /** Tells main how large the content is, in CSS pixels, so the window fits it. */
  resize(size: CraftingSize): void;
  /** The size slider: main zooms the window and saves it. */
  setScale(scale: number): void;
  close(): void;
}
