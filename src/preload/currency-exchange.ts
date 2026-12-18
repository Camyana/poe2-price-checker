/**
 * Preload script: exposes `window.currencyExchange` (CurrencyExchangeBridge in
 * src/shared/currency-exchange-ipc.ts) to the currency exchange window (src/renderer/currency-exchange/exchange.ts).
 * It runs sandboxed with context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { CX_IPC, type CurrencyExchangeBridge } from '../shared/currency-exchange-ipc';

const bridge: CurrencyExchangeBridge = {
  load: (refresh) => ipcRenderer.invoke(CX_IPC.load, refresh === true),
  history: (id, range, currency) => ipcRenderer.invoke(CX_IPC.history, id, range, currency),
  openTrade: (id) => ipcRenderer.invoke(CX_IPC.openTrade, id),
  minimize: () => ipcRenderer.send(CX_IPC.minimize),
  onSelect: (callback) => {
    ipcRenderer.on(CX_IPC.select, (_e, name: string) => callback(name));
  },
};

contextBridge.exposeInMainWorld('currencyExchange', bridge);
