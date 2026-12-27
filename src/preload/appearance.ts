/**
 * Preload script: exposes `window.appearance` (AppearanceBridge in
 * src/shared/appearance-ipc.ts) to the Appearance window (src/renderer/appearance/appearance.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { APPEARANCE_IPC, type AppearanceBridge, type OwnThemes } from '../shared/appearance-ipc';

const bridge: AppearanceBridge = {
  get: () => ipcRenderer.invoke(APPEARANCE_IPC.get),
  set: (state) => ipcRenderer.invoke(APPEARANCE_IPC.set, state),
  reset: () => ipcRenderer.invoke(APPEARANCE_IPC.reset),
  themes: () => ipcRenderer.invoke(APPEARANCE_IPC.themes),
  onThemes: (callback) => void ipcRenderer.on(APPEARANCE_IPC.themesChanged, (_e, own: OwnThemes) => callback(own)),
  createTheme: (from) => ipcRenderer.invoke(APPEARANCE_IPC.createTheme, from),
  saveTheme: (id, content) => ipcRenderer.invoke(APPEARANCE_IPC.saveTheme, id, content),
  deleteTheme: (id) => ipcRenderer.invoke(APPEARANCE_IPC.deleteTheme, id),
  pasteTheme: () => ipcRenderer.invoke(APPEARANCE_IPC.pasteTheme),
  copyTheme: (id) => ipcRenderer.invoke(APPEARANCE_IPC.copyTheme, id),
  choosePicture: () => ipcRenderer.invoke(APPEARANCE_IPC.choosePicture),
  openThemes: () => ipcRenderer.invoke(APPEARANCE_IPC.openThemes),
  copyInstructions: () => ipcRenderer.invoke(APPEARANCE_IPC.copyInstructions),
};

contextBridge.exposeInMainWorld('appearance', bridge);
