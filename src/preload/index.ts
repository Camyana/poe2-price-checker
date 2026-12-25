/**
 * Preload script: exposes `window.overlay` (OverlayBridge in
 * src/shared/ipc.ts) to the price check overlay (src/renderer/overlay.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type OverlayBridge, type OverlayState } from '../shared/ipc';
import type { WeighReport } from '../core/pricing/stat-weights';

const bridge: OverlayBridge = {
  onState: (listener) => {
    ipcRenderer.on(IPC.state, (_event, state: OverlayState) => listener(state));
  },
  rerun: (draft) => ipcRenderer.send(IPC.rerun, draft),
  retry: () => ipcRenderer.send(IPC.retry),
  history: (draft, range, currency) => ipcRenderer.invoke(IPC.history, draft, range, currency),
  openExternal: (url) => ipcRenderer.send(IPC.openExternal, url),
  close: () => ipcRenderer.send(IPC.close),
  resize: (height, sideWidth) => ipcRenderer.send(IPC.resize, height, sideWidth),
  passThrough: (on) => ipcRenderer.send(IPC.passThrough, on),
  setExactMins: (exact) => ipcRenderer.send(IPC.setExactMins, exact),
  wantKeyboard: () => ipcRenderer.send(IPC.wantKeyboard),
  onOpenTrade: (listener) => {
    ipcRenderer.on(IPC.openTrade, () => ipcRenderer.send(IPC.openTradeDone, listener()));
  },
  onUniqueArt: (listener) => {
    ipcRenderer.on(IPC.uniqueArt, (_event, art: Record<string, string>) => listener(art));
  },
  weigh: (draft) => ipcRenderer.send(IPC.weigh, draft),
  onWeights: (listener) => {
    ipcRenderer.on(IPC.weights, (_event, report: WeighReport) => listener(report));
  },
  toggleListings: () => ipcRenderer.send(IPC.toggleListings),
  onListingsOpen: (listener) => {
    ipcRenderer.on(IPC.listingsOpen, (_event, open: boolean) => listener(open));
  },
};

contextBridge.exposeInMainWorld('overlay', bridge);
