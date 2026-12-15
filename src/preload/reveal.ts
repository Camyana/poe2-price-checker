/**
 * Preload script: exposes `window.reveal` (RevealBridge in
 * src/shared/reveal-ipc.ts) to the screen check badges (src/renderer/reveal/reveal.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { REVEAL_IPC, type RevealBridge, type RevealState } from '../shared/reveal-ipc';

const bridge: RevealBridge = {
  onState: (listener) => {
    ipcRenderer.on(REVEAL_IPC.state, (_event, state: RevealState) => listener(state));
  },
};

contextBridge.exposeInMainWorld('reveal', bridge);
