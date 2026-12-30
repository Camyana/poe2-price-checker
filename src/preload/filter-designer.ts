/**
 * Preload script: exposes `window.filterDesigner` (FilterDesignerBridge in
 * src/shared/filter-designer-ipc.ts) to the loot filter designer (src/renderer/filter-designer/). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { FD_IPC, type FilterDesignerBridge, type PriceUpdateEvent } from '../shared/filter-designer-ipc';

const bridge: FilterDesignerBridge = {
  listFilters: () => ipcRenderer.invoke(FD_IPC.listFilters),
  readFilter: (path) => ipcRenderer.invoke(FD_IPC.readFilter, path),
  openDialog: () => ipcRenderer.invoke(FD_IPC.openDialog),
  saveFilter: (path, text) => ipcRenderer.invoke(FD_IPC.saveFilter, path, text),
  saveAs: (text, name) => ipcRenderer.invoke(FD_IPC.saveAs, text, name),
  renameFilter: (path, name) => ipcRenderer.invoke(FD_IPC.renameFilter, path, name),
  catalog: () => ipcRenderer.invoke(FD_IPC.catalog),
  uniques: () => ipcRenderer.invoke(FD_IPC.uniques),
  openFolder: () => ipcRenderer.invoke(FD_IPC.openFolder),
  alertSounds: () => ipcRenderer.invoke(FD_IPC.alertSounds),
  locateGame: () => ipcRenderer.invoke(FD_IPC.locateGame),
  ttsClips: () => ipcRenderer.invoke(FD_IPC.ttsClips),
  ttsClip: (file) => ipcRenderer.invoke(FD_IPC.ttsClip, file),
  ttsSettings: () => ipcRenderer.invoke(FD_IPC.ttsSettings),
  saveTtsSettings: (settings) => ipcRenderer.invoke(FD_IPC.saveTtsSettings, settings),
  voicePacks: () => ipcRenderer.invoke(FD_IPC.voicePacks),
  voiceClip: (pack, file) => ipcRenderer.invoke(FD_IPC.voiceClip, pack, file),
  installVoice: (pack, scale) => ipcRenderer.invoke(FD_IPC.installVoice, pack, scale),
  soundFiles: () => ipcRenderer.invoke(FD_IPC.soundFiles),
  soundFile: (path) => ipcRenderer.invoke(FD_IPC.soundFile, path),
  addSound: (name, bytes) => ipcRenderer.invoke(FD_IPC.addSound, name, bytes),
  market: (refresh) => ipcRenderer.invoke(FD_IPC.market, refresh === true),
  priceUpdates: () => ipcRenderer.invoke(FD_IPC.priceUpdates),
  setPriceUpdates: (change) => ipcRenderer.invoke(FD_IPC.setPriceUpdates, change),
  onPriceUpdate: (update) => void ipcRenderer.on(FD_IPC.priceUpdate, (_e, event: PriceUpdateEvent) => update(event)),
  starterFilter: () => ipcRenderer.invoke(FD_IPC.starterFilter),
  shareCode: (shared) => ipcRenderer.invoke(FD_IPC.shareCode, shared),
  readShareCode: (pasted) => ipcRenderer.invoke(FD_IPC.readShareCode, pasted),
  addFilter: (name, text) => ipcRenderer.invoke(FD_IPC.addFilter, name, text),
  styles: () => ipcRenderer.invoke(FD_IPC.styles),
  saveStyle: (file, text) => ipcRenderer.invoke(FD_IPC.saveStyle, file, text),
  removeStyle: (file) => ipcRenderer.invoke(FD_IPC.removeStyle, file),
  openStyles: () => ipcRenderer.invoke(FD_IPC.openStyles),
  onStylesChanged: (changed) => void ipcRenderer.on(FD_IPC.stylesChanged, () => changed()),
  reloadInGame: (fileName) => ipcRenderer.invoke(FD_IPC.reloadInGame, fileName),
};

contextBridge.exposeInMainWorld('filterDesigner', bridge);
