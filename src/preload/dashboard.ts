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
  captureKey: (id) => ipcRenderer.invoke(DASHBOARD_IPC.captureKey, id),
  pressKey: (press) => ipcRenderer.invoke(DASHBOARD_IPC.pressKey, press),
  editKey: (id, action) => ipcRenderer.invoke(DASHBOARD_IPC.editKey, id, action),
  toggleGuide: () => ipcRenderer.invoke(DASHBOARD_IPC.toggleGuide),
  account: () => ipcRenderer.invoke(DASHBOARD_IPC.account),
  settingsFile: (action) => ipcRenderer.invoke(DASHBOARD_IPC.settingsFile, action),
  mapsPreview: (settings) => ipcRenderer.invoke(DASHBOARD_IPC.mapsPreview, settings),
  mapsSetup: (settings) => ipcRenderer.invoke(DASHBOARD_IPC.mapsSetup, settings),
  mapsEnable: (on) => ipcRenderer.invoke(DASHBOARD_IPC.mapsEnable, on === true),
  mapsRecording: (settings) => ipcRenderer.invoke(DASHBOARD_IPC.mapsRecording, settings),
  mapsFfmpeg: (action) => ipcRenderer.invoke(DASHBOARD_IPC.mapsFfmpeg, action),
  mapsFolder: (action) => ipcRenderer.invoke(DASHBOARD_IPC.mapsFolder, action),
  mapsClip: (runId, drop, pick) => ipcRenderer.invoke(DASHBOARD_IPC.mapsClip, runId, drop, pick),
  mapsOpen: (runId, target, how) => ipcRenderer.invoke(DASHBOARD_IPC.mapsOpen, runId, target, how),
  mapsStar: (runId, on) => ipcRenderer.invoke(DASHBOARD_IPC.mapsStar, runId, on === true),
  mapsClipAt: (runId, pick) => ipcRenderer.invoke(DASHBOARD_IPC.mapsClipAt, runId, pick),
  mapsDeleteVideo: (runId) => ipcRenderer.invoke(DASHBOARD_IPC.mapsDeleteVideo, runId),
  mapsEnd: (runId) => ipcRenderer.invoke(DASHBOARD_IPC.mapsEnd, runId),
  mapsMontage: (request) => ipcRenderer.invoke(DASHBOARD_IPC.mapsMontage, request),
  appUpdate: (action) => ipcRenderer.invoke(DASHBOARD_IPC.appUpdate, action),
  setArea: (area) => ipcRenderer.send(DASHBOARD_IPC.area, area),
  onUpdate: (listener) => {
    ipcRenderer.on(DASHBOARD_IPC.update, (_e, state: DashboardState) => listener(state));
  },
};

contextBridge.exposeInMainWorld('dashboard', bridge);
