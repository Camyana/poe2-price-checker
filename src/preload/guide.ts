/**
 * Preload script: exposes `window.guide` (GuideBridge in
 * src/shared/guide-ipc.ts) to the campaign guide overlay (src/renderer/guide/guide.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { GUIDE_IPC, type GuideBridge, type GuideState } from '../shared/guide-ipc';

const bridge: GuideBridge = {
  onState: (listener) => {
    ipcRenderer.on(GUIDE_IPC.state, (_event, state: GuideState) => listener(state));
  },
  next: () => ipcRenderer.send(GUIDE_IPC.next),
  prev: () => ipcRenderer.send(GUIDE_IPC.prev),
  lock: () => ipcRenderer.send(GUIDE_IPC.lock),
  unlock: () => ipcRenderer.send(GUIDE_IPC.unlock),
  hover: (over) => ipcRenderer.send(GUIDE_IPC.hover, over),
  resize: (height) => ipcRenderer.send(GUIDE_IPC.resize, height),
};

contextBridge.exposeInMainWorld('guide', bridge);
