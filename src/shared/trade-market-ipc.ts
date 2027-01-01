/**
 * IPC contract of the Trade market page: channel names and payload types shared by
 * src/main/trade-market.ts, src/preload/trade-market.ts and src/renderer/trade-market/market.ts.
 * A new call touches all four files ("Add an IPC call" in AGENTS.md).
 *
 * The trade site itself runs in a <webview> on the page; its own guest
 * preload (src/preload/trade-guest.ts) only adds a Compare button to each
 * listing and tells the page which one was pressed (COMPARE_MESSAGE).
 */
import type { BuildChange, ItemDiff } from '../core/pob/compare';
import type { StatGroup } from '../core/pob/stats';
import type { EngineGroup, GemChange, GemEdit, GemFits, GemRank, GemTipLine, GemTry, PobGemData } from '../core/pob/gems';
import type { ItemCheck, ItemData } from '../core/pob/item-maker';
import type { ItemSocket } from '../core/pob/item-sockets';
import type { JewelData } from '../core/pob/jewel-maker';
import type { modTone, PlayerKind, VerdictTone } from '../core/pob/players';
import type { PobPassives, TreeLayout, TreePoints } from '../core/pob/tree';
import type { Vitals } from '../core/pob/vitals';
import type { SavedCheck, TradeKind } from '../core/trade-market/records';

export const TM_IPC = {
  /** invoke: the whole page state (TradeMarketState). */
  load: 'trade-market:load',
  /** main -> renderer: the state changed (TradeMarketState). */
  update: 'trade-market:update',
  /** main -> renderer: load this address in the trade view (a search opened from elsewhere in the app). */
  navigate: 'trade-market:navigate',
  /** invoke(key, league): the address that runs a history search again. */
  openRecord: 'trade-market:open-record',
  /** invoke(key, league): takes a search off the history. */
  forget: 'trade-market:forget',
  /** invoke: empties the history. */
  clearHistory: 'trade-market:clear-history',
  /** invoke(name?): saves the search on show. */
  save: 'trade-market:save',
  /** invoke(id): the address that runs a saved search, in the league on show. */
  openSaved: 'trade-market:open-saved',
  /** invoke(id, name): renames a saved search. */
  rename: 'trade-market:rename',
  /** invoke(id): deletes a saved search. */
  remove: 'trade-market:remove',
  /** invoke(id): runs a saved search in the background: listings, cheapest, new since last time. */
  check: 'trade-market:check',
  /** send(url): opens an address in the browser (the trade site, poe.ninja, pobb.in and Path of Building's page only). */
  openExternal: 'trade-market:open-external',
  /** invoke: the builds in Path of Building's folder (LocalBuild[]). */
  localBuilds: 'trade-market:local-builds',
  /** invoke(source): loads a build (BuildSource) and shows it. */
  loadBuild: 'trade-market:load-build',
  /** invoke: forgets the build. */
  clearBuild: 'trade-market:clear-build',
  /** invoke(slot, strictness): the address of a search for items like the one in a build slot. */
  similar: 'trade-market:similar',
  /** invoke(input): compares an item with the build (CompareInput). */
  compare: 'trade-market:compare',
  /** invoke(slot): compares the last item against another slot. */
  compareSlot: 'trade-market:compare-slot',
  /** invoke(ids): the skills Compare shows sheet DPS for (SkillOption ids); answers the compare on show again (CompareResult). */
  pickSkills: 'trade-market:pick-skills',
  /** invoke: looks for Path of Building again, downloads it if need be, and starts it. */
  retryPob: 'trade-market:retry-pob',
  /** main -> renderer: the compare on show got Path of Building's numbers (CompareView). */
  compareUpdate: 'trade-market:compare-update',
  /** invoke(PinInput): pins a listing or the item in Compare (PinResult). */
  pin: 'trade-market:pin',
  /** invoke(id): takes a pin off. */
  unpin: 'trade-market:unpin',
  /** invoke(id): the address that finds a pinned listing on the trade site (its search, narrowed to the seller). */
  openPin: 'trade-market:open-pin',
  /** invoke: everything pinned has been looked at (no more "new" marks). */
  seenPins: 'trade-market:seen-pins',
  /** send(text): copies a pin's whisper. */
  copy: 'trade-market:copy',
  /** main -> renderer: something came in through the inbox (InboxNews). */
  inbox: 'trade-market:inbox',
  /** send(url): shows a trade site address in the Trade market (from the Path of Building page); '' just opens it. */
  openMarket: 'trade-market:open-market',
  /** send(tab?): opens the Path of Building page (on a tab: PobTab). */
  openPob: 'trade-market:open-pob',
  /** main -> renderer: the Path of Building page should show this tab (PobTab). */
  pobTab: 'trade-market:pob-tab',
  /** invoke(version): the passive tree of that TreeData version, with its icons when PoB is on this PC (TreeResult). */
  tree: 'trade-market:tree',
  /** The Path of Building page's passive tree: take or drop a passive, undo, put a jewel in a socket (TreeEditInput). */
  treeEdit: 'trade-market:tree-edit',
  /** main -> page: the tree's edits worked out (Path of Building's numbers arrive a moment after the edit). */
  treeUpdate: 'trade-market:tree-update',
  /** Keep a jewel in the jewel stash (StashInput). */
  stashJewel: 'trade-market:stash-jewel',
  /** Take a jewel out of the stash. */
  unstashJewel: 'trade-market:unstash-jewel',
  /** invoke: what the jewel maker offers, from Path of Building (JewelDataResult). */
  jewelData: 'trade-market:jewel-data',
  /** invoke(text): a made jewel as Path of Building reads it, and its card (JewelCheckResult). */
  jewelCheck: 'trade-market:jewel-check',
  /** invoke: what the item maker offers, from Path of Building (ItemDataResult). */
  itemData: 'trade-market:item-data',
  /** invoke(text): an item as Path of Building reads it (ItemCheckResult). */
  itemCheck: 'trade-market:item-check',
  /** invoke(lines): for each, whether Path of Building understands it. */
  itemKnown: 'trade-market:item-known',
  /** invoke(ItemFrom): an item to edit, in Path of Building's text (ItemFromResult). */
  itemFrom: 'trade-market:item-from',
  /** invoke(text, slot): Path of Building's sheet with the item in that slot of the build (SheetState). */
  itemSheet: 'trade-market:item-sheet',
  /** invoke(StashItemInput): keeps a made item, or saves over one kept before (StashResult). */
  stashItem: 'trade-market:stash-item',
  /** invoke(id): takes a made item off the list. */
  unstashItem: 'trade-market:unstash-item',
  /** invoke(BuildEditsInput): changes what the build wears (BuildEditResult). */
  setBuildEdits: 'trade-market:set-build-edits',
  /** invoke(part): takes the last change to the build's gems or items back (BuildEditResult). */
  undoBuildEdit: 'trade-market:undo-build-edit',
  /** invoke(part): puts the build's own gems or items back, or both (BuildEditResult). */
  resetBuildEdits: 'trade-market:reset-build-edits',
  /** invoke(GemEdit): one change to the build's gems, made by Path of Building (BuildEditResult). */
  gemEdit: 'trade-market:gem-edit',
  /** invoke: every gem that can be picked (GemDataResult). */
  gemData: 'trade-market:gem-data',
  /** invoke(GemPlace): the gems that can go in a place (GemFitsResult). */
  gemFits: 'trade-market:gem-fits',
  /** invoke(GemTry): a skill's DPS with each of a few gems tried in a place (GemRankResult). */
  gemRank: 'trade-market:gem-rank',
  /** invoke(GemTipInput): Path of Building's tooltip for a gem (its lines, none when it has none). */
  gemTip: 'trade-market:gem-tip',
  /** invoke: the Players like you tab (PlayersView); starts working out what isn't yet. */
  players: 'trade-market:players',
  /** main -> renderer: more of it is known (PlayersView). */
  playersUpdate: 'trade-market:players-update',
  /** invoke(PlayersPick): measures the build by another skill or part of one (PlayersView). */
  playersPick: 'trade-market:players-pick',
  /** invoke(PlayersOpen): the address of the poe.ninja page to show, for the group asked for (UrlResult). */
  playersOpen: 'trade-market:players-open',
  /** invoke: reads the poe.ninja page on show again (PlayersView). */
  playersRead: 'trade-market:players-read',
  /** invoke: the poe.ninja page is put away. */
  playersClosed: 'trade-market:players-closed',
  /** invoke: works out the best stats for each slot (PlayersView). */
  playersSlots: 'trade-market:players-slots',
  /** invoke(slot, fight): the address of a trade search for a slot's best stats (UrlResult). */
  playersTrade: 'trade-market:players-trade',
} as const;

/** What the trade site's listings send the page (ipcRenderer.sendToHost) when Compare is pressed: the listing's id. */
export const COMPARE_MESSAGE = 'poe2pc:compare';
/** ... and when Pin is pressed: the listing's id. */
export const PIN_MESSAGE = 'poe2pc:pin';

export interface TradeRecordView {
  key: string;
  kind: TradeKind;
  league: string;
  title: string;
  details: string[];
  total?: number;
  at: number;
  runs: number;
  /** A saved search is the same search (its id). */
  savedId?: string;
  /** Who sent it, when it came in through the inbox ("Claude"), and what they said about it. */
  from?: string;
  note?: string;
  /** Sent in and not opened yet. */
  unseen?: boolean;
}

/** A pinned listing or item. */
export interface PinView {
  id: string;
  card: ItemCard;
  name?: string;
  base: string;
  /** "12 exalted". */
  price?: string;
  /** The seller's account and last character. */
  seller?: string;
  character?: string;
  /** Whisper text, for a listing traded in person. */
  whisper?: string;
  /** Instant buyout (Travel to Hideout). */
  instant?: boolean;
  /** When the listing went up (ISO). */
  listedAt?: string;
  league?: string;
  pinnedAt: number;
  /** It's a trade listing (Open finds it by its seller). */
  listing: boolean;
  /** Open has something to search for. */
  canOpen: boolean;
  from?: string;
  note?: string;
  unseen?: boolean;
}

/** What to pin: a listing in the trade view (its id), or the item on show in Compare. */
export type PinInput = { source: 'listing'; id: string } | { source: 'compared' };

export type PinResult = { ok: true; state: TradeMarketState; pinned: string } | { ok: false; message: string };

/** What came in through the inbox, for a toast. */
export interface InboxNews {
  from: string;
  searches: number;
  pins: number;
}

export interface SavedSearchView {
  id: string;
  name: string;
  kind: TradeKind;
  league: string;
  title: string;
  details: string[];
  savedAt: number;
  check?: Omit<SavedCheck, 'seen'>;
  /** A check is running. */
  checking?: boolean;
  /** The last check failed, and why. */
  error?: string;
}

/** The search on show in the trade view, once the site ran it. */
export interface CurrentSearch {
  key: string;
  kind: TradeKind;
  league: string;
  title: string;
  details: string[];
  total?: number;
  /** It is saved, under this id. */
  savedId?: string;
}

export interface TradeMarketState {
  /**
   * Counts up each time main reads the state. An update and a call's answer can reach a page out of order (they
   * travel apart), so a page keeps the newest and drops one older than what it shows.
   */
  stamp: number;
  /** The trade site's address ("https://www.pathofexile.com"). */
  baseUrl: string;
  realm: string;
  /** The app's trade league (the trade view opens in it). */
  league: string;
  /** The trade view's first page. */
  homeUrl: string;
  history: TradeRecordView[];
  saved: SavedSearchView[];
  pins: PinView[];
  current?: CurrentSearch;
  build: BuildState;
  /** Jewels kept to try in the passive tree's sockets, newest first. */
  jewels: StashJewelView[];
  /** Items made in the app (My items), newest first. */
  items: MadeItemView[];
  /** Why the trade league couldn't be found, when it couldn't. */
  warning?: string;
}

/** A build in Path of Building's own folder. */
export interface LocalBuild {
  /** Its path, as the app found it (sent back to load it). */
  file: string;
  /** The file name without .xml, with its sub folder ("Mercenary/Duskwalker"). */
  name: string;
  modified: number;
}

/** Where a build comes from: a file in PoB's folder, or pasted text (a link, a code or XML). */
export type BuildSource = { kind: 'file'; file: string } | { kind: 'text'; text: string };

/** An item drawn on the page: a build's, or one to compare. */
export interface ItemCard {
  rarity: string;
  name?: string;
  base: string;
  itemClass?: string;
  /** Item art URL (poe.ninja and trade listings have it). */
  icon?: string;
  /** "Energy Shield: 178", "Quality: +20%". */
  properties: string[];
  requirements?: string;
  itemLevel?: number;
  mods: { text: string; source: string }[];
  flags: string[];
  /** Its rune sockets, when it has any. */
  sockets?: ItemSocket[];
}

export interface BuildSlotView {
  slot: string;
  /** "Main hand", "Ring 1", "Jewel 3". */
  label: string;
  group: 'gear' | 'weapon' | 'swap' | 'flask' | 'charm' | 'jewel';
  item: ItemCard;
}

export interface BuildView {
  /** Where it came from, for the header: "poe.ninja: Trapwright", "PoB: Mercenary.xml". */
  label: string;
  /** "Infiltrator (Shadow), level 96, Gas Arrow". */
  summary: string;
  className: string;
  ascendancy?: string;
  level: number;
  /** The weapon set in use (1 or 2): its slots draw in the hands, the other set as the swap. */
  weaponSet: 1 | 2;
  slots: BuildSlotView[];
  /** A few of PoB's totals for the header: life, ES, resistances. */
  stats: { label: string; value: string }[];
  /** The build's numbers in groups, as PoB's side panel lists them (the Path of Building page). */
  sheet: StatGroup[];
  /** The few numbers the simple view draws; none until PoB has worked the build out (poe.ninja's builds come without totals). */
  vitals?: Vitals;
  /** What it was loaded from, to load it again (a poe.ninja character changes as it's played). */
  source?: BuildSource;
  /** The passives taken on its tree (the Path of Building page's Passive tree tab). */
  passives?: PobPassives;
}

export interface BuildState {
  view?: BuildView;
  loading?: boolean;
  /** What the load waits for, when it's the player ("Press Copy PoB code..."). */
  waiting?: string;
  error?: string;
  /** Path of Building's own calculations: found, starting, ready. */
  engine: PobEngineView;
  /** The build's skills, once Path of Building read the build. */
  skills?: SkillOption[];
  /** The skills Compare shows sheet DPS for (SkillOption ids). */
  picked: string[];
  /** The build's damage: the hardest hitting part of its main skill's group, as PoB works it out. */
  damage?: BuildDamage;
  /** The build's skills with every gem, off ones too, once Path of Building read the build. */
  gems?: GemsView;
  /** What was changed in the app: its gems and what it wears. None when nothing was. */
  edits?: BuildEditsView;
}

/** The number a build's damage goes by. */
export interface BuildDamage {
  /** The skill (SkillOption id). */
  id: string;
  name: string;
  /** The part of the skill that does it ("Explosion"). */
  part?: string;
  dps: number;
}

/** How the app's Path of Building (PoE2) engine is doing. */
export interface PobEngineView {
  /**
   * missing: no copy of PoB, and one couldn't be downloaded (message says why);
   * idle: not started yet; downloading: getting a copy (progress, only when
   * the one the app ships isn't there); starting: loading its data or the build.
   */
  state: 'missing' | 'idle' | 'downloading' | 'starting' | 'ready' | 'failed';
  /** PoB's version ("0.27.0"). */
  version?: string;
  message?: string;
  /** Percent, while downloading. */
  progress?: number;
}

/** A skill of the build that Compare can show sheet DPS for. */
export interface SkillOption {
  /** "group:skill". */
  id: string;
  name: string;
  /** The build's main skill in Path of Building. */
  main: boolean;
  /** The skill's level, as PoB works it out (gem level plus bonuses). */
  level?: number;
  /** The skill's gem and the rest of its group, as the game's skill panel shows them. */
  gems?: GemView[];
  /**
   * The skill's parts when it has more than one, each with its own numbers
   * (Gas Arrow: Arrow, Gas Cloud, Explosion); PoB calls them stat sets.
   */
  parts?: SkillPart[];
  /** The skill the group is built around, when this one comes with it ("Projected Mirage" for its Gas Arrow). */
  via?: string;
  /** The weapon sets the skill can be used with, when not all of them (a weapon's own skill). */
  weaponSets?: number[];
}

/** One part of a skill (a PoB stat set). */
export interface SkillPart {
  /** "group:skill:statSet". */
  id: string;
  name: string;
  /** The part the build has chosen in Path of Building. */
  selected: boolean;
}

/** One gem in a skill's group. */
export interface GemView {
  name: string;
  /** Image URL: the game's skill icon (from PoB) or the gem's art (from poe.ninja); a coloured gem when neither. */
  icon?: string;
  /** The attribute the gem's colour follows. */
  colour?: 'str' | 'dex' | 'int';
  level?: number;
  support: boolean;
  /** The skill's own gem. */
  active?: boolean;
}

/** One line of Path of Building's sheet, before and after the swap (raw values; fmt is PoB's own format). */
export interface SheetRow {
  stat: string;
  label: string;
  before: number;
  after: number;
  /** PoB's printf format: "d", ".1f", "d%%", "+.1f%%", ".2fs". */
  fmt: string;
  /** Shown value = value * scale + offset. */
  scale: number;
  offset: number;
  lowerIsBetter: boolean;
  /** PoB shows the change as a percentage too. */
  percent: boolean;
  overCapBefore?: number;
  overCapAfter?: number;
}

/** A picked skill's sheet: one entry per part (just one for most skills). */
export interface SheetSkill {
  /** The SkillOption id ("group:skill"). */
  id: string;
  name: string;
  parts: SheetPart[];
  /** The weapon set it was worked out with, when the build uses both sets. */
  weaponSet?: number;
  /** The new weapon goes in another set than the one this skill is used with, so it can't change it. */
  otherSet?: boolean;
  /** The skill it was swapped for: "before" is that one's numbers. */
  was?: string;
  /** The build as imported didn't have it: there is no "before". */
  fresh?: boolean;
}

export interface SheetPart {
  /** "group:skill:statSet". */
  id: string;
  /** The part's name, for a skill with more than one ("Explosion"). */
  name?: string;
  rows: SheetRow[];
  error?: string;
}

/** Path of Building's sheet before and after the swap, in the page's three tabs. */
export interface SheetCompare {
  /** The weapon set the new item goes in (a weapon); everything is worked out with that set in hand. */
  itemSet?: number;
  offence: SheetSkill[];
  defence: SheetRow[];
  other: SheetRow[];
}

export type SheetState =
  | { state: 'working' }
  | { state: 'done'; sheet: SheetCompare }
  | { state: 'failed'; message: string }
  /** No Path of Building to ask (missing), or nothing to ask it (no slot). */
  | { state: 'unavailable'; message: string };

/** What to compare: a listing in the trade view (its id), or item text pasted in (from the game or PoB). */
export type CompareInput = { source: 'listing'; id: string } | { source: 'text'; text: string } | { source: 'pin'; id: string };

export interface CompareView {
  /** Which compare this is (updates for an older one are dropped). */
  key: string;
  item: ItemCard;
  /** Where it came from: "Listed for 12 exalted", "Pasted item". */
  origin: string;
  /** The slots it can go in, best guess first. */
  slots: string[];
  /** The slot it is compared against now. */
  slot?: string;
  /** What's in that slot (nothing when it's empty). */
  replaces?: ItemCard;
  diff?: ItemDiff;
  effect?: BuildChange[];
  /** Path of Building's own numbers, which arrive a moment after the rest (compareUpdate). */
  sheet?: SheetState;
  /** The item's pin, when it is pinned. */
  pinId?: string;
}

/** needsBuild: no build is loaded yet (the page asks for one, then compares). */
export type CompareResult = { ok: true; view: CompareView } | { ok: false; message: string; needsBuild?: boolean };

/** How close "items like this" are: 80% of its values, its values or better, or 10% better. */
export type Strictness = 'close' | 'same' | 'better';

export type UrlResult = { ok: true; url: string } | { ok: false; message: string };

export interface TradeMarketBridge {
  load(): Promise<TradeMarketState>;
  onUpdate(callback: (state: TradeMarketState) => void): void;
  onNavigate(callback: (url: string) => void): void;
  openRecord(key: string, league: string): Promise<UrlResult>;
  forget(key: string, league: string): Promise<TradeMarketState>;
  clearHistory(): Promise<TradeMarketState>;
  save(name?: string): Promise<TradeMarketState>;
  openSaved(id: string): Promise<UrlResult>;
  rename(id: string, name: string): Promise<TradeMarketState>;
  remove(id: string): Promise<TradeMarketState>;
  check(id: string): Promise<TradeMarketState>;
  openExternal(url: string): void;
  localBuilds(): Promise<{ folder: string; builds: LocalBuild[] }>;
  loadBuild(source: BuildSource): Promise<TradeMarketState>;
  clearBuild(): Promise<TradeMarketState>;
  similar(slot: string, strictness: Strictness): Promise<UrlResult>;
  compare(input: CompareInput): Promise<CompareResult>;
  compareSlot(slot: string): Promise<CompareResult>;
  pickSkills(ids: string[]): Promise<CompareResult | undefined>;
  retryPob(): Promise<TradeMarketState>;
  onCompareUpdate(callback: (view: CompareView) => void): void;
  pin(input: PinInput): Promise<PinResult>;
  unpin(id: string): Promise<TradeMarketState>;
  openPin(id: string): Promise<UrlResult>;
  seenPins(): Promise<TradeMarketState>;
  copy(text: string): void;
  onInbox(callback: (news: InboxNews) => void): void;
  openMarket(url: string): void;
  openPob(tab?: PobTab): void;
  onPobTab(callback: (tab: PobTab) => void): void;
  tree(version: string): Promise<TreeResult>;
  treeEdit(input: TreeEditInput): Promise<TreeEditResult>;
  onTreeUpdate(callback: (view: TreeEditView) => void): void;
  stashJewel(input: StashInput): Promise<StashResult>;
  unstashJewel(id: string): Promise<TradeMarketState>;
  jewelData(): Promise<JewelDataResult>;
  jewelCheck(text: string): Promise<JewelCheckResult>;
  itemData(): Promise<ItemDataResult>;
  itemCheck(text: string): Promise<ItemCheckResult>;
  itemKnown(lines: string[]): Promise<boolean[]>;
  itemFrom(from: ItemFrom): Promise<ItemFromResult>;
  itemSheet(text: string, slot: string, emptied?: string): Promise<SheetState>;
  stashItem(input: StashItemInput): Promise<StashResult>;
  unstashItem(id: string): Promise<TradeMarketState>;
  setBuildEdits(input: BuildEditsInput): Promise<BuildEditResult>;
  undoBuildEdit(part: BuildEditPart): Promise<BuildEditResult>;
  resetBuildEdits(part: BuildEditPart | 'all'): Promise<BuildEditResult>;
  gemEdit(edit: GemEdit): Promise<BuildEditResult>;
  gemData(): Promise<GemDataResult>;
  gemFits(place: GemPlace): Promise<GemFitsResult>;
  gemRank(request: GemTry): Promise<GemRankResult>;
  gemTip(gem: GemTipInput): Promise<GemTipLine[]>;
  players(): Promise<PlayersView>;
  onPlayersUpdate(callback: (view: PlayersView) => void): void;
  playersPick(pick: PlayersPick): Promise<PlayersView>;
  playersOpen(open: PlayersOpen): Promise<UrlResult>;
  playersRead(): Promise<PlayersView>;
  playersClosed(): Promise<PlayersView>;
  playersSlots(): Promise<PlayersView>;
  playersTrade(slot: string, fight: 'boss' | 'map'): Promise<UrlResult>;
}

// ---------------------------------------------------------------- players like you

/** The two groups read off poe.ninja: players of the build with your DPS or more, and all of them. */
export type PlayersGroupKind = 'ahead' | 'everyone';

export type PlayersPick = { skill: string } | { target: string };

/** The page to open; the group's filters stay as they were unless they're here ('' or 0 takes one off). */
export interface PlayersOpen {
  kind: PlayersGroupKind;
  minDps?: number;
  weapons?: string;
  leftOut?: string[];
}

/** One group as it was read. */
export interface PlayersGroupView {
  players: number;
  at: number;
  /** "41k", when the group starts at a DPS. */
  minDps?: number;
  weapons?: string;
  leftOut: string[];
  /** Other filters set on the page. */
  other: string[];
  /** Lists that couldn't be read to their end. */
  missing: string[];
}

/** One thing the players ahead use and the build doesn't. */
export interface PlayersRow {
  name: string;
  kind: PlayerKind;
  label: string;
  ahead: number;
  everyone?: number;
  icon?: string;
  /** Not there yet: Path of Building hasn't got to it. */
  waiting?: boolean;
  /** Changes in percent; none when it wasn't scored. */
  boss?: number;
  map?: number;
  note: string;
  /** "25 div". */
  price?: string;
  verdict: { text: string; tone: VerdictTone };
}

export interface PlayersOwned {
  name: string;
  kind: PlayerKind;
  ahead: number;
}

export interface PlayersStatLine {
  text: string;
  tone: ReturnType<typeof modTone>;
  gain: number;
  /** The worn item has it. */
  have: boolean;
  from?: string;
}

/** A slot's best stats, for each fight. */
export interface PlayersSlotView {
  slot: string;
  label: string;
  item?: string;
  rarity?: string;
  waiting?: boolean;
  error?: string;
  /** Percent over the bare base: what the item gives and the best would, and the best against yours. */
  boss?: { yours: number; best: number; room: number };
  map?: { yours: number; best: number; room: number };
  /** The best stats together, in maps and on bosses. */
  lines?: { boss: PlayersStatLine[]; map: PlayersStatLine[] };
  foot?: { boss: string; map: string };
}

export interface PlayersView {
  /** Counts up: a late update for an older one is dropped. */
  seq: number;
  /** no-build: nothing loaded; engine: Path of Building isn't there or is reading the build (message). */
  state: 'no-build' | 'engine' | 'ready';
  message?: string;
  who?: { className: string; level: number; label: string; skill: string; /** The skill's DPS as poe.ninja lists it. */ listed?: number; /** When the build was loaded, when that's known. */ loadedAt?: number };
  /** The player's own character on poe.ninja (its page, with its name), or the builds page to find it on. */
  mine?: { url: string; name?: string };
  /** The skills to measure by, and the parts of the one picked. */
  skills: { id: string; name: string; via?: string }[];
  skill?: string;
  targets: { id: string; name: string }[];
  target?: string;
  /** What the numbers are of: "the Gas Arrow explosion". */
  measured?: string;
  /** Measured at full Rage. */
  rage?: boolean;
  /** Supports in the skill Path of Building sees no damage from. */
  silent: string[];
  ahead?: PlayersGroupView;
  everyone?: PlayersGroupView;
  /** For changing the group: the weapons its players use, and uniques to leave out. */
  weapons: { name: string; percent: number }[];
  uniques: { name: string; percent: number }[];
  /** The poe.ninja page on show: what's being read off it, or that it's one character's page or a search for one name. */
  page?: { kind: PlayersGroupKind; step: 'loading' | 'reading' | 'read' | 'failed' | 'character' | 'name'; message: string; character?: { url: string; name: string } };
  rows: PlayersRow[];
  owned: PlayersOwned[];
  standard?: { have: number; of: number };
  /** Things tried so far, while working. */
  progress?: { done: number; total: number };
  slots?: PlayersSlotView[];
  slotProgress?: { done: number; total: number };
  /** Unique slots, which aren't worked out. */
  uniqueSlots?: { label: string; item: string }[];
}

// ---------------------------------------------------------------- the item maker

export type ItemDataResult = { ok: true; data: ItemData } | { ok: false; message: string };

/** `card` is the item as the page draws it, from Path of Building's reading of it; `wear` is its text as the loaded build writes its items. */
export type ItemCheckResult = { ok: true; check: ItemCheck; card: ItemCard; wear: string } | { ok: false; message: string };

/** An item to edit: what the build wears in a slot, one from My items, or text copied from the game or Path of Building. */
export type ItemFrom = { source: 'slot'; slot: string } | { source: 'made'; id: string } | { source: 'text'; text: string };

/** `text` is Path of Building's; `jewel`: it's a jewel, which has its own maker. */
export type ItemFromResult = { ok: true; text: string; baseId: string; slot?: string } | { ok: false; message: string; jewel?: boolean };

/** `id`: the item in My items this one takes the place of. */
export interface StashItemInput {
  text: string;
  id?: string;
}

/** An item made in the app, kept under My items. */
export interface MadeItemView {
  id: string;
  card: ItemCard;
  /** Path of Building's text for it. */
  text: string;
  added: number;
}

// ---------------------------------------------------------------- changing the build: gems and items

/**
 * Gems and items changed in the app. The build as imported is kept; the
 * changed one is what every page, Compare, the passive tree and Path of
 * Building see. Each part has its own undo.
 */
export type BuildEditPart = 'gems' | 'items';

/**
 * Items to wear, by PoB slot name ("Body Armour", "Weapon 1 Swap"): item text
 * wears it, '' empties the slot, null puts the build's own item back. Slots
 * left out stay as they are.
 */
export interface BuildEditsInput {
  items: Record<string, string | null>;
}

export type BuildEditResult = { ok: true; state: TradeMarketState } | { ok: false; message: string };

export interface BuildEditsView {
  /** Counts changes to the build. */
  rev: number;
  /** Slots wearing something else than the build as imported: slot -> item text, or '' for an emptied one. */
  items: Record<string, string>;
  /** What's different about the gems, in the order of the skills. */
  gems: GemChange[];
  /** Steps each part's Undo can take back. */
  undo: Record<BuildEditPart, number>;
  /** The build as imported against the build as it is now, gems and items together. */
  sheet?: SheetState;
  /** Path of Building is reading the changed build: the numbers are the last ones. */
  working?: boolean;
  /** The numbers of the build as imported (BuildView.vitals are with the changes). */
  own?: Vitals;
}

/** The build's skills with their gems. A gem's `icon` is an image URL here. */
export interface GemsView {
  /** New each time Path of Building reads the build: what was worked out on the one before is out of date. */
  key: number;
  groups: EngineGroup[];
  /** Skill gems in use, of the game's skill slots. */
  slotsUsed: number;
  slotsMax?: number;
  /** How many of one lineage support a build can use. */
  lineageMax?: number;
}

/** A gem the picker can show. `icon` is an image URL. */
export type GemData = PobGemData;

export type GemDataResult = { ok: true; gems: GemData[] } | { ok: false; message: string };

/** Where a gem goes: a support in one of the build's skills, or a skill gem (a new skill, or in place of one). */
export type GemPlace = { kind: 'support'; group: number } | { kind: 'skill' };

export type GemFitsResult = ({ ok: true } & GemFits) | { ok: false; message: string };
export type GemRankResult = ({ ok: true } & GemRank) | { ok: false; message: string };

/** One of the build's gems (with the bonuses it gets), or one from the picker. */
export type GemTipInput = { group: number; gem: number } | { id: string };

// ---------------------------------------------------------------- editing the passive tree

/**
 * What the passive tree's click does: take a passive (with the path to it,
 * its new points to the tree or one weapon set, attribute passives on the
 * way given the attribute picked), drop one (and what hangs off it), switch
 * an attribute passive, put a jewel in a socket (a stash jewel's id, or
 * "build:N" to move the build's jewel from socket N there; '' empties it,
 * null gives it back the build's own), undo, start again. 'open' asks for the
 * tree as edited so far.
 */
export type TreeEditInput =
  | { op: 'open' }
  | { op: 'alloc'; node: number; mode: 0 | 1 | 2; attribute: 'str' | 'dex' | 'int' }
  | { op: 'dealloc'; node: number }
  | { op: 'attribute'; node: number; attribute: 'str' | 'dex' | 'int' }
  | { op: 'jewel'; socket: number; jewel: string | null }
  | { op: 'undo' }
  | { op: 'reset' };

/** The build's jewel from socket N, as a socket edit names it ("build:N"). */
export function buildJewelRef(socket: number): string {
  return `build:${socket}`;
}

/** The socket a "build:N" socket edit takes its jewel from (undefined for a stash jewel or ''). */
export function buildJewelSocket(ref: string): number | undefined {
  const m = /^build:(\d+)$/.exec(ref);
  return m ? Number(m[1]) : undefined;
}

export type TreeEditResult = { ok: true; view: TreeEditView } | { ok: false; message: string };

/** The passive tree as edited, and what the edits do to the build. */
export interface TreeEditView {
  /** Counts edits, so an older answer doesn't replace a newer one. */
  seq: number;
  /** The build's own passives (what "before" is). */
  base: PobPassives;
  /** The passives as edited (the build's own when nothing changed). */
  passives: PobPassives;
  /** Something differs from the build: a passive or a jewel. */
  edited: boolean;
  /**
   * Sockets given another jewel: socket id -> a stash jewel's id, "build:N" (the build's jewel from socket N,
   * moved there), or '' for empty. Sockets not here keep the build's own.
   */
  jewels: Record<string, string>;
  /** Points as Path of Building counts them, for the build and as edited. */
  basePoints?: TreePoints;
  points?: TreePoints;
  /** For the path preview, as edited: a passive not taken -> the next one on its way to the taken ones (0: it's taken on its own). */
  next?: Record<string, number>;
  /** A taken passive -> the others that drop with it. */
  depends?: Record<string, number[]>;
  /** A weapon set passive a path starts from -> the weapon set passives a tree point taken that way moves onto the tree (as PoB does). */
  promotes?: Record<string, number[]>;
  /** Steps Undo can take back. */
  undo: number;
  /** Path of Building's numbers for the edits (state 'working' until they arrive). */
  sheet?: SheetState;
  /** Why the last edit didn't happen ("no way to that passive"). */
  message?: string;
}

/** A jewel kept in the stash, to try in the tree's sockets. */
export interface StashJewelView {
  id: string;
  card: ItemCard;
  /** Where it came from: a socket of the build, pasted, the Trade market, the jewel maker. */
  from: 'build' | 'paste' | 'trade' | 'made';
  added: number;
}

/** Keep a jewel: the one in a socket of the build, pasted text, the item in Compare, or one from the jewel maker. */
export type StashInput = { source: 'socket'; socket: number } | { source: 'text'; text: string } | { source: 'compared' } | { source: 'made'; text: string };

/** The jewel maker's offer (jewel bases, modifiers, unique jewels), from the Path of Building on this PC. */
export type JewelDataResult = { ok: true; data: JewelData } | { ok: false; message: string };

/** A jewel line as Path of Building reads it: one it doesn't understand changes none of its numbers. */
export interface JewelCheckLine {
  text: string;
  place: 'implicit' | 'explicit';
  ok: boolean;
}

export interface JewelCheck {
  name?: string;
  base?: string;
  rarity?: string;
  corrupted?: boolean;
  /** "Small", "Very Large", "Variable" (a ring). */
  radius?: string;
  limit?: number;
  lines: JewelCheckLine[];
}

/** A made jewel checked: PoB's reading (when PoB is on this PC) and the card the stash will show. */
export type JewelCheckResult = { ok: true; card: ItemCard; check?: JewelCheck; message?: string } | { ok: false; message: string };

export type StashResult = { ok: true; state: TradeMarketState; id: string } | { ok: false; message: string };

/** The Path of Building page's tabs. */
export type PobTab = 'items' | 'make' | 'skills' | 'tree' | 'compare' | 'players' | 'import';
export const POB_TABS: readonly PobTab[] = ['items', 'make', 'skills', 'tree', 'compare', 'players', 'import'];

/** The passive tree laid out for drawing, and its icons in one picture (only with Path of Building on this PC). */
export type TreeResult = { ok: true; layout: TreeLayout; atlas?: TreeAtlasView } | { ok: false; message: string };

/** The passives' icons in one PNG: `cell` px squares, `cols` to a row, by art path. */
export interface TreeAtlasView {
  png: Uint8Array;
  cell: number;
  cols: number;
  index: Record<string, number>;
}
