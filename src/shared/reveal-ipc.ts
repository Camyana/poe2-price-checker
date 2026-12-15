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
      currency: string;
      source: string;
      best?: number;
      warning?: string;
      hotkey: string;
    }
  | { status: 'message'; message: string; at: { x: number; y: number }; hotkey: string }
  /** The screen is being read and priced; `at` is beside the cursor. */
  | { status: 'busy'; at: { x: number; y: number }; hotkey: string };

export interface RevealBridge {
  onState(listener: (state: RevealState) => void): void;
}
