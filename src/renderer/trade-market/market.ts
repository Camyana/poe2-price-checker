/**
 * The Trade market page (work in progress): pathofexile.com's trade site in
 * a <webview>, with the app's extras around it: the history of searches
 * run on it (and ones sent in through the app's inbox), saved searches and
 * pinned listings (side panel), a Path of Building build as an
 * equipment screen (drawer), and Compare (each listing's "Compare with
 * build" button, or a pinned item) against the item it would replace.
 * Pasting an item to compare is on the Path of Building page (renderer/pob).
 * Everything comes from src/main/trade-market.ts over `window.tradeMarket`.
 */
import type { WebviewTag } from 'electron';
import {
  COMPARE_MESSAGE,
  PIN_MESSAGE,
  type BuildSource,
  type CompareInput,
  type InboxNews,
  type PinInput,
  type PinView,
  type SavedSearchView,
  type Strictness,
  type TradeMarketBridge,
  type TradeMarketState,
  type TradeRecordView,
} from '../../shared/trade-market-ipc';
import { buildWizard } from './build-wizard';
import { CompareHost } from './compare-host';
import { classGlyph, doll, el, glyph, hideTooltip, itemCard, showTooltip } from './doll';
import { onMode } from './mode';
import { $, ago, button, toast } from './ui';

declare global {
  interface Window {
    tradeMarket: TradeMarketBridge;
  }
}

const api = window.tradeMarket;

let state: TradeMarketState | null = null;
let view: WebviewTag | null = null;
/** An address to show once the trade view exists. */
let pendingUrl: string | undefined;
type SideTab = 'history' | 'saved' | 'pins';
let sideTab: SideTab = 'history';
let sideFilter = '';
let drawerOpen = false;
/** The build slot opened on the equipment screen. */
let openSlot: string | undefined;

/** A compare waiting for a build to be loaded. */
let pendingCompare: CompareInput | undefined;
/** Saved search being renamed, and one asked "delete?". */
let renaming: string | undefined;
let confirmDelete: string | undefined;
let confirmClear = false;

// ---------------------------------------------------------------- small things

function listed(total: number | undefined): string {
  return total === undefined ? '' : total >= 10000 ? '10,000+ listed' : `${total.toLocaleString('en-GB')} listed`;
}

// ---------------------------------------------------------------- the trade view

/** The trade view has loaded once (its methods work from then on). */
let viewReady = false;

function go(url: string): void {
  if (view && viewReady) void view.loadURL(url).catch(() => undefined);
  else pendingUrl = url;
}

function createView(url: string): void {
  const wv = document.createElement('webview') as WebviewTag;
  wv.className = 'trade-view';
  wv.setAttribute('partition', 'persist:pathofexile');
  wv.setAttribute('src', url);
  wv.addEventListener('ipc-message', (e) => {
    const id = e.args[0];
    if (e.channel === COMPARE_MESSAGE && typeof id === 'string') void compare({ source: 'listing', id });
    if (e.channel === PIN_MESSAGE && typeof id === 'string') void pin({ source: 'listing', id });
  });
  const nav = () => {
    try {
      $<HTMLButtonElement>('back').disabled = !wv.canGoBack();
      $<HTMLButtonElement>('forward').disabled = !wv.canGoForward();
    } catch {
      // Not ready yet.
    }
  };
  // An address asked for before the view could take it goes in once it can.
  wv.addEventListener('dom-ready', () => {
    if (viewReady) return;
    viewReady = true;
    const next = pendingUrl;
    pendingUrl = undefined;
    if (next) void wv.loadURL(next).catch(() => undefined);
  });
  wv.addEventListener('did-navigate', nav);
  wv.addEventListener('did-navigate-in-page', nav);
  wv.addEventListener('did-start-loading', () => ($('loading-bar').hidden = false));
  wv.addEventListener('did-stop-loading', () => ($('loading-bar').hidden = true));
  wv.addEventListener('did-fail-load', (e) => {
    // -3 is a load the page itself stopped (a new address took over).
    if (e.isMainFrame && e.errorCode !== -3) showWarning(`The trade site didn't load (${e.errorDescription || e.errorCode}). Check your connection, then Reload.`);
  });
  wv.addEventListener('did-finish-load', () => showWarning(state?.warning));
  $('stage').append(wv);
  view = wv;
}

function showWarning(text: string | undefined): void {
  const w = $('warning');
  w.hidden = !text;
  w.textContent = text ?? '';
}

// ---------------------------------------------------------------- header

function renderCurrent(): void {
  const box = $('current');
  box.replaceChildren();
  const current = state?.current;
  if (!current) {
    box.append(el('span', 'current-empty', 'Search below to start'));
    return;
  }
  const text = el('div', 'current-text');
  const title = el('div', 'current-title');
  title.append(el('span', `kind-dot ${current.kind}`), current.title);
  text.append(title);
  const details = [current.league, ...current.details.slice(0, 3)];
  text.append(el('div', 'current-details', details.join(' · ')));
  box.append(text);
  if (current.total !== undefined) box.append(el('span', 'current-total', listed(current.total)));
  if (current.savedId) {
    box.append(button('★ Saved', 'btn small saved-on', () => switchTab('saved', true), 'In your saved searches'));
  } else {
    box.append(
      button('☆ Save search', 'btn gold small', () => {
        void api.save().then((s) => {
          apply(s);
          const saved = s.saved.find((x) => x.id === s.current?.savedId);
          toast(saved ? `Saved as "${saved.name}". Rename it under Saved.` : 'Saved.');
        });
      }, 'Keep this search to run again or check for new listings'),
    );
  }
}

function renderBuildButton(): void {
  const b = state?.build;
  const text = $('build-btn-text');
  const btn = $('open-build');
  btn.classList.toggle('loaded', !!b?.view);
  text.textContent = b?.loading ? 'Loading build...' : b?.view ? `${b.view.ascendancy ?? b.view.className} ${b.view.level}` : 'Add your build';
  btn.title = b?.view ? `Your build: ${b.view.summary} (${b.view.label})` : 'Add your build to see if an item is better than yours';
}

// ---------------------------------------------------------------- history and saved searches

function switchTab(tab: SideTab, open = false): void {
  sideTab = tab;
  if (open) setSide(true);
  renderSide();
}

function setSide(open: boolean): void {
  $('side').hidden = !open;
  $('toggle-side').setAttribute('aria-pressed', String(open));
  localStorage.setItem('tm-side', open ? '1' : '0');
}

function matches(texts: string[]): boolean {
  if (!sideFilter) return true;
  const hay = texts.join(' ').toLowerCase();
  return sideFilter
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}

function renderSide(): void {
  if (!state) return;
  $('tab-history').classList.toggle('active', sideTab === 'history');
  $('tab-history').setAttribute('aria-selected', String(sideTab === 'history'));
  $('tab-saved').classList.toggle('active', sideTab === 'saved');
  $('tab-saved').setAttribute('aria-selected', String(sideTab === 'saved'));
  $('tab-pins').classList.toggle('active', sideTab === 'pins');
  $('tab-pins').setAttribute('aria-selected', String(sideTab === 'pins'));
  $('saved-count').textContent = state.saved.length ? String(state.saved.length) : '';
  $('pins-count').textContent = state.pins.length ? String(state.pins.length) : '';
  renderBadges();
  const list = $('side-list');
  const foot = $('side-foot');
  // Redrawing mustn't lose what's being typed (the filter, a new name).
  const active = document.activeElement;
  const typing = active instanceof HTMLInputElement && list.contains(active) ? active.className : undefined;
  const renameText = list.querySelector<HTMLInputElement>('input.rename')?.value;
  // A pin's tooltip goes with the row it was shown for.
  if (list.querySelector('.pin-body')) hideTooltip();
  list.replaceChildren();
  foot.replaceChildren();

  const filter = el('input', 'side-filter');
  filter.type = 'search';
  filter.placeholder = sideTab === 'history' ? 'Find a search' : sideTab === 'saved' ? 'Find a saved search' : 'Find an item';
  filter.value = sideFilter;
  filter.addEventListener('input', () => {
    sideFilter = filter.value;
    renderSide();
  });
  if (sideTab === 'history' ? state.history.length : sideTab === 'saved' ? state.saved.length : state.pins.length) list.append(filter);
  const refocus = () => {
    const input = typing ? list.querySelector<HTMLInputElement>(`input.${typing.split(' ')[0]}`) : undefined;
    if (!input) return;
    if (renameText !== undefined && input.classList.contains('rename')) input.value = renameText;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  };

  if (sideTab === 'history') {
    const records = state.history.filter((r) => matches([r.title, ...r.details, r.league]));
    if (!state.history.length) list.append(emptyPicture('spyglass', 'No searches yet', 'Search on the right. It shows up here to run again.'));
    else if (!records.length) list.append(emptyNote('Nothing found.'));
    for (const r of records) list.append(historyRow(r));
    if (state.history.length) {
      foot.append(
        button(confirmClear ? 'Clear all? Click again' : 'Clear history', `btn ghost small${confirmClear ? ' danger' : ''}`, () => {
          if (!confirmClear) {
            confirmClear = true;
            renderSide();
            setTimeout(() => {
              confirmClear = false;
              renderSide();
            }, 3500);
            return;
          }
          confirmClear = false;
          void api.clearHistory().then(apply);
        }),
      );
    }
  } else if (sideTab === 'saved') {
    const saved = state.saved.filter((s) => matches([s.name, s.title, ...s.details]));
    if (!state.saved.length) list.append(emptyPicture('done', 'Nothing saved', 'Press ☆ Save search at the top to keep one. Check then counts what is new.'));
    else if (!saved.length) list.append(emptyNote('Nothing found.'));
    for (const s of saved) list.append(savedRow(s));
  } else {
    const pins = state.pins.filter((p) => matches([p.name ?? '', p.base, p.price ?? '', p.seller ?? '', p.note ?? '', p.from ?? '', ...p.card.mods.map((m) => m.text)]));
    if (!state.pins.length) list.append(emptyPicture('price', 'No pinned items', 'Press Pin on an item you like to find it here later.'));
    else if (!pins.length) list.append(emptyNote('Nothing found.'));
    for (const p of pins) list.append(pinRow(p));
    // The "new" marks stay a moment, then count as seen.
    if (state.pins.some((p) => p.unseen) && !seenTimer) {
      seenTimer = setTimeout(() => {
        seenTimer = undefined;
        if (sideTab === 'pins' && !$('side').hidden) void api.seenPins().then(apply);
      }, 4000);
    }
  }
  refocus();
}

let seenTimer: ReturnType<typeof setTimeout> | undefined;

/** New things sent in: a count on the History button, dots on the tabs. */
function renderBadges(): void {
  if (!state) return;
  const searches = state.history.filter((r) => r.unseen).length;
  const pins = state.pins.filter((p) => p.unseen).length;
  const badge = $('side-badge');
  badge.hidden = !(searches + pins);
  badge.textContent = String(searches + pins);
  badge.title = [searches ? `${searches} new search${searches > 1 ? 'es' : ''}` : '', pins ? `${pins} new pin${pins > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
  $('tab-history').classList.toggle('has-new', searches > 0);
  $('tab-pins').classList.toggle('has-new', pins > 0);
}

/** Who sent it: a small tag ("Claude"). */
function fromTag(from: string): HTMLElement {
  const tag = el('span', 'from-tag', from);
  tag.title = `Sent by ${from}`;
  return tag;
}

function pinRow(p: PinView): HTMLElement {
  const row = el('div', `rec pin${p.unseen ? ' unseen' : ''}`);
  row.dataset.id = p.id;
  const body = el('div', 'pin-body');
  const art = el('div', 'pin-art');
  if (p.card.icon) {
    const img = el('img');
    img.src = p.card.icon;
    img.alt = '';
    img.addEventListener('error', () => img.replaceWith(glyph(classGlyph(p.card.itemClass))));
    art.append(img);
  } else art.append(glyph(classGlyph(p.card.itemClass)));
  const text = el('div', 'pin-text');
  const top = el('div', 'rec-top');
  if (p.unseen) top.append(el('span', 'new-dot'));
  top.append(el('span', `rec-title rarity-text-${p.card.rarity.toLowerCase()}`, p.name ?? p.base));
  if (p.price) top.append(el('span', 'pin-price', p.price));
  text.append(top);
  const sub = [p.name ? p.base : '', p.instant ? 'Instant buyout' : p.listing ? 'In person' : '', p.seller ?? ''].filter(Boolean);
  if (sub.length) text.append(el('div', 'rec-details', sub.join(' · ')));
  body.append(art, text);
  row.append(body);
  if (p.note) {
    const note = el('div', 'rec-note');
    if (p.from) note.append(fromTag(p.from));
    note.append(p.note);
    row.append(note);
  }
  const foot = el('div', 'rec-foot');
  const meta = el('span', 'rec-meta');
  if (p.from && !p.note) meta.append(fromTag(p.from));
  meta.append([p.league ?? '', `pinned ${ago(p.pinnedAt)}`].filter(Boolean).join(' · '));
  foot.append(meta);
  row.append(foot);
  const actions = el('div', 'saved-actions');
  if (p.canOpen) {
    actions.append(
      button(p.listing ? 'Find it' : 'Search', 'btn small gold', () =>
        void api.openPin(p.id).then((res) => {
          if (res.ok) go(res.url);
          else toast(res.message);
        }), p.listing ? "Opens the trade site on this listing (its search, narrowed to the seller), for Travel to Hideout or a whisper" : 'Searches the trade site for it'),
    );
  }
  actions.append(button('Compare', 'btn small ghost', () => void compare({ source: 'pin', id: p.id }), 'Compare it with your build'));
  if (p.whisper) {
    const whisper = p.whisper;
    actions.append(button('Copy whisper', 'btn small ghost', () => {
      api.copy(whisper);
      toast('Whisper copied: paste it in the game chat.');
    }));
  }
  actions.append(button('Unpin', 'btn small ghost', () => void api.unpin(p.id).then(apply), 'Take the pin off'));
  row.append(actions);
  // The whole item on hover, as the game shows it.
  body.addEventListener('mousemove', (e) => showTooltip(p.card, e.clientX, e.clientY, p.price ? `Listed for ${p.price}` : undefined));
  body.addEventListener('mouseleave', hideTooltip);
  return row;
}

async function pin(input: PinInput): Promise<void> {
  const res = await api.pin(input);
  if (!res.ok) {
    toast(res.message);
    return;
  }
  apply(res.state);
  const p = res.state.pins.find((x) => x.id === res.pinned);
  toast(`Pinned ${p?.name ?? p?.base ?? 'it'}. It's under Pinned, beside History.`);
}

function inboxNews(news: InboxNews): void {
  const parts = [news.searches ? (news.searches === 1 ? 'a search' : `${news.searches} searches`) : '', news.pins ? (news.pins === 1 ? 'a pin' : `${news.pins} pins`) : ''].filter(Boolean);
  toast(`${news.from} sent you ${parts.join(' and ')}.`);
  switchTab(news.searches ? 'history' : 'pins', true);
}

function emptyNote(text: string): HTMLElement {
  return el('p', 'side-empty', text);
}

/** An empty tab: a picture, what's missing, and how to fill it. */
function emptyPicture(art: string, title: string, how: string): HTMLElement {
  const box = el('div', 'side-start');
  const img = el('img');
  img.src = `../art/${art}.png`;
  img.alt = '';
  img.draggable = false;
  box.append(img, el('b', undefined, title), el('p', undefined, how));
  return box;
}

function historyRow(r: TradeRecordView): HTMLElement {
  const row = el('div', `rec${state?.current?.key === r.key && state.current.league === r.league ? ' on' : ''}`);
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.title = 'Run this search again';
  if (r.unseen) row.classList.add('unseen');
  const top = el('div', 'rec-top');
  if (r.unseen) top.append(el('span', 'new-dot'));
  top.append(el('span', `kind-dot ${r.kind}`), el('span', 'rec-title', r.title), el('span', 'rec-time', ago(r.at)));
  row.append(top);
  if (r.details.length) row.append(el('div', 'rec-details', r.details.slice(0, 4).join(' · ')));
  if (r.from) {
    const note = el('div', 'rec-note');
    note.append(fromTag(r.from));
    if (r.note) note.append(r.note);
    row.append(note);
  }
  const foot = el('div', 'rec-foot');
  foot.append(el('span', 'rec-meta', [r.league, listed(r.total), r.runs > 1 ? `run ${r.runs}×` : r.from && !r.runs ? 'not run yet' : ''].filter(Boolean).join(' · ')));
  const actions = el('span', 'rec-actions');
  if (r.savedId) actions.append(el('span', 'saved-star', '★'));
  actions.append(
    button('×', 'mini-btn', () => void api.forget(r.key, r.league).then(apply), 'Take off the history'),
  );
  foot.append(actions);
  row.append(foot);
  const open = () =>
    void api.openRecord(r.key, r.league).then((res) => {
      if (res.ok) go(res.url);
      else toast(res.message);
    });
  row.addEventListener('click', open);
  row.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') open();
  });
  return row;
}

function savedRow(s: SavedSearchView): HTMLElement {
  const row = el('div', 'rec saved');
  row.dataset.id = s.id;
  const top = el('div', 'rec-top');
  if (renaming === s.id) {
    const input = el('input', 'rename');
    input.value = s.name;
    input.maxLength = 80;
    const done = (keep: boolean) => {
      renaming = undefined;
      if (keep && input.value.trim()) void api.rename(s.id, input.value).then(apply);
      else renderSide();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => {
      if (renaming === s.id && input.isConnected) done(true);
    });
    top.append(input);
    if (!input.dataset.started) {
      input.dataset.started = '1';
      setTimeout(() => {
        if (document.activeElement !== input) input.select();
      });
    }
  } else {
    top.append(el('span', `kind-dot ${s.kind}`), el('span', 'rec-title', s.name));
  }
  row.append(top);
  const what = s.name === s.title ? s.details : [s.title, ...s.details];
  if (what.length) row.append(el('div', 'rec-details', what.slice(0, 4).join(' · ')));
  const check = el('div', 'check-line');
  if (s.checking) check.append(el('span', 'spinner'), 'Checking...');
  else if (s.error) check.append(el('span', 'error-text', `Check failed: ${s.error}`));
  else if (s.check) {
    if (s.check.newCount) check.append(el('span', 'new-badge', `${s.check.newCount} new`));
    check.append(
      [listed(s.check.total), s.check.cheapest ? `from ${s.check.cheapest}` : '', `checked ${ago(s.check.at)}`].filter(Boolean).join(' · '),
    );
  } else check.append(el('span', 'muted', 'Not checked yet'));
  row.append(check);
  const actions = el('div', 'saved-actions');
  actions.append(
    button('Open', 'btn small gold', () =>
      void api.openSaved(s.id).then((res) => {
        if (res.ok) go(res.url);
        else toast(res.message);
      }),
    ),
    button('Check', 'btn small ghost', () => void api.check(s.id).then(apply), 'Count listings and new ones since the last check, without opening it'),
    button('Rename', 'btn small ghost', () => {
      renaming = s.id;
      renderSide();
    }),
    button(confirmDelete === s.id ? 'Sure?' : 'Delete', `btn small ghost${confirmDelete === s.id ? ' danger' : ''}`, () => {
      if (confirmDelete !== s.id) {
        confirmDelete = s.id;
        renderSide();
        setTimeout(() => {
          if (confirmDelete === s.id) {
            confirmDelete = undefined;
            renderSide();
          }
        }, 3500);
        return;
      }
      confirmDelete = undefined;
      void api.remove(s.id).then(apply);
    }),
  );
  row.append(actions);
  return row;
}

// ---------------------------------------------------------------- the build drawer

function openDrawer(): void {
  drawerOpen = true;
  $('build-drawer').hidden = false;
  renderDrawer();
}

function closeDrawer(): void {
  drawerOpen = false;
  $('build-drawer').hidden = true;
  hideTooltip();
}

/** "Change build" shows the wizard again over a loaded build. */
let showWizard = false;

function renderDrawer(): void {
  if (!drawerOpen || !state) return;
  const b = state.build;
  const body = $('build-body');
  body.replaceChildren();
  const loaded = b.view && !showWizard;
  $('build-title').textContent = loaded ? (b.view!.ascendancy ?? b.view!.className) : 'Your build';
  $('build-sub').textContent = loaded ? `${b.view!.summary} · ${b.view!.label}` : '';
  $('build-refresh').hidden = !loaded || !b.view?.source;
  $('build-change').hidden = !b.view;
  $('build-change').textContent = showWizard ? 'Back to build' : 'Change build';

  if (pendingCompare) {
    body.append(el('div', 'pending-note', 'Add your build and your item is compared right away.'));
  }
  if (b.loading) {
    const loading = el('div', 'build-loading');
    loading.append(el('span', 'spinner big'), el('span', undefined, b.waiting ?? 'Loading the build...'));
    body.append(loading);
    return;
  }
  if (b.error) body.append(el('div', 'error-box', b.error));
  if (loaded) body.append(buildPanel());
  else body.append(wizard());
}

function loadBuild(source: BuildSource): void {
  void api.loadBuild(source).then((s) => {
    apply(s);
    if (s.build.view && !s.build.error) {
      showWizard = false;
      openSlot = undefined;
      renderDrawer();
      if (pendingCompare) {
        // Straight on to the compare that was waiting; closing it leaves the trade site on show.
        const input = pendingCompare;
        pendingCompare = undefined;
        closeDrawer();
        void compare(input);
      } else toast(`Loaded ${s.build.view.summary}.`);
    }
  });
  // The main process says it's loading through an update; show it at once too.
  if (state) {
    state.build = { ...state.build, loading: true };
    delete state.build.error;
    renderDrawer();
    renderBuildButton();
  }
}

/** The steps to load a build. */
function wizard(): HTMLElement {
  return buildWizard({
    api,
    title: 'Is it better than mine?',
    intro: 'Add your build once. Then press Compare on any item to find out.',
    onLoad: loadBuild,
  });
}

/** The loaded build: its class and totals, then the equipment screen; a slot opens its item with "find like this". */
function buildPanel(): HTMLElement {
  const v = state!.build.view!;
  const box = el('div', 'build-panel');
  const hero = el('div', 'build-hero');
  const stats = el('div', 'hero-stats');
  for (const s of v.stats) {
    const pill = el('span', `stat-pill ${s.label.toLowerCase().replace(/\s+/g, '-')}`);
    pill.append(el('span', 'stat-label', s.label), el('b', undefined, s.value));
    stats.append(pill);
  }
  hero.append(stats);
  box.append(hero);
  box.append(
    doll({
      view: v,
      ...(openSlot ? { target: openSlot } : {}),
      onSlot: (slot) => {
        openSlot = openSlot === slot ? undefined : slot;
        renderDrawer();
      },
    }),
  );
  const detail = el('div', 'slot-detail');
  const shown = openSlot ? v.slots.find((s) => s.slot === openSlot) : undefined;
  if (shown) {
    detail.append(itemCard(shown.item, { art: true }));
    const find = el('div', 'find-box');
    find.append(el('div', 'find-title', `Find a ${shown.label.toLowerCase()} like this`));
    const choices: [Strictness, string, string][] = [
      ['close', 'Close to it', "Its mods at 80% of its rolls or more: the cheapest way to find a similar item."],
      ['same', 'As good or better', 'Its mods at its rolls or higher.'],
      ['better', 'An upgrade', 'Its mods at least 10% higher than its rolls.'],
    ];
    for (const [level, label, hint] of choices) {
      const b = button('', 'find-btn', () => findLike(shown.slot, level), hint);
      b.append(el('b', undefined, label), el('span', undefined, hint));
      find.append(b);
    }
    detail.append(find);
  } else {
    detail.append(el('p', 'muted center', 'Point at an item to read it. Click one to search the trade site for something like it.'));
  }
  box.append(detail);
  return box;
}

function findLike(slot: string, level: Strictness): void {
  toast('Making the search...');
  void api.similar(slot, level).then((res) => {
    if (!res.ok) {
      toast(res.message);
      return;
    }
    closeDrawer();
    go(res.url);
    toast('Searching the trade site. It lands in your history once it runs.');
  });
}

// ---------------------------------------------------------------- compare

const cmp = new CompareHost({
  api,
  box: $('compare'),
  state: () => state,
  apply: (s) => apply(s),
  needsBuild: (input) => {
    // The drawer says why it opened.
    pendingCompare = input;
    showWizard = false;
    openDrawer();
  },
  pin: (input) => pin(input),
});

function compare(input: CompareInput): Promise<void> {
  return cmp.compare(input);
}

// ---------------------------------------------------------------- state

function apply(next: TradeMarketState): void {
  // An older state that arrived late (an update overtaken by a call's answer) is dropped.
  if (state && next.stamp < state.stamp) return;
  state = next;
  renderCurrent();
  renderSide();
  renderBuildButton();
  renderDrawer();
  // Path of Building started, read the build or failed: the compare on show says so.
  cmp.stateChanged();
}

function wire(): void {
  $('back').addEventListener('click', () => view?.goBack());
  $('forward').addEventListener('click', () => view?.goForward());
  $('reload').addEventListener('click', () => view?.reload());
  $('home').addEventListener('click', () => state && go(state.homeUrl));
  $('open-browser').addEventListener('click', () => view && api.openExternal(view.getURL()));
  $('toggle-side').addEventListener('click', () => setSide($('side').hidden));
  $('tab-history').addEventListener('click', () => switchTab('history'));
  $('tab-saved').addEventListener('click', () => switchTab('saved'));
  $('tab-pins').addEventListener('click', () => switchTab('pins'));
  $('open-build').addEventListener('click', () => (drawerOpen ? closeDrawer() : openDrawer()));
  $('build-close').addEventListener('click', closeDrawer);
  $('build-change').addEventListener('click', () => {
    showWizard = !showWizard;
    renderDrawer();
  });
  $('build-refresh').addEventListener('click', () => {
    const source = state?.build.view?.source;
    if (source) loadBuild(source);
  });
  // Pasting an item to compare lives on the Path of Building page.
  $('open-pob').addEventListener('click', () => api.openPob());
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (cmp.open) cmp.close();
    else if (drawerOpen) closeDrawer();
  });
  // Simple or Advanced was picked on the Path of Building page: Compare follows.
  onMode(() => cmp.draw(true));
  api.onUpdate(apply);
  api.onNavigate(go);
  api.onInbox(inboxNews);
  // Times in the lists ("5m ago") move on.
  setInterval(() => renderSide(), 60_000);
}

async function start(): Promise<void> {
  wire();
  setSide(localStorage.getItem('tm-side') !== '0');
  const first = await api.load();
  apply(first);
  showWarning(first.warning);
  createView(pendingUrl ?? first.homeUrl);
  pendingUrl = undefined;
}

void start();
