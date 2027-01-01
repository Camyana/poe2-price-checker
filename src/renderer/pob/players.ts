/**
 * The Path of Building page's "Players like you" tab. A side panel says who
 * the build is compared with; "What they run" lists what players ahead use
 * and the build doesn't, with what each does to its damage; "Best stats by
 * slot" shows how far each rare is from the best it could roll. poe.ninja's
 * builds page opens inside the tab when the player asks for it, and main reads
 * the lists on it (src/main/players-like-you.ts, which works everything out).
 *
 * In Simple the tab is called Upgrades: what's missing as cards, a picture,
 * what it adds and its price each, best first; the side panel (the group,
 * the skill measured) waits behind "Who are they?".
 */
import type { WebviewTag } from 'electron';
import { andList, percent, roomHeadline, shortDps, whole, type PlayerKind } from '../../core/pob/players';
import type { PlayersGroupKind, PlayersGroupView, PlayersOpen, PlayersRow, PlayersSlotView, PlayersStatLine, PlayersView, TradeMarketBridge } from '../../shared/trade-market-ipc';
import { el } from '../trade-market/doll';
import { icon } from '../trade-market/icons';
import { isSimple } from '../trade-market/mode';
import { button, toast } from '../trade-market/ui';

export interface PlayersPageHost {
  api: TradeMarketBridge;
  /** Shows the page's import tab, for a build to compare. */
  importBuild(): void;
  /** Opens a poe.ninja page for the player to copy their build on, and loads it; false when it has to be asked again first. */
  loadBuild(url: string): boolean;
  /** Opens the trade site on a unique by its name, or a lineage gem. */
  findOnTrade(name: string, gem: boolean): void;
}

type Fight = 'boss' | 'map';
type Screen = 'run' | 'stats';

const KINDS: [PlayerKind, string][] = [
  ['unique', 'Uniques'],
  ['jewel', 'Jewels'],
  ['support', 'Support gems'],
  ['lineage', 'Lineage gems'],
  ['anoint', 'Anoints'],
];
const FIGHTS: [Fight, string][] = [
  ['boss', 'Bosses'],
  ['map', 'Maps'],
];
/** Under this much room on both fights, a slot is one to leave for defence. */
const ROOM_FROM = 3;
/** Under this many players the shares say little. */
const FEW = 10;
const STORE = 'pob-players';

const count = (n: number) => n.toLocaleString('en-GB');
const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export class PlayersPage {
  readonly root = el('div', 'pl');
  private readonly side = el('aside', 'pl-side');
  private readonly main = el('div', 'pl-main');
  private readonly web = el('section', 'pl-web');
  private view?: PlayersView;
  private screen: Screen = 'run';
  private kind: PlayerKind | 'all' = 'all';
  private sort: Fight = 'boss';
  private fight: Fight = 'map';
  private changing = false;
  /** Simple: the side panel is open, and everything tried is shown, not only what helps. */
  private details = false;
  private rest = false;
  /** The group being put together in "Change group". */
  private draft: { minDps?: number; weapons?: string; leftOut?: string[] } = {};
  private frame?: WebviewTag;
  private frameKind: PlayersGroupKind = 'ahead';
  private drawnSide = '';
  private drawnMain = '';
  private onShow = false;
  private asked = '';

  constructor(private readonly host: PlayersPageHost) {
    this.side.setAttribute('aria-label', 'Who you are compared with');
    this.web.setAttribute('aria-label', 'poe.ninja');
    this.web.hidden = true;
    this.root.append(this.side, this.main, this.web);
    try {
      const kept = JSON.parse(localStorage.getItem(STORE) ?? '{}') as { screen?: Screen; sort?: Fight; fight?: Fight };
      if (kept.screen === 'stats') this.screen = 'stats';
      if (kept.sort === 'map') this.sort = 'map';
      if (kept.fight === 'boss') this.fight = 'boss';
    } catch {
      // Nothing kept.
    }
    host.api.onPlayersUpdate((v) => this.take(v));
  }

  // ------------------------------------------------------------ from the page

  shown(): void {
    this.onShow = true;
    this.asked = '';
    void this.refresh();
  }

  hidden(): void {
    if (!this.onShow) return;
    this.onShow = false;
    this.closeWeb();
  }

  /** Simple or Advanced was picked: everything is drawn again. */
  modeChanged(): void {
    this.drawnSide = this.drawnMain = '';
    this.details = this.rest = false;
    if (this.onShow) this.draw();
  }

  /** The build, its skills or Path of Building itself changed (`now` says how it is). */
  stateChanged(now: string): void {
    if (!this.onShow || now === this.asked) return;
    this.asked = now;
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    this.take(this.screen === 'stats' ? await this.host.api.playersSlots() : await this.host.api.players());
  }

  private take(v: PlayersView): void {
    if (this.view && v.seq < this.view.seq) return;
    this.view = v;
    if (!this.onShow) return;
    this.draw();
  }

  private keep(): void {
    localStorage.setItem(STORE, JSON.stringify({ screen: this.screen, sort: this.sort, fight: this.fight }));
  }

  // ------------------------------------------------------------ drawing

  private draw(): void {
    const v = this.view;
    if (!v) return;
    const { page: _page, seq: _seq, rows: _rows, slots: _slots, progress: _p, slotProgress: _s, ...rest } = v;
    this.root.classList.toggle('no-side', isSimple() && !this.details);
    const side = JSON.stringify([rest, this.changing, this.draft, !!this.frame]);
    if (side !== this.drawnSide) {
      this.drawnSide = side;
      this.redraw(this.side, () => this.drawSide(v));
    }
    this.drawWebBar(v);
    const main = JSON.stringify([{ ...v, seq: 0, page: 0 }, this.screen, this.kind, this.sort, this.fight, this.details, this.rest]);
    if (main !== this.drawnMain) {
      this.drawnMain = main;
      this.redraw(this.main, () => this.drawMain(v));
    }
  }

  /** Draws a part anew, keeping its scroll place and the control in use. */
  private redraw(box: HTMLElement, parts: () => (HTMLElement | undefined)[]): void {
    const scroll = box.scrollTop;
    const active = document.activeElement;
    const key = active instanceof HTMLElement && box.contains(active) ? active.dataset.key : undefined;
    box.replaceChildren(...parts().filter((p): p is HTMLElement => !!p));
    box.scrollTop = scroll;
    if (key) box.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }

  private btn(text: string, cls: string, onClick: () => void, title?: string): HTMLButtonElement {
    const b = button(text, cls, onClick, title);
    b.dataset.key = text;
    return b;
  }

  private select(key: string, label: string, options: [string, string][], value: string, change: (v: string) => void): HTMLElement {
    const box = el('label', 'pl-field');
    const s = el('select');
    s.dataset.key = key;
    for (const [v, text] of options) {
      const o = el('option', undefined, text);
      o.value = v;
      o.selected = v === value;
      s.append(o);
    }
    s.addEventListener('change', () => change(s.value));
    box.append(el('span', undefined, label), s);
    return box;
  }

  // ------------------------------------------------------------ the side panel

  private drawSide(v: PlayersView): HTMLElement[] {
    if (!v.who) return [el('p', 'muted', 'The build you load shows here.')];
    const out: HTMLElement[] = [];
    const who = el('div', 'pl-who');
    who.append(el('h2', undefined, v.who.className), el('span', undefined, `${v.who.label}, level ${v.who.level}`));
    who.append(el('span', 'muted', v.who.listed ? `${v.who.skill}, ${shortDps(v.who.listed)} DPS as poe.ninja counts it` : v.who.skill));
    if (v.who.loadedAt) who.append(el('span', 'muted', `Loaded ${day(v.who.loadedAt)}.`));
    who.append(this.mineButton(v, 'btn small'));
    out.push(who);
    const measure = el('div', 'pl-measure');
    if (v.skills.length > 1) {
      measure.append(this.select('skill', 'Skill', v.skills.map((s) => [s.id, s.via ? `${s.name} (${s.via})` : s.name]), v.skill ?? '', (skill) => void this.host.api.playersPick({ skill }).then((n) => this.take(n))));
    }
    if (v.targets.length > 1) {
      measure.append(this.select('target', 'Measured by', v.targets.map((t) => [t.id, t.name]), v.target ?? '', (target) => void this.host.api.playersPick({ target }).then((n) => this.take(n))));
    }
    if (measure.childElementCount) out.push(measure);

    const ahead = el('section', 'pl-group');
    // Under 1,000 DPS there's no line to draw: the group is everyone.
    ahead.append(el('h3', undefined, v.ahead && !v.ahead.minDps ? 'Players of your build' : 'Players ahead of you'));
    if (v.ahead && v.ahead.players < FEW) ahead.append(el('span', 'pl-warn', 'So few players say little. Change the group to have more.'));
    if (v.ahead) ahead.append(el('b', 'pl-big', count(v.ahead.players)), el('span', 'muted', this.groupLine(v, v.ahead)), this.groupFacts(v, v.ahead));
    else ahead.append(el('span', 'muted', 'Not read yet.'));
    if (v.ahead) {
      ahead.append(
        this.btn(this.changing ? 'Keep this group' : 'Change group', 'btn small', () => {
          this.changing = !this.changing;
          this.draft = {};
          this.draw();
        }),
      );
      if (this.changing) ahead.append(this.changeForm(v, v.ahead));
    }
    out.push(ahead);

    if (v.ahead?.minDps) {
      const all = el('section', 'pl-group');
      all.append(el('h3', undefined, 'Everyone on this build'));
      if (v.everyone) all.append(el('b', 'pl-mid', count(v.everyone.players)), el('span', 'muted', this.groupLine(v, v.everyone)));
      else {
        all.append(el('span', 'muted', 'Read them too, and each bar gets a mark for how many of all players use a thing.'));
        all.append(this.btn('Read everyone', 'btn small', () => void this.openWeb({ kind: 'everyone' })));
      }
      out.push(all);
    }
    if (v.ahead) {
      const read = el('div', 'pl-read');
      read.append(el('span', undefined, `Read from the poe.ninja page you opened, ${day(v.ahead.at)}.`));
      const missing = [...new Set([...v.ahead.missing, ...(v.everyone?.missing ?? [])])];
      if (missing.length) read.append(el('span', 'pl-warn', `Not read to the end: ${andList(missing)}.`));
      read.append(this.btn('Open poe.ninja to update', 'btn gold small', () => void this.openWeb({ kind: 'ahead' })));
      out.push(read);
    }
    return out;
  }

  /** "Get Trapwright from poe.ninja": the character as poe.ninja has it now. */
  private mineButton(v: PlayersView, cls: string): HTMLButtonElement {
    const mine = v.mine ?? { url: 'https://poe.ninja/poe2/builds' };
    return this.btn(mine.name ? `Get ${mine.name} from poe.ninja` : 'Get my character from poe.ninja', cls, () => this.getMine(mine.url), 'Opens poe.ninja. Press \u201cCopy PoB code\u201d on your character\u2019s page and it loads here as poe.ninja has it now');
  }

  private getMine(url: string): void {
    if (this.host.loadBuild(url)) this.closeWeb();
  }

  private groupLine(v: PlayersView, g: PlayersGroupView): string {
    return g.minDps ? `Same build as yours, at ${shortDps(g.minDps)} DPS or more.` : `${v.who!.skill} ${v.who!.className}s, at any DPS.`;
  }

  private groupFacts(v: PlayersView, g: PlayersGroupView): HTMLElement {
    const list = el('dl', 'pl-facts');
    const row = (name: string, value: string) => list.append(el('dt', undefined, name), el('dd', undefined, value));
    row('Class', v.who!.className);
    row('Main skill', v.who!.skill);
    row('Weapons', g.weapons ?? 'Any');
    if (g.leftOut.length) row('Left out', `Players with ${andList(g.leftOut)}`);
    if (g.other.length) row('Also', g.other.join(', '));
    return list;
  }

  private changeForm(v: PlayersView, g: PlayersGroupView): HTMLElement {
    const form = el('div', 'pl-change');
    const own = Math.floor((v.who?.listed ?? 0) / 1000) * 1000;
    const steps = new Map<number, string>();
    if (own) for (const [times, words] of [[1, 'your DPS'], [1.5, '1.5 times yours'], [2, 'twice yours'], [4, '4 times yours']] as const) steps.set(Math.round((own * times) / 1000) * 1000, `${shortDps(own * times)} or more, ${words}`);
    if (g.minDps && !steps.has(g.minDps)) steps.set(g.minDps, `${shortDps(g.minDps)} or more`);
    form.append(this.select('minDps', 'DPS on poe.ninja', [...steps].sort((a, b) => a[0] - b[0]).map(([n, text]) => [String(n), text]), String(this.draft.minDps ?? g.minDps ?? own), (n) => this.edit({ minDps: Number(n) })));
    const weapons = new Set([...(g.weapons ? [g.weapons] : []), ...v.weapons.map((w) => w.name)]);
    const share = (n: string) => (v.weapons.length > 1 ? v.weapons.find((w) => w.name === n)?.percent : undefined);
    form.append(
      this.select('weapons', 'Weapons', [['', 'Any'], ...[...weapons].map((n): [string, string] => [n, share(n) === undefined ? n : `${n}, ${whole(share(n)!)}%`])], this.draft.weapons ?? g.weapons ?? '', (weaponsNow) => this.edit({ weapons: weaponsNow })),
    );
    const out = this.draft.leftOut ?? g.leftOut;
    const choices = v.uniques.filter((u) => !out.includes(u.name));
    if (choices.length) {
      form.append(this.select('leaveOut', 'Leave out players with', [['', 'Pick a unique'], ...choices.map((u): [string, string] => [u.name, `${u.name}, ${whole(u.percent)}%`])], '', (n) => n && this.edit({ leftOut: [...out, n] })));
    }
    if (out.length) {
      const chips = el('div', 'pl-chips');
      for (const n of out) chips.append(this.btn(`${n} \u00d7`, 'pl-chip', () => this.edit({ leftOut: out.filter((x) => x !== n) }), 'Count them again'));
      form.append(chips);
    }
    form.append(this.btn('Open poe.ninja with these', 'btn gold small', () => void this.openWeb({ kind: 'ahead', ...this.draft })));
    return form;
  }

  private edit(change: PlayersPage['draft']): void {
    this.draft = { ...this.draft, ...change };
    this.draw();
  }

  // ------------------------------------------------------------ poe.ninja, in the page

  private async openWeb(ask: PlayersOpen): Promise<void> {
    const r = await this.host.api.playersOpen(ask);
    if (!r.ok) {
      toast(r.message);
      return;
    }
    this.changing = false;
    this.draft = {};
    this.frameKind = ask.kind;
    this.frame?.remove();
    const wv = document.createElement('webview') as WebviewTag;
    wv.className = 'pl-frame';
    wv.setAttribute('partition', 'persist:poeninja-builds');
    wv.setAttribute('src', r.url);
    this.frame = wv;
    this.web.replaceChildren(el('div', 'pl-bar'), wv);
    this.web.hidden = false;
    this.main.hidden = true;
    this.draw();
  }

  private closeWeb(): void {
    if (!this.frame) return;
    this.frame.remove();
    this.frame = undefined;
    this.web.hidden = true;
    this.main.hidden = false;
    void this.host.api.playersClosed().then((v) => this.take(v));
  }

  private drawWebBar(v: PlayersView): void {
    const bar = this.web.querySelector<HTMLElement>('.pl-bar');
    if (!bar || !this.frame) return;
    const page = v.page;
    const sig = JSON.stringify([page, !!v.everyone]);
    if (bar.dataset.sig === sig) return;
    bar.dataset.sig = sig;
    const say = el('div', `pl-say ${page?.step ?? 'loading'}`);
    say.setAttribute('role', 'status');
    say.append(el('span', 'pl-dot'), el('span', undefined, page?.message ?? 'Opening poe.ninja...'));
    const buttons = el('div', 'pl-bar-buttons');
    if (page?.step === 'read') {
      // In Simple there's one thing to do next, so it's done.
      if (isSimple() && this.frameKind === 'ahead') {
        const read = this.frame;
        setTimeout(() => {
          if (this.frame === read) this.closeWeb();
        }, 900);
      }
      if (!isSimple() && this.frameKind === 'ahead' && v.ahead?.minDps && !v.everyone) buttons.append(this.btn('Read everyone too', 'btn', () => void this.openWeb({ kind: 'everyone' }), 'The same build at any DPS, for the marks on the bars'));
      buttons.append(this.btn('See what they run', 'btn gold', () => this.closeWeb()));
    } else if (page?.step === 'character' || page?.step === 'name') {
      const who = page.character;
      if (who) buttons.append(this.btn(`Load ${who.name} as my build`, 'btn gold', () => this.getMine(who.url)));
      buttons.append(this.btn('Back to the players', 'btn', () => void this.openWeb({ kind: this.frameKind })), this.btn('Close', 'btn ghost', () => this.closeWeb()));
    } else {
      if (page?.step === 'failed') buttons.append(this.btn('Read again', 'btn gold', () => void this.host.api.playersRead().then((n) => this.take(n))));
      buttons.append(this.btn('Close', 'btn ghost', () => this.closeWeb()));
    }
    bar.replaceChildren(say, buttons);
  }

  // ------------------------------------------------------------ the main area

  private drawMain(v: PlayersView): (HTMLElement | undefined)[] {
    if (v.state === 'no-build') return [this.blank('Load your build first', 'Then see what players of the same build wear.', this.mineButton(v, 'btn gold'), this.btn('Import a build', 'btn', () => this.host.importBuild()))];
    if (v.state === 'engine') return [this.blank('One moment', v.message ?? '')];
    const tabs = el('nav', 'pl-tabs');
    tabs.setAttribute('aria-label', 'Players like you');
    for (const [id, text] of (isSimple() ? [['run', 'What they wear'], ['stats', 'Best stats']] : [['run', 'What they run'], ['stats', 'Best stats by slot']]) as [Screen, string][]) {
      const b = this.btn(text, `pl-tab${this.screen === id ? ' on' : ''}`, () => {
        this.screen = id;
        this.keep();
        this.main.scrollTop = 0;
        this.draw();
        if (id === 'stats') void this.refresh();
      });
      b.setAttribute('aria-pressed', String(this.screen === id));
      tabs.append(b);
    }
    const trouble = v.message ? el('p', 'pl-trouble', v.message) : undefined;
    if (isSimple()) return [v.ahead || this.screen === 'stats' ? tabs : undefined, trouble, ...(this.screen === 'run' ? this.simpleRun(v) : this.statsScreen(v))];
    return [tabs, trouble, ...(this.screen === 'run' ? this.runScreen(v) : this.statsScreen(v))];
  }

  private blank(title: string, text: string, ...actions: HTMLElement[]): HTMLElement {
    const box = el('div', 'pl-blank');
    box.append(el('h2', undefined, title), el('p', undefined, text), ...actions);
    return box;
  }

  private head(title: string, text: string): HTMLElement {
    const head = el('header', 'pane-head pl-head');
    head.append(el('h2', undefined, title));
    if (text) head.append(el('p', undefined, text));
    return head;
  }

  private fights(label: string, now: Fight, pick: (f: Fight) => void): HTMLElement {
    const box = el('div', 'pl-fights');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', label);
    const set = el('div', 'pl-switch');
    for (const [id, text] of FIGHTS) {
      const b = this.btn(text, now === id ? 'on' : '', () => {
        pick(id);
        this.keep();
        this.draw();
      });
      b.setAttribute('aria-pressed', String(now === id));
      set.append(b);
    }
    box.append(el('span', 'muted', label), set);
    return box;
  }

  private progressLine(p: { done: number; total: number } | undefined, what: string): HTMLElement | undefined {
    if (!p) return undefined;
    const box = el('div', 'pl-progress');
    box.setAttribute('role', 'status');
    const bar = el('span', 'pl-progress-bar');
    const fill = el('i');
    fill.style.width = `${Math.round(((p.done + 0.5) / p.total) * 100)}%`;
    bar.append(fill);
    box.append(bar, el('span', 'muted', isSimple() ? `Trying each on your build: ${p.done + 1} of ${p.total}` : `Path of Building is trying ${what} ${p.done + 1} of ${p.total} on your build`));
    return box;
  }

  // ------------------------------------------------------------ Simple: what they wear, as cards

  private simpleRun(v: PlayersView): (HTMLElement | undefined)[] {
    if (!v.ahead) {
      const box = el('div', 'pl-blank up-start');
      const pic = el('div', 'up-start-pic');
      pic.append(icon('people'), icon('up'), icon('sword'));
      const go = this.btn('Show me', 'btn gold pl-start', () => void this.openWeb({ kind: 'ahead' }));
      box.append(pic, el('h2', undefined, 'What do stronger players wear?'), el('p', undefined, `poe.ninja opens here with ${v.who?.skill ?? ''} ${v.who?.className ?? ''}s who do more damage than you. The app tries what they wear on your build.`), go);
      return [box];
    }
    const strip = el('div', 'up-group');
    const words = el('span');
    words.append('Compared with ', el('b', undefined, `${count(v.ahead.players)} player${v.ahead.players === 1 ? '' : 's'}`), v.ahead.minDps ? ' stronger than you' : ' of your build');
    strip.append(icon('people'), words, this.btn(this.details ? 'Hide' : 'Who are they?', 'link', () => {
      this.details = !this.details;
      this.draw();
    }));
    if (v.ahead.players < FEW) strip.append(el('span', 'pl-warn', 'Too few to go by: pick a wider group.'));
    const gain = (r: PlayersRow) => r[this.sort] ?? (r.waiting ? -1000 : -2000);
    const byGain = [...v.rows].sort((a, b) => gain(b) - gain(a) || b.ahead - a.ahead);
    const good = byGain.filter((r) => !r.waiting && gain(r) >= 1);
    const others = byGain.filter((r) => !good.includes(r));
    const waiting = v.rows.some((r) => r.waiting);
    const top = el('div', 'up-top');
    top.append(strip, this.fights('For', this.sort, (f) => (this.sort = f)));
    const out: (HTMLElement | undefined)[] = [top, this.progressLine(v.progress, 'thing')];
    if (good.length) {
      const grid = el('div', 'up-cards');
      for (const r of good) grid.append(this.upgradeCard(r));
      out.push(grid);
    } else if (!waiting) out.push(el('p', 'pl-none', v.rows.length ? 'Nothing they wear beats yours for damage.' : 'You already have everything they commonly use.'));
    if (others.length && !waiting) {
      out.push(
        this.btn(this.rest ? 'Hide the rest' : `Popular, but no gain for you (${others.length})`, 'link up-rest', () => {
          this.rest = !this.rest;
          this.draw();
        }),
      );
      if (this.rest) {
        const grid = el('div', 'up-cards small');
        for (const r of others) grid.append(this.upgradeCard(r));
        out.push(grid);
      }
    }
    return out;
  }

  /** One thing they have and the build doesn't: its picture, what it adds, what it costs, how many use it. */
  private upgradeCard(r: PlayersRow): HTMLElement {
    const card = el('article', `up-card kind-${r.kind}`);
    card.dataset.name = r.name;
    if (r.note) card.title = r.note;
    const pic = el('span', 'up-pic');
    if (r.icon) {
      const img = el('img');
      img.src = r.icon;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => img.replaceWith(icon('gem')));
      pic.append(img);
    } else pic.append(icon(r.kind === 'anoint' ? 'rune' : 'gem'));
    const n = r[this.sort];
    const tone = r.waiting ? 'wait' : n === undefined ? 'none' : n >= 1 ? 'up' : n <= -1 ? 'down' : 'flat';
    card.append(pic, el('span', `up-gain ${tone}`, r.waiting ? '\u2026' : n === undefined ? 'Not tried' : tone === 'flat' ? 'No change' : `${percent(n)} damage`));
    card.append(el('b', `up-name pl-kind-${r.kind}`, r.name), el('small', 'up-kind', r.label));
    const facts = el('div', 'up-facts');
    const price = el('span', 'up-price');
    price.append(icon('coins'), r.price ?? 'No price');
    const use = el('span', 'up-use');
    use.title = `${whole(r.ahead)}% of the players you're compared with use it`;
    use.append(icon('people'), `${whole(r.ahead)}%`);
    facts.append(price, use);
    card.append(facts);
    if (r.kind === 'unique' || r.kind === 'jewel' || r.kind === 'lineage') {
      const find = this.btn('Find on trade', 'btn small', () => this.host.findOnTrade(r.name, r.kind === 'lineage'));
      find.dataset.key = `find-${r.name}`;
      card.append(find);
    }
    return card;
  }

  // ------------------------------------------------------------ what they run, as a table

  private runScreen(v: PlayersView): (HTMLElement | undefined)[] {
    if (!v.ahead) {
      const start = this.btn('Open poe.ninja', 'btn gold pl-start', () => void this.openWeb({ kind: 'ahead' }));
      const from = v.who?.listed && v.who.listed >= 1000 ? ` at ${shortDps(v.who.listed)} DPS or more` : '';
      return [
        this.blank(
          'See what players ahead of you run',
          `poe.ninja opens here, set to ${v.who?.skill ?? ''} ${v.who?.className ?? ''}s${from}. What you don\u2019t have is then tried on your build.`,
          start,
        ),
      ];
    }
    const s = v.standard;
    const have = s?.of ? `You already have ${s.have} of the ${s.of} uniques that 30% or more of them use. ` : '';
    const out: (HTMLElement | undefined)[] = [this.head('What they run that you don\u2019t', `${have}Each was tried on your build.`)];
    out.push(this.progressLine(v.progress, 'thing'));
    const tools = el('div', 'pl-tools');
    const chips = el('div', 'pl-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Show');
    const kinds = KINDS.filter(([k]) => v.rows.some((r) => r.kind === k));
    if (this.kind !== 'all' && !kinds.some(([k]) => k === this.kind)) this.kind = 'all';
    for (const [id, text] of [['all', 'Everything'] as ['all', string], ...kinds]) {
      const b = this.btn(text, `pl-chip${this.kind === id ? ' on' : ''}`, () => {
        this.kind = id;
        this.draw();
      });
      b.setAttribute('aria-pressed', String(this.kind === id));
      chips.append(b);
    }
    tools.append(
      chips,
      this.fights('Best first on', this.sort, (f) => (this.sort = f)),
    );
    if (v.rows.length) out.push(tools, this.table(v));
    else out.push(el('p', 'pl-none', 'Nothing: you have everything 10% or more of them use.'));
    out.push(this.footnote(v));
    if (v.owned.length) {
      const own = el('section', 'pl-own');
      const list = el('ul', 'pl-chips');
      for (const o of v.owned) {
        const li = el('li', 'pl-chip still');
        li.append(el('span', `pl-kind-${o.kind}`, o.name), el('span', 'muted', `${whole(o.ahead)}%`));
        list.append(li);
      }
      own.append(el('h3', undefined, 'You already run'), list);
      out.push(own);
    }
    return out;
  }

  private footnote(v: PlayersView): HTMLElement {
    const text = [v.everyone ? 'The gold bar is players ahead of you, the white mark is everyone on this build.' : 'The gold bar is how many of the players ahead of you use it.'];
    text.push(`DPS is ${v.measured ?? 'your skill'}${v.rage ? ', at full Rage' : ''}. Bosses are pinnacle bosses, maps are level 81 monsters.`);
    if (v.silent.length) text.push(`${andList(v.silent)} stay${v.silent.length === 1 ? 's' : ''} in your skill in every try: Path of Building sees no damage from ${v.silent.length === 1 ? 'it' : 'them'} as your build is set, so it can\u2019t weigh what giving ${v.silent.length === 1 ? 'it' : 'them'} up costs.`);
    return el('p', 'pl-foot', text.join(' '));
  }

  private table(v: PlayersView): HTMLElement {
    const box = el('div', 'pl-table');
    const table = el('table');
    const head = el('tr');
    for (const [text, cls] of [['Item', 'c-item'], ['Players ahead of you', 'c-use'], ['Your DPS,\nbosses', 'c-num'], ['Your DPS,\nmaps', 'c-num'], ['Price', 'c-num'], ['Verdict', 'c-verdict']] as const) {
      const th = el('th', cls, text);
      th.scope = 'col';
      head.append(th);
    }
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    const rank = (r: PlayersRow) => r[this.sort] ?? (r.waiting ? -1000 : -2000);
    const rows = v.rows.filter((r) => this.kind === 'all' || r.kind === this.kind).sort((a, b) => rank(b) - rank(a) || b.ahead - a.ahead);
    for (const r of rows) body.append(this.row(r));
    table.append(thead, body);
    box.append(table);
    return box;
  }

  private row(r: PlayersRow): HTMLElement {
    const tr = el('tr');
    const name = el('th', 'c-item');
    name.scope = 'row';
    const pic = el('span', 'pl-pic');
    if (r.icon) {
      const img = el('img');
      img.src = r.icon;
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      pic.append(img);
    }
    const words = el('div', 'pl-words');
    const title = el('span', 'pl-title');
    title.append(el('b', `pl-kind-${r.kind}`, r.name), el('small', 'muted', r.label));
    words.append(title);
    if (r.note) words.append(el('span', 'pl-note', r.note));
    const cell = el('div', 'pl-item');
    cell.append(pic, words);
    name.append(cell);
    tr.append(name);

    const use = el('td', 'c-use');
    const line = el('span', 'pl-use');
    line.append(el('b', undefined, `${whole(r.ahead)}%`));
    if (r.everyone !== undefined) line.append(el('small', 'muted', r.everyone ? `${whole(r.everyone)}% of everyone` : 'under 2% of everyone'));
    const bar = el('span', 'pl-usebar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('i');
    fill.style.width = `${r.ahead}%`;
    bar.append(fill);
    if (r.everyone !== undefined) {
      const mark = el('em');
      mark.style.left = `${r.everyone}%`;
      bar.append(mark);
    }
    use.append(line, bar);
    tr.append(use);

    for (const f of ['boss', 'map'] as const) {
      const n = r[f];
      tr.append(el('td', `c-num pl-gain ${r.waiting ? 'wait' : n === undefined ? 'none' : n >= 3 ? 'up' : n <= -3 ? 'down' : 'flat'}`, r.waiting ? '\u2026' : n === undefined ? 'Not tried' : percent(n)));
    }
    const price = el('td', 'c-num pl-price', r.price ?? '\u2013');
    if (!r.price) price.title = r.kind === 'support' ? 'Support gems are cut from uncut gems' : 'poe.ninja has no price for it';
    tr.append(price, el('td', `c-verdict tone-${r.waiting ? 'plain' : r.verdict.tone}`, r.waiting ? '' : r.verdict.text));
    return tr;
  }

  // ------------------------------------------------------------ best stats by slot

  private statsScreen(v: PlayersView): (HTMLElement | undefined)[] {
    const f = this.fight;
    const slots = v.slots ?? [];
    const known = slots.filter((s) => s[f]);
    const working = slots.some((s) => s.waiting);
    const title = known.length && !working ? roomHeadline(known.map((s) => ({ label: s.label, room: Math.max(s.boss!.room, s.map!.room) }))) : 'The best stats for each slot';
    const out: (HTMLElement | undefined)[] = [
      this.head(title, isSimple() ? '' : `Path of Building tried every stat each slot can roll. Numbers are ${v.measured ?? 'your skill'}, with a middle roll of the top tier.`),
      this.progressLine(v.slotProgress, 'slot'),
    ];
    if (!slots.length) return out;
    const tools = el('div', 'pl-tools end');
    tools.append(
      this.fights(isSimple() ? 'For' : 'Best stats for', f, (n) => (this.fight = n)),
    );
    out.push(tools);
    const room = (s: PlayersSlotView) => (s.boss && s.map ? Math.max(s.boss.room, s.map.room) : 0);
    const cards = slots.filter((s) => s.waiting || s.error || room(s) >= ROOM_FROM).sort((a, b) => Number(!!a.waiting) - Number(!!b.waiting) || room(b) - room(a));
    const grid = el('div', 'pl-cards');
    for (const s of cards) grid.append(this.card(s, f));
    out.push(grid);
    const others = slots.filter((s) => !cards.includes(s));
    // Little to gain: the item is there already, or damage doesn't roll there.
    const there = others.filter((s) => (['boss', 'map'] as const).some((k) => s[k]!.best >= ROOM_FROM && s[k]!.yours >= s[k]!.best / 2));
    const rest = others.filter((s) => !there.includes(s));
    if (there.length) {
      const line = el('section', 'pl-rest');
      line.append(el('h3', undefined, this.slotNames(there)), el('p', undefined, `Yours ${there.length === 1 ? 'is' : 'are'} about as good for damage as ${there.length === 1 ? 'it gets' : 'they get'}.`));
      out.push(line);
    }
    if (rest.length) {
      const line = el('section', 'pl-rest');
      const most = rest.map((s) => [s, room(s)] as const).filter(([, r]) => r >= 1).map(([s, r]) => `${s.label.toLowerCase()} ${whole(r)}%`);
      line.append(el('h3', undefined, this.slotNames(rest)));
      line.append(el('p', undefined, `Leave ${rest.length === 1 ? 'this' : 'these'} for defence. ${most.length ? `The best damage stats add little: ${andList(most)}.` : 'No stat that rolls there adds damage worth having.'}`));
      out.push(line);
    }
    if (v.uniqueSlots?.length) {
      const line = el('section', 'pl-rest');
      line.append(el('h3', undefined, 'Uniques'), el('p', undefined, `${andList(v.uniqueSlots.map((u) => u.item))} ${v.uniqueSlots.length === 1 ? 'has its' : 'have their'} own fixed stats, so there\u2019s nothing to compare here. \u201cWhat they run\u201d tries others in ${v.uniqueSlots.length === 1 ? 'its' : 'their'} place.`));
      out.push(line);
    }
    return out;
  }

  private slotNames(slots: PlayersSlotView[]): string {
    return andList(slots.map((s, i) => (i ? s.label.toLowerCase() : s.label)));
  }

  private card(s: PlayersSlotView, f: Fight): HTMLElement {
    const card = el('section', 'pl-card');
    const head = el('div', 'pl-card-head');
    head.append(el('h3', undefined, s.label), el('span', `rarity-text-${(s.rarity ?? 'rare').toLowerCase()}`, s.item ?? ''));
    card.append(head);
    if (s.waiting) {
      card.append(el('p', 'muted', 'Waiting for Path of Building...'));
      return card;
    }
    if (s.error || !s.boss || !s.map) {
      card.append(el('p', 'pl-warn', s.error ?? 'This slot couldn\u2019t be worked out.'));
      return card;
    }
    const now = s[f]!;
    const gain = el('p', 'pl-room');
    const [first, second] = f === 'map' ? [`${percent(s.map.room)} in maps`, `${percent(s.boss.room)} on bosses`] : [`${percent(s.boss.room)} on bosses`, `${percent(s.map.room)} in maps`];
    gain.append(el('b', undefined, isSimple() ? `${percent(s[f]!.room)} damage` : `${first}, ${second}`), ' to gain');
    const bar = el('span', 'pl-havebar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('i');
    fill.style.width = `${now.best > 0 ? Math.min(100, Math.max(0, (now.yours / now.best) * 100)) : 0}%`;
    bar.append(fill);
    const ends = el('div', 'pl-ends muted');
    ends.append(el('span', undefined, `Yours gives ${percent(now.yours)}`), el('span', undefined, `Best gives ${percent(now.best)}`));
    card.append(gain, bar, ends);
    const lines = (s.lines?.[f] ?? []).slice(0, isSimple() ? 4 : undefined);
    const top = Math.max(1, ...lines.map((l) => l.gain));
    const list = el('ul', 'pl-stats');
    for (const l of lines) list.append(this.stat(l, top));
    card.append(list);
    if (!isSimple()) card.append(el('p', 'pl-card-foot', s.foot?.[f] ?? ''));
    if (lines.length) {
      const find = this.btn('Find one on trade', 'btn gold small', () => void this.findOne(s.slot), 'Opens the Trade market with these stats: at least half of them');
      find.dataset.key = `trade-${s.slot}`;
      card.append(find);
    }
    return card;
  }

  private stat(l: PlayersStatLine, top: number): HTMLElement {
    const li = el('li', l.have ? 'have' : '');
    const name = el('span', 'pl-stat-name', l.text);
    if (l.have) name.append(el('small', undefined, 'yours'));
    if (l.from === 'Desecrated') name.append(el('small', undefined, 'desecrated'));
    const bar = el('span', 'pl-statbar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = el('i', `t-${l.tone}`);
    fill.style.width = `${Math.round((l.gain / top) * 100)}%`;
    bar.append(fill);
    li.append(name, bar, el('b', undefined, percent(l.gain)));
    return li;
  }

  private async findOne(slot: string): Promise<void> {
    const r = await this.host.api.playersTrade(slot, this.fight);
    if (r.ok) this.host.api.openMarket(r.url);
    else toast(r.message);
  }
}
