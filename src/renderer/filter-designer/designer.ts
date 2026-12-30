/**
 * The loot filter designer window. This file is the Advanced editor and the
 * shell both modes share: the open filter's state, undo and redo, saving,
 * spoken names and voice packs, the sidebar, the tier and item views and the
 * inspector. Simple mode and its setup wizard are in simple-view.ts; the
 * Build, Chase, Currency and Style pages in build-view.ts, chase-view.ts,
 * currency-view.ts and style-view.ts; picking drop sounds in sound-view.ts; share codes in
 * share-view.ts; item labels and sound playback in
 * preview.ts. Parsing and every edit go through src/core/filter. Files,
 * game sounds and prices come from src/main/filter-designer.ts over
 * `window.filterDesigner`.
 *
 * Sections start with "// ----" banners: Document lifecycle, Catalog, Spoken
 * item names, Voices, Rendering, the filter menu, Rule builder, Item view,
 * what the Currency tab and Simple mode need, and the Inspector.
 */
import {
  ALERT_SOUND_IDS,
  applyStyle,
  blocks,
  canReceive,
  classItem,
  categories,
  categoryKey,
  filterDisplayName,
  filterFileName,
  categoryLabel,
  EFFECT_COLORS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  gambleRule,
  hexToRgba,
  listedItems,
  mergeCatalogs,
  MINIMAP_SHAPES,
  MINIMAP_SIZES,
  moveItem,
  otherConditions,
  parentTierOf,
  parentTiers,
  PARENT_TIER_NAMES,
  parseFilter,
  placeItem,
  readChase,
  readStyle,
  rgbaToHex,
  searchCatalog,
  hasRarityBorder,
  serializeFilter,
  setRarityBorder,
  takesRarityBorder,
  setVisibility,
  shadows,
  isCurrencyLike,
  planTts,
  clipFileName,
  clipVoice,
  isReactionClip,
  ORIGINAL_VOICE,
  scaledFiles,
  clampVolume,
  MAX_ALERT_VOLUME,
  MAX_SOUND_BYTES,
  voiceClipPath,
  voiceClips,
  type VoicePackInfo,
  type VoiceScale,
  tierLabel,
  tierTag,
  isSoundChanged,
  rememberSound,
  setRuleSound,
  addCustomRule,
  deleteCustomRule,
  filterClasses,
  isCustomRule,
  RARITIES,
  readRuleSpec,
  updateCustomRule,
  PARENT_TIERS,
  itemRules,
  itemClassOf,
  type ItemRarity,
  type ItemRule,
  type RuleSpec,
  settleShared,
  type SharedFilter,
  type SharedVoice,
  withoutGenerated,
  itemSounds,
  groupSounds,
  type SoundGroup,
  type CatalogItem,
  type FilterBlock,
  type FilterDocument,
  type FilterStyle,
  type ParentTier,
  type ParentTierGroup,
  type Rgba,
  type TierCategory,
  type TtsClip,
  type TtsPlanEntry,
  type TtsStatus,
  type Visibility,
  migrateRenamedBases,
  repairGemLevelNames,
  levelledGem,
  setGemLook,
  itemShownBy,
  type GemNameRepair,
  type BaseRename,
  dropGoneUniques,
  placeUnlistedUniques,
  baseTypes,
  moveUniqueBase,
  placeUnique,
  searchUniques,
  uniqueBaseClass,
  placementKey,
  uniquePrice,
  uniquesByRule,
  uniquesOnBase,
  uniqueTierRules,
  valueLists,
  DEFAULT_UPDATE_HOURS,
  retierByPrice,
  retierText,
  filterCatalog,
  itemsWithOwnSound,
  offTiersOf,
  savedFilter,
  scaleOf,
  speakingVoices,
  voiceOf,
  voiceVolumeOf,
  type SpeakingVoice,
  type UniqueItem,
  type UniquePlacement,
  type UniqueRuleGroup,
} from '../../core/filter';
import type {
  AlertSoundsResult,
  FilterDesignerBridge,
  FilterListing,
  LoadedFilter,
  PriceUpdateChange,
  PriceUpdateEvent,
  PriceUpdateState,
  ReloadInGameResult,
  StyleListing,
  TtsSettings,
  UniqueData,
} from '../../shared/filter-designer-ipc';
import type { AutoUpdateHost } from './auto-update-view';
import * as preview from './preview';
import { buildNavButton, renderBuildView, RELOAD_COMMAND } from './build-view';
// Currency tab
import { divinesText, exaltedPerDivine, formatExalted, keepItem, keepUnique, marketCount, marketData, onTierPicksChanged, renderCurrencyView, tierPicks, type CurrencyHost } from './currency-view';
import { chaseCard, type ChaseHost } from './chase-view';
import { gambleCards } from './gamble-view';
import { gearTierCard } from './gear-tier-view';
// Simple mode: setup wizard and plain pages for new players
import { icon as uiIcon } from './icons';
import { closeWizardIfOpen, openWizard, renderSimple, setupPending, showPage, simplePage, type SimpleHost } from './simple-view';
import { defaultLabel, itemSoundField, ruleSoundRow, tierSoundChanged, useDefaultSounds, type SoundHost } from './sound-view';
import { openPaste, openShare, type ShareHost } from './share-view';
import type { StyleFiles } from './style-common';
import { styleEditorUndo } from './style-editor';
import { beam, clearClips, h, hasGameSounds, itemLabel, loadGameSounds, minimapIcon, playAlert, playClip, rarityCheck, ruleLabel, styleBadges } from './preview';

declare global {
  interface Window {
    filterDesigner: FilterDesignerBridge;
  }
}

const api = window.filterDesigner;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** How many item chips a tier shows before "+N more". */
const CHIP_LIMIT = 36;

interface State {
  doc: FilterDocument | null;
  file: LoadedFilter | null;
  /** The editable filter as last loaded or saved, without spoken-name rules. */
  savedText: string;
  /** The file as it is on disk (or as last saved), to tell whether saving would change it. */
  diskText: string;
  /** Goes up on every change to `doc`, so derived data can be cached. */
  version: number;
  /**
   * What the middle column shows: one parent tier (S, A… across every tier
   * list), one detailed tier list, or the spoken names.
   */
  view: 'parent' | 'tiers' | 'tts' | 'item' | 'currency' | 'build' | 'chase' | 'gamble';
  /**
   * The item view's filters: rarity, where it drops, and the item's class;
   * `unique` names the unique it was opened for (it shows its base).
   */
  itemView: { rarity: ItemRarity | ''; area: 'maps' | 'campaign' | 'any'; classFor?: string; itemClass?: string; showGeneral: boolean; unique?: string };
  parentTier?: ParentTier;
  /** Whether the sidebar lists every detailed tier list (remembered). */
  showLists: boolean;
  tts: {
    /** The filter folder, where the clips sit. */
    folder: string;
    /** Clip files in that folder. */
    files: string[];
    settings: TtsSettings;
    /** Item-name clips, matched to items. */
    clips: TtsClip[];
    /** Clips starting with "_" that name no item. */
    reactions: string[];
    /** Voice packs the app ships (the filter folder's own clips are the "original" voice). */
    packs: VoicePackInfo[];
  };
  /** Sound files in the filter folder and the folders in it; unset until first read. */
  sounds?: { files: string[]; known: Set<string> };
  undo: string[];
  redo: string[];
  /** Consecutive edits with the same key (e.g. dragging a slider) make one undo step. */
  lastEditKey?: string;
  listing: FilterListing | null;
  tradeCatalog: CatalogItem[];
  catalog: CatalogItem[];
  /** Every base with a unique and poe.ninja's prices: uniques the filter has no tier for get one on open. */
  uniques: UniqueData;
  /** When the unique list and prices last arrived (or failed to); unset until the first answer. */
  uniquesAt?: number;
  icons: Map<string, string>;
  categoryKey?: string;
  blockId?: number;
  item?: string;
  expanded: Set<number>;
  /** Rules whose list of uniques is unfolded on their tier card. */
  uniquesOpen: Set<number>;
  /** Filters that update their price tiers by themselves. */
  priceUpdates: PriceUpdateState;
  /** Where alert sound previews come from: the game, or why not. */
  soundNote: string;
  /** Simple mode (wizard and plain pages) or the full editor. Remembered. */
  mode: 'simple' | 'advanced';
}

/** Tests open a mode with ?mode=; otherwise the last one used, simple the first time. */
function initialMode(): 'simple' | 'advanced' {
  const asked = new URLSearchParams(location.search).get('mode') ?? localStorage.getItem('fd.mode');
  return asked === 'advanced' ? 'advanced' : 'simple';
}

const state: State = {
  doc: null,
  file: null,
  savedText: '',
  diskText: '',
  version: 0,
  view: 'tiers',
  showLists: localStorage.getItem('fd.showLists') === '1',
  // General rules (by class, rarity…) are hidden from the item view unless asked for (remembered).
  itemView: { rarity: '', area: 'maps', showGeneral: localStorage.getItem('fd.showGeneral') === '1' },
  tts: { folder: '', files: [], settings: { offFor: [], muted: [], offTiers: {}, voiceFor: {} }, clips: [], reactions: [], packs: [] },
  undo: [],
  redo: [],
  listing: null,
  tradeCatalog: [],
  catalog: [],
  uniques: { bases: [], prices: [] },
  icons: new Map(),
  expanded: new Set(),
  uniquesOpen: new Set(),
  priceUpdates: { hours: DEFAULT_UPDATE_HOURS, filters: [], last: {} },
  soundNote: 'Loading the game\'s alert sounds…',
  mode: initialMode(),
};

// ---------------------------------------------------------------------------
// Document lifecycle

function loadDocument(file: LoadedFilter): void {
  state.file = file;
  state.diskText = file.text;
  // Rules for spoken names and item sounds are generated, not edited: they come off here and are written fresh on save.
  state.doc = parseFilter(withoutGenerated(file.text));
  state.savedText = serializeFilter(state.doc);
  // Items the game renamed stop the whole filter loading; swap them now and leave the file unsaved.
  const renamed = migrateRenamedBases(state.doc);
  // Uncut gem level looks an older designer saved where they caught nothing become overrides.
  const gemFixes = repairGemLevelNames(state.doc);
  // So do Runemastered copies of uniques the game no longer has.
  const gone = dropGoneUniques(state.doc, state.uniques.bases);
  // New uniques NeverSink has no tier for yet show his magenta "unknown item" warning: give them one.
  const newUniques = placeUnlistedUniques(state.doc, state.uniques.bases, state.uniques.prices);
  state.version++;
  state.undo = [];
  state.redo = [];
  state.lastEditKey = undefined;
  state.item = undefined;
  state.blockId = undefined;
  state.expanded.clear();
  state.uniquesOpen.clear();
  const cats = categories(state.doc);
  state.categoryKey =
    cats.find((c) => c.key === state.categoryKey)?.key ?? cats.find((c) => c.key === 'currency')?.key ?? cats[0]?.key;
  // Filters with S/A/B… tiers open on the simple view: the top tier across every list.
  const groups = parentGroups();
  if (groups.length) {
    // Start on the top tier that has a rule switched on (S can be all commented out).
    if (!groups.some((g) => g.key === state.parentTier)) state.parentTier = (groups.find((g) => g.rules.some((r) => r.enabled)) ?? groups[0]!).key;
    if (state.view !== 'tts' && state.view !== 'currency' && state.view !== 'build' && state.view !== 'chase' && state.view !== 'gamble') state.view = 'parent';
  } else if (state.view === 'parent') {
    state.view = 'tiers';
  }
  rebuildCatalog();
  const count = blocks(state.doc).length;
  status(state.mode === 'simple' ? `Opened ${file.name}.` : `Opened ${file.name}: ${count} rules in ${cats.length} tier lists.${ttsLoadNote()}`);
  const notes = [renamed.length ? renameNote(renamed) : '', gone.length ? goneNote(gone) : '', gemFixes.length ? gemFixNote(gemFixes) : '', newUniques.length ? uniquesNote(newUniques) : ''].filter(Boolean);
  if (renamed.length || gone.length) status(`${notes.join(' ')} Save so the game can load ${file.name}.`, true);
  else if (gemFixes.length) status(`${notes.join(' ')} Save so the game uses it.`, true);
  else if (notes.length) status(`${notes.join(' ')} Save to keep it.`);
  renderAll();
  // The unique list may be from before a patch: this asks again when it is a while old.
  uniqueData();
}

/**
 * "New uniques got a tier from their poe.ninja price instead of NeverSink's
 * magenta warning: Pragmatism, … (330 bases)." Priciest first when priced.
 */
/** How long unique prices are used before asking again (poe.ninja updates about hourly). */
const UNIQUES_REUSE_MS = 15 * 60 * 1000;
let uniquesLoading: Promise<void> | undefined;

/**
 * Fetches the trade site's unique list and poe.ninja's prices. A filter
 * already open gets its new uniques placed now, as one undo step.
 */
function loadUniques(): Promise<void> {
  uniquesLoading ??= api
    .uniques()
    .then((uniques) => {
      state.uniques = uniques;
      let gone: string[] = [];
      let placed: UniquePlacement[] = [];
      edit(
        (doc) => {
          gone = dropGoneUniques(doc, uniques.bases);
          placed = placeUnlistedUniques(doc, uniques.bases, uniques.prices);
        },
        undefined,
        { inspector: false },
      );
      const notes = [gone.length ? goneNote(gone) : '', placed.length ? uniquesNote(placed) : ''].filter(Boolean).join(' ');
      if (gone.length) status(`${notes} Save so the game can load ${state.file?.name ?? 'the filter'}.`, true);
      else if (placed.length) status(`${notes} Save to keep it.`);
    })
    .catch(() => undefined)
    .finally(() => {
      state.uniquesAt = Date.now();
      uniquesLoading = undefined;
      if (state.mode === 'simple') queueSimpleRender();
      else if (state.view === 'gamble') renderAll();
      else renderSearch();
    });
  return uniquesLoading;
}

/** Unique prices for the Prices page, fetched again once they are a while old; undefined until the first answer. */
function uniqueData(): UniqueData | undefined {
  if (!uniquesLoading && (!state.uniquesAt || Date.now() - state.uniquesAt > UNIQUES_REUSE_MS)) void loadUniques();
  return state.uniquesAt ? state.uniques : undefined;
}

let uniqueGroupsCache:
  | { doc: FilterDocument; version: number; key: string; uniques: UniqueData; groups: UniqueRuleGroup[]; byBlock: Map<FilterBlock, UniqueRuleGroup> }
  | undefined;

/**
 * Every unique by the rule it drops by; undefined until uniques load. It
 * runs about 700 bases through the filter (tens of ms), so it is kept until
 * an edit changes where drops fall, not just a style.
 */
function uniqueGroupsNow(): typeof uniqueGroupsCache {
  const uniques = uniqueData();
  const doc = state.doc;
  if (!doc || !uniques) return undefined;
  const c = uniqueGroupsCache;
  if (c && c.doc === doc && c.uniques === uniques && c.version === state.version) return c;
  const key = placementKey(doc);
  if (c && c.doc === doc && c.uniques === uniques && c.key === key) {
    c.version = state.version;
    return c;
  }
  const groups = uniquesByRule(doc, uniques.bases, uniques.prices);
  uniqueGroupsCache = { doc, version: state.version, key, uniques, groups, byBlock: new Map(groups.flatMap((g) => (g.block ? [[g.block, g] as const] : []))) };
  return uniqueGroupsCache;
}

function uniqueGroups(): UniqueRuleGroup[] | undefined {
  return uniqueGroupsNow()?.groups;
}

function uniquesNote(placed: UniquePlacement[]): string {
  // Name the new uniques, not their Runemastered and Runeforged copies.
  const fresh = placed.filter((p) => !/^Rune(mastered|forged) /.test(p.base));
  fresh.sort((a, b) => (b.top?.value ?? 0) - (a.top?.value ?? 0));
  const names = [...new Set(fresh.flatMap((p) => (p.top ? [p.top.name, ...p.uniques] : p.uniques)))];
  const shown = names.length ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''} ` : '';
  const how = placed.some((p) => p.top) ? 'got a tier from their poe.ninja price' : 'now look like regular uniques';
  return `New uniques ${how}, not NeverSink's magenta warning: ${shown}(${placed.length} bases).`;
}

/** "Fixed Uncut Skill Gem (Level 18) (hidden): it is now one of your overrides, at the top of the filter." */
function gemFixNote(fixes: GemNameRepair[]): string {
  const kept = [...new Map(fixes.filter((f) => f.became !== 'dropped').map((f) => [f.name, f.became])).entries()];
  const names = [...new Set(fixes.map((f) => f.name))];
  if (!kept.length) return `Took ${names.join(', ')} out of rules that never caught ${names.length === 1 ? 'it' : 'them'}.`;
  return `Fixed ${kept.map(([name, became]) => `${name}${became === 'hidden' ? ' (hidden)' : ''}`).join(', ')}: ${kept.length === 1 ? 'it is now one of your overrides' : 'each is now one of your overrides'}, at the top of the filter.`;
}

/** "Updated renamed items: Crimson Silver is now Sanguar Oil, …." */
function renameNote(renamed: BaseRename[]): string {
  const pairs = [...new Map(renamed.map((r) => [r.from, r.to])).entries()];
  return `Updated renamed items: ${pairs.map(([from, to]) => `${from} is now ${to}`).join(', ')}.`;
}

/** "Took out Runemastered Torment Jacket: the game no longer has it, and the filter would not load." */
function goneNote(gone: string[]): string {
  const shown = gone.length > 3 ? `${gone.slice(0, 3).join(', ')}… (${gone.length} bases)` : gone.join(', ');
  return `Took out ${shown}: the game no longer has ${gone.length === 1 ? 'it' : 'them'}, and the filter would not load.`;
}

function currentText(): string {
  return state.doc ? serializeFilter(state.doc) : '';
}

/**
 * Runs an edit and records an undo step if the text changed. Edits that
 * share `key` with the previous one fold into its undo step.
 */
function edit(change: (doc: FilterDocument) => void, key?: string, options: { inspector?: boolean } = {}): void {
  const doc = state.doc;
  if (!doc) return;
  const before = serializeFilter(doc);
  change(doc);
  const after = serializeFilter(doc);
  if (before === after) return;
  state.version++;
  if (!key || key !== state.lastEditKey) state.undo.push(before);
  state.lastEditKey = key;
  state.redo = [];
  if (state.undo.length > 200) state.undo.shift();
  renderAll(options);
}

function undo(): void {
  const prev = state.undo.pop();
  if (prev === undefined || !state.doc) return;
  state.redo.push(currentText());
  state.doc = parseFilter(prev);
  state.version++;
  state.lastEditKey = undefined;
  renderAll();
  status('Undone.');
}

function redo(): void {
  const next = state.redo.pop();
  if (next === undefined || !state.doc) return;
  state.undo.push(currentText());
  state.doc = parseFilter(next);
  state.version++;
  state.lastEditKey = undefined;
  renderAll();
  status('Redone.');
}

/** Whether there are edits to the rules that are not saved yet. */
const isDirty = () => !!state.doc && currentText() !== state.savedText;

/** Whether saving would change the file (edits, or spoken-name rules to add or take out). */
function fileDirty(): boolean {
  if (!state.doc) return false;
  return isDirty() || output().text !== state.diskText;
}

async function save(): Promise<boolean> {
  if (!state.doc || !state.file) return false;
  const out = output();
  if (!(await installVoice())) return false;
  try {
    const result = await api.saveFilter(state.file.path, out.text);
    state.savedText = currentText();
    state.diskText = out.text;
    renderAll({ inspector: false });
    if (state.mode === 'simple') {
      status('Saved. Reload in game to see it there.');
      return true;
    }
    status(
      `Saved ${state.file.name}.` +
        (out.rules ? ` ${items(out.items)} say their name (${out.rules} spoken rules).` : '') +
        (result.backup ? ` The original is kept as ${basename(result.backup)}.` : '') +
        ' Reload in game to see it there.',
    );
    return true;
  } catch (err) {
    status(`Could not save: ${(err as Error).message}`, true);
    return false;
  }
}

/**
 * "Reload in game": saves first if anything changed, then the app brings the
 * game to the front and types /reloaditemfilter in its chat (main/game-chat.ts).
 */
async function reloadInGame(): Promise<void> {
  if (!state.doc || !state.file) return;
  if (fileDirty() && !(await save())) return;
  const file = state.file.name;
  status('Reloading the filter in game…');
  let result: ReloadInGameResult;
  try {
    result = await api.reloadInGame(file);
  } catch {
    result = { outcome: 'failed' };
  }
  const [message, warn] = reloadStatus(result, file);
  status(message, warn);
}

/** The status line after "Reload in game", and whether it is a warning. */
function reloadStatus(result: ReloadInGameResult, file: string): [string, boolean] {
  const type = result.copied ? `${RELOAD_COMMAND} is copied: in game press Enter, Ctrl+V, Enter.` : `Type ${RELOAD_COMMAND} in game chat.`;
  const other = result.gameFilter
    ? ` The game is set to ${result.gameFilter.replace(/\.filter$/i, '')}, though: pick ${file.replace(/\.filter$/i, '')} under Options > Game > Item Filter.`
    : '';
  switch (result.outcome) {
    case 'sent':
      return [`Reloaded the filter in game.${other}`, !!other];
    case 'not-running':
      return [`Saved. Path of Exile 2 isn't running; it loads the filter when it starts.${other}`, !!other];
    case 'busy':
      return ['Still reloading the filter in game…', false];
    case 'chat-key':
      return [`Chat isn't on Enter in your game keys, so nothing was typed. ${type.replace('press Enter', 'open chat')}${other}`, true];
    case 'no-focus':
      return [`Path of Exile 2 didn't come to the front. ${type}${other}`, true];
    default:
      return [`Could not reach the game. ${type}${other}`, true];
  }
}

async function saveAs(): Promise<void> {
  if (!state.doc || !state.file) return;
  const wasOn = ttsOn();
  const wasOffTiers = [...offTiers()].sort();
  const wasReplaced = state.tts.settings.namesReplaced?.[state.file.name];
  const wasVoice = state.tts.settings.voiceFor?.[state.file.name];
  const wasScale = state.tts.settings.scaleFor?.[state.file.name];
  const wasVolume = state.tts.settings.voiceVolumeFor?.[state.file.name];
  const text = output().text;
  const suggested = state.file.name.replace(/\.filter$/i, '') + ' (custom).filter';
  if (!(await installVoice())) return;
  const result = await api.saveAs(text, suggested);
  if (!result) return;
  state.file = { name: basename(result.path), path: result.path, text };
  state.savedText = currentText();
  state.diskText = text;
  // The copy keeps the spoken-names settings of the filter it came from.
  if (wasOn !== ttsOn()) await setTtsOff(state.file.name, !wasOn);
  if (wasOffTiers.length) {
    state.tts.settings.offTiers = { ...(state.tts.settings.offTiers ?? {}), [state.file.name]: wasOffTiers };
    if (wasReplaced) state.tts.settings.namesReplaced = { ...(state.tts.settings.namesReplaced ?? {}), [state.file.name]: wasReplaced };
    await persistTtsSettings();
  }
  if (wasVoice) {
    state.tts.settings.voiceFor = { ...(state.tts.settings.voiceFor ?? {}), [state.file.name]: wasVoice };
    await persistTtsSettings();
  }
  if (wasScale) {
    state.tts.settings.scaleFor = { ...(state.tts.settings.scaleFor ?? {}), [state.file.name]: wasScale };
    await persistTtsSettings();
  }
  if (wasVolume !== undefined) {
    state.tts.settings.voiceVolumeFor = { ...(state.tts.settings.voiceVolumeFor ?? {}), [state.file.name]: wasVolume };
    await persistTtsSettings();
  }
  await refreshListing();
  status(`Saved as ${state.file.name}.`);
}

/**
 * Renames the open filter's file (the name the game lists it by). Unsaved
 * edits stay; the spoken-name settings kept for this filter follow it.
 */
async function renameFile(typed: string): Promise<boolean> {
  if (!state.file) return false;
  const checked = filterFileName(typed);
  if ('error' in checked) {
    status(checked.error, true);
    return false;
  }
  const old = state.file;
  if (checked.name === old.name) return true;
  const taken = state.listing?.files.some((f) => f.path !== old.path && f.name.toLowerCase() === checked.name.toLowerCase());
  if (taken) {
    status(`There is already a filter called ${filterDisplayName(checked.name)}. Pick another name.`, true);
    return false;
  }
  let renamed: { name: string; path: string };
  try {
    renamed = await api.renameFilter(old.path, checked.name);
  } catch (err) {
    status(reason(err), true);
    return false;
  }
  state.file = { ...old, name: renamed.name, path: renamed.path };
  const settings = state.tts.settings;
  let moved = false;
  if (settings.offFor.includes(old.name)) {
    settings.offFor = settings.offFor.map((f) => (f === old.name ? renamed.name : f));
    moved = true;
  }
  if (settings.offTiers && old.name in settings.offTiers) {
    const { [old.name]: tiers, ...rest } = settings.offTiers;
    settings.offTiers = { ...rest, [renamed.name]: tiers! };
    moved = true;
  }
  if (settings.namesReplaced && old.name in settings.namesReplaced) {
    const { [old.name]: tiers, ...rest } = settings.namesReplaced;
    settings.namesReplaced = { ...rest, [renamed.name]: tiers! };
    moved = true;
  }
  if (settings.voiceFor && old.name in settings.voiceFor) {
    const { [old.name]: voice, ...rest } = settings.voiceFor;
    settings.voiceFor = { ...rest, [renamed.name]: voice! };
    moved = true;
  }
  if (settings.scaleFor && old.name in settings.scaleFor) {
    const { [old.name]: scale, ...rest } = settings.scaleFor;
    settings.scaleFor = { ...rest, [renamed.name]: scale! };
    moved = true;
  }
  if (settings.voiceVolumeFor && old.name in settings.voiceVolumeFor) {
    const { [old.name]: volume, ...rest } = settings.voiceVolumeFor;
    settings.voiceVolumeFor = { ...rest, [renamed.name]: volume! };
    moved = true;
  }
  if (moved) await persistTtsSettings();
  await refreshListing();
  renderAll();
  status(`Renamed to ${filterDisplayName(renamed.name)}. In game, pick it again: Options > Game > Item Filter.`);
  return true;
}

/** Why a call to the main process failed: Electron puts a prefix before its errors. */
function reason(err: unknown): string {
  return (err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

async function refreshListing(): Promise<void> {
  state.listing = await api.listFilters();
  renderHeader();
}

async function openPath(path: string): Promise<void> {
  if (isDirty() && !confirm('Discard your unsaved changes to this filter?')) {
    renderHeader();
    return;
  }
  try {
    loadDocument(await api.readFilter(path));
  } catch (err) {
    status(`Could not open the filter: ${(err as Error).message}`, true);
  }
}

// ---------------------------------------------------------------------------
// Share codes (share-view.ts)

/** How the open filter speaks, for its share code. The filter folder's own clips are only on this PC, so that voice stays out. */
function sharedVoice(name: string): SharedVoice {
  const settings = state.tts.settings;
  const voice = currentVoice();
  return {
    off: settings.offFor.includes(name),
    offTiers: settings.offTiers?.[name],
    replaced: settings.namesReplaced?.[name],
    ...(voice === ORIGINAL_VOICE ? {} : { id: voice, scale: currentScale() }),
    volume: voiceVolume(),
  };
}

/** Sets a new filter up to speak the way its share code says, forgetting what an old filter by that name had. */
async function useSharedVoice(name: string, voice: SharedVoice = {}): Promise<void> {
  const settings = state.tts.settings;
  const put = <T>(all: Record<string, T> | undefined, value: T | undefined): Record<string, T> => {
    const { [name]: _old, ...rest } = all ?? {};
    return value === undefined ? rest : { ...rest, [name]: value };
  };
  const known = voiceChoices().some((v) => v.id === voice.id);
  settings.offFor = [...settings.offFor.filter((f) => f !== name), ...(voice.off ? [name] : [])].sort();
  settings.offTiers = put(settings.offTiers, voice.offTiers);
  settings.namesReplaced = put(settings.namesReplaced, voice.replaced);
  settings.voiceFor = put(settings.voiceFor, known ? voice.id : undefined);
  settings.scaleFor = put(settings.scaleFor, known ? voice.scale : undefined);
  settings.voiceVolumeFor = put(settings.voiceVolumeFor, voice.volume);
  await persistTtsSettings();
}

const shareHost: ShareHost = {
  current: () => (state.doc && state.file ? { name: filterDisplayName(state.file.name), text: currentText(), voice: sharedVoice(state.file.name) } : null),
  encode: (shared) => api.shareCode(shared).catch((err) => Promise.reject(new Error(reason(err)))),
  decode: (pasted) => api.readShareCode(pasted).catch((err) => Promise.reject(new Error(reason(err)))),
  add: async (shared) => {
    if (isDirty() && !confirm('Discard your unsaved changes to this filter?')) return false;
    try {
      const listing = await api.soundFiles().catch(() => ({ files: [] as string[] }));
      const file = await api.addFilter(shared.name, settleShared(shared.text, new Set(listing.files)));
      await useSharedVoice(file.name, shared.voice);
      await refreshListing();
      loadDocument(file);
      status(`Added ${filterDisplayName(file.name)}. ${fileDirty() ? 'Save it, then pick it in game' : 'Pick it in game'}: Options > Game > Item Filter.`);
      return true;
    } catch (err) {
      status(`Could not add the filter: ${reason(err)}`, true);
      return false;
    }
  },
};

// ---------------------------------------------------------------------------
// Automatic price updates (auto-update-view.ts): the main process re-tiers and
// saves the file; the open copy follows it here.

const autoUpdate: AutoUpdateHost = {
  on: () => !!state.file && state.priceUpdates.filters.includes(state.file.path),
  hours: () => state.priceUpdates.hours,
  last: () => (state.file ? state.priceUpdates.last[state.file.path] : undefined),
  running: () => !!state.file && state.priceUpdates.running === state.file.path,
  setOn: async (on) => {
    if (!state.file) return;
    await changePriceUpdates({ filter: { path: state.file.path, on }, picks: tierPicks() });
    if (!on) status('This filter keeps its tiers until you update them.');
  },
  setHours: (hours) => changePriceUpdates({ hours }),
};

async function changePriceUpdates(change: PriceUpdateChange): Promise<void> {
  try {
    state.priceUpdates = await api.setPriceUpdates(change);
  } catch (err) {
    status(`Could not change the price updates: ${reason(err)}`, true);
  }
  rerenderPrices();
}

/** Redraws where the updates show, if that is on screen. */
function rerenderPrices(): void {
  if (state.mode === 'simple') queueSimpleRender();
  else currencyHost.rerender();
}

/** An update started or ended. When it saved the open filter, the open copy gets the same tiers. */
async function onPriceUpdate({ state: updates, saved }: PriceUpdateEvent): Promise<void> {
  state.priceUpdates = updates;
  if (!saved || !state.doc || saved.path !== state.file?.path) return rerenderPrices();
  const onDisk = serializeFilter(parseFilter(withoutGenerated(saved.text)));
  if (isDirty()) {
    // Edits not saved yet stay, and the same prices go into them.
    const [market, uniques] = await Promise.all([api.market(), api.uniques()]);
    if (saved.path !== state.file?.path) return;
    edit((doc) => void retierByPrice(doc, { ...market, bases: uniques.bases, uniquePrices: uniques.prices }, tierPicks()), undefined, { inspector: false });
  } else {
    state.undo.push(currentText());
    state.redo = [];
    state.lastEditKey = undefined;
    state.doc = parseFilter(onDisk);
    state.version++;
  }
  state.savedText = onDisk;
  state.diskText = saved.text;
  const run = updates.last[saved.path];
  const what = run && retierText(run);
  renderAll();
  if (what) status(`Prices updated: ${what}. ${isDirty() ? 'Your other changes are not saved yet.' : 'Reload in game to see it there.'}`);
}

/** With automatic updates on, a tier picked by hand is locked, or the next update would undo it. */
function lockPick(name: string, target: FilterBlock): boolean {
  if (!state.doc || !autoUpdate.on()) return false;
  if (target.type === 'uniques') keepUnique(name, true);
  else if (valueLists(state.doc).has(categoryKey(target))) keepItem(name, true);
  else return false;
  return true;
}

// ---------------------------------------------------------------------------
// The player's own filter styles (Style page)

let styles: StyleListing = { folder: '', styles: [] };

/** Reads the style files again, and redraws when they changed. */
async function refreshStyles(): Promise<void> {
  const next = await api.styles().catch((err) => {
    status(`Could not read your styles: ${reason(err)}`, true);
    return styles;
  });
  if (JSON.stringify(next) === JSON.stringify(styles)) return;
  styles = next;
  if (state.mode === 'simple') queueSimpleRender();
}

const styleFiles: StyleFiles = {
  list: () => styles.styles,
  folder: () => styles.folder,
  save: async (file, text) => {
    try {
      await api.saveStyle(file, text);
    } catch (err) {
      status(`Could not save the style: ${reason(err)}`, true);
      return false;
    }
    await refreshStyles();
    return true;
  },
  remove: async (style) => {
    try {
      await api.removeStyle(style.file);
    } catch (err) {
      status(`Could not delete ${style.name}: ${reason(err)}`, true);
      return;
    }
    await refreshStyles();
    status(`Deleted ${style.name}. Its file is in the recycle bin.`);
  },
  openFolder: () => void api.openStyles().catch((err) => status(`Could not open the folder: ${reason(err)}`, true)),
};

// ---------------------------------------------------------------------------
// Catalog: trade site items plus every item the filter names

function rebuildCatalog(): void {
  state.catalog = state.doc ? filterCatalog(state.doc, state.tradeCatalog) : mergeCatalogs(state.tradeCatalog);
  state.icons = new Map(state.catalog.filter((i) => i.icon).map((i) => [i.name, i.icon!]));
  matchTtsClips();
}

// ---------------------------------------------------------------------------
// Spoken item names: clips in the filter folder named after items. While on,
// saving writes a "[SAY]" rule per item above the tier it lands on.

async function loadTts(): Promise<void> {
  try {
    const [listing, settings, voices] = await Promise.all([
      api.ttsClips(),
      api.ttsSettings(),
      api.voicePacks().catch(() => ({ folder: '', packs: [] as VoicePackInfo[] })),
    ]);
    state.tts.folder = listing.folder;
    state.tts.files = listing.files;
    state.tts.settings = settings;
    state.tts.packs = voices.packs;
  } catch {
    // No clips: the designer works as before.
  }
  matchTtsClips();
}

/** Picks up clips added or removed while the designer is open. */
async function refreshTtsClips(): Promise<void> {
  const listing = await api.ttsClips().catch(() => null);
  if (!listing || listing.files.join('|') === state.tts.files.join('|')) return;
  state.tts.files = listing.files;
  clearClips();
  matchTtsClips();
  renderAll({ inspector: false });
}

// ---------------------------------------------------------------------------
// Sound files a rule can play (sound-view.ts): everything in the filter folder

async function refreshSoundFiles(): Promise<void> {
  const listing = await api.soundFiles().catch(() => null);
  if (!listing || listing.files.join('|') === state.sounds?.files.join('|')) return;
  const first = !state.sounds;
  state.sounds = { files: listing.files, known: new Set(listing.files.map((f) => f.toLowerCase())) };
  // Only a pick whose file came or went changes what is drawn.
  if (state.doc && !(first && !currentText().includes('CustomAlertSoundOptional') && !itemSounds(state.doc).length)) renderAll({ inspector: false });
}

let soundGroupsCache: { files: string[]; catalog: CatalogItem[]; packs: VoicePackInfo[]; groups: SoundGroup[] } | undefined;

function soundGroups(): SoundGroup[] {
  const files = state.sounds?.files ?? [];
  const { catalog } = state;
  const { packs } = state.tts;
  if (soundGroupsCache?.files !== files || soundGroupsCache.catalog !== catalog || soundGroupsCache.packs !== packs) {
    soundGroupsCache = { files, catalog, packs, groups: groupSounds(files, catalog.map((i) => i.name), new Map(packs.map((p) => [p.id, p.name]))) };
  }
  return soundGroupsCache.groups;
}

function matchTtsClips(): void {
  const voice = currentVoice();
  const match = voiceClips(voice, voiceFiles(voice), state.catalog.map((i) => i.name));
  state.tts.clips = match.clips;
  state.tts.reactions = match.reactions;
}

// ---------------------------------------------------------------------------
// Voices: the clips in the filter folder ("original"), or a pack the app
// ships. Saving with a pack copies it into the game folder (installVoice).

/** A voice the player can pick. Preview paths are clip paths (voiceClipPath). */
interface VoiceChoice extends SpeakingVoice {
  name: string;
  blurb: string;
  preview: { intro?: string; item?: string };
}

let choicesCache: { files: string[]; packs: VoicePackInfo[]; choices: VoiceChoice[] } | undefined;

/** Voices that have item clips: the filter folder's own first, then the packs. */
function voiceChoices(): VoiceChoice[] {
  if (choicesCache && choicesCache.files === state.tts.files && choicesCache.packs === state.tts.packs) return choicesCache.choices;
  const choices = speakingVoices(state.tts.files, state.tts.packs).map((v): VoiceChoice => {
    const p = state.tts.packs.find((pack) => pack.id === v.id);
    if (!p) {
      const named = (file: string) => (v.files.includes(file) ? file : undefined);
      return {
        ...v,
        name: 'Original',
        blurb: 'The clips in your filter folder.',
        preview: {
          intro: named('_Woah Jackpot.mp3') ?? v.files.find(isReactionClip),
          item: named('Divine Orb.mp3') ?? v.files.find((f) => !isReactionClip(f)),
        },
      };
    }
    return {
      ...v,
      name: p.name,
      blurb: p.blurb,
      preview: {
        intro: p.preview.intro ? voiceClipPath(p.id, p.preview.intro) : undefined,
        item: p.preview.item ? voiceClipPath(p.id, p.preview.item) : undefined,
      },
    };
  });
  choicesCache = { files: state.tts.files, packs: state.tts.packs, choices };
  return choices;
}

/** The voice this filter speaks in: its own pick, else the default, else the first one there is. */
function currentVoice(): string {
  return voiceOf(state.tts.settings, state.file?.name, voiceChoices());
}

/** The clips voice `id` speaks with in this filter: at the filter's scale, or at `scale`. */
function voiceFiles(id: string, scale: VoiceScale = currentScale()): string[] {
  const choice = voiceChoices().find((v) => v.id === id);
  return choice ? scaledFiles(choice.files, choice.sample, scale) : [];
}

/** Sample or Full for this filter: its own pick, else the default, else Full. */
function currentScale(): VoiceScale {
  return scaleOf(state.tts.settings, state.file?.name);
}

/** Whether voice `id` has a sample to choose (the filter folder's own clips have none). */
function hasSample(id: string): boolean {
  return !!voiceChoices().find((v) => v.id === id)?.sample?.length;
}

/**
 * Picks Sample or Full for the open filter, or (`everywhere`) the default
 * for every filter, the same way as setVoice.
 */
async function setScale(scale: VoiceScale, everywhere = false): Promise<void> {
  const settings = state.tts.settings;
  const scaleFor = { ...(settings.scaleFor ?? {}) };
  const name = state.file?.name;
  if (everywhere || !name) {
    settings.scale = scale;
    if (name) delete scaleFor[name];
  } else {
    scaleFor[name] = scale;
  }
  settings.scaleFor = scaleFor;
  await persistTtsSettings();
  matchTtsClips();
  renderAll({ inspector: !!state.item });
  const voice = currentVoice();
  status(
    `${voiceName(voice)}, ${scale === 'sample' ? 'Sample' : 'Full'}: ${items(ttsCounts().spoken)} say their name.${fileDirty() ? ' Save to hear it in game.' : ''}`,
  );
}

function voiceName(id: string): string {
  return voiceChoices().find((v) => v.id === id)?.name ?? id;
}

/**
 * Picks the voice for the open filter, or (`everywhere`) the default for
 * every filter. Picking a voice switches spoken names on for the filter.
 */
async function setVoice(id: string, everywhere = false): Promise<void> {
  if (!voiceChoices().some((v) => v.id === id)) return;
  const settings = state.tts.settings;
  const voiceFor = { ...(settings.voiceFor ?? {}) };
  const name = state.file?.name;
  if (everywhere || !name) {
    settings.voice = id;
    if (name) delete voiceFor[name];
  } else {
    voiceFor[name] = id;
  }
  settings.voiceFor = voiceFor;
  if (name) settings.offFor = settings.offFor.filter((f) => f !== name);
  await persistTtsSettings();
  matchTtsClips();
  renderAll({ inspector: !!state.item });
  status(`${voiceName(id)}: ${items(ttsCounts().spoken)} say their name.${fileDirty() ? ' Save to hear it in game.' : ''}`);
}

let voiceCountCache: { key: string; counts: Map<string, number> } | undefined;

/** How many items would say their name in this filter with voice `id`. */
function voiceItems(id: string): number {
  if (!state.doc) return 0;
  if (id === currentVoice()) return ttsCounts().spoken;
  return voiceItemsAt(id, currentScale());
}

/** How many items would say their name in this filter with voice `id` at `scale`. */
function voiceItemsAt(id: string, scale: VoiceScale): number {
  if (!state.doc) return 0;
  if (id === currentVoice() && scale === currentScale()) return ttsCounts().spoken;
  const key = `${state.version}#${state.tts.settings.muted.join('|')}#${[...offTiers()].join('')}#${state.catalog.length}#${state.tts.files.length}#${state.tts.packs.length}`;
  if (voiceCountCache?.key !== key) voiceCountCache = { key, counts: new Map() };
  const at = `${id}#${scale}`;
  let n = voiceCountCache.counts.get(at);
  if (n === undefined) {
    const clips = voiceClips(id, voiceFiles(id, scale), state.catalog.map((i) => i.name)).clips;
    n = planTts(state.doc, clips, new Set(state.tts.settings.muted), { offTiers: offTiers(), ownSounds: itemsWithOwnSound(state.doc) }).filter((e) => e.status === 'spoken').length;
    voiceCountCache.counts.set(at, n);
  }
  return n;
}

/**
 * In-game volume of the open filter's spoken clips (0 to 300): its own, else
 * the default. Undefined until set: each spoken name then plays at its tier's
 * alert volume, as before the setting existed.
 */
function voiceVolume(): number | undefined {
  return voiceVolumeOf(state.tts.settings, state.file?.name);
}

/** Sets the voice volume for the open filter, or (`everywhere`) the default for every filter. */
async function setVoiceVolume(volume: number, everywhere = false): Promise<void> {
  const v = clampVolume(volume);
  const settings = state.tts.settings;
  const volumeFor = { ...(settings.voiceVolumeFor ?? {}) };
  const name = state.file?.name;
  if (everywhere || !name) {
    settings.voiceVolume = v;
    if (name) delete volumeFor[name];
  } else {
    volumeFor[name] = v;
  }
  settings.voiceVolumeFor = volumeFor;
  await persistTtsSettings();
  renderAll({ inspector: !!state.item });
  status(`Voice volume ${v}% in game.${fileDirty() ? ' Save to hear it in game.' : ''}`);
}

/** Items the open filter's voice names at Sample and at Full; undefined when the voice has no sample. */
function scaleCounts(): Record<VoiceScale, number> | undefined {
  const voice = currentVoice();
  if (!hasSample(voice)) return undefined;
  return { sample: voiceItemsAt(voice, 'sample'), full: voiceItemsAt(voice, 'full') };
}

/** Reads a clip by the path a filter line uses: the filter folder's own, or a pack's. */
function loadClip(path: string): Promise<Uint8Array> {
  const voice = clipVoice(path);
  return voice === ORIGINAL_VOICE ? api.ttsClip(path) : api.voiceClip(voice, clipFileName(path));
}

/** Plays a voice clip at the voice volume when one is set, else at `volume` (its tier's): as loud as in game. */
function playVoiceClip(path: string, volume = MAX_ALERT_VOLUME): void {
  void playClip(path, () => loadClip(path), voiceVolume() ?? volume).then((ok) => ok || status(`Could not play ${clipFileName(path)}.`, true));
}

/** Before a save that speaks with a pack: copies the pack into the game folder, where its lines point. */
async function installVoice(): Promise<boolean> {
  const voice = currentVoice();
  if (!ttsOn() || voice === ORIGINAL_VOICE) return true;
  try {
    await api.installVoice(voice, currentScale());
    return true;
  } catch (err) {
    status(`Could not copy the ${voiceName(voice)} voice into the game folder: ${(err as Error).message}`, true);
    return false;
  }
}

const ttsAvailable = () => state.tts.clips.length > 0;

/** "1 item", "3 items". */
const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

/** Spoken names are on unless switched off for this filter. */
function ttsOn(): boolean {
  return !!state.file && ttsAvailable() && !state.tts.settings.offFor.includes(state.file.name);
}

/** Parent tiers whose items keep their tier sound in this filter. */
function offTiers(): Set<ParentTier> {
  return offTiersOf(state.tts.settings, state.file?.name);
}

const ttsKey = () =>
  `${currentVoice()}#${voiceVolume() ?? ''}#${state.tts.clips.map((c) => `${c.file}=${c.item}`).join('|')}#${state.tts.settings.muted.join('|')}#${[...offTiers()].join('')}`;

let planCache: { version: number; key: string; plan: TtsPlanEntry[]; byItem: Map<string, TtsPlanEntry> } | undefined;

/** Which items say their name, and on which rules. */
function ttsPlan(): { plan: TtsPlanEntry[]; byItem: Map<string, TtsPlanEntry> } {
  if (!state.doc || !ttsAvailable()) return { plan: [], byItem: new Map() };
  const key = ttsKey();
  if (!planCache || planCache.version !== state.version || planCache.key !== key) {
    const plan = planTts(state.doc, state.tts.clips, new Set(state.tts.settings.muted), { offTiers: offTiers(), ownSounds: itemsWithOwnSound(state.doc) });
    planCache = { version: state.version, key, plan, byItem: new Map(plan.map((p) => [p.item, p])) };
  }
  return planCache;
}

let outputCache: { version: number; key: string; out: { text: string; rules: number; items: number } } | undefined;

/** The text Save writes, with how many items say their name in it (savedFilter in core/filter/filter-voice.ts). */
function output(): { text: string; rules: number; items: number } {
  const on = ttsOn();
  const key = `${on}#${on ? ttsKey() : ''}#${state.file?.name}`;
  if (!outputCache || outputCache.version !== state.version || outputCache.key !== key) {
    const voice = currentVoice();
    const out = state.doc
      ? savedFilter(state.doc, {
          on,
          voice,
          scale: currentScale(),
          files: voiceFiles(voice),
          clips: state.tts.clips,
          ownFiles: state.tts.files,
          muted: state.tts.settings.muted,
          offTiers: [...offTiers()],
          volume: voiceVolume(),
        })
      : { text: '', rules: 0, items: 0 };
    outputCache = { version: state.version, key, out };
  }
  return outputCache.out;
}

function ttsCounts(): Record<TtsStatus, number> {
  const counts: Record<TtsStatus, number> = { spoken: 0, muted: 0, ownSound: 0, tierOff: 0, quiet: 0, hidden: 0, unlisted: 0 };
  for (const entry of ttsPlan().plan) counts[entry.status]++;
  return counts;
}

/** A line for the status bar after opening a filter. */
function ttsLoadNote(): string {
  if (!ttsOn()) return '';
  const out = output();
  if (!out.items) return '';
  return out.text === state.diskText
    ? ` ${items(out.items)} say their name.`
    : ` Spoken names: ${items(out.items)} will say their name once you save.`;
}

async function setTtsOff(fileName: string, off: boolean): Promise<void> {
  const set = new Set(state.tts.settings.offFor);
  if (off) set.add(fileName);
  else set.delete(fileName);
  state.tts.settings.offFor = [...set].sort();
  await persistTtsSettings();
}

async function persistTtsSettings(): Promise<void> {
  try {
    await api.saveTtsSettings(state.tts.settings);
  } catch (err) {
    status(`Could not remember the spoken-name setting: ${(err as Error).message}`, true);
  }
}

async function toggleTts(on: boolean): Promise<void> {
  if (!state.file) return;
  await setTtsOff(state.file.name, !on);
  renderAll({ inspector: !!state.item });
  const name = state.file.name;
  if (on) {
    const out = output();
    status(
      out.items
        ? `Spoken names on: ${items(out.items)} say their name (${out.rules} rules). Save to write them into ${name}.`
        : 'Spoken names on, but no item with a clip lands on a tier that plays a sound.',
    );
  } else {
    status(`Spoken names off: ${name} keeps its tier sounds.${fileDirty() ? ' Save to take the spoken rules out of the file.' : ''}`);
  }
}

async function setMuted(item: string, muted: boolean): Promise<void> {
  const set = new Set(state.tts.settings.muted);
  if (muted) set.add(item);
  else set.delete(item);
  state.tts.settings.muted = [...set].sort((a, b) => a.localeCompare(b));
  await persistTtsSettings();
  renderAll();
  status(muted ? `${item} keeps its tier sound instead of saying its name.` : `${item} says its name again.`);
}

/** Switches spoken names on or off for a whole parent tier of this filter. */
async function setTierTts(tier: ParentTier, on: boolean, replaced = false): Promise<void> {
  if (!state.file) return;
  const name = state.file.name;
  /** One filter's tiers with this one put in or taken out. */
  const withTier = (byFile: Record<string, string[]> | undefined, has: boolean) => {
    const tiers = (byFile?.[name] ?? []).filter((t) => t !== tier);
    if (has) tiers.push(tier);
    const { [name]: _, ...rest } = byFile ?? {};
    return tiers.length ? { ...rest, [name]: tiers.sort() } : rest;
  };
  const { settings } = state.tts;
  settings.offTiers = withTier(settings.offTiers, !on);
  settings.namesReplaced = withTier(settings.namesReplaced, replaced && !on);
  await persistTtsSettings();
  renderAll({ inspector: !!state.item });
  const label = PARENT_TIER_NAMES[tier];
  status(
    on
      ? `${label} says item names again.${fileDirty() ? ' Save to write it into the filter.' : ''}`
      : `${label} keeps its alert sounds: no spoken names on it.${fileDirty() ? ' Save to write it into the filter.' : ''}`,
  );
}

/** File name to give a clip so the designer matches it to the item. */
function suggestedClipName(item: string): string {
  return `${item.replace(/'/g, '_').replace(/[\\/:*?"<>|]/g, '')}.mp3`;
}

function playButton(file: string, volume = 300): HTMLElement {
  return h(
    'button',
    {
      class: 'btn ghost icon tts-play',
      title: `Play ${clipFileName(file)}`,
      onclick: (e: Event) => {
        e.stopPropagation();
        playVoiceClip(file, volume);
      },
    },
    '▶',
  );
}

/** The volume a spoken copy plays at: the alert volume of the first rule it copies. */
function clipVolume(entry: TtsPlanEntry): number {
  const rule = entry.rules[0];
  const s = rule ? readStyle(rule) : {};
  const alert = s.alertSound && s.alertSound !== 'none' ? s.alertSound.volume : s.customSound && s.customSound !== 'none' ? s.customSound.volume : undefined;
  return alert ?? 300;
}

// ---------------------------------------------------------------------------
// Rendering

function renderAll(options: { inspector?: boolean } = {}): void {
  renderHeader();
  if (state.mode === 'simple') {
    renderSimple($('simple'), simpleHost);
    return;
  }
  renderCategories();
  renderSearch();
  renderTiers();
  if (options.inspector !== false) renderInspector();
  else refreshInspectorPreview();
}

function renderHeader(): void {
  const select = $<HTMLSelectElement>('file-select');
  select.replaceChildren();
  const files = state.listing?.files ?? [];
  if (!files.length && !state.file) select.append(h('option', { value: '' }, 'No filters found in the game folder'));
  const current = state.file?.path;
  if (current && !files.some((f) => f.path === current)) {
    select.append(h('option', { value: current }, state.file!.name));
  }
  for (const f of files) select.append(h('option', { value: f.path }, f.name));
  if (!current) select.prepend(h('option', { value: '', selected: true }, 'Choose a filter…'));
  select.value = current ?? '';

  const edited = isDirty();
  const dirty = fileDirty();
  const label = $('dirty');
  label.textContent = state.doc ? (edited ? 'Unsaved changes' : dirty ? 'Spoken names not saved' : 'Saved') : '';
  label.title = !edited && dirty
    ? ttsOn()
      ? 'Save to write the spoken-name rules into the filter.'
      : 'Save to take the spoken-name rules out of the filter.'
    : '';
  label.classList.toggle('is-dirty', dirty);
  $<HTMLButtonElement>('undo').disabled = !state.undo.length;
  $<HTMLButtonElement>('redo').disabled = !state.redo.length;
  $<HTMLButtonElement>('save').disabled = !dirty;
  renderModeControls(dirty);
  $<HTMLButtonElement>('save-as').disabled = !state.doc;
  $<HTMLButtonElement>('reload-game').disabled = !state.doc;
  document.title = state.file ? `${dirty ? '• ' : ''}${state.file.name} - Loot Filter Designer` : 'Loot Filter Designer';
  renderTtsControl();
}

function renderTtsControl(): void {
  const on = ttsOn();
  const input = $<HTMLInputElement>('tts-toggle');
  input.checked = on;
  input.disabled = !state.doc || !ttsAvailable();
  const control = $('tts-control');
  control.classList.toggle('on', on);
  control.classList.toggle('unavailable', !ttsAvailable());
  const counts = ttsCounts();
  $('tts-count').textContent = !ttsAvailable() ? 'no clips' : on ? items(counts.spoken) : 'off';
  // The voice: only worth a menu when there is more than one.
  const voice = $<HTMLSelectElement>('tts-voice');
  const choices = voiceChoices();
  const current = currentVoice();
  voice.hidden = choices.length < 2;
  control.classList.toggle('has-voices', choices.length >= 2);
  voice.disabled = !state.doc;
  voice.replaceChildren(...choices.map((v) => h('option', { value: v.id, title: v.blurb }, v.name)));
  voice.value = current;
  voice.title = `Voice for ${state.file?.name ?? 'this filter'}`;
  renderScaleControl(on);
  control.title = !ttsAvailable()
    ? `No sound clips named after items in ${state.tts.folder || 'the filter folder'}. Put clips like "Divine Orb.mp3" there.`
    : on
      ? `${items(counts.spoken)} say their name instead of their tier's alert sound. Saving writes one rule per item. Switch off to keep the tier sounds.`
      : 'Spoken names are off for this filter: items keep their tier sounds.';
}

/** The voice volume slider's tooltip: what it does, and what happens until it is set. */
function voiceVolumeHint(): string {
  const base =
    "In-game volume of spoken names and reaction clips, saved into the filter (100% is the game's normal, 300% its loudest). The preview volume only changes what you hear here.";
  return voiceVolume() === undefined ? `${base} Not set yet: each name plays at its tier's alert volume.` : base;
}

/** Sample or Full in the top bar: only while names are on, in a voice that has a sample. */
function renderScaleControl(on: boolean): void {
  const box = $('tts-scale');
  const counts = on && state.doc ? scaleCounts() : undefined;
  box.hidden = !counts;
  if (!counts) {
    box.replaceChildren();
    return;
  }
  const scale = currentScale();
  box.replaceChildren(
    ...(['sample', 'full'] as const).map((s) =>
      h(
        'button',
        {
          class: `s-seg-btn${s === scale ? ' active' : ''}`,
          'data-scale': s,
          'aria-pressed': s === scale ? 'true' : 'false',
          title: scaleTitle(s, counts[s]),
          onclick: () => s !== currentScale() && void setScale(s),
        },
        s === 'sample' ? 'Sample' : 'Full',
      ),
    ),
  );
}

/** "Sample: the voice's few showcase clips. 4 items say their name in this filter." */
function scaleTitle(scale: VoiceScale, n: number): string {
  return scale === 'sample'
    ? `Sample: only the voice's showcase clips (Divine Orb, Mirror…). ${items(n)} ${n === 1 ? 'says its' : 'say their'} name in this filter.`
    : `Full: every item the voice has a clip for. ${items(n)} ${n === 1 ? 'says its' : 'say their'} name in this filter.`;
}

/** The mode switch; in simple mode also the filter pill, and Save/Undo with icons. */
function renderModeControls(dirty: boolean): void {
  const simple = state.mode === 'simple';
  document.body.classList.toggle('mode-simple', simple);
  document.body.classList.toggle('mode-advanced', !simple);
  const toggle = $('mode-toggle');
  toggle.replaceChildren(uiIcon(simple ? 'gear' : 'wand', 16), simple ? 'Advanced' : 'Simple');
  toggle.title = simple ? 'The full editor: every rule, colour and condition' : 'Back to the simple pages';
  // Both modes share the look of the top bar: the filter pill, and buttons with icons.
  $('save').replaceChildren(uiIcon(dirty || !simple ? 'download' : 'check', 16), dirty || !simple ? 'Save' : 'Saved');
  // Words in a span: a crowded Advanced bar shows these three as icons (advanced.css).
  $('undo').replaceChildren(uiIcon('undo', 16), h('span', { class: 'btn-text' }, 'Undo'));
  $('redo').replaceChildren(uiIcon('redo', 16), h('span', { class: 'btn-text' }, 'Redo'));
  $('save-as').replaceChildren(uiIcon('saveAs', 16), h('span', { class: 'btn-text' }, 'Save as…'));
  $('reload-game').replaceChildren(uiIcon('refresh', 16), h('span', { class: 'btn-text' }, 'Reload in game'));
  const pill = $('file-pill');
  pill.replaceChildren(uiIcon('file', 16), h('span', {}, state.file ? state.file.name.replace(/\.filter$/i, '') : 'No filter'));
  if (!simple) pill.append(uiIcon('chevronDown', 14));
  pill.title = simple ? 'Change filter' : 'Filters in your game folder';
}

// ---------------------------------------------------------------------------
// Advanced mode's filter menu: the filters in the game folder, Open file, Show folder

function fileMenuOpen(): boolean {
  return !$('file-menu').hidden;
}

function toggleFileMenu(open = !fileMenuOpen()): void {
  const menu = $('file-menu');
  menu.hidden = !open;
  $('file-pill').setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!open) return;
  $<HTMLButtonElement>('share-filter').disabled = !state.doc;
  const list = $('file-menu-list');
  const files = state.listing?.files ?? [];
  list.replaceChildren(
    ...(files.length
      ? files.map((f) =>
          h(
            'button',
            {
              class: `file-menu-item${f.path === state.file?.path ? ' active' : ''}`,
              'data-path': f.path,
              onclick: () => {
                toggleFileMenu(false);
                if (f.path !== state.file?.path) void openPath(f.path);
              },
            },
            uiIcon('file', 16),
            h('span', {}, f.name.replace(/\.filter$/i, '')),
            f.path === state.file?.path ? uiIcon('check', 16) : null,
          ),
        )
      : [h('div', { class: 'file-menu-empty' }, 'No filters in the game folder')]),
  );
}

function setMode(mode: 'simple' | 'advanced', view?: 'currency'): void {
  state.mode = mode;
  localStorage.setItem('fd.mode', mode);
  if (mode === 'advanced' && view) {
    state.view = view;
    state.blockId = undefined;
  }
  renderAll();
}

/** Parent tiers of the open filter, without the generated spoken-name rules. */
let groupsCache: { doc: FilterDocument; version: number; groups: ParentTierGroup[] } | undefined;
function parentGroups(): ParentTierGroup[] {
  if (!state.doc) return [];
  if (!groupsCache || groupsCache.doc !== state.doc || groupsCache.version !== state.version) {
    groupsCache = { doc: state.doc, version: state.version, groups: parentTiers(state.doc) };
  }
  return groupsCache.groups;
}

function currentGroup(): ParentTierGroup | undefined {
  return parentGroups().find((g) => g.key === state.parentTier);
}

function renderCategories(): void {
  const nav = $('categories');
  nav.replaceChildren();
  if (!state.doc) return;
  const groups = parentGroups();
  // Build & strictness: class, gear and the strictness slider.
  const buildButton = buildNavButton(state.doc, state.view === 'build', () => {
    state.view = 'build';
    state.blockId = undefined;
    renderAll();
  });
  buildButton.prepend(uiIcon('loot', 18));
  nav.append(buildButton);
  // Chase bases: gear bases picked to stand out at any strictness.
  const chased = readChase(state.doc).length;
  nav.append(
    h(
      'button',
      {
        class: `category chase-entry${state.view === 'chase' ? ' active' : ''}`,
        id: 'chase-view',
        title: 'Gear bases you want to stand out, at any strictness',
        onclick: () => {
          state.view = 'chase';
          state.blockId = undefined;
          renderAll();
        },
      },
      uiIcon('target', 18),
      h('span', { class: 'category-name' }, 'Chase bases'),
      h('span', { class: 'category-count' }, chased ? String(chased) : ''),
    ),
  );
  // Gamble: bases worth an Orb of Chance.
  const gambled = gambleRule(state.doc);
  nav.append(
    h(
      'button',
      {
        class: `category gamble-entry${state.view === 'gamble' ? ' active' : ''}`,
        id: 'gamble-view',
        title: 'Bases worth an Orb of Chance, and the uniques they can become',
        onclick: () => {
          state.view = 'gamble';
          state.blockId = undefined;
          renderAll();
        },
      },
      uiIcon('dice', 18),
      h('span', { class: 'category-name' }, 'Gamble'),
      h('span', { class: 'category-count' }, gambled ? String(baseTypes(gambled).length) : ''),
    ),
  );
  if (groups.length) {
    const off = offTiers();
    nav.append(h('div', { class: 'category-group' }, 'Tiers'));
    for (const group of groups) {
      const muted = ttsOn() && off.has(group.key);
      nav.append(
        h(
          'div',
          { class: `tier-row tier-${group.key}` },
          h(
          'button',
          {
            class: `category parent-tier tier-${group.key}${state.view === 'parent' && state.parentTier === group.key ? ' active' : ''}`,
            'data-tier': group.key,
            title: `${group.rules.length} rules in ${group.lists.length} tier lists, ${group.items} named items`,
            onclick: () => {
              state.view = 'parent';
              state.parentTier = group.key;
              state.blockId = undefined;
              renderAll();
            },
          },
          h('span', { class: 'tier-letter' }, group.key.toUpperCase()),
          h('span', { class: 'category-name' }, group.label),
          muted ? h('span', { class: 'tier-mute', title: 'Spoken names are off for this tier' }, uiIcon('mute', 14)) : null,
          h('span', { class: 'category-count' }, String(group.rules.length)),
          ),
          tierEye(group),
        ),
      );
    }
  }
  // Currency tab: every Currency Exchange item, its tier and value.
  nav.append(
    h('div', { class: 'category-group' }, 'Prices'),
    h(
      'button',
      {
        class: `category cx-entry${state.view === 'currency' ? ' active' : ''}`,
        id: 'currency-view',
        title: 'Every item sold on the Currency Exchange: its tier and value, and auto-tiering by value',
        onclick: () => {
          state.view = 'currency';
          state.blockId = undefined;
          renderAll();
        },
      },
      uiIcon('coin', 18),
      h('span', { class: 'category-name' }, 'Currency'),
      h('span', { class: 'category-count' }, String(marketCount() ?? '')),
    ),
  );
  if (ttsAvailable()) {
    const counts = ttsCounts();
    nav.append(
      h('div', { class: 'category-group' }, 'Sounds'),
      h(
        'button',
        {
          class: `category tts-entry${state.view === 'tts' ? ' active' : ''}`,
          id: 'tts-view',
          onclick: () => {
            state.view = 'tts';
            renderAll({ inspector: false });
          },
        },
        uiIcon('sound', 18),
        h('span', { class: 'category-name' }, 'Spoken names'),
        h(
          'span',
          { class: 'category-count', title: `${state.tts.clips.length} clips, ${counts.spoken} items say their name` },
          ttsOn() ? `${counts.spoken}/${state.tts.clips.length}` : 'off',
        ),
      ),
    );
  }
  const q = $<HTMLInputElement>('category-filter').value.trim().toLowerCase();
  // The lists' filter box only shows with the detailed lists.
  const listsOpen = !groups.length || state.showLists || !!q || state.view === 'tiers';
  nav.closest('.sidebar')?.classList.toggle('lists-open', listsOpen);
  // With parent tiers, the detailed lists fold away unless asked for (or searched).
  if (groups.length) {
    const open = listsOpen;
    nav.append(
      h(
        'button',
        {
          class: `category-group lists-toggle${open ? ' open' : ''}`,
          id: 'lists-toggle',
          title: open ? 'Hide the detailed tier lists' : 'Show every tier list (currency, omens, essences…)',
          onclick: () => {
            state.showLists = !open;
            localStorage.setItem('fd.showLists', state.showLists ? '1' : '0');
            if (!state.showLists && state.view === 'tiers') state.view = 'parent';
            renderAll({ inspector: false });
          },
        },
        uiIcon('list', 16),
        h('span', { class: 'category-name' }, 'Detailed tier lists'),
        h('span', { class: 'lists-caret' }, open ? '▾' : '▸'),
      ),
    );
    if (!open) return;
  }
  const all = categories(state.doc).filter((c) => !q || c.label.toLowerCase().includes(q));
  const currency = all.filter((c) => isCurrencyLike(c.key));
  const rest = all.filter((c) => !isCurrencyLike(c.key));
  const sections: [string, TierCategory[]][] = currency.length && rest.length
    ? [['Currency & stackables', currency], ['Everything else', rest]]
    : [['', all]];
  for (const [title, cats] of sections) {
    if (title) nav.append(h('div', { class: 'category-group' }, title));
    for (const cat of cats) renderCategory(nav, cat);
  }
}

/**
 * The rules of a tier that a whole-tier switch may touch: the ones that are
 * on, and switched-off ones that name items. A switched-off rule that names
 * nothing (NeverSink keeps empty tiers like that) would catch every item
 * once on, so it stays off.
 */
function liveRules(rules: FilterBlock[]): FilterBlock[] {
  return rules.filter((b) => b.enabled || listedItems(b).length > 0);
}

/** How many of a parent tier's live rules show an item. */
function tierShown(group: ParentTierGroup): number {
  return liveRules(group.rules).filter((b) => b.enabled && b.visibility !== 'Hide').length;
}

/** Sets a whole tier to Show, Minimal or Hide, as one undo step. */
function setTierVisibility(rules: FilterBlock[], visibility: Visibility): number {
  const ids = new Set(liveRules(rules).filter((b) => b.enabled || visibility !== 'Hide').map((b) => b.id));
  edit((doc) => {
    for (const b of blocks(doc)) {
      if (!ids.has(b.id)) continue;
      b.enabled = true;
      setVisibility(b, visibility);
    }
  });
  return ids.size;
}

/** Hides or shows a whole tier in one click, in every tier list. */
function setTierShown(group: ParentTierGroup, show: boolean): void {
  const n = setTierVisibility(group.rules, show ? 'Show' : 'Hide');
  status(`${group.label} ${show ? 'shown' : 'hidden'}: ${n} rule${n === 1 ? '' : 's'}.`);
}

function tierEye(group: ParentTierGroup): HTMLElement {
  const shown = tierShown(group);
  const total = liveRules(group.rules).length;
  const state_ = shown === 0 ? 'hidden' : shown < total ? 'part' : 'shown';
  return h(
    'button',
    {
      class: `tier-eye ${state_}`,
      'data-tier': group.key,
      'aria-pressed': shown === 0 ? 'true' : 'false',
      title:
        shown === 0
          ? `${group.label} is hidden. Click to show it.`
          : `${group.label}: ${shown} of ${total} rules show. Click to hide the whole tier.`,
      onclick: () => setTierShown(group, shown === 0),
    },
    uiIcon(shown === 0 ? 'eyeOff' : 'eye', 16),
  );
}

function renderCategory(nav: HTMLElement, cat: TierCategory): void {
  const named = cat.tiers.reduce((n, b) => n + listedItems(b).length, 0);
  nav.append(
    h(
      'button',
      {
        class: `category${cat.key === state.categoryKey && state.view === 'tiers' ? ' active' : ''}`,
        'data-key': cat.key,
        onclick: () => {
          state.categoryKey = cat.key;
          state.view = 'tiers';
          state.blockId = undefined;
          renderAll();
        },
      },
      h('span', { class: 'category-name' }, cat.label),
      h('span', { class: 'category-count', title: `${cat.tiers.length} rules, ${named} named items · $type->${cat.key}` }, String(cat.tiers.length)),
    ),
  );
}

function renderSearch(): void {
  const box = $('search-results');
  box.replaceChildren();
  const q = $<HTMLInputElement>('search').value;
  if (!q.trim()) return;
  const results = searchCatalog(state.catalog, q, 40);
  const uniques = uniqueData();
  const found = uniques ? searchUniques(uniques.bases, q, 20) : [];
  if (!results.length && !found.length) {
    box.append(h('div', { class: 'empty small' }, uniques ? 'No item matches that name.' : 'No item matches that name. Loading uniques…'));
    return;
  }
  for (const item of results) {
    const block = state.doc ? itemShownBy(state.doc, item.name) : undefined;
    box.append(
      h(
        'button',
        {
          class: `result${state.item === item.name ? ' active' : ''}`,
          onclick: () => openItem(item.name),
        },
        icon(item.name),
        h('span', { class: 'result-text' }, h('span', { class: 'result-name' }, item.name), h('span', { class: 'result-cat' }, item.category)),
        block
          ? h('span', { class: 'result-tier' }, ruleLabel(block, tierShort(block), effectiveVisibility(block), 0.32))
          : h('span', { class: 'result-tier none', title: 'No rule names this item' }, '—'),
      ),
    );
  }
  if (found.length) box.append(h('div', { class: 'results-head' }, 'Uniques'));
  for (const u of found) box.append(uniqueResult(u));
}

/** A unique in the search results: where a unique of its base drops (a filter can't see the unique's name). */
function uniqueResult(u: UniqueItem): HTMLElement {
  const placed = state.doc ? placeUnique(state.doc, u.base) : undefined;
  const block = placed?.block;
  const art = uniquePrice(state.uniques.prices, u)?.icon;
  return h(
    'button',
    {
      class: `result result-unique${state.view === 'item' && state.item === u.base && state.itemView.unique === u.name ? ' active' : ''}`,
      'data-unique': `${u.name}|${u.base}`,
      onclick: () => openUnique(u),
    },
    art ? h('img', { class: 'item-icon', src: art, alt: '', loading: 'lazy' }) : icon(u.name),
    h('span', { class: 'result-text' }, h('span', { class: 'result-name unique-name' }, u.name), h('span', { class: 'result-cat' }, `Unique ${u.base}`)),
    block && placed
      ? h('span', { class: 'result-tier' }, itemLabel(placed.style, tierShort(block), placed.shown ? effectiveVisibility(block) : 'Hide', 0.32))
      : h('span', { class: 'result-tier none', title: 'No rule catches it' }, '—'),
  );
}

function currentCategory(): TierCategory | undefined {
  return state.doc ? categories(state.doc).find((c) => c.key === state.categoryKey) : undefined;
}

function renderTiers(): void {
  const main = $('tiers');
  main.replaceChildren();
  if (!state.doc) {
    main.append(
      h(
        'div',
        { class: 'welcome' },
        h('span', { class: 'head-icon big' }, uiIcon('file', 40)),
        h('h1', {}, 'Open a loot filter'),
        h('p', {}, 'Pick one of your filters at the top, or use Open… to load any .filter file. Then search for an item to see its tier, drag items between tiers, and restyle any tier.'),
      ),
    );
    return;
  }
  if (state.view === 'tts' && ttsAvailable()) {
    renderTtsView(main);
    return;
  }
  if (state.view === 'item' && state.item) {
    renderItemView(main, state.item);
    return;
  }
  if (state.view === 'build') {
    renderBuildView(main, { doc: state.doc, edit: (change) => edit(change), save: async () => void (await save()), reloadInGame, status });
    return;
  }
  if (state.view === 'currency') {
    renderCurrencyView(main, currencyHost);
    return;
  }
  if (state.view === 'chase') {
    const host: ChaseHost = { doc: () => state.doc, edit: (change) => edit(change), status };
    const tiers = gearTierCard(host);
    main.append(
      h(
        'div',
        { class: 'bx bx-chase' },
        h('div', { class: 'tiers-head' }, h('span', { class: 'head-icon' }, uiIcon('target', 22)), h('h1', {}, 'Chase bases')),
        h('section', { class: 'bx-card' }, chaseCard(host)),
        tiers && h('section', { class: 'bx-card' }, tiers),
      ),
    );
    return;
  }
  if (state.view === 'gamble') {
    const redraw = () => {
      if (state.view === 'gamble') renderAll();
    };
    const cards = gambleCards({
      doc: () => state.doc,
      edit: (change) => edit(change),
      status,
      uniques: uniqueData,
      market: () => marketData({ ...currencyHost, rerender: () => queueMicrotask(redraw) }),
      rerender: redraw,
    });
    main.append(
      h(
        'div',
        { class: 'bx bx-gamble' },
        h('div', { class: 'tiers-head' }, h('span', { class: 'head-icon' }, uiIcon('dice', 22)), h('h1', {}, 'Gamble')),
        ...cards.map((c) => h('section', { class: 'bx-card' }, c)),
      ),
    );
    return;
  }
  const group = state.view === 'parent' ? currentGroup() : undefined;
  if (group) {
    renderParentView(main, group);
    return;
  }
  const cat = currentCategory();
  if (!cat) return;
  main.append(
    h(
      'div',
      { class: 'tiers-head' },
      h('span', { class: 'head-icon' }, uiIcon('list', 22)),
      h('h1', {}, cat.label),
      h('span', { class: 'muted', title: 'Drag an item onto another tier to move it' }, `${cat.tiers.length} rules`),
      newRuleButton(cat.key),
    ),
  );
  for (const block of cat.tiers) main.append(tierCard(block));
}

/**
 * One parent tier: its tier-wide overrides on top, then its rules from every
 * tier list, grouped by list.
 */
function renderParentView(main: HTMLElement, group: ParentTierGroup): void {
  main.append(
    h(
      'div',
      { class: 'tiers-head' },
      h('span', { class: `head-icon tier-${group.key}` }, h('span', { class: 'tier-letter' }, group.key.toUpperCase())),
      h('h1', {}, group.label),
      h('span', { class: 'muted' }, `${group.rules.length} rules across ${group.lists.length} tier lists · ${items(group.items)}`),
      newRuleButton(group.lists[0], group.key),
    ),
    overridesPanel(group),
  );
  for (const list of group.lists) {
    main.append(h('h3', { class: 'list-head', title: `$type->${list}` }, categoryLabel(list)));
    for (const block of group.rules) if (categoryKey(block) === list) main.append(tierCard(block));
  }
}

/** The value every rule shares, or undefined when they differ. */
function shared<T>(values: T[], key: (v: T) => string = (v) => JSON.stringify(v ?? null)): { mixed: boolean; value: T | undefined } {
  const first = values[0];
  const mixed = values.some((v) => key(v) !== key(first as T));
  return { mixed, value: mixed ? undefined : first };
}

/**
 * Tier-wide overrides: each control rewrites that one setting on every rule
 * of the parent tier, as a single undo step. Spoken names are a switch kept
 * with the designer's settings, not in the filter.
 */
function overridesPanel(group: ParentTierGroup): HTMLElement {
  const rules = group.rules;
  const ids = new Set(rules.map((b) => b.id));
  const styles = rules.map(readStyle);
  const panel = h('section', { class: 'overrides', id: 'tier-overrides', 'data-tier': group.key });
  panel.append(h('div', { class: 'overrides-head' }, h('h2', {}, `Whole ${group.label}`), h('span', { class: 'muted', title: 'Each change here rewrites that setting on every rule below' }, `${rules.length} rules`)));
  const grid = h('div', { class: 'overrides-grid' });
  panel.append(grid);
  const field = (label: string, ...controls: (HTMLElement | null)[]) =>
    grid.append(h('div', { class: 'override' }, h('div', { class: 'field-label' }, label), h('div', { class: 'row' }, ...controls)));

  /** Edits every rule of the tier; `key` folds a slider drag into one undo step. */
  const each = (change: (b: FilterBlock, i: number) => void, key?: string) =>
    edit(
      (doc) => {
        let i = 0;
        for (const b of blocks(doc)) if (ids.has(b.id)) change(b, i++);
      },
      key ? `tier:${group.key}:${key}` : undefined,
      { inspector: !key },
    );

  // Spoken names
  if (ttsAvailable()) {
    const on = !offTiers().has(group.key);
    const plan = ttsPlan().plan;
    const here = plan.filter((e) => e.rules.some((r) => ids.has(r.id)));
    const speaking = here.filter((e) => e.status === 'spoken').length;
    const input = h('input', { type: 'checkbox', id: 'tier-tts-toggle', checked: on, disabled: !ttsOn() });
    input.addEventListener('change', () => void setTierTts(group.key, input.checked));
    field(
      'Spoken names',
      h('label', { class: 'switch' }, input, h('span', { class: 'slider' })),
      h(
        'span',
        { class: 'muted', id: 'tier-tts-note' },
        !ttsOn()
          ? 'Off for this whole filter'
          : on
            ? `${items(speaking)} say their name`
            : `Off: ${items(here.length)} keep the tier sound`,
      ),
    );
  }

  // Visibility
  const vis = shared(liveRules(rules).map(effectiveVisibility));
  field(
    'Visibility',
    h(
      'div',
      { class: 'segmented', id: 'tier-visibility' },
      ...(['Show', 'Minimal', 'Hide'] as const).map((v) =>
        h(
          'button',
          {
            class: vis.value === v ? 'active' : '',
            onclick: () => setTierVisibility(rules, v),
          },
          v,
        ),
      ),
    ),
    vis.mixed ? h('span', { class: 'mixed' }, 'mixed') : null,
  );

  // Font size
  const size = shared(styles.map((st) => st.fontSize));
  const sizeRange = h('input', { type: 'range', id: 'tier-font-size', min: FONT_SIZE_MIN, max: FONT_SIZE_MAX, value: size.value ?? 40 });
  const sizeValue = h('span', { class: 'value' }, size.mixed ? 'mixed' : size.value === undefined ? 'default' : String(size.value));
  sizeRange.addEventListener('input', () => {
    sizeValue.textContent = sizeRange.value;
    each((b) => applyStyle(b, { fontSize: Number(sizeRange.value) }), 'fontSize');
  });
  field('Font size', sizeRange, sizeValue);

  // Alert sound
  const sounds = styles.map((st) => st.alertSound);
  const snd = shared(sounds, (v) => (v === undefined ? '' : v === 'none' ? 'None' : v.id));
  const sndSelect = optionSelect(
    'tier-sound',
    [...(tierSoundChanged(soundHost, rules, group.key) ? ['default'] : []), '', 'None', ...ALERT_SOUND_IDS.map(String)],
    snd.mixed ? '' : snd.value === undefined ? '' : snd.value === 'none' ? 'None' : snd.value.id,
    { default: defaultLabel(rules), '': snd.mixed ? 'Mixed (keep)' : 'Not set', None: 'Silent' },
  );
  const firstVolume = sounds.find((v) => v && v !== 'none') as { volume?: number } | undefined;
  const volume = h('input', { type: 'range', id: 'tier-volume', min: 0, max: 300, value: firstVolume?.volume ?? 300, title: 'Volume' });
  const volumeValue = h('span', { class: 'value' }, volume.value);
  sndSelect.addEventListener('change', () => {
    const v = sndSelect.value;
    if (v === '') return;
    if (v === 'default') return void useDefaultSounds(soundHost, group.label, ids, [group.key]);
    each((b) => {
      const old = readStyle(b).alertSound;
      const keep = old && old !== 'none' ? old : undefined;
      // A sound file would play over the alert picked here.
      setRuleSound(b, v === 'None' ? { volume: MAX_ALERT_VOLUME } : { alert: v, volume: keep?.volume ?? Number(volume.value) });
    });
    if (/^\d+$/.test(v)) playAlert(v, Number(volume.value));
  });
  volume.addEventListener('input', () => {
    volumeValue.textContent = volume.value;
    each((b) => {
      const old = readStyle(b).alertSound;
      if (!old || old === 'none') return;
      rememberSound(b);
      applyStyle(b, { alertSound: { ...old, volume: Number(volume.value) } });
    }, 'volume');
  });
  field('Alert sound', sndSelect, h('button', {
    class: 'btn ghost icon',
    title: 'Preview',
    onclick: () => /^\d+$/.test(sndSelect.value) && playAlert(sndSelect.value, Number(volume.value)),
  }, '▶'));
  field('Alert volume', volume, volumeValue);
  field('Your own sound', ...ruleSoundRow(soundHost, group.label, rules, group.key));

  // Light beam
  const effects = styles.map((st) => st.effect);
  const fx = shared(effects, (v) => (v === undefined ? '' : v === 'none' ? 'None' : v.color));
  const beamSelect = optionSelect('tier-beam', ['', 'None', ...EFFECT_COLORS], fx.mixed || fx.value === undefined ? '' : fx.value === 'none' ? 'None' : fx.value.color, {
    '': fx.mixed ? 'Mixed (keep)' : 'Not set',
    None: 'No beam',
  });
  beamSelect.addEventListener('change', () => {
    const v = beamSelect.value;
    if (v === '') return;
    each((b) => {
      const old = readStyle(b).effect;
      applyStyle(b, { effect: v === 'None' ? 'none' : { color: v, temp: !!old && old !== 'none' && old.temp } });
    });
  });
  field('Light beam', beamSelect);

  // Minimap icon
  const icons = styles.map((st) => st.minimapIcon);
  const mm = shared(icons, (v) => (v === undefined ? '' : v === 'none' ? 'None' : v.color));
  const mmSelect = optionSelect('tier-minimap', ['', 'None', ...EFFECT_COLORS], mm.mixed || mm.value === undefined ? '' : mm.value === 'none' ? 'None' : mm.value.color, {
    '': mm.mixed ? 'Mixed (keep)' : 'Not set',
    None: 'No icon',
  });
  mmSelect.addEventListener('change', () => {
    const v = mmSelect.value;
    if (v === '') return;
    each((b) => {
      const old = readStyle(b).minimapIcon;
      const keep = old && old !== 'none' ? old : { shape: 'Star', size: 1 };
      applyStyle(b, { minimapIcon: v === 'None' ? 'none' : { color: v, shape: keep.shape, size: keep.size } });
    });
  });
  field('Minimap icon colour', mmSelect);

  // Copy one rule's whole look onto the tier
  if (rules.length > 1) {
    const from = h('select', { id: 'tier-copy-style' }, h('option', { value: '' }, 'Pick a rule…'));
    for (const b of rules) from.append(h('option', { value: b.id }, tierShort(b)));
    from.addEventListener('change', () => {
      const src = rules.find((b) => b.id === Number(from.value));
      if (!src) return;
      const st = readStyle(src);
      const keys: (keyof FilterStyle)[] = ['fontSize', 'textColor', 'borderColor', 'backgroundColor', 'alertSound', 'customSound', 'effect', 'minimapIcon', 'dropSound'];
      each((b) => {
        rememberSound(b);
        applyStyle(b, Object.fromEntries(keys.map((k) => [k, st[k]])));
      });
      status(`Every ${group.label} rule now looks like ${tierShort(src)}.`);
    });
    field('Same look for all', from);
  }
  return panel;
}

// ---------------------------------------------------------------------------
// Rule builder: make your own rule inside a tier list without writing filter syntax

function newRuleButton(listKey: string | undefined, parent?: ParentTier): HTMLElement {
  return h(
    'button',
    {
      class: 'btn small new-rule',
      id: 'new-rule',
      title: 'Make your own rule in this tier list: pick items and conditions, then style it',
      onclick: () => openRuleBuilder({ listKey, parent }),
    },
    '+ New rule',
  );
}

/**
 * Applies a change that adds or removes rules, then re-reads the filter so
 * every rule gets a fresh id in file order (ids also decide which rule comes first).
 */
function editStructure(change: (doc: FilterDocument) => void): boolean {
  const doc = state.doc;
  if (!doc) return false;
  const before = serializeFilter(doc);
  change(doc);
  const after = serializeFilter(doc);
  if (before === after) return false;
  state.doc = parseFilter(after);
  state.version++;
  state.undo.push(before);
  state.redo = [];
  state.lastEditKey = undefined;
  return true;
}

interface BuilderOptions {
  listKey?: string;
  /** Prefill: items and classes to match. */
  items?: string[];
  classes?: string[];
  /** Prefill: the rule to sit above and the rule to look like. */
  aboveId?: number;
  lookId?: number;
  parent?: ParentTier;
  /** A custom rule to edit instead of making a new one. */
  editing?: FilterBlock;
}

function openRuleBuilder(options: BuilderOptions): void {
  const doc = state.doc;
  if (!doc) return;
  document.getElementById('rule-builder')?.remove();
  const editing = options.editing;
  const spec: RuleSpec = editing
    ? readRuleSpec(editing)
    : {
        name: '',
        type: options.listKey,
        parent: options.parent,
        visibility: 'Show',
        items: [...(options.items ?? [])],
        classes: [...(options.classes ?? [])],
        rarity: [],
      };
  const cats = categories(doc);
  const listOf = (key: string | undefined) => cats.find((c) => c.key === key)?.tiers.filter((b) => b !== editing) ?? [];

  const dialog = h('dialog', { id: 'rule-builder', class: 'rule-builder' });
  const form = h('form', { method: 'dialog' });
  dialog.append(form);
  const row = (label: string, ...controls: (HTMLElement | string | null)[]) =>
    h('label', { class: 'rb-row' }, h('span', { class: 'field-label' }, label), h('span', { class: 'rb-controls' }, ...controls));

  // Name
  const name = h('input', { type: 'text', id: 'rb-name', value: spec.name, placeholder: 'e.g. Rattling Sceptres for crafting' });

  // Tier list, parent tier, place above, look
  const list = h('select', { id: 'rb-list' }, h('option', { value: '' }, 'No tier list (shows under Other rules)'));
  for (const c of cats) if (!c.key.startsWith('class:') && c.key !== 'other') list.append(h('option', { value: c.key, selected: c.key === spec.type }, c.label));
  const parent = h('select', { id: 'rb-parent' }, h('option', { value: '' }, 'None'));
  for (const t of PARENT_TIERS) parent.append(h('option', { value: t, selected: t === spec.parent }, PARENT_TIER_NAMES[t]));
  const above = h('select', { id: 'rb-above' });
  const look = h('select', { id: 'rb-look' });
  const fillPlacement = () => {
    const rules = listOf(list.value || undefined);
    const fallback = rules.length ? rules : blocks(doc).filter((b) => b !== editing);
    above.replaceChildren(h('option', { value: '' }, 'The bottom of the filter'));
    look.replaceChildren(h('option', { value: '' }, 'Plain (style it afterwards)'));
    const selected = selectedBlock();
    for (const b of fallback) {
      const label = `${tierLabel(b)}${b.enabled ? '' : ' (off)'}`;
      above.append(h('option', { value: b.id, selected: b === selected }, label));
      look.append(h('option', { value: b.id, selected: b === selected }, label));
    }
    if (!fallback.includes(selected!) && fallback[0]) {
      above.value = String(fallback[0].id);
      look.value = String(fallback[0].id);
    }
  };
  list.addEventListener('change', fillPlacement);
  fillPlacement();
  if (options.aboveId !== undefined && above.querySelector(`option[value="${options.aboveId}"]`)) above.value = String(options.aboveId);
  if (options.lookId !== undefined && look.querySelector(`option[value="${options.lookId}"]`)) look.value = String(options.lookId);

  // Visibility
  let visibility = spec.visibility;
  const vis = h(
    'div',
    { class: 'segmented', id: 'rb-visibility' },
    ...(['Show', 'Minimal', 'Hide'] as const).map((v) =>
      h('button', {
        type: 'button',
        class: v === visibility ? 'active' : '',
        onclick: (e: Event) => {
          visibility = v;
          vis.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === e.currentTarget));
        },
      }, v),
    ),
  );

  // Items and classes: type a name, pick it from the list, Enter adds it.
  const chipPicker = (id: string, values: string[], options: string[], placeholder: string) => {
    const box = h('div', { class: 'rb-chips', id });
    const datalist = h('datalist', { id: `${id}-list` }, ...options.map((o) => h('option', { value: o })));
    const input = h('input', { type: 'text', list: `${id}-list`, placeholder, id: `${id}-input` });
    const draw = () => {
      box.replaceChildren(
        ...values.map((v) =>
          h('span', { class: 'chip rb-chip' }, h('span', { class: 'chip-name' }, v), h('button', {
            type: 'button',
            class: 'rb-remove',
            title: `Remove ${v}`,
            onclick: () => {
              values.splice(values.indexOf(v), 1);
              draw();
            },
          }, '×')),
        ),
        input,
        datalist,
      );
    };
    const add = () => {
      const v = input.value.trim();
      if (!v) return;
      const match = options.find((o) => o.toLowerCase() === v.toLowerCase()) ?? v;
      if (!values.includes(match)) values.push(match);
      input.value = '';
      draw();
      input.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        add();
      }
    });
    // Picking from the suggestions fires "change" without Enter.
    input.addEventListener('change', () => {
      if (options.some((o) => o === input.value)) add();
    });
    draw();
    return box;
  };
  const itemNames = [...new Set(state.catalog.map((i) => i.name))];
  const itemsBox = chipPicker('rb-items', spec.items, itemNames, 'Type an item name…');
  const classBox = chipPicker('rb-classes', spec.classes, filterClasses(doc), 'Any class');

  // Rarity
  const rarity = h('span', { class: 'rb-rarity', id: 'rb-rarity' }, ...RARITIES.map((r) => {
    const cb = h('input', { type: 'checkbox', value: r, checked: spec.rarity.includes(r) });
    return h('label', { class: 'check' }, cb, r);
  }));

  // Numbers: blank means "any".
  const num = (id: string, value: number | undefined, max: number) =>
    h('input', { type: 'number', id, min: 0, max, value: value ?? '', placeholder: 'any', class: 'rb-num' });
  const quality = num('rb-quality', spec.quality, 30);
  const sockets = num('rb-sockets', spec.sockets, 6);
  const itemLevel = num('rb-ilvl', spec.itemLevel, 100);
  const areaLevel = num('rb-alvl', spec.areaLevel, 100);
  const stack = num('rb-stack', spec.stackSize, 100000);
  const corrupted = optionSelect('rb-corrupted', ['', 'yes', 'no'], spec.corrupted === undefined ? '' : spec.corrupted ? 'yes' : 'no', {
    '': 'Either',
    yes: 'Only corrupted',
    no: 'Not corrupted',
  });

  const error = h('div', { class: 'rb-error', id: 'rb-error' });
  const save = h('button', { type: 'submit', class: 'btn primary', id: 'rb-save' }, editing ? 'Save rule' : 'Add rule');
  const cancel = h('button', { type: 'button', class: 'btn', onclick: () => dialog.close() }, 'Cancel');

  form.append(
    h('h2', {}, editing ? 'Edit your rule' : 'New rule'),
    h('div', { class: 'muted rb-intro' }, 'Items matching every condition get this look. It sits above the rule you pick, so it wins.'),
    row('Name', name),
    h('div', { class: 'rb-section' }, 'Which items'),
    row('Items', itemsBox),
    row('Item class', classBox),
    row('Rarity', rarity),
    h(
      'div',
      { class: 'rb-grid' },
      row('Min quality', quality),
      row('Min sockets', sockets),
      row('Min item level', itemLevel),
      row('Min area level', areaLevel),
      row('Min stack size', stack),
      row('Corrupted', corrupted),
    ),
    h('div', { class: 'rb-section' }, 'Where and how'),
    row('Tier list', list),
    row('Parent tier', parent),
    ...(editing ? [] : [row('Place it above', above), row('Look like', look)]),
    row('Visibility', vis),
    error,
    h('div', { class: 'rb-buttons' }, cancel, save),
  );

  const read = (): RuleSpec => {
    const n = (el: HTMLInputElement) => (el.value === '' ? undefined : Math.max(0, Math.round(Number(el.value))));
    return {
      name: name.value.trim(),
      type: list.value || undefined,
      parent: (parent.value || undefined) as ParentTier | undefined,
      visibility,
      items: spec.items,
      classes: spec.classes,
      rarity: [...rarity.querySelectorAll('input')].filter((c) => c.checked).map((c) => c.value),
      quality: n(quality),
      sockets: n(sockets),
      itemLevel: n(itemLevel),
      areaLevel: n(areaLevel),
      stackSize: n(stack),
      // No box for it: a gem level rule (gem-levels.ts) keeps its level.
      gemLevel: spec.gemLevel,
      corrupted: corrupted.value === '' ? undefined : corrupted.value === 'yes',
    };
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = read();
    try {
      let tier: string | undefined;
      if (editing) {
        const id = editing.id;
        editStructure((d) => updateCustomRule(blocks(d).find((b) => b.id === id)!, next));
        tier = editing.tier;
      } else {
        editStructure((d) => {
          const all = blocks(d);
          const before = all.find((b) => b.id === Number(above.value));
          const lookOf = all.find((b) => b.id === Number(look.value));
          tier = addCustomRule(d, next, before, lookOf);
        });
      }
      const made = blocks(state.doc!).find((b) => b.tier === tier);
      dialog.close();
      if (made) {
        state.blockId = made.id;
        state.categoryKey = categoryKey(made);
        if (state.view !== 'item') state.item = undefined;
        // Show it where it now lives: its parent tier in the simple view, else its tier list.
        const p = parentTierOf(made);
        if (state.view === 'item') {
          // Stay on the item: the new rule now heads its list.
        } else if (p && state.view !== 'tiers') {
          state.view = 'parent';
          state.parentTier = p;
        } else {
          state.view = 'tiers';
        }
      }
      renderAll();
      document.querySelector(`[data-block="${state.blockId}"]`)?.scrollIntoView({ block: 'nearest' });
      status(editing ? `Updated "${tierLabel(made!)}".` : `Added "${tierLabel(made!)}". Style it on the right; Save writes it into the filter.`);
    } catch (err) {
      error.textContent = (err as Error).message;
    }
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

function deleteRule(block: FilterBlock): void {
  const id = block.id;
  const label = tierLabel(block);
  editStructure((d) => deleteCustomRule(d, blocks(d).find((b) => b.id === id)!));
  state.blockId = undefined;
  renderAll();
  status(`Deleted "${label}". Undo brings it back.`);
}

// ---------------------------------------------------------------------------
// Item view: every rule an item can land on

const AREAS = { maps: [65, 83], campaign: [1, 64], any: undefined } as const;

function openItem(name: string): void {
  state.itemView.unique = undefined;
  state.view = 'item';
  selectItem(name);
}

/** Opens a unique's base in the item view, as a unique, with the rule that decides it selected. */
function openUnique(u: UniqueItem): void {
  state.itemView.rarity = 'Unique';
  state.itemView.unique = u.name;
  state.view = 'item';
  state.item = u.base;
  const block = state.doc ? placeUnique(state.doc, u.base).block : undefined;
  if (block) {
    state.blockId = block.id;
    state.categoryKey = categoryKey(block);
  }
  renderAll();
  document.querySelector(`[data-block="${state.blockId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function currentItemClass(name: string): string | undefined {
  if (state.itemView.classFor !== name) {
    state.itemView.classFor = name;
    state.itemView.itemClass = (state.doc ? itemClassOf(state.doc, name) : undefined) ?? (uniqueBaseClass(name) || undefined);
  }
  return state.itemView.itemClass;
}

function segmented<T extends string>(id: string, options: [T, string][], value: T, change: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 'segmented small', id },
    ...options.map(([v, label]) => h('button', { class: v === value ? 'active' : '', 'data-value': v, onclick: () => change(v) }, label)),
  );
}

function renderItemView(main: HTMLElement, name: string): void {
  const doc = state.doc!;
  const view = state.itemView;
  const itemClass = currentItemClass(name);
  const area = AREAS[view.area];
  const rules = itemRules(doc, name, {
    itemClass,
    rarity: view.rarity || undefined,
    area: area ? [area[0], area[1]] : undefined,
  });
  // Unique tiers name hundreds of bases, yet a rule naming the base is about a unique of it.
  const forUnique = !!view.unique && view.rarity === 'Unique';
  const aboutIt = (r: ItemRule) => r.specific || (forUnique && r.named);
  const general = rules.filter((r) => !aboutIt(r)).length;
  const shown = view.showGeneral ? rules : rules.filter(aboutIt);
  const end = rules.find((r) => r.match === 'always' && !r.continues);
  const first = rules.find((r) => !r.continues) ?? rules[0];
  const named = rules.find((r) => r.named && !r.continues);

  const classSelect = h('select', { id: 'item-class', title: 'The item class decides which general rules can catch it' }, h('option', { value: '' }, 'Class unknown'));
  for (const c of filterClasses(doc)) classSelect.append(h('option', { value: c, selected: c === itemClass }, c));
  classSelect.addEventListener('change', () => {
    view.itemClass = classSelect.value || undefined;
    renderTiers();
  });

  main.append(
    h(
      'div',
      { class: 'tiers-head item-head-main' },
      icon(name),
      h('h1', {}, name),
      classSelect,
      h(
        'button',
        {
          class: 'btn small new-rule',
          id: 'item-new-rule',
          title: `Make a rule just for ${name}, above every rule below`,
          onclick: () =>
            openRuleBuilder({
              listKey: (first?.block.type ?? undefined),
              items: [name],
              classes: itemClass ? [itemClass] : [],
              aboveId: first?.block.id,
              lookId: (named ?? first)?.block.id,
            }),
        },
        '+ New rule for this item',
      ),
    ),
    h(
      'div',
      { class: 'item-filters' },
      segmented<ItemRarity | ''>('item-rarity', [['', 'Any rarity'], ['Normal', 'Normal'], ['Magic', 'Magic'], ['Rare', 'Rare'], ['Unique', 'Unique']], view.rarity, (v) => {
        view.rarity = v;
        renderTiers();
      }),
      segmented<'maps' | 'campaign' | 'any'>('item-area', [['maps', 'In maps'], ['campaign', 'Campaign'], ['any', 'Anywhere']], view.area, (v) => {
        view.area = v;
        renderTiers();
      }),
      h(
        'label',
        { class: 'check general-toggle', title: 'Rules that can also catch it but aren\'t about this item: by class, rarity, quality, sockets, mod tier, or long lists of bases' },
        (() => {
          const cb = h('input', { type: 'checkbox', id: 'item-general', checked: view.showGeneral });
          cb.addEventListener('change', () => {
            view.showGeneral = cb.checked;
            localStorage.setItem('fd.showGeneral', cb.checked ? '1' : '0');
            renderTiers();
          });
          return cb;
        })(),
        `General rules (${general})`,
      ),
    ),
    h(
      'div',
      { class: 'item-summary', id: 'item-summary' },
      !rules.length
        ? 'No rule can catch it here: the game shows it plainly.'
        : shown.length
          ? `${shown.length} rule${shown.length === 1 ? '' : 's'}${view.showGeneral ? '' : ' for this item'}, top to bottom. The first one that fits wins.`
          : 'No rule is just for this item. Add one with "+ New rule for this item", or tick General rules to see what catches it now.',
      !view.showGeneral || end ? '' : ' None is certain, so it may fall through to the game default.',
    ),
  );
  const note = uniqueNote(name);
  if (note) main.querySelector('.item-head-main')?.after(note);
  const list = h('div', { class: 'item-rules', id: 'item-rules' });
  for (const rule of shown) list.append(itemRuleRow(name, rule));
  main.append(list);
}

/** Opened for a unique: it drops as its base, alike with every other unique on that base. */
function uniqueNote(base: string): HTMLElement | null {
  const name = state.itemView.unique;
  if (!name || state.itemView.rarity !== 'Unique') return null;
  const others = uniquesOnBase(state.uniques.bases, base).filter((n) => n !== name);
  const list = others.length > 1 ? `${others.slice(0, -1).join(', ')} and ${others.at(-1)}` : others[0];
  const alike = list ? `, like ${list}: a filter sees the base, not the unique` : '';
  return h('div', { class: 'item-summary unique-note', id: 'item-unique' }, h('span', { class: 'unique-name' }, name), ` drops as a unique ${base}${alike}.`);
}

function itemRuleRow(name: string, rule: ItemRule): HTMLElement {
  const b = rule.block;
  const vis = effectiveVisibility(b);
  const row = h(
    'div',
    {
      class: `item-rule${b.id === state.blockId ? ' selected' : ''}${rule.match === 'always' ? ' always' : ''}${rule.continues ? ' continues' : ''}`,
      'data-block': b.id,
      onclick: () => {
        state.blockId = b.id;
        state.categoryKey = categoryKey(b);
        renderAll();
      },
    },
    h('div', { class: 'item-rule-look' }, ruleLabel(b, name, vis, 0.3)),
    h(
      'div',
      { class: 'item-rule-text' },
      h('div', { class: 'item-rule-name', title: tierTag(b) }, tierLabel(b), h('span', { class: 'item-rule-list' }, categoryLabel(categoryKey(b)))),
      h(
        'div',
        { class: 'cond-chips' },
        ...(rule.match === 'always' ? [h('span', { class: 'cond-chip sure' }, rule.continues ? 'always adds this look' : 'always catches it')] : []),
        ...rule.conditions.map((c) => h('span', { class: 'cond-chip' }, c)),
        ...(rule.continues && rule.match !== 'always' ? [h('span', { class: 'cond-chip keeps', title: 'Adds its look, then the game keeps looking for a rule' }, 'adds look, keeps going')] : []),
        ...(rule.named && !rule.specific ? [h('span', { class: 'cond-chip named', title: 'Named among many bases' }, 'in its base list')] : []),
      ),
    ),
    h(
      'div',
      { class: 'item-rule-actions' },
      h('span', { class: `vis vis-${vis.toLowerCase()}` }, vis),
      h('button', {
        class: 'btn ghost small',
        title: 'Open this rule in its tier list',
        onclick: (e: Event) => {
          e.stopPropagation();
          state.blockId = b.id;
          state.categoryKey = categoryKey(b);
          const p = parentTierOf(b);
          if (p && !state.showLists) {
            state.view = 'parent';
            state.parentTier = p;
          } else {
            state.view = 'tiers';
          }
          renderAll();
          document.querySelector(`.tier[data-block="${b.id}"]`)?.scrollIntoView({ block: 'nearest' });
        },
      }, 'Go to'),
      h('button', {
        class: 'btn ghost small',
        title: `New rule for ${name}, just above this one`,
        onclick: (e: Event) => {
          e.stopPropagation();
          openRuleBuilder({
            listKey: b.type,
            items: [name],
            classes: state.itemView.itemClass ? [state.itemView.itemClass] : [],
            aboveId: b.id,
            lookId: b.id,
          });
        },
      }, '+ Rule above'),
    ),
  );
  return row;
}

const TTS_GROUPS: { status: TtsStatus | 'unknown'; title: string; hint: string }[] = [
  { status: 'spoken', title: 'Saying their name', hint: 'The clip plays instead of the tier\'s alert sound. Switch one off to keep its tier sound.' },
  { status: 'muted', title: 'Switched off', hint: 'These keep their tier\'s alert sound.' },
  { status: 'ownSound', title: 'Own sound', hint: 'You picked a sound for these, which plays instead of their name.' },
  { status: 'tierOff', title: 'Tier switched off', hint: 'Spoken names are off for their tier (S, A…), so they keep its alert sound. Switch the tier back on in its tier view.' },
  { status: 'quiet', title: 'On a silent tier', hint: 'Their tier plays no alert sound, so they stay quiet. Move one to a louder tier to hear its name.' },
  { status: 'hidden', title: 'Hidden by the filter', hint: 'Hidden items make no sound.' },
  { status: 'unlisted', title: 'Not named by any rule', hint: 'A general rule (by class) shows these, so they keep its sound. Move one into a tier to give it its name.' },
  { status: 'unknown', title: 'No item by this name', hint: 'No item in this filter or on the trade site has this name (an item from an older league, or a typo in the file name).' },
];

/** Every clip in the filter folder, the item it names and whether it plays. */
function renderTtsView(main: HTMLElement): void {
  const { plan } = ttsPlan();
  const on = ttsOn();
  const known = new Map(state.tts.clips.map((c) => [c.item, c.known]));
  const counts = ttsCounts();
  main.append(
    h(
      'div',
      { class: 'tiers-head' },
      h('span', { class: 'head-icon' }, uiIcon('sound', 22)),
      h('h1', {}, 'Spoken names'),
      h(
        'span',
        { class: 'muted' },
        currentVoice() === ORIGINAL_VOICE
          ? `${state.tts.clips.length} item clips in ${state.tts.folder} · ${counts.spoken} say their name`
          : `${voiceName(currentVoice())} voice: ${state.tts.clips.length} item clips · ${counts.spoken} say their name`,
      ),
    ),
  );
  if (on) {
    main.append(
      h(
        'div',
        { class: 'tts-volume-row' },
        preview.voiceVolumeControl('tts-voice-volume', voiceVolume() ?? MAX_ALERT_VOLUME, (v, done) => done && void setVoiceVolume(v), voiceVolumeHint()),
      ),
    );
  }
  if (!on) {
    main.append(
      h(
        'div',
        { class: 'tts-banner' },
        `Spoken names are off for ${state.file?.name ?? 'this filter'}, so every item keeps its tier sound. Switch on "Speak item names" at the top to use the clips.`,
      ),
    );
  }
  for (const group of TTS_GROUPS) {
    // "No item by this name" only holds clips no rule picks up; a clip a rule does match is listed by status.
    const unknown = (e: TtsPlanEntry) => e.status === 'unlisted' && !known.get(e.item);
    const entries = plan.filter((e) => (group.status === 'unknown' ? unknown(e) : e.status === group.status && !unknown(e)));
    if (!entries.length) continue;
    main.append(
      h(
        'section',
        { class: 'tts-group', 'data-status': group.status },
        h('h2', {}, `${group.title} (${entries.length})`),
        h('div', { class: 'hint' }, group.hint),
        ...entries.map(ttsRow),
      ),
    );
  }
  if (state.tts.reactions.length) {
    main.append(
      h(
        'section',
        { class: 'tts-group', 'data-status': 'reactions' },
        h('h2', {}, `Reaction clips (${state.tts.reactions.length})`),
        h('div', { class: 'hint' }, 'Clips whose name starts with "_" name no item, so they are left for you to use on a tier.'),
        ...state.tts.reactions.map((file) =>
          h('div', { class: 'tts-row' }, playButton(file), h('span', { class: 'item-icon placeholder' }, '♪'), h('span', { class: 'tts-item' }, clipFileName(file).replace(/^_|\.[^.]+$/g, '')), h('span', { class: 'tts-file' }, file)),
        ),
      ),
    );
  }
}

function ttsRow(entry: TtsPlanEntry): HTMLElement {
  const rule = entry.rules[0] ?? entry.decidedBy;
  const more = entry.rules.length > 1 ? ` +${entry.rules.length - 1} more` : '';
  const switchable = entry.status === 'spoken' || entry.status === 'muted';
  return h(
    'div',
    { class: `tts-row${state.item === entry.item ? ' active' : ''}`, 'data-item': entry.item },
    playButton(entry.file, clipVolume(entry)),
    icon(entry.item),
    h('button', { class: 'tts-item', title: 'Show this item', onclick: () => selectItem(entry.item) }, entry.item),
    h('span', { class: 'tts-file', title: entry.file }, entry.file),
    h('span', { class: 'tts-tier', title: rule ? tierShort(rule) + more : '' }, rule ? tierShort(rule) + more : '—'),
    switchable
      ? h('span', { title: entry.status === 'muted' ? 'Say its name' : 'Keep the tier sound instead' }, toggle(entry.status === 'spoken', (say) => void setMuted(entry.item, !say)))
      : h('span'),
  );
}

function tierCard(block: FilterBlock): HTMLElement {
  const style = readStyle(block);
  const names = listedItems(block);
  // A rule by a one-item class (logbooks) takes its own item back; moveItem refuses the rest.
  const receives = canReceive(block) || !!classItem(block);
  const vis = effectiveVisibility(block);
  const card = h('section', {
    class: `tier${block.id === state.blockId ? ' selected' : ''}${block.enabled ? '' : ' off'}${receives ? ' receives' : ''}`,
    'data-block': block.id,
    onclick: (e) => {
      if ((e.target as HTMLElement).closest('.chip, .more, .unique-names')) return;
      state.blockId = block.id;
      state.categoryKey = categoryKey(block);
      state.item = undefined;
      renderAll();
    },
  });

  const sample = names[0] ?? classSample(block);
  card.append(
    h(
      'div',
      { class: 'tier-head' },
      h('span', { class: 'tier-name', title: tierTag(block) || undefined }, tierLabel(block)),
      ruleLabel(block, sample, vis, 0.42),
      styleBadges(style),
      h('span', { class: `vis vis-${vis.toLowerCase()}` }, vis === 'Off' ? 'Off' : vis),
    ),
  );
  const conditions = otherConditions(block);
  if (conditions.length) card.append(h('div', { class: 'conditions' }, conditions.join(' · ')));

  if (names.length) {
    const chips = h('div', { class: 'chips' });
    const expanded = state.expanded.has(block.id);
    const shown = expanded ? names : names.slice(0, CHIP_LIMIT);
    for (const name of shown) chips.append(chip(name, block));
    if (names.length > shown.length || expanded) {
      chips.append(
        h(
          'button',
          {
            class: 'more',
            onclick: () => {
              if (expanded) state.expanded.delete(block.id);
              else state.expanded.add(block.id);
              renderTiers();
            },
          },
          expanded ? 'Show less' : `+${names.length - shown.length} more`,
        ),
      );
    }
    card.append(chips);
  } else if (!receives) {
    card.append(h('div', { class: 'conditions', title: 'This rule matches by class or other conditions, not by item name, so items cannot be dragged onto it.' }, 'Matches by class'));
  } else {
    card.append(h('div', { class: 'conditions' }, 'Empty tier. Drop an item here to use it.'));
  }
  // Placing every unique takes tens of ms: only for unique rules, or when it is already done.
  const uniques = block.type === 'uniques' ? uniqueGroupsNow() : uniqueGroupsCache?.doc === state.doc ? uniqueGroupsCache : undefined;
  const caught = uniques?.byBlock.get(block);
  if (caught?.uniques.length) card.append(uniqueNames(block, caught));

  if (receives) {
    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      card.classList.add('drop');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drop'));
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('drop');
      const name = e.dataTransfer?.getData('text/plain');
      if (name) move(name, block);
    });
  }
  return card;
}

/**
 * The uniques a rule decides, by name: a filter tiers uniques by base, so
 * the chips above name bases. Folded until asked for; a name opens that
 * unique's item view.
 */
function uniqueNames(block: FilterBlock, group: UniqueRuleGroup): HTMLElement {
  const exPerDiv = exaltedPerDivine(currencyHost);
  const list = h('div', { class: 'chips unique-chips' });
  const fill = () =>
    list.replaceChildren(
      ...group.uniques.map((u) => {
        const p = uniquePrice(state.uniques.prices, u);
        const ex = p && exPerDiv ? p.value * exPerDiv : undefined;
        const price = p ? (ex !== undefined ? (divinesText(ex, exPerDiv) ?? `${formatExalted(ex)} ex`) : `${Number(p.value.toPrecision(2))} div`) : '';
        return h(
          'button',
          { class: 'chip unique-chip', 'data-unique': `${u.name}|${u.base}`, title: `${u.name}, unique ${u.base}${price ? `, ${price}` : ''}`, onclick: () => openUnique(u) },
          p?.icon ? h('img', { class: 'item-icon', src: p.icon, alt: '', loading: 'lazy' }) : icon(u.name),
          h('span', { class: 'chip-name unique-name' }, u.name),
          price ? h('span', { class: 'chip-price' }, price) : null,
        );
      }),
    );
  const open = state.uniquesOpen.has(block.id);
  if (open) fill();
  const bases = group.bases.length;
  const details = h(
    'details',
    { class: 'unique-names', open },
    h('summary', {}, `${group.uniques.length} unique${group.uniques.length === 1 ? '' : 's'} drop here${bases > 1 ? ` (${bases} bases)` : ''}`),
    list,
  );
  details.addEventListener('toggle', () => {
    if (details.open) {
      state.uniquesOpen.add(block.id);
      if (!list.childElementCount) fill();
    } else state.uniquesOpen.delete(block.id);
  });
  return details;
}

function chip(name: string, block: FilterBlock): HTMLElement {
  const placed = state.doc ? itemShownBy(state.doc, name) : undefined;
  const shadowed = !!placed && shadows(placed, block);
  const tts = ttsOn() ? ttsPlan().byItem.get(name) : undefined;
  const speaks = tts?.status === 'spoken' && tts.rules.includes(block);
  const el = h(
    'button',
    {
      class: `chip${state.item === name ? ' active' : ''}${shadowed ? ' shadowed' : ''}${speaks ? ' spoken' : ''}`,
      draggable: 'true',
      title: shadowed
        ? `${name}: an earlier rule (${tierLabel(placed)}) decides this item`
        : speaks
          ? `${name}: says its name (${tts!.file})`
          : name,
      onclick: () => selectItem(name),
    },
    icon(name),
    h('span', { class: 'chip-name' }, name),
    speaks ? h('span', { class: 'chip-tts', 'aria-label': 'says its name' }, '🔊') : null,
  );
  el.addEventListener('dragstart', (e) => e.dataTransfer?.setData('text/plain', name));
  return el;
}

function icon(name: string): HTMLElement {
  const src = state.icons.get(name);
  return src ? h('img', { class: 'item-icon', src, alt: '', loading: 'lazy' }) : h('span', { class: 'item-icon placeholder' }, name[0] ?? '?');
}

function classSample(block: FilterBlock): string {
  const cls = block.lines.find((l) => l.keyword === 'Class')?.values[0];
  return cls ?? 'Item';
}

function tierShort(block: FilterBlock): string {
  return `${categoryLabel(categoryKey(block))} · ${tierLabel(block)}`;
}

function effectiveVisibility(block: FilterBlock): Visibility | 'Off' {
  return block.enabled ? block.visibility : 'Off';
}

// ---------------------------------------------------------------------------
// Currency tab (currency-view.ts): what it needs from the designer

const currencyHost: CurrencyHost = {
  doc: () => state.doc,
  version: () => state.version,
  edit: (change) => edit(change),
  status,
  icon: (name) => {
    const src = state.icons.get(name);
    return src ? (h('img', { class: 'item-icon', src, alt: '', loading: 'lazy' }) as HTMLImageElement) : null;
  },
  select: (name) => selectItem(name),
  selected: () => state.item,
  rerender: () => {
    if (state.view !== 'currency') return;
    const main = $('tiers');
    const scroll = main.scrollTop;
    main.replaceChildren();
    renderCurrencyView(main, currencyHost);
    main.scrollTop = scroll;
    renderCategories();
  },
  autoUpdate,
};

// ---------------------------------------------------------------------------
// Simple mode (simple-view.ts): what it needs from the designer

/** Copies one of the player's sounds into the game's sounds folder; throws when it wouldn't play. */
async function addSound(name: string, bytes: Uint8Array): Promise<string> {
  if (!(await preview.isPlayable(bytes))) throw new Error('that isn\'t a sound this app can play.');
  const path = await api.addSound(name, bytes).catch((err: Error) => {
    // Electron puts "Error invoking remote method '…': Error: " in front.
    throw new Error(err.message.replace(/^.*Error: /, ''));
  });
  await refreshSoundFiles();
  return path;
}

/** Reads a sound a rule names: from the filter folder, or a voice pack the next save copies there. */
const loadSound = (path: string): Promise<Uint8Array> => api.soundFile(path).catch(() => loadClip(path));

const soundHost: SoundHost = {
  doc: () => state.doc,
  edit: (change) => edit(change),
  status,
  groups: soundGroups,
  has: (file) => !state.sounds || state.sounds.known.has(file.toLowerCase()),
  play: (sound) => {
    if (sound.file) void playClip(sound.file, () => loadSound(sound.file!), sound.volume).then((ok) => ok || status(`Could not play ${sound.file}.`, true));
    else if (sound.alert) playAlert(sound.alert, sound.volume);
  },
  add: async (file) => {
    if (file.size > MAX_SOUND_BYTES) throw new Error('that file is over 20 MB.');
    return addSound(file.name, new Uint8Array(await file.arrayBuffer()));
  },
  forRules: async (file) => (isReactionClip(clipFileName(file)) ? addSound(clipFileName(file), await loadSound(file)) : file),
  speaks: (item) => ttsOn() && ttsPlan().byItem.get(item)?.status === 'spoken',
  speaking: (rules) => {
    if (!ttsOn()) return [];
    const ids = new Set(rules.map((b) => b.id));
    return ttsPlan().plan.flatMap((e) => (e.status === 'spoken' && e.rules.some((r) => ids.has(r.id)) ? [e.item] : []));
  },
  namesReplaced: (tier) => !!state.file && !!state.tts.settings.namesReplaced?.[state.file.name]?.includes(tier),
  replaceNames: (tier, replace) => setTierTts(tier, !replace, true),
  itemIcon: icon,
};

let simpleRenderQueued = false;
/** Redraws simple mode once the current call is done (prices start loading while a page draws). */
function queueSimpleRender(): void {
  if (simpleRenderQueued) return;
  simpleRenderQueued = true;
  queueMicrotask(() => {
    simpleRenderQueued = false;
    if (state.mode === 'simple') renderAll();
  });
}

async function openFromDialog(): Promise<void> {
  if (isDirty() && !confirm('Discard your unsaved changes to this filter?')) return;
  const file = await api.openDialog();
  if (file) loadDocument(file);
}

const simpleHost: SimpleHost = {
  doc: () => state.doc,
  file: () => state.file,
  listing: () => state.listing,
  dirty: fileDirty,
  edit: (change, key) => edit(change, key),
  save,
  reloadInGame,
  status,
  openPath,
  openDialog: openFromDialog,
  rename: renameFile,
  starter: async () => {
    if (isDirty() && !confirm('Discard your unsaved changes to this filter?')) return;
    try {
      const file = await api.starterFilter();
      await refreshListing();
      loadDocument(file);
      status(`Downloaded NeverSink's filter as ${file.name}.`);
    } catch (err) {
      status(`Could not download NeverSink's filter: ${(err as Error).message}`, true);
    }
  },
  share: () => void openShare(shareHost),
  paste: (added) => openPaste(shareHost, added),
  catalog: () => state.catalog,
  itemIcon: icon,
  guessList: (name) => (state.doc ? guessCategory(state.catalog.find((i) => i.name === name)?.category, categories(state.doc)) : undefined),
  groups: parentGroups,
  tts: {
    available: ttsAvailable,
    on: ttsOn,
    setOn: toggleTts,
    tierOn: (tier) => !offTiers().has(tier),
    setTierOn: setTierTts,
    speaking: () => ttsCounts().spoken,
    item: (name) => {
      const entry = ttsPlan().byItem.get(name);
      return entry ? { file: entry.file, status: entry.status } : undefined;
    },
    setMuted,
    play: (file) => playVoiceClip(file),
    voices: () => voiceChoices().map((v) => ({ ...v, items: voiceItems(v.id) })),
    voice: currentVoice,
    setVoice,
    scale: currentScale,
    scaleCounts,
    setScale,
    voiceVolume: () => voiceVolume() ?? MAX_ALERT_VOLUME,
    voiceVolumeHint,
    setVoiceVolume,
  },
  sounds: soundHost,
  styles: styleFiles,
  currency: { ...currencyHost, rerender: queueSimpleRender },
  uniques: uniqueData,
  uniqueGroups,
  advanced: (view) => setMode('advanced', view),
  rerender: () => renderAll(),
};

// ---------------------------------------------------------------------------
// Inspector: item placement and tier style

function selectItem(name: string): void {
  state.item = name;
  const shownBy = state.doc ? itemShownBy(state.doc, name) : undefined;
  if (shownBy) {
    state.blockId = shownBy.id;
    state.categoryKey = categoryKey(shownBy);
    // The spoken-names list stays put; otherwise show the item in the simple tier view when it has a parent tier.
    const tier = parentTierOf(shownBy);
    if (state.view !== 'tts' && state.view !== 'item' && state.view !== 'currency') {
      if (tier && (state.view === 'parent' || !state.showLists)) {
        state.view = 'parent';
        state.parentTier = tier;
      } else {
        state.view = 'tiers';
      }
    }
  }
  renderAll();
  document.querySelector(`[data-block="${state.blockId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function selectedBlock(): FilterBlock | undefined {
  return state.doc ? blocks(state.doc).find((b) => b.id === state.blockId) : undefined;
}

function move(name: string, target: FilterBlock): void {
  const gem = levelledGem(name);
  if (gem) {
    // A gem level isn't tiered by name: it gets an override with the tier's look.
    edit((doc) => {
      const live = blocks(doc).find((b) => b.id === target.id)!;
      setGemLook(doc, gem, { block: live, hide: live.visibility === 'Hide' });
    });
    state.item = name;
    state.blockId = itemShownBy(state.doc!, name)?.id;
    renderAll();
    status(target.visibility === 'Hide' ? `${name} is hidden.` : `${name} now looks like ${tierShort(target)}.`);
    return;
  }
  try {
    let result: ReturnType<typeof moveItem> | undefined;
    edit((doc) => {
      const live = blocks(doc).find((b) => b.id === target.id)!;
      result = moveItem(doc, name, live);
    });
    state.item = name;
    state.blockId = target.id;
    renderAll();
    const r = result!;
    let msg = `Moved ${name} to ${tierShort(target)}.`;
    if (lockPick(name, target)) msg += ' Locked, so price updates leave it there.';
    if (r.disabled.length) msg += ` ${r.disabled.map(tierLabel).join(', ')} is now empty and switched off.`;
    if (r.shadowedBy) msg += ` Note: ${tierShort(r.shadowedBy)} comes earlier in the filter and still decides it.`;
    status(msg, !!r.shadowedBy);
  } catch (err) {
    status((err as Error).message, true);
  }
}

function renderInspector(): void {
  const panel = $('inspector');
  panel.replaceChildren();
  if (!state.doc) return;
  if (state.item) {
    const unique = state.view === 'item' ? state.itemView.unique : undefined;
    panel.append(unique ? uniqueSection(state.item, unique) : itemSection(state.item));
  }
  const block = selectedBlock();
  if (block) panel.append(styleSection(block));
  else if (!state.item) {
    panel.append(h('div', { class: 'empty' }, state.view === 'build' || state.view === 'chase' || state.view === 'gamble' ? 'Every change here is one undo step (Ctrl+Z). Save writes the filter; Reload in game loads it there.' : state.view === 'parent' ? 'The Whole tier panel changes every rule at once. Pick one rule to fine-tune just that one.' : 'Select a tier to edit its style, or search for an item to see where it lands.'));
  }
}

function itemSection(name: string): HTMLElement {
  const doc = state.doc!;
  const placement = placeItem(doc, name);
  // An uncut gem level: no rule names it, the rule for its level (or the filter's, in maps) decides.
  if (levelledGem(name)) placement.block = itemShownBy(doc, name);
  const catalogItem = state.catalog.find((i) => i.name === name);
  const section = h(
    'section',
    { class: 'panel-section item-section' },
    h('div', { class: 'item-head' }, icon(name), h('div', {}, h('h2', {}, name), h('div', { class: 'muted' }, catalogItem?.category ?? ''))),
  );

  // The item view already lists every rule in the middle, so the panel keeps only the essentials.
  if (placement.block && state.view === 'item') {
    // nothing: the list in the middle says it all
  } else if (placement.block) {
    section.append(
      h('div', { class: 'field-label' }, 'Shown by'),
      h('div', { class: 'placement' }, ruleLabel(placement.block, name, effectiveVisibility(placement.block), 0.5), h('span', { title: tierShort(placement.block) }, tierLabel(placement.block))),
    );
    if (placement.conditions.length) {
      section.append(h('div', { class: 'cond-chips', title: 'This rule only catches the item when all of these hold' }, ...placement.conditions.map((c) => h('span', { class: 'cond-chip' }, c))));
    }
    const others = placement.listedIn.filter((b) => b !== placement.block);
    if (others.length) {
      section.append(
        h(
          'details',
          { class: 'more-info', id: 'also-named' },
          h('summary', {}, `Also in ${others.length} other rule${others.length === 1 ? '' : 's'}`),
          h('ul', {}, ...others.map((b) => h('li', {}, `${tierShort(b)}${b.enabled ? ' ' : ' (off)'}`))),
        ),
      );
    }
  } else {
    section.append(h('div', { class: 'conditions', title: 'A general rule (by class) decides how it shows. Move it into a tier to style it.' }, 'Not named by any rule'));
  }

  const spoken = ttsField(name);
  if (spoken) section.append(spoken);
  section.append(h('div', { class: 'field-label' }, 'Sound'), itemSoundField(soundHost, { item: name }));

  // Move-to picker: tiers that list items by name, current tier list first.
  const select = h('select', { id: 'move-target' });
  const cats = categories(doc);
  const preferred = placement.block ? categoryKey(placement.block) : guessCategory(catalogItem?.category, cats);
  const ordered = [...cats.filter((c) => c.key === preferred), ...cats.filter((c) => c.key !== preferred)];
  for (const cat of ordered) {
    const group = h('optgroup', { label: cat.label });
    for (const b of cat.tiers) {
      if (!canReceive(b, name)) continue;
      group.append(h('option', { value: b.id, selected: b === placement.block, title: tierTag(b) }, `${tierLabel(b)}${b.enabled ? '' : ' (off)'}${b.visibility === 'Hide' ? ' · hidden' : ''}`));
    }
    if (group.children.length) select.append(group);
  }
  section.append(
    h('div', { class: 'field-label' }, 'Move to tier'),
    h(
      'div',
      { class: 'row' },
      select,
      h(
        'button',
        {
          class: 'btn primary',
          id: 'move-button',
          onclick: () => {
            const target = blocks(doc).find((b) => b.id === Number(select.value));
            if (target) move(name, target);
          },
        },
        'Move',
      ),
    ),
  );
  return section;
}

/**
 * The panel for a unique opened from the search: its base's unique tier to
 * pick (a filter tiers uniques by base, so the move takes every unique on it).
 */
function uniqueSection(base: string, unique: string): HTMLElement {
  const doc = state.doc!;
  const art = uniquePrice(state.uniques.prices, { name: unique, base })?.icon;
  const section = h(
    'section',
    { class: 'panel-section item-section' },
    h(
      'div',
      { class: 'item-head' },
      art ? h('img', { class: 'item-icon', src: art, alt: '', loading: 'lazy' }) : icon(unique),
      h('div', {}, h('h2', { class: 'unique-name' }, unique), h('div', { class: 'muted' }, `Unique ${base}`)),
    ),
  );
  section.append(h('div', { class: 'field-label' }, `Sound of every unique ${base}`), itemSoundField(soundHost, { item: base, unique: true }));
  const tiers = uniqueTierRules(doc);
  if (!tiers.length) return section;
  const rule = placeUnique(doc, base).block;
  const current = tiers.find((b) => b === rule) ?? tiers.find((b) => b.enabled && baseTypes(b).includes(base));
  const select = h('select', { id: 'unique-move-target' });
  if (!current) select.append(h('option', { value: '', selected: true }, 'Not in a unique tier'));
  for (const b of tiers) {
    select.append(h('option', { value: b.id, selected: b === current, title: tierTag(b) }, `${tierLabel(b)}${b.enabled ? '' : ' (off)'}${b.visibility === 'Hide' ? ' · hidden' : ''}`));
  }
  section.append(
    h('div', { class: 'field-label', title: `A filter tiers uniques by base: this moves every unique ${base}` }, `Unique tier of every ${base}`),
    h(
      'div',
      { class: 'row' },
      select,
      h(
        'button',
        {
          class: 'btn primary',
          id: 'unique-move-button',
          onclick: () => {
            const target = tiers.find((b) => b.id === Number(select.value));
            if (!target || target === current) return;
            state.blockId = target.id;
            state.categoryKey = categoryKey(target);
            edit((d) => moveUniqueBase(d, base, blocks(d).find((b) => b.id === target.id)!));
            status(`Moved every unique ${base} to ${tierShort(target)}.`);
          },
        },
        'Move',
      ),
    ),
  );
  return section;
}

/** The item's spoken name: its clip, whether it plays, and a switch. */
function ttsField(name: string): HTMLElement | null {
  if (!ttsAvailable()) return null;
  const entry = ttsPlan().byItem.get(name);
  const field = h('div', { class: 'tts-field', id: 'item-tts' }, h('div', { class: 'field-label' }, 'Spoken name'));
  if (!entry) {
    field.append(h('div', { class: 'conditions', title: `Put "${suggestedClipName(name)}" in the filter folder to give it one.` }, 'No clip'));
    return field;
  }
  const on = ttsOn();
  const notes: Record<TtsStatus, string> = {
    spoken: on
      ? `Says its name instead of the tier's alert sound${entry.rules.length > 1 ? ` (in ${entry.rules.length} rules)` : ''}.`
      : 'Spoken names are off for this filter.',
    muted: 'Switched off: it keeps the tier\'s alert sound.',
    ownSound: 'It has a sound of its own, which plays instead.',
    tierOff: `Spoken names are off for ${entry.rules[0] ? (PARENT_TIER_NAMES[parentTierOf(entry.rules[0])!] ?? 'its tier') : 'its tier'}, so it keeps the tier's alert sound.`,
    quiet: 'Its tier plays no alert sound, so it stays quiet.',
    hidden: 'The filter hides it, so it makes no sound.',
    unlisted: 'No rule names it, so it keeps the sound of the general rule that shows it. Move it into a tier to give it its name.',
  };
  const check = h('input', { type: 'checkbox', id: 'item-tts-toggle', checked: entry.status !== 'muted' });
  check.addEventListener('change', () => void setMuted(name, !check.checked));
  field.append(
    h(
      'div',
      { class: 'row' },
      playButton(entry.file, clipVolume(entry)),
      h('span', { class: 'tts-file' }, entry.file),
      entry.status === 'spoken' || entry.status === 'muted' ? h('label', { class: 'check' }, check, 'Say its name') : null,
    ),
    h('div', { class: 'conditions', id: 'item-tts-note' }, notes[entry.status]),
  );
  return field;
}

/** Best tier list for an item no rule names yet, from its trade category. */
function guessCategory(category: string | undefined, cats: TierCategory[]): string | undefined {
  const c = (category ?? '').toLowerCase();
  const hints: [RegExp, string][] = [
    [/omen/, 'omen'],
    [/essence/, 'essence'],
    [/catalyst|breach/, 'catalyst'],
    [/emotion|delirium/, 'emotion'],
    [/rune|socket|soul core|talisman/, 'socket'],
    [/fragment|splinter|tablet/, 'fragment'],
    [/currency/, 'currency'],
  ];
  for (const [re, word] of hints) {
    if (!re.test(c)) continue;
    const hit = cats.find((k) => k.key === word || k.key.endsWith(`->${word}`) || k.key.includes(word));
    if (hit) return hit.key;
  }
  return cats.find((k) => k.key === 'currency')?.key;
}

function styleSection(block: FilterBlock): HTMLElement {
  const style = readStyle(block);
  const id = block.id;
  const names = listedItems(block);
  const section = h('section', { class: 'panel-section style-section' });
  section.append(
    h('h2', {}, tierLabel(block)),
    h('div', { class: 'muted' }, `${categoryLabel(categoryKey(block))} · ${names.length ? `${names.length} item${names.length === 1 ? '' : 's'}` : 'matches by class'}`),
    h(
      'details',
      { class: 'more-info' },
      h('summary', {}, 'In the file'),
      h('div', { class: 'raw-tag', id: 'raw-tag' }, `Line ${block.line}${tierTag(block) ? ` · ${tierTag(block)}` : ''}`),
    ),
    ...(isCustomRule(block)
      ? [h(
          'div',
          { class: 'row rb-actions' },
          h('button', { class: 'btn small', id: 'edit-rule', onclick: () => openRuleBuilder({ editing: block }) }, 'Edit conditions'),
          h('button', { class: 'btn small ghost danger', id: 'delete-rule', onclick: () => deleteRule(block) }, 'Delete rule'),
        )]
      : []),
    h('div', { id: 'style-preview', class: 'big-preview' }),
  );

  /** Applies a style patch to the live block; sliders pass a key so a drag is one undo step. */
  const apply = (patch: Partial<Record<keyof FilterStyle, unknown>>, key?: string) =>
    edit(
      (doc) => {
        const rule = blocks(doc).find((b) => b.id === id)!;
        if ('alertSound' in patch || 'customSound' in patch) rememberSound(rule);
        applyStyle(rule, patch);
      },
      key ? `${id}:${key}` : undefined,
      { inspector: !key },
    );

  // Visibility
  const vis = effectiveVisibility(block);
  section.append(
    h('div', { class: 'field-label' }, 'Visibility'),
    h(
      'div',
      { class: 'segmented', id: 'visibility' },
      ...(['Show', 'Minimal', 'Hide', 'Off'] as const).map((v) =>
        h(
          'button',
          {
            class: v === vis ? 'active' : '',
            title: v === 'Off' ? 'Comment the rule out so it does nothing' : v === 'Minimal' ? 'Show a compact label (PoE2)' : undefined,
            onclick: () =>
              edit((doc) => {
                const b = blocks(doc).find((x) => x.id === id)!;
                if (v === 'Off') b.enabled = false;
                else {
                  b.enabled = true;
                  setVisibility(b, v);
                }
              }),
          },
          v,
        ),
      ),
    ),
  );

  // Font size
  const size = style.fontSize;
  const sizeValue = h('span', { class: 'value' }, size === undefined ? 'default' : String(size));
  const sizeRange = h('input', {
    type: 'range',
    id: 'font-size',
    min: FONT_SIZE_MIN,
    max: FONT_SIZE_MAX,
    value: size ?? 32,
    disabled: size === undefined,
  });
  sizeRange.addEventListener('input', () => {
    sizeValue.textContent = sizeRange.value;
    apply({ fontSize: Number(sizeRange.value) }, 'fontSize');
  });
  section.append(
    h('div', { class: 'field-label' }, 'Font size'),
    h('div', { class: 'row' }, toggle(size !== undefined, (on) => apply({ fontSize: on ? 32 : undefined })), sizeRange, sizeValue),
  );

  // Colours
  section.append(colorField('Text', 'textColor', style.textColor, apply));
  section.append(colorField('Border', 'borderColor', style.borderColor, apply));
  if (takesRarityBorder(block)) {
    section.append(rarityCheck(hasRarityBorder(block), (on) => edit((doc) => setRarityBorder(blocks(doc).find((b) => b.id === id)!, on))));
  }
  section.append(colorField('Background', 'backgroundColor', style.backgroundColor, apply));

  // Beam
  const effect = style.effect;
  const beamSelect = optionSelect('beam-color', ['', 'None', ...EFFECT_COLORS], effect === undefined ? '' : effect === 'none' ? 'None' : effect.color, {
    '': 'Not set',
    None: 'No beam',
  });
  const temp = h('input', { type: 'checkbox', id: 'beam-temp', checked: !!effect && effect !== 'none' && effect.temp });
  const applyBeam = () => {
    const v = beamSelect.value;
    apply({ effect: v === '' ? undefined : v === 'None' ? 'none' : { color: v, temp: temp.checked } });
  };
  beamSelect.addEventListener('change', applyBeam);
  temp.addEventListener('change', applyBeam);
  section.append(
    h('div', { class: 'field-label' }, 'Light beam'),
    h('div', { class: 'row' }, beamSelect, h('label', { class: 'check' }, temp, 'Only while dropping')),
  );

  // Minimap icon
  const mm = style.minimapIcon;
  const mmColor = optionSelect('minimap-color', ['', 'None', ...EFFECT_COLORS], mm === undefined ? '' : mm === 'none' ? 'None' : mm.color, {
    '': 'Not set',
    None: 'No icon',
  });
  const mmShape = optionSelect('minimap-shape', [...MINIMAP_SHAPES], mm && mm !== 'none' ? mm.shape : 'Circle', {
    UpsideDownHouse: 'House',
  });
  const mmSize = optionSelect('minimap-size', MINIMAP_SIZES.map(String), mm && mm !== 'none' ? String(mm.size) : '1', {
    '0': 'Large',
    '1': 'Medium',
    '2': 'Small',
  });
  const applyMinimap = () => {
    const c = mmColor.value;
    apply({ minimapIcon: c === '' ? undefined : c === 'None' ? 'none' : { color: c, shape: mmShape.value, size: Number(mmSize.value) } });
  };
  [mmColor, mmShape, mmSize].forEach((s) => s.addEventListener('change', applyMinimap));
  const iconOn = !!mm && mm !== 'none';
  mmShape.disabled = !iconOn;
  mmSize.disabled = !iconOn;
  section.append(h('div', { class: 'field-label' }, 'Minimap icon'), h('div', { class: 'row' }, mmColor, mmShape, mmSize));

  // Alert sound
  const snd = style.alertSound;
  const sndSelect = optionSelect('sound-id', [...(isSoundChanged(block) ? ['default'] : []), '', 'None', ...ALERT_SOUND_IDS.map(String)], snd === undefined ? '' : snd === 'none' ? 'None' : snd.id, {
    default: defaultLabel([block]),
    '': 'Not set',
    None: 'Silent',
  });
  const volume = h('input', { type: 'range', id: 'sound-volume', min: 0, max: 300, value: snd && snd !== 'none' ? (snd.volume ?? 100) : 100, disabled: !snd || snd === 'none' });
  const volumeValue = h('span', { class: 'value' }, volume.value);
  const positional = h('input', { type: 'checkbox', id: 'sound-positional', checked: !!snd && snd !== 'none' && !!snd.positional });
  const soundPatch = () => {
    const v = sndSelect.value;
    return { alertSound: v === '' ? undefined : v === 'None' ? 'none' : { id: v, volume: Number(volume.value), positional: positional.checked } };
  };
  sndSelect.addEventListener('change', () => {
    if (sndSelect.value === 'default') return void useDefaultSounds(soundHost, tierLabel(block), new Set([id]));
    // A sound file on the rule would play over the alert picked here.
    apply({ ...soundPatch(), customSound: undefined });
    if (/^\d+$/.test(sndSelect.value)) playAlert(sndSelect.value, Number(volume.value));
  });
  positional.addEventListener('change', () => apply(soundPatch()));
  volume.addEventListener('input', () => {
    volumeValue.textContent = volume.value;
    apply(soundPatch(), 'volume');
  });
  const play = h('button', {
    class: 'btn ghost icon',
    id: 'sound-play',
    title: hasGameSounds() ? 'Preview the game sound' : 'Preview (a stand-in chime: the game sounds are not loaded)',
    disabled: !snd || snd === 'none',
    onclick: () => snd && snd !== 'none' && playAlert(sndSelect.value, Number(volume.value)),
  }, '▶');
  section.append(
    h('div', { class: 'field-label' }, 'Alert sound'),
    h('div', { class: 'row' }, sndSelect, play, h('label', { class: 'check' }, positional, 'Positional')),
    h('div', { class: 'row' }, h('span', { class: 'sub-label' }, 'Volume'), volume, volumeValue),
    h(
      'div',
      { class: 'sound-source', id: 'sound-source' },
      h('span', {}, state.soundNote),
      hasGameSounds() ? null : h('button', { class: 'btn ghost small', onclick: () => void findGame() }, 'Find PoE2…'),
    ),
  );
  section.append(h('div', { class: 'field-label' }, 'Your own sound'), h('div', { class: 'row', id: 'rule-sound-file' }, ...ruleSoundRow(soundHost, tierLabel(block), [block])));
  if (ttsOn()) {
    const speaking = ttsPlan().plan.filter((e) => e.status === 'spoken' && e.rules.includes(block)).map((e) => e.item);
    if (speaking.length) {
      const list = speaking.length > 4 ? `${speaking.slice(0, 4).join(', ')} and ${speaking.length - 4} more` : speaking.join(', ');
      section.append(h('div', { class: 'conditions', id: 'tier-tts' }, `🔊 ${list} ${speaking.length === 1 ? 'says its' : 'say their'} name instead.`));
    }
  }

  // Drop sound
  const drop = optionSelect('drop-sound', ['', 'enabled', 'disabled'], style.dropSound ?? '', {
    '': 'Not set',
    enabled: 'Play the normal drop sound',
    disabled: 'Mute the normal drop sound',
  });
  drop.addEventListener('change', () => apply({ dropSound: drop.value || undefined }));
  section.append(h('div', { class: 'field-label' }, 'Drop sound'), drop);

  // Copy style from another tier
  const cat = currentCategory();
  if (cat && cat.tiers.length > 1) {
    const from = h('select', { id: 'copy-style' }, h('option', { value: '' }, 'Copy style from…'));
    for (const b of cat.tiers) if (b.id !== id) from.append(h('option', { value: b.id }, tierLabel(b)));
    from.addEventListener('change', () => {
      const src = blocks(state.doc!).find((b) => b.id === Number(from.value));
      if (!src) return;
      const s = readStyle(src);
      const keys: (keyof FilterStyle)[] = ['fontSize', 'textColor', 'borderColor', 'backgroundColor', 'alertSound', 'customSound', 'effect', 'minimapIcon', 'dropSound'];
      apply(Object.fromEntries(keys.map((k) => [k, s[k]])));
      status(`Copied the style of ${tierLabel(src)}.`);
    });
    section.append(h('div', { class: 'field-label' }, 'Shortcuts'), from);
  }

  queueMicrotask(refreshInspectorPreview);
  return section;
}

/** Redraws only the big preview, so sliders keep focus while dragging. */
function refreshInspectorPreview(): void {
  const box = document.getElementById('style-preview');
  const block = selectedBlock();
  if (!box || !block) return;
  const style = readStyle(block);
  const sample = state.item && listedItems(block).includes(state.item) ? state.item : (listedItems(block)[0] ?? classSample(block));
  const m = style.minimapIcon;
  box.replaceChildren(
    h('div', { class: 'ground' }, beam(style, true), ruleLabel(block, sample, effectiveVisibility(block), 0.62)),
    h('div', { class: 'preview-meta' }, m && m !== 'none' ? minimapIcon(m.color, m.shape, m.size) : h('span', { class: 'muted' }, 'No minimap icon')),
  );
}

function colorField(
  label: string,
  key: 'textColor' | 'borderColor' | 'backgroundColor',
  value: Rgba | undefined,
  apply: (patch: Partial<Record<keyof FilterStyle, unknown>>, key?: string) => void,
): HTMLElement {
  const color = h('input', { type: 'color', id: `${key}-color`, value: value ? rgbaToHex(value) : '#ffffff', disabled: !value });
  const alpha = h('input', { type: 'range', id: `${key}-alpha`, min: 0, max: 255, value: value?.a ?? 255, disabled: !value, title: 'Opacity' });
  const read = (): Rgba => hexToRgba(color.value, Number(alpha.value));
  color.addEventListener('input', () => apply({ [key]: read() }, key));
  alpha.addEventListener('input', () => apply({ [key]: read() }, key));
  return h(
    'div',
    { class: 'color-field' },
    h('div', { class: 'field-label' }, label),
    h('div', { class: 'row' }, toggle(!!value, (on) => apply({ [key]: on ? read() : undefined })), color, alpha),
  );
}

function toggle(on: boolean, change: (on: boolean) => void): HTMLElement {
  const input = h('input', { type: 'checkbox', checked: on, title: on ? 'Set by this rule' : 'Not set: uses the game default' });
  input.addEventListener('change', () => change(input.checked));
  return h('label', { class: 'switch' }, input, h('span', { class: 'slider' }));
}

function optionSelect(id: string, values: string[], selected: string, labels: Record<string, string> = {}): HTMLSelectElement {
  const select = h('select', { id });
  for (const v of values) select.append(h('option', { value: v, selected: v === selected }, labels[v] ?? v));
  return select;
}

// ---------------------------------------------------------------------------

async function applySounds(result: AlertSoundsResult | null): Promise<void> {
  if (!result) return;
  if (result.source === 'game') {
    const n = await loadGameSounds(result.sounds);
    state.soundNote = n ? `Previews use the game's own sounds (${n} found).` : 'Could not decode the game sounds, so previews use stand-in chimes.';
  } else {
    state.soundNote = `Previews use stand-in chimes. ${result.reason}`;
  }
  if (state.doc) renderInspector();
}

async function findGame(): Promise<void> {
  const result = await api.locateGame();
  await applySounds(result);
  if (result?.source === 'none') status(result.reason, true);
  else if (result) status('Found Path of Exile 2. Alert previews now use the game\'s sounds.');
}

let statusTimer: number | undefined;
function status(message: string, warn = false): void {
  const el = $('status');
  el.textContent = message;
  el.classList.toggle('warn', warn);
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => el.classList.add('fade'), 9000);
  el.classList.remove('fade');
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function init(): Promise<void> {
  $('file-select').addEventListener('change', (e) => {
    const path = (e.target as HTMLSelectElement).value;
    if (path) void openPath(path);
  });
  $('open-file').addEventListener('click', () => {
    toggleFileMenu(false);
    void openFromDialog();
  });
  $('mode-toggle').addEventListener('click', () => setMode(state.mode === 'simple' ? 'advanced' : 'simple'));
  $('file-pill').addEventListener('click', () => (state.mode === 'simple' ? openWizard(simpleHost, 'filter') : toggleFileMenu()));
  document.addEventListener('mousedown', (e) => {
    if (fileMenuOpen() && !(e.target as HTMLElement).closest('.file-wrap')) toggleFileMenu(false);
  });
  $('open-folder').addEventListener('click', () => {
    toggleFileMenu(false);
    void api.openFolder();
  });
  $('share-filter').addEventListener('click', () => {
    toggleFileMenu(false);
    void openShare(shareHost);
  });
  $('paste-filter').addEventListener('click', () => {
    toggleFileMenu(false);
    openPaste(shareHost);
  });
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('save').addEventListener('click', () => void save());
  $('save-as').addEventListener('click', () => void saveAs());
  $('reload-game').addEventListener('click', () => void reloadInGame());
  $('search').addEventListener('input', renderSearch);
  $('tts-toggle').addEventListener('change', (e) => void toggleTts((e.target as HTMLInputElement).checked));
  $('tts-voice').addEventListener('change', (e) => void setVoice((e.target as HTMLSelectElement).value));
  // One preview volume for every sound the designer plays (also on the Voice and Sounds pages).
  $('preview-volume-slot').replaceWith(preview.previewVolumeControl('preview-volume'));
  window.addEventListener('focus', () => {
    void refreshTtsClips();
    void refreshSoundFiles();
    void refreshStyles();
  });
  api.onStylesChanged(() => void refreshStyles());
  api.onPriceUpdate((event) => void onPriceUpdate(event).catch((err) => status(`Could not take over the new prices: ${reason(err)}`, true)));
  // The updates go by the tier prices and locks kept here.
  onTierPicksChanged(() => void api.setPriceUpdates({ picks: tierPicks() }).catch(() => undefined));
  $('category-filter').addEventListener('input', renderCategories);
  document.addEventListener('keydown', (e) => {
    // An open dialog closes itself, and what is under it stays.
    if (e.key === 'Escape' && document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && state.mode === 'simple' && closeWizardIfOpen(simpleHost)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && fileMenuOpen()) {
      e.preventDefault();
      toggleFileMenu(false);
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    const typing = (e.target as HTMLElement).matches('input[type="search"], input[type="text"]');
    if (k === 's') {
      e.preventDefault();
      void save();
    } else if (k === 'f') {
      e.preventDefault();
      if (state.mode === 'simple') {
        if (simplePage() !== 'items') showPage('items', simpleHost);
        document.getElementById('s-search')?.focus();
      } else {
        $<HTMLInputElement>('search').focus();
      }
    } else if (!typing && k === 'z' && !e.shiftKey) {
      e.preventDefault();
      if (!styleEditorUndo()) undo();
    } else if (!typing && (k === 'y' || (k === 'z' && e.shiftKey))) {
      e.preventDefault();
      redo();
    }
  });

  renderAll();
  await loadTts();
  state.priceUpdates = await api.setPriceUpdates({ picks: tierPicks() }).catch(() => state.priceUpdates);
  await refreshListing();
  const newest = state.listing?.files[0];
  if (newest) await openPath(newest.path);
  else status(state.mode === 'simple' ? 'No filter yet.' : `No .filter files in ${state.listing?.folder}. Use Open… to load one.`);
  // The first time in simple mode, setup walks through filter, class, loot level and loading it in game.
  if (state.mode === 'simple' && setupPending()) openWizard(simpleHost);

  // The game's alert sounds and the trade site's item list arrive in the background.
  api.alertSounds().then(applySounds).catch(() => undefined);
  void refreshSoundFiles();
  void refreshStyles();
  (window as unknown as { __designerPreview: typeof preview }).__designerPreview = preview;

  api
    .catalog()
    .then((items) => {
      state.tradeCatalog = items;
      rebuildCatalog();
      renderAll({ inspector: false });
    })
    .catch(() => undefined);

  void loadUniques();
}

void init();
