/**
 * The Find a path screen: build the item you want on the left, and on the
 * right go through its three steps. Stats picks what it should have, Path
 * shows the cheapest way there with what it costs and how much that swings,
 * and Follow (follow-view.ts) goes along it with a real item or a simulated one.
 *
 * The search runs in plan-worker.ts. Every kind of item keeps what's wanted
 * on it, and its path, until the app closes.
 */
import {
  affixLimits,
  affixTier,
  BASE,
  blankItem,
  boneActions,
  canStartWith,
  essenceMods,
  bundledCraftPools,
  EXTRA_CRAFTED,
  EXTRA_SUFFIX,
  familyRows,
  isBlueBase,
  isOn,
  modKey,
  modText,
  mostSockets,
  nextTiers,
  percent,
  PlanModel,
  RoutePlayer,
  routeSteps,
  RUNES,
  runesFor,
  runesNeeded,
  situation,
  socketsOf,
  specialMods,
  startItem,
  startWith,
  targetFrom,
  usualSockets,
  withRunes,
  type Affix,
  type CraftItem,
  type CraftMod,
  type FamilyRow,
  type ItemPool,
  type Played,
  type PlannedState,
  type PlanProgress,
  type Route,
  type RouteStep,
  type Side,
} from '../../core/crafting';
import { formatAmount } from '../../core/pricing/exchange-lookup';
import { button, el, pressed, type Child } from './dom';
import { Follow, moveLines, statName } from './follow-view';
import { MAX_ITEM_LEVEL } from './hand-view';
import type { PlanAnswer, PlanJob } from './plan-worker';
import { affixText, banner, baseName, icon, knownPrices, lineRow, priceText, weightText } from './shared';

/** More take the search minutes. */
const MOST = 5;
const SLOW = 4;
/** What a base can be said to cost, in Exalted Orbs. The overlay never gets the keyboard, so it's a slider. */
const BASE_COSTS = [0, 1, 2, 3, 5, 7, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10_000];
const USUAL_COST = 5;
/** Bars in the chart of what finished items cost, and the share of them it shows. */
const BARS = 30;
const SHOWN = 0.97;

export interface Found {
  route: Route;
  model: PlanModel;
  steps: RouteStep[];
  follow: Follow;
  basePrice: number;
  played?: Played;
  /** Whether it has been on the screen: the search can end with the window closed. */
  seen: boolean;
}

/** What a blue base has on it. */
interface Blue {
  on: Affix[];
  /** It's the item from the game, so its modifiers are what they are. */
  yours: boolean;
}

/** What's wanted on one kind of item, and what came of it. */
export interface Plan {
  /** White. */
  base: CraftItem;
  wanted: CraftMod[];
  /** Starts from a blue base, not a white one. */
  blue?: Blue;
  /** What each kind of base costs. */
  prices: { white: number; blue: number };
  found?: Found;
  /** What the last path came to from the other kind of base, for as long as the same is wanted. */
  other?: { blue: boolean; basePrice: number; cost: number };
  /** Why there's no path. */
  note: string;
}

export type Page = 'stats' | 'path' | 'follow';
const PAGES: [Page, string, string][] = [
  ['stats', 'Stats', 'Pick what the item should have'],
  ['path', 'Path', 'The cheapest way to it'],
  ['follow', 'Follow', 'Go along it, step by step'],
];

export interface PathHost {
  target: HTMLElement;
  steps: HTMLElement;
  /** The frame around both screens. */
  rendered(): void;
  openInCraft(item: CraftItem): void;
}

/** How many sockets these runes take for good: the one for crafted modifiers can make way for another once it has done its work. */
const staying = (runes: Iterable<string>) => [...runes].filter((r) => r !== EXTRA_CRAFTED).length;

/** Why there's no path, when it's a rune without a price. */
function unsold(runes: string[]): string | undefined {
  const missing = runes.filter((r) => knownPrices()[r] === undefined);
  return missing.length ? `These stats need ${missing.join(' and ')}, which nobody is selling on the Currency Exchange right now.` : undefined;
}

export class PathScreen {
  /** Draws it in the simple view (simple-plan.ts), in place of this file's own panels. */
  simple: { draw(screen: PathScreen): void; progress(screen: PathScreen): void } | undefined;
  plan: Plan | undefined;
  /** By kind of item. */
  private readonly plans = new Map<string, Plan>();
  /** The item from the game. */
  item: CraftItem | undefined;
  page: Page = 'stats';
  /** The search that's running. It goes on with another item on the screen, and with the window closed. */
  job: { plan: Plan; worker: Worker; progress?: PlanProgress } | undefined;
  /** The tiers that show, and the steps that show when they're for. */
  private readonly open = new Set<string>();

  constructor(private readonly host: PathHost) {}

  /** Another item from the game: its kind's plan comes up, and a path to it goes on with the item. */
  hover(item: CraftItem): void {
    const base: CraftItem = { ...blankItem(item) };
    delete base.sockets;
    const kind = JSON.stringify([base.pool, base.itemClass, affixLimits(base, 'Rare')]);
    this.item = item;
    let plan = this.plans.get(kind);
    if (!plan) this.plans.set(kind, (plan = { base, wanted: [], prices: { white: USUAL_COST, blue: USUAL_COST }, note: '' }));
    // Nothing picked yet: another base of the kind is as good.
    if (!plan.wanted.length) {
      plan.base = base;
      if (isBlueBase(item)) plan.blue = { on: item.affixes, yours: true };
      else delete plan.blue;
    }
    const same = plan === this.plan;
    this.plan = plan;
    if (plan.found) {
      plan.found.follow.take(item);
      this.page = plan.found.seen ? 'follow' : 'path';
    } else if (this.progress) {
      if (!same) this.page = 'path';
    } else this.page = 'stats';
  }

  /** Whatever was found is for something else now. */
  private changed(): void {
    const { plan } = this;
    if (!plan) return;
    this.stop(plan);
    delete plan.found;
    plan.note = '';
    if (this.page !== 'stats') this.page = 'stats';
  }

  stop(plan: Plan): void {
    if (this.job?.plan !== plan) return;
    this.job.worker.terminate();
    this.job = undefined;
  }

  /** How far the search for the item on the screen is, while there is one. */
  get progress(): PlanProgress | undefined {
    return this.job?.plan === this.plan ? this.job?.progress : undefined;
  }

  get pool(): ItemPool {
    return bundledCraftPools().pool(this.plan!.base.pool);
  }

  /** With what every rune would let it roll. */
  get everything(): ItemPool {
    return withRunes(this.pool, [...this.pool.runes.keys()]);
  }

  // ---------------------------------------------------------------- picking stats

  private readonly others = (mod: CraftMod) => this.plan!.wanted.filter((m) => modKey(m) !== modKey(mod));

  get usual(): Record<Side, number> {
    return affixLimits(this.plan!.base, 'Rare');
  }

  /** The runes the wanted stats need. */
  runes(mods: readonly CraftMod[] = this.plan!.wanted): string[] {
    return runesNeeded(this.pool, mods, this.usual.S);
  }

  /** How many can go on a side at all, with a rune for it. */
  room(side: Side): number {
    const more = side === 'S' && runesFor(this.pool, this.plan!.base).some((r) => r.id === EXTRA_SUFFIX);
    return this.usual[side] + (more ? 1 : 0);
  }

  cantWant(mod: CraftMod): string | null {
    const { base } = this.plan!;
    const { pool } = this;
    const others = this.others(mod);
    const side = mod.side as Side;
    const only = (m: CraftMod) => !m.rune && !pool.mods.some((p) => p.mod === m) && !pool.desecrated.includes(m);
    const desecrated = (m: CraftMod) => pool.desecrated.includes(m);
    if (mod.level > base.itemLevel) return `Needs item level ${mod.level} or higher.`;
    if (others.length >= MOST) return `${MOST} stats at most: more would take minutes to work out.`;
    if (others.filter((m) => m.side === side).length >= this.room(side)) return `An item has room for ${this.room(side)} ${side === 'P' ? 'prefixes' : 'suffixes'}.`;
    if (others.some((m) => m.groups.some((g) => mod.groups.includes(g)))) return 'It can’t be on an item together with another one you want.';
    if (desecrated(mod) && others.some(desecrated)) return 'An item can only have one desecrated modifier.';
    if (only(mod) && others.filter(only).length > 1) return 'An item can have two of these at most.';
    const needed = this.runes([...others, mod]);
    const possible = runesFor(pool, base).map((r) => r.id);
    if (needed.some((r) => !possible.includes(r))) return 'An item can only have one of these.';
    const stay = staying(needed);
    const sockets = mostSockets(base);
    if (stay > sockets) {
      const more = sockets === usualSockets(base) ? ' An Exceptional base has one more: set its sockets on the left.' : '';
      return `It takes ${needed.join(' and ')}, and this base has room for ${sockets === 1 ? 'one rune' : `${sockets} runes`}.${more}`;
    }
    return null;
  }

  readonly wants = (mod: CraftMod) => this.plan!.wanted.includes(mod);

  toggle(mod: CraftMod): void {
    const { wanted } = this.plan!;
    this.want(this.wants(mod) ? wanted.filter((m) => m !== mod) : [...this.others(mod), mod]);
  }

  replace(old: CraftMod, mod: CraftMod | undefined): void {
    this.want(this.plan!.wanted.flatMap((m) => (m !== old ? [m] : mod ? [mod] : [])));
  }

  want(wanted: CraftMod[]): void {
    this.changed();
    const plan = this.plan!;
    const { blue } = plan;
    delete plan.other;
    // What was said to be on the blue base goes along with the tier, or away with the stat.
    if (blue && !blue.yours) {
      const marked = plan.wanted.filter((m) => isOn(blue.on, m));
      const still = wanted.filter((m) => marked.some((old) => modKey(old) === modKey(m)));
      const others = blue.on.filter((a) => !marked.some((m) => isOn([a], m)));
      blue.on = still.reduce((on, m) => startWith(plan.base, on, m), others);
    }
    plan.wanted = wanted;
    this.render();
  }

  /** Starts from the other kind of base, with a first guess at what a blue one has: your item's modifiers, or the rarest stat. */
  startFrom(blue: boolean): void {
    const plan = this.plan!;
    if (!!plan.blue === blue) return;
    const { found, base, wanted } = plan;
    this.changed();
    if (found) plan.other = { blue: !blue, basePrice: found.basePrice, cost: found.route.cost };
    delete plan.blue;
    if (blue && this.item && isBlueBase(this.item)) plan.blue = { on: this.item.affixes, yours: true };
    else if (blue) {
      const often = (mod: CraftMod) => this.pool.mods.reduce((sum, m) => sum + (modKey(m.mod) === modKey(mod) && m.mod.level >= mod.level ? m.weight : 0), 0);
      const rarest = wanted.filter((m) => canStartWith(this.pool, m)).sort((a, b) => often(a) - often(b))[0];
      plan.blue = { on: rarest ? startWith(base, [], rarest) : [], yours: false };
    }
    this.render();
  }

  /** What the blue base has on it. */
  private setOn(on: Affix[], yours = false): void {
    this.changed();
    const plan = this.plan!;
    if (plan.other?.blue) delete plan.other;
    plan.blue = { on, yours };
    this.render();
  }

  get basePrice(): number {
    return this.plan!.prices[this.plan!.blue ? 'blue' : 'white'];
  }

  /** Another item level, price or number of sockets for the base; stats it can't have any more go. */
  private setBase(change: Partial<Pick<CraftItem, 'itemLevel' | 'sockets'>>): void {
    this.changed();
    const plan = this.plan!;
    plan.base = { ...plan.base, ...change };
    const { wanted, blue } = plan;
    plan.wanted = [];
    for (const mod of wanted) if (!this.cantWant(mod)) plan.wanted.push(mod);
    delete plan.other;
    if (blue) blue.on = blue.on.filter((a) => !a.mod || (a.mod.level <= plan.base.itemLevel && (blue.yours || plan.wanted.some((m) => isOn([a], m)))));
    this.render();
  }

  /** The hovered item's modifiers that can be aimed for. */
  onItem(): CraftMod[] {
    const { mods, desecrated } = this.everything;
    const known = new Set([...mods.map((m) => m.mod), ...desecrated, ...essenceMods(this.everything).map(([, m]) => m)]);
    return (this.item?.affixes ?? []).map((a) => a.mod).filter((m): m is CraftMod => !!m && known.has(m));
  }

  takeItem(): void {
    const before = this.plan!.wanted;
    this.plan!.wanted = [];
    for (const mod of this.onItem()) if (!this.cantWant(mod)) this.plan!.wanted.push(mod);
    const { wanted } = this.plan!;
    this.plan!.wanted = before;
    this.want(wanted);
  }

  // ---------------------------------------------------------------- the search

  search(): void {
    this.changed();
    const plan = this.plan!;
    const { pool, basePrice } = this;
    const { wanted } = plan;
    const base = startItem(plan.base, plan.blue?.on);
    const { mods } = bundledCraftPools().data;
    const worker = new Worker('plan-worker.js');
    // One at a time: a big one takes gigabytes.
    this.job?.worker.terminate();
    this.job = { plan, worker, progress: { states: 0 } };
    this.page = 'path';
    const render = () => plan === this.plan && this.render();
    worker.onmessage = (e: MessageEvent<PlanAnswer>) => {
      if (worker !== this.job?.worker) return;
      const answer = e.data;
      if (answer.kind === 'progress') {
        this.job.progress = answer.progress;
        // Only the figures: drawing it all again would take the Stop button from under the pointer.
        if (plan !== this.plan) return;
        if (this.simple) this.simple.progress(this);
        else this.host.steps.querySelector('.plan-so-far')?.replaceWith(this.soFar());
        return;
      }
      if (answer.kind === 'played') {
        if (plan.found) plan.found.played = answer.played;
        this.stop(plan);
      } else {
        delete this.job.progress;
        const { route } = answer;
        if (route) {
          const model = new PlanModel(pool, base, wanted.map((m) => targetFrom(pool, m)));
          const follow = new Follow(model, new RoutePlayer(model, route), basePrice, { render: () => this.render(), openInCraft: (item) => this.host.openInCraft(item) });
          plan.found = { route, model, steps: routeSteps(route), follow, basePrice, seen: false };
        } else {
          this.stop(plan);
          plan.note = unsold(runesNeeded(pool, wanted, affixLimits(base, 'Rare').S)) ?? 'No path found: nothing for sale right now can put all of these on this base.';
        }
      }
      render();
    };
    worker.onerror = (e) => {
      if (worker !== this.job?.worker) return;
      this.stop(plan);
      plan.note = `The search failed: ${e.message}`;
      render();
    };
    const job: PlanJob = { base, wanted: wanted.map((m) => mods.indexOf(m)), prices: knownPrices(), basePrice };
    worker.postMessage(job);
    this.render();
  }

  private soFar(): HTMLElement {
    const { states = 0, cost, chance } = this.progress ?? {};
    return el(
      'div',
      'plan-so-far',
      el('div', 'plan-total', cost === undefined ? 'No path yet' : priceText(cost), cost !== undefined && el('span', 'plan-unit', `best so far, ${percent(chance ?? 0)} per base`)),
      el('div', 'plan-small', `Looked at ${states.toLocaleString('en-US')} different items`),
    );
  }

  // ---------------------------------------------------------------- the page

  render(): void {
    if (!this.plan) return;
    if (this.simple) {
      this.simple.draw(this);
      return this.host.rendered();
    }
    const scrolls = new Map([...this.host.steps.querySelectorAll<HTMLElement>('[data-scroll]')].map((n) => [n.dataset.scroll!, n.scrollTop]));
    this.host.target.replaceChildren(this.target());
    this.host.steps.replaceChildren(this.tabs(), this.body());
    for (const n of this.host.steps.querySelectorAll<HTMLElement>('[data-scroll]')) n.scrollTop = scrolls.get(n.dataset.scroll!) ?? 0;
    this.host.steps.querySelector('.steps [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    this.host.rendered();
  }

  private tabs(): HTMLElement {
    const { found, note } = this.plan!;
    const can: Record<Page, boolean> = { stats: true, path: !!found || !!this.progress || !!note, follow: !!found };
    return el(
      'nav',
      'path-tabs',
      ...PAGES.map(([id, name, what], i) => {
        const b = button('path-tab', () => ((this.page = id), this.render()), el('span', 'path-number', String(i + 1)), el('span', 'path-name', name));
        b.title = what;
        b.setAttribute('aria-current', this.page === id ? 'step' : 'false');
        b.disabled = !can[id];
        return b;
      }),
    );
  }

  private body(): HTMLElement {
    if (this.page === 'stats') return this.stats();
    const { found, note } = this.plan!;
    if (this.page === 'follow' && found) return found.follow.view();
    if (this.progress) return this.searching();
    if (found) return this.path(found);
    return el('div', 'path-empty', el('div', 'plan-note warn', note || 'Pick the stats you want first.'), button('chip-button', () => ((this.page = 'stats'), this.render()), 'Back to the stats'));
  }

  // ---------------------------------------------------------------- the target item

  private target(): HTMLElement {
    const { base, wanted, found } = this.plan!;
    const needed = this.runes();
    const { usual } = this;
    const side = (s: Side) => {
      const rows = wanted.filter((m) => m.side === s).map((m) => this.wantRow(m));
      const empty = (cls: string, text: string, title: string) => {
        const b = button(`affix side-${s} slot clickable ${cls}`, () => ((this.page = 'stats'), this.render()), lineRow(s, '', text));
        b.title = title;
        return b;
      };
      for (let i = rows.length; i < usual[s]; i++) rows.push(empty('open', s === 'P' ? 'Any prefix' : 'Any suffix', 'Pick one from the list on the right'));
      if (rows.length < this.room(s) && staying(new Set([...needed, EXTRA_SUFFIX])) <= mostSockets(base)) rows.push(empty('extra', `One more with ${EXTRA_SUFFIX}`, 'This rune makes room for a fourth suffix'));
      return rows;
    };
    const fromItem = this.onItem();
    return el(
      'div',
      'target-body',
      el('div', 'pane-title', 'The item you want'),
      el(
        'div',
        'item',
        banner('Rare', base.base),
        el(
          'div',
          'tooltip',
          ...needed.map((r) => lineRow('', 'tone-runic', RUNES.find((k) => k.id === r)!.line)),
          needed.length > 0 && el('div', 'tt-sep'),
          ...side('P'),
          el('div', 'tt-sep'),
          ...side('S'),
        ),
      ),
      needed.length > 0 && el('div', 'needs', ...needed.map((r) => el('span', 'needs-rune', icon(r), r)), el('span', 'plan-small', needed.length > 1 ? 'have to go in its sockets.' : 'has to go in a socket.')),
      el(
        'div',
        'button-row',
        fromItem.length > 0 && button('chip-button', () => this.takeItem(), 'Take your item’s stats'),
        wanted.length > 0 && button('chip-button', () => this.want([]), 'Clear'),
      ),
      this.startChoice(),
      this.baseSettings(),
      el('div', 'target-end', found && this.costLine(found), this.job?.progress && this.job.plan !== this.plan && el('div', 'plan-small', `Still searching for ${this.job.plan.base.base}. Starting another search stops it.`), this.findButton()),
    );
  }

  private wantRow(mod: CraftMod): HTMLElement {
    const pool = this.everything;
    const affix: Affix = { side: mod.side as Side, mod, values: [] };
    const tier = affixTier(pool, affix);
    const { better, worse } = nextTiers(pool, affix);
    const stepper = (label: string, title: string, to: CraftMod | undefined) => {
      const b = button('tier-step', () => to && this.replace(mod, to), label);
      b.title = title;
      b.setAttribute('aria-label', title);
      b.disabled = !to || !!this.cantWant(to);
      return b;
    };
    const remove = button('remove', () => this.replace(mod, undefined), '✕');
    remove.setAttribute('aria-label', `Leave out ${modText(mod)}`);
    remove.title = 'Leave it out';
    return el(
      'div',
      `want-row side-${mod.side}${mod.rune ? ' tone-runic' : ''}`,
      el('span', 'tt-gutter', `${mod.side}${tier ?? ''}`),
      el('span', 'want-text', modText(mod), tier !== undefined && tier > 1 && el('span', 'want-better', ' or better')),
      tier !== undefined && (better || worse) && el('span', 'tier-steps', stepper('−', 'One tier worse will do', worse), stepper('+', 'One tier better', better)),
      remove,
    );
  }

  /** White or blue, and what a blue one has on it. */
  private startChoice(): HTMLElement {
    const { base, wanted, blue } = this.plan!;
    const kind = (label: string, on: boolean, title: string) => {
      const b = pressed(button(`segment ${on ? 'start-blue' : ''}`, () => this.startFrom(on), label), !!blue === on);
      b.title = title;
      return b;
    };
    const head = el('div', 'start-head', el('span', 'omens-title', 'Starting from'), el('span', 'segments', kind('White base', false, 'With nothing on it'), kind('Blue base', true, 'A Magic item that already has a modifier or two')));
    if (!blue) return head;
    const chips = wanted
      .filter((m) => canStartWith(this.pool, m))
      .map((mod) => {
        const on = isOn(blue.on, mod);
        const without = blue.on.filter((a) => !a.mod || !isOn([a], mod));
        const b = pressed(button('chip-button start-chip', () => this.setOn(on ? without : startWith(base, blue.on, mod)), modText(mod)), on);
        b.title = on ? 'It’s on the base. Click to take it off' : 'Say that the base has it';
        return b;
      });
    const others = blue.on
      .filter((a) => !wanted.some((m) => isOn([a], m)))
      .map((a) => {
        const remove = button('remove', () => this.setOn(blue.on.filter((o) => o !== a)), '✕');
        remove.setAttribute('aria-label', `Leave out ${affixText(a)}`);
        remove.title = 'Leave it out';
        return el('div', 'start-other', el('span', 'tt-gutter', a.side), el('span', 'start-text', affixText(a)), remove);
      });
    const yours = !blue.yours && !!this.item && isBlueBase(this.item) && this.item.affixes;
    return el(
      'div',
      'start',
      head,
      el('div', 'start-on', el('span', 'setting-name', 'It has'), el('div', 'start-chips', ...chips, !chips.length && !others.length && el('span', 'plan-small', 'Pick the stats you want first.'), yours && button('chip-button', () => this.setOn(yours, true), 'Your item’s'))),
      ...others,
    );
  }

  private baseSettings(): HTMLElement {
    const plan = this.plan!;
    const { base } = plan;
    const setting = (label: string, control: HTMLElement, now?: HTMLElement) => el('div', 'setting', el('span', 'setting-name', label), control, now);
    const slider = (label: string, min: number, max: number, value: number, text: (v: number) => string, done: (v: number) => void) => {
      const now = el('span', 'level-now', text(value));
      const input = el('input', 'value-slider');
      Object.assign(input, { type: 'range', min: String(min), max: String(max), step: '1', value: String(value) });
      input.setAttribute('aria-label', label);
      input.addEventListener('input', () => (now.textContent = text(input.valueAsNumber)));
      input.addEventListener('change', () => done(input.valueAsNumber));
      return setting(label, input, now);
    };
    const usual = usualSockets(base);
    // One more than an orb can add: an Exceptional base.
    const sockets = usual > 0 && Array.from({ length: usual + 2 }, (_, n) => n);
    const choice = (n: number) => {
      const b = pressed(button('segment', () => this.setBase({ sockets: n }), String(n)), socketsOf(base) === n);
      b.title = n > usual ? 'An Exceptional base' : n ? 'It dropped with them' : 'An Artificer’s Orb adds one when a rune needs it';
      return b;
    };
    return el(
      'div',
      'settings',
      slider(
        'One costs',
        0,
        BASE_COSTS.length - 1,
        BASE_COSTS.indexOf(this.basePrice),
        (i) => (BASE_COSTS[i] ? priceText(BASE_COSTS[i]) : 'nothing'),
        (i) => {
          this.changed();
          plan.prices[plan.blue ? 'blue' : 'white'] = BASE_COSTS[i]!;
          this.render();
        },
      ),
      slider('Item level', 1, MAX_ITEM_LEVEL, base.itemLevel, String, (itemLevel) => this.setBase({ itemLevel })),
      sockets && setting('Sockets', el('span', 'segments', ...sockets.map(choice))),
    );
  }

  private costLine({ route }: Found): HTMLElement {
    return el('div', 'target-cost', el('span', 'plan-total', priceText(route.cost)), el('span', 'plan-unit', 'on average'));
  }

  private findButton(): HTMLElement {
    if (this.progress) return button('panel-button', () => (this.stop(this.plan!), (this.page = 'stats'), this.render()), 'Stop searching');
    const { wanted, found, blue } = this.plan!;
    const why = !wanted.length ? 'Pick at least one stat first' : blue && !blue.on.length ? 'Say what the blue base has on it first' : !Object.keys(knownPrices()).length ? 'Waiting for the currency prices' : '';
    const b = button(`panel-button plan-find${why ? ' unusable' : ''}`, () => !why && this.search(), found ? 'Search again at today’s prices' : 'Find the cheapest path');
    b.setAttribute('aria-disabled', String(!!why));
    b.title = why;
    return b;
  }

  // ---------------------------------------------------------------- 1: stats

  private stats(): HTMLElement {
    return el('div', 'stats', this.column('P'), this.column('S'));
  }

  private column(side: Side): HTMLElement {
    const { base, wanted } = this.plan!;
    const rows = familyRows(this.everything, base, side, new Map());
    const runeOf = (r: FamilyRow) => r.tiers[0]!.mod.rune;
    const heads: [string, HTMLElement][] = [];
    const head = (id: string, title: string, note: string, tone: string, art?: string) => {
      const h = el('div', `special-head ${tone}`, art && icon(art), title, el('span', 'special-note', note));
      heads.push([title, h]);
      h.dataset.kind = id;
      return h;
    };
    const special = specialMods(this.pool, side);
    const list = (kind: string) => special.find((s) => s.kind === kind)?.mods ?? [];
    const body: Child[] = [
      ...rows.filter((r) => !runeOf(r)).map((r) => this.family(r)),
      ...runesFor(this.pool, base).flatMap(({ id }) => {
        const mine = rows.filter((r) => runeOf(r) === id);
        return mine.length ? [head(id, id, 'only with this rune in a socket', 'tone-runic', id), ...mine.map((r) => this.family(r))] : [];
      }),
      ...(list('desecrated').length ? [head('desecrated', 'Desecrated', 'only from the Well of Souls', 'tone-desecrated'), ...list('desecrated').map((m) => this.special(m.mod, 'tone-desecrated', m.from))] : []),
      ...(list('essence').length ? [head('essence', 'Essences', 'only from these essences and alloys', 'tone-crafted'), ...list('essence').map((m) => this.special(m.mod, 'tone-crafted', m.from))] : []),
    ];
    const scroller = el('div', 'roll-list', ...body);
    scroller.dataset.scroll = side;
    const count = wanted.filter((m) => m.side === side).length;
    return el(
      'section',
      `stat-column side-${side}`,
      el('div', 'stat-head', el('span', 'stat-title', side === 'P' ? 'Prefixes' : 'Suffixes'), el('span', 'stat-count', `${count} of ${Math.max(count, this.usual[side])}`), el('span', 'roll-for', 'Weight')),
      el(
        'div',
        'list-bar',
        ...heads.map(([title, h]) => button(`jump ${h.className.replace('special-head ', '')}`, () => scroller.scrollTo({ top: h.offsetTop - scroller.offsetTop, behavior: 'smooth' }), title)),
        !heads.length && el('span', 'list-hint', '+ picks a stat'),
      ),
      scroller,
    );
  }

  private pickButton(mod: CraftMod): HTMLElement {
    const on = this.wants(mod);
    const reason = on ? null : this.cantWant(mod);
    const b = pressed(button(`set want${on ? ' on' : ''}`, () => !reason && this.toggle(mod), on ? '✓' : '+'), on);
    b.setAttribute('aria-disabled', String(!!reason));
    b.setAttribute('aria-label', `Want: ${modText(mod)}`);
    b.title = reason ?? (on ? 'Leave it out again' : 'I want this, or a better tier of it');
    return b;
  }

  private family(row: FamilyRow): HTMLElement {
    const expanded = this.open.has(row.key);
    const picked = row.tiers.find((t) => this.wants(t.mod));
    const tooHigh = !row.weight;
    const head = button(
      `family${expanded ? ' expanded' : ''}${tooHigh ? ' off' : ''}`,
      () => {
        if (!this.open.delete(row.key)) this.open.add(row.key);
        this.render();
      },
      el('span', 'caret', '▸'),
      el('span', 'family-text', picked?.text ?? row.text),
      tooHigh ? el('span', 'weight', `ilvl ${row.tiers[row.tiers.length - 1]!.mod.level}`) : weightText(row.weight, row.guess),
    );
    head.setAttribute('aria-expanded', String(expanded));
    const best = picked ?? row.tiers.find((t) => !t.tooHigh) ?? row.tiers[row.tiers.length - 1]!;
    const line = el('div', `family-row${picked ? ' picked' : ''}`, head, this.pickButton(best.mod));
    if (!expanded) return line;
    return el(
      'div',
      'family-open',
      line,
      ...row.tiers.map((t) =>
        el(
          'div',
          `tier${t.tooHigh ? ' off' : ''}${picked === t ? ' picked' : ''}`,
          el('span', 'tier-name', `T${t.tier}`),
          el('span', 'family-text', t.text, el('span', 'tier-level', `ilvl ${t.mod.level}`)),
          weightText(t.weight, t.guess),
          this.pickButton(t.mod),
        ),
      ),
    );
  }

  private special(mod: CraftMod, tone: string, from?: string): HTMLElement {
    const tooHigh = mod.level > this.plan!.base.itemLevel;
    return el(
      'div',
      `special ${tone}${tooHigh ? ' off' : ''}${this.wants(mod) ? ' picked' : ''}`,
      el('span', 'family-text', modText(mod), tooHigh && el('span', 'tier-level', `ilvl ${mod.level}`)),
      from && el('span', 'tt-tag', from),
      this.pickButton(mod),
    );
  }

  // ---------------------------------------------------------------- 2: the path

  private searching(): HTMLElement {
    return el(
      'div',
      'path-empty plan-progress',
      this.soFar(),
      el('div', 'plan-bar'),
      el('div', 'plan-small', this.plan!.wanted.length >= SLOW ? 'This can take a minute.' : 'Trying every currency.'),
    );
  }

  private path(found: Found): HTMLElement {
    if (!document.hidden) found.seen = true;
    const follow = button('chip-button primary', () => ((this.page = 'follow'), this.render()), 'Follow it step by step');
    const left = el('div', 'path-steps', el('div', 'path-head', el('span', 'pane-title', 'What to do'), follow), ...found.steps.map((s) => this.step(found, s)), el('div', 'plan-small', 'Click a step to see when.'));
    left.dataset.scroll = 'path';
    const right = el('div', 'path-facts', this.summary(found), this.spread(found), this.shopping(found), ...this.basis(found));
    right.dataset.scroll = 'facts';
    return el('div', 'path-page', left, right);
  }

  private summary({ route }: Found): HTMLElement {
    const { other, blue } = this.plan!;
    const bases = 1 / route.chance;
    return el(
      'div',
      'plan-summary',
      el('div', 'plan-total', priceText(route.cost), el('span', 'plan-unit', 'on average')),
      el('div', '', `${percent(route.chance)} per base, so about ${bases < 10 ? Number(bases.toFixed(1)) : Math.round(bases).toLocaleString('en-US')} ${bases < 1.05 ? 'base' : 'bases'}`),
      other && other.blue !== !!blue && el('div', 'plan-small', `From a ${other.blue ? 'blue' : 'white'} base at ${other.basePrice ? priceText(other.basePrice) : 'nothing'} it was ${priceText(other.cost, route.cost)}.`),
    );
  }

  /** How much the cost swings from one finished item to the next. */
  private spread(found: Found): HTMLElement {
    const { played, route } = found;
    const title = el('div', 'omens-title', 'What it can cost you');
    if (!played && this.job?.plan === this.plan) return el('div', 'cost-spread', title, el('div', 'plan-small', 'Simulating it a few thousand times…'));
    // Too few finished to tell, or stopped for another search: with many bases in it the cost is spread like this anyway.
    if (!played?.costs.length) {
      const { half, most } = this.spreadOf(found);
      return el('div', 'cost-spread', title, this.spreadText(half, most, route.cost));
    }
    const { costs, tries } = played;
    const at = (share: number) => costs[Math.min(costs.length - 1, Math.floor(costs.length * share))]!;
    const top = at(SHOWN);
    const width = top / BARS || 1;
    const bars = Array.from({ length: BARS }, () => 0);
    for (const c of costs) if (c <= top) bars[Math.min(BARS - 1, Math.floor(c / width))]!++;
    const highest = Math.max(...bars);
    const readout = el('div', 'chart-readout');
    const rest = () => readout.replaceChildren(this.spreadText(played.half, played.most, route.cost));
    rest();
    const chart = el(
      'div',
      'chart',
      ...bars.map((count, i) => {
        const [from, to] = [i * width, (i + 1) * width];
        const fill = el('span', `bar-fill${to <= played.half ? ' under-half' : ''}`);
        fill.style.height = `${(count / highest) * 100}%`;
        const bar = el('span', 'bar', fill);
        bar.addEventListener('mouseenter', () => (readout.textContent = `${percent(count / costs.length)} cost ${formatAmount(from)} to ${formatAmount(to)} ex`));
        return bar;
      }),
    );
    chart.addEventListener('mouseleave', rest);
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', `Simulated cost of a finished item: half under ${priceText(played.half)}, 9 in 10 under ${priceText(played.most)}`);
    return el(
      'div',
      'cost-spread',
      title,
      readout,
      chart,
      el('div', 'chart-axis', el('span', '', '0'), el('span', '', priceText(top))),
      el('div', 'plan-small', `Simulated on ${tries.toLocaleString('en-US')} bases`),
    );
  }

  /** What one, five and nine in ten finished items stay under. */
  spreadOf({ played, route }: Found): { low: number; half: number; most: number } {
    if (!played?.costs.length) return { low: route.cost * -Math.log(0.9), half: route.cost * Math.LN2, most: route.cost * Math.LN10 };
    return { low: played.costs[Math.floor(played.costs.length * 0.1)]!, half: played.half, most: played.most };
  }

  private spreadText(half: number, most: number, like: number): HTMLElement {
    return el('div', 'plan-spread', `Half finish under ${priceText(half, like)}, 9 in 10 under ${priceText(most, like)}`);
  }

  /** What one finished item takes on average, dearest first. */
  bill({ route, basePrice }: Found): { name: string; uses: number; count: string; cost: number }[] {
    const amount = (n: number) => (n >= 10 ? Math.round(n).toLocaleString('en-US') : String(Number(n.toFixed(1))));
    return route.uses
      .filter(([, count]) => count >= 0.05)
      .map(([name, count]) => ({ name, uses: count, count: amount(count), cost: count * (name === BASE ? basePrice : (knownPrices()[name] ?? 0)) }))
      .sort((a, b) => b.cost - a.cost);
  }

  private shopping(found: Found): HTMLElement {
    const { model } = found;
    return el(
      'div',
      'shopping',
      el('div', 'omens-title', 'One finished item takes, on average'),
      ...this.bill(found).map(({ name, count, cost }) =>
        el('div', 'shopping-row', icon(name), el('span', 'shopping-name', name === BASE ? baseName(model.base) : name), el('span', 'spent-count', `×${count}`), el('span', 'shopping-cost', cost ? priceText(cost) : '')),
      ),
    );
  }

  /** The wanted stats nobody has published a weight for, and whether that's so for the whole kind of item. */
  standIns(): { all: boolean; guessed: CraftMod[] } {
    const { mods } = this.pool;
    return {
      all: mods.every((m) => m.guess),
      guessed: this.plan!.wanted.filter((w) => w.rune || mods.some((m) => m.guess && modKey(m.mod) === modKey(w) && m.mod.level >= w.level)),
    };
  }

  /** What the figures rest on: weights nobody published, and what's assumed. */
  private basis({ basePrice, route }: Found): HTMLElement[] {
    const { base } = this.plan!;
    const { all, guessed } = this.standIns();
    const bones = new Set(boneActions(base.itemClass).map((b) => b.id));
    const usesBones = route.uses.some(([name, count]) => bones.has(name) && count >= 0.05);
    const warning = all
      ? 'Nobody has published weights for these, so the cost is rough.'
      : guessed.length
        ? `Nobody has published how often ${guessed.map((m) => statName(modText(m))).join(' or ')} rolls, so the cost is rough.`
        : '';
    return [
      ...(warning ? [el('div', 'plan-warning', warning)] : []),
      el(
        'div',
        'plan-small',
        `At ${basePrice ? priceText(basePrice) : 'nothing'} for a base and the market’s prices now.`,
        usesBones && ' What the Well of Souls offers is assumed.',
        route.upTo !== undefined && ` Too many ways to check them all: it skipped anything over ${priceText(route.upTo)} a time.`,
      ),
    ];
  }

  private step({ model }: Found, { move, uses, hit, on }: RouteStep): HTMLElement {
    const key = `step ${move ? [move.id, ...move.omens].join('+') : ''}`;
    const expanded = this.open.has(key);
    const often = uses > 0.995 && uses < 1.005 ? 'every base' : uses < 0.01 ? `1 in ${Math.round(1 / uses).toLocaleString('en-US')} bases` : uses < 1 ? `${Math.round(uses * 100)} per 100 bases` : `${Number(uses.toFixed(1))} per base`;
    const rune = RUNES.find((r) => r.id === move?.id);
    const what = rune ? rune.line : move && hit > 0.0005 ? (hit > 0.995 ? 'always adds one you want' : `${percent(hit)} to add one you want`) : '';
    const head = button(
      `step plan-step${expanded ? ' expanded' : ''}`,
      () => {
        if (!this.open.delete(key)) this.open.add(key);
        this.render();
      },
      move ? icon(move.id) : el('span', 'icon plan-scrap', '✕'),
      el(
        'span',
        'step-body',
        el('span', 'step-head', el('span', 'step-name', move ? move.id : 'Give it up, start on a new base'), el('span', 'plan-often', often)),
        ...(move ? moveLines(move) : []),
        what && el('span', 'step-change', what),
        expanded && el('span', 'plan-when', ...on.slice(0, 6).map((s) => this.whenLine(model, s, s.visits / uses))),
      ),
    );
    head.setAttribute('aria-expanded', String(expanded));
    head.title = expanded ? 'Hide when' : 'Show when';
    return head;
  }

  private whenLine(model: PlanModel, state: PlannedState, share: number): HTMLElement {
    const { rarity, has, blocked, others, runes, stuck } = situation(model, state);
    const count = (n: number, side: string) => n > 0 && `${n} other ${side}${n > 1 ? 'es' : ''}`;
    const name = (i: number) => statName(modText(this.plan!.wanted[i]!));
    const parts = stuck
      ? ['a fractured modifier is in the way']
      : [
          has.length ? has.map(name).join(', ') : rarity !== 'Normal' && 'nothing you want',
          count(others.P, 'prefix'),
          count(others.S, 'suffix'),
          blocked.length > 0 && `${name(blocked[0]!)} too low`,
          runes.length > 0 && `${runes.join(', ')} in it`,
        ].filter(Boolean);
    return el('span', 'plan-when-line', el('span', '', el('span', `rarity-${rarity}`, rarity), parts.length ? `: ${parts.join(' · ')}` : ''), el('span', 'plan-often', percent(share)));
  }
}
