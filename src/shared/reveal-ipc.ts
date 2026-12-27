/**
 * IPC contract of the screen check badges: channel names and payload types shared by
 * src/main/reveal-overlay.ts, src/preload/reveal.ts and src/renderer/reveal/reveal.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 */
import type { RumourRow } from '../core/expedition/rumours';
import type { RevealMatch } from '../core/mods/reveal';
import type { PricedRow } from '../core/pricing/reward-rows';

/** IPC channel names for the Well of Souls reveal badges. */
export const REVEAL_IPC = {
  state: 'reveal:state',
} as const;

/** Badge positions are in the overlay window's CSS pixels. */
export type RevealState =
  | { status: 'result'; options: RevealMatch[]; baseLabel: string; baseGuessed: boolean; hotkey: string }
  | {
      status: 'rewards';
      rows: PricedRow[];
      /**
       * Where the column of price tags starts: the list's edge (rewardColumnX),
       * not the widest row. The renderer falls back to the widest row without it.
       */
      columnX?: number;
      currency: string;
      /** How much of `currency` one divine is worth, to show big prices in divines (tagPrice). */
      perDivine?: number;
      /** Currency art by currency id ("exalted" -> image URL), for drawing prices. */
      currencyIcons: Record<string, string>;
      source: string;
      best?: number;
      warning?: string;
      hotkey: string;
    }
  | {
      /** An Uncharted Waters panel on the Atlas: what each Island Rumour leads to. */
      status: 'rumours';
      rows: RumourRow[];
      /** Where the panel's text starts and ends: tags go right of it, or left when there's no room. */
      left: number;
      right: number;
      hotkey: string;
    }
  | { status: 'message'; message: string; at: { x: number; y: number }; hotkey: string }
  /** The screen is being read and priced; `at` is beside the cursor. */
  | { status: 'busy'; at: { x: number; y: number }; hotkey: string };

export interface RevealBridge {
  onState(listener: (state: RevealState) => void): void;
}
