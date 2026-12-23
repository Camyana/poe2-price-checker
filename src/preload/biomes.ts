/**
 * Preload script: exposes `window.biomes` (BiomesBridge in
 * src/shared/biomes-ipc.ts) to the biome panel (src/renderer/biomes/biomes.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { BIOMES_IPC, type BiomePanelState, type BiomesBridge } from '../shared/biomes-ipc';

const bridge: BiomesBridge = {
  onState: (listener) => {
    ipcRenderer.on(BIOMES_IPC.state, (_event, state: BiomePanelState) => listener(state));
  },
  setTaken: (taken) => ipcRenderer.send(BIOMES_IPC.setTaken, taken),
  setView: (view) => ipcRenderer.send(BIOMES_IPC.setView, view),
  resize: (height) => ipcRenderer.send(BIOMES_IPC.resize, height),
  close: () => ipcRenderer.send(BIOMES_IPC.close),
};

contextBridge.exposeInMainWorld('biomes', bridge);
