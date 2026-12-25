/**
 * Preload script: exposes `window.listings` (ListingsBridge in
 * src/shared/listings-ipc.ts) to the listings panel. It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { LISTINGS_IPC, type ListingsBridge, type ListingsState } from '../shared/listings-ipc';

const bridge: ListingsBridge = {
  onState: (listener) => {
    ipcRenderer.on(LISTINGS_IPC.state, (_event, state: ListingsState) => listener(state));
  },
  more: (key) => ipcRenderer.invoke(LISTINGS_IPC.more, key),
  copy: (key, index) => ipcRenderer.invoke(LISTINGS_IPC.copy, key, index),
  openSeller: (key, index) => ipcRenderer.send(LISTINGS_IPC.openSeller, key, index),
  openSearch: (key) => ipcRenderer.send(LISTINGS_IPC.openSearch, key),
  resize: (height) => ipcRenderer.send(LISTINGS_IPC.resize, height),
  close: () => ipcRenderer.send(LISTINGS_IPC.close),
};

contextBridge.exposeInMainWorld('listings', bridge);
