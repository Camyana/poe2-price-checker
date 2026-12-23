/**
 * Preload script: exposes `window.baseValues` (BaseValuesBridge in
 * src/shared/base-values-ipc.ts) to the Valuable bases page (src/renderer/base-values/bases.ts).
 * It runs sandboxed with context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { BV_IPC, type BaseValuesBridge, type BaseValuesView } from '../shared/base-values-ipc';

const bridge: BaseValuesBridge = {
  load: () => ipcRenderer.invoke(BV_IPC.load),
  update: () => ipcRenderer.invoke(BV_IPC.update),
  stop: () => ipcRenderer.invoke(BV_IPC.stop),
  openTrade: (key, level) => ipcRenderer.invoke(BV_IPC.openTrade, key, level),
  onView: (callback) => {
    ipcRenderer.on(BV_IPC.view, (_e, view: BaseValuesView) => callback(view));
  },
};

contextBridge.exposeInMainWorld('baseValues', bridge);
