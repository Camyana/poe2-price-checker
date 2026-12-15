/**
 * Preload script: exposes `window.tiers` (TiersBridge in
 * src/shared/tiers-ipc.ts) to the mod tier panel (src/renderer/tiers/tiers.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { TIERS_IPC, type TiersBridge, type TiersState } from '../shared/tiers-ipc';

const bridge: TiersBridge = {
  onState: (listener) => {
    ipcRenderer.on(TIERS_IPC.state, (_event, state: TiersState) => listener(state));
  },
  resize: (height) => ipcRenderer.send(TIERS_IPC.resize, height),
  close: () => ipcRenderer.send(TIERS_IPC.close),
};

contextBridge.exposeInMainWorld('tiers', bridge);
