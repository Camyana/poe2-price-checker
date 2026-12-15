/**
 * Preload script: exposes `window.moneyGuides` (MoneyGuidesBridge in
 * src/shared/money-guides-ipc.ts) to the money making guides (src/renderer/money-guides/guides.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { MONEY_IPC, type MoneyGuidesBridge } from '../shared/money-guides-ipc';

const bridge: MoneyGuidesBridge = {
  load: (refresh) => ipcRenderer.invoke(MONEY_IPC.load, refresh === true),
  openLink: (guideId, index) => ipcRenderer.invoke(MONEY_IPC.openLink, guideId, index),
  openItem: (name) => ipcRenderer.invoke(MONEY_IPC.openItem, name),
  openSource: (url) => ipcRenderer.invoke(MONEY_IPC.openSource, url),
  openFilterDesigner: () => ipcRenderer.invoke(MONEY_IPC.openFilterDesigner),
};

contextBridge.exposeInMainWorld('moneyGuides', bridge);
