import { contextBridge, ipcRenderer } from 'electron';
import { REVEAL_IPC, type RevealBridge, type RevealState } from '../shared/reveal-ipc';

const bridge: RevealBridge = {
  onState: (listener) => {
    ipcRenderer.on(REVEAL_IPC.state, (_event, state: RevealState) => listener(state));
  },
};

contextBridge.exposeInMainWorld('reveal', bridge);
