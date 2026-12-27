/**
 * Preload script: exposes `window.sales` (SalesBridge in
 * src/shared/sales-ipc.ts) to the My sales window (src/renderer/sales/sales.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { SALES_IPC, type SalesBridge, type SalesView } from '../shared/sales-ipc';

const bridge: SalesBridge = {
  load: () => ipcRenderer.invoke(SALES_IPC.load),
  onUpdate: (listener) => {
    ipcRenderer.on(SALES_IPC.update, (_e, view: SalesView) => listener(view));
  },
  setAccount: (account) => ipcRenderer.invoke(SALES_IPC.setAccount, account),
  changeSettings: (change) => ipcRenderer.invoke(SALES_IPC.changeSettings, change),
  scan: () => ipcRenderer.invoke(SALES_IPC.scan),
  checkUnpriced: () => ipcRenderer.invoke(SALES_IPC.checkUnpriced),
  checkAll: () => ipcRenderer.invoke(SALES_IPC.checkAll),
  checkOne: (id) => ipcRenderer.invoke(SALES_IPC.checkOne, id),
  stop: () => ipcRenderer.invoke(SALES_IPC.stop),
  detail: (id) => ipcRenderer.invoke(SALES_IPC.detail, id),
  openTrade: (id) => ipcRenderer.invoke(SALES_IPC.openTrade, id),
};

contextBridge.exposeInMainWorld('sales', bridge);
