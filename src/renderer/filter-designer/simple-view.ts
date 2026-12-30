/**
 * Simple mode of the loot filter designer: a setup wizard and plain pages
 * (Home, Loot, Class, Chase, Gamble, Items, Prices, Sounds, Voice, Style) for players who don't
 * want to learn filter syntax. Big targets, pictures of the drop instead of
 * words, one choice per screen. Everything edits the same document as the
 * full editor (Advanced), through the designer's undo history.
 */
import {
  applyBuild,
  applyLevel,
  applyAutoTier,
  applyUniqueTiers,
  applyStyle,
  ARMOURS,
  ALERT_SOUND_IDS,
  baseTypes,
  blocks,
  blocksListing,
  buildForClass,
  buildSupport,
  canReceive,
  categories,
  categoryKey,
  categoryLabel,
  classItem,
  CLASSES,
  currentBuild,
  currentStrictness,
  currentGemLook,
  DEFAULT_TIER_PRICES,
  filterShownBy,
  exaltedPer,
  GEAR_KINDS,
  gambleRule,
  gemLooks,
  hasStrictness,
  hasUniqueTiers,
  isBuildRule,
  isCurrencyLike,
  isHiddenTier,
  isUniqueTierRise,
  itemShownBy,
  levelledGem,
  mainValueList,
  listedItems,
  moveUniqueBase,
  OFFHANDS,
  overriddenItems,
  overrideFor,
  PARENT_TIERS,
  parentTierOf,
  placeUnlistedUniques,
  planUniqueTiers,
  PRICE_UNITS,
  readBuild,
  readChase,
  readStyle,
  removeOverride,
  ruleSound,
  ruleState,
  searchCatalog,
  searchUniques,
  setGemLook,
  setOverride,
  setRuleSound,
  sharedSound,
  STRICTNESS_LEVELS,
  tierForValue,
  tierLabel,
  tierName,
  tierLook,
  tierSample,
  tierThresholds,
  UNIQUE_TIER_FLOORS,
  placeUnique,
  uniquePrice,
  uniquesOnBase,
  uniqueTierRules,
  unlistedUniques,
  unreachableTiers,
  valueLists,
  WEAPONS,
  type BuildSettings,
  type CatalogItem,
  type FilterBlock,
  type FilterDocument,
  type FilterStyle,
  type GearKind,
  type GemLook,
  type LevelledGem,
  type ParentTier,
  type ParentTierGroup,
  typeName,
  type TtsStatus,
  type UniqueItem,
  type UniqueRuleGroup,
  type UniqueTierMove,
  type TierThresholds,
  type ValueList,
} from '../../core/filter';
import type { VoiceScale } from '../../core/filter/voices';
import type { FilterListing, LoadedFilter, MarketData, UniqueData } from '../../shared/filter-designer-ipc';
import { autoUpdateRow } from './auto-update-view';
import { RELOAD_COMMAND } from './build-view';
import {
  divinesText,
  exaltedPerDivine,
  formatExalted,
  keepUnique,
  keptUniques,
  marketData,
  priceSummary,
  pricesAge,
  resetTierPrices,
  setTierPrice,
  tierPrices,
  type CurrencyHost,
} from './currency-view';
import { icon, type IconName } from './icons';
import { chaseCard } from './chase-view';
import { gambleCards } from './gamble-view';
import { gearTierCard } from './gear-tier-view';
import { styleName, styleSupported, type StyleFiles } from './style-common';
import { styleGrid, stylePage } from './style-view';
import { LOOT_SCENES, previewDrops, tierVisibility, type DropResult, type TierVisibility } from '../../core/filter/loot-preview';
import { defaultLabel, itemSoundField, itemSoundList, missingFile, pickRuleSound, soundName, stillSpeaking, tierSoundChanged, useDefaultSounds, type SoundHost, type SoundItem } from './sound-view';
import { beam, h, itemLabel, minimapIcon, playAlert, previewVolumeControl, ruleLabel, styleBadges, voiceVolumeControl } from './preview';

export type SimplePage = 'home' | 'loot' | 'class' | 'chase' | 'gamble' | 'items' | 'prices' | 'sounds' | 'voice' | 'style';

/** A voice on the Voice page: the filter folder's own clips ("original") or a pack. */
export interface SimpleVoice {
  id: string;
  name: string;
  blurb: string;
  /** Items that would say their name in this filter with this voice. */
  items: number;
  /** Clip paths to preview: an intro line and an item. */
  preview: { intro?: string; item?: string };
}

/** Spoken item names, as the designer keeps them. */
export interface SimpleTts {
  available(): boolean;
  on(): boolean;
  setOn(on: boolean): Promise<void>;
  tierOn(tier: ParentTier): boolean;
  setTierOn(tier: ParentTier, on: boolean): Promise<void>;
  /** Items that say their name. */
  speaking(): number;
  /** The item's clip and whether it speaks. */
  item(name: string): { file: string; status: TtsStatus } | undefined;
  setMuted(name: string, muted: boolean): Promise<void>;
  /** Plays a clip by its filter path (stops any clip still playing). */
  play(file: string): void;
  /** Voices to pick from, the filter folder's own first. */
  voices(): SimpleVoice[];
  /** The voice the open filter speaks in. */
  voice(): string;
  /** Picks a voice for this filter, or (`everywhere`) the default for every filter; switches names on. */
  setVoice(id: string, everywhere?: boolean): Promise<void>;
  /** Sample (the voice's showcase clips) or Full (every clip), for the open filter. */
  scale(): VoiceScale;
  /** Items the voice names here at each scale; undefined when the voice has no sample (the filter folder's own). */
  scaleCounts(): Record<VoiceScale, number> | undefined;
  /** Picks the scale for this filter, or (`everywhere`) the default for every filter. */
  setScale(scale: VoiceScale, everywhere?: boolean): Promise<void>;
  /** In-game volume of spoken clips, 0 to 300 (300 until set). */
  voiceVolume(): number;
  /** The voice volume slider's tooltip. */
  voiceVolumeHint(): string;
  /** Sets the voice volume for this filter, or (`everywhere`) the default for every filter. */
  setVoiceVolume(volume: number, everywhere?: boolean): Promise<void>;
}

/** What simple mode needs from the designer. */
export interface SimpleHost {
  doc(): FilterDocument | null;
  file(): LoadedFilter | null;
  listing(): FilterListing | null;
  /** Whether Save would change the file. */
  dirty(): boolean;
  /** Runs a change as one undo step and redraws; edits sharing `key` fold into one step. */
  edit(change: (doc: FilterDocument) => void, key?: string): void;
  save(): Promise<boolean>;
  /** Saves if needed, then brings the game to the front and types /reloaditemfilter in its chat. */
  reloadInGame(): Promise<void>;
  status(message: string, warn?: boolean): void;
  openPath(path: string): Promise<void>;
  openDialog(): Promise<void>;
  /** Renames the open filter's file; false (with a status message) when it can't. */
  rename(name: string): Promise<boolean>;
  /** Downloads NeverSink's filter and opens it. */
  starter(): Promise<void>;
  /** Shows the open filter's share code. */
  share(): void;
  /** Opens a filter from a share code; `added` runs once it is open. */
  paste(added: () => void): void;
  catalog(): CatalogItem[];
  itemIcon(name: string): HTMLElement;
  /** The tier list an item no rule names would go in. */
  guessList(name: string): string | undefined;
  groups(): ParentTierGroup[];
  tts: SimpleTts;
  /** Picking drop sounds (sound-view.ts). */
  sounds: SoundHost;
  /** The player's own filter styles. */
  styles: StyleFiles;
  currency: CurrencyHost;
  /** poe.ninja's unique prices and the trade site's unique list; undefined until they first load. */
  uniques(): UniqueData | undefined;
  /** Every unique by the rule it drops by, in filter order; undefined until uniques load. */
  uniqueGroups(): UniqueRuleGroup[] | undefined;
  /** Opens the full editor, on the Currency tab if asked. */
  advanced(view?: 'currency'): void;
  rerender(): void;
}

const PAGES: { id: SimplePage; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'loot', label: 'Loot', icon: 'loot' },
  { id: 'class', label: 'Class', icon: 'sword' },
  { id: 'chase', label: 'Chase', icon: 'target' },
  { id: 'gamble', label: 'Gamble', icon: 'dice' },
  { id: 'items', label: 'Items', icon: 'search' },
  { id: 'prices', label: 'Prices', icon: 'coin' },
  { id: 'sounds', label: 'Sounds', icon: 'sound' },
  { id: 'voice', label: 'Voice', icon: 'voice' },
  { id: 'style', label: 'Style', icon: 'palette' },
];

const SETUP_DONE_KEY = 'fd.setupDone';
const PAGE_KEY = 'fd.simple.page';
const AUTOSAVE_KEY = 'fd.buildAutosave';

type WizardStep = 'filter' | 'class' | 'chase' | 'loot' | 'play' | 'style' | 'voice';
const STEP_NAMES: Record<WizardStep, string> = { filter: 'Filter', class: 'Class', chase: 'Chase', loot: 'Loot', style: 'Style', voice: 'Voice', play: 'Play' };

const ui = {
  page: (PAGES.some((p) => p.id === localStorage.getItem(PAGE_KEY)) ? localStorage.getItem(PAGE_KEY) : 'home') as SimplePage,
  query: '',
  item: undefined as string | undefined,
  /** A unique open on the Items page (instead of an item). */
  unique: undefined as UniqueItem | undefined,
  /** Open groups of the Items page's unique tier list, by uniqueGroupKey; unset: the first one. */
  openTiers: undefined as Set<string> | undefined,
  /** A group to scroll to when the tier list next draws. */
  scrollTier: undefined as string | undefined,
  wizard: undefined as WizardStep | undefined,
  /** The wizard fades in once when it opens, not on every redraw. */
  wizardEntered: false,
  busy: false,
  gearOpen: false,
  /** Where the filter's name is being edited: the Home banner or the wizard's last step. */
  renaming: undefined as 'hero' | 'play' | undefined,
  /** What has been typed so far, so a redraw while renaming keeps it. */
  renameDraft: undefined as string | undefined,
};

// ---------------------------------------------------------------------------
// Entry points

export function simplePage(): SimplePage {
  return ui.page;
}

export function showPage(page: SimplePage, host: SimpleHost): void {
  ui.page = page;
  ui.renaming = undefined;
  localStorage.setItem(PAGE_KEY, page);
  host.rerender();
  document.querySelector('.s-page')?.scrollTo({ top: 0 });
}

/** Opens an item on the Items page (search results elsewhere land here). */
export function showItem(name: string, host: SimpleHost): void {
  ui.item = name;
  ui.unique = undefined;
  showPage('items', host);
}

/** Opens a unique on the Items page. */
export function showUnique(unique: UniqueItem, host: SimpleHost): void {
  ui.unique = unique;
  ui.item = undefined;
  showPage('items', host);
}

/** Whether the setup wizard should open by itself (first time in simple mode). */
export function setupPending(): boolean {
  return localStorage.getItem(SETUP_DONE_KEY) !== '1';
}

export function openWizard(host: SimpleHost, step: WizardStep = 'filter'): void {
  ui.wizard = step;
  host.rerender();
}

export function renderSimple(root: HTMLElement, host: SimpleHost): void {
  const old = root.querySelector('.s-page');
  const scroll = old?.getAttribute('data-page') === ui.page ? old.scrollTop : 0;
  const page = h('main', { class: `s-page s-page-${ui.page}`, 'data-page': ui.page, id: 's-page' });
  renderPage(page, host);
  root.replaceChildren(rail(host), page);
  if (ui.wizard) root.append(wizard(host));
  page.scrollTop = scroll;
}

function rail(host: SimpleHost): HTMLElement {
  const nav = h('nav', { class: 's-rail', 'aria-label': 'Pages' });
  for (const p of PAGES) {
    nav.append(
      h(
        'button',
        {
          class: `s-rail-btn${ui.page === p.id ? ' active' : ''}`,
          'data-page': p.id,
          'aria-current': ui.page === p.id ? 'page' : undefined,
          disabled: !host.doc() && p.id !== 'home',
          onclick: () => showPage(p.id, host),
        },
        icon(p.icon, 22),
        h('span', {}, p.label),
      ),
    );
  }
  nav.append(
    h('span', { class: 's-rail-gap' }),
    h('button', { class: 's-rail-btn s-setup', id: 's-open-setup', title: 'Setup wizard', onclick: () => openWizard(host) }, icon('wand', 22), h('span', {}, 'Setup')),
  );
  return nav;
}

function renderPage(page: HTMLElement, host: SimpleHost): void {
  const doc = host.doc();
  if (!doc) {
    page.append(noFilter(host));
    return;
  }
  switch (ui.page) {
    case 'loot':
      page.append(pageHead('Loot level', 'loot'), card(lootMeter(host, doc)), card(playStrip(host, true)));
      return;
    case 'class':
      page.append(pageHead('Class', 'sword'), classPage(host, doc));
      return;
    case 'chase': {
      const tiers = gearTierCard(host);
      page.append(pageHead('Chase bases', 'target'), h('div', { class: 's-stack s-chase' }, card(chaseCard(host)), tiers && card(tiers)));
      return;
    }
    case 'gamble':
      page.append(
        pageHead('Gamble', 'dice'),
        h('div', { class: 's-stack' }, ...gambleCards({ ...host, market: () => marketData(host.currency) }).map((c) => card(c))),
      );
      return;
    case 'items':
      page.append(pageHead('Items', 'search'), itemsPage(host, doc));
      return;
    case 'prices':
      page.append(pageHead('Prices', 'coin'), pricesPage(host, doc));
      return;
    case 'sounds':
      page.append(pageHead('Sounds', 'sound'), soundsPage(host));
      return;
    case 'voice':
      page.append(pageHead('Voice', 'voice'), voicePage(host));
      return;
    case 'style':
      page.append(pageHead('Style', 'palette'), stylePage(host, doc));
      return;
    default:
      page.append(homePage(host, doc));
  }
}

// ---------------------------------------------------------------------------
// Pieces

function pageHead(title: string, iconName: IconName, ...extra: (HTMLElement | null)[]): HTMLElement {
  return h('header', { class: 's-head' }, h('span', { class: 's-head-icon' }, icon(iconName, 26)), h('h1', {}, title), ...extra);
}

function card(...children: (HTMLElement | null)[]): HTMLElement {
  return h('section', { class: 's-card' }, ...children);
}

function note(text: string): HTMLElement {
  return h('p', { class: 's-note' }, text);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function filterTitle(file: LoadedFilter | null): string {
  return file ? file.name.replace(/\.filter$/i, '') : '';
}

/**
 * The filter's name with a pencil to rename it (the game lists filters by
 * file name). Editing: Enter or clicking away keeps the name, Escape doesn't.
 */
function filterName(host: SimpleHost, where: 'hero' | 'play', shown: HTMLElement): HTMLElement {
  const name = filterTitle(host.file());
  if (ui.renaming !== where) {
    return h(
      'span',
      { class: `s-name s-name-${where}` },
      shown,
      h(
        'button',
        {
          class: 'btn ghost icon s-rename',
          'data-rename': where,
          title: 'Rename',
          'aria-label': 'Rename filter',
          onclick: () => {
            ui.renaming = where;
            ui.renameDraft = undefined;
            host.rerender();
          },
        },
        icon('pencil', where === 'hero' ? 18 : 15),
      ),
    );
  }
  let done = false;
  const input = h('input', {
    type: 'text',
    class: 's-rename-input',
    'data-rename': where,
    value: ui.renameDraft ?? name,
    maxlength: '120',
    spellcheck: 'false',
    'aria-label': 'Filter name',
  }) as HTMLInputElement;
  const stop = () => {
    done = true;
    ui.renaming = undefined;
    ui.renameDraft = undefined;
    host.rerender();
  };
  const commit = async () => {
    if (done) return;
    if (input.value.trim() === name || !input.value.trim()) {
      stop();
      return;
    }
    done = true;
    if (await host.rename(input.value)) {
      ui.renaming = undefined;
      ui.renameDraft = undefined;
      host.rerender();
    } else {
      done = false;
      input.focus();
      input.select();
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stop();
    }
  });
  input.addEventListener('input', () => (ui.renameDraft = input.value));
  // Clicking away keeps the name; a redraw that replaces the input doesn't.
  input.addEventListener('blur', () => setTimeout(() => input.isConnected && void commit()));
  const fresh = ui.renameDraft === undefined;
  requestAnimationFrame(() => {
    input.focus();
    if (fresh) input.select();
  });
  const ok = h('button', { class: 'btn primary icon s-rename-ok', title: 'Rename', 'aria-label': 'Save name' }, icon('check', 16));
  // Mousedown, not click: the input's blur would get there first.
  ok.addEventListener('mousedown', (e) => {
    e.preventDefault();
    void commit();
  });
  const cancel = h('button', { class: 'btn ghost icon s-rename-cancel', title: 'Cancel', 'aria-label': 'Cancel rename' }, icon('close', 16));
  cancel.addEventListener('mousedown', (e) => {
    e.preventDefault();
    stop();
  });
  return h('span', { class: `s-name s-name-${where} editing` }, input, ok, cancel);
}

function ago(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** A tile of ground with an item label on it, the way the game would draw the drop. */
function ground(style: FilterStyle, name: string, visibility: 'Show' | 'Minimal' | 'Hide' | 'Off', scale = 0.5, tall = false): HTMLElement {
  const g = h('div', { class: `s-ground${tall ? ' tall' : ''}` });
  const b = tall ? beam(style, true) : null;
  if (b) g.append(b);
  g.append(itemLabel(style, name, visibility, scale));
  const m = style.minimapIcon;
  if (tall && m && m !== 'none') g.append(h('span', { class: 's-ground-map' }, minimapIcon(m.color, m.shape, m.size)));
  return g;
}

/** The name and look a rule stands for, to show it as one drop. */
function ruleSample(block: FilterBlock): { name: string; style: FilterStyle } {
  const named = listedItems(block)[0];
  const cls = block.lines.find((l) => l.keyword === 'Class')?.values[0];
  const rarity = block.lines.find((l) => l.keyword === 'Rarity')?.values.at(-1);
  const name = named ?? ([rarity, cls].filter(Boolean).join(' ') || tierLabel(block));
  return { name, style: readStyle(block) };
}

// ---------------------------------------------------------------------------
// No filter open

function noFilter(host: SimpleHost): HTMLElement {
  return h(
    'div',
    { class: 's-empty' },
    h('span', { class: 's-empty-icon' }, icon('file', 44)),
    h('h1', {}, 'No filter open'),
    h('div', { class: 's-row center' }, h('button', { class: 'btn primary big', onclick: () => openWizard(host) }, icon('wand'), 'Start setup')),
  );
}

// ---------------------------------------------------------------------------
// Home

function homePage(host: SimpleHost, doc: FilterDocument): HTMLElement {
  const file = host.file();
  const level = hasStrictness(doc) ? STRICTNESS_LEVELS[currentStrictness(doc)]!.name : '';
  const support = buildSupport(doc);
  const build = support.campaign || support.maps ? currentBuild(doc) : undefined;
  const className = build ? (build.className ?? (build.gear.length === GEAR_KINDS.length ? 'Any' : 'Custom')) : '';
  const prices = priceSummary(host.currency);
  const tts = host.tts;
  const chased = readChase(doc).length;
  const gambled = gambleRule(doc);

  const tile = (page: SimplePage, iconName: IconName, label: string, value: string, extra?: HTMLElement | null) =>
    h(
      'button',
      { class: 's-tile', 'data-page': page, onclick: () => showPage(page, host) },
      h('span', { class: 's-tile-icon' }, icon(iconName, 28)),
      h('span', { class: 's-tile-label' }, label),
      h('span', { class: 's-tile-value' }, value),
      extra ?? null,
    );

  const priceValue = prices.loading && !prices.data ? '…' : prices.moves.length ? `${prices.moves.length} to update` : prices.data?.items.length ? 'Up to date' : '—';
  const soundValue = tts.available() ? (tts.on() ? `${tts.speaking()} names` : 'Names off') : `${host.groups().length} tiers`;
  const voices = tts.voices();
  const voiceValue = tts.on() ? (voices.find((v) => v.id === tts.voice())?.name ?? '') : 'Off';

  return h(
    'div',
    { class: 's-home' },
    h(
      'section',
      { class: 's-hero' },
      h('div', { class: 's-hero-text' }, h('div', { class: 's-kicker' }, 'Your filter'), filterName(host, 'hero', h('h1', { id: 's-filter-name' }, filterTitle(file)))),
      h(
        'div',
        { class: 's-hero-actions s-row' },
        h('button', { class: 'btn big', id: 's-share', title: 'Make a code of this filter for a friend', onclick: () => host.share() }, icon('share'), 'Share'),
        h('button', { class: 'btn big', id: 's-change-filter', onclick: () => openWizard(host, 'filter') }, icon('file'), 'Change'),
      ),
    ),
    h(
      'div',
      { class: 's-tiles' },
      level ? tile('loot', 'loot', 'Loot level', level, miniBars(currentStrictness(doc))) : null,
      build ? tile('class', 'sword', 'Class', className) : null,
      tile('chase', 'target', 'Chase bases', chased ? plural(chased, 'base') : 'None yet'),
      tile('gamble', 'dice', 'Gamble', gambled ? plural(baseTypes(gambled).length, 'base') : 'Orb of Chance odds'),
      tile('items', 'search', 'Items', 'Find & restyle'),
      tile('prices', 'coin', 'Prices', priceValue),
      tile('sounds', 'sound', 'Sounds', soundValue),
      voices.length ? tile('voice', 'voice', 'Voice', voiceValue) : null,
      tile('style', 'palette', 'Style', styleName(doc)),
    ),
    card(playStrip(host, false)),
  );
}

function miniBars(level: number): HTMLElement {
  return h('span', { class: 's-minibars', 'aria-hidden': 'true' }, ...STRICTNESS_LEVELS.map((_, i) => h('span', { class: i === level ? 'on' : '', style: `--h:${barHeight(i)}%` })));
}

/** How to get the filter into the game: save, pick it, reload. */
function playStrip(host: SimpleHost, compact: boolean, renamable = false): HTMLElement {
  const dirty = host.dirty();
  const name = filterTitle(host.file());
  const save = h(
    'button',
    { class: `btn ${dirty ? 'primary' : ''} s-play-save`, disabled: !dirty, onclick: () => void host.save() },
    icon(dirty ? 'download' : 'check'),
    dirty ? 'Save' : 'Saved',
  );
  const reload = h(
    'button',
    {
      class: 'btn s-reload',
      title: `Brings the game to the front and types ${RELOAD_COMMAND} in its chat`,
      onclick: () => void host.reloadInGame(),
    },
    icon('refresh'),
    'Reload in game',
  );
  const step = (n: number, ...content: (HTMLElement | string | null)[]) =>
    h('div', { class: 's-step' }, h('span', { class: 's-step-n' }, String(n)), h('div', { class: 's-step-body' }, ...content));
  return h(
    'div',
    { class: `s-play${compact ? ' compact' : ''}` },
    compact ? null : h('h2', { class: 's-sub' }, icon('game'), 'In game'),
    h(
      'div',
      { class: 's-steps' },
      step(1, save),
      step(
        2,
        h(
          'span',
          { class: 's-path' },
          'Options',
          icon('arrowRight', 14),
          'Game',
          icon('arrowRight', 14),
          'Item Filter',
          icon('arrowRight', 14),
          renamable ? filterName(host, 'play', h('b', {}, name)) : h('b', {}, name),
        ),
      ),
      step(3, reload),
    ),
  );
}

// ---------------------------------------------------------------------------
// Loot level: how much the filter shows

/** Bar height per level, in percent: Soft shows the most. */
const barHeight = (level: number) => 100 - level * 13;

const SHORT_NAMES = ['Soft', 'Regular', 'Semi', 'Strict', 'Very', 'Uber', 'Uber+'];

/** Which part of the game each level suits, drawn as bands under the bars. */
const STAGES = [
  { name: 'Campaign', from: 0, to: 1 },
  { name: 'Early maps', from: 2, to: 2 },
  { name: 'Maps', from: 3, to: 4 },
  { name: 'Juiced maps', from: 5, to: 6 },
] as const;
const SCENE_KEY = 'fd.lootScene';

function lootMeter(host: SimpleHost, doc: FilterDocument): HTMLElement {
  if (!hasStrictness(doc)) return note('This filter has no loot levels.');
  const level = currentStrictness(doc);
  const skip = readBuild(doc) ? isBuildRule : undefined;
  const name = h('div', { class: 's-level-name' });
  const hint = h('div', { class: 's-level-hint' });

  // A typical handful of drops, run through the filter at the level being looked at.
  const saved = localStorage.getItem(SCENE_KEY);
  let scene = LOOT_SCENES.find((s) => s.id === saved) ?? LOOT_SCENES.find((s) => s.id === (level <= 2 ? 'campaign' : 'maps'))!;
  const cache = new Map<string, DropResult[]>();
  const results = (lvl: number): DropResult[] => {
    const key = `${scene.id}:${lvl}`;
    if (!cache.has(key)) cache.set(key, previewDrops(doc, scene, lvl, skip));
    return cache.get(key)!;
  };
  const pile = h('div', { class: 's-pile', 'aria-live': 'polite' });
  const count = h('div', { class: 's-pile-count' });
  let looking = level;

  // Which tiers (S, A, B…) the level starts to hide.
  const groups = host.groups();
  const tierCache = new Map<number, TierVisibility[]>();
  const tiersAt = (lvl: number): TierVisibility[] => {
    if (!tierCache.has(lvl)) tierCache.set(lvl, tierVisibility(doc, groups, lvl, skip));
    return tierCache.get(lvl)!;
  };
  const tierRow = h('div', { class: 's-tiers' });

  const stages = STAGES.map((st) =>
    h('span', { class: 's-stage', style: `grid-column: ${st.from + 1} / ${st.to + 2}` }, st.name),
  );

  const describe = (to: number) => {
    looking = to;
    name.textContent = STRICTNESS_LEVELS[to]!.name;
    hint.textContent = STRICTNESS_LEVELS[to]!.hint;
    STAGES.forEach((st, i) => stages[i]!.classList.toggle('on', to >= st.from && to <= st.to));
    const now = results(level);
    const next = results(to);
    pile.replaceChildren(
      ...next.map((r, i) => {
        const change = r.shown === now[i]!.shown ? '' : r.shown ? 'gain' : 'lose';
        const label = r.shown && r.block ? ruleLabel(r.block, r.drop.label, 'Show', 0.42, { style: r.style, rarity: r.drop.rarity }) : itemLabel(r.shown ? r.style : {}, r.drop.label, 'Show', 0.42);
        label.removeAttribute('title');
        if (!r.shown) label.prepend(icon('eyeOff', 12));
        return h(
          'span',
          { class: `s-drop${r.shown ? '' : ' gone'}${change ? ` ${change}` : ''}`, title: r.shown ? r.drop.label : `${r.drop.label} (hidden)` },
          label,
          change ? h('span', { class: 's-drop-mark' }, change === 'gain' ? '+' : '−') : null,
        );
      }),
    );
    const tiersNow = tiersAt(level);
    tierRow.replaceChildren(...tiersAt(to).flatMap((t, i) => (t.total ? [tierChip(t, tiersNow[i]!)] : [])));

    const shown = next.filter((r) => r.shown).length;
    const delta = shown - now.filter((r) => r.shown).length;
    count.replaceChildren(h('b', {}, String(shown)), ` of ${next.length} show`);
    if (delta) count.append(h('span', { class: `s-pile-delta ${delta > 0 ? 'gain' : 'lose'}` }, delta > 0 ? `${delta} more shown` : `${-delta} more hidden`));
  };

  const sceneButtons = LOOT_SCENES.map((sc) => {
    const b = h('button', { class: `s-seg-btn${sc.id === scene.id ? ' active' : ''}`, 'data-scene': sc.id, 'aria-pressed': sc.id === scene.id ? 'true' : 'false' }, sc.name);
    b.addEventListener('click', () => {
      scene = sc;
      localStorage.setItem(SCENE_KEY, sc.id);
      for (const o of sceneButtons) {
        o.classList.toggle('active', o === b);
        o.setAttribute('aria-pressed', o === b ? 'true' : 'false');
      }
      describe(looking);
    });
    return b;
  });

  const bars = h('div', { class: 's-bars', role: 'radiogroup', 'aria-label': 'Loot level' });
  STRICTNESS_LEVELS.forEach((l, i) => {
    const bar = h(
      'button',
      {
        class: `s-bar${i === level ? ' active' : ''}`,
        role: 'radio',
        'aria-checked': i === level ? 'true' : 'false',
        'aria-label': l.name,
        'data-level': i,
        title: l.name,
      },
      h('span', { class: 's-bar-fill', style: `--h:${barHeight(i)}%` }),
      h('span', { class: 's-bar-name' }, SHORT_NAMES[i] ?? l.name),
    );
    bar.addEventListener('mouseenter', () => describe(i));
    bar.addEventListener('focus', () => describe(i));
    bar.addEventListener('mouseleave', () => describe(level));
    bar.addEventListener('click', () => setLevel(host, i));
    bar.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = Math.max(0, Math.min(STRICTNESS_LEVELS.length - 1, level + step));
      const scope = bar.closest('.s-wizard') ? '.s-wizard' : '.s-page';
      setLevel(host, next);
      (document.querySelector(`${scope} .s-bar[data-level="${next}"]`) as HTMLElement | null)?.focus();
    });
    bars.append(bar);
  });

  const autosave = h('input', { type: 'checkbox', class: 's-autosave', checked: localStorage.getItem(AUTOSAVE_KEY) === '1' });
  autosave.addEventListener('change', () => {
    localStorage.setItem(AUTOSAVE_KEY, autosave.checked ? '1' : '0');
    if (autosave.checked && host.dirty()) void host.save();
  });

  describe(level);
  return h(
    'div',
    { class: 's-loot' },
    h('div', { class: 's-loot-top' }, h('div', {}, name, hint), h('label', { class: 's-switch-label', title: 'Save each time you pick a level' }, h('span', { class: 'switch' }, autosave, h('span', { class: 'slider' })), 'Auto-save')),
    h(
      'div',
      { class: 's-bars-wrap' },
      h('span', { class: 's-axis more' }, icon('eye', 16), 'More'),
      h('div', { class: 's-scale' }, bars, h('div', { class: 's-stages' }, ...stages)),
      h('span', { class: 's-axis less' }, 'Less', icon('eyeOff', 16)),
    ),
    groups.length ? h('div', { class: 's-tiers-wrap' }, h('div', { class: 's-sub' }, 'Tiers'), tierRow) : null,
    h(
      'div',
      { class: 's-drops' },
      h('div', { class: 's-drops-head' }, h('div', { class: 's-sub' }, 'Typical drops'), h('div', { class: 's-seg', role: 'group', 'aria-label': 'Where' }, ...sceneButtons)),
      h('div', { class: 's-ground s-pile-ground' }, pile),
      count,
    ),
  );
}

/** One tier's chip: its letter, how much of it still shows, and a mark when the level changes that. */
function tierChip(t: TierVisibility, now: TierVisibility): HTMLElement {
  const state = t.shown === t.total ? 'all' : t.shown ? 'some' : 'none';
  const change = t.shown < now.shown ? ' lose' : t.shown > now.shown ? ' gain' : '';
  const letter = t.key.toUpperCase();
  const lists = t.hiddenLists.slice(0, 4).map((k) => typeName(k)).join(', ') + (t.hiddenLists.length > 4 ? '…' : '');
  const title = state === 'all' ? `${letter} tier: all shown` : `${letter} tier: ${t.total - t.shown} of ${t.total} rules hidden (${lists})`;
  return h(
    'span',
    { class: `s-tierchip tier-${t.key} ${state}${change}`, 'data-tier': t.key, title },
    h('span', { class: 'tier-letter' }, letter),
    h('span', { class: 's-tierchip-body' }, h('span', { class: 's-tierchip-word' }, state === 'all' ? 'Shown' : state === 'none' ? 'Hidden' : t.shown * 2 >= t.total ? 'Mostly shown' : 'Mostly hidden'), h('span', { class: 's-tier-meter' }, h('span', { style: `width:${Math.round((t.shown / t.total) * 100)}%` }))),
  );
}

function setLevel(host: SimpleHost, to: number): void {
  const doc = host.doc();
  if (!doc || to === currentStrictness(doc)) return;
  let changed = 0;
  host.edit((d) => {
    const r = applyLevel(d, to);
    changed = r.strictness.length + r.build.length;
  });
  host.status(`${STRICTNESS_LEVELS[to]!.name}: ${plural(changed, 'rule')} changed.`);
  if (localStorage.getItem(AUTOSAVE_KEY) === '1') void host.save();
}

// ---------------------------------------------------------------------------
// Class

/** The game's own class portraits (character select), as the PoE2 wiki hosts them. */
const CLASS_ART_BASE = 'https://www.poe2wiki.net/images/';
const CLASS_ART: Record<string, string> = {
  Monk: 'e/e9/Monk_portrait.png',
  Shadow: '5/59/Shadow_portrait.png',
  Ranger: 'f/f9/Ranger_portrait.png',
  Huntress: 'a/a8/Huntress_portrait.png',
  Mercenary: '3/33/Mercenary_portrait.png',
  Duelist: 'b/bc/Duelist_portrait.png',
  Warrior: 'c/c6/Warrior_portrait.png',
  Druid: '7/75/Druid_portrait.png',
  Witch: '7/7e/Witch_portrait.png',
  Sorceress: 'd/d2/Sorceress_portrait.png',
};

/** A class's portrait, or its letter in a diamond when there is none or it can't load (offline). */
function classArt(name: string): HTMLElement {
  const mark = h('span', { class: 's-class-mark' }, h('span', {}, name[0]!));
  const path = CLASS_ART[name];
  if (!path) return h('span', { class: 's-class-art none' }, mark);
  const wrap = h('span', { class: 's-class-art' });
  const img = h('img', { src: CLASS_ART_BASE + path, alt: '', draggable: 'false' });
  img.addEventListener('error', () => {
    wrap.classList.add('none');
    img.replaceWith(mark);
  });
  wrap.append(img);
  return wrap;
}

function classGrid(host: SimpleHost, doc: FilterDocument): HTMLElement {
  const build = currentBuild(doc);
  const all = build.gear.length === GEAR_KINDS.length;
  const labelOf = (id: string) => GEAR_KINDS.find((g) => g.id === id)?.label ?? id;
  const weapons = (gear: string[]) =>
    gear
      .filter((g) => !ARMOURS.some((a) => a.id === g))
      .map((g) => labelOf(g).replace('One Hand ', '').replace('Two Hand ', ''))
      .filter((v, i, list) => list.indexOf(v) === i)
      .join(' · ');
  const pick = (next: BuildSettings, message: string) => {
    let changed = 0;
    host.edit((d) => (changed = applyBuild(d, next).length));
    host.status(`${message} ${plural(changed, 'rule')} changed.`);
  };
  return h(
    'div',
    { class: 's-classes' },
    ...CLASSES.map((c) =>
      h(
        'button',
        {
          class: `s-class${build.className === c.name ? ' active' : ''}`,
          'data-class': c.name,
          onclick: () => pick(buildForClass(c.name, readBuild(doc) ? build : undefined), `${c.name} picked.`),
        },
        classArt(c.name),
        h('span', { class: 's-class-name' }, c.name),
        h('span', { class: 's-class-gear' }, weapons(c.gear)),
        build.className === c.name ? h('span', { class: 's-check' }, icon('check', 16)) : null,
      ),
    ),
    h(
      'button',
      {
        class: `s-class any${!build.className && all ? ' active' : ''}`,
        'data-class': '',
        onclick: () => pick({ ...build, className: undefined, gear: GEAR_KINDS.map((g) => g.id) }, 'Every class.'),
      },
      h('span', { class: 's-class-art none' }, h('span', { class: 's-class-mark' }, h('span', {}, '∗'))),
      h('span', { class: 's-class-name' }, 'Any'),
      h('span', { class: 's-class-gear' }, 'Show all gear'),
      !build.className && all ? h('span', { class: 's-check' }, icon('check', 16)) : null,
    ),
  );
}

function classPage(host: SimpleHost, doc: FilterDocument): HTMLElement {
  const support = buildSupport(doc);
  if (!support.campaign && !support.maps) return card(note('This filter has no class options.'));
  const build = currentBuild(doc);
  const gearChips = (title: string, kinds: GearKind[]) =>
    h(
      'div',
      { class: 's-gear-group' },
      h('div', { class: 's-gear-title' }, title),
      h(
        'div',
        { class: 's-chips' },
        ...kinds.map((k) => {
          const on = build.gear.includes(k.id);
          return h(
            'button',
            {
              class: `s-chip${on ? ' active' : ''}`,
              'data-gear': k.id,
              'aria-pressed': on ? 'true' : 'false',
              onclick: () => {
                const gear = on ? build.gear.filter((g) => g !== k.id) : [...build.gear, k.id];
                let changed = 0;
                host.edit((d) => (changed = applyBuild(d, { ...build, className: undefined, gear: GEAR_KINDS.map((g) => g.id).filter((id) => gear.includes(id)) }).length));
                host.status(`${k.label} ${on ? 'off' : 'on'}. ${plural(changed, 'rule')} changed.`);
              },
            },
            on ? icon('check', 14) : null,
            k.label,
          );
        }),
      ),
    );
  const hideOther = h('input', { type: 'checkbox', id: 's-hide-other', checked: build.hideOtherGear, disabled: !support.maps });
  hideOther.addEventListener('change', () => {
    let changed = 0;
    host.edit((d) => (changed = applyBuild(d, { ...build, hideOtherGear: hideOther.checked }).length));
    host.status(`Other gear in maps: ${hideOther.checked ? 'hidden' : 'shown'}. ${plural(changed, 'rule')} changed.`);
  });
  const details = h(
    'details',
    { class: 's-more', id: 's-gear' },
    h('summary', {}, 'My gear'),
    gearChips('Weapons', WEAPONS),
    gearChips('Off-hands', OFFHANDS),
    gearChips('Armour', ARMOURS),
    support.maps ? h('label', { class: 's-switch-label' }, h('span', { class: 'switch' }, hideOther, h('span', { class: 'slider' })), 'Hide other gear in maps') : null,
  );
  details.open = ui.gearOpen;
  details.addEventListener('toggle', () => (ui.gearOpen = details.open));
  return h('div', { class: 's-stack' }, card(classGrid(host, doc)), card(details));
}

// ---------------------------------------------------------------------------
// Items: find one, pick how it looks

function itemsPage(host: SimpleHost, doc: FilterDocument): HTMLElement {
  // A redraw while typing (the unique list arriving) builds a new box: keep the caret in it.
  const typing = document.activeElement?.id === 's-search';
  const input = h('input', {
    type: 'search',
    id: 's-search',
    class: 's-search',
    placeholder: 'Search an item or unique',
    value: ui.query,
    autocomplete: 'off',
    spellcheck: 'false',
  }) as HTMLInputElement;
  const results = h('div', { class: 's-results', id: 's-results' });
  const draw = () => {
    results.replaceChildren(...resultRows(host, doc));
  };
  input.addEventListener('input', () => {
    ui.query = input.value;
    draw();
  });
  draw();
  queueMicrotask(() => {
    if (!typing && (ui.item || ui.unique || document.activeElement !== document.body)) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  const left = h('div', { class: 's-items-left' }, h('div', { class: 's-search-wrap' }, icon('search', 20), input), results);
  const right = ui.unique
    ? uniqueDetail(host, doc, ui.unique)
    : ui.item
      ? itemDetail(host, doc, ui.item)
      : uniqueTiers(host);
  return h('div', { class: 's-items' }, left, right);
}

function resultRow(host: SimpleHost, doc: FilterDocument, name: string): HTMLElement {
  const block = itemShownBy(doc, name);
  return h(
    'button',
    { class: `s-result${ui.item === name ? ' active' : ''}`, 'data-item': name, onclick: () => showItem(name, host) },
    host.itemIcon(name),
    h('span', { class: 's-result-name' }, name),
    block ? ruleLabel(block, parentLetter(block) ?? '•', block.visibility, 0.3) : h('span', { class: 's-result-none' }, '—'),
  );
}

/** "Your overrides": every item given its own look here, with a reset each. */
function overrideRows(host: SimpleHost, doc: FilterDocument): HTMLElement[] {
  const mine = overriddenItems(doc);
  if (!mine.length) return [];
  return [
    h('div', { class: 's-results-head s-overrides-head', id: 's-overrides' }, 'Your overrides'),
    ...mine.map((name) =>
      h(
        'div',
        { class: 's-override-row', 'data-override': name },
        resultRow(host, doc, name),
        h('button', { class: 'btn ghost icon s-override-reset', title: `Reset ${name} to the filter's look`, onclick: () => resetOverride(host, name) }, icon('close', 14)),
      ),
    ),
    h('div', { class: 's-results-head' }, 'Common items'),
  ];
}

function resetOverride(host: SimpleHost, name: string): void {
  host.edit((d) => removeOverride(d, name));
  host.status(`${name} is back to the filter's look.`);
}

function resultRows(host: SimpleHost, doc: FilterDocument): HTMLElement[] {
  const q = ui.query.trim();
  const names = q
    ? searchCatalog(host.catalog(), q, 30).map((i) => i.name)
    : suggestions(host, doc);
  const rows: HTMLElement[] = [...(q ? [] : overrideRows(host, doc)), ...names.map((name) => resultRow(host, doc, name))];
  if (q) {
    const data = host.uniques();
    const uniques = data ? searchUniques(data.bases, q, 30) : [];
    if (uniques.length) rows.push(h('div', { class: 's-results-head', id: 's-unique-results' }, 'Uniques'), ...uniques.map((u) => uniqueRow(host, doc, u)));
    else if (!data) rows.push(h('div', { class: 's-note s-results-loading' }, icon('refresh', 14), 'Loading uniques…'));
  }
  return rows.length ? rows : [h('div', { class: 's-note' }, q ? 'No match' : '')];
}

/** Currency every player meets, offered before anything is typed. */
const COMMON_ITEMS = [
  'Divine Orb',
  'Exalted Orb',
  'Chaos Orb',
  'Regal Orb',
  'Orb of Alchemy',
  'Vaal Orb',
  'Orb of Annulment',
  'Gemcutter\'s Prism',
  'Glassblower\'s Bauble',
  'Artificer\'s Orb',
  'Orb of Augmentation',
  'Orb of Transmutation',
  'Mirror of Kalandra',
];

/** Items to start from when nothing is typed: well-known currency the filter names, else its top tiers. */
function suggestions(host: SimpleHost, doc: FilterDocument): string[] {
  const common = COMMON_ITEMS.filter((name) => blocksListing(doc, name).length);
  if (common.length >= 4) return common;
  const out: string[] = [];
  for (const group of host.groups()) {
    for (const block of group.rules) {
      if (!block.enabled) continue;
      for (const name of listedItems(block)) if (!out.includes(name)) out.push(name);
      if (out.length >= 12) return out;
    }
  }
  return out;
}

/** The rule's S..E tier, from its $tier tag or its style ("!apex_stier" on the logbook rule). */
const parentLetter = (block: FilterBlock): string | undefined => parentTierOf(block)?.toUpperCase();

interface LookOption {
  key: string;
  block: FilterBlock;
  /** "S".."E", "Hide", or the rule's name. */
  label: string;
  letter?: ParentTier;
  hide: boolean;
  /** Shown by its tier at this loot level. */
  visible: boolean;
}

/** The looks an item can take: its list's tiers (S to E, then Hide), or the list's rules. */
function lookOptions(doc: FilterDocument, listKey: string, name: string): LookOption[] {
  const list: ValueList | undefined = valueLists(doc).get(listKey);
  if (list) {
    const out: LookOption[] = [];
    for (const letter of PARENT_TIERS) {
      const block = list.tiers.get(letter);
      if (!block || !list.usable.has(letter)) continue;
      out.push({ key: letter, block, label: letter.toUpperCase(), letter, hide: false, visible: block.enabled && !isHiddenTier(list, letter) && block.visibility !== 'Hide' });
    }
    if (list.hideFallback) out.push({ key: 'hide', block: list.hideFallback, label: 'Hide', hide: true, visible: false });
    return out;
  }
  const cat = categories(doc).find((c) => c.key === listKey);
  return (cat?.tiers ?? [])
    // A switched-off rule by the item's own class (logbooks) stays on offer, to move it back.
    .filter((b) => (b.enabled || classItem(b) === name) && canReceive(b, name))
    .slice(0, 10)
    .map((b) => ({ key: String(b.id), block: b, label: b.visibility === 'Hide' ? 'Hide' : tierLabel(b), hide: b.visibility === 'Hide', visible: b.visibility !== 'Hide' }));
}

function itemDetail(host: SimpleHost, doc: FilterDocument, name: string): HTMLElement {
  const gem = levelledGem(name);
  if (gem) return gemDetail(host, doc, gem);
  const over = overrideFor(doc, name);
  // The filter's own look for it, overrides left out: the tiers to pick from come from there.
  const shown = filterShownBy(doc, name);
  // Shown by its own class rule (logbooks): offer the tiers of the list it would be priced in.
  const byOwnClass = !!shown && classItem(shown) === name;
  const listKey = shown && !byOwnClass ? categoryKey(shown) : (host.guessList(name) ?? (shown && categoryKey(shown)));
  const options = listKey ? lookOptions(doc, listKey, name) : [];
  const listed = new Set(blocksListing(doc, name));
  // The filter's tier for it: a letter tier naming it (even one the loot level switched off), else its rule.
  const natural = options.find((o) => !o.hide && listed.has(o.block)) ?? options.find((o) => o.block === shown) ?? options.find((o) => o.hide && listed.has(o.block));
  // With an override, the look it copies: by its tier letter, else by style.
  const current = over ? overriddenOption(options, over) : natural;
  const decider = over ?? shown;
  const style = decider ? readStyle(decider) : {};
  const vis = !decider ? 'Show' : decider.enabled ? decider.visibility : 'Off';
  const category = host.catalog().find((i) => i.name === name)?.category ?? (listKey ? categoryLabel(listKey) : '');

  const head = h(
    'div',
    { class: 's-detail-head' },
    host.itemIcon(name),
    h('div', {}, h('h2', { id: 's-item-name' }, name), h('div', { class: 's-kicker' }, category)),
    h('button', { class: 'btn ghost icon', title: 'Close', onclick: () => { ui.item = undefined; host.rerender(); } }, icon('close', 18)),
  );

  const looks = h('div', { class: 's-looks', id: 's-looks', role: 'radiogroup', 'aria-label': 'Look' });
  for (const o of options) {
    const active = o === current;
    const tile = h(
      'button',
      {
        class: `s-look${active ? ' active' : ''}${o.hide ? ' hide' : ''}${o.letter ? ` tier-${o.letter}` : ''}`,
        role: 'radio',
        'aria-checked': active ? 'true' : 'false',
        'data-look': o.key,
        title: o.hide ? 'Hidden' : o === natural && !o.visible ? 'The filter\'s tier for it, hidden at this loot level' : tierLabel(o.block),
        onclick: () => {
          if (active) return;
          // The filter's own tier takes the override away; any other look becomes the override.
          host.edit((d) => (o === natural ? removeOverride(d, name) : setOverride(d, name, { block: blocks(d).find((b) => b.id === o.block.id)!, hide: o.hide })));
          host.status(o === natural ? `${name} is back to the filter's look (${o.label}).` : o.hide ? `${name} is hidden.` : `${name} now looks like ${o.label}.`);
        },
      },
      o.hide
        ? h('span', { class: 's-look-ground hide' }, icon('eyeOff', 22))
        : h('span', { class: 's-look-ground' }, itemLabel(readStyle(o.block), name, o === natural && !o.visible ? 'Hide' : 'Show', 0.34)),
      h('span', { class: 's-look-name' }, o.letter ? h('span', { class: 'tier-letter' }, o.label) : o.label, o === natural && !o.hide && !o.visible ? icon('eyeOff', 14) : null),
      active ? h('span', { class: 's-check' }, icon('check', 14)) : null,
    );
    looks.append(tile);
  }

  const parts: (HTMLElement | null)[] = [
    head,
    ground(style, name, vis, 0.62, true),
    options.length ? h('div', { class: 's-sub' }, 'Look') : null,
    options.length ? looks : note('This item has no tiers to pick from.'),
    options.length ? overrideNote(host, name, over, natural?.label) : null,
  ];

  parts.push(itemSoundField(host.sounds, { item: name }));
  const clip = host.tts.available() ? host.tts.item(name) : undefined;
  if (clip && host.tts.on() && clip.status !== 'ownSound') {
    const say = h('input', { type: 'checkbox', id: 's-item-say', checked: clip.status !== 'muted', disabled: clip.status !== 'spoken' && clip.status !== 'muted' });
    say.addEventListener('change', () => void host.tts.setMuted(name, !say.checked));
    parts.push(
      h(
        'div',
        { class: 's-say' },
        h('button', { class: 'btn icon', title: 'Play', onclick: () => host.tts.play(clip.file) }, icon('play', 16)),
        h('label', { class: 's-switch-label' }, h('span', { class: 'switch' }, say, h('span', { class: 'slider' })), 'Say its name'),
      ),
    );
  }
  return h('section', { class: 's-detail s-card', id: 's-detail', 'data-item': name }, ...parts);
}

/**
 * An uncut gem level ("Uncut Skill Gem (Level 18)"): a filter tiers uncut gems
 * by gem level, so a look picked here goes into a rule for that level alone.
 */
function gemDetail(host: SimpleHost, doc: FilterDocument, gem: LevelledGem): HTMLElement {
  const name = gem.name;
  const looks = gemLooks(doc, gem);
  const current = currentGemLook(doc, gem, looks);
  const shown = itemShownBy(doc, name);
  const over = overrideFor(doc, name);
  const natural = filterShownBy(doc, name);
  const naturalLabel = natural ? (natural.visibility === 'Hide' ? 'Hide' : looks.find((l) => !l.hide && JSON.stringify(readStyle(l.block)) === JSON.stringify(readStyle(natural)))?.label ?? tierLabel(natural)) : undefined;
  const head = h(
    'div',
    { class: 's-detail-head' },
    host.itemIcon(name),
    h('div', {}, h('h2', { id: 's-item-name' }, name), h('div', { class: 's-kicker' }, host.catalog().find((i) => i.name === name)?.category ?? 'Uncut gems')),
    h('button', { class: 'btn ghost icon', title: 'Close', onclick: () => { ui.item = undefined; host.rerender(); } }, icon('close', 18)),
  );
  const looksRow = h('div', { class: 's-looks', id: 's-looks', role: 'radiogroup', 'aria-label': 'Look' });
  for (const look of looks) looksRow.append(gemLookTile(host, gem, look, look === current));
  return h(
    'section',
    { class: 's-detail s-card', id: 's-detail', 'data-item': name },
    head,
    ground(shown ? readStyle(shown) : {}, name, shown?.visibility ?? 'Show', 0.62, true),
    looks.length ? h('div', { class: 's-sub' }, 'Look') : null,
    looks.length ? looksRow : note('This item has no tiers to pick from.'),
    looks.length ? h('div', { class: 's-note', id: 's-gem-note' }, `Only level ${gem.level} changes.`) : null,
    looks.length ? overrideNote(host, name, over, naturalLabel) : null,
    itemSoundField(host.sounds, { item: name }),
  );
}

/** The look option an override copies: its tier letter's, Hide, else the one styled the same. */
function overriddenOption(options: LookOption[], over: FilterBlock): LookOption | undefined {
  if (over.visibility === 'Hide') return options.find((o) => o.hide);
  const letter = parentTierOf(over);
  if (letter) return options.find((o) => o.letter === letter);
  const key = JSON.stringify(readStyle(over));
  return options.find((o) => !o.hide && JSON.stringify(readStyle(o.block)) === key);
}

/** Under the looks: whether the item has an override, and a way back to the filter's look. */
function overrideNote(host: SimpleHost, name: string, over: FilterBlock | undefined, natural: string | undefined): HTMLElement {
  if (!over) return h('div', { class: 's-note s-override-note', id: 's-override-note' }, 'A look you pick here wins over every other rule in the filter.');
  return h(
    'div',
    { class: 's-note s-override-note on', id: 's-override-note' },
    h('span', {}, `Your override: it wins over every other rule. The filter alone would give it ${natural ?? 'no look of its own'}.`),
    h('button', { class: 'btn ghost', id: 's-override-reset', onclick: () => resetOverride(host, name) }, 'Reset'),
  );
}

function gemLookTile(host: SimpleHost, gem: LevelledGem, look: GemLook, active: boolean): HTMLElement {
  const id = look.block.id;
  return h(
    'button',
    {
      class: `s-look${active ? ' active' : ''}${look.hide ? ' hide' : ''}${look.letter ? ` tier-${look.letter.toLowerCase()}` : ''}`,
      role: 'radio',
      'aria-checked': active ? 'true' : 'false',
      'data-look': look.hide ? 'hide' : look.letter?.toLowerCase() ?? `rule-${look.block.tier ?? id}`,
      title: look.hide ? 'Hidden' : tierLabel(look.block),
      onclick: () => {
        if (active) return;
        host.edit((d) => setGemLook(d, gem, { block: blocks(d).find((b) => b.id === id)!, hide: look.hide }));
        host.status(look.hide ? `${gem.name} is hidden.` : `${gem.name} now looks like ${look.label}.`);
      },
    },
    look.hide
      ? h('span', { class: 's-look-ground hide' }, icon('eyeOff', 22))
      : h('span', { class: 's-look-ground' }, itemLabel(readStyle(look.block), gem.name, 'Show', 0.34)),
    h('span', { class: 's-look-name' }, look.letter ? h('span', { class: 'tier-letter' }, look.label) : look.label),
    active ? h('span', { class: 's-check' }, icon('check', 14)) : null,
  );
}

// ---------------------------------------------------------------------------
// Uniques on the Items page (unique-search.ts): a filter tiers them by base

/** What a dropped unique looks like when no rule styles it: the game's unique brown. */
const PLAIN_UNIQUE: FilterStyle = { textColor: { r: 175, g: 96, b: 37, a: 255 } };

const uniqueKey = (u: UniqueItem) => `${u.name}|${u.base}`;
const sameUnique = (a: UniqueItem | undefined, b: UniqueItem) => !!a && a.name === b.name && a.base === b.base;

function uniqueIcon(host: SimpleHost, u: UniqueItem): HTMLElement {
  const art = uniquePrice(host.uniques()?.prices ?? [], u)?.icon;
  return art ? h('img', { class: 'item-icon', src: art, alt: '', loading: 'lazy' }) : h('span', { class: 'item-icon placeholder' }, u.name[0] ?? '?');
}

function uniqueRow(host: SimpleHost, doc: FilterDocument, u: UniqueItem): HTMLElement {
  const { block, style, shown } = placeUnique(doc, u.base);
  return h(
    'button',
    {
      class: `s-result s-result-unique${sameUnique(ui.unique, u) ? ' active' : ''}`,
      'data-unique': uniqueKey(u),
      title: block ? `${u.base}: ${tierLabel(block)}` : u.base,
      onclick: () => showUnique(u, host),
    },
    uniqueIcon(host, u),
    h('span', { class: 's-result-name' }, h('span', { class: 's-unique-name' }, u.name), h('span', { class: 's-result-base' }, u.base)),
    block ? itemLabel(style, parentLetter(block) ?? '•', shown ? block.visibility : 'Hide', 0.3) : h('span', { class: 's-result-none' }, '—'),
  );
}

/**
 * A unique on the Items page: the rule that decides how it drops, the other
 * uniques sharing its look (the filter sees only the base), and its base's
 * unique tier to pick.
 */
function uniqueDetail(host: SimpleHost, doc: FilterDocument, u: UniqueItem): HTMLElement {
  const data = host.uniques();
  const prices = data?.prices ?? [];
  const placed = placeUnique(doc, u.base);
  const rule = placed.block;
  const tiers = uniqueTierRules(doc);
  const warning = !!rule && rule.type === 'uniques' && rule.tier === 'restex';
  const price = uniquePrice(prices, u);
  const exPerDiv = exaltedPerDivine(host.currency);

  const head = h(
    'div',
    { class: 's-detail-head' },
    uniqueIcon(host, u),
    h(
      'div',
      {},
      h('h2', { id: 's-item-name', class: 's-unique-title' }, u.name),
      h('div', { class: 's-kicker' }, ['Unique', u.base, price ? divText(price.value, exPerDiv) : ''].filter(Boolean).join(' · ')),
    ),
    h('button', { class: 'btn ghost icon', title: 'Close', onclick: () => { ui.unique = undefined; host.rerender(); } }, icon('close', 18)),
  );

  const group = host.uniqueGroups()?.find((g) => g.block === rule);
  const where = h(
    'div',
    { class: 's-unique-rule', id: 's-unique-rule' },
    rule
      ? h(
        'span',
        {},
        'Shown by ',
        h('strong', { id: 's-unique-tier' }, tierLabel(rule)),
        ` in ${categoryLabel(categoryKey(rule))}`,
        placed.shown ? '' : ', which hides it',
      )
      : h('span', {}, 'No rule catches it: it drops in the plain unique look.'),
    group && group.uniques.length > 1
      ? h(
        'button',
        { class: 's-inline-link', id: 's-unique-tier-all', onclick: () => showUniqueTier(uniqueGroupKey(group), host) },
        `See all ${group.uniques.length} uniques there`,
        icon('arrowRight', 14),
      )
      : null,
  );

  const parts: (HTMLElement | null)[] = [head, ground(rule ? placed.style : PLAIN_UNIQUE, u.base, rule ? (placed.shown ? rule.visibility : 'Hide') : 'Show', 0.62, true), where];
  if (warning) parts.push(note(`No unique tier names ${u.base}, so NeverSink's unknown-item warning catches it. Pick a tier below, or Update uniques on the Prices page.`));
  else if (rule && tiers.length && !tiers.includes(rule)) {
    parts.push(note(`"${tierLabel(rule)}" catches it before the unique tiers, so the tier picked below only counts where that rule doesn't.`));
  }

  // The filter can't tell uniques on one base apart: they share the look.
  const siblings = uniquesOnBase(data?.bases ?? [], u.base);
  if (siblings.length > 1) {
    const list = h('div', { class: 's-unique-siblings', id: 's-unique-siblings' });
    for (const name of siblings) {
      const other = { name, base: u.base };
      const p = uniquePrice(prices, other);
      list.append(
        h(
          'button',
          { class: `s-price-row s-unique-sibling${name === u.name ? ' active' : ''}`, 'data-unique': uniqueKey(other), onclick: () => showUnique(other, host) },
          uniqueIcon(host, other),
          h('span', { class: 's-result-name' }, name),
          h('span', { class: 's-price-value' }, p ? divText(p.value, exPerDiv) : '—'),
        ),
      );
    }
    parts.push(h('div', { class: 's-sub' }, `Every unique ${u.base} looks the same`), note('A loot filter sees a unique\'s base, not its name.'), list);
  }

  parts.push(itemSoundField(host.sounds, { item: u.base, unique: true }));
  if (!tiers.length) {
    parts.push(note('This filter has no unique tiers to pick from.'));
    return h('section', { class: 's-detail s-card', id: 's-detail', 'data-unique': uniqueKey(u) }, ...parts);
  }
  const current = tiers.find((b) => b === rule) ?? tiers.find((b) => b.enabled && baseTypes(b).includes(u.base));
  const looks = h('div', { class: 's-looks', id: 's-unique-looks', role: 'radiogroup', 'aria-label': 'Unique tier' });
  for (const tier of tiers) {
    const active = tier === current;
    const visible = ruleState(tier) === 'show';
    const label = tierLabel(tier);
    looks.append(
      h(
        'button',
        {
          class: `s-look${active ? ' active' : ''}`,
          role: 'radio',
          'aria-checked': active ? 'true' : 'false',
          'data-look': tier.tier ?? String(tier.id),
          title: visible ? label : 'Hidden at this loot level',
          onclick: () => {
            if (active) return;
            // The next automatic update would undo a pick by hand, so it locks the base.
            if (host.currency.autoUpdate.on()) keepUnique(u.base, true);
            host.edit((d) => moveUniqueBase(d, u.base, blocks(d).find((b) => b.id === tier.id)!));
            const who = siblings.length > 1 ? `Every unique ${u.base} (${siblings.join(', ')})` : `${u.name} (${u.base})`;
            host.status(`${who} now looks like ${label}.`);
          },
        },
        h('span', { class: 's-look-ground' }, itemLabel(readStyle(tier), u.base, visible ? tier.visibility : 'Hide', 0.34)),
        h('span', { class: 's-look-name' }, label, visible ? null : icon('eyeOff', 14)),
        active ? h('span', { class: 's-check' }, icon('check', 14)) : null,
      ),
    );
  }
  parts.push(h('div', { class: 's-sub' }, siblings.length > 1 ? `Unique tier of ${u.base}` : 'Unique tier'), looks);
  const kept = keptUniques().has(u.base);
  if (kept || host.currency.autoUpdate.on()) {
    const keep = h('input', { type: 'checkbox', id: 's-unique-keep', checked: kept });
    keep.addEventListener('change', () => {
      keepUnique(u.base, keep.checked);
      host.rerender();
    });
    parts.push(h('label', { class: 's-switch-label' }, h('span', { class: 'switch' }, keep, h('span', { class: 'slider' })), 'Keep this tier when prices update'));
  }
  return h('section', { class: 's-detail s-card', id: 's-detail', 'data-unique': uniqueKey(u) }, ...parts);
}

/** A group of the tier list, by its rule's tags so it stays open across an undo ("none": no rule). */
function uniqueGroupKey(g: UniqueRuleGroup): string {
  if (!g.block) return 'none';
  return g.block.type && g.block.tier ? `${g.block.type}|${g.block.tier}` : `#${g.block.id}`;
}

/** Closes any unique or item and opens the tier list on one group. */
function showUniqueTier(key: string, host: SimpleHost): void {
  ui.unique = undefined;
  ui.item = undefined;
  ui.openTiers = new Set([...(ui.openTiers ?? []), key]);
  ui.scrollTier = key;
  showPage('items', host);
}

/** What sets a group apart from a plain unique tier, if anything. */
function uniqueGroupNote(g: UniqueRuleGroup): string {
  if (!g.block) return 'No rule catches these: they drop in the plain unique look.';
  if (g.block.type === 'uniques' && g.block.tier === 'restex') return 'No unique tier names these bases, so NeverSink\'s unknown-item warning catches them.';
  if (g.block.type !== 'uniques') return `A ${categoryLabel(categoryKey(g.block))} rule catches these before the unique tiers.`;
  return '';
}

/**
 * The Items page before anything is picked: every unique under the rule it
 * drops by. A filter tiers uniques by base, so this is where a player sees
 * which named uniques share a tier (Headhunter's with Waistgate's).
 */
function uniqueTiers(host: SimpleHost): HTMLElement {
  const head = h(
    'div',
    { class: 's-detail-head' },
    h('span', { class: 's-utiers-icon' }, icon('list', 24)),
    h('div', {}, h('h2', {}, 'Unique tiers'), h('div', { class: 's-kicker' }, 'Where each unique drops in this filter')),
  );
  const section = (...children: (HTMLElement | null)[]) => h('section', { class: 's-detail s-card', id: 's-unique-tiers' }, head, ...children);
  const groups = host.uniqueGroups();
  if (!groups) return section(h('div', { class: 's-loading' }, icon('refresh', 22), 'Loading uniques…'));
  if (!groups.length) return section(note("Couldn't get the list of uniques from the trade site."));

  const prices = host.uniques()?.prices ?? [];
  const exPerDiv = exaltedPerDivine(host.currency);
  const priceOf = (u: UniqueItem) => uniquePrice(prices, u);
  // Opens on the first unique tier (Tier 1), not a crafting rule above the tiers.
  const first = groups.find((g) => g.block?.type === 'uniques') ?? groups[0];
  const open = (ui.openTiers ??= new Set(first ? [uniqueGroupKey(first)] : []));
  const fill = (body: HTMLElement, g: UniqueRuleGroup) => {
    body.replaceChildren(
      ...g.uniques.map((u) => {
        const p = priceOf(u);
        return h(
          'button',
          { class: 's-price-row s-unique-sibling', 'data-unique': uniqueKey(u), onclick: () => showUnique(u, host) },
          uniqueIcon(host, u),
          h('span', { class: 's-result-name' }, h('span', { class: 's-unique-name' }, u.name), h('span', { class: 's-result-base' }, u.base)),
          h('span', { class: 's-price-value' }, p ? divText(p.value, exPerDiv) : '—'),
        );
      }),
    );
  };

  const list = h('div', { class: 's-utiers', id: 's-utiers' });
  for (const g of groups) {
    const key = uniqueGroupKey(g);
    const name = g.block ? tierLabel(g.block) : 'No rule';
    const top = g.uniques[0] && priceOf(g.uniques[0]);
    const why = uniqueGroupNote(g);
    const body = h('div', { class: 's-price-list s-utier-list' });
    const details = h(
      'details',
      { class: `s-utier${g.shown ? '' : ' hidden'}`, 'data-group': key, open: open.has(key) },
      h(
        'summary',
        { title: `${g.bases.slice(0, 12).join(', ')}${g.bases.length > 12 ? '…' : ''}` },
        // The rule's style read now: the groups are kept across style edits.
        itemLabel(g.block ? readStyle(g.block) : PLAIN_UNIQUE, name, g.shown ? 'Show' : 'Hide', 0.34),
        h(
          'span',
          { class: 's-utier-text' },
          h('span', {}, `${plural(g.uniques.length, 'unique')} on ${plural(g.bases.length, 'base')}`),
          why ? h('span', { class: 's-kicker' }, why) : null,
        ),
        g.shown ? null : h('span', { class: 's-utier-hidden', title: 'This rule hides them' }, icon('eyeOff', 14), 'Hidden'),
        top ? h('span', { class: 's-price-value', title: `Priciest: ${g.uniques[0]!.name}` }, `up to ${divText(top.value, exPerDiv)}`) : null,
      ),
      body,
    );
    // Hundreds of rows with art: build a group's rows only once it opens.
    if (open.has(key)) fill(body, g);
    details.addEventListener('toggle', () => {
      if (details.open) {
        open.add(key);
        if (!body.childElementCount) fill(body, g);
      } else open.delete(key);
    });
    list.append(details);
  }
  const scroll = ui.scrollTier;
  ui.scrollTier = undefined;
  if (scroll) queueMicrotask(() => document.querySelector(`.s-utier[data-group="${CSS.escape(scroll)}"]`)?.scrollIntoView({ block: 'start' }));
  const count = groups.reduce((n, g) => n + g.uniques.length, 0);
  return section(
    note(`A loot filter sees a unique's base, not its name, so every unique on a base sits in the same tier. ${count} uniques; pick one to change its tier.`),
    list,
  );
}

// ---------------------------------------------------------------------------
// Prices: re-tier currency by today's value

function pricesPage(host: SimpleHost, doc: FilterDocument): HTMLElement {
  const p = priceSummary(host.currency);
  const auto = card(autoUpdateRow(host.currency.autoUpdate, true));
  if (!p.data) return h('div', { class: 's-stack' }, card(h('div', { class: 's-loading' }, icon('refresh', 22), 'Loading prices…')), auto);
  if (!p.data.items.length) return h('div', { class: 's-stack' }, card(note(p.data.warning ?? 'No prices right now.')), auto);

  const facts = [p.data.league, `${p.data.source} · ${pricesAge(p.data.pricedAt)}`].filter(Boolean).join(' · ');
  const n = p.moves.length;
  const update = h(
    'button',
    {
      class: 'btn primary big',
      id: 's-price-update',
      disabled: !n,
      onclick: () => {
        let result = { moved: 0, added: 0, hidden: 0 };
        host.edit((d) => (result = applyAutoTier(d, p.moves)));
        host.status(`${plural(result.moved + result.added, 'item')} re-tiered by price${result.hidden ? `, ${result.hidden} of them hidden` : ''}.`);
      },
    },
    icon(n ? 'wand' : 'check'),
    n ? 'Update' : 'Done',
  );
  const status = card(
    h(
      'div',
      { class: 's-price-status' },
      h('div', { class: 's-big-number', id: 's-price-count' }, n ? String(n) : icon('check', 34)),
      h('div', { class: 's-price-text' }, h('div', { class: 's-price-title' }, n ? 'items to re-tier by price' : 'Tiers match prices'), h('div', { class: 's-kicker' }, facts)),
      update,
    ),
  );

  const top = [...p.data.items].sort((a, b) => b.exalted - a.exalted).slice(0, 12);
  const list = h('div', { class: 's-price-list', id: 's-price-list' });
  for (const item of top) {
    const block = itemShownBy(doc, item.name);
    const div = divinesText(item.exalted, p.data.exaltedPerDivine);
    list.append(
      h(
        'button',
        { class: 's-price-row', onclick: () => showItem(item.name, host) },
        host.itemIcon(item.name),
        block ? itemLabel(readStyle(block), item.name, block.enabled ? block.visibility : 'Off', 0.32) : h('span', { class: 's-result-name' }, item.name),
        h('span', { class: 's-price-value' }, div ?? `${formatExalted(item.exalted)} ex`),
      ),
    );
  }
  return h(
    'div',
    { class: 's-stack' },
    status,
    auto,
    uniquesCard(host, doc, p.data.exaltedPerDivine),
    tierPricesCard(host, p.data),
    card(h('div', { class: 's-sub' }, 'Most valuable'), list, h('button', { class: 'btn ghost s-link', id: 's-price-all', onclick: () => host.advanced('currency') }, 'All prices', icon('arrowRight', 16))),
  );
}

const priceAmount = (amount: number) => Number(amount.toPrecision(4)).toString();

// ---------------------------------------------------------------------------
// Uniques: re-tier unique bases by poe.ninja's prices (unlisted-uniques.ts)

/** A price in divine orbs, as div when it is half of one or more, else ex. */
function divText(value: number, exPerDiv?: number): string {
  if (!exPerDiv) return `${Number(value.toPrecision(2))} div`;
  const ex = value * exPerDiv;
  return divinesText(ex, exPerDiv) ?? `${formatExalted(ex)} ex`;
}

/** "Tier 1 from 1 div · Tier 2 from 25 ex · Tier 3 from 5 ex" */
function uniqueFloorsText(exPerDiv?: number): string {
  return UNIQUE_TIER_FLOORS.map((f) => `${tierName(f.tier)} from ${divText(f.min, exPerDiv)}`).join(' · ');
}

const SHOWN_UNIQUE_MOVES = 8;

/**
 * NeverSink tiers uniques by base type, and prices move over a league: one
 * button moves every base to the tier poe.ninja's prices say (and gives new
 * bases one), within his value tiers. Lists the priciest moves first.
 */
function uniquesCard(host: SimpleHost, doc: FilterDocument, exPerDiv?: number): HTMLElement {
  const data = host.uniques();
  const head = h('div', { class: 's-sub' }, 'Uniques');
  if (!data) return card(head, h('div', { class: 's-loading' }, icon('refresh', 22), 'Loading unique prices…'));
  if (!hasUniqueTiers(doc)) return card(head, note('This filter has no NeverSink unique tiers to update.'));
  if (!data.prices.length) return card(head, note("Couldn't get unique prices from poe.ninja, so unique tiers stay as they are."));

  const moves = planUniqueTiers(doc, data.prices, keptUniques());
  const n = moves.length + unlistedUniques(doc, data.bases).length;
  const update = h(
    'button',
    {
      class: 'btn primary big',
      id: 's-unique-update',
      disabled: !n,
      onclick: () => {
        let placed = 0;
        let moved: UniqueTierMove[] = [];
        host.edit((d) => {
          placed = placeUnlistedUniques(d, data.bases, data.prices).length;
          moved = planUniqueTiers(d, data.prices, keptUniques());
          applyUniqueTiers(d, moved);
        });
        const up = moved.filter(isUniqueTierRise).length;
        const parts = [`${up} up`, `${moved.length - up} down`, placed ? `${placed} new` : ''].filter(Boolean);
        host.status(`${plural(moved.length + placed, 'unique base')} re-tiered by price: ${parts.join(', ')}.`);
      },
    },
    icon(n ? 'wand' : 'check'),
    n ? 'Update uniques' : 'Done',
  );
  const status = h(
    'div',
    { class: 's-price-status' },
    h('div', { class: 's-big-number', id: 's-unique-count' }, n ? String(n) : icon('check', 34)),
    h(
      'div',
      { class: 's-price-text' },
      h('div', { class: 's-price-title' }, n ? 'unique bases to re-tier by price' : 'Unique tiers match prices'),
      h('div', { class: 's-kicker' }, uniqueFloorsText(exPerDiv)),
    ),
    update,
  );
  if (!moves.length) return card(head, status);

  const list = h('div', { class: 's-price-list s-unique-list', id: 's-unique-list' });
  for (const move of [...moves].sort((a, b) => b.top.value - a.top.value).slice(0, SHOWN_UNIQUE_MOVES)) {
    const up = isUniqueTierRise(move);
    list.append(
      h(
        'div',
        { class: 's-price-row s-unique-row', title: move.base },
        h('span', { class: `s-unique-arrow ${up ? 'up' : 'down'}` }, up ? '▲' : '▼'),
        itemLabel(readStyle(move.to), move.top.name, move.to.visibility, 0.32),
        h('span', { class: 's-kicker' }, `${tierLabel(move.from)} → ${tierLabel(move.to)}`),
        h('span', { class: 's-price-value' }, divText(move.top.value, exPerDiv)),
      ),
    );
  }
  const more = moves.length - SHOWN_UNIQUE_MOVES;
  return card(head, status, list, more > 0 ? h('div', { class: 's-kicker s-unique-more' }, `and ${more} more`) : null);
}

/**
 * Redraws the page after a tier price changes, once focus has settled, and
 * puts focus back on the same control (Tab from one amount to the next keeps
 * working although the page is rebuilt).
 */
function redrawKeepingFocus(host: SimpleHost): void {
  setTimeout(() => {
    const key = (document.activeElement as HTMLElement | null)?.dataset?.tpFocus;
    host.currency.rerender();
    queueMicrotask(() => {
      const el = key ? document.querySelector<HTMLElement>(`[data-tp-focus="${key}"]`) : null;
      el?.focus();
      if (el instanceof HTMLInputElement) el.select();
    });
  });
}

/**
 * The price an item needs for each tier S to E (an amount of ex, chaos or
 * div), shared with the Currency tab. Each tier shows how many exchange items
 * are worth that much today; items cheaper than E go to the Hide rule.
 */
/**
 * The price an item needs for each tier S to D (an amount of ex, chaos or
 * div), shared with the Currency tab. E takes what is cheaper than D, and the
 * Hide tier what is cheaper still (E's minimum in the shared prices; 0 hides
 * nothing). Each tier shows how many exchange items are worth that much today.
 */
function tierPricesCard(host: SimpleHost, data: MarketData): HTMLElement {
  const prices = tierPrices();
  const thresholds = tierThresholds(prices, data);
  const unreachable = thresholds ? unreachableTiers(thresholds) : new Set<ParentTier>();
  const counts = new Map<ParentTier | 'hide', number>();
  if (thresholds) {
    for (const item of data.items) {
      const t = tierForValue(item.exalted, thresholds);
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  const count = (k: ParentTier | 'hide') => (thresholds ? plural(counts.get(k) ?? 0, 'item') : '');

  /** Amount and currency for a tier's price; `tier` is whose price it writes (Hide writes E's minimum). */
  const priceInput = (key: string, tier: ParentTier, label: string) => {
    const price = prices[tier];
    const input = h('input', {
      type: 'number',
      min: '0',
      step: 'any',
      class: 's-tierprice-amount',
      'data-tier': key,
      'data-tp-focus': `amount-${key}`,
      'aria-label': label,
      value: priceAmount(price.amount),
    }) as HTMLInputElement;
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (input.value.trim() === '' || !(v >= 0)) {
        input.value = priceAmount(tierPrices()[tier].amount);
        return;
      }
      setTierPrice(tier, { amount: v, unit: tierPrices()[tier].unit });
      redrawKeepingFocus(host);
    });
    const units = h('div', { class: 's-seg s-seg-sm', role: 'group', 'aria-label': `${label}: currency` });
    for (const u of PRICE_UNITS) {
      units.append(
        h(
          'button',
          {
            class: `s-seg-btn${u.unit === price.unit ? ' active' : ''}`,
            'data-unit': u.unit,
            'data-tp-focus': `unit-${key}-${u.unit}`,
            'aria-pressed': u.unit === price.unit ? 'true' : 'false',
            onclick: () => {
              if (tierPrices()[tier].unit === u.unit) return;
              setTierPrice(tier, { amount: tierPrices()[tier].amount, unit: u.unit });
              redrawKeepingFocus(host);
            },
          },
          u.short,
        ),
      );
    }
    const per = exaltedPer(price.unit, data);
    const inEx = price.unit !== 'exalted' && per !== undefined && price.amount > 0 ? `≈ ${formatExalted(price.amount * per)} ex` : '';
    return { input, units, inEx };
  };

  const tile = (key: string, cls: string, badge: HTMLElement, row: HTMLElement, kicker: string, title: string, bad = false, look: HTMLElement | null = null) =>
    h(
      'div',
      { class: `s-tierprice ${cls}${bad ? ' bad' : ''}`, 'data-tier': key, title },
      badge,
      h('div', { class: 's-tierprice-body' }, row, h('div', { class: 's-kicker s-tierprice-kicker' }, kicker || ' ')),
      look,
    );

  const doc = host.doc();
  const list = doc ? mainValueList(valueLists(doc)) : undefined;
  const look = (place: ParentTier | 'hide') => (list ? tierPriceLook(list, place, data, thresholds) : null);

  const grid = h('div', { class: 's-tierprices', id: 's-tierprices' });
  for (const k of PARENT_TIERS) {
    const letter = k.toUpperCase();
    const bad = unreachable.has(k);
    const badge = h('span', { class: 'tier-letter' }, letter);
    if (k === 'e') {
      // E has no price of its own: whatever is cheaper than D and not hidden.
      grid.append(
        tile(
          k,
          'tier-e',
          badge,
          h('div', { class: 's-tierprice-input' }, h('span', { class: 's-tierprice-rest' }, 'Below D')),
          bad ? 'Nothing lands here' : count('e'),
          bad ? 'The Hide price is as high as D\'s, so nothing is left for E.' : `Everything cheaper than D${prices.e.amount > 0 ? ' that isn\'t hidden' : ''}`,
          bad,
          look(k),
        ),
      );
      continue;
    }
    const { input, units, inEx } = priceInput(k, k, `${letter} tier: at least`);
    grid.append(
      tile(
        k,
        `tier-${k}`,
        badge,
        h('div', { class: 's-tierprice-input' }, h('span', { class: 's-tierprice-ge' }, '≥'), input, units),
        bad ? 'Nothing lands here' : [inEx, count(k)].filter(Boolean).join(' · '),
        bad ? `A tier above ${letter} needs no more, or Hide needs as much.` : `${plural(counts.get(k) ?? 0, 'exchange item')} worth this much today`,
        bad,
        look(k),
      ),
    );
  }
  // Hide: items cheaper than this go to their list's Hide rule (and come back when their price rises).
  const hide = priceInput('hide', 'e', 'Hide: cheaper than');
  const hiding = prices.e.amount > 0;
  grid.append(
    tile(
      'hide',
      `s-tierprice-hidetier${hiding ? ' on' : ''}`,
      h('span', { class: 's-hide-badge' }, icon('eyeOff', 17)),
      h('div', { class: 's-tierprice-input' }, h('span', { class: 's-tierprice-ge s-tierprice-hide-label' }, 'Hide <'), hide.input, hide.units),
      hiding ? ['Hidden', hide.inEx, count('hide')].filter(Boolean).join(' · ') : '0: hide nothing',
      'Items worth less than this are hidden, and come back when their price rises. 0 hides nothing.',
      false,
      hiding ? look('hide') : null,
    ),
  );

  const unitShort = (unit: string) => PRICE_UNITS.find((u) => u.unit === unit)!.short;
  const defaults = [
    ...(['s', 'a', 'b', 'c', 'd'] as const).map((k) => `${k.toUpperCase()} ${priceAmount(DEFAULT_TIER_PRICES[k].amount)} ${unitShort(DEFAULT_TIER_PRICES[k].unit)}`),
    DEFAULT_TIER_PRICES.e.amount > 0 ? `Hide below ${priceAmount(DEFAULT_TIER_PRICES.e.amount)} ${unitShort(DEFAULT_TIER_PRICES.e.unit)}` : 'nothing hidden',
  ];
  const reset = h(
    'button',
    {
      class: 'btn ghost',
      id: 's-tierprice-reset',
      title: `Back to ${defaults.join(', ')}`,
      onclick: () => {
        resetTierPrices();
        host.currency.rerender();
      },
    },
    icon('refresh', 15),
    'Reset',
  );
  return card(h('div', { class: 's-tierprices-head' }, h('div', { class: 's-sub' }, 'Tier prices'), reset), grid);
}

/**
 * What an item priced into a tier drops like: the label, beam, minimap icon
 * and sound of the rule auto-tiering puts it in, in the filter's currency
 * list (the other lists mostly share its colours). Named after the most
 * traded currency at that price today. A tier the list has switched off
 * shows the one its items go to instead; one the strictness hides is struck out.
 */
function tierPriceLook(list: ValueList, place: ParentTier | 'hide', data: MarketData, thresholds: TierThresholds | undefined): HTMLElement | null {
  const look: { tier?: ParentTier; rule: FilterBlock; shown: boolean } | undefined = place === 'hide'
    ? (list.hideFallback ? { rule: list.hideFallback, shown: false } : undefined)
    : tierLook(list, place);
  if (!look) return null;
  const style = readStyle(look.rule);
  const what = list.key === 'currency' ? 'Currency' : categoryLabel(list.key);
  const sample = (thresholds && tierSample(data.items, thresholds, place, list.key === 'currency' ? 'Currency' : undefined)?.name) ??
    listedItems(look.rule)[0] ??
    (place === 'hide' ? 'Hidden item' : `${place.toUpperCase()} tier`);
  const lands = look.tier?.toUpperCase();
  const moved = place !== 'hide' && look.tier !== place ? lands : undefined;
  const title = place === 'hide'
    ? `${what} this cheap goes to the Hide rule and doesn't show.`
    : [
      moved ? `${what} has no ${place.toUpperCase()} tier on: at this price it drops as ${moved}.` : `${what} in ${lands} drops like this.`,
      look.shown ? '' : `The filter's strictness hides ${lands} at this loot level.`,
    ].filter(Boolean).join(' ');
  return h(
    'div',
    { class: `s-tierprice-look${look.shown ? '' : ' hidden'}`, 'data-look': look.tier ?? 'hide', title },
    itemLabel(style, sample, look.shown ? look.rule.visibility : 'Hide', 0.3),
    look.shown ? styleBadges(style) : null,
    moved ? h('span', { class: 's-tierprice-as' }, `as ${moved}`) : null,
    // The Hide tile says so already.
    look.shown || place === 'hide' ? null : h('span', { class: 's-tierprice-as' }, icon('eyeOff', 13), 'Hidden'),
  );
}

// ---------------------------------------------------------------------------
// Sounds: one row per tier, plus spoken names

function soundsPage(host: SimpleHost): HTMLElement {
  const tts = host.tts;
  const sections: HTMLElement[] = [];
  if (tts.available()) {
    const on = h('input', { type: 'checkbox', id: 's-tts', checked: tts.on() });
    on.addEventListener('change', () => void tts.setOn(on.checked));
    sections.push(
      card(
        h(
          'div',
          { class: 's-tts' },
          h('span', { class: 's-tile-icon' }, icon('sound', 26)),
          h('div', { class: 's-tts-text' }, h('div', { class: 's-price-title' }, 'Say item names'), h('div', { class: 's-kicker' }, tts.on() ? plural(tts.speaking(), 'item') : 'Off')),
          h('label', { class: 'switch big' }, on, h('span', { class: 'slider' })),
        ),
      ),
    );
  }
  const items = card(h('div', { class: 's-sub' }, 'Item sounds'), ...itemSoundList(host.sounds, (query) => soundItems(host, query)));
  const groups = host.groups();
  if (!groups.length) {
    sections.push(card(note('This filter has no S, A, B… tiers.')), items);
    return h('div', { class: 's-stack' }, ...sections);
  }
  const rows = h('div', { class: 's-sound-rows', id: 's-sound-rows' });
  for (const g of groups) rows.append(soundRow(host, g));
  const changed = groups.filter((g) => tierSoundChanged(host.sounds, g.rules, g.key));
  const reset = h(
    'button',
    {
      type: 'button',
      class: 'btn ghost',
      id: 's-sounds-reset',
      disabled: !changed.length,
      title: changed.length ? `Puts back the filter's own sounds on ${changed.map((g) => g.label).join(', ')}` : 'Every tier plays its default sounds',
      onclick: () =>
        void useDefaultSounds(host.sounds, changed.length === 1 ? changed[0]!.label : 'Every tier', new Set(changed.flatMap((g) => g.rules.map((b) => b.id))), changed.map((g) => g.key)),
    },
    icon('refresh', 15),
    'All default',
  );
  const tools = h('div', { class: 's-card-tools' }, reset, previewVolumeControl('s-sounds-volume'));
  sections.push(card(h('div', { class: 's-card-head' }, h('div', { class: 's-sub' }, 'Tier sounds'), tools), rows), items);
  return h('div', { class: 's-stack' }, ...sections);
}

/** Items and uniques the search finds, to give a sound of their own. */
function soundItems(host: SimpleHost, query: string): SoundItem[] {
  const items = searchCatalog(host.catalog(), query, 8).map((i) => ({ label: i.name, target: { item: i.name }, icon: host.itemIcon(i.name) }));
  const uniques = searchUniques(host.uniques()?.bases ?? [], query, 8).map((u) => ({ label: u.name, target: { item: u.base, unique: true }, icon: uniqueIcon(host, u) }));
  return [...items, ...uniques];
}

function soundRow(host: SimpleHost, group: ParentTierGroup): HTMLElement {
  const rules = group.rules.filter((b) => b.enabled);
  // Rules the loot level switched off or hides get the tier's sound too, for when they show.
  const ids = new Set(group.rules.map((b) => b.id));
  const { mixed, sound, usual } = sharedSound(group.rules);
  // Show the tier with something everyone knows: common currency, then any currency, then any named item.
  const known = COMMON_ITEMS.map((name) => [name, rules.find((b) => baseTypes(b).includes(name))] as const).find(([, b]) => b);
  const named = rules.filter((b) => baseTypes(b).length);
  const sample = named.find((b) => categoryKey(b) === 'currency') ?? named.find((b) => isCurrencyLike(categoryKey(b))) ?? named[0] ?? rules[0];
  const look = known ? { name: known[0], style: readStyle(known[1]!) } : sample ? ruleSample(sample) : undefined;

  const select = h('select', { class: 's-sound-select', 'data-tier': group.key, 'aria-label': `${group.label} sound` });
  // What the filter plays by itself comes first: picked until the tier's sound is changed, and the way back after.
  const changed = tierSoundChanged(host.sounds, group.rules, group.key);
  const option = (value: string, label: string, selected: boolean) => select.append(h('option', { value, selected }, label));
  option('default', defaultLabel(group.rules), !changed);
  if (changed && mixed) option('', 'Mixed', true);
  if (changed && sound?.file) option('file', soundName(sound), true);
  option('none', 'Silent', changed && !mixed && !sound);
  for (const id of ALERT_SOUND_IDS) option(String(id), `Sound ${id}`, changed && sound?.alert === String(id));
  select.addEventListener('change', () => {
    const v = select.value;
    if (!v || v === 'file') return;
    if (v === 'default') return void useDefaultSounds(host.sounds, group.label, ids, [group.key]);
    host.edit((d) => {
      for (const b of blocks(d)) {
        if (!ids.has(b.id)) continue;
        const old = ruleSound(b);
        setRuleSound(b, v === 'none' ? { volume: 300 } : { alert: v, volume: old?.alert ? old.volume : 300 });
      }
    });
    if (v !== 'none') playAlert(v, usual?.alert ? usual.volume : 300);
    const live = blocks(host.doc()!).filter((b) => ids.has(b.id));
    host.status(v === 'none' ? `${group.label} is silent.` : `${group.label} plays sound ${v}.${stillSpeaking(host.sounds, live, known?.[0])}`);
  });

  const play = h(
    'button',
    { class: 'btn icon s-sound-play', title: usual ? `Play ${soundName(usual)}` : 'Play', disabled: !usual, onclick: () => usual && host.sounds.play(usual) },
    icon('play', 16),
  );
  const own = h(
    'button',
    { class: `btn s-sound-own${changed && sound?.file ? ' on' : ''}`, 'data-tier': group.key, title: `Pick a sound file for all of ${group.label}`, onclick: () => pickRuleSound(host.sounds, group.label, ids, group.key, known?.[0]) },
    icon('folder', 15),
    'Own sound',
  );
  const missing = missingFile(host.sounds, group.rules);
  // A picked file is easy to take for broken while the tier's best-known items talk over it.
  const speaking = changed && sound?.file ? stillSpeaking(host.sounds, group.rules, known?.[0]) : '';
  const warn = missing ?? (speaking && `${speaking.trim()} Untick TTS to play this sound for all of ${group.label}.`);

  // While names are on: whether this tier says them (the Voice page's tier chips, as a checkbox).
  const tts = host.tts;
  const speak = tts.available() && tts.on()
    ? (() => {
        const on = tts.tierOn(group.key);
        const box = h('input', { type: 'checkbox', checked: on, 'data-tier': group.key, 'aria-label': `${group.label}: say item names` });
        box.addEventListener('change', () => void tts.setTierOn(group.key, box.checked));
        return h(
          'label',
          {
            class: `s-sound-tts${on ? ' on' : ''}`,
            'data-tier': group.key,
            title: on ? `${group.label} items with a clip say their name` : `${group.label} keeps its sound`,
          },
          box,
          'TTS',
        );
      })()
    : null;

  return h(
    'div',
    { class: `s-sound-row tier-${group.key}`, 'data-tier': group.key },
    h('span', { class: 'tier-letter' }, group.key.toUpperCase()),
    // The label says the tier, not the item it is styled after: the controls here change all of it.
    h(
      'span',
      { class: 's-sound-look' },
      itemLabel(look?.style ?? {}, group.label, 'Show', 0.3),
      look ? h('span', { class: 's-sound-like' }, group.items > 1 ? `${look.name} and ${group.items - 1} more` : look.name) : null,
    ),
    play,
    select,
    own,
    speak,
    warn ? h('div', { class: 'sound-warn' }, warn) : null,
  );
}

// ---------------------------------------------------------------------------
// Voice: spoken item names on or off, which voice says them, and on which tiers

function voicePage(host: SimpleHost): HTMLElement {
  const tts = host.tts;
  if (!tts.voices().length) return h('div', { class: 's-stack' }, card(note('No voices yet: put clips named after items (Divine Orb.mp3) in your filter folder.')));
  return h(
    'div',
    { class: 's-stack s-voice-page' },
    card(speakSwitch(host, 's-voice-on'), voiceVolumeRow(host, 's-voice-volume-game', false)),
    card(
      h(
        'div',
        { class: 's-card-head' },
        h('div', { class: 's-sub' }, 'Voices'),
        h('div', { class: 's-card-tools' }, scaleControl(host, 's-voice-scale', false), previewVolumeControl('s-voice-volume')),
      ),
      voiceGrid(host, false),
    ),
    voiceTiers(host),
  );
}

/** "Speak item names": the open filter's switch, with how many and in which voice. */
function speakSwitch(host: SimpleHost, id: string): HTMLElement {
  const tts = host.tts;
  const input = h('input', { type: 'checkbox', id, checked: tts.on() });
  input.addEventListener('change', () => void tts.setOn(input.checked));
  const name = tts.voices().find((v) => v.id === tts.voice())?.name ?? '';
  return h(
    'div',
    { class: 's-tts' },
    h('span', { class: 's-tile-icon' }, icon('voice', 26)),
    h(
      'div',
      { class: 's-tts-text' },
      h('div', { class: 's-price-title' }, 'Speak item names'),
      h('div', { class: 's-kicker', id: `${id}-state` }, tts.on() ? `${plural(tts.speaking(), 'item')} · ${name}` : 'Off'),
    ),
    h('label', { class: 'switch big' }, input, h('span', { class: 'slider' })),
  );
}

/**
 * Sample or Full: how much of the voice speaks, with how many items each
 * names in this filter. Only while names are on, in a voice with a sample.
 * `everywhere`: the default for every filter (the wizard).
 */
function scaleControl(host: SimpleHost, id: string, everywhere: boolean): HTMLElement | null {
  const tts = host.tts;
  const counts = tts.on() ? tts.scaleCounts() : undefined;
  if (!counts) return null;
  const scale = tts.scale();
  const option = (s: VoiceScale, label: string, title: string) =>
    h(
      'button',
      {
        class: `s-seg-btn${s === scale ? ' active' : ''}`,
        'data-scale': s,
        'aria-pressed': s === scale ? 'true' : 'false',
        title: `${title} ${plural(counts[s], 'item')} ${counts[s] === 1 ? 'says its' : 'say their'} name in this filter.`,
        onclick: () => s !== scale && void tts.setScale(s, everywhere),
      },
      label,
      h('span', { class: 's-scale-n' }, String(counts[s])),
    );
  return h(
    'div',
    { class: 's-seg s-seg-sm s-voice-scale', id, role: 'group', 'aria-label': 'Clips: Sample or Full' },
    option('sample', 'Sample', "Sample: only the voice's showcase clips (Divine Orb, Mirror…)."),
    option('full', 'Full', 'Full: every item the voice has a clip for.'),
  );
}

/**
 * The in-game voice volume, while names are on: saved into the filter's
 * spoken rules, unlike the preview volume. `everywhere`: the default for
 * every filter (the wizard).
 */
function voiceVolumeRow(host: SimpleHost, id: string, everywhere: boolean): HTMLElement | null {
  const tts = host.tts;
  if (!tts.on()) return null;
  return h(
    'div',
    { class: 's-voice-volume-row' },
    voiceVolumeControl(id, tts.voiceVolume(), (v, done) => done && void tts.setVoiceVolume(v, everywhere), tts.voiceVolumeHint()),
    h('span', { class: 's-kicker' }, 'How loud names play in game'),
  );
}

/** What a preview button says: "Intro" for a pack's intro, else the clip's own name. */
function clipLabel(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  return /^preview-/i.test(file) ? 'Intro' : file.replace(/\.[^.]+$/, '').replace(/^_/, '').replace(/_/g, "'");
}

/**
 * The voices as cards: name, a line about it, two previews and how many
 * items it would name here. Clicking a card picks it (`everywhere`: as the
 * default for every filter, from the wizard).
 */
function voiceGrid(host: SimpleHost, everywhere: boolean): HTMLElement {
  const tts = host.tts;
  const current = tts.on() ? tts.voice() : undefined;
  const grid = h('div', { class: 's-voices', id: 's-voices', role: 'radiogroup', 'aria-label': 'Voice' });
  for (const v of tts.voices()) {
    const active = v.id === current;
    const choose = () => {
      if (!active) void tts.setVoice(v.id, everywhere);
    };
    const play = (path: string | undefined, kind: string) =>
      path
        ? h(
            'button',
            {
              class: `btn s-voice-play s-voice-${kind}`,
              title: `Play ${clipLabel(path)}`,
              onclick: (e: Event) => {
                e.stopPropagation();
                tts.play(path);
              },
            },
            icon('play', 13),
            clipLabel(path),
          )
        : null;
    grid.append(
      h(
        'div',
        {
          class: `s-voice-card${active ? ' active' : ''}`,
          role: 'radio',
          tabindex: '0',
          'aria-checked': active ? 'true' : 'false',
          'data-voice': v.id,
          onclick: choose,
          onkeydown: (e: Event) => {
            const key = (e as KeyboardEvent).key;
            if (key !== 'Enter' && key !== ' ') return;
            e.preventDefault();
            choose();
          },
        },
        h('span', { class: 's-voice-name' }, v.name),
        h('span', { class: 's-kicker s-voice-blurb' }, v.blurb),
        h('span', { class: 's-voice-count' }, `Names ${plural(v.items, 'item')}`),
        h('span', { class: 's-voice-foot' }, play(v.preview.intro, 'intro'), play(v.preview.item, 'item')),
        active ? h('span', { class: 's-check' }, icon('check', 14)) : null,
      ),
    );
  }
  return grid;
}

/** S, A, B… chips: which tiers say item names (the rest keep their sound). */
function voiceTiers(host: SimpleHost): HTMLElement | null {
  const tts = host.tts;
  const groups = host.groups();
  if (!groups.length || !tts.on()) return null;
  return card(
    h('div', { class: 's-sub' }, 'Tiers that speak'),
    h(
      'div',
      { class: 's-chips s-voice-tiers', id: 's-voice-tiers' },
      ...groups.map((g) => {
        const on = tts.tierOn(g.key);
        return h(
          'button',
          {
            class: `s-chip s-voice-tier${on ? ' active' : ''}`,
            'data-tier': g.key,
            'aria-pressed': on ? 'true' : 'false',
            title: on ? `${g.label}: says item names` : `${g.label}: keeps its sound`,
            onclick: () => void tts.setTierOn(g.key, !on),
          },
          icon(on ? 'sound' : 'mute', 14),
          g.key.toUpperCase(),
        );
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Setup wizard: Filter → Class → Chase → Loot → Style → Voice → Play

function wizardSteps(doc: FilterDocument | null, host: SimpleHost): WizardStep[] {
  const steps: WizardStep[] = ['filter'];
  if (doc) {
    const support = buildSupport(doc);
    if (support.campaign || support.maps) steps.push('class');
    steps.push('chase');
    if (hasStrictness(doc)) steps.push('loot');
    if (styleSupported(doc)) steps.push('style');
    if (host.tts.voices().length) steps.push('voice');
  }
  steps.push('play');
  return steps;
}

/** Closes the wizard if it is open (Escape); says whether it was. */
export function closeWizardIfOpen(host: SimpleHost): boolean {
  if (!ui.wizard) return false;
  closeWizard(host);
  return true;
}

function closeWizard(host: SimpleHost): void {
  ui.wizard = undefined;
  ui.renaming = undefined;
  ui.wizardEntered = false;
  localStorage.setItem(SETUP_DONE_KEY, '1');
  host.rerender();
}

function wizard(host: SimpleHost): HTMLElement {
  const doc = host.doc();
  const steps = wizardSteps(doc, host);
  if (!steps.includes(ui.wizard!)) ui.wizard = steps[0];
  const step = ui.wizard!;
  const at = steps.indexOf(step);
  const go = (to: WizardStep) => {
    ui.wizard = to;
    host.rerender();
  };

  const stepper = h(
    'ol',
    { class: 's-stepper' },
    ...steps.map((s, i) =>
      h(
        'li',
        { class: `${i < at ? 'done' : ''}${i === at ? ' current' : ''}`, 'data-step': s },
        h('span', { class: 's-dot' }, i < at ? icon('check', 14) : String(i + 1)),
        h('span', {}, STEP_NAMES[s]),
      ),
    ),
  );

  let body: HTMLElement;
  let title: string;
  switch (step) {
    case 'class':
      title = 'Your class';
      body = classGrid(host, doc!);
      break;
    case 'chase':
      title = 'Bases to chase';
      body = h('div', { class: 's-chase' }, chaseCard(host));
      break;
    case 'loot':
      title = 'How much loot?';
      body = lootMeter(host, doc!);
      break;
    case 'style':
      title = 'Pick a style';
      body = styleGrid(host, doc!);
      break;
    case 'voice':
      title = 'Pick a voice';
      body = h(
        'div',
        { class: 's-stack s-voice-step' },
        speakSwitch(host, 's-wiz-voice-on'),
        voiceVolumeRow(host, 's-wiz-voice-volume-game', true),
        voiceGrid(host, true),
        h('div', { class: 's-row s-voice-step-foot' }, scaleControl(host, 's-wiz-voice-scale', true), previewVolumeControl('s-wiz-volume', true)),
      );
      break;
    case 'play':
      title = 'Ready to play';
      body = playStrip(host, true, true);
      break;
    default:
      title = 'Pick a filter';
      body = filterPicker(host);
  }

  const back = h('button', { class: 'btn big ghost', id: 's-wiz-back', disabled: at === 0, onclick: () => go(steps[at - 1]!) }, icon('arrowLeft'), 'Back');
  const last = at === steps.length - 1;
  const next = h(
    'button',
    {
      class: 'btn big primary',
      id: 's-wiz-next',
      disabled: !doc,
      onclick: () => (last ? closeWizard(host) : go(steps[at + 1]!)),
    },
    last ? 'Done' : 'Next',
    icon(last ? 'check' : 'arrowRight'),
  );

  const enter = !ui.wizardEntered;
  ui.wizardEntered = true;
  return h(
    'div',
    { class: `s-wizard${enter ? ' enter' : ''}`, id: 's-wizard', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Setup' },
    h(
      'div',
      { class: 's-wizard-card', 'data-step': step },
      h('div', { class: 's-wizard-top' }, stepper, h('button', { class: 'btn ghost icon', id: 's-wiz-close', title: 'Close', onclick: () => closeWizard(host) }, icon('close', 18))),
      h('h1', { class: 's-wizard-title' }, title),
      h('div', { class: 's-wizard-body' }, body),
      h('div', { class: 's-wizard-foot' }, back, h('span', { class: 's-dots' }), next),
    ),
  );
}

/**
 * The filters in the game folder as cards. NeverSink's filter and Open file
 * are big cards when there is no filter yet, else buttons above the list.
 */
function filterPicker(host: SimpleHost): HTMLElement {
  const files = host.listing()?.files ?? [];
  const current = host.file()?.path;
  const busy = async (work: () => Promise<void>) => {
    ui.busy = true;
    host.rerender();
    try {
      await work();
    } finally {
      ui.busy = false;
      host.rerender();
    }
  };
  const download = () => void busy(() => host.starter());
  const open = () => void host.openDialog();
  // A friend's filter comes set up: straight to getting it into the game.
  const paste = () => host.paste(() => openWizard(host, 'play'));

  if (!files.length) {
    return h(
      'div',
      { class: 's-files empty', id: 's-files' },
      h(
        'button',
        { class: 's-file special suggested', id: 's-get-neversink', disabled: ui.busy, onclick: download },
        h('span', { class: 's-file-icon' }, icon(ui.busy ? 'refresh' : 'download', 26)),
        h('span', { class: 's-file-name' }, ui.busy ? 'Downloading…' : 'Get NeverSink'),
        h('span', { class: 's-kicker' }, 'Most popular'),
      ),
      h(
        'button',
        { class: 's-file special', id: 's-open-file', disabled: ui.busy, onclick: open },
        h('span', { class: 's-file-icon' }, icon('folder', 26)),
        h('span', { class: 's-file-name' }, 'Open file'),
        h('span', { class: 's-kicker' }, '.filter'),
      ),
      h(
        'button',
        { class: 's-file special', id: 's-paste-code', disabled: ui.busy, onclick: paste },
        h('span', { class: 's-file-icon' }, icon('paste', 26)),
        h('span', { class: 's-file-name' }, 'Paste code'),
        h('span', { class: 's-kicker' }, 'From a friend'),
      ),
    );
  }

  const grid = h('div', { class: 's-files', id: 's-files' });
  for (const f of files) {
    grid.append(
      h(
        'button',
        {
          class: `s-file${f.path === current ? ' active' : ''}`,
          'data-path': f.path,
          title: f.name,
          disabled: ui.busy,
          onclick: () => void host.openPath(f.path),
        },
        h('span', { class: 's-file-icon' }, icon('file', 22)),
        h('span', { class: 's-file-name' }, f.name.replace(/\.filter$/i, '')),
        h('span', { class: 's-kicker' }, ago(f.modified)),
        f.path === current ? h('span', { class: 's-check' }, icon('check', 14)) : null,
      ),
    );
  }
  return h(
    'div',
    {},
    h(
      'div',
      { class: 's-file-actions' },
      h('button', { class: 'btn', id: 's-get-neversink', disabled: ui.busy, title: 'Download NeverSink\'s filter, the most popular one', onclick: download }, icon(ui.busy ? 'refresh' : 'download', 18), ui.busy ? 'Downloading…' : 'Get NeverSink'),
      h('button', { class: 'btn', id: 's-open-file', disabled: ui.busy, onclick: open }, icon('folder', 18), 'Open file'),
      h('button', { class: 'btn', id: 's-paste-code', disabled: ui.busy, title: 'Open a filter from a friend\'s share code', onclick: paste }, icon('paste', 18), 'Paste code'),
    ),
    grid,
  );
}
