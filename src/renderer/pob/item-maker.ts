/**
 * The item creator, the Path of Building page's "Create item" tab: make any
 * gear, flask or charm (a base with stats, tiers and rolls, runes, quality,
 * corruption and an anointment, or a unique with its choices), or change one
 * the build wears, one made before or one copied from the game. Beside it is
 * the item as Path of Building reads it, and what wearing it would change.
 *
 * This file holds the item being made and the screens around it; the editor
 * itself is item-editor.ts and the rules are core/pob/item-maker.ts. Jewels
 * have their own maker on the Passive tree tab.
 */
import { handsHold, slotsFor } from '../../core/pob/compare';
import { itemArt } from '../../core/pob/item-art';
import { jewelArt } from '../../core/pob/jewel-art';
import { gearName, ITEM_KINDS, ItemMaker, kindOf, type ItemKind, type MadeItem, type MakerBase } from '../../core/pob/item-maker';
import type { UniqueJewel } from '../../core/pob/jewel-maker';
import type { BuildEditResult, BuildState, ItemCheckResult, ItemFrom, MadeItemView, SheetState, TradeMarketBridge, TradeMarketState } from '../../shared/trade-market-ipc';
import { sheetPanel } from '../trade-market/compare-view';
import { doll, el, hideTooltip, itemCard, showTooltip, slotName } from '../trade-market/doll';
import { missingText, workingText } from '../trade-market/pob-status';
import { button, POB_DOWNLOAD, toast } from '../trade-market/ui';
import { icon } from '../trade-market/icons';
import { isSimple } from '../trade-market/mode';
import { buildChanges, editDone } from './changes';
import { editor, freshUi, type Editing, type EditorUi } from './item-editor';
import { itemPicture, picture } from './item-picture';

export interface ItemMakerHost {
  api: TradeMarketBridge;
  state(): TradeMarketState | null;
  apply(s: TradeMarketState): void;
  /** Another set of skills to show the DPS of. */
  pickSkills(ids: string[]): void;
  /** Shows the page's import tab, for a build to edit. */
  importBuild(): void;
  /** Opens the jewel maker. */
  makeJewel(): void;
  /** Shows the character's gear: where Simple mode comes from and goes back to. */
  gear(): void;
}

/** The item being made, and where it came from. */
interface Work {
  item: MadeItem;
  /** The slot it's for: what it's compared in, and put on. */
  slot?: string;
  /** The item in My items that saving writes over. */
  id?: string;
}

type Screen = { at: 'start' } | { at: 'pick'; kind: ItemKind; slot?: string; rebase?: boolean } | { at: 'edit' };

/** Jewellery's best bases are odd-looking ones: a familiar one stands for the kind. */
const FAMILIAR: Record<string, string> = { Amulet: 'Gold Amulet', Ring: 'Sapphire Ring', Belt: 'Heavy Belt' };

const STORE = 'pob-item-maker';
/** Items put on in another form than they were made (ItemCheckResult's `wear`): slot -> both. */
const WORN = 'pob-item-maker-worn';
const UNDO_MAX = 60;
/** How many bases Simple mode shows before a search. */
const SIMPLE_BASES = 18;

export class ItemMakerPage {
  readonly root = el('div', 'im');
  private readonly tipBox = el('div', 'jm-tip');
  private screen: Screen = { at: 'start' };
  private maker?: ItemMaker;
  /** Why PoB's data isn't there; '' while it's being read. */
  private problem = '';
  private loading = false;
  private work?: Work;
  private undo: Work[] = [];
  private lastRoll = { what: '', at: 0 };
  private ui: EditorUi = freshUi();
  private pick = { list: 'bases' as 'bases' | 'uniques', search: '', type: undefined as string | undefined };
  private paste = '';
  private readonly lines = new Map<string, boolean>();
  /** Bases whose stats PoB has been asked about. */
  private readonly asked = new Set<string>();
  private check?: ItemCheckResult;
  private checkSeq = 0;
  private checkTimer?: ReturnType<typeof setTimeout>;
  private sheet?: SheetState;
  private sheetKey = '';
  private sheetSeq = 0;
  private sheetTimer?: ReturnType<typeof setTimeout>;
  /** What the start screen shows, to redraw it only when that changes. */
  private startDrawn = '';
  private engineWas?: string;
  private buildWas?: string;

  constructor(private readonly host: ItemMakerHost) {
    this.tipBox.hidden = true;
    document.body.append(this.tipBox);
  }

  // ------------------------------------------------------------ from the page

  /** The tab is on show: reads PoB's data the first time. */
  shown(): void {
    if (!this.maker) void this.load();
    if (!this.root.childElementCount) this.draw();
    else this.stateChanged();
  }

  hidden(): void {
    this.hideTip();
  }

  /** Simple or Advanced was picked: the screen on show is drawn again. */
  modeChanged(): void {
    if (this.root.childElementCount) this.draw();
  }

  /** Something in the app's state changed: the build, its skills, My items, Path of Building itself. */
  stateChanged(): void {
    const engine = this.host.state()?.build.engine.state;
    if (engine !== this.engineWas) {
      this.engineWas = engine;
      if (!this.maker && !this.loading && engine !== 'missing') void this.load();
      if (!this.maker) this.draw();
    }
    const build = this.host.state()?.build.view?.label;
    if (build !== this.buildWas) {
      this.buildWas = build;
      // Builds write their items in two ways, and the item goes on in the build's own.
      if (this.work && this.check) this.changed(0);
    }
    if (this.screen.at === 'start') {
      if (this.startSignature() !== this.startDrawn) this.draw();
    } else if (this.screen.at === 'edit') {
      this.drawActions();
      this.askSheet(0);
    }
  }

  /** Opens an item to change: one worn, one from My items, or copied text. */
  async edit(from: ItemFrom): Promise<void> {
    const maker = await this.ready();
    if (!maker) return;
    const r = await this.host.api.itemFrom(this.asMade(from));
    if (!r.ok) {
      toast(r.message === 'missing' ? 'Path of Building is needed to edit an item.' : r.message);
      if (r.jewel) this.host.makeJewel();
      return;
    }
    const item = maker.fromText(r.text, r.baseId);
    const kind = item && kindOf(maker.base(item.base)!);
    if (!item || !kind) {
      toast('The item creator can\u2019t change this kind of item yet.');
      return;
    }
    this.paste = '';
    this.open({ item, slot: from.source === 'slot' ? from.slot : (r.slot ?? this.slotFor(kind)), ...(from.source === 'made' ? { id: from.id } : {}) });
  }

  /** An item put on from here opens as it was made, with its catalyst and kinds of modifier. */
  private asMade(from: ItemFrom): ItemFrom {
    if (from.source !== 'slot') return from;
    const worn = wornAs()[from.slot];
    return worn && this.host.state()?.build.edits?.items[from.slot]?.trim() === worn.wear.trim() ? { source: 'text', text: worn.text } : from;
  }

  /** The bases and uniques that go in a slot, to make something new for it. */
  async makeFor(slot: string): Promise<void> {
    if (!(await this.ready())) return;
    const worn = this.host.state()?.build.view?.slots.find((s) => s.slot === slot)?.item.itemClass;
    const kind = kindForSlot(slot, worn);
    if (kind) this.go({ at: 'pick', kind, slot });
    else this.go({ at: 'start' });
  }

  /** Ctrl+Z; true when there was something to take back. */
  undoLast(): boolean {
    const last = this.undo.pop();
    if (!last) return false;
    this.work = last;
    this.lastRoll = { what: '', at: 0 };
    this.go({ at: 'edit' });
    this.changed();
    return true;
  }

  // ------------------------------------------------------------ data

  private async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.problem = '';
    const r = await this.host.api.itemData().catch(() => ({ ok: false as const, message: 'Path of Building didn\u2019t answer.' }));
    this.loading = false;
    if (!r.ok) {
      this.problem = r.message;
      this.draw();
      return;
    }
    this.maker = new ItemMaker(r.data);
    const kept = this.stored();
    // What was being made last time, unless something was opened meanwhile.
    if (kept && !this.work) this.work = kept;
    this.draw();
  }

  /** The maker's data, waiting for it when it's still being read. */
  private async ready(): Promise<ItemMaker | undefined> {
    if (!this.maker && !this.loading) await this.load();
    for (let i = 0; !this.maker && this.loading && i < 300; i++) await new Promise((done) => setTimeout(done, 100));
    if (!this.maker) this.draw();
    return this.maker;
  }

  private stored(): Work | undefined {
    try {
      const w = JSON.parse(localStorage.getItem(STORE) ?? '') as Work;
      const item = w?.item;
      if (!item || !this.maker?.base(item.base) || !Array.isArray(item.sockets)) return undefined;
      for (const l of [item.implicits, item.enchants, item.lines]) if (!l.every((x) => typeof x.text === 'string' && Array.isArray(x.values))) return undefined;
      item.mods = item.mods.filter((m) => this.maker!.mod(m.id) && Array.isArray(m.values));
      if (item.unique && !this.maker.unique(item.unique.key)) return undefined;
      return { item, ...(typeof w.slot === 'string' ? { slot: w.slot } : {}), ...(typeof w.id === 'string' ? { id: w.id } : {}) };
    } catch {
      return undefined;
    }
  }

  private store(): void {
    if (this.work) localStorage.setItem(STORE, JSON.stringify(this.work));
    else localStorage.removeItem(STORE);
  }

  // ------------------------------------------------------------ moving about

  private go(screen: Screen): void {
    if (screen.at === 'pick' && !(this.screen.at === 'pick' && this.screen.kind === screen.kind)) this.pick = { list: 'bases', search: '', type: undefined };
    this.screen = screen;
    this.hideTip();
    hideTooltip();
    this.draw();
  }

  private open(work: Work): void {
    this.work = work;
    this.undo = [];
    this.lastRoll = { what: '', at: 0 };
    this.ui = freshUi();
    delete this.check;
    delete this.sheet;
    this.sheetKey = '';
    this.go({ at: 'edit' });
    this.changed(0);
  }

  /** The first slot an item of this kind goes in, one that holds the same kind first. */
  private slotFor(kind: ItemKind): string | undefined {
    const view = this.host.state()?.build.view;
    if (!view) return undefined;
    const slots = slotsFor(kind.itemClass, view);
    return slots.find((s) => view.slots.find((x) => x.slot === s)?.item.itemClass === kind.itemClass) ?? slots[0];
  }

  // ------------------------------------------------------------ drawing

  private draw(): void {
    const scroll = this.scrolls();
    if (!this.maker) {
      this.root.replaceChildren(this.waiting());
      return;
    }
    if (this.screen.at === 'edit' && !this.work) this.screen = { at: 'start' };
    if (this.screen.at === 'start') this.drawStart();
    else if (this.screen.at === 'pick') this.drawPick(this.screen);
    else this.drawEdit();
    this.scrolls(scroll);
  }

  /** Where the lists are scrolled to, kept over a redraw; and what has the cursor. */
  private scrolls(put?: { at: Record<string, number>; focus?: string; cursor?: number }): { at: Record<string, number>; focus?: string; cursor?: number } {
    const boxes = [...this.root.querySelectorAll<HTMLElement>('[data-scroll]')];
    if (put) {
      for (const b of boxes) if (put.at[b.dataset.scroll!]) b.scrollTop = put.at[b.dataset.scroll!]!;
      const focus = put.focus && this.root.querySelector<HTMLInputElement>(`[data-focus="${put.focus}"]`);
      if (focus) {
        focus.focus({ preventScroll: true });
        if (put.cursor !== undefined && put.cursor <= focus.value.length) focus.setSelectionRange(put.cursor, put.cursor);
      }
      return put;
    }
    const active = document.activeElement;
    const focused = active instanceof HTMLInputElement && this.root.contains(active) ? active : undefined;
    return {
      at: Object.fromEntries(boxes.map((b) => [b.dataset.scroll!, b.scrollTop])),
      ...(focused?.dataset.focus ? { focus: focused.dataset.focus, ...(focused.selectionStart !== null ? { cursor: focused.selectionStart } : {}) } : {}),
    };
  }

  private waiting(): HTMLElement {
    const engine = this.host.state()?.build.engine;
    const box = el('div', 'need-build');
    if (!this.problem) {
      box.append(el('span', 'spinner big'), el('b', undefined, workingText(engine, 'Reading bases, stats, runes and uniques from Path of Building...')));
      return box;
    }
    const missing = this.problem === 'missing';
    box.append(el('div', 'need-build-mark'), el('b', undefined, missing ? 'Needs Path of Building' : 'Path of Building couldn\u2019t give the items'));
    box.append(el('p', undefined, missing ? missingText(engine, 'Every base, stat, rune and unique comes from') : this.problem));
    const row = el('div', 'pob-notice-actions');
    row.append(
      button('Try again', 'btn gold small', () => {
        void this.host.api.retryPob().then((s) => {
          this.host.apply(s);
          void this.load();
        });
        this.problem = '';
        this.draw();
      }),
    );
    if (missing) row.append(button('Get Path of Building \u2197', 'btn ghost small', () => this.host.api.openExternal(POB_DOWNLOAD)));
    box.append(row);
    return box;
  }

  private paneHead(title: string, sub: string, ...actions: HTMLElement[]): HTMLElement {
    const head = el('header', 'pane-head im-pane-head');
    const words = el('div');
    words.append(el('h2', undefined, title), ...(sub ? [el('p', undefined, sub)] : []));
    head.append(words, ...actions);
    return head;
  }

  /** Simple mode's way back to the character, first in the row. */
  private homeButton(to: () => void = () => this.host.gear(), label = 'My build'): HTMLElement {
    const b = button('', 'btn ghost im-home', to);
    b.append(icon('back'), el('span', undefined, label));
    return b;
  }

  // ------------------------------------------------------------ the start screen

  private startSignature(): string {
    const s = this.host.state();
    return JSON.stringify([s?.build.view?.label, s?.build.view?.slots.map((x) => [x.slot, x.item.name, x.item.base]), s?.build.edits?.rev, s?.items.map((i) => [i.id, i.added]), !!this.work]);
  }

  private drawStart(): void {
    const s = this.host.state();
    const view = s?.build.view;
    this.startDrawn = this.startSignature();
    const out: HTMLElement[] = [this.paneHead('Create an item', 'Change something you wear or make an item from nothing, and see what it does to your character as you go.')];

    if (this.work) {
      const last = this.work;
      const base = this.maker!.base(last.item.base)!;
      const strip = button('', 'im-resume', () => {
        this.go({ at: 'edit' });
        this.changed(0);
      });
      strip.append(itemPicture(base.name, kindOf(base)?.itemClass, last.item.rarity === 'Unique' ? last.item.name : undefined));
      const words = el('span', 'im-resume-words');
      words.append(el('b', undefined, 'Carry on where you left off'), el('span', `rarity-text-${last.item.rarity.toLowerCase()}`, this.nameOf(last.item)));
      strip.append(words);
      out.push(strip);
    }

    const grid = el('div', 'im-start');
    const left = el('section', 'im-start-box');
    left.append(el('h3', undefined, 'Change what you wear'));
    if (view) {
      left.append(el('p', 'jm-sub', 'Click an item to edit it. An empty slot starts a new one.'));
      left.append(
        doll({
          view,
          onSlot: (slot) => {
            const worn = view.slots.find((x) => x.slot === slot);
            if (worn?.group === 'jewel') this.host.makeJewel();
            else if (worn) void this.edit({ source: 'slot', slot });
            else void this.makeFor(slot);
          },
        }),
      );
    } else {
      left.append(el('p', 'jm-sub', 'Load your build to edit its items and to see what a new one would change on your character. You can make items without one too.'));
      left.append(button('Import a build', 'btn gold', () => this.host.importBuild()));
    }
    const right = el('section', 'im-start-box');
    right.append(el('h3', undefined, 'Make a new one'));
    const groups = new Map<string, ItemKind[]>();
    for (const k of ITEM_KINDS) groups.set(k.group, [...(groups.get(k.group) ?? []), k]);
    for (const [name, kinds] of groups) {
      right.append(el('h4', 'im-group', name));
      const tiles = el('div', 'im-kinds');
      for (const k of kinds) {
        const tile = button('', 'im-kind', () => this.go({ at: 'pick', kind: k }));
        tile.dataset.kind = k.id;
        tile.append(picture(this.kindArt(k), k.itemClass), el('span', undefined, k.label));
        tiles.append(tile);
      }
      if (name === 'Flasks and charms') {
        const tile = button('', 'im-kind', () => this.host.makeJewel(), 'Jewels have their own maker, on the Passive tree tab');
        tile.append(picture(jewelArt('Sapphire'), 'Jewels'), el('span', undefined, 'Jewels'));
        tiles.append(tile);
      }
      right.append(tiles);
    }
    // What there is to change on the left, everything new on the right.
    const have = el('div', 'im-start-left');
    have.append(left);
    if (s?.items.length) have.append(this.mine(s.items));
    have.append(this.pasteBox());
    grid.append(have, right);
    out.push(grid);
    this.root.replaceChildren(...out);
  }

  private kindArt(kind: ItemKind): string | undefined {
    const known = FAMILIAR[kind.id];
    return (known && itemArt(known)) || this.maker!.basesOf(kind).map((b) => itemArt(b.name)).find(Boolean);
  }

  private pasteBox(): HTMLElement {
    const zone = el('section', 'im-paste');
    zone.append(el('h3', undefined, 'Or change an item you copied'));
    zone.append(el('p', 'jm-sub', 'Press Ctrl+C over any item in the game, then Ctrl+V anywhere on this tab. An item copied from Path of Building works too.'));
    const area = el('textarea');
    area.rows = 3;
    area.spellcheck = false;
    area.placeholder = 'Paste an item here';
    area.value = this.paste;
    area.addEventListener('input', () => (this.paste = area.value));
    zone.append(area, button('Edit it', 'btn gold small', () => void this.edit({ source: 'text', text: area.value })));
    return zone;
  }

  /** The items kept, newest first. */
  private mine(items: MadeItemView[]): HTMLElement {
    const box = el('section', 'im-mine');
    box.append(el('h3', undefined, 'My items'));
    const list = el('div', 'im-mine-list');
    for (const i of items) {
      const tile = el('div', 'im-mine-tile');
      tile.dataset.made = i.id;
      const open = button('', 'im-mine-open', () => void this.edit({ source: 'made', id: i.id }));
      open.append(picture(i.card.icon, i.card.itemClass));
      const words = el('span', 'im-resume-words');
      words.append(el('b', `rarity-text-${i.card.rarity.toLowerCase()}`, i.card.name ?? i.card.base), el('span', undefined, i.card.name ? i.card.base : (i.card.itemClass ?? '')));
      open.append(words);
      open.addEventListener('pointermove', (e) => showTooltip(i.card, e.clientX, e.clientY));
      open.addEventListener('pointerleave', hideTooltip);
      tile.append(open, button('\u00d7', 'jm-x', () => void this.host.api.unstashItem(i.id).then((s) => this.host.apply(s)), 'Delete it'));
      list.append(tile);
    }
    box.append(list);
    return box;
  }

  // ------------------------------------------------------------ picking a base or unique

  private drawPick(screen: Extract<Screen, { at: 'pick' }>): void {
    const maker = this.maker!;
    const { kind } = screen;
    const bases = maker.basesOf(kind);
    const uniques = screen.rebase ? [] : maker.uniquesOf(kind);
    if (!uniques.length) this.pick.list = 'bases';
    const simple = isSimple();
    const back = button('\u2190 Back', 'btn ghost', () => this.go(screen.rebase ? { at: 'edit' } : { at: 'start' }));
    const head = simple
      ? this.paneHead(screen.rebase ? 'Pick another base' : 'Pick one to start from', '', screen.rebase ? this.homeButton(() => this.go({ at: 'edit' }), 'Back') : this.homeButton())
      : this.paneHead(kind.label, screen.rebase ? 'Pick another base: the stats that can roll on it stay.' : 'Pick a base to put stats on, or a unique.', back);

    const bar = el('div', 'jm-picker-tabs');
    for (const [id, label, n] of [['bases', 'Bases', bases.length], ['uniques', 'Uniques', uniques.length]] as const) {
      if (!n) continue;
      const b = button(simple ? (id === 'bases' ? 'Rares' : 'Uniques') : `${label} (${n})`, `jm-picker-tab${this.pick.list === id ? ' on' : ''}`, () => {
        this.pick.list = id;
        this.draw();
      });
      b.dataset.list = id;
      bar.append(b);
    }
    const search = el('input', 'jm-search');
    search.type = 'search';
    search.placeholder = this.pick.list === 'bases' ? 'Find a base' : 'Find a unique (name or what it does)';
    search.value = this.pick.search;
    search.dataset.focus = 'pick';
    bar.append(search);

    const types = [...new Set(bases.map((b) => b.subType ?? ''))].filter(Boolean);
    const chips = el('div', 'jm-chips kinds');
    if (this.pick.list === 'bases' && !kind.subType && types.length > 1 && !simple) {
      if (this.pick.type && !types.includes(this.pick.type)) this.pick.type = undefined;
      const chip = (label: string, type?: string) =>
        chips.append(
          button(label, `jm-chip${this.pick.type === type ? ' on' : ''}`, () => {
            this.pick.type = type;
            this.draw();
          }),
        );
      chip('All');
      for (const t of types) chip(t.replaceAll('/', ' and '), t);
    }

    const list = el('div', 'im-tiles');
    const fill = () => {
      const words = this.pick.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const has = (hay: string) => words.every((w) => hay.toLowerCase().includes(w));
      if (this.pick.list === 'bases') {
        const type = chips.childElementCount ? this.pick.type : undefined;
        const shown = bases.filter((b) => (!type || b.subType === type) && has(`${b.name} ${b.implicits.map((l) => l.text).join(' ')}`));
        // The best the character can wear; a search finds the rest.
        const level = this.host.state()?.build.view?.level ?? 100;
        const best = simple && !words.length ? shown.filter((b) => b.req.level <= level).slice(0, SIMPLE_BASES) : shown;
        list.replaceChildren(...best.map((b) => this.baseTile(b, screen)));
      } else {
        const shown = uniques.filter((u) => has(`${u.name} ${u.base} ${u.lines.map((l) => l.text).join(' ')}`));
        list.replaceChildren(...shown.map((u) => this.uniqueTile(u, screen)));
      }
      if (!list.childElementCount) list.append(el('p', 'muted', 'Nothing matches.'));
    };
    fill();
    search.addEventListener('input', () => {
      this.pick.search = search.value;
      fill();
    });
    this.root.replaceChildren(head, bar, ...(chips.childElementCount ? [chips] : []), list);
  }

  private baseTile(base: MakerBase, screen: Extract<Screen, { at: 'pick' }>): HTMLElement {
    const now = screen.rebase && this.work?.item.base === base.id;
    const tile = button('', `im-tile${now ? ' on' : ''}`, () => {
      this.pick.search = '';
      const maker = this.maker!;
      if (screen.rebase && this.work) {
        this.screen = { at: 'edit' };
        this.change(maker.rebase(this.work.item, base.id));
        return;
      }
      const rarity = base.type === 'Flask' || base.type === 'Charm' ? 'Magic' : 'Rare';
      this.open({ item: maker.fresh(base.id, rarity, rarity === 'Rare' ? gearName(base.type) : ''), slot: screen.slot ?? this.slotFor(screen.kind) });
    });
    tile.dataset.base = base.id;
    tile.append(itemPicture(base.name, screen.kind.itemClass));
    const words = el('span', 'im-tile-words');
    words.append(el('b', undefined, base.name), el('small', undefined, [...(isSimple() ? [] : [`Level ${base.req.level || 1}`]), ...baseFacts(base)].join(' \u00b7 ')));
    for (const l of base.implicits) words.append(el('span', undefined, l.text));
    for (const l of base.buff ?? []) words.append(el('span', undefined, l));
    tile.append(words);
    return tile;
  }

  private uniqueTile(u: UniqueJewel, screen: Extract<Screen, { at: 'pick' }>): HTMLElement {
    const tile = button('', 'im-tile unique', () => {
      const item = this.maker!.makeUnique(u.key);
      if (!item) return;
      this.pick.search = '';
      this.open({ item, slot: screen.slot ?? this.slotFor(screen.kind) });
    });
    tile.dataset.unique = u.name;
    tile.append(itemPicture(u.base, screen.kind.itemClass, u.name));
    const words = el('span', 'im-tile-words');
    words.append(el('b', undefined, u.name), el('small', undefined, u.base));
    tile.append(words);
    const maker = this.maker!;
    tile.addEventListener('mousemove', (e) => {
      const tip = el('div');
      tip.append(el('b', 'jm-tip-title unique', u.name), el('div', 'jm-tip-sub', u.base));
      const item = maker.makeUnique(u.key);
      for (const l of [...(item?.implicits ?? []), ...(item?.lines ?? [])]) tip.append(el('div', 'jm-tip-line', l.text));
      if (u.flavour) tip.append(el('div', 'jm-flavour', u.flavour));
      this.tip(e, tip);
    });
    tile.addEventListener('mouseleave', () => this.hideTip());
    return tile;
  }

  // ------------------------------------------------------------ the editor

  private drawEdit(): void {
    const work = this.work!;
    const back = button('\u2190 All items', 'btn ghost', () => this.go({ at: 'start' }));
    const undo = button('Undo', 'btn ghost', () => this.undoLast(), 'Take the last change back (Ctrl+Z)');
    undo.disabled = !this.undo.length;
    undo.dataset.act = 'undo';
    const simple = isSimple();
    if (simple) undo.replaceChildren(icon('undo'), el('span', undefined, 'Undo'));
    const head = simple
      ? this.paneHead(work.slot ? `Change your ${slotName(work.slot, undefined, this.host.state()?.build.view).toLowerCase()}` : 'Change an item', '', this.homeButton(), undo)
      : this.paneHead(work.id ? 'Change your item' : 'Create an item', 'Everything you change shows on the right straight away.', undo, back);
    const grid = el('div', 'im-grid');
    const edit = el('section', 'im-edit');
    edit.dataset.scroll = 'edit';
    edit.append(...editor(this.editing()));
    const side = el('aside', 'im-side');
    side.dataset.scroll = 'side';
    side.append(el('div', 'im-card'), el('div', 'im-actions'));
    const effect = el('aside', 'im-effect');
    effect.dataset.scroll = 'effect-side';
    const right = el('div', 'im-right');
    right.dataset.scroll = 'right';
    right.append(side, effect);
    grid.append(edit, right);
    this.root.replaceChildren(head, grid);
    this.drawCard();
    this.drawActions();
    this.drawSheet();
  }

  private editing(): Editing {
    const page = this;
    return {
      maker: this.maker!,
      get item() {
        return page.work!.item;
      },
      ...(this.check?.ok ? { check: this.check.check } : {}),
      ui: this.ui,
      known: (line) => this.lines.get(line),
      change: (item) => this.change(item),
      roll: (item, what) => this.roll(item, what),
      redraw: () => this.draw(),
      pickBase: () => {
        const kind = this.kind();
        if (kind) this.go({ at: 'pick', kind, rebase: true });
      },
      tip: (e, content) => this.tip(e, content),
      hideTip: () => this.hideTip(),
    };
  }

  private remember(): void {
    this.undo.push(structuredClone(this.work!));
    if (this.undo.length > UNDO_MAX) this.undo.shift();
  }

  private change(item: MadeItem): void {
    this.remember();
    this.lastRoll = { what: '', at: 0 };
    this.work = { ...this.work!, item };
    this.hideTip();
    this.draw();
    this.changed();
  }

  /** A slider moving is one change to undo, however many steps it takes. */
  private roll(item: MadeItem, what: string): void {
    const now = Date.now();
    if (this.lastRoll.what !== what || now - this.lastRoll.at > 1500) {
      this.remember();
      const undo = this.root.querySelector<HTMLButtonElement>('[data-act="undo"]');
      if (undo) undo.disabled = false;
    }
    this.lastRoll = { what, at: now };
    this.work = { ...this.work!, item };
    this.changed();
  }

  /** The item changed: asks PoB how it reads it, a moment after the last change. */
  private changed(delay = 120): void {
    this.store();
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => {
      const work = this.work;
      if (!work || !this.maker) return;
      const seq = ++this.checkSeq;
      void this.host.api.itemCheck(this.maker.itemText(work.item)).then((r) => {
        if (seq !== this.checkSeq) return;
        const before = this.check?.ok ? this.check.check : undefined;
        this.check = r;
        if (this.screen.at !== 'edit') return;
        this.drawCard();
        this.drawActions();
        // The editor marks lines PoB doesn't read and lists the runes it allows.
        const own = work.item.lines.some((l) => l.own);
        if (r.ok && (own || JSON.stringify(before?.runes) !== JSON.stringify(r.check.runes)) && !this.root.querySelector('.im-edit input:active')) this.draw();
        this.askSheet(300);
        this.askKnown();
      });
    }, delay);
  }

  /** Which of the base's stats PoB understands, asked once per base. */
  private askKnown(): void {
    const maker = this.maker!;
    const base = this.work && maker.base(this.work.item.base);
    if (!base || this.work!.item.rarity === 'Unique' || this.asked.has(base.id)) return;
    this.asked.add(base.id);
    const lines = [...new Set(maker.families(base).flatMap((f) => f.tiers[0]!.lines))].filter((l) => !this.lines.has(l));
    if (!lines.length) return;
    void this.host.api.itemKnown(lines).then((known) => {
      if (known.length !== lines.length) return;
      lines.forEach((l, i) => this.lines.set(l, known[i]!));
      if (known.includes(false) && this.screen.at === 'edit' && !this.root.querySelector('.im-edit input:active')) this.draw();
    });
  }

  private nameOf(item: MadeItem): string {
    if (item.rarity === 'Magic') return this.maker!.magicName(item);
    return item.rarity === 'Normal' ? this.maker!.base(item.base)!.name : item.name || 'New Item';
  }

  private drawCard(): void {
    const box = this.root.querySelector<HTMLElement>('.im-card');
    if (!box) return;
    const r = this.check;
    if (!r) {
      box.replaceChildren(el('div', 'pob-notice working', 'Path of Building is reading it...'));
      return;
    }
    if (!r.ok) {
      const bad = el('div', 'pob-notice failed');
      bad.append(el('b', undefined, 'Path of Building couldn\u2019t read it'), el('p', undefined, r.message));
      box.replaceChildren(bad);
      return;
    }
    // In Simple the list of stats says it already.
    box.replaceChildren(...(isSimple() ? [] : [itemCard(r.card, { art: true })]));
    // A charm's "Used when..." says when it works, which PoB leaves to its Config tab.
    const bad = r.check.lines.filter((l) => !l.ok && !l.bonded && !/^Used when /.test(l.text));
    if (bad.length) {
      const note = el('div', 'im-unread');
      note.append(el('b', undefined, bad.length === 1 ? 'One line isn\u2019t in the numbers' : `${bad.length} lines aren\u2019t in the numbers`), el('p', undefined, bad.length === 1 ? 'Path of Building shows it but doesn\u2019t work it out:' : 'Path of Building shows them but doesn\u2019t work them out:'));
      for (const l of bad) note.append(el('div', undefined, l.text));
      box.append(note);
    }
  }

  /** The kind of item being made. */
  private kind(): ItemKind | undefined {
    const base = this.work && this.maker?.base(this.work.item.base);
    return base && kindOf(base);
  }

  private slots(): string[] {
    const view = this.host.state()?.build.view;
    const kind = this.kind();
    if (!view || !kind) return [];
    const slots = slotsFor(kind.itemClass, view);
    const own = this.work!.slot;
    return own && !slots.includes(own) && slots.length ? [own, ...slots] : slots;
  }

  /** The build wears it, just as it is here. */
  private isOn(): boolean {
    const slot = this.work?.slot;
    const worn = slot && this.host.state()?.build.edits?.items[slot];
    return !!worn && !!this.check?.ok && worn.trim() === this.check.wear.trim();
  }

  /** The slot it goes in, and what to do with it. */
  private drawActions(): void {
    const box = this.root.querySelector<HTMLElement>('.im-actions');
    const work = this.work;
    if (!box || !work) return;
    const view = this.host.state()?.build.view;
    const text = this.check?.ok ? this.check.check.text : undefined;
    const simple = isSimple();
    const out: HTMLElement[] = [];
    const slots = this.slots();
    if (view && slots.length) {
      if (!work.slot || !slots.includes(work.slot)) work.slot = slots[0]!;
      const edits = this.host.state()?.build.edits?.items ?? {};
      // Simple mode comes here from the slot it's for.
      if (slots.length > 1 && !simple) {
        const chips = el('div', 'slot-chips im-slots');
        for (const slot of slots) {
          const worn = view.slots.find((s) => s.slot === slot);
          const chip = button('', `slot-chip${slot === work.slot ? ' on' : ''}`, () => {
            work.slot = slot;
            this.store();
            this.drawActions();
            this.askSheet(0);
          });
          chip.dataset.slot = slot;
          chip.append(el('b', undefined, slotName(slot, worn)), el('small', undefined, worn ? (worn.item.name ?? worn.item.base) : 'empty'));
          chips.append(chip);
        }
        out.push(el('span', 'jm-label', 'Goes in'), chips);
      }
      const name = slotName(work.slot, undefined, view);
      const on = this.isOn();
      const wear = button(on ? 'On your character' : simple ? 'Put it on' : `Put it on: ${name}`, 'btn gold im-wear', () => void this.wear(work.slot!), on ? undefined : 'Your build wears it: every tab, and every number, is worked out with it on');
      const note = on ? undefined : this.offHandNote(work.slot);
      wear.disabled = on || !text || !!note?.stop;
      if (simple && on) out.push(this.homeButton(() => this.host.gear(), 'It\u2019s on. Back to my build'));
      else out.push(wear);
      if (note) out.push(el('p', 'jm-sub im-hand-note', note.text));
      if (edits[work.slot] !== undefined) out.push(button(simple ? 'Put mine back' : 'Put your build\u2019s own back', 'btn ghost', () => void this.takeOff(work.slot!)));
    }
    // Keeping items and taking them to Path of Building are Advanced's.
    if (simple) {
      box.replaceChildren(...out);
      return;
    }
    const keep = el('div', 'im-row');
    const save = (id?: string) => void this.keep(text!, id);
    const saved = work.id !== undefined && !!this.host.state()?.items.some((i) => i.id === work.id);
    const first = saved ? button('Save changes', 'btn', () => save(work.id), 'Over the one in My items') : button('Keep in My items', 'btn', () => save(), 'To come back to, or put on later');
    first.dataset.act = 'keep';
    keep.append(first);
    if (saved) keep.append(button('Keep as another', 'btn ghost', () => save()));
    keep.append(
      button('Copy for Path of Building', 'btn ghost', () => {
        this.host.api.copy(text!);
        toast('Copied. In Path of Building, open Items and press Ctrl+V.');
      }),
    );
    for (const b of keep.querySelectorAll('button')) b.disabled = !text;
    out.push(keep);
    box.replaceChildren(...out);
  }

  private async keep(text: string, id?: string): Promise<void> {
    const r = await this.host.api.stashItem({ text, ...(id ? { id } : {}) });
    if (!r.ok) {
      toast(r.message);
      return;
    }
    if (this.work) {
      this.work.id = r.id;
      this.store();
    }
    this.host.apply(r.state);
    toast('Kept in My items.');
  }

  private async wear(slot: string): Promise<void> {
    if (!this.check?.ok) return;
    const { wear, check } = this.check;
    const items: Record<string, string> = { [slot]: wear };
    const off = this.offHandToEmpty(slot);
    if (off) items[off] = '';
    const others = Object.fromEntries(Object.entries(wornAs()).filter(([s]) => s !== slot));
    localStorage.setItem(WORN, JSON.stringify(wear === check.text ? others : { ...others, [slot]: { wear, text: check.text } }));
    this.done(await this.host.api.setBuildEdits({ items }).catch(failed), `${this.nameOf(this.work!.item)} is on your character${off ? ', and what was in your other hand came off' : ''}.`);
  }

  /** Puts the build's own item back, and what the other hand held if it was emptied for this one. */
  async takeOff(slot: string): Promise<void> {
    const off = otherHand(slot);
    const emptied = off && this.host.state()?.build.edits?.items[off] === '';
    this.done(await this.host.api.setBuildEdits({ items: { [slot]: null, ...(emptied ? { [off]: null } : {}) } }).catch(failed), 'Your build\u2019s own item is back.');
  }

  private done(r: BuildEditResult, said: string): void {
    if (editDone(r, (s) => this.host.apply(s))) toast(said);
  }

  /** The class of what the build holds in a slot. */
  private held(slot: string | undefined): string | undefined {
    return this.host.state()?.build.view?.slots.find((s) => s.slot === slot)?.item.itemClass;
  }

  /** The other hand's slot, when what it holds can't stay beside this item in the main hand. */
  private offHandToEmpty(slot: string): string | undefined {
    const off = otherHand(slot);
    const [mine, main, beside] = [this.kind()?.itemClass, this.held(slot), this.held(off)];
    if (!off || !mine || !beside) return undefined;
    const fits = handsHold(mine, beside);
    // It takes a passive, which the build has when it holds such a pair already.
    if (typeof fits === 'string') return handsHold(main, beside) === fits ? undefined : off;
    return fits ? undefined : off;
  }

  /** What the main hand has to say about this item in the other hand: why it can't go there, or the passive it takes. */
  private offHandNote(slot: string): { text: string; stop: boolean } | undefined {
    const main = MAIN_HANDS[slot];
    const mine = this.kind()?.itemClass;
    const worn = this.host.state()?.build.view?.slots.find((s) => s.slot === main)?.item;
    if (!main || !mine || (worn && !worn.itemClass)) return undefined;
    const fits = handsHold(worn?.itemClass, mine);
    if (fits === true) return undefined;
    const name = worn ? (worn.name ?? worn.base) : undefined;
    if (fits) return handsHold(worn?.itemClass, this.held(slot) ?? '') === fits ? undefined : { text: `Beside ${name}, this only works with the ${fits.replace("'", '\u2019')} passive.`, stop: false };
    return { text: name ? `This can\u2019t go beside ${name} in your main hand. Change your main hand first.` : 'This needs a bow in your main hand first.', stop: true };
  }

  // ------------------------------------------------------------ what it changes

  private askSheet(delay: number): void {
    const s = this.host.state();
    const text = this.check?.ok ? this.check.wear : undefined;
    const slot = this.work?.slot;
    const on = this.isOn();
    if (on) {
      // What was worked out before it went on is about the item it took the place of.
      this.sheetKey = '';
      this.sheetSeq++;
      clearTimeout(this.sheetTimer);
      delete this.sheet;
    }
    if (on || !text || !slot || !s?.build.view) {
      this.drawSheet();
      return;
    }
    const off = this.offHandToEmpty(slot);
    const key = JSON.stringify([text, slot, off, s.build.view.label, s.build.edits?.rev, s.build.picked, !!s.build.skills, s.build.engine.state === 'failed' || s.build.engine.state === 'missing']);
    if (key === this.sheetKey) return;
    clearTimeout(this.sheetTimer);
    this.sheetTimer = setTimeout(() => {
      this.sheetKey = key;
      const seq = ++this.sheetSeq;
      this.root.querySelector('.im-effect')?.classList.add('stale');
      if (!this.sheet) this.drawSheet();
      void this.host.api.itemSheet(text, slot, off).then((r) => {
        if (seq !== this.sheetSeq) return;
        this.sheet = r;
        if (this.screen.at === 'edit') this.drawSheet();
      });
    }, delay);
  }

  private drawSheet(): void {
    const box = this.root.querySelector<HTMLElement>('.im-effect');
    if (!box) return;
    box.classList.remove('stale');
    const s = this.host.state();
    const view = s?.build.view;
    const simple = isSimple();
    const out: HTMLElement[] = [el('h3', undefined, simple ? 'Is it better?' : 'What it changes')];
    const slot = this.work?.slot;
    if (!s || !view) {
      const hint = el('div', 'detail-hint');
      hint.append(el('b', undefined, 'Load your build'), el('p', undefined, 'With your character loaded, this shows your damage and defences before and after wearing the item.'), button('Import a build', 'btn gold small', () => this.host.importBuild()));
      out.push(hint);
    } else if (slot && this.isOn()) {
      out.push(el('p', 'jm-sub', simple ? 'Your build now, against how you loaded it.' : 'It\u2019s on your character. This is your build as you imported it against what it is now.'), ...this.changes(s.build));
    } else if (slot) {
      const worn = view.slots.find((x) => x.slot === slot);
      const off = this.offHandToEmpty(slot);
      const beside = off && view.slots.find((x) => x.slot === off)?.item;
      out.push(el('p', 'jm-sub', `${worn ? `Against ${worn.item.name ?? worn.item.base}, which you wear now.` : 'Against the empty slot.'}${beside ? ` ${beside.name ?? beside.base} comes off: it can\u2019t go beside this.` : ''}`));
      out.push(
        sheetPanel(this.sheet, s.build, {
          onSlot: () => undefined,
          onClose: () => undefined,
          onPickSkills: (ids) => this.host.pickSkills(ids),
          onRetryPob: () => void this.host.api.retryPob().then((x) => this.host.apply(x)),
          onGetPob: () => this.host.api.openExternal(POB_DOWNLOAD),
        }),
      );
    }
    box.replaceChildren(...out);
  }

  private changes(b: BuildState): HTMLElement[] {
    return buildChanges(b, 'items', { api: this.host.api, apply: (s) => this.host.apply(s), pickSkills: (ids) => this.host.pickSkills(ids), undoHint: 'Take the last item change on your build back' });
  }

  // ------------------------------------------------------------ hints by the pointer

  private tip(e: MouseEvent, content: HTMLElement): void {
    const t = this.tipBox;
    t.replaceChildren(content);
    t.hidden = false;
    const x = e.clientX + 16 + t.offsetWidth > innerWidth ? e.clientX - t.offsetWidth - 12 : e.clientX + 16;
    t.style.left = `${Math.max(8, x)}px`;
    t.style.top = `${Math.max(8, Math.min(innerHeight - t.offsetHeight - 8, e.clientY + 12))}px`;
  }

  private hideTip(): void {
    this.tipBox.hidden = true;
  }
}

const failed = (err: unknown): BuildEditResult => ({ ok: false, message: err instanceof Error ? err.message : 'That didn\u2019t work.' });

/** Items on the build in another form than they were made. */
function wornAs(): Record<string, { wear: string; text: string }> {
  try {
    const all = JSON.parse(localStorage.getItem(WORN) ?? '{}') as Record<string, { wear: string; text: string }>;
    return Object.fromEntries(Object.entries(all).filter(([, w]) => typeof w?.wear === 'string' && typeof w.text === 'string'));
  } catch {
    return {};
  }
}

const MAIN_HANDS: Record<string, string> = { 'Weapon 2': 'Weapon 1', 'Weapon 2 Swap': 'Weapon 1 Swap' };

/** The off hand beside a main hand slot. */
const otherHand = (main: string): string | undefined => Object.keys(MAIN_HANDS).find((off) => MAIN_HANDS[off] === main);

/** What a base has before any stats: "Evasion 230", "45-80 damage". */
function baseFacts(base: MakerBase): string[] {
  const out: string[] = [];
  const a = base.armour;
  if (a?.armour) out.push(`Armour ${a.armour}`);
  if (a?.evasion) out.push(`Evasion ${a.evasion}`);
  if (a?.energyShield) out.push(`Energy Shield ${a.energyShield}`);
  if (a?.ward) out.push(`Ward ${a.ward}`);
  if (a?.block) out.push(`${a.block}% block`);
  if (base.weapon?.max) out.push(`${base.weapon.min}\u2013${base.weapon.max} damage`, `${base.weapon.crit}% crit`, `${base.weapon.speed} a second`);
  if (base.flask?.life) out.push(`${base.flask.life} Life`);
  if (base.flask?.mana) out.push(`${base.flask.mana} Mana`);
  if (base.spirit) out.push(`${base.spirit} Spirit`);
  return out;
}

/** The kind of item a new one for this slot most likely is: the same as what's worn there. */
function kindForSlot(slot: string, worn?: string): ItemKind | undefined {
  const same = worn && ITEM_KINDS.find((k) => k.itemClass === worn);
  if (same) return same;
  const type = slot.startsWith('Ring') ? 'Ring' : slot.startsWith('Charm') ? 'Charm' : slot === 'Flask 1' ? 'Flask:Life' : slot === 'Flask 2' ? 'Flask:Mana' : slot;
  return ITEM_KINDS.find((k) => k.id === type);
}
