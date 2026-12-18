/**
 * Preload script: exposes `window.appearance` (AppearanceBridge in
 * src/shared/appearance-ipc.ts) to the Appearance window (src/renderer/appearance/appearance.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { APPEARANCE_IPC, type AppearanceBridge } from '../shared/appearance-ipc';

const bridge: AppearanceBridge = {
  get: () => ipcRenderer.invoke(APPEARANCE_IPC.get),
  set: (state) => ipcRenderer.invoke(APPEARANCE_IPC.set, state),
  reset: () => ipcRenderer.invoke(APPEARANCE_IPC.reset),
};

contextBridge.exposeInMainWorld('appearance', bridge);
