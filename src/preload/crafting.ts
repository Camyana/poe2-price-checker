/**
 * Preload script: exposes `window.crafting` (CraftingBridge in
 * src/shared/crafting-ipc.ts) to the crafting simulator (src/renderer/crafting/crafting.ts).
 * It runs sandboxed with context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { CRAFTING_IPC, type CraftingBridge, type CraftingItemState, type CraftingPrices } from '../shared/crafting-ipc';

const bridge: CraftingBridge = {
  onItem: (listener) => {
    ipcRenderer.on(CRAFTING_IPC.item, (_event, state: CraftingItemState) => listener(state));
  },
  onPrices: (listener) => {
    ipcRenderer.on(CRAFTING_IPC.prices, (_event, prices: CraftingPrices) => listener(prices));
  },
  resize: (size) => ipcRenderer.send(CRAFTING_IPC.resize, size),
  setScale: (scale) => ipcRenderer.send(CRAFTING_IPC.scale, scale),
  close: () => ipcRenderer.send(CRAFTING_IPC.close),
};

contextBridge.exposeInMainWorld('crafting', bridge);
