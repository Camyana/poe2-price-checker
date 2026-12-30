/**
 * Preload script: exposes `window.tradeMarket` (TradeMarketBridge in
 * src/shared/trade-market-ipc.ts) to the Trade market page (src/renderer/trade-market/market.ts)
 * and the Path of Building page (src/renderer/pob/pob.ts), which share the build and Compare.
 * It runs sandboxed with context isolation and only forwards calls over IPC, so keep logic out.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { TM_IPC, type CompareView, type InboxNews, type PlayersView, type PobTab, type TradeMarketBridge, type TradeMarketState, type TreeEditView } from '../shared/trade-market-ipc';

const bridge: TradeMarketBridge = {
  load: () => ipcRenderer.invoke(TM_IPC.load),
  onUpdate: (callback) => {
    ipcRenderer.on(TM_IPC.update, (_e, state: TradeMarketState) => callback(state));
  },
  onNavigate: (callback) => {
    ipcRenderer.on(TM_IPC.navigate, (_e, url: string) => callback(url));
  },
  openRecord: (key, league) => ipcRenderer.invoke(TM_IPC.openRecord, key, league),
  forget: (key, league) => ipcRenderer.invoke(TM_IPC.forget, key, league),
  clearHistory: () => ipcRenderer.invoke(TM_IPC.clearHistory),
  save: (name) => ipcRenderer.invoke(TM_IPC.save, name),
  openSaved: (id) => ipcRenderer.invoke(TM_IPC.openSaved, id),
  rename: (id, name) => ipcRenderer.invoke(TM_IPC.rename, id, name),
  remove: (id) => ipcRenderer.invoke(TM_IPC.remove, id),
  check: (id) => ipcRenderer.invoke(TM_IPC.check, id),
  openExternal: (url) => ipcRenderer.send(TM_IPC.openExternal, url),
  localBuilds: () => ipcRenderer.invoke(TM_IPC.localBuilds),
  loadBuild: (source) => ipcRenderer.invoke(TM_IPC.loadBuild, source),
  clearBuild: () => ipcRenderer.invoke(TM_IPC.clearBuild),
  similar: (slot, strictness) => ipcRenderer.invoke(TM_IPC.similar, slot, strictness),
  compare: (input) => ipcRenderer.invoke(TM_IPC.compare, input),
  compareSlot: (slot) => ipcRenderer.invoke(TM_IPC.compareSlot, slot),
  pickSkills: (ids) => ipcRenderer.invoke(TM_IPC.pickSkills, ids),
  retryPob: () => ipcRenderer.invoke(TM_IPC.retryPob),
  onCompareUpdate: (callback) => {
    ipcRenderer.on(TM_IPC.compareUpdate, (_e, view: CompareView) => callback(view));
  },
  pin: (input) => ipcRenderer.invoke(TM_IPC.pin, input),
  unpin: (id) => ipcRenderer.invoke(TM_IPC.unpin, id),
  openPin: (id) => ipcRenderer.invoke(TM_IPC.openPin, id),
  seenPins: () => ipcRenderer.invoke(TM_IPC.seenPins),
  copy: (text) => ipcRenderer.send(TM_IPC.copy, text),
  onInbox: (callback) => {
    ipcRenderer.on(TM_IPC.inbox, (_e, news: InboxNews) => callback(news));
  },
  openMarket: (url) => ipcRenderer.send(TM_IPC.openMarket, url),
  openPob: (tab) => ipcRenderer.send(TM_IPC.openPob, tab),
  tree: (version) => ipcRenderer.invoke(TM_IPC.tree, version),
  onPobTab: (callback) => {
    ipcRenderer.on(TM_IPC.pobTab, (_e, tab: PobTab) => callback(tab));
  },
  treeEdit: (input) => ipcRenderer.invoke(TM_IPC.treeEdit, input),
  onTreeUpdate: (callback) => {
    ipcRenderer.on(TM_IPC.treeUpdate, (_e, view: TreeEditView) => callback(view));
  },
  stashJewel: (input) => ipcRenderer.invoke(TM_IPC.stashJewel, input),
  unstashJewel: (id) => ipcRenderer.invoke(TM_IPC.unstashJewel, id),
  jewelData: () => ipcRenderer.invoke(TM_IPC.jewelData),
  jewelCheck: (text) => ipcRenderer.invoke(TM_IPC.jewelCheck, text),
  itemData: () => ipcRenderer.invoke(TM_IPC.itemData),
  itemCheck: (text) => ipcRenderer.invoke(TM_IPC.itemCheck, text),
  itemKnown: (lines) => ipcRenderer.invoke(TM_IPC.itemKnown, lines),
  itemFrom: (from) => ipcRenderer.invoke(TM_IPC.itemFrom, from),
  itemSheet: (text, slot, emptied) => ipcRenderer.invoke(TM_IPC.itemSheet, text, slot, emptied),
  stashItem: (input) => ipcRenderer.invoke(TM_IPC.stashItem, input),
  unstashItem: (id) => ipcRenderer.invoke(TM_IPC.unstashItem, id),
  setBuildEdits: (input) => ipcRenderer.invoke(TM_IPC.setBuildEdits, input),
  undoBuildEdit: (part) => ipcRenderer.invoke(TM_IPC.undoBuildEdit, part),
  resetBuildEdits: (part) => ipcRenderer.invoke(TM_IPC.resetBuildEdits, part),
  gemEdit: (edit) => ipcRenderer.invoke(TM_IPC.gemEdit, edit),
  gemData: () => ipcRenderer.invoke(TM_IPC.gemData),
  gemFits: (place) => ipcRenderer.invoke(TM_IPC.gemFits, place),
  gemRank: (request) => ipcRenderer.invoke(TM_IPC.gemRank, request),
  gemTip: (gem) => ipcRenderer.invoke(TM_IPC.gemTip, gem),
  players: () => ipcRenderer.invoke(TM_IPC.players),
  onPlayersUpdate: (callback) => {
    ipcRenderer.on(TM_IPC.playersUpdate, (_e, view: PlayersView) => callback(view));
  },
  playersPick: (pick) => ipcRenderer.invoke(TM_IPC.playersPick, pick),
  playersOpen: (open) => ipcRenderer.invoke(TM_IPC.playersOpen, open),
  playersRead: () => ipcRenderer.invoke(TM_IPC.playersRead),
  playersClosed: () => ipcRenderer.invoke(TM_IPC.playersClosed),
  playersSlots: () => ipcRenderer.invoke(TM_IPC.playersSlots),
  playersTrade: (slot, fight) => ipcRenderer.invoke(TM_IPC.playersTrade, slot, fight),
};

contextBridge.exposeInMainWorld('tradeMarket', bridge);
