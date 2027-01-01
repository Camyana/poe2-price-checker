/**
 * The Path of Building page's Skills tab: every skill of the build with its
 * supports, and beside them the gem picked, to swap it, set its level and
 * quality or take it out. The gems that fit are ranked by what each does to
 * the skill's DPS, and every change is made and worked out by Path of
 * Building (src/pob-engine/gems.lua, over `window.tradeMarket`).
 *
 * In Simple a skill is its gem and a row of round supports, and what's
 * beside them is the list to swap from, best first; the DPS settings, level,
 * quality and Compare's picks are Advanced's.
 *
 * The tab keeps its elements between updates, so a search being typed and
 * the lists' scroll stay put; `refresh` redraws only what an update changed.
 */
import { leadGem, pickRows, SUPPORTS_MAX, tipSpans, type EngineGem, type EngineGroup, type GemEdit, type GemTarget, type GemTipLine } from '../../core/pob/gems';
import type { BuildState, GemData, GemTipInput, GemView, TradeMarketBridge, TradeMarketState } from '../../shared/trade-market-ipc';
import { gemIcon } from '../trade-market/compare-view';
import { shortNumber } from '../../core/pob/vitals';
import { el } from '../trade-market/doll';
import { icon as picture } from '../trade-market/icons';
import { isSimple } from '../trade-market/mode';
import { button, toast } from '../trade-market/ui';
import { buildChanges, changeCounts, countWords, editDone } from './changes';

/** DPS is worked out for this many gems at a time, so a change made meanwhile doesn't wait for the whole list. */
const RANK_STEP = 24;

export interface GemsTabOptions {
  api: TradeMarketBridge;
  state(): TradeMarketState | null;
  apply(state: TradeMarketState): void;
  /** Compare shows DPS for these skills. */
  pickSkills(ids: string[]): void;
  /** Compare shows this many skills at most. */
  pickMax: number;
}

/** What's open beside the skills: a gem of the build, a free support socket, a meta gem's free skill socket, or a new skill. */
type Place = { kind: 'gem'; group: number; gem: number } | { kind: 'support'; group: number } | { kind: 'inner'; group: number } | { kind: 'skill' };

/** What fits in the place open, and the DPS worked out so far. */
interface Offer {
  key: string;
  fits?: Set<string>;
  targets: GemTarget[];
  own: boolean;
  target?: GemTarget;
  dps: Map<string, number>;
  partly: Set<string>;
  /** Gems whose DPS is being worked out. */
  total: number;
  error?: string;
}

const PROBLEMS: Record<NonNullable<EngineGem['problem']>, string> = {
  superseded: 'A stronger support of its kind is in this skill',
  unused: "Can't support this skill",
  unknown: "Path of Building doesn't know this gem",
};

const whole = (n: number) => Math.round(n).toLocaleString('en-GB');

function gemView(g: Pick<EngineGem, 'name' | 'support' | 'icon' | 'colour'>): GemView {
  return { name: g.name, support: g.support, ...(g.support ? {} : { active: true }), ...(g.icon ? { icon: g.icon } : {}), ...(g.colour ? { colour: g.colour } : {}) };
}

const samePlace = (a: Place | undefined, b: Place | undefined) => JSON.stringify(a) === JSON.stringify(b);

export class GemsTab {
  readonly root = el('div', 'gems-tab');
  private readonly left = el('div', 'gems-skills');
  private readonly right = el('aside', 'gems-side');
  private place?: Place;
  private side: 'gem' | 'changes' = 'gem';
  private query = '';
  private sort: 'dps' | 'name' = 'dps';
  /** Skill gems: only those the weapons worn can use. */
  private usable = true;
  /** The part each skill's DPS is measured on, when it isn't the biggest ("skill:statSet" by group). */
  private readonly measured = new Map<number, string>();
  /** Every gem there is, once Path of Building listed them. */
  private gems?: GemData[];
  private gemsAsked = false;
  private gemsError?: string;
  private offer?: Offer;
  /** A change is on its way. */
  private busy?: { id?: string };
  private leftDrawn = '';
  private rightDrawn = '';
  private readonly rows = new Map<string, { row: HTMLButtonElement; change: HTMLElement; note: HTMLElement }>();
  private list?: HTMLElement;
  private status?: HTMLElement;
  private overList = false;
  private tip?: HTMLElement;
  private tipFor = '';
  /** What the tooltip on show is about. */
  private tipBy?: HTMLElement;
  private readonly tips = new Map<string, Promise<GemTipLine[]>>();
  private tipTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly o: GemsTabOptions) {
    this.root.append(this.left, this.right);
    this.root.addEventListener('mouseleave', () => this.hideTip());
  }

  private get build(): BuildState | undefined {
    return this.o.state()?.build;
  }

  private group(index: number): EngineGroup | undefined {
    return this.build?.gems?.groups.find((g) => g.index === index);
  }

  /** The gem open, when it's still in the build. */
  private get gem(): EngineGem | undefined {
    const p = this.place;
    return p?.kind === 'gem' ? this.group(p.group)?.gems.find((g) => g.index === p.gem) : undefined;
  }

  /** Opens "What your changes do". */
  showChanges(): void {
    this.side = 'changes';
    this.refresh();
  }

  undo(): void {
    if (this.busy || !this.build?.edits?.undo.gems) return;
    this.busy = {};
    this.refresh();
    void this.o.api.undoBuildEdit('gems').then((r) => {
      this.busy = undefined;
      if (!editDone(r, this.o.apply)) this.refresh();
    });
  }

  /** Simple or Advanced was picked: everything is drawn again. */
  modeChanged(): void {
    this.leftDrawn = this.rightDrawn = '';
    this.hideTip();
  }

  /** Closes the gem open (Escape). False when nothing was. */
  close(): boolean {
    this.hideTip();
    if (!this.place) return false;
    this.open(undefined);
    return true;
  }

  /** Draws what the page's state changed. */
  refresh(): void {
    const b = this.build;
    if (!b?.gems) return;
    // The gem open may have gone with a change (Undo, another build).
    const p = this.place;
    if (p && ((p.kind === 'gem' && !this.gem) || (p.kind !== 'skill' && !this.group(p.group)))) this.place = undefined;
    const counts = changeCounts(b);
    if (this.side === 'changes' && !counts.all && !b.edits?.undo.gems) this.side = 'gem';
    this.fetchGems();
    const left = JSON.stringify([b.gems, !!this.gems, b.skills?.map((s) => s.id), b.picked, b.damage, this.place, !!this.busy]);
    if (left !== this.leftDrawn) {
      this.leftDrawn = left;
      this.drawSkills(b);
    }
    this.fetchOffer();
    const right = JSON.stringify([
      this.side,
      this.place,
      b.gems.key,
      !!this.busy,
      counts,
      this.side === 'changes' ? [b.edits, b.picked, b.engine, b.skills?.map((s) => s.id)] : [this.offer?.key, this.offer?.targets.length, this.offer?.error, this.gems?.length, this.gemsError],
    ]);
    if (right !== this.rightDrawn) {
      this.rightDrawn = right;
      this.drawSide(b);
    }
    // Its gem was drawn again or is gone: no mouseleave comes for it.
    if (this.tipBy && !this.tipBy.isConnected) this.hideTip();
  }

  private open(place: Place | undefined): void {
    if (!samePlace(place, this.place)) this.query = '';
    this.place = place;
    this.side = 'gem';
    this.hideTip();
    this.refresh();
  }

  /** Sends one change; `next` is what's open once it's made (what's open now when left out, null for nothing). */
  private edit(edit: GemEdit, next: Place | null = this.place ?? null, id?: string): void {
    if (this.busy) return;
    this.busy = id ? { id } : {};
    this.hideTip();
    this.refresh();
    if (id) this.drawList();
    void this.o.api.gemEdit(edit).then((r) => {
      this.busy = undefined;
      if (r.ok) {
        const open = next ?? undefined;
        if (!samePlace(open, this.place)) this.query = '';
        this.place = open;
      }
      if (!editDone(r, this.o.apply)) this.refresh();
      this.left.querySelector('.gem-group.on')?.scrollIntoView({ block: 'nearest' });
    });
  }

  // ---------------------------------------------------------------- the skills

  private drawSkills(b: BuildState): void {
    const gems = b.gems!;
    const top = this.left.scrollTop;
    this.left.replaceChildren();
    const bar = el('div', 'gems-bar');
    const max = gems.slotsMax ?? 0;
    const count = el('span', `gems-count${max && gems.slotsUsed > max ? ' over' : ''}`);
    count.append(el('b', undefined, max ? `${gems.slotsUsed} of ${max}` : String(gems.slotsUsed)), ' skill gems');
    if (max && gems.slotsUsed > max) count.title = `The game has room for ${max}: turn one off or take it out`;
    if (isSimple()) {
      this.left.append(this.simpleSkills(b));
      this.left.classList.toggle('busy', !!this.busy);
      this.left.scrollTop = top;
      return;
    }
    bar.append(count, el('span', 'muted', `${b.picked.length} of ${this.o.pickMax} shown in Compare`));
    this.left.append(bar);
    const grid = el('div', 'gem-groups');
    // The main skill first, the weapons' basic attacks last, the rest as Path of Building has them.
    const order = (g: EngineGroup) => (g.main ? 0 : g.source?.kind === 'other' ? 2 : 1);
    for (const g of [...gems.groups].sort((x, y) => order(x) - order(y))) grid.append(this.groupCard(g, b));
    const add = button('', `gem-new${this.place?.kind === 'skill' ? ' on' : ''}`, () => this.open({ kind: 'skill' }));
    add.append(el('span', 'gem-hole', '+'), el('b', undefined, 'Add a skill'), el('small', undefined, 'Try any skill gem in your build'));
    grid.append(add);
    this.left.append(grid);
    this.left.classList.toggle('busy', !!this.busy);
    this.left.scrollTop = top;
  }

  /** Simple: the main skill big, the others under it, each its gem and a row of supports. Basic attacks aren't listed. */
  private simpleSkills(b: BuildState): HTMLElement {
    const box = el('div', 'sk-list');
    const groups = b.gems!.groups.filter((g) => g.source?.kind !== 'other' || g.main);
    const main = groups.find((g) => g.main);
    if (main) box.append(el('h3', undefined, 'Main skill'), this.simpleCard(main, b));
    const others = groups.filter((g) => g !== main);
    if (others.length) box.append(el('h3', undefined, 'Other skills'));
    const grid = el('div', 'sk-grid');
    for (const g of others) grid.append(this.simpleCard(g, b));
    const add = button('', `sk-card sk-new${this.place?.kind === 'skill' ? ' on' : ''}`, () => this.open({ kind: 'skill' }));
    add.append(el('span', 'gem-hole', '+'), el('b', undefined, 'Add a skill'));
    grid.append(add);
    box.append(grid);
    return box;
  }

  private simpleCard(g: EngineGroup, b: BuildState): HTMLElement {
    const lead = leadGem(g);
    const at = this.place && this.place.kind !== 'skill' && this.place.group === g.index;
    const card = el('article', `sk-card gem-group${at ? ' on' : ''}${g.enabled ? '' : ' off'}${g.main ? ' main' : ''}`);
    card.dataset.group = String(g.index);
    if (lead) {
      const big = button('', `gem-lead${this.isOpen(g, lead) ? ' on' : ''}${lead.enabled ? '' : ' off'}`, () => this.open({ kind: 'gem', group: g.index, gem: lead.index }));
      big.setAttribute('aria-label', lead.name);
      const icon = gemIcon(gemView(lead), 'big');
      icon.removeAttribute('title');
      big.append(icon);
      this.tipOn(big, { group: g.index, gem: lead.index });
      card.append(big);
    }
    const words = el('div', 'sk-words');
    const name = el('div', 'sk-name');
    name.append(el('b', undefined, lead?.name ?? (g.name || 'Skill')));
    if (!g.enabled) name.append(button('Turned off', 'skill-tag', () => this.edit({ op: 'enableSkill', group: g.index, enabled: true }), 'Turn it on'));
    else if (g.source?.name || g.source?.kind === 'tree') name.append(el('small', undefined, g.source.kind === 'tree' ? 'from your passives' : `from ${g.source.name}`));
    words.append(name);
    const row = el('div', 'sk-supports');
    const others = lead ? g.gems.filter((x) => x !== lead) : g.gems;
    for (const gem of others) {
      const s = button('', `gem-support${this.isOpen(g, gem) ? ' on' : ''}${gem.enabled ? '' : ' off'}${gem.problem ? ' problem' : ''}`, () => this.open({ kind: 'gem', group: g.index, gem: gem.index }));
      s.setAttribute('aria-label', gem.problem ? `${gem.name}: ${PROBLEMS[gem.problem]}` : gem.name);
      const icon = gemIcon(gemView(gem), 'small');
      icon.removeAttribute('title');
      s.append(icon);
      if (gem.problem) s.append(el('i', 'sk-bad', '!'));
      this.tipOn(s, { group: g.index, gem: gem.index });
      row.append(s);
    }
    const empty = (place: Place, hint: string) => {
      const add = button('', `gem-support add${samePlace(place, this.place) ? ' on' : ''}`, () => this.open(place), hint);
      add.setAttribute('aria-label', hint);
      add.append(el('span', 'gem-hole', '+'));
      row.append(add);
    };
    if (lead && this.isMeta(lead) && !others.some((x) => !x.support)) empty({ kind: 'inner', group: g.index }, 'Put a skill in it');
    if (g.gems.filter((x) => x.support).length < SUPPORTS_MAX) empty({ kind: 'support', group: g.index }, 'Add a support');
    words.append(row);
    card.append(words);
    if (g.main && b.damage) {
      const dps = el('div', 'sk-dps');
      dps.append(el('b', undefined, shortNumber(b.damage.dps)), el('small', undefined, 'damage a second'));
      card.append(dps);
    }
    return card;
  }

  private groupCard(g: EngineGroup, b: BuildState): HTMLElement {
    const lead = leadGem(g);
    const at = this.place && this.place.kind !== 'skill' && this.place.group === g.index;
    const card = el('article', `gem-group${at ? ' on' : ''}${g.enabled ? '' : ' off'}${g.main ? ' main' : ''}`);
    card.dataset.group = String(g.index);
    const bar = el('div', 'sp-bar');
    bar.append(el('div', 'skill-name', lead?.name ?? (g.name || 'Skill')));
    if (lead && !lead.support && lead.level) {
      const level = el('span', 'sp-level', 'Level: ');
      level.append(el('b', undefined, String(lead.total ?? lead.level)));
      if (lead.total && lead.total !== lead.level) level.title = `Level ${lead.level} gem, ${lead.total} with what your gear and passives add`;
      bar.append(level);
    }
    card.append(bar);
    const band = el('div', 'sp-band gem-band');
    const others = lead ? g.gems.filter((x) => x !== lead) : g.gems;
    if (lead) {
      const big = button('', `gem-lead${this.isOpen(g, lead) ? ' on' : ''}${lead.enabled ? '' : ' off'}`, () => this.open({ kind: 'gem', group: g.index, gem: lead.index }));
      big.setAttribute('aria-label', lead.name);
      const icon = gemIcon(gemView(lead), 'big');
      icon.removeAttribute('title');
      big.append(icon);
      if (lead.quality) big.append(el('small', undefined, `${lead.quality}%`));
      this.tipOn(big, { group: g.index, gem: lead.index });
      band.append(big);
    }
    const rows = el('div', 'gem-supports');
    for (const gem of others) {
      const row = button('', `gem-support${this.isOpen(g, gem) ? ' on' : ''}${gem.enabled ? '' : ' off'}${gem.problem ? ' problem' : ''}`, () => this.open({ kind: 'gem', group: g.index, gem: gem.index }));
      const icon = gemIcon(gemView(gem), 'mid');
      icon.removeAttribute('title');
      const words = el('span', 'gem-words');
      words.append(el('span', 'gem-name', gem.name));
      const note = gem.enabled ? (gem.problem ? PROBLEMS[gem.problem] : '') : 'Off';
      if (note) words.append(el('small', undefined, note));
      row.append(icon, words);
      this.tipOn(row, { group: g.index, gem: gem.index });
      rows.append(row);
    }
    // A meta gem (Projected Mirage) uses another skill put in it.
    if (lead && this.isMeta(lead) && !others.some((x) => !x.support)) {
      const add = button('', `gem-support add${this.place?.kind === 'inner' && this.place.group === g.index ? ' on' : ''}`, () => this.open({ kind: 'inner', group: g.index }));
      add.append(el('span', 'gem-hole', '+'), el('span', 'gem-words', 'Put a skill in it'));
      rows.append(add);
    }
    if (g.gems.filter((x) => x.support).length < SUPPORTS_MAX) {
      const on = this.place?.kind === 'support' && this.place.group === g.index;
      const add = button('', `gem-support add${on ? ' on' : ''}`, () => this.open({ kind: 'support', group: g.index }));
      add.append(el('span', 'gem-hole', '+'), el('span', 'gem-words', 'Add a support'));
      rows.append(add);
    }
    band.append(rows);
    card.append(band);
    if (g.problem && g.enabled) card.append(el('p', 'gem-problem', g.problem));
    card.append(this.groupFoot(g, b));
    return card;
  }

  private isMeta(gem: EngineGem): boolean {
    return /\bMeta\b/.test(this.gems?.find((g) => g.id === gem.id)?.tags ?? '');
  }

  private isOpen(g: EngineGroup, gem: EngineGem): boolean {
    return this.place?.kind === 'gem' && this.place.group === g.index && this.place.gem === gem.index;
  }

  /** Under a skill: where it comes from, which of its skills Compare shows, and what can be done with the whole skill. */
  private groupFoot(g: EngineGroup, b: BuildState): HTMLElement {
    const foot = el('div', 'gem-foot');
    const tags = el('div', 'skill-tags');
    if (g.main) tags.append(el('span', 'skill-tag main', '★ Main skill'));
    if (!g.enabled) tags.append(el('span', 'skill-tag', 'Turned off'));
    if (g.source) tags.append(el('span', 'skill-tag', g.source.kind === 'tree' ? 'From your passives' : g.source.kind === 'other' ? 'Basic attack' : `From ${g.source.name ?? 'your gear'}`));
    if (g.weaponSets?.length === 1) tags.append(el('span', 'skill-tag', `Weapon set ${g.weaponSets[0]}`));
    // The skill itself; those that come with it (a mirage's copy) are in the lists Compare and the changes have.
    const mine = (b.skills ?? []).filter((s) => Number(s.id.split(':')[0]) === g.index);
    const own = mine.find((s) => s.name === leadGem(g)?.name) ?? mine[0];
    if (own) {
      const on = b.picked.includes(own.id);
      const chip = button(on ? '✓ In Compare' : '+ Compare', `skill-tag pick${on ? ' sel' : ''}`, () => this.toggleSkill(own.id, on), on ? 'Its DPS shows in Compare and in what your changes do: click to take it off' : 'Show its DPS in Compare and in what your changes do');
      chip.dataset.skill = own.id;
      chip.setAttribute('aria-pressed', String(on));
      tags.append(chip);
    }
    if (tags.childElementCount) foot.append(tags);
    const tools = el('div', 'gem-tools');
    if (!g.main && g.enabled && mine.length) tools.append(button('Make main', 'link', () => this.edit({ op: 'main', group: g.index }), "The numbers on the left are your main skill's"));
    tools.append(button(g.enabled ? 'Turn off' : 'Turn on', 'link', () => this.edit({ op: 'enableSkill', group: g.index, enabled: !g.enabled })));
    if (!g.source) tools.append(button('Take out', 'link danger', () => this.edit({ op: 'removeSkill', group: g.index }, null), 'Take the skill and its supports out of the build'));
    foot.append(tools);
    return foot;
  }

  private toggleSkill(id: string, on: boolean): void {
    const b = this.build!;
    const ids = b.picked.filter((x) => x !== id);
    if (!on) {
      if (ids.length >= this.o.pickMax) {
        toast(`Compare shows ${this.o.pickMax} skills at most: take one off first.`);
        return;
      }
      ids.push(id);
    }
    this.o.pickSkills(ids);
  }

  // ---------------------------------------------------------------- beside them

  private drawSide(b: BuildState): void {
    const find = this.right.querySelector<HTMLInputElement>('.gem-find');
    const typing = find && document.activeElement === find ? { from: find.selectionStart ?? 0, to: find.selectionEnd ?? 0 } : undefined;
    const scrolls = new Map([...this.right.querySelectorAll<HTMLElement>('[data-scroll]')].map((n) => [n.dataset.scroll!, n.scrollTop]));
    this.list = undefined;
    this.status = undefined;
    this.right.replaceChildren();
    const counts = changeCounts(b);
    const tabs = el('div', 'tree-side-tabs');
    const tab = (id: 'gem' | 'changes', label: string, count = 0) => {
      const t = button(label, `tree-side-tab${this.side === id ? ' on' : ''}`, () => {
        this.side = id;
        this.refresh();
      });
      t.dataset.side = id;
      if (count) t.append(el('span', 'cmp-tab-count', String(count)));
      tabs.append(t);
    };
    tab('gem', this.place?.kind === 'skill' || this.place?.kind === 'inner' ? 'Add a skill' : this.place?.kind === 'support' ? 'Add a support' : 'Gem');
    tab('changes', 'Your changes', counts.all);
    this.right.append(tabs);
    const body = el('div', 'gems-side-body');
    body.dataset.scroll = `body-${this.side}`;
    if (this.side === 'changes') {
      body.append(
        ...buildChanges(b, 'gems', {
          api: this.o.api,
          apply: this.o.apply,
          pickSkills: this.o.pickSkills,
          gemPicture: (name) => this.gems?.find((g) => g.name === name)?.icon,
        }),
      );
    } else if (!this.place) body.append(this.hint(b));
    else body.append(...this.gemPane(b));
    this.right.append(body);
    for (const n of this.right.querySelectorAll<HTMLElement>('[data-scroll]')) n.scrollTop = scrolls.get(n.dataset.scroll!) ?? 0;
    if (typing) {
      const next = this.right.querySelector<HTMLInputElement>('.gem-find');
      next?.focus();
      next?.setSelectionRange(typing.from, typing.to);
    }
  }

  private hint(b: BuildState): HTMLElement {
    const box = el('div', 'gems-hint');
    const main = b.gems?.groups.find((g) => g.main);
    const lead = main && leadGem(main);
    const support = main?.gems.find((g) => g.support);
    const step = (picture: HTMLElement, title: string, text: string) => {
      const row = el('div', 'howto-step');
      const words = el('div');
      words.append(el('b', undefined, title), el('p', undefined, text));
      row.append(picture, words);
      box.append(row);
    };
    const pic = (g: EngineGem | undefined, fallback: string) => {
      const icon = g ? gemIcon(gemView(g), 'small') : el('span', 'gem-hole', fallback);
      icon.removeAttribute('title');
      const p = el('span', 'gems-hint-pic');
      p.append(icon);
      return p;
    };
    step(pic(support, '◆'), 'Click a small gem', 'See what beats it, best first.');
    step(pic(undefined, '+'), 'Click +', 'Add one more. A skill takes five.');
    step(pic(lead, '◆'), 'Click a big gem', 'Swap the whole skill.');
    box.append(el('p', 'muted small', 'Just trying: nothing changes in game, and Undo takes it back.'));
    return box;
  }

  private gemPane(b: BuildState): HTMLElement[] {
    const place = this.place!;
    const out: HTMLElement[] = [];
    const group = place.kind === 'skill' ? undefined : this.group(place.group);
    const gem = this.gem;
    const skill = group && leadGem(group);
    if (gem && group) out.push(this.gemHead(gem, group));
    else if (skill) out.push(el('p', 'gems-lead', place.kind === 'inner' ? `The skill ${skill.name} uses.` : `For ${skill.name}.`));
    else out.push(el('p', 'gems-lead', 'Pick one, then add its supports.'));
    if (gem?.granted) {
      const from = group?.source?.kind === 'tree' ? 'your passives' : (group?.source?.name ?? 'your gear');
      out.push(el('p', 'gem-locked', `Comes with ${from}. Only its supports can change.`));
      return out;
    }
    const support = place.kind === 'support' || !!gem?.support;
    if (gem) out.push(el('h3', 'gems-swap', support ? 'Swap it for' : 'Swap it for another skill'));
    if (place.kind === 'skill' && b.gems?.slotsMax && b.gems.slotsUsed >= b.gems.slotsMax) {
      out.push(el('p', 'gem-locked', `All ${b.gems.slotsMax} skill slots are used: one has to come out for it.`));
    }
    const tools = el('div', 'gem-pick-tools');
    const find = el('input', 'gem-find') as HTMLInputElement;
    find.type = 'search';
    find.placeholder = support ? 'Find a support' : 'Find a skill';
    find.setAttribute('aria-label', support ? 'Find a support' : 'Find a skill');
    find.value = this.query;
    find.addEventListener('input', () => {
      this.query = find.value;
      this.drawList();
    });
    tools.append(find);
    if (support && !isSimple()) {
      const seg = el('div', 'tree-sets');
      for (const [id, label] of [['dps', 'DPS'], ['name', 'Name']] as const) {
        const s = button(label, `seg-btn${this.sort === id ? ' on' : ''}`, () => {
          this.sort = id;
          for (const x of seg.children) x.classList.toggle('on', x === s);
          this.drawList();
        }, id === 'dps' ? 'Most DPS first' : 'By name');
        seg.append(s);
      }
      tools.append(seg);
    }
    out.push(tools);
    if (isSimple()) {
      // One order (best first), one measure (the part that does most), only what the weapons can use.
    } else if (!support) {
      const label = el('label', 'gem-usable');
      const box = el('input') as HTMLInputElement;
      box.type = 'checkbox';
      box.checked = this.usable;
      box.addEventListener('change', () => {
        this.usable = box.checked;
        this.drawList();
      });
      label.append(box, 'Only what my weapons can use');
      out.push(label);
    } else {
      const measure = this.measureLine();
      if (measure) out.push(measure);
    }
    const error = this.gemsError ?? this.offer?.error;
    if (error) {
      const box = el('div', 'pob-notice failed');
      box.append(el('b', undefined, "Path of Building didn't list the gems"), el('p', undefined, error));
      box.append(
        button('Try again', 'btn ghost small', () => {
          this.gemsAsked = false;
          this.gemsError = undefined;
          this.offer = undefined;
          this.refresh();
        }),
      );
      out.push(box);
      return out;
    }
    this.status = el('div', 'gem-status');
    this.list = el('div', 'gem-list');
    this.list.dataset.scroll = `list-${JSON.stringify(place)}`;
    this.list.addEventListener('mouseenter', () => (this.overList = true));
    this.list.addEventListener('mouseleave', () => {
      this.overList = false;
      this.drawList();
    });
    this.rows.clear();
    out.push(this.status, this.list);
    this.drawList();
    return out;
  }

  /** The gem open: its picture and name, its level and quality, off and out. */
  private gemHead(gem: EngineGem, group: EngineGroup): HTMLElement {
    const at = { group: group.index, gem: gem.index };
    const box = el('section', 'gem-open');
    const head = el('div', 'gem-open-head');
    const icon = gemIcon(gemView(gem), 'big');
    icon.removeAttribute('title');
    this.tipOn(icon, at);
    const words = el('div', 'gem-open-words');
    words.append(el('h3', undefined, gem.name));
    const known = this.gems?.find((g) => g.id === gem.id);
    if (gem.support) words.append(el('small', undefined, `${gem.lineage ? 'Lineage support' : 'Support'} in ${leadGem(group)?.name ?? 'this skill'}`));
    else if (known?.tags) words.append(el('small', undefined, known.tags));
    if (known?.description) words.append(el('p', undefined, known.description));
    head.append(icon, words);
    box.append(head);
    if (gem.problem) box.append(el('p', 'gem-problem', `${PROBLEMS[gem.problem]}, so it does nothing here.`));
    if (!gem.support && !gem.granted) {
      const set = el(isSimple() ? 'details' : 'div', 'gem-set');
      if (isSimple()) set.append(el('summary', undefined, `Level ${gem.level ?? 1}, quality ${gem.quality}%`));
      box.append(set);
      set.append(
        this.slider('Level', gem.level ?? 1, 1, gem.maxLevel ?? 20, (v) => (gem.total && gem.level && gem.total !== gem.level ? `${v} (${v + gem.total - gem.level} in all)` : String(v)), (level) => this.edit({ op: 'set', ...at, level })),
        this.slider('Quality', gem.quality, 0, 23, (v) => `${v}%`, (quality) => this.edit({ op: 'set', ...at, quality })),
      );
      const row = el('div', 'gem-slider');
      row.append(el('span', 'gem-slider-name', 'Corrupted'));
      const seg = el('div', 'tree-sets');
      for (const [level, label] of [[-1, '−1 level'], [0, 'No'], [1, '+1 level']] as const) {
        seg.append(button(label, `seg-btn${Math.sign(gem.corruptLevel) === level ? ' on' : ''}`, () => this.edit({ op: 'set', ...at, corruptLevel: level })));
      }
      row.append(seg);
      set.append(row);
    }
    const tools = el('div', 'gem-open-tools');
    // Simple's cards have no "Make main" under them.
    if (isSimple() && gem === leadGem(group) && !group.main && group.enabled) {
      const make = button('', 'btn ghost small', () => this.edit({ op: 'main', group: group.index }), 'Your damage is counted by your main skill');
      make.append(picture('sword'), 'Make it my main skill');
      tools.append(make);
    }
    tools.append(button(gem.enabled ? 'Turn off' : 'Turn on', 'btn ghost small', () => this.edit({ op: 'set', ...at, enabled: !gem.enabled }), gem.enabled ? 'See the build without it, keeping its place' : undefined));
    if (!gem.granted) {
      // A skill goes with its supports, which would support nothing; one inside a meta gem leaves its socket free.
      if (gem === leadGem(group)) {
        tools.append(button('Take the skill out', 'btn ghost small', () => this.edit({ op: 'removeSkill', group: group.index }, null), 'Take the skill and its supports out'));
      } else {
        const free: Place = { kind: gem.support ? 'support' : 'inner', group: group.index };
        tools.append(button('Take out', 'btn ghost small', () => this.edit({ op: 'remove', ...at }, free), 'Take it out and leave its socket free'));
      }
    }
    box.append(tools);
    return box;
  }

  private slider(name: string, value: number, min: number, max: number, words: (v: number) => string, commit: (v: number) => void): HTMLElement {
    const row = el('label', 'gem-slider');
    const input = el('input') as HTMLInputElement;
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.value = String(value);
    input.disabled = !!this.busy;
    const now = el('b', undefined, words(value));
    input.addEventListener('input', () => (now.textContent = words(Number(input.value))));
    input.addEventListener('change', () => commit(Number(input.value)));
    row.append(el('span', 'gem-slider-name', name), input, now);
    return row;
  }

  /** What the DPS beside each gem is measured on; a skill with parts lets one be picked. */
  private measureLine(): HTMLElement | undefined {
    const offer = this.offer;
    if (!offer?.targets.length || !offer.target) return undefined;
    const box = el('div', 'gem-measure');
    const name = (t: GemTarget) => (t.part ? `${t.name}: ${t.part}` : t.name);
    box.append(el('span', undefined, offer.own ? 'DPS of' : "This skill does no damage itself, so it's the DPS of"));
    if (offer.targets.length === 1) box.append(el('b', undefined, name(offer.target)));
    else {
      const pick = el('select') as HTMLSelectElement;
      pick.setAttribute('aria-label', 'Measured on');
      offer.targets.forEach((t, i) => {
        const opt = el('option', undefined, `${name(t)} (${whole(t.dps)})`) as HTMLOptionElement;
        opt.value = String(i);
        opt.selected = t === offer.target;
        pick.append(opt);
      });
      pick.addEventListener('change', () => {
        const t = offer.targets[Number(pick.value)]!;
        if (this.place && this.place.kind !== 'skill') this.measured.set(this.place.group, `${t.skill}:${t.statSet ?? 0}`);
        offer.target = t;
        this.startRank(offer);
      });
      box.append(pick);
    }
    if (offer.targets.length === 1) box.append(el('span', 'muted', `${whole(offer.target.dps)} now`));
    return box;
  }

  // ---------------------------------------------------------------- the gems to pick from

  /** Asks for every gem there is, once. */
  private fetchGems(): void {
    if (this.gemsAsked) return;
    this.gemsAsked = true;
    void this.o.api.gemData().then((r) => {
      if (r.ok) this.gems = r.gems;
      else this.gemsError = r.message;
      this.refresh();
      this.startRank(this.offer);
    });
  }

  /** Asks for the gems that fit in the place open, once per place and build. */
  private fetchOffer(): void {
    const b = this.build;
    const place = this.place;
    const gems = b?.gems;
    if (!gems || !place) return;
    // While a change is on its way the list stays as it was.
    if (this.busy || b.edits?.working || this.gem?.granted) return;
    const kind = place.kind === 'support' || this.gem?.support ? 'support' : 'skill';
    const key = JSON.stringify([gems.key, place]);
    if (this.offer?.key === key) return;
    const offer: Offer = { key, targets: [], own: true, dps: new Map(), partly: new Set(), total: 0 };
    this.offer = offer;
    void this.o.api.gemFits(kind === 'skill' || place.kind === 'skill' ? { kind: 'skill' } : { kind: 'support', group: place.group }).then((r) => {
      if (this.offer !== offer) return;
      if (r.ok) {
        offer.fits = new Set(r.ids);
        offer.targets = Array.isArray(r.targets) ? r.targets : [];
        offer.own = r.own !== false;
        const kept = place.kind === 'skill' ? undefined : this.measured.get(place.group);
        offer.target = offer.targets.find((t) => `${t.skill}:${t.statSet ?? 0}` === kept) ?? [...offer.targets].sort((x, y) => y.dps - x.dps)[0];
      } else offer.error = r.message;
      this.refresh();
      this.drawList();
      this.startRank(offer);
    });
  }

  /** Works out the skill's DPS with each gem that fits, a few at a time. */
  private startRank(offer: Offer | undefined): void {
    const place = this.place;
    const target = offer?.target;
    if (!offer?.fits || !target || !place || place.kind === 'skill' || !this.gems || offer !== this.offer) return;
    const known = new Set(this.gems.map((g) => g.id));
    const ids = [...offer.fits].filter((id) => known.has(id) && id !== this.gem?.id);
    offer.dps = new Map();
    offer.partly = new Set();
    offer.total = ids.length;
    // The ones on show first: what's searched for, by name.
    const names = new Map(this.gems.map((g) => [g.id, g.name]));
    ids.sort((a, b) => names.get(a)!.localeCompare(names.get(b)!));
    const last = Math.max(0, ...(this.group(place.group)?.gems.map((g) => g.index) ?? []));
    const gem = place.kind === 'gem' ? place.gem : last + 1;
    const stale = () => this.offer !== offer || offer.target !== target || !!this.busy;
    const step = async (from: number): Promise<void> => {
      if (stale() || from >= ids.length) return;
      const r = await this.o.api.gemRank({ group: place.group, gem, ids: ids.slice(from, from + RANK_STEP), target: { group: target.group, skill: target.skill, ...(target.statSet ? { statSet: target.statSet } : {}) } });
      if (stale()) return;
      if (!r.ok) {
        offer.total = offer.dps.size;
        this.drawList();
        return;
      }
      for (const [id, dps] of Object.entries(r.dps ?? {})) offer.dps.set(id, dps);
      for (const id of Array.isArray(r.partly) ? r.partly : []) offer.partly.add(id);
      if (from + RANK_STEP >= ids.length) offer.total = offer.dps.size;
      this.drawList();
      await step(from + RANK_STEP);
    };
    this.drawList();
    void step(0);
  }

  private drawList(): void {
    const { list, status, offer, place } = this;
    const b = this.build;
    if (!list || !status || !place || !b?.gems) return;
    if (!this.gems || !offer?.fits) {
      status.replaceChildren(el('span', 'spinner'), 'Path of Building is looking up what fits...');
      return;
    }
    const gem = this.gem;
    const support = place.kind === 'support' || !!gem?.support;
    const group = place.kind === 'skill' ? undefined : this.group(place.group);
    const others = support ? (group?.gems.filter((g) => g !== gem) ?? []) : [];
    const lineage = new Map<string, number>();
    for (const g of b.gems.groups) {
      if (g === group || !g.enabled) continue;
      for (const x of g.gems) if (x.lineage && x.enabled) lineage.set(x.name, (lineage.get(x.name) ?? 0) + 1);
    }
    const rows = pickRows({
      gems: this.gems.filter((g) => g.support === support && g.id !== gem?.id),
      query: this.query,
      ...(support || this.usable || isSimple() ? { fits: offer.fits } : {}),
      ...(support && offer.target ? { dps: offer.dps, now: offer.target.dps } : {}),
      others,
      lineage,
      ...(b.gems.lineageMax !== undefined ? { lineageMax: b.gems.lineageMax } : {}),
      sort: !support ? 'name' : isSimple() ? 'dps' : this.sort,
    });
    const ranking = support && offer.dps.size < offer.total;
    status.replaceChildren();
    if (ranking) status.append(el('span', 'spinner'), isSimple() ? 'Trying each one...' : `Working out the DPS with each: ${offer.dps.size} of ${offer.total}`);
    else if (isSimple()) {
      // Nothing with a gain worth a swap: the one in there is the one to keep.
      const keep = gem && !this.query && rows.length > 0 && !rows.some((r) => (r.share ?? 0) >= 0.005);
      status.append(!support || !rows.length ? '' : keep ? 'Keep this one: nothing beats it for damage.' : 'Change in damage, best first');
    }
    else status.append(rows.length ? countWords(rows.length, support ? 'support' : 'skill') + (support ? (this.query ? ' found' : ' fit') : '') : '');
    const top = list.scrollTop;
    const shown: HTMLElement[] = [];
    for (const r of rows) {
      const parts = this.rowFor(r.gem, support);
      const taken = others.some((g) => g.id === r.gem.id);
      parts.row.disabled = taken || !!this.busy;
      parts.row.classList.toggle('picking', this.busy?.id === r.gem.id);
      parts.row.classList.toggle('noted', !!r.note);
      const partly = offer.partly.has(r.gem.id);
      parts.note.textContent = [r.note, partly ? 'PoB counts only part of what it does' : ''].filter(Boolean).join(' · ');
      parts.note.hidden = !parts.note.textContent;
      parts.change.className = 'gem-change';
      parts.change.replaceChildren();
      if (r.change !== undefined) {
        const up = r.change > 0;
        parts.change.classList.add(r.change === 0 ? 'same' : up ? 'up' : 'down');
        const sign = up ? '+' : '−';
        const share = r.share !== undefined ? Math.abs(r.share * 100) : undefined;
        if (r.change === 0) parts.change.append('no change');
        else {
          parts.change.append(el('b', undefined, share !== undefined ? `${sign}${share < 10 ? share.toFixed(1) : Math.round(share)}%` : `${sign}${whole(Math.abs(r.change))}`));
          if (share !== undefined && !isSimple()) parts.change.append(el('small', undefined, `${sign}${whole(Math.abs(r.change))}`));
        }
      } else if (ranking) parts.change.append(el('span', 'gem-wait'));
      shown.push(parts.row);
    }
    if (!rows.length) shown.push(el('p', 'muted gem-none', this.query ? `Nothing that fits here matches "${this.query}".` : 'Nothing fits here.'));
    // Rows don't move under the pointer while the numbers come in.
    const order = [...list.children];
    if (ranking && this.overList && order.length === shown.length && shown.every((n) => n.parentElement === list)) return;
    if (order.length !== shown.length || order.some((n, i) => n !== shown[i])) list.replaceChildren(...shown);
    list.scrollTop = top;
  }

  /** A gem's row, made once and kept while its list is. */
  private rowFor(g: GemData, support: boolean): { row: HTMLButtonElement; change: HTMLElement; note: HTMLElement } {
    const had = this.rows.get(g.id);
    if (had) return had;
    const row = button('', 'gem-row', () => this.pick(g.id));
    row.dataset.gem = g.name;
    const icon = gemIcon(gemView(g), 'mid');
    icon.removeAttribute('title');
    const img = icon.querySelector('img');
    if (img) img.loading = 'lazy';
    const words = el('span', 'gem-words');
    const name = el('span', 'gem-name', g.name);
    if (g.lineage) name.append(el('i', 'gem-lineage', 'Lineage'));
    const sub = support ? (g.description ?? g.tags ?? '') : [g.tags, g.weapon].filter(Boolean).join(' · ');
    const note = el('small', 'gem-note');
    note.hidden = true;
    words.append(name, el('small', undefined, sub), note);
    const change = el('span', 'gem-change');
    row.append(icon, words, change);
    this.tipOn(row, { id: g.id });
    const made = { row, change, note };
    this.rows.set(g.id, made);
    return made;
  }

  private pick(id: string): void {
    const place = this.place;
    const b = this.build;
    if (!place || !b?.gems) return;
    if (place.kind === 'gem') this.edit({ op: 'swap', group: place.group, gem: place.gem, id }, place, id);
    else if (place.kind !== 'skill') {
      const last = Math.max(0, ...(this.group(place.group)?.gems.map((g) => g.index) ?? []));
      this.edit({ op: 'add', group: place.group, id }, { kind: 'gem', group: place.group, gem: last + 1 }, id);
    } else {
      const last = Math.max(0, ...b.gems.groups.map((g) => g.index));
      this.edit({ op: 'addSkill', id }, { kind: 'gem', group: last + 1, gem: 1 }, id);
    }
  }

  // ---------------------------------------------------------------- Path of Building's tooltip

  private tipOn(node: HTMLElement, gem: GemTipInput): void {
    node.addEventListener('mouseenter', () => {
      // The gem that was clicked is told about beside the list.
      if (isSimple() && node.classList.contains('on')) return;
      const key = `${this.build?.gems?.key}|${JSON.stringify(gem)}`;
      clearTimeout(this.tipTimer);
      this.tipFor = key;
      this.tipTimer = setTimeout(() => {
        let lines = this.tips.get(key);
        if (!lines) {
          if (this.tips.size > 200) this.tips.clear();
          lines = this.o.api.gemTip(gem);
          this.tips.set(key, lines);
        }
        void lines.then((l) => {
          if (this.tipFor === key && node.isConnected && l.length) this.showTip(l, node);
        });
      }, 160);
    });
    node.addEventListener('mouseleave', () => this.hideTip());
  }

  private showTip(lines: GemTipLine[], by: HTMLElement): void {
    this.tip?.remove();
    const tip = el('div', 'gem-tip');
    let first = true;
    for (const line of lines) {
      if (line.rule) {
        if (tip.lastElementChild && !tip.lastElementChild.classList.contains('gem-tip-rule')) tip.append(el('div', 'gem-tip-rule'));
        continue;
      }
      const row = el('div', first ? 'gem-tip-title' : 'gem-tip-line');
      first = false;
      for (const s of tipSpans(line.text ?? '')) {
        const span = el('span', undefined, s.text);
        if (s.colour) span.style.color = s.colour;
        row.append(span);
      }
      tip.append(row);
    }
    document.body.append(tip);
    this.tip = tip;
    this.tipBy = by;
    // Beside what it's about: on its left when there's room, else its right.
    const at = by.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const x = at.left - size.width - 12 >= 8 ? at.left - size.width - 12 : Math.min(at.right + 12, innerWidth - size.width - 8);
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(8, Math.min(at.top - 10, innerHeight - size.height - 8))}px`;
  }

  hideTip(): void {
    clearTimeout(this.tipTimer);
    this.tipFor = '';
    this.tip?.remove();
    this.tip = undefined;
    this.tipBy = undefined;
  }
}
