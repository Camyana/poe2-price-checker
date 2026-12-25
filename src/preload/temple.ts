/**
 * Preload script: exposes `window.temple` (TempleBridge in
 * src/shared/temple-ipc.ts) to the temple planner (src/renderer/temple/temple.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { TEMPLE_IPC, type TempleBridge, type TempleState } from '../shared/temple-ipc';

const bridge: TempleBridge = {
  onState: (listener) => {
    ipcRenderer.on(TEMPLE_IPC.state, (_event, state: TempleState) => listener(state));
  },
  panel: (place, held) => ipcRenderer.send(TEMPLE_IPC.panel, place, held),
  reread: () => ipcRenderer.send(TEMPLE_IPC.reread),
  close: () => ipcRenderer.send(TEMPLE_IPC.close),
};

contextBridge.exposeInMainWorld('temple', bridge);
