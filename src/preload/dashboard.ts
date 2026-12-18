/**
 * Preload script: exposes `window.dashboard` (DashboardBridge in
 * src/shared/dashboard-ipc.ts) to the dashboard (src/renderer/dashboard/dashboard.ts). It runs sandboxed with
 * context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { DASHBOARD_IPC, type DashboardBridge, type DashboardState } from '../shared/dashboard-ipc';

const bridge: DashboardBridge = {
  load: () => ipcRenderer.invoke(DASHBOARD_IPC.load),
  launch: (id) => ipcRenderer.invoke(DASHBOARD_IPC.launch, id),
  setCharacter: (name) => ipcRenderer.invoke(DASHBOARD_IPC.setCharacter, name),
  newSession: (on) => ipcRenderer.invoke(DASHBOARD_IPC.newSession, on === true),
  chooseLog: () => ipcRenderer.invoke(DASHBOARD_IPC.chooseLog),
  home: () => ipcRenderer.invoke(DASHBOARD_IPC.home),
  setArea: (area) => ipcRenderer.send(DASHBOARD_IPC.area, area),
  onUpdate: (listener) => {
    ipcRenderer.on(DASHBOARD_IPC.update, (_e, state: DashboardState) => listener(state));
  },
};

contextBridge.exposeInMainWorld('dashboard', bridge);
