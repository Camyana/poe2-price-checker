/**
 * The Path of Building page (work in progress): the build the Trade market
 * compares with, laid out like Path of Building but drawn as pictures. It
 * opens Simple (pictures, one answer to every "is it better", what to fix
 * first; see overview.ts) and has every tool and number one switch away
 * (Advanced; trade-market/mode.ts). A side panel with the character, then
 * tabs: Items (the
 * equipment screen; a slot opens its item and "find one like it"), Create
 * item (make any gear or change one worn, see item-maker.ts), Skills
 * (each skill as the game's skill panel draws it, its gems swapped, added
 * and set, see gems.ts), Passive tree (the build's passives lit on PoB's tree, see
 * tree-view.ts), Compare an item (a step-by-step guide, then paste),
 * Players like you (what players of the same build run on poe.ninja, tried
 * on this one, see players.ts) and Import build. Everything comes from src/main/trade-market.ts over
 * `window.tradeMarket`, the same as the Trade market page.
 */
import { classArt, classArtCss } from '../../core/class-art';
import { gemQuery, inlineTradeUrl, searchQuery } from '../../core/farming/links';
import { isEditSlot } from '../../core/pob/build-edits';
import { centreAscendancy, passiveChanges, passiveCounts, pickedOption, type PobPassives, type TreeLayout, type TreeNode } from '../../core/pob/tree';
import { groupHits, markWords, searchWords, type PassiveHit, type PassiveHitGroup } from '../../core/pob/tree-search';
import {
  POB_TABS,
  buildJewelRef,
  buildJewelSocket,
  type BuildSource,
  type BuildView,
  type CompareInput,
  type ItemCard,
  type PinInput,
  type PobTab,
  type StashResult,
  type Strictness,
  type TradeMarketBridge,
  type TradeMarketState,
  type TreeEditInput,
  type TreeEditView,
  type TreeResult,
} from '../../shared/trade-market-ipc';
import { buildWizard } from '../trade-market/build-wizard';
import { CompareHost } from '../trade-market/compare-host';
import { activeGem, gemIcon, sheetPanel } from '../trade-market/compare-view';
import { classGlyph, doll, el, glyph, hideTooltip, itemCard, showTooltip, slotName } from '../trade-market/doll';
import { icon, type IconName } from '../trade-market/icons';
import { isSimple, modeSwitch, onMode, paintMode } from '../trade-market/mode';
import { missingText, workingText } from '../trade-market/pob-status';
import { $, button, POB_DOWNLOAD, toast } from '../trade-market/ui';
import { buildChanges, changeCounts, countWords, editDone } from './changes';
import { GemsTab } from './gems';
import { jewelPicture } from './jewel-art';
import { ItemMakerPage } from './item-maker';
import { jewelMakerOpen, openJewelMaker } from './jewel-maker';
import { damageBox, fixList, vitalsBox } from './overview';
import { PlayersPage } from './players';
import { TreeView, type SetFilter, type TreeIcons } from './tree-view';

declare global {
  interface Window {
    tradeMarket: TradeMarketBridge;
  }
}

const api = window.tradeMarket;
/** Compare shows DPS for this many skills at most (main keeps the same limit). */
const PICK_MAX = 6;

let state: TradeMarketState | null = null;
let tab: PobTab = 'items';
/** The slot opened on the Items tab. */
let openSlot: string | undefined;
/** An item waiting for a build to be loaded, to compare once it is. */
let pendingCompare: CompareInput | undefined;
/** What's typed in the paste box, kept across redraws. */
let pasteText = '';
/** What the main area shows, to redraw it only when that changes (typing stays put). */
let mainDrawn = '';

// ---------------------------------------------------------------- compare

const cmp = new CompareHost({
  api,
  box: $('compare'),
  state: () => state,
  apply: (s) => apply(s),
  needsBuild: (input) => {
    pendingCompare = input;
    setTab('import');
    toast('Load your build first: the item is compared with it as soon as it loads.');
  },
  pin: (input) => pin(input),
});

const gemsTab = new GemsTab({ api, state: () => state, apply: (s) => apply(s), pickSkills: (ids) => pickSkills(ids), pickMax: PICK_MAX });
/** The Create item tab, which keeps itself up to date. */
const itemMaker = new ItemMakerPage({
  api,
  state: () => state,
  apply: (s) => apply(s),
  pickSkills: (ids) => pickSkills(ids),
  importBuild: () => setTab('import'),
  makeJewel: () => {
    setTab('tree');
    makeJewel();
  },
  gear: () => setTab('items'),
});
/** The Players like you tab, which keeps itself up to date. */
const playersPage = new PlayersPage({
  api,
  importBuild: () => setTab('import'),
  loadBuild: (url) => {
    // As Refresh does: what was changed here goes on the second click.
    if (state && changeCounts(state.build).all && !refreshAsked) {
      refreshAsked = true;
      renderSide();
      toast('That drops the gems and items you changed here. Press it again to go on.');
      return false;
    }
    refreshAsked = false;
    loadBuild({ kind: 'text', text: url }, true);
    return true;
  },
  findOnTrade: (name, gem) => {
    if (!state) return;
    const query = gem ? gemQuery(name, 'securable') : searchQuery({ name, unique: true }, 'securable');
    api.openMarket(inlineTradeUrl(state.baseUrl, state.realm, state.league, 'search', query));
  },
});

/** What the Players like you tab is worked out from: when it changes, so do its answers. */
function playersState(): string {
  const b = state?.build;
  return JSON.stringify([b?.view?.label, b?.edits?.rev, b?.edits?.working, b?.gems?.key, b?.engine.state, b?.engine.progress, b?.engine.message, b?.skills?.map((s) => s.id)]);
}

async function pin(input: PinInput): Promise<void> {
  const res = await api.pin(input);
  if (!res.ok) {
    toast(res.message);
    return;
  }
  apply(res.state);
  const p = res.state.pins.find((x) => x.id === res.pinned);
  toast(`Pinned ${p?.name ?? p?.base ?? 'it'}. Pins are on the Trade market page, beside History.`);
}

/** Item text as the game or Path of Building copies it. */
function looksLikeItem(text: string): boolean {
  return /^(Item Class:|Rarity:)/m.test(text);
}

/** A jewel's copy text: its class line, or a jewel base on a line of its own (Path of Building's copy has no class). */
function looksLikeJewel(text: string): boolean {
  return /^Item Class:\s*Jewels?\s*$/m.test(text) || /^(?:Time-Lost )?(?:Emerald|Ruby|Sapphire|Diamond)\s*$/m.test(text);
}

function comparePasted(text: string): void {
  if (!text.trim()) {
    toast('Copy an item first (Ctrl+C over it in game), then paste it here.');
    return;
  }
  void cmp.compare({ source: 'text', text });
}

// ---------------------------------------------------------------- tabs

/** The tabs: what each is called in Simple (none: reached from another tab) and Advanced, and its picture. */
const TABS: { id: PobTab; simple?: string; advanced: string; icon: IconName; hint: string }[] = [
  { id: 'items', simple: 'My build', advanced: 'Items', icon: 'build', hint: 'What you wear, and what to fix first' },
  { id: 'make', advanced: 'Create item', icon: 'pen', hint: 'Make or change an item' },
  { id: 'skills', simple: 'Skills', advanced: 'Skills', icon: 'gem', hint: 'Your skills and their gems' },
  { id: 'tree', simple: 'Passives', advanced: 'Passive tree', icon: 'tree', hint: 'Your passive tree' },
  { id: 'compare', simple: 'Try an item', advanced: 'Compare', icon: 'swap', hint: 'Is this item better than mine?' },
  { id: 'players', simple: 'Upgrades', advanced: 'Players like you', icon: 'up', hint: 'What players of your build wear and you don\u2019t' },
  { id: 'import', advanced: 'Import', icon: 'globe', hint: 'Load a build' },
];

function setTab(next: PobTab): void {
  // The comparison lies over the page: another tab is asked for to see that tab.
  if (next !== 'compare') cmp.close();
  tab = next;
  localStorage.setItem('pob-tab', next);
  renderTabs();
  renderMain(true);
}

/** The tab buttons for the mode on show. */
function buildTabs(): void {
  const nav = $('pob-tabs');
  nav.replaceChildren();
  for (const t of TABS) {
    const label = isSimple() ? t.simple : t.advanced;
    if (!label) continue;
    const b = button('', 'pob-tab', () => setTab(t.id), t.hint);
    b.dataset.tab = t.id;
    b.setAttribute('role', 'tab');
    b.append(icon(t.icon), el('span', undefined, label));
    nav.append(b);
  }
}

function renderTabs(): void {
  // With no build there's one thing to do: bring one.
  document.body.classList.toggle('no-build', !state?.build.view);
  // The passive tree, the item creator and Players like you take the whole width: the numbers that matter there are beside them.
  document.body.classList.toggle('tab-wide', tab === 'tree' || tab === 'make' || tab === 'players');
  for (const b of document.querySelectorAll<HTMLButtonElement>('.pob-tab')) {
    // Making an item belongs to My build in Simple, which has no tab for it.
    const on = b.dataset.tab === tab || (isSimple() && tab === 'make' && b.dataset.tab === 'items');
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  const engine = state?.build.engine;
  const chip = $('engine-chip');
  chip.className = `engine-chip ${engine?.state ?? 'missing'}`;
  chip.replaceChildren();
  if (!engine || engine.state === 'missing') {
    chip.append(button('No Path of Building: try again', 'link', () => void api.retryPob().then(apply), engine?.message));
  } else {
    const label = { idle: '', downloading: `downloading ${engine.progress ?? 0}%`, starting: 'reading the build', ready: 'ready', failed: "didn't work" }[engine.state];
    const text = `PoB ${engine.version ?? ''} ${label}`.replace(/\s+/g, ' ');
    chip.append(el('span', 'engine-dot'), text);
    // A dot alone once it's ready (Simple), and in small windows.
    chip.title = engine.message ?? text;
  }
}

// ---------------------------------------------------------------- side panel

/** The character's painting, round, from Path of Building's tree art. */
function portrait(v: BuildView): HTMLElement {
  const box = el('div', 'side-portrait');
  box.append(glyph('body'));
  const art = classArt(v.ascendancy) ?? classArt(v.className);
  if (art) {
    const css = classArtCss(art, 1.3);
    const paint = () => {
      loadedArt.add(art.url);
      box.style.backgroundImage = `url("${art.url}")`;
      box.style.backgroundSize = css.size;
      box.style.backgroundPosition = css.position;
      box.classList.add('painted');
    };
    if (loadedArt.has(art.url)) paint();
    else {
      // Shown once the sheet has loaded (the glyph stands in until then, or if it can't).
      const probe = new Image();
      probe.addEventListener('load', paint);
      probe.src = art.url;
    }
  }
  return box;
}

/** Class art sheets loaded already (the side panel redraws often). */
const loadedArt = new Set<string>();
/** Refresh was clicked with changes in the build: the next click drops them. */
let refreshAsked = false;
/** Simple's side panel shows every number too. */
let allNumbers = false;
/** Simple's "Fix first" shows every note. */
let allFixes = false;

function renderSide(): void {
  const side = $('pob-side');
  const scroll = side.scrollTop;
  side.replaceChildren();
  requestAnimationFrame(() => (side.scrollTop = scroll));
  const b = state?.build;
  const v = b?.view;
  if (!v) {
    const empty = el('div', 'side-empty');
    empty.append(el('div', 'side-empty-mark'), el('b', undefined, b?.waiting ? 'Waiting for poe.ninja' : b?.loading ? 'Loading the build...' : 'No build yet'));
    empty.append(el('p', undefined, b?.waiting ?? 'Bring your character first.'));
    if (!b?.loading) empty.append(button('Import a build', 'btn gold', () => setTab('import')));
    side.append(empty);
    return;
  }
  const simple = isSimple();
  const card = el('div', 'side-card');
  card.append(portrait(v));
  const who = el('div', 'side-who');
  who.append(el('h2', 'side-name', v.ascendancy ?? v.className));
  who.append(el('div', 'side-sub', `Level ${v.level} ${v.ascendancy ? v.className : ''}`.trim()));
  if (!simple) who.append(el('div', 'side-label', v.label));
  else card.title = v.label;
  card.append(who);
  side.append(card);
  const tools = el('div', 'side-tools');
  const changed = changeCounts(b);
  if (v.source) {
    // Loading it again drops the gems and items changed here: said first, done on the second click.
    const sure = changed.all && refreshAsked;
    const refresh = button(
      sure ? 'Drop my changes and update' : simple ? 'Update' : 'Refresh',
      'btn ghost small',
      () => {
        if (changed.all && !refreshAsked) {
          refreshAsked = true;
          renderSide();
          return;
        }
        refreshAsked = false;
        loadBuild(v.source!);
      },
      changed.all
        ? 'Loads the build again as it is there, without what you changed here'
        : v.source.kind === 'text' && v.source.text.includes('poe.ninja/')
          ? 'Opens your character on poe.ninja: press \u201cCopy PoB code\u201d there and it loads as it is now'
          : 'Load it again from where it came from',
    );
    tools.append(refresh);
  }
  tools.append(button('Change build', 'btn ghost small', () => setTab('import')));
  if (!simple) side.append(tools);
  if (changed.all) {
    const words = [changed.gems ? countWords(changed.gems, 'gem change') : '', changed.items ? countWords(changed.items, 'item') + ' changed' : ''].filter(Boolean).join(', ');
    const note = button('', 'side-changed', () => {
      if (!changed.gems) {
        openSlot = undefined;
        setTab('items');
        return;
      }
      setTab('skills');
      gemsTab.showChanges();
    });
    note.append(el('b', undefined, words), el('span', undefined, 'See what your changes do'));
    side.append(note);
  }

  if (simple) {
    const damage = damageBox(b);
    if (damage) side.append(damage);
    side.append(...vitalsBox(v));
  }
  // The main skill, as the game's skill panel draws its gem.
  const main = simple ? undefined : b.skills?.find((s) => s.main);
  if (main) {
    const skill = el('div', 'side-skill');
    skill.append(gemIcon(activeGem(main), 'mid'));
    const t = el('div');
    t.append(el('span', 'side-skill-kicker', 'Main skill'), el('b', undefined, main.name));
    skill.append(t);
    side.append(skill);
  }

  if (simple) {
    side.append(
      button(allNumbers ? 'Hide the numbers' : 'All the numbers', 'side-more', () => {
        allNumbers = !allNumbers;
        renderSide();
      }),
    );
  }
  for (const g of simple && !allNumbers ? [] : v.sheet) {
    const group = el('section', 'stat-group');
    group.append(el('h3', undefined, g.title));
    for (const l of g.lines) {
      const row = el('div', `stat-line${l.tone ? ` tone-${l.tone}` : ''}`);
      row.append(el('span', 'stat-name', l.label));
      const value = el('span', 'stat-value', l.value);
      if (l.note) value.append(el('small', undefined, l.note));
      row.append(value);
      group.append(row);
    }
    side.append(group);
  }
  if (simple) side.append(tools);
  else side.append(el('p', 'side-foot', changed.all ? 'From Path of Building, with your changes.' : 'From Path of Building.'));
}

// ---------------------------------------------------------------- main area

/** What the main area shows: redrawn only when this changes. */
function mainSignature(): string {
  const b = state?.build;
  // The Skills tab redraws what changed by itself.
  if (tab === 'skills' && b?.view && b.gems && b.skills) return 'skills';
  if (tab === 'make' || tab === 'players') return tab;
  return JSON.stringify([
    tab,
    openSlot,
    b?.view?.label,
    b?.view?.slots.length,
    b?.edits?.rev,
    // What the changed items do shows beside them.
    tab === 'items' && changesShown() ? [b?.edits?.working, b?.edits?.sheet, b?.edits?.undo.items] : undefined,
    b?.loading,
    b?.error,
    b?.engine.state,
    tab === 'skills' ? b?.engine.progress : undefined,
    b?.skills?.map((s) => s.id),
    b?.picked,
    state?.pins.map((p) => p.id),
    !!pendingCompare,
    // What to fix first follows the numbers.
    tab === 'items' && isSimple() ? [b?.view?.vitals, allFixes] : undefined,
    b?.view?.passives?.treeVersion,
    tab === 'tree' ? treeStatus(b?.view?.passives?.treeVersion) : '',
  ]);
}

function renderMain(force = false): void {
  const sig = mainSignature();
  if (!force && sig === mainDrawn) return;
  mainDrawn = sig;
  const main = $('pob-main');
  main.replaceChildren();
  hideTooltip();
  gemsTab.hideTip();
  itemMaker.hidden();
  playersPage.hidden();
  const page = el('div', `pob-pane pane-${tab}`);
  if (tab === 'items') page.append(...itemsTab());
  else if (tab === 'make') {
    page.append(itemMaker.root);
    itemMaker.shown();
  } else if (tab === 'skills') page.append(...skillsTab());
  else if (tab === 'tree') page.append(...treeTab());
  else if (tab === 'compare') page.append(...compareTab());
  else if (tab === 'players') page.append(playersPage.root);
  else page.append(...importTab());
  main.append(page);
  if (tab === 'players') playersPage.shown();
}

/** A tab's heading. In Simple its name is lit in the bar already, so only the words are there, when there are any. */
function paneHead(title: string, sub: string, simple = sub): HTMLElement {
  const head = el('header', 'pane-head');
  head.append(el('h2', undefined, title));
  const words = isSimple() ? simple : sub;
  if (words) head.append(el('p', undefined, words));
  return head;
}

/** Shown on a tab that needs a build when there's none. */
function needBuild(what: string): HTMLElement {
  const box = el('div', 'need-build');
  box.append(el('div', 'need-build-mark'));
  box.append(el('b', undefined, 'Load your build first'));
  box.append(el('p', undefined, what));
  box.append(button('Import a build', 'btn gold', () => setTab('import')));
  return box;
}

// Items: the equipment screen, and the item in the slot opened.

/** Whether the Items tab shows what the changed items do. */
const changesShown = (): boolean => !openSlot && !!state?.build.edits && changeCounts(state.build).items > 0;

function itemsTab(): HTMLElement[] {
  const v = state?.build.view;
  if (!v) return [paneHead('Items', 'Your gear on an equipment screen.'), needBuild('Its gear shows here as in game.')];
  const grid = el('div', 'items-grid');
  const left = el('div', 'items-doll');
  left.append(
    doll({
      view: v,
      ...(openSlot ? { target: openSlot, quiet: openSlot } : {}),
      onSlot: (slot) => {
        openSlot = openSlot === slot ? undefined : slot;
        renderMain();
      },
    }),
  );
  grid.append(left);
  const right = el('div', 'items-detail');
  const shown = openSlot ? v.slots.find((s) => s.slot === openSlot) : undefined;
  if (isSimple()) right.append(...simpleDetail(v, shown));
  else if (shown) {
    right.append(el('div', 'detail-kicker', shown.label));
    right.append(itemCard(shown.item, { art: true }));
    right.append(changeActions(shown.slot, true));
    const find = el('div', 'find-box');
    find.append(el('div', 'find-title', `Find a ${shown.label.toLowerCase()} like this on the trade site`));
    for (const [level, label, hint] of FIND_CHOICES) {
      const b = button('', 'find-btn', () => findLike(shown.slot, level), hint);
      b.append(el('b', undefined, label), el('span', undefined, hint));
      find.append(b);
    }
    right.append(find);
  } else if (openSlot && isEditSlot(openSlot)) {
    const hint = el('div', 'detail-hint');
    hint.append(el('b', undefined, `${slotName(openSlot)} is empty`), changeActions(openSlot, false));
    right.append(hint);
  } else if (changesShown()) {
    right.append(el('div', 'detail-kicker', 'What your changes do'));
    right.append(...buildChanges(state!.build, 'items', { api, apply, pickSkills }));
  } else {
    const hint = el('div', 'detail-hint');
    hint.append(glyph('ring'), el('b', undefined, 'Pick a slot'));
    hint.append(el('p', undefined, 'Click an item to change it or find one like it.'));
    hint.append(button('Compare a new item', 'btn ghost small', () => setTab('compare')));
    right.append(hint);
  }
  grid.append(right);
  return isSimple() ? [grid] : [paneHead('Items', `${v.slots.length} items equipped · weapon set ${v.weaponSet} in use`), grid];
}

/** Searches for something like a worn item: how strict, and what that asks for. */
const FIND_CHOICES: [Strictness, string, string][] = [
  ['close', 'Close to it', 'At least 80% of its stats: the cheapest'],
  ['same', 'As good or better', 'Its stats or higher'],
  ['better', 'An upgrade', 'At least 10% better stats'],
];

/** A big button with a picture: something to do next. */
function actionTile(name: IconName, title: string, sub: string, onClick: () => void, cls = ''): HTMLElement {
  const b = button('', `act-tile ${cls}`.trim(), onClick);
  const pic = el('span', 'act-pic');
  pic.append(icon(name));
  const words = el('span', 'act-words');
  words.append(el('b', undefined, title), el('small', undefined, sub));
  b.append(pic, words);
  return b;
}

/** Simple's column beside the equipment screen: the item clicked and what to do with it, else what to fix and where to go. */
function simpleDetail(v: BuildView, shown: BuildView['slots'][number] | undefined): HTMLElement[] {
  const close = () => {
    openSlot = undefined;
    renderMain();
  };
  if (openSlot && (shown || isEditSlot(openSlot))) {
    const slot = openSlot;
    const head = el('div', 'slot-head');
    head.append(el('b', undefined, shown?.label ?? slotName(slot)));
    const x = button('', 'icon-btn', close, 'Close');
    x.setAttribute('aria-label', 'Close');
    x.append(icon('cross'));
    head.append(x);
    const out: HTMLElement[] = [head];
    const acts = el('div', 'slot-acts');
    const make = (work: Promise<void>) => {
      setTab('make');
      void work;
    };
    if (shown) {
      if (isEditSlot(slot)) acts.append(actionTile('pen', 'Change it', 'Try other stats or runes', () => make(itemMaker.edit({ source: 'slot', slot })), 'gold'));
      else {
        acts.append(
          actionTile('pen', 'Try another jewel', 'On the passive tree', () => {
            setTab('tree');
            treeSide = 'jewels';
            if (treeShown) refreshTree();
          }, 'gold'),
        );
      }
      const find = el('div', 'find-row');
      const label = el('span', 'find-row-label');
      label.append(icon('search'), 'Find one like it');
      find.append(label);
      for (const [level, , hint] of FIND_CHOICES) find.append(button({ close: 'Similar', same: 'As good', better: 'Better' }[level], 'btn small', () => findLike(slot, level), hint));
      acts.append(find);
      if (isEditSlot(slot)) acts.append(actionTile('plus', 'Try a different one', 'A unique, or one you make up', () => make(itemMaker.makeFor(slot))));
      if (state?.build.edits?.items[slot] !== undefined) acts.append(actionTile('undo', 'Put mine back', 'The item you came with', () => void itemMaker.takeOff(slot)));
      out.push(acts, itemCard(shown.item));
    } else {
      acts.append(actionTile('plus', 'Try one here', 'Make an item and see what it does', () => make(itemMaker.makeFor(slot)), 'gold'));
      if (state?.build.edits?.items[slot] !== undefined) acts.append(actionTile('undo', 'Put mine back', 'The item you came with', () => void itemMaker.takeOff(slot)));
      out.push(acts);
    }
    return out;
  }
  const out: HTMLElement[] = [];
  if (changesShown()) {
    const box = el('section', 'my-changes');
    box.append(el('h3', undefined, 'Your changes'), ...buildChanges(state!.build, 'items', { api, apply, pickSkills }));
    out.push(box);
  }
  out.push(
    fixList(state!.build, {
      open: (slot) => {
        openSlot = slot;
        renderMain();
      },
      all: allFixes,
      showAll: () => {
        allFixes = true;
        renderMain();
      },
    }),
  );
  const next = el('div', 'next-tiles');
  next.append(
    actionTile('swap', 'Try an item', 'Is it better than yours?', () => setTab('compare')),
    actionTile('up', 'Find upgrades', 'What players like you wear', () => setTab('players')),
  );
  out.push(next, el('p', 'ov-tip', 'Click an item to change it.'));
  return out;
}

/** Changing what's in a slot: edit it, make something new for it, put the build's own item back. */
function changeActions(slot: string, filled: boolean): HTMLElement {
  const row = el('div', 'item-actions');
  if (!isEditSlot(slot)) {
    // A jewel: its own maker, and the sockets on the tree.
    if (filled) row.append(button('Make a jewel', 'btn', () => {
      setTab('tree');
      makeJewel();
    }));
    return row;
  }
  const open = (work: Promise<void>) => {
    setTab('make');
    void work;
  };
  if (filled) row.append(button('Edit this item', 'btn gold', () => open(itemMaker.edit({ source: 'slot', slot })), 'Change its stats, runes, quality and more'));
  row.append(button(filled ? 'Make a new one' : 'Make one for this slot', filled ? 'btn' : 'btn gold', () => open(itemMaker.makeFor(slot))));
  if (state?.build.edits?.items[slot] !== undefined) row.append(button('Put your build\u2019s own back', 'btn ghost', () => void itemMaker.takeOff(slot)));
  return row;
}

function findLike(slot: string, level: Strictness): void {
  toast('Making the search...');
  void api.similar(slot, level).then((res) => {
    if (!res.ok) {
      toast(res.message);
      return;
    }
    api.openMarket(res.url);
  });
}

/** Under "the app has no copy of Path of Building": have it try again, or get PoB itself. */
function missingActions(after?: () => void): HTMLElement {
  const row = el('div', 'pob-notice-actions');
  const again = () =>
    void api.retryPob().then((s) => {
      apply(s);
      after?.();
    });
  row.append(button('Try again', 'btn gold small', again), button('Get Path of Building ↗', 'btn ghost small', () => api.openExternal(POB_DOWNLOAD)));
  return row;
}

// Skills: each skill as the game's skill panel draws it, its gems changed in place (gems.ts).

function skillsTab(): HTMLElement[] {
  const b = state?.build;
  const head = paneHead('Skills', 'Click any gem to swap it or change it.');
  if (!b?.view) return [head, needBuild('Its skills show here with their gems, read by Path of Building.')];
  if (!b.skills || !b.gems) {
    const box = el('div', `pob-notice ${b.engine.state === 'missing' ? 'missing' : b.engine.state === 'failed' ? 'failed' : 'working'}`);
    if (b.engine.state === 'missing') {
      box.append(el('b', undefined, 'Needs Path of Building'));
      box.append(el('p', undefined, missingText(b.engine, 'Your skills and their DPS come from')));
      box.append(missingActions());
    } else if (b.engine.state === 'failed') {
      box.append(el('b', undefined, "Path of Building didn't work"));
      box.append(el('p', undefined, b.engine.message ?? ''));
      box.append(button('Try again', 'btn ghost small', () => void api.retryPob().then(apply)));
    } else box.append(el('span', 'spinner'), workingText(b.engine, 'Path of Building is reading your build...'));
    return [head, box];
  }
  gemsTab.refresh();
  return [head, gemsTab.root];
}

/** Compare, the tree and what the changes do show DPS for these skills. */
function pickSkills(ids: string[]): void {
  state!.build.picked = ids;
  if (tab === 'skills') gemsTab.refresh();
  void api.pickSkills(ids).then((r) => {
    if (r?.ok && cmp.view) cmp.show(r, undefined, true);
  });
}

// Passive tree: Path of Building's tree with the build's passives lit. Click
// passives to take or drop them (Path of Building works out the way and what
// it changes), try jewels from the stash in the sockets.

type TreeEntry = { state: 'loading' } | { state: 'failed'; message: string } | { state: 'ready'; layout: TreeLayout; icons?: TreeIcons & { url: string } };
type TreeSide = 'changes' | 'passives' | 'jewels';
type Attribute = 'str' | 'dex' | 'int';

/** Trees read so far, by TreeData version ("1_0"). */
const trees = new Map<string, TreeEntry>();

/** The tree on show, kept across redraws so where it's moved and zoomed stays. */
interface TreeShown {
  key: string;
  build: BuildView;
  layout: TreeLayout;
  icons: (TreeIcons & { url: string }) | undefined;
  root: HTMLElement;
  stage: HTMLElement;
  view: TreeView;
  counts: HTMLElement;
  side: HTMLElement;
  edit: HTMLElement;
  menu?: HTMLElement;
  /** Redraws the search's list (what's taken changes with the edits). */
  refreshFind?: () => void;
  /** Puts the cursor in the search box (Ctrl+F). */
  focusFind?: () => void;
}
let treeShown: TreeShown | undefined;
let treeFilter: SetFilter = 0;
let treeQuery = '';
/** The passives as edited, from the main process (the build's own until something changes). */
let treeEdit: TreeEditView | undefined;
/** Why editing isn't on (Path of Building missing, or it failed to read the tree). */
let treeEditNote: string | undefined;
let treeSide: TreeSide = isSimple() ? 'changes' : 'passives';
/** New points go to the tree (0) or one weapon set. */
let allocMode: 0 | 1 | 2 = 0;
/** The attribute attribute passives on the way get. */
let attrPick: Attribute = (['str', 'dex', 'int'] as const).find((a) => a === localStorage.getItem('pob-tree-attr')) ?? 'str';
/** Edits sent and not answered yet. */
let treeBusy = 0;
/** What's typed in the jewel paste box. */
let jewelPaste = '';

const KIND_NAMES: Record<TreeNode['kind'], string> = {
  normal: 'Passive',
  notable: 'Notable',
  keystone: 'Keystone',
  jewel: 'Jewel socket',
  attribute: 'Attribute',
  bonus: 'Bonus passive',
  classStart: 'Class start',
  ascendancyStart: 'Ascendancy start',
};
const ATTRIBUTE_LABELS: Record<Attribute, string> = { str: 'Str', dex: 'Dex', int: 'Int' };

function treeStatus(version: string | undefined): string {
  return (version && trees.get(version)?.state) || 'none';
}

function loadTree(version: string): void {
  if (trees.has(version)) return;
  trees.set(version, { state: 'loading' });
  void api.tree(version).then(async (res: TreeResult) => {
    if (!res.ok) {
      trees.set(version, { state: 'failed', message: res.message });
      renderMain();
      return;
    }
    let icons: (TreeIcons & { url: string }) | undefined;
    if (res.atlas) {
      try {
        const url = URL.createObjectURL(new Blob([res.atlas.png as BlobPart], { type: 'image/png' }));
        const image = new Image();
        image.src = url;
        await image.decode();
        icons = { image, url, cell: res.atlas.cell, cols: res.atlas.cols, index: res.atlas.index };
      } catch {
        // Drawn without icons.
      }
    }
    trees.set(version, { state: 'ready', layout: res.layout, ...(icons ? { icons } : {}) });
    renderMain();
  });
}

function treeTab(): HTMLElement[] {
  const v = state?.build.view;
  const head = paneHead('Passive tree', 'Click a passive to take or drop it. Drag to move, scroll to zoom.');
  if (!v) return [head, needBuild('Your passives show here, lit on the whole tree.')];
  const p = v.passives;
  if (!p) {
    const box = el('div', 'pob-notice');
    box.append(el('b', undefined, 'No passive tree in this build'), el('p', undefined, 'The build was saved without its passives. Export it from Path of Building again, or load it from poe.ninja.'));
    return [head, box];
  }
  loadTree(p.treeVersion);
  const t = trees.get(p.treeVersion)!;
  if (t.state === 'loading') {
    const box = el('div', 'pob-notice working');
    box.append(el('span', 'spinner'), ' Reading the passive tree...');
    return [head, box];
  }
  if (t.state === 'failed') {
    const box = el('div', 'pob-notice failed');
    box.append(el('b', undefined, "The passive tree didn't load"), el('p', undefined, t.message));
    box.append(
      button('Try again', 'btn ghost small', () => {
        trees.delete(p.treeVersion);
        renderMain(true);
      }),
    );
    return [head, box];
  }
  const key = JSON.stringify([v.label, v.summary, p]);
  if (treeShown?.key !== key) {
    treeShown?.view.destroy();
    treeEdit = undefined;
    treeEditNote = undefined;
    treeShown = makeTree(key, v, t.layout, t.icons);
    openTreeEdit(treeShown);
  }
  // In Simple the counts sit in the bar over the tree (renderEditBar): the tree gets the room.
  if (isSimple()) return [treeShown.root];
  head.append(treeShown.counts);
  return [head, treeShown.root];
}

/** Asks for the passives as edited so far (and the path preview's hints). */
function openTreeEdit(s: TreeShown): void {
  if (!state || state.build.engine.state === 'missing') {
    treeEditNote = 'missing';
    refreshTree();
    return;
  }
  void api.treeEdit({ op: 'open' }).then((res) => {
    if (treeShown !== s) return;
    if (res.ok) {
      treeEditNote = undefined;
      setTreeEdit(res.view);
      if (res.view.edited) treeSide = 'changes';
    } else {
      treeEditNote = res.message;
      refreshTree();
    }
  });
}

function setTreeEdit(view: TreeEditView): void {
  if (treeEdit && view.seq < treeEdit.seq) return;
  treeEdit = view;
  refreshTree();
}

/** Sends one edit; the tree and the numbers follow when Path of Building answers. */
function sendTreeEdit(input: TreeEditInput): void {
  treeBusy++;
  closeSocketMenu();
  renderEditBar();
  void api.treeEdit(input).then((res) => {
    treeBusy--;
    if (res.ok) {
      if (res.view.message) toast(res.view.message);
      if (res.view.edited && treeSide === 'passives' && !treeEdit?.edited) treeSide = 'changes';
      setTreeEdit(res.view);
    } else {
      toast(res.message);
      renderEditBar();
    }
  });
}

/** The passives on show: as edited, else the build's own. */
function shownPassives(): PobPassives | undefined {
  return treeEdit?.passives ?? treeShown?.build.passives;
}

function canEditTree(): boolean {
  return !!treeEdit && !treeEditNote;
}

/** The build's jewels by socket. */
function buildJewels(v: BuildView): Map<number, ItemCard> {
  const out = new Map<number, ItemCard>();
  for (const s of v.slots) {
    const id = /^Jewel (\d+)$/.exec(s.slot)?.[1];
    if (id && s.group === 'jewel') out.set(Number(id), s.item);
  }
  return out;
}

/** The jewel a socket edit names: a stash jewel by id, or "build:N", the build's jewel from socket N. */
function jewelForRef(id: string, own: Map<number, ItemCard>): ItemCard | undefined {
  if (!id) return undefined;
  const from = buildJewelSocket(id);
  return from !== undefined ? own.get(from) : state?.jewels.find((j) => j.id === id)?.card;
}

/** What's in each socket as edited: the build's jewel, one moved there or put there from the stash (none when emptied). */
function socketJewels(): Map<number, ItemCard> {
  const s = treeShown;
  if (!s) return new Map();
  const own = buildJewels(s.build);
  const out = new Map(own);
  for (const [socket, id] of Object.entries(treeEdit?.jewels ?? {})) {
    const card = jewelForRef(id, own);
    if (card) out.set(Number(socket), card);
    else out.delete(Number(socket));
  }
  return out;
}

/** Where the build's jewel from socket N is now: in its own socket, moved to another, or in none. */
function buildJewelWhere(from: number): 'own' | 'moved' | 'out' {
  const jewels = treeEdit?.jewels ?? {};
  if (jewels[String(from)] === undefined) return 'own';
  return Object.values(jewels).includes(buildJewelRef(from)) ? 'moved' : 'out';
}

/** Everything that follows the edits: the tree's lit passives and preview, the counts, the side and the edit bar. */
function refreshTree(): void {
  const s = treeShown;
  if (!s) return;
  const p = shownPassives()!;
  const jewels = socketJewels();
  const names = new Map([...jewels].map(([id, c]) => [id, c.name ?? c.base] as const));
  const art = new Map([...jewels].flatMap(([id, c]) => (c.icon ? [[id, c.icon] as const] : [])));
  s.view.setBuild({
    passives: p,
    className: s.build.className,
    ...(s.build.ascendancy ? { ascendancy: s.build.ascendancy } : {}),
    jewels: names,
    jewelArt: art,
    ...(treeEdit?.edited ? { base: treeEdit.base } : {}),
    jewelsEdited: new Set(Object.keys(treeEdit?.jewels ?? {}).map(Number)),
  });
  s.view.setHints({
    ...(treeEdit?.next ? { next: treeEdit.next } : {}),
    ...(treeEdit?.depends ? { depends: treeEdit.depends } : {}),
    ...(treeEdit?.promotes ? { promotes: treeEdit.promotes } : {}),
  });
  s.view.setAllocMode(allocMode);
  s.refreshFind?.();
  s.view.setClick(canEditTree() ? onTreeClick : undefined);
  renderTreeCounts(s);
  renderTreeSide(s);
  renderEditBar();
}

function onTreeClick(node: TreeNode, how: 'left' | 'right', at: { x: number; y: number }): void {
  const p = shownPassives();
  if (!p || node.kind === 'classStart' || node.kind === 'ascendancyStart') return;
  const taken = p.nodes.includes(node.id);
  if (how === 'right') {
    if (taken && node.kind === 'attribute') {
      const now = (p.attributes[node.id] ?? 'str') as Attribute;
      const next: Attribute = now === 'str' ? 'dex' : now === 'dex' ? 'int' : 'str';
      sendTreeEdit({ op: 'attribute', node: node.id, attribute: next });
    } else if (taken && node.kind === 'jewel') openSocketMenu(node, at);
    return;
  }
  if (taken && node.kind === 'jewel') openSocketMenu(node, at);
  else if (taken) sendTreeEdit({ op: 'dealloc', node: node.id });
  else if (!treeShown?.view.pathFor(node.id).length) toast("There's no way to that passive from yours.");
  else sendTreeEdit({ op: 'alloc', node: node.id, mode: allocMode, attribute: attrPick });
}

/** "120 of 123 passive points · 8 of 8 ascendancy · 22 + 21 weapon set", with the change when edited. */
function renderTreeCounts(s: TreeShown): void {
  const box = s.counts;
  box.replaceChildren();
  const tile = (n: number, label: string, cls = '', was?: number) => {
    const t = el('span', `tree-count ${cls}`);
    const num = el('b', undefined, String(n));
    if (was !== undefined && was !== n) num.append(el('i', `count-delta ${n > was ? 'up' : 'down'}`, `${n > was ? '+' : '−'}${Math.abs(n - was)}`));
    t.append(num, el('small', undefined, label));
    box.append(t);
  };
  const pts = treeEdit?.points;
  const base = treeEdit?.edited ? treeEdit.basePoints : undefined;
  if (pts) {
    tile(pts.used, `of ${pts.max} passive points`, pts.used > pts.max ? 'over' : '', base?.used);
    tile(pts.ascendancy, `of ${pts.ascendancyMax} ascendancy`, pts.ascendancy > pts.ascendancyMax ? 'over' : '', base?.ascendancy);
    if (isSimple()) return;
    if (pts.weaponSet1 || base?.weaponSet1) tile(pts.weaponSet1, `of ${pts.weaponSetMax} weapon set 1`, 'set1', base?.weaponSet1);
    if (pts.weaponSet2 || base?.weaponSet2) tile(pts.weaponSet2, `of ${pts.weaponSetMax} weapon set 2`, 'set2', base?.weaponSet2);
    return;
  }
  const c = passiveCounts(s.layout, shownPassives()!);
  tile(c.points, 'passive points');
  if (c.ascendancy) tile(c.ascendancy, 'ascendancy');
  if (isSimple()) return;
  if (c.weaponSet1) tile(c.weaponSet1, 'weapon set 1', 'set1');
  if (c.weaponSet2) tile(c.weaponSet2, 'weapon set 2', 'set2');
}

function makeTree(key: string, v: BuildView, tree: TreeLayout, icons: (TreeIcons & { url: string }) | undefined): TreeShown {
  // The ascendancy sits in the middle of the tree, as in game.
  const layout = centreAscendancy(tree, v.ascendancy);
  const root = el('div', 'tree-wrap');
  if (icons) root.style.setProperty('--tree-atlas', `url("${icons.url}")`);
  const stage = el('div', 'tree-stage');
  const canvas = el('canvas', 'tree-canvas');
  const tip = el('div', 'tree-tip');
  tip.hidden = true;
  const view = new TreeView(canvas, layout, icons, (node, at) => treeTip(tip, stage, node, at));
  const counts = el('div', 'tree-counts');
  const side = el('aside', 'tree-side');
  const edit = el('div', 'tree-edit');
  const shown: TreeShown = { key, build: v, layout, icons, root, stage, view, counts, side, edit };
  const p = v.passives!;
  view.setFilter(treeFilter);

  // Tools over the tree: find, which weapon set, fit, the ascendancy.
  const tools = el('div', 'tree-tools');
  const finder = treeFinder(shown);
  const runFind = finder.run;
  tools.append(finder.box);
  if (!isSimple() && (p.weaponSet1.length || p.weaponSet2.length)) {
    const seg = el('div', 'seg tree-sets');
    const opts: [SetFilter, string][] = [
      [0, 'Both sets'],
      [1, 'Weapon set 1'],
      [2, 'Weapon set 2'],
    ];
    for (const [f, label] of opts) {
      const b = button(label, `seg-btn${treeFilter === f ? ' on' : ''}`, () => {
        treeFilter = f;
        view.setFilter(f);
        for (const x of seg.children) x.classList.toggle('on', x === b);
      });
      seg.append(b);
    }
    tools.append(seg);
  }
  tools.append(button(isSimple() ? 'All mine' : 'Fit', 'btn ghost small', () => view.fit(), 'Fit your passives in view'));
  if (v.ascendancy) tools.append(button(v.ascendancy, 'btn ghost small', () => view.showAscendancy(), 'Show your ascendancy'));

  const legend = el('div', 'tree-legend');
  const swatch = (cls: string, label: string) => {
    const s = el('span', 'legend-item');
    s.append(el('i', `legend-dot ${cls}`), label);
    legend.append(s);
  };
  swatch('taken', 'Taken');
  if (p.weaponSet1.length) swatch('set1', 'Weapon set 1 only');
  if (p.weaponSet2.length) swatch('set2', 'Weapon set 2 only');
  swatch('dim', 'Not taken');

  stage.append(canvas, tools, legend, tip);
  const main = el('div', 'tree-main');
  main.append(edit, stage);
  // A click elsewhere, a drag or Escape closes the socket menu.
  stage.addEventListener('pointerdown', (e) => {
    if (shown.menu && !shown.menu.contains(e.target as Node)) closeSocketMenu();
  });
  stage.addEventListener('wheel', () => closeSocketMenu(), { passive: true });
  root.append(main, side);
  // For the app's tests: the tree on show.
  (window as unknown as { pobTree?: TreeView }).pobTree = view;
  requestAnimationFrame(() => {
    view.fit();
    if (treeQuery) runFind();
  });
  // Drawn with the build's own passives until the edits (if any) arrive.
  treeShown = shown;
  refreshTree();
  return shown;
}

/** The edit bar along the tree's foot: where new points go, the attribute picked, undo. */
function renderEditBar(): void {
  const s = treeShown;
  if (!s) return;
  const bar = s.edit;
  bar.replaceChildren();
  if (isSimple()) bar.append(s.counts);
  bar.hidden = !canEditTree() && !isSimple();
  if (!canEditTree()) return;
  const simple = isSimple();
  const seg = <T extends string | number>(label: string, title: string, options: [T, string, string][], current: T, pick: (v: T) => void) => {
    const box = el('div', 'edit-group');
    box.title = title;
    box.append(el('span', 'edit-label', label));
    const g = el('div', 'seg tree-sets');
    for (const [value, text, cls] of options) {
      g.append(
        button(text, `seg-btn ${cls}${value === current ? ' on' : ''}`, () => {
          pick(value);
          renderEditBar();
        }),
      );
    }
    box.append(g);
    bar.append(box);
  };
  if (!simple) seg<0 | 1 | 2>(
    'New points',
    'Where passives you take go: the tree (always on), or weapon set 1 or 2 (only with that set in hand). Keystones and jewel sockets always go on the tree.',
    [
      [0, 'Tree', ''],
      [1, 'Set 1', 'set1'],
      [2, 'Set 2', 'set2'],
    ],
    allocMode,
    (m) => {
      allocMode = m;
      s.view.setAllocMode(m);
    },
  );
  if (!simple) seg<Attribute>(
    'Attributes',
    'The attribute that attribute passives on the way get. Right-click a taken one to switch it.',
    (['str', 'dex', 'int'] as const).map((a) => [a, ATTRIBUTE_LABELS[a], a]),
    attrPick,
    (a) => {
      attrPick = a;
      localStorage.setItem('pob-tree-attr', a);
    },
  );
  const undo = button('↶ Undo', 'btn ghost small', () => sendTreeEdit({ op: 'undo' }), 'Take the last change back');
  undo.disabled = !treeEdit?.undo;
  bar.append(undo);
  if (treeEdit?.edited) bar.append(button('Start again', 'btn ghost small', () => sendTreeEdit({ op: 'reset' }), "Back to your build's own passives and jewels"));
  if (treeBusy > 0) bar.append(el('span', 'spinner'));
}

// The side beside the tree: what the edits change, the passives taken, the jewel stash.

function renderTreeSide(s: TreeShown): void {
  const side = s.side;
  const scrolls = new Map([...side.querySelectorAll<HTMLElement>('[data-scroll]')].map((e) => [e.dataset.scroll!, e.scrollTop] as const));
  side.replaceChildren();
  side.classList.toggle('wide', treeSide === 'changes');
  const tabs = el('div', 'tree-side-tabs');
  tabs.setAttribute('role', 'tablist');
  const edited = treeEdit?.edited ? passiveChanges(treeEdit.base, treeEdit.passives) : undefined;
  const changes = edited ? edited.added.length + edited.removed.length + edited.changed.length + Object.keys(treeEdit!.jewels).length : 0;
  const opts: [TreeSide, string, number][] = [
    ['changes', isSimple() ? 'Try' : 'What changes', changes],
    ['passives', isSimple() ? 'Yours' : 'Passives', 0],
    ['jewels', 'Jewels', state?.jewels.length ?? 0],
  ];
  for (const [id, label, count] of opts) {
    const b = button('', `tree-side-tab${treeSide === id ? ' on' : ''}`, () => {
      treeSide = id;
      renderTreeSide(s);
    });
    b.dataset.side = id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(treeSide === id));
    b.append(el('span', undefined, label));
    if (count) b.append(el('span', 'cmp-tab-count', String(count)));
    tabs.append(b);
  }
  const body = el('div', 'tree-side-body');
  body.dataset.scroll = 'tree-side';
  if (treeSide === 'changes') body.append(...changesPane(s));
  else if (treeSide === 'passives') body.append(treeList(s));
  else body.append(...jewelsPane(s));
  side.append(tabs, body);
  for (const e of side.querySelectorAll<HTMLElement>('[data-scroll]')) {
    const top = scrolls.get(e.dataset.scroll!);
    if (top) e.scrollTop = top;
  }
}

/** What the edits change: passives taken and dropped as pictures, then Path of Building's Offensive / Defensive / Other. */
function changesPane(s: TreeShown): HTMLElement[] {
  if (treeEditNote === 'missing') {
    const box = el('div', 'pob-notice missing');
    box.append(el('b', undefined, 'Needs Path of Building'));
    box.append(el('p', undefined, missingText(state?.build.engine, 'Changing passives and seeing what that does comes from')));
    box.append(missingActions(() => openTreeEdit(s)));
    return [box];
  }
  if (treeEditNote) {
    const box = el('div', 'pob-notice failed');
    box.append(el('b', undefined, "Path of Building didn't read the tree"), el('p', undefined, treeEditNote));
    box.append(button('Try again', 'btn ghost small', () => openTreeEdit(s)));
    return [box];
  }
  if (!treeEdit) {
    const box = el('div', 'pob-notice working');
    box.append(el('span', 'spinner'), ` ${workingText(state?.build.engine, 'Path of Building is reading your tree...')}`);
    return [box];
  }
  if (!treeEdit.edited) return [howToEdit()];
  const out: HTMLElement[] = [];
  const b = state!.build;
  const panel = sheetPanel(treeEdit.sheet, b, {
    onSlot: () => undefined,
    onClose: () => undefined,
    onPickSkills: pickSkills,
    onRetryPob: () => void api.retryPob().then(apply),
    onGetPob: () => api.openExternal(POB_DOWNLOAD),
  });
  // The answer first, then what it's about; Advanced lists the changes above its tabs.
  if (isSimple()) out.push(panel);
  const change = passiveChanges(treeEdit.base, treeEdit.passives);
  const setOf = (p: PobPassives, id: number) => (p.weaponSet1.includes(id) ? 1 : p.weaponSet2.includes(id) ? 2 : 0);
  const moved = change.changed.filter((id) => setOf(treeEdit!.base, id) !== setOf(treeEdit!.passives, id));
  const picks = change.changed.filter((id) => !moved.includes(id));
  const sum = el('div', 'edit-summary');
  const chips = el('div', 'edit-chips');
  if (change.added.length) chips.append(el('span', 'edit-chip up', `+${change.added.length} taken`));
  if (change.removed.length) chips.append(el('span', 'edit-chip down', `−${change.removed.length} dropped`));
  if (moved.length) chips.append(el('span', 'edit-chip', `${moved.length} moved`));
  if (picks.length) chips.append(el('span', 'edit-chip', `${picks.length} switched`));
  const jewelCount = Object.keys(treeEdit.jewels).length;
  if (jewelCount) chips.append(el('span', 'edit-chip jewel', jewelCount === 1 ? '1 socket changed' : `${jewelCount} sockets changed`));
  // Undo and Start again are in the bar above the tree.
  sum.append(chips);
  out.push(sum);
  const byId = new Map(s.layout.nodes.map((n) => [n.id, n]));
  const big = (ids: number[]) => ids.map((id) => byId.get(id)).filter((n): n is TreeNode => !!n && n.kind !== 'normal' && n.kind !== 'attribute' && n.kind !== 'classStart' && n.kind !== 'ascendancyStart');
  const small = (ids: number[]) => ids.filter((id) => {
    const n = byId.get(id);
    return n && (n.kind === 'normal' || n.kind === 'attribute');
  }).length;
  const group = (title: string, cls: string, ids: number[], passives: PobPassives) => {
    if (!ids.length) return;
    const box = el('section', `edit-list ${cls}`);
    box.append(el('h3', undefined, title));
    for (const n of big(ids)) box.append(passiveRow(s, n, passives));
    const rest = small(ids);
    if (rest) box.append(el('div', 'edit-more', `${big(ids).length ? 'and ' : ''}${rest} small passive${rest === 1 ? '' : 's'}`));
    out.push(box);
  };
  group('Taken', 'up', change.added, treeEdit.passives);
  group('Dropped', 'down', change.removed, treeEdit.base);
  for (const set of [0, 1, 2]) group(set ? `Moved to weapon set ${set}` : 'Moved onto the tree', '', moved.filter((id) => setOf(treeEdit!.passives, id) === set), treeEdit.passives);
  group('Switched', '', picks, treeEdit.passives);
  if (jewelCount) {
    const box = el('section', 'edit-list jewel');
    box.append(el('h3', undefined, 'Jewels'));
    const own = buildJewels(s.build);
    for (const [socket, id] of Object.entries(treeEdit.jewels)) {
      const card = jewelForRef(id, own);
      const was = own.get(Number(socket));
      const row = button('', 'tree-row', () => s.view.centreOn(Number(socket)));
      row.append(jewelIcon(card));
      const words = el('span', 'tree-row-words');
      const movedOut = !card && was && buildJewelWhere(Number(socket)) === 'moved';
      words.append(el('b', undefined, card ? (card.name ?? card.base) : 'Emptied'));
      words.append(
        el(
          'small',
          undefined,
          movedOut ? `${was.name ?? was.base} moved to another socket` : was ? `${buildJewelSocket(id) !== undefined ? 'moved here, ' : ''}in place of ${was.name ?? was.base}` : buildJewelSocket(id) !== undefined ? 'moved to an empty socket' : 'in an empty socket',
        ),
      );
      row.append(words);
      box.append(row);
    }
    out.push(box);
  }
  if (!isSimple()) out.push(panel);
  return out;
}

/** Before any change: how to change the tree, as three small pictures. */
function howToEdit(): HTMLElement {
  const box = el('div', 'edit-howto');
  box.append(el('h3', undefined, 'Is another passive better?'));
  const steps: [string, string, string][] = [
    ['take', 'Click a dark one', 'Takes it, and the way to it.'],
    ['drop', 'Click a lit one', 'Drops it.'],
    ['jewel', 'Click a socket', 'Tries a jewel in it.'],
  ];
  for (const [cls, title, text] of steps) {
    const step = el('div', 'howto-step');
    const pic = el('span', `howto-pic ${cls}`);
    for (let i = 0; i < 3; i++) pic.append(el('i'));
    const words = el('div');
    words.append(el('b', undefined, title), el('p', undefined, text));
    step.append(pic, words);
    box.append(step);
  }
  box.append(el('p', 'muted small', 'Just trying: your build stays as it is.'));
  return box;
}

/** A passive as a row of the side lists: its icon and name; a click shows it on the tree. */
function passiveRow(s: TreeShown, n: TreeNode, p: PobPassives, note?: string): HTMLElement {
  const picked = pickedOption(n, p);
  const set = p.weaponSet1.includes(n.id) ? 1 : p.weaponSet2.includes(n.id) ? 2 : 0;
  const row = button('', `tree-row${set ? ` set${set}` : ''}`, () => s.view.centreOn(n.id));
  row.dataset.node = String(n.id);
  const words = el('span', 'tree-row-words');
  words.append(el('b', undefined, n.kind === 'notable' && picked ? `${n.name}: ${picked.name}` : n.name || KIND_NAMES[n.kind]));
  const extra = note ?? (set ? `Weapon set ${set}` : n.ascendancy ? n.ascendancy : undefined);
  if (extra) words.append(el('small', undefined, extra));
  row.append(treeIcon(n, s.icons, picked), words);
  return row;
}

/** The most entries the search's list draws (enough for any useful search; more words narrow it). */
const FIND_LIMIT = 400;

/**
 * The tree's search: a box over the tree that finds passives by name, by what they do and by kind, lights the
 * matches on the tree (the rest dims) and lists every match under the box (passives that read the same, like the
 * many small "Evasion" ones, as one entry with their count). Arrow keys and Enter, or a click, show one on the
 * tree (again: the next of its kind, nearest first); Esc closes the list, then clears the search.
 */
function treeFinder(s: TreeShown): { box: HTMLElement; run: () => void } {
  const box = el('div', 'tree-find-box');
  const find = el('input', 'tree-find');
  find.type = 'search';
  find.placeholder = isSimple() ? 'Find a passive' : 'Find a passive: name, effect or kind (Ctrl+F)';
  find.spellcheck = false;
  find.value = treeQuery;
  const found = el('span', 'tree-found');
  const list = el('div', 'tree-find-list');
  list.hidden = true;
  box.append(find, found, list);
  let hits: PassiveHit[] = [];
  let groups: PassiveHitGroup[] = [];
  let active = -1;
  /** For an entry of several passives: the order a click steps through them (nearest first), and where it is. */
  const steps = new Map<number, { ids: number[]; at: number }>();
  const ids = (g: PassiveHitGroup | undefined) => g?.hits.map((h) => h.node.id) ?? [];

  const tagText = (g: PassiveHitGroup, index: number, p: PobPassives | undefined): { text: string; cls: string } => {
    const n = g.hits[0]!.node;
    const count = g.hits.length;
    const takenIds = p ? g.hits.filter((h) => p.nodes.includes(h.node.id)).map((h) => h.node.id) : [];
    const step = steps.get(index);
    if (count > 1) {
      const text = step ? `${step.at + 1} of ${count}` : takenIds.length ? `${takenIds.length} of ${count} taken` : `\u00d7${count}`;
      return { text, cls: takenIds.length ? ' taken' : '' };
    }
    if (!takenIds.length) return { text: n.ascendancy ?? KIND_NAMES[n.kind], cls: '' };
    const set = p?.weaponSet1.includes(n.id) ? 1 : p?.weaponSet2.includes(n.id) ? 2 : 0;
    return set ? { text: `Set ${set}`, cls: ` set${set}` } : { text: 'Taken', cls: ' taken' };
  };

  const rowFor = (g: PassiveHitGroup, index: number, words: string[], p: PobPassives | undefined): HTMLElement => {
    const hit = g.hits[0]!;
    const n = hit.node;
    const picked = p ? pickedOption(n, p) : undefined;
    const row = el('button', `tree-find-row${index === active ? ' on' : ''}`);
    row.type = 'button';
    row.dataset.node = String(n.id);
    const marked = (cls: string, text: string) => {
      const e = el('span', cls);
      for (const part of markWords(text, words)) e.append(part.hit ? el('mark', undefined, part.text) : document.createTextNode(part.text));
      return e;
    };
    const wordsBox = el('span', 'tree-find-words');
    wordsBox.append(marked('tree-find-name', n.name || KIND_NAMES[n.kind]));
    const line = hit.line ?? n.stats[0];
    if (line) wordsBox.append(marked('tree-find-line', line));
    const tag = tagText(g, index, p);
    row.append(treeIcon(n, s.icons, picked), wordsBox, el('span', `tree-find-tag${tag.cls}`, tag.text));
    row.title = [n.name, ...n.stats].filter(Boolean).join('\n') + (g.hits.length > 1 ? `\n\n${g.hits.length} on the tree: click again for the next one.` : '');
    // Pressing a row keeps the cursor in the box, so the list stays open to pick another.
    row.addEventListener('pointerdown', (e) => e.preventDefault());
    row.addEventListener('click', () => go(index));
    row.addEventListener('mouseenter', () => s.view.setFocus(ids(g)));
    return row;
  };

  const fill = () => {
    const scroll = list.scrollTop;
    list.replaceChildren();
    const words = searchWords(find.value);
    if (!hits.length) {
      list.append(el('p', 'tree-find-none', find.value.trim().length < 2 ? 'Type a name, an effect ("fire damage", "minion"), or a kind ("keystone", "jewel socket").' : 'No passive matches. Try fewer words.'));
      return;
    }
    const p = shownPassives();
    const taken = p ? hits.filter((h) => p.nodes.includes(h.node.id)).length : 0;
    list.append(el('div', 'tree-find-head', `${hits.length} passive${hits.length === 1 ? '' : 's'}${taken ? ` \u00b7 ${taken} taken` : ''}`));
    groups.slice(0, FIND_LIMIT).forEach((g, i) => list.append(rowFor(g, i, words, p)));
    if (groups.length > FIND_LIMIT) list.append(el('p', 'tree-find-none', `The first ${FIND_LIMIT} are listed: add a word to narrow it.`));
    list.scrollTop = scroll;
  };

  const open = (on: boolean) => {
    list.hidden = !on;
    box.classList.toggle('open', on);
    if (on) fill();
    else s.view.setFocus();
  };

  const mark = (index: number) => {
    active = index;
    const rows = list.querySelectorAll<HTMLElement>('.tree-find-row');
    rows.forEach((r, i) => r.classList.toggle('on', i === index));
    const row = rows[index];
    if (row) {
      // Only the list scrolls (scrollIntoView would move the page too).
      if (row.offsetTop < list.scrollTop + 30) list.scrollTop = row.offsetTop - 30;
      else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
    s.view.setFocus(ids(groups[index]));
  };

  /** Shows an entry on the tree: its passive, or the next of its kind (nearest to the view first). */
  const go = (index: number) => {
    const g = groups[index];
    if (!g) return;
    mark(index);
    let id = g.hits[0]!.node.id;
    if (g.hits.length > 1) {
      let step = steps.get(index);
      if (!step) {
        const c = s.view.viewCentre();
        const order = [...g.hits].sort((a, b) => Math.hypot(a.node.x - c.x, a.node.y - c.y) - Math.hypot(b.node.x - c.x, b.node.y - c.y));
        steps.set(index, (step = { ids: order.map((h) => h.node.id), at: 0 }));
      } else step.at = (step.at + 1) % step.ids.length;
      id = step.ids[step.at]!;
      const tag = list.querySelectorAll<HTMLElement>('.tree-find-row')[index]?.querySelector('.tree-find-tag');
      if (tag) tag.textContent = `${step.at + 1} of ${step.ids.length}`;
    }
    s.view.centreOn(id);
  };

  const run = () => {
    treeQuery = find.value;
    hits = s.view.search(find.value);
    groups = groupHits(hits);
    steps.clear();
    active = -1;
    list.scrollTop = 0;
    found.textContent = find.value.trim().length < 2 ? '' : hits.length === 1 ? '1 found' : `${hits.length} found`;
    if (document.activeElement === find) open(true);
  };

  find.addEventListener('input', run);
  find.addEventListener('focus', () => open(true));
  find.addEventListener('blur', () => open(false));
  list.addEventListener('mouseleave', () => s.view.setFocus(ids(groups[active])));
  find.addEventListener('keydown', (e) => {
    const shownCount = Math.min(groups.length, FIND_LIMIT);
    if (e.key === 'ArrowDown' && shownCount) {
      e.preventDefault();
      if (list.hidden) open(true);
      mark((active + 1) % shownCount);
    } else if (e.key === 'ArrowUp' && shownCount) {
      e.preventDefault();
      mark(active <= 0 ? shownCount - 1 : active - 1);
    } else if (e.key === 'Enter' && shownCount) {
      e.preventDefault();
      // Enter shows the one picked (again: the next of its kind).
      go(active >= 0 ? active : 0);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!list.hidden) open(false);
      else if (find.value) {
        find.value = '';
        run();
      } else find.blur();
    }
  });
  s.refreshFind = () => {
    if (!list.hidden) fill();
  };
  s.focusFind = () => {
    find.focus();
    find.select();
  };
  return { box, run };
}

/** The passive's icon from the tree's picture, as a small round tile. */
function treeIcon(node: TreeNode, icons: TreeIcons | undefined, picked = pickedOption(node, shownPassives())): HTMLElement {
  const box = el('span', `tree-icon kind-${node.kind}`);
  const path = picked?.icon ?? node.icon;
  const cell = icons && path ? icons.index[path] : undefined;
  if (icons && cell !== undefined) {
    const size = 30;
    box.style.backgroundSize = `${icons.cols * size}px auto`;
    box.style.backgroundPosition = `-${(cell % icons.cols) * size}px -${Math.floor(cell / icons.cols) * size}px`;
    box.classList.add('has-art');
  }
  return box;
}

/** A jewel's picture: its art when there is some, else a jewel in a diamond. */
function jewelIcon(card: ItemCard | undefined): HTMLElement {
  const box = el('span', 'jewel-icon');
  // Without art of its own, a jewel is drawn as its cut gem.
  const gem = () => (card && jewelPicture(card.base, { name: card.name, unique: card.rarity === 'Unique' })) || glyph('jewel');
  if (card?.icon) {
    const img = el('img');
    img.src = card.icon;
    img.alt = '';
    img.addEventListener('error', () => img.replaceWith(gem()));
    box.append(img);
  } else box.append(gem());
  if (!card) box.classList.add('empty');
  return box;
}

/** The passives taken (as edited): keystones, ascendancy, notables and jewels as rows of pictures; a click shows one on the tree. */
function treeList(s: TreeShown): HTMLElement {
  const p = shownPassives()!;
  const base = treeEdit?.edited ? new Set(treeEdit.base.nodes) : undefined;
  const taken = new Set(p.nodes);
  const jewels = socketJewels();
  const list = el('div', 'tree-list');
  const nodes = s.layout.nodes.filter((n) => taken.has(n.id));
  const section = (title: string, rows: TreeNode[], note?: (n: TreeNode) => string | undefined) => {
    if (!rows.length) return;
    const box = el('section', 'tree-section');
    box.append(el('h3', undefined, `${title} (${rows.length})`));
    for (const n of rows) {
      const row = passiveRow(s, n, p, note?.(n));
      if (base && !base.has(n.id)) row.classList.add('new');
      box.append(row);
    }
    list.append(box);
  };
  const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name);
  section('Keystones', nodes.filter((n) => n.kind === 'keystone').sort(byName));
  section('Ascendancy', nodes.filter((n) => n.ascendancy && (n.kind === 'notable' || n.kind === 'bonus')).sort(byName));
  section('Notables', nodes.filter((n) => !n.ascendancy && (n.kind === 'notable' || n.kind === 'bonus')).sort(byName));
  section(
    'Jewels',
    nodes.filter((n) => n.kind === 'jewel'),
    (n) => {
      const j = jewels.get(n.id);
      return j ? (j.name ?? j.base) : 'Empty socket';
    },
  );
  if (!list.children.length) list.append(el('p', 'tree-empty', 'No notables or keystones taken yet.'));
  return list;
}

/** The jewel stash: jewels kept to try in any socket; the build's own to keep; a paste box. */
function jewelsPane(s: TreeShown): HTMLElement[] {
  const out: HTMLElement[] = [];
  const intro = el('p', 'jewel-intro', 'Keep jewels here, then click a socket on the tree to try one.');
  out.push(intro);
  const make = el('div', 'jewel-make');
  const makeBtn = button('', 'jewel-make-btn', () => makeJewel(), 'Make any jewel (a rare, a magic one or a unique) and keep it in the stash');
  const art = el('span', 'jewel-make-art');
  for (const base of ['Ruby', 'Emerald', 'Sapphire']) {
    const g = jewelPicture(base);
    if (g) art.append(g);
  }
  const words = el('span', 'jewel-make-words');
  words.append(el('b', undefined, 'Make a jewel'), el('small', undefined, 'With the stats you choose'));
  makeBtn.append(art, words);
  make.append(makeBtn);
  out.push(make);
  const paste = el('div', 'jewel-paste');
  const area = el('textarea');
  area.rows = 3;
  area.spellcheck = false;
  area.placeholder = 'Paste a jewel (Ctrl+C over it in game)';
  area.value = jewelPaste;
  area.addEventListener('input', () => (jewelPaste = area.value));
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey) stashText(area.value);
  });
  paste.append(area, button('Keep it', 'btn gold small', () => stashText(area.value)));
  out.push(paste);

  const own = buildJewels(s.build);
  if (own.size) {
    const box = el('section', 'jewel-section');
    box.append(el('h3', undefined, `In your build (${own.size})`));
    for (const [socket, card] of own) {
      const label = s.build.slots.find((x) => x.slot === `Jewel ${socket}`)?.label ?? 'Jewel';
      const where = buildJewelWhere(socket);
      const row = jewelRow(card, where === 'own' ? label : where === 'moved' ? 'Moved to another socket' : 'Not in a socket now');
      if (where === 'moved') row.classList.add('placed');
      row.append(
        button('Keep', 'btn ghost small', () => void api.stashJewel({ source: 'socket', socket }).then((r) => stashDone(r, card)), 'Keep a copy in the stash, to try it in other sockets'),
      );
      row.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).closest('button')) s.view.centreOn(socket);
      });
      box.append(row);
    }
    out.push(box);
  }

  const stash = state?.jewels ?? [];
  const box = el('section', 'jewel-section');
  box.append(el('h3', undefined, `Your stash (${stash.length})`));
  if (!stash.length) box.append(el('p', 'muted small', 'Nothing kept yet.'));
  const placed = new Map<string, number[]>();
  for (const [socket, id] of Object.entries(treeEdit?.jewels ?? {})) if (id) placed.set(id, [...(placed.get(id) ?? []), Number(socket)]);
  for (const j of stash) {
    const where = placed.get(j.id);
    const from = j.from === 'build' ? 'From your build' : j.from === 'trade' ? 'From the Trade market' : j.from === 'made' ? 'Made here' : 'Pasted';
    const row = jewelRow(j.card, where ? (where.length === 1 ? 'In a socket now' : `In ${where.length} sockets now`) : from);
    row.dataset.jewel = j.id;
    if (where) row.classList.add('placed');
    row.append(button('Remove', 'btn ghost small', () => void api.unstashJewel(j.id).then(apply), 'Take it out of the stash'));
    if (where) {
      row.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).closest('button')) s.view.centreOn(where[0]!);
      });
    }
    box.append(row);
  }
  out.push(box);
  return out;
}

/** A jewel as a row: its picture, name and mods (all of them on hover). */
function jewelRow(card: ItemCard, note: string): HTMLElement {
  const row = el('div', 'jewel-row');
  row.append(jewelIcon(card));
  const words = el('div', 'jewel-words');
  words.append(el('b', `rarity-text-${card.rarity.toLowerCase()}`, card.name ?? card.base));
  words.append(el('small', undefined, `${card.name ? `${card.base} · ` : ''}${note}`));
  const mods = el('div', 'jewel-mods');
  for (const m of card.mods.slice(0, 4)) mods.append(el('span', undefined, m.text));
  if (card.mods.length > 4) mods.append(el('span', 'muted', `+${card.mods.length - 4} more`));
  words.append(mods);
  row.append(words);
  row.addEventListener('mousemove', (e) => showTooltip(card, e.clientX, e.clientY));
  row.addEventListener('mouseleave', hideTooltip);
  return row;
}

/** Opens the jewel maker; what it keeps lands in the stash, shown beside the tree. */
function makeJewel(start?: { unique?: string }): void {
  closeSocketMenu();
  hideTooltip();
  openJewelMaker({ api, kept: (r) => stashDone(r) }, start);
}

function stashText(text: string): void {
  if (!text.trim()) {
    toast('Copy a jewel first (Ctrl+C over it in game), then paste it here.');
    return;
  }
  void api.stashJewel({ source: 'text', text }).then((r) => {
    if (r.ok) jewelPaste = '';
    stashDone(r);
  });
}

function stashDone(r: StashResult, card?: ItemCard): void {
  if (!r.ok) {
    toast(r.message);
    return;
  }
  const j = r.state.jewels.find((x) => x.id === r.id);
  const name = j?.card.name ?? j?.card.base ?? card?.name ?? 'it';
  toast(`${name} is in your jewel stash: click a socket on the tree to try it.`);
  treeSide = 'jewels';
  apply(r.state);
}

/** Picks what goes in a taken socket: a jewel from the stash, the build's own back, nothing; or drops the socket. */
function openSocketMenu(node: TreeNode, at: { x: number; y: number }): void {
  const s = treeShown;
  if (!s) return;
  closeSocketMenu();
  const menu = el('div', 'socket-menu');
  menu.dataset.socket = String(node.id);
  const now = socketJewels().get(node.id);
  const own = buildJewels(s.build).get(node.id);
  const placed = treeEdit?.jewels[String(node.id)];
  menu.append(el('div', 'sm-title', 'Jewel socket'));
  const nowRow = el('div', 'sm-now');
  nowRow.append(jewelIcon(now), el('span', undefined, now ? `${now.name ?? now.base}` : 'Empty'));
  menu.append(nowRow);
  const list = el('div', 'sm-list');
  const option = (card: ItemCard | undefined, label: string, note: string, on: boolean, pick: () => void) => {
    const b = button('', `sm-option${on ? ' on' : ''}`, pick);
    b.append(jewelIcon(card));
    const words = el('span', 'tree-row-words');
    words.append(el('b', undefined, label), el('small', undefined, note));
    b.append(words);
    list.append(b);
  };
  const socket = node.id;
  if (own && placed !== undefined) {
    option(own, own.name ?? own.base, buildJewelWhere(socket) === 'moved' ? 'Back from where it moved' : "Your build's own", false, () => sendTreeEdit({ op: 'jewel', socket, jewel: null }));
  }
  // The build's other jewels can move here: ones out of a socket first, then ones still in one (that socket empties).
  const others = [...buildJewels(s.build)].filter(([from]) => from !== socket && placed !== buildJewelRef(from));
  const rank = (from: number) => (buildJewelWhere(from) === 'out' ? 0 : 1);
  for (const [from, card] of others.sort((a, b) => rank(a[0]) - rank(b[0]))) {
    const where = buildJewelWhere(from);
    option(card, card.name ?? card.base, where === 'out' ? "Your build's, not in a socket" : 'Moves here from its socket', false, () => sendTreeEdit({ op: 'jewel', socket, jewel: buildJewelRef(from) }));
  }
  for (const j of state?.jewels ?? []) {
    option(j.card, j.card.name ?? j.card.base, placed === j.id ? 'In it now' : j.card.mods[0]?.text ?? j.card.base, placed === j.id, () => sendTreeEdit({ op: 'jewel', socket, jewel: j.id }));
  }
  // (An emptied socket already offers the build's own jewel back at the top.)
  if (now) option(undefined, 'Leave it empty', 'See what the jewel is worth', false, () => sendTreeEdit({ op: 'jewel', socket, jewel: '' }));
  menu.append(list);
  if (!state?.jewels.length) menu.append(el('p', 'sm-hint', 'Your jewel stash is empty: keep jewels under Jewels, beside the tree, or make one.'));
  const foot = el('div', 'sm-foot');
  foot.append(button('Make a jewel…', 'btn ghost small', () => makeJewel(), 'Make a jewel for the stash, then put it in this socket'));
  if (own && placed === undefined) foot.append(button('Keep it in the stash', 'btn ghost small', () => void api.stashJewel({ source: 'socket', socket }).then((r) => {
    closeSocketMenu();
    stashDone(r, own);
  })));
  const drops = s.view.dropsWith(socket).length;
  foot.append(button(drops > 1 ? `Drop the socket (and ${drops - 1} more)` : 'Drop the socket', 'btn ghost small danger', () => sendTreeEdit({ op: 'dealloc', node: socket })));
  menu.append(foot);
  s.stage.append(menu);
  s.menu = menu;
  // Beside the socket, kept inside the tree.
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(s.stage.clientWidth - w - 8, at.x + 14))}px`;
  menu.style.top = `${Math.max(8, Math.min(s.stage.clientHeight - h - 8, at.y - 20))}px`;
}

function closeSocketMenu(): void {
  const s = treeShown;
  if (!s?.menu) return;
  s.menu.remove();
  delete s.menu;
}

/** What a passive does, beside the pointer, with what a click on it would do. */
function treeTip(tip: HTMLElement, stage: HTMLElement, node: TreeNode | undefined, at: { x: number; y: number }): void {
  const p = shownPassives();
  if (!node || !p) {
    tip.hidden = true;
    return;
  }
  const picked = pickedOption(node, p);
  tip.replaceChildren();
  tip.className = `tree-tip kind-${node.kind}`;
  tip.append(el('div', 'tt-name', node.kind === 'attribute' && picked ? picked.name : node.name || KIND_NAMES[node.kind]));
  const sub = [KIND_NAMES[node.kind], node.ascendancy].filter(Boolean).join(' · ');
  const tags = el('div', 'tt-tags');
  tags.append(el('span', 'tt-sub', sub));
  const base = treeEdit?.edited ? treeEdit.base : undefined;
  if (p.weaponSet1.includes(node.id)) tags.append(el('span', 'tt-tag set1', 'Weapon set 1'));
  else if (p.weaponSet2.includes(node.id)) tags.append(el('span', 'tt-tag set2', 'Weapon set 2'));
  else if (p.nodes.includes(node.id)) tags.append(el('span', 'tt-tag taken', 'Taken'));
  if (base && p.nodes.includes(node.id) && !base.nodes.includes(node.id)) tags.append(el('span', 'tt-tag new', 'New'));
  if (base && !p.nodes.includes(node.id) && base.nodes.includes(node.id)) tags.append(el('span', 'tt-tag gone', 'Dropped'));
  tip.append(tags);
  if (picked && node.kind !== 'attribute') tip.append(el('div', 'tt-picked', `Picked: ${picked.name}`));
  const stats = picked?.stats.length ? picked.stats : node.stats;
  if (stats.length) {
    const box = el('div', 'tt-stats');
    for (const line of stats) for (const part of line.split('\n')) box.append(el('div', undefined, part));
    tip.append(box);
  }
  if (node.kind === 'jewel') {
    const j = socketJewels().get(node.id);
    tip.append(el('div', 'tt-jewel', j ? `${j.name ?? j.base}${j.name ? ` (${j.base})` : ''}` : 'Empty socket'));
    for (const m of j?.mods ?? []) tip.append(el('div', 'tt-mod', m.text));
  }
  if (node.flavour) tip.append(el('div', 'tt-flavour', node.flavour));
  const action = treeAction(node, p);
  if (action) tip.append(el('div', `tt-action ${action.kind}`, action.text));
  tip.hidden = false;
  // Beside the pointer, kept inside the tree.
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const x = at.x + 18 + w > stage.clientWidth ? at.x - 18 - w : at.x + 18;
  const y = Math.max(8, Math.min(stage.clientHeight - h - 8, at.y - 12));
  tip.style.left = `${Math.max(8, x)}px`;
  tip.style.top = `${y}px`;
}

/** What a click on a passive would do, for its tooltip. */
function treeAction(node: TreeNode, p: PobPassives): { kind: 'take' | 'drop' | 'none'; text: string } | undefined {
  const view = treeShown?.view;
  if (!view || !canEditTree() || node.kind === 'classStart' || node.kind === 'ascendancyStart') return undefined;
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  if (p.nodes.includes(node.id)) {
    const drops = view.dropsWith(node.id).length;
    if (node.kind === 'jewel') return { kind: 'drop', text: 'Click to pick its jewel, or drop it' };
    const text = drops > 1 ? `Click to drop it and ${plural(drops - 1, 'more passive')}` : 'Click to drop it';
    return { kind: 'drop', text: node.kind === 'attribute' ? `${text} · right-click to switch attribute` : text };
  }
  const path = view.pathFor(node.id);
  if (!path.length) return { kind: 'none', text: 'No way to it from your passives' };
  const where = allocMode && node.kind !== 'keystone' && node.kind !== 'jewel' && !node.ascendancy ? ` (weapon set ${allocMode})` : '';
  const moved = view.movedFor(node.id).length;
  // Path of Building moves weapon set passives on the way onto the tree: they cost tree points then.
  const also = moved ? `, and moves ${plural(moved, 'weapon set passive')} onto the tree` : '';
  return { kind: 'take', text: `Click to take: ${plural(path.length, 'point')}${where}${also}` };
}

// Compare an item: three illustrated steps, then the paste box and pins.

/** A made-up ring for the guide's first picture. */
const SAMPLE: ItemCard = {
  rarity: 'Rare',
  name: 'Storm Coil',
  base: 'Sapphire Ring',
  itemClass: 'Rings',
  properties: [],
  requirements: 'Level 40',
  itemLevel: 74,
  mods: [
    { text: '+24% to Cold Resistance', source: 'implicit' },
    { text: '+62 to maximum Life', source: 'explicit' },
    { text: '+38% to Fire Resistance', source: 'explicit' },
    { text: 'Adds 4 to 9 Lightning damage to Attacks', source: 'explicit' },
  ],
  flags: [],
};

function keys(...names: string[]): HTMLElement {
  const box = el('span', 'keys');
  names.forEach((k, i) => {
    if (i) box.append(el('span', 'key-plus', '+'));
    box.append(el('kbd', undefined, k));
  });
  return box;
}

function tutorialStep(n: number, title: string, text: string, picture: HTMLElement): HTMLElement {
  const step = el('li', 'tut-step');
  const pic = el('div', 'tut-pic');
  pic.append(picture);
  step.append(pic);
  const words = el('div', 'tut-words');
  const h = el('h3');
  h.append(el('span', 'wiz-num', String(n)), title);
  words.append(h, el('p', undefined, text));
  step.append(words);
  return step;
}

function copyPicture(): HTMLElement {
  const box = el('div', 'pic-copy');
  const card = itemCard(SAMPLE);
  card.classList.add('pic-card');
  box.append(card, el('span', 'pic-cursor'), keys('Ctrl', 'C'));
  return box;
}

function pastePicture(): HTMLElement {
  const box = el('div', 'pic-paste');
  const sheet = el('div', 'pic-sheet');
  for (let i = 0; i < 5; i++) sheet.append(el('span', `pic-line l${i}`));
  box.append(sheet, keys('Ctrl', 'V'));
  return box;
}

function changePicture(): HTMLElement {
  const box = el('div', 'pic-change');
  const mini = el('div', 'pic-doll');
  for (const [cls, kind] of [
    ['helm', 'helmet'],
    ['body', 'body'],
    ['ring lit', 'ring'],
    ['ring', 'ring'],
    ['amulet', 'amulet'],
  ] as const) {
    const cell = el('span', `pic-slot ${cls}`);
    cell.append(glyph(kind));
    mini.append(cell);
  }
  box.append(mini);
  const pills = el('div', 'pic-pills');
  pills.append(el('span', 'pic-pill up', 'Better for you'), el('span', 'pic-pill up', '+12% damage'), el('span', 'pic-pill down', '−3% toughness'));
  box.append(pills);
  return box;
}

function compareTab(): HTMLElement[] {
  const head = paneHead(isSimple() ? 'Is it better than mine?' : 'Compare an item', 'See what any item would change on your character.', '');
  const out: HTMLElement[] = [head];
  if (!state?.build.view) {
    const note = el('div', 'pending-note');
    note.append('No build loaded yet. Paste an item anyway: it waits for your build. ');
    note.append(button('Import a build', 'link', () => setTab('import')));
    out.push(note);
  }
  const steps = el('ol', 'tut-steps');
  steps.append(
    tutorialStep(1, 'Copy it in game', 'Point at any item, press Ctrl+C.', copyPicture()),
    tutorialStep(2, 'Paste it here', 'Press Ctrl+V anywhere on this page.', pastePicture()),
    tutorialStep(3, 'See if it\u2019s better', 'Damage and toughness, before and after.', changePicture()),
  );
  out.push(steps);

  const zone = el('div', 'paste-zone');
  const area = el('textarea');
  area.id = 'paste-text';
  area.rows = 6;
  area.spellcheck = false;
  area.placeholder = 'Item Class: Rings\nRarity: Rare\nStorm Coil\nSapphire Ring\n...';
  area.value = pasteText;
  area.addEventListener('input', () => (pasteText = area.value));
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey) comparePasted(area.value);
  });
  const row = el('div', 'paste-actions');
  row.append(...(isSimple() ? [] : [el('span', 'muted small', 'Ctrl+Enter compares too.')]), button('Compare', 'btn gold', () => comparePasted(area.value)));
  zone.append(area, row);
  // One press of a button does it when the clipboard can be read; Ctrl+V always works.
  if (isSimple()) {
    const big = button('', 'paste-big', () => void pasteFromClipboard(), 'Reads the item you copied');
    big.append(icon('paste'), el('b', undefined, 'Paste my item'), keys('Ctrl', 'V'));
    out.push(big);
  } else out.push(zone);

  const pins = state?.pins ?? [];
  if (pins.length) {
    const box = el('section', 'pin-strip');
    box.append(el('h3', undefined, 'Or one you pinned'));
    const list = el('div', 'pin-tiles');
    for (const p of pins.slice(0, 12)) {
      const tile = button('', 'pin-tile', () => void cmp.compare({ source: 'pin', id: p.id }), 'Compare it with your build');
      const art = el('span', 'pin-tile-art');
      if (p.card.icon) {
        const img = el('img');
        img.src = p.card.icon;
        img.alt = '';
        img.addEventListener('error', () => img.replaceWith(glyph(classGlyph(p.card.itemClass))));
        art.append(img);
      } else art.append(glyph(classGlyph(p.card.itemClass)));
      const words = el('span', 'pin-tile-words');
      words.append(el('b', `rarity-text-${p.card.rarity.toLowerCase()}`, p.name ?? p.base));
      words.append(el('span', undefined, [p.price, p.from ? `from ${p.from}` : ''].filter(Boolean).join(' · ') || p.base));
      tile.append(art, words);
      tile.addEventListener('mousemove', (e) => showTooltip(p.card, e.clientX, e.clientY, p.price ? `Listed for ${p.price}` : undefined));
      tile.addEventListener('mouseleave', hideTooltip);
      list.append(tile);
    }
    box.append(list);
    out.push(box);
  }
  return out;
}

/** The item copied in game, read from the clipboard at a press of the button. */
async function pasteFromClipboard(): Promise<void> {
  const text = await navigator.clipboard.readText().catch(() => '');
  if (looksLikeItem(text)) comparePasted(text);
  else toast('No item copied yet: point at one in game and press Ctrl+C.');
}

// Import build: the same steps as the Trade market's, with the build on show above them.

function importTab(): HTMLElement[] {
  const b = state?.build;
  const out: HTMLElement[] = [paneHead(b?.view ? 'Change build' : 'Bring your character', '')];
  if (pendingCompare) out.push(el('div', 'pending-note', 'Load your build: the item you pasted is next.'));
  if (b?.loading) {
    const loading = el('div', 'build-loading');
    loading.append(el('span', 'spinner big'), el('span', undefined, b.waiting ?? 'Loading the build...'));
    out.push(loading);
    return out;
  }
  if (b?.error) out.push(el('div', 'error-box', b.error));
  out.push(
    buildWizard({
      api,
      onLoad: (source) => loadBuild(source),
    }),
  );
  return out;
}

/** `stay`: the tab on show stays, for one that works the new build out itself. */
function loadBuild(source: BuildSource, stay = false): void {
  void api.loadBuild(source).then((s) => {
    apply(s);
    if (s.build.error) {
      // The Import build tab shows it itself.
      if (tab !== 'import') toast(s.build.error);
      return;
    }
    if (!s.build.view) return;
    openSlot = undefined;
    if (stay) {
      toast(`Loaded ${s.build.view.summary}.`);
      return;
    }
    if (pendingCompare) {
      const input = pendingCompare;
      pendingCompare = undefined;
      setTab('compare');
      void cmp.compare(input);
    } else {
      setTab('items');
      toast(`Loaded ${s.build.view.summary}.`);
    }
  });
  // The main process says it's loading through an update; show it at once too.
  if (state) {
    state.build = { ...state.build, loading: true };
    delete state.build.error;
    renderSide();
    renderMain();
  }
}

// ---------------------------------------------------------------- state

function apply(next: TradeMarketState): void {
  // An older state that arrived late (an update overtaken by a call's answer) is dropped.
  if (state && next.stamp < state.stamp) return;
  state = next;
  renderTabs();
  renderSide();
  renderMain();
  if (tab === 'make') itemMaker.stateChanged();
  if (tab === 'players') playersPage.stateChanged(playersState());
  // The jewel stash and the skills picked show beside the tree.
  if (tab === 'tree' && treeShown) refreshTree();
  if (tab === 'skills') gemsTab.refresh();
  cmp.stateChanged();
}

function wire(): void {
  paintMode();
  buildTabs();
  $('mode-slot').append(modeSwitch());
  onMode(() => {
    buildTabs();
    renderTabs();
    renderSide();
    // The tabs that keep themselves draw again in the new mode.
    itemMaker.modeChanged();
    playersPage.modeChanged();
    gemsTab.modeChanged();
    if (treeShown) {
      treeShown.view.destroy();
      treeShown = undefined;
    }
    renderMain(true);
    cmp.draw(true);
  });
  $('open-market').addEventListener('click', () => api.openMarket(''));
  // Ctrl+V anywhere on the page (but in a text box) compares the item copied.
  document.addEventListener('paste', (e) => {
    const target = e.target as HTMLElement | null;
    if (jewelMakerOpen() || (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'))) return;
    const text = e.clipboardData?.getData('text') ?? '';
    if (!looksLikeItem(text)) {
      if (tab === 'compare') toast("That isn't an item: copy one in game with Ctrl+C over it.");
      return;
    }
    e.preventDefault();
    // On the passive tree a jewel goes in the jewel stash, to try in the sockets.
    if (tab === 'tree' && looksLikeJewel(text)) {
      stashText(text);
      return;
    }
    // On the Create item tab it opens to be changed.
    if (tab === 'make') {
      void itemMaker.edit({ source: 'text', text });
      return;
    }
    pasteText = text;
    comparePasted(text);
  });
  document.addEventListener('keydown', (e) => {
    // Ctrl+F on the tree goes to its search box.
    if (tab === 'tree' && e.ctrlKey && e.key.toLowerCase() === 'f' && treeShown?.focusFind && !jewelMakerOpen()) {
      e.preventDefault();
      treeShown.focusFind();
    } else if (e.key === 'Escape' && treeShown?.menu) closeSocketMenu();
    else if (e.key === 'Escape' && cmp.open) cmp.close();
    // Ctrl+Z on the tree takes the last change back.
    else if (tab === 'tree' && e.ctrlKey && e.key.toLowerCase() === 'z' && treeEdit?.undo && !(e.target as HTMLElement | null)?.closest('input, textarea')) {
      e.preventDefault();
      sendTreeEdit({ op: 'undo' });
    } else if (tab === 'make' && e.ctrlKey && e.key.toLowerCase() === 'z' && !jewelMakerOpen() && !(e.target as HTMLElement | null)?.closest('input:not([type="range"]):not([type="number"]), textarea')) {
      if (itemMaker.undoLast()) e.preventDefault();
    }
    // On the Items tab, the last item put on or taken off.
    else if (tab === 'items' && e.ctrlKey && e.key.toLowerCase() === 'z' && state?.build.edits?.undo.items) {
      e.preventDefault();
      void api.undoBuildEdit('items').then((r) => editDone(r, apply));
    }
    // The same on the Skills tab, for its gems; Escape closes the gem open.
    else if (tab === 'skills' && e.ctrlKey && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement | null)?.closest('input:not([type=range]):not([type=checkbox]), textarea')) {
      e.preventDefault();
      gemsTab.undo();
    } else if (tab === 'skills' && e.key === 'Escape') gemsTab.close();
  });
  api.onUpdate(apply);
  api.onTreeUpdate(setTreeEdit);
  api.onPobTab(setTab);
}

async function start(): Promise<void> {
  wire();
  const first = await api.load();
  const saved = localStorage.getItem('pob-tab') as PobTab | null;
  tab = !first.build.view && !first.build.loading ? 'import' : saved && POB_TABS.includes(saved) ? saved : 'items';
  apply(first);
}

void start();
